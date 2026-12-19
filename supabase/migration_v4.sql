-- ============================================================================
-- MMK Yönetim Paneli — v4 Veritabanı Geçişi (Idempotent)
-- Mevcut verileri KORUR; hiçbir tabloyu silmez.
--
-- İçerik:
--   1. super_admins hiyerarşisi (is_founder, can_manage_admins), Kurucu koruması
--      (saidnumancaliskan1@gmail.com) ve kesin kademe kotaları (max 2 Tam Yetkili
--      + max 2 Standart Süper Admin)
--   2. admin_change_requests onay havuzu + atomik resolve_admin_change_request RPC
--   3. admin_audit_logs değiştirilemez işlem geçmişi tablosu (UPDATE/DELETE yasak)
--   4. Google Drive / app_settings / academic_terms / teams Drive sütunları için
--      Kurucu + Tam Yetkili RLS ve trigger koruması
--   5. former_members.season_name ve academic_terms Drive dosya/klasör sütunları
--   6. team_messages.recipient_email + özel mesaj RLS gizlilik kuralları
--   7. get_my_access_profile(), get_super_admin_contacts(), archive_and_delete_member(),
--      send_team_message(), mark_team_messages_read(), transition_to_new_academic_term()
-- ============================================================================

-- ============================================================================
-- 1. SUPER ADMINS HİYERARŞİ SÜTUNLARI VE KURUCU SABİTLEME
-- ============================================================================

ALTER TABLE public.super_admins
  ADD COLUMN IF NOT EXISTS is_founder boolean NOT NULL DEFAULT false;

ALTER TABLE public.super_admins
  ADD COLUMN IF NOT EXISTS can_manage_admins boolean NOT NULL DEFAULT false;

-- Kurucu Süper Admin kaydını garantiye al (saidnumancaliskan1@gmail.com)
INSERT INTO public.super_admins (full_name, email, is_founder, can_manage_admins)
VALUES ('Said Numan Çalışkan', 'saidnumancaliskan1@gmail.com', true, true)
ON CONFLICT (email) DO UPDATE
SET
  is_founder = true,
  can_manage_admins = true;

-- Başka hiçbir kaydın is_founder = true olamayacağını garanti et
UPDATE public.super_admins
SET is_founder = false
WHERE lower(email) <> 'saidnumancaliskan1@gmail.com'
  AND is_founder = true;

-- ============================================================================
-- 2. YETKİ YARDIMCI FONKSİYONLARI (SECURITY DEFINER)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_founder_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_email() = 'saidnumancaliskan1@gmail.com'
    AND EXISTS (
      SELECT 1
      FROM public.super_admins
      WHERE lower(email) = 'saidnumancaliskan1@gmail.com'
        AND is_founder = true
    );
$$;

CREATE OR REPLACE FUNCTION public.is_full_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.super_admins
    WHERE lower(email) = public.current_user_email()
      AND public.current_user_email() <> ''
      AND (is_founder = true OR can_manage_admins = true)
  );
$$;

-- ============================================================================
-- 3. KURUCU KORUMASI VE KOTA TETİKLEYİCİLERİ (super_admins)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.enforce_super_admin_rules()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_full_count integer;
  v_std_count integer;
BEGIN
  -- E-posta normalizasyonu
  NEW.email := lower(trim(NEW.email));

  -- Kurucu satırı koruma kuralları
  IF TG_OP = 'UPDATE' AND lower(OLD.email) = 'saidnumancaliskan1@gmail.com' THEN
    IF lower(NEW.email) <> 'saidnumancaliskan1@gmail.com' THEN
      RAISE EXCEPTION 'Kurucu Süper Admin e-posta adresi değiştirilemez.';
    END IF;
    IF NEW.is_founder IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Kurucu Süper Admin statüsü kaldırılamaz.';
    END IF;
    IF NEW.can_manage_admins IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Kurucu Süper Admin tam yetkisi kapatılamaz.';
    END IF;
  END IF;

  -- Yalnızca saidnumancaliskan1@gmail.com kurucu olabilir
  IF lower(NEW.email) = 'saidnumancaliskan1@gmail.com' THEN
    NEW.is_founder := true;
    NEW.can_manage_admins := true;
  ELSIF NEW.is_founder = true THEN
    RAISE EXCEPTION 'Kurucu Süper Admin yetkisi başka bir hesaba atanamaz.';
  END IF;

  -- Kademe kotaları (Kurucu hariç):
  -- Max 2 Tam Yetkili (can_manage_admins = true, is_founder = false)
  -- Max 2 Standart (can_manage_admins = false, is_founder = false)
  IF NEW.is_founder = false THEN
    IF NEW.can_manage_admins = true THEN
      SELECT count(*) INTO v_full_count
      FROM public.super_admins
      WHERE is_founder = false
        AND can_manage_admins = true
        AND (TG_OP = 'INSERT' OR id <> OLD.id);

      IF v_full_count >= 2 THEN
        RAISE EXCEPTION 'Kurucu hariç en fazla 2 Tam Yetkili Süper Admin tanımlanabilir.';
      END IF;
    ELSE
      SELECT count(*) INTO v_std_count
      FROM public.super_admins
      WHERE is_founder = false
        AND can_manage_admins = false
        AND (TG_OP = 'INSERT' OR id <> OLD.id);

      IF v_std_count >= 2 THEN
        RAISE EXCEPTION 'Kurucu ve Tam Yetkililer dışında en fazla 2 Standart Süper Admin tanımlanabilir.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_super_admins_enforce_rules ON public.super_admins;
CREATE TRIGGER trg_super_admins_enforce_rules
  BEFORE INSERT OR UPDATE ON public.super_admins
  FOR EACH ROW EXECUTE FUNCTION public.enforce_super_admin_rules();

-- Kurucu silme kilidi + kendi kendini silme + son admin koruması
CREATE OR REPLACE FUNCTION public.prevent_super_admin_self_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_caller_email text;
  v_remaining integer;
BEGIN
  IF lower(OLD.email) = 'saidnumancaliskan1@gmail.com' OR OLD.is_founder = true THEN
    RAISE EXCEPTION 'Kurucu Süper Admin hesabı hiçbir koşulda silinemez.';
  END IF;

  v_caller_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  IF v_caller_email <> '' AND lower(OLD.email) = v_caller_email THEN
    RAISE EXCEPTION 'Kendi Süper Admin hesabınızı silemezsiniz.';
  END IF;

  SELECT count(*) INTO v_remaining
  FROM public.super_admins
  WHERE id <> OLD.id;

  IF v_remaining < 1 THEN
    RAISE EXCEPTION 'Sistemde en az bir Süper Admin kalmalıdır.';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_super_admins_prevent_self_delete ON public.super_admins;
CREATE TRIGGER trg_super_admins_prevent_self_delete
  BEFORE DELETE ON public.super_admins
  FOR EACH ROW EXECUTE FUNCTION public.prevent_super_admin_self_delete();

-- super_admins RLS politikalarını sıkılaştır
DROP POLICY IF EXISTS "super_admins_select" ON public.super_admins;
CREATE POLICY "super_admins_select" ON public.super_admins
  FOR SELECT TO authenticated
  USING (public.is_super_admin());

DROP POLICY IF EXISTS "super_admins_insert" ON public.super_admins;
CREATE POLICY "super_admins_insert" ON public.super_admins
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_founder_admin()
    OR (public.is_full_super_admin() AND is_founder = false AND can_manage_admins = false)
  );

DROP POLICY IF EXISTS "super_admins_update" ON public.super_admins;
CREATE POLICY "super_admins_update" ON public.super_admins
  FOR UPDATE TO authenticated
  USING (public.is_founder_admin())
  WITH CHECK (public.is_founder_admin());

DROP POLICY IF EXISTS "super_admins_delete" ON public.super_admins;
CREATE POLICY "super_admins_delete" ON public.super_admins
  FOR DELETE TO authenticated
  USING (
    lower(email) <> 'saidnumancaliskan1@gmail.com'
    AND is_founder = false
    AND lower(email) <> public.current_user_email()
    AND (
      public.is_founder_admin()
      OR (public.is_full_super_admin() AND can_manage_admins = false)
    )
  );

-- ============================================================================
-- 4. ADMIN ONAY HAVUZU (admin_change_requests) VE DEĞİŞTİRİLEMEZ AUDIT LOG
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.admin_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action_type text NOT NULL CHECK (
    action_type IN ('add_admin', 'remove_admin', 'grant_full_admin', 'revoke_full_admin')
  ),
  target_email text NOT NULL,
  target_full_name text NOT NULL,
  requested_by_email text NOT NULL,
  requested_by_name text NOT NULL,
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by_email text,
  decided_by_name text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_change_requests_status_created
  ON public.admin_change_requests (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  actor_email text NOT NULL,
  actor_name text NOT NULL,
  target_email text,
  target_name text,
  details text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
  ON public.admin_audit_logs (created_at DESC);

-- Audit log değiştirilemezlik trigger'ı (UPDATE / DELETE kesinlikle yasak)
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'İşlem geçmişi (audit log) kayıtları değiştirilemez veya silinemez.';
END;
$$;

DROP TRIGGER IF EXISTS trg_admin_audit_logs_immutable ON public.admin_audit_logs;
CREATE TRIGGER trg_admin_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.admin_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

ALTER TABLE public.admin_change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- admin_change_requests RLS:
-- Kurucu tüm talepleri görür.
-- Tam Yetkili, add_admin / remove_admin taleplerini (ve kendi gönderdiği talepleri) görür.
-- Standart Süper Admin yalnızca kendi gönderdiği talepleri görür.
-- Doğrudan INSERT / UPDATE / DELETE kapalıdır; tüm yazmalar SECURITY DEFINER RPC ile yapılır.
DROP POLICY IF EXISTS "admin_change_requests_select" ON public.admin_change_requests;
CREATE POLICY "admin_change_requests_select" ON public.admin_change_requests
  FOR SELECT TO authenticated
  USING (
    public.is_founder_admin()
    OR (
      public.is_full_super_admin()
      AND (
        action_type IN ('add_admin', 'remove_admin')
        OR lower(requested_by_email) = public.current_user_email()
      )
    )
    OR (
      public.is_super_admin()
      AND lower(requested_by_email) = public.current_user_email()
    )
  );

-- admin_audit_logs RLS: Süper Adminler yalnızca SELECT yapabilir; INSERT/UPDATE/DELETE kapalıdır
DROP POLICY IF EXISTS "admin_audit_logs_select" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_select" ON public.admin_audit_logs
  FOR SELECT TO authenticated
  USING (public.is_super_admin());

-- ============================================================================
-- 5. DRIVE & AYAR YETKİ SINIRLAMALARI + DÖNEM / ESKİ ÜYE SÜTUNLARI
-- ============================================================================

-- former_members.season_name sütunu (mevcut kayıtlar için default '2026-2027')
ALTER TABLE public.former_members
  ADD COLUMN IF NOT EXISTS season_name text NOT NULL DEFAULT '2026-2027';

CREATE INDEX IF NOT EXISTS idx_former_members_season_name
  ON public.former_members (season_name);

-- academic_terms ek Drive klasör/dosya sütunları
ALTER TABLE public.academic_terms
  ADD COLUMN IF NOT EXISTS teams_drive_folder_id text;

ALTER TABLE public.academic_terms
  ADD COLUMN IF NOT EXISTS master_excel_drive_file_name text;

ALTER TABLE public.academic_terms
  ADD COLUMN IF NOT EXISTS former_members_excel_drive_file_name text;

-- app_settings RLS: Okuma tüm Süper Adminlere açık, yazma YALNIZCA Kurucu veya Tam Yetkiliye açık
DROP POLICY IF EXISTS "app_settings_admin_all" ON public.app_settings;
DROP POLICY IF EXISTS "app_settings_select_admin" ON public.app_settings;
DROP POLICY IF EXISTS "app_settings_modify_full_admin" ON public.app_settings;

CREATE POLICY "app_settings_select_admin" ON public.app_settings
  FOR SELECT TO authenticated
  USING (public.is_super_admin());

CREATE POLICY "app_settings_modify_full_admin" ON public.app_settings
  FOR ALL TO authenticated
  USING (public.is_full_super_admin())
  WITH CHECK (public.is_full_super_admin());

-- academic_terms RLS: Okuma tüm Süper Adminlere açık, yazma YALNIZCA Kurucu veya Tam Yetkiliye açık
DROP POLICY IF EXISTS "academic_terms_admin_all" ON public.academic_terms;
DROP POLICY IF EXISTS "academic_terms_select_admin" ON public.academic_terms;
DROP POLICY IF EXISTS "academic_terms_modify_full_admin" ON public.academic_terms;

CREATE POLICY "academic_terms_select_admin" ON public.academic_terms
  FOR SELECT TO authenticated
  USING (public.is_super_admin());

CREATE POLICY "academic_terms_modify_full_admin" ON public.academic_terms
  FOR ALL TO authenticated
  USING (public.is_full_super_admin())
  WITH CHECK (public.is_full_super_admin());

-- teams tablosunda drive_file_id / drive_file_name değişikliği yalnızca Kurucu veya Tam Yetkiliye açık
CREATE OR REPLACE FUNCTION public.enforce_team_drive_write_permission()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (
    NEW.drive_file_id IS DISTINCT FROM OLD.drive_file_id
    OR NEW.drive_file_name IS DISTINCT FROM OLD.drive_file_name
  ) THEN
    IF public.current_user_email() <> '' AND NOT public.is_full_super_admin() THEN
      RAISE EXCEPTION 'Google Drive dosya ayarlarını yalnızca Kurucu veya Tam Yetkili Süper Admin güncelleyebilir.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_teams_enforce_drive_permission ON public.teams;
CREATE TRIGGER trg_teams_enforce_drive_permission
  BEFORE UPDATE ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.enforce_team_drive_write_permission();

-- ============================================================================
-- 6. MESAJ GİZLİLİĞİ (team_messages.recipient_email + RLS)
-- ============================================================================

ALTER TABLE public.team_messages
  ADD COLUMN IF NOT EXISTS recipient_email text;

CREATE INDEX IF NOT EXISTS idx_team_messages_recipient_email
  ON public.team_messages (lower(recipient_email))
  WHERE recipient_email IS NOT NULL;

DROP POLICY IF EXISTS "team_messages_select" ON public.team_messages;
CREATE POLICY "team_messages_select" ON public.team_messages
  FOR SELECT TO authenticated
  USING (
    (
      recipient_email IS NULL
      AND (
        public.is_super_admin()
        OR public.is_captain_of_team(team_id)
      )
    )
    OR (
      recipient_email IS NOT NULL
      AND (
        lower(sender_email) = public.current_user_email()
        OR lower(recipient_email) = public.current_user_email()
        OR public.is_founder_admin()
      )
    )
  );

-- ============================================================================
-- 7. GÜNCELLENEN VE YENİ RPC FONKSİYONLARI
-- ============================================================================

-- 7.1 get_my_access_profile() — is_founder ve can_manage_admins bilgilerini döndürür
CREATE OR REPLACE FUNCTION public.get_my_access_profile()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_super_admin record;
  v_captain_teams uuid[];
  v_member_teams uuid[];
  v_full_name text;
  v_primary_admin_name text;
BEGIN
  v_email := public.current_user_email();

  IF v_email = '' THEN
    RETURN jsonb_build_object(
      'role', 'unauthorized',
      'email', '',
      'full_name', '',
      'is_founder', false,
      'can_manage_admins', false,
      'captain_team_ids', '[]'::jsonb,
      'member_team_ids', '[]'::jsonb,
      'primary_super_admin_name', 'Süper Admin'
    );
  END IF;

  SELECT full_name INTO v_primary_admin_name
  FROM public.super_admins
  ORDER BY is_founder DESC, created_at ASC
  LIMIT 1;

  -- 1) Süper Admin kontrolü
  SELECT id, full_name, email, is_founder, can_manage_admins INTO v_super_admin
  FROM public.super_admins
  WHERE lower(email) = v_email
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'role', 'super_admin',
      'email', v_email,
      'full_name', v_super_admin.full_name,
      'is_founder', coalesce(v_super_admin.is_founder, false),
      'can_manage_admins', coalesce(v_super_admin.is_founder, false) OR coalesce(v_super_admin.can_manage_admins, false),
      'captain_team_ids', '[]'::jsonb,
      'member_team_ids', '[]'::jsonb,
      'primary_super_admin_name', coalesce(v_primary_admin_name, 'Süper Admin')
    );
  END IF;

  -- Tüm üye/kaptan olunan takımlar
  SELECT array_agg(DISTINCT team_id) INTO v_member_teams
  FROM public.members
  WHERE lower(email) = v_email;

  -- 2) Takım Kaptanı kontrolü
  SELECT array_agg(DISTINCT team_id) INTO v_captain_teams
  FROM public.members
  WHERE lower(email) = v_email
    AND role = 'Takım Kaptanı';

  IF v_captain_teams IS NOT NULL AND array_length(v_captain_teams, 1) > 0 THEN
    SELECT full_name INTO v_full_name
    FROM public.members
    WHERE lower(email) = v_email AND role = 'Takım Kaptanı'
    ORDER BY created_at ASC
    LIMIT 1;

    RETURN jsonb_build_object(
      'role', 'captain',
      'email', v_email,
      'full_name', coalesce(v_full_name, v_email),
      'is_founder', false,
      'can_manage_admins', false,
      'captain_team_ids', to_jsonb(v_captain_teams),
      'member_team_ids', to_jsonb(coalesce(v_member_teams, v_captain_teams)),
      'primary_super_admin_name', coalesce(v_primary_admin_name, 'Süper Admin')
    );
  END IF;

  -- 3) Normal Üye / Birim Başkanı kontrolü
  IF v_member_teams IS NOT NULL AND array_length(v_member_teams, 1) > 0 THEN
    SELECT full_name INTO v_full_name
    FROM public.members
    WHERE lower(email) = v_email
    ORDER BY created_at ASC
    LIMIT 1;

    RETURN jsonb_build_object(
      'role', 'member',
      'email', v_email,
      'full_name', coalesce(v_full_name, v_email),
      'is_founder', false,
      'can_manage_admins', false,
      'captain_team_ids', '[]'::jsonb,
      'member_team_ids', to_jsonb(v_member_teams),
      'primary_super_admin_name', coalesce(v_primary_admin_name, 'Süper Admin')
    );
  END IF;

  -- 4) Yetkisiz Erişim
  RETURN jsonb_build_object(
    'role', 'unauthorized',
    'email', v_email,
    'full_name', '',
    'is_founder', false,
    'can_manage_admins', false,
    'captain_team_ids', '[]'::jsonb,
    'member_team_ids', '[]'::jsonb,
    'primary_super_admin_name', ''
  );
END;
$$;

-- 7.2 get_super_admin_contacts() — is_founder döndürür, Kurucu her zaman en üstte
DROP FUNCTION IF EXISTS public.get_super_admin_contacts();
CREATE OR REPLACE FUNCTION public.get_super_admin_contacts()
RETURNS TABLE (
  full_name text,
  email text,
  is_founder boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.current_user_email() = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT sa.full_name, sa.email, sa.is_founder
  FROM public.super_admins sa
  ORDER BY sa.is_founder DESC, sa.full_name ASC;
END;
$$;

-- 7.3 archive_and_delete_member() — aktif dönemin adını season_name olarak kaydeder
CREATE OR REPLACE FUNCTION public.archive_and_delete_member(p_member_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_email text;
  v_member public.members%ROWTYPE;
  v_tc_no text;
  v_team_name text;
  v_team_category text;
  v_season_name text;
  v_former_id uuid;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Bu işlem yalnızca Süper Admin tarafından yapılabilir.';
  END IF;

  v_admin_email := public.current_user_email();

  SELECT * INTO v_member
  FROM public.members
  WHERE id = p_member_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Silinecek üye bulunamadı.';
  END IF;

  SELECT mpi.tc_no INTO v_tc_no
  FROM public.member_private_info mpi
  WHERE mpi.member_id = v_member.id;

  SELECT t.name, coalesce(t.category, '')
  INTO v_team_name, v_team_category
  FROM public.teams t
  WHERE t.id = v_member.team_id;

  SELECT at.label INTO v_season_name
  FROM public.academic_terms at
  WHERE at.is_active = true
  LIMIT 1;

  INSERT INTO public.former_members (
    full_name, tc_no, role, phone, email, student_no, department,
    isg_status, isg_form_link, team_id, team_name, team_category,
    joined_at, left_at, removed_by_email, season_name
  ) VALUES (
    v_member.full_name, v_tc_no, v_member.role::text, v_member.phone,
    v_member.email, v_member.student_no, v_member.department,
    v_member.isg_status, v_member.isg_form_link, v_member.team_id,
    coalesce(v_team_name, 'Bilinmeyen Takım'), coalesce(v_team_category, ''),
    v_member.created_at, now(), v_admin_email, coalesce(v_season_name, '2026-2027')
  )
  RETURNING id INTO v_former_id;

  DELETE FROM public.members WHERE id = v_member.id;

  RETURN jsonb_build_object(
    'archived_member_id', p_member_id,
    'former_member_id', v_former_id
  );
END;
$$;

-- 7.4 send_team_message() — hedef Süper Admin (recipient_email) desteği
DROP FUNCTION IF EXISTS public.send_team_message(uuid, text);
CREATE OR REPLACE FUNCTION public.send_team_message(
  p_team_id uuid,
  p_content text,
  p_recipient_email text DEFAULT NULL
)
RETURNS public.team_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_content text;
  v_recipient text;
  v_sender_name text;
  v_sender_role text;
  v_read_admin boolean;
  v_read_captain boolean;
  v_msg public.team_messages;
BEGIN
  v_email := public.current_user_email();
  IF v_email = '' THEN
    RAISE EXCEPTION 'Oturum doğrulanamadı.';
  END IF;

  v_content := trim(coalesce(p_content, ''));
  IF char_length(v_content) = 0 THEN
    RAISE EXCEPTION 'Mesaj içeriği boş olamaz.';
  END IF;
  IF char_length(v_content) > 1000 THEN
    RAISE EXCEPTION 'Mesaj en fazla 1000 karakter olabilir.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.teams WHERE id = p_team_id) THEN
    RAISE EXCEPTION 'Takım bulunamadı.';
  END IF;

  v_recipient := NULLIF(lower(trim(coalesce(p_recipient_email, ''))), '');
  IF v_recipient IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.super_admins WHERE lower(email) = v_recipient) THEN
      RAISE EXCEPTION 'Seçilen alıcı aktif bir Süper Admin değil.';
    END IF;
  END IF;

  IF public.is_super_admin() THEN
    v_sender_role := 'super_admin';
    SELECT full_name INTO v_sender_name
    FROM public.super_admins
    WHERE lower(email) = v_email
    LIMIT 1;
    v_read_admin := CASE WHEN v_recipient IS NOT NULL AND v_recipient <> v_email THEN false ELSE true END;
    v_read_captain := CASE WHEN v_recipient IS NOT NULL THEN true ELSE false END;
  ELSIF public.is_captain_of_team(p_team_id) THEN
    v_sender_role := 'captain';
    SELECT full_name INTO v_sender_name
    FROM public.members
    WHERE team_id = p_team_id AND lower(email) = v_email AND role = 'Takım Kaptanı'
    LIMIT 1;
    v_read_admin := false;
    v_read_captain := true;
  ELSE
    RAISE EXCEPTION 'Bu takımın mesajlaşma kanalına erişim yetkiniz yok.';
  END IF;

  INSERT INTO public.team_messages (
    team_id, sender_email, sender_name, sender_role, content,
    read_by_admin, read_by_captain, recipient_email
  ) VALUES (
    p_team_id, v_email, coalesce(v_sender_name, v_email), v_sender_role, v_content,
    v_read_admin, v_read_captain, v_recipient
  )
  RETURNING * INTO v_msg;

  RETURN v_msg;
END;
$$;

-- 7.5 mark_team_messages_read() — yalnızca kullanıcının görebildiği mesajları okundu işaretler
CREATE OR REPLACE FUNCTION public.mark_team_messages_read(p_team_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_updated integer := 0;
BEGIN
  v_email := public.current_user_email();
  IF public.is_super_admin() THEN
    UPDATE public.team_messages
    SET read_by_admin = true
    WHERE team_id = p_team_id
      AND read_by_admin = false
      AND (
        recipient_email IS NULL
        OR lower(recipient_email) = v_email
        OR lower(sender_email) = v_email
        OR public.is_founder_admin()
      );
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    RETURN v_updated;
  ELSIF public.is_captain_of_team(p_team_id) THEN
    UPDATE public.team_messages
    SET read_by_captain = true
    WHERE team_id = p_team_id
      AND read_by_captain = false
      AND (
        recipient_email IS NULL
        OR lower(sender_email) = v_email
      );
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    RETURN v_updated;
  ELSE
    RAISE EXCEPTION 'Bu takımın mesajlarına erişim yetkiniz yok.';
  END IF;
END;
$$;

-- 7.6 Süper Admin Yönetimi RPC'leri (Hiyerarşi + Kota + Onay Havuzu + Audit Log)

CREATE OR REPLACE FUNCTION public.admin_add_super_admin(
  p_full_name text,
  p_email text,
  p_can_manage_admins boolean DEFAULT false,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.super_admins%ROWTYPE;
  v_clean_name text;
  v_clean_email text;
  v_clean_note text;
  v_new_admin public.super_admins%ROWTYPE;
  v_req public.admin_change_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_actor
  FROM public.super_admins
  WHERE lower(email) = public.current_user_email()
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bu işlem yalnızca Süper Admin tarafından yapılabilir.';
  END IF;

  v_clean_name := trim(coalesce(p_full_name, ''));
  v_clean_email := lower(trim(coalesce(p_email, '')));
  v_clean_note := NULLIF(trim(coalesce(p_note, '')), '');

  IF v_clean_name = '' THEN
    RAISE EXCEPTION 'Ad-Soyad alanı boş olamaz.';
  END IF;
  IF v_clean_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Geçerli bir e-posta adresi giriniz.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.super_admins WHERE lower(email) = v_clean_email) THEN
    RAISE EXCEPTION 'Bu e-posta adresi zaten Süper Admin olarak kayıtlı.';
  END IF;

  -- Kurucu doğrudan ekleyebilir (Tam Yetkili veya Standart)
  IF v_actor.is_founder THEN
    INSERT INTO public.super_admins (full_name, email, is_founder, can_manage_admins)
    VALUES (v_clean_name, v_clean_email, false, coalesce(p_can_manage_admins, false))
    RETURNING * INTO v_new_admin;

    INSERT INTO public.admin_audit_logs (
      event_type, actor_email, actor_name, target_email, target_name, details
    ) VALUES (
      'admin_added',
      v_actor.email,
      v_actor.full_name,
      v_new_admin.email,
      v_new_admin.full_name,
      CASE WHEN v_new_admin.can_manage_admins THEN 'Tam Yetkili Süper Admin olarak doğrudan eklendi.'
           ELSE 'Standart Süper Admin olarak doğrudan eklendi.' END
    );

    RETURN jsonb_build_object('mode', 'applied', 'admin', to_jsonb(v_new_admin));
  END IF;

  -- Tam Yetkili doğrudan yalnızca Standart Süper Admin ekleyebilir
  IF v_actor.can_manage_admins THEN
    IF coalesce(p_can_manage_admins, false) = true THEN
      RAISE EXCEPTION 'Tam Yetkili statüsü yalnızca Kurucu Süper Admin tarafından verilebilir.';
    END IF;

    INSERT INTO public.super_admins (full_name, email, is_founder, can_manage_admins)
    VALUES (v_clean_name, v_clean_email, false, false)
    RETURNING * INTO v_new_admin;

    INSERT INTO public.admin_audit_logs (
      event_type, actor_email, actor_name, target_email, target_name, details
    ) VALUES (
      'admin_added',
      v_actor.email,
      v_actor.full_name,
      v_new_admin.email,
      v_new_admin.full_name,
      'Tam Yetkili tarafından Standart Süper Admin olarak doğrudan eklendi.'
    );

    RETURN jsonb_build_object('mode', 'applied', 'admin', to_jsonb(v_new_admin));
  END IF;

  -- Standart Süper Admin: onay havuzuna talep oluşturur
  IF EXISTS (
    SELECT 1 FROM public.admin_change_requests
    WHERE status = 'pending'
      AND action_type = 'add_admin'
      AND lower(target_email) = v_clean_email
  ) THEN
    RAISE EXCEPTION 'Bu kişi için zaten onay bekleyen bir admin ekleme talebi bulunuyor.';
  END IF;

  INSERT INTO public.admin_change_requests (
    action_type, target_email, target_full_name,
    requested_by_email, requested_by_name, note, status
  ) VALUES (
    'add_admin', v_clean_email, v_clean_name,
    v_actor.email, v_actor.full_name, v_clean_note, 'pending'
  )
  RETURNING * INTO v_req;

  INSERT INTO public.admin_audit_logs (
    event_type, actor_email, actor_name, target_email, target_name, details
  ) VALUES (
    'request_created',
    v_actor.email,
    v_actor.full_name,
    v_clean_email,
    v_clean_name,
    'Süper Admin ekleme onay talebi oluşturuldu.'
  );

  RETURN jsonb_build_object('mode', 'requested', 'request', to_jsonb(v_req));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_remove_super_admin(
  p_admin_id uuid,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.super_admins%ROWTYPE;
  v_target public.super_admins%ROWTYPE;
  v_clean_note text;
  v_req public.admin_change_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_actor
  FROM public.super_admins
  WHERE lower(email) = public.current_user_email()
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bu işlem yalnızca Süper Admin tarafından yapılabilir.';
  END IF;

  SELECT * INTO v_target
  FROM public.super_admins
  WHERE id = p_admin_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Süper Admin kaydı bulunamadı.';
  END IF;

  IF v_target.is_founder OR lower(v_target.email) = 'saidnumancaliskan1@gmail.com' THEN
    RAISE EXCEPTION 'Kurucu Süper Admin hesabı hiçbir koşulda silinemez.';
  END IF;

  IF lower(v_target.email) = lower(v_actor.email) THEN
    RAISE EXCEPTION 'Kendi Süper Admin hesabınızı silemezsiniz.';
  END IF;

  v_clean_note := NULLIF(trim(coalesce(p_note, '')), '');

  -- Kurucu herkesi doğrudan silebilir; Tam Yetkili yalnızca Standart Süper Admini doğrudan silebilir
  IF v_actor.is_founder OR (v_actor.can_manage_admins AND NOT v_target.can_manage_admins) THEN
    DELETE FROM public.super_admins WHERE id = v_target.id;

    INSERT INTO public.admin_audit_logs (
      event_type, actor_email, actor_name, target_email, target_name, details
    ) VALUES (
      'admin_removed',
      v_actor.email,
      v_actor.full_name,
      v_target.email,
      v_target.full_name,
      CASE WHEN v_actor.is_founder THEN 'Kurucu tarafından Süper Admin yetkisi kaldırıldı.'
           ELSE 'Tam Yetkili tarafından Standart Süper Admin yetkisi kaldırıldı.' END
    );

    RETURN jsonb_build_object('mode', 'applied', 'removed_email', v_target.email);
  END IF;

  -- Diğer durumlar (Standart Admin silme talebi veya Tam Yetkili'nin başka bir Tam Yetkiliyi silme talebi)
  IF EXISTS (
    SELECT 1 FROM public.admin_change_requests
    WHERE status = 'pending'
      AND action_type = 'remove_admin'
      AND lower(target_email) = lower(v_target.email)
  ) THEN
    RAISE EXCEPTION 'Bu kişi için zaten onay bekleyen bir admin silme talebi bulunuyor.';
  END IF;

  INSERT INTO public.admin_change_requests (
    action_type, target_email, target_full_name,
    requested_by_email, requested_by_name, note, status
  ) VALUES (
    'remove_admin', v_target.email, v_target.full_name,
    v_actor.email, v_actor.full_name, v_clean_note, 'pending'
  )
  RETURNING * INTO v_req;

  INSERT INTO public.admin_audit_logs (
    event_type, actor_email, actor_name, target_email, target_name, details
  ) VALUES (
    'request_created',
    v_actor.email,
    v_actor.full_name,
    v_target.email,
    v_target.full_name,
    'Süper Admin silme onay talebi oluşturuldu.'
  );

  RETURN jsonb_build_object('mode', 'requested', 'request', to_jsonb(v_req));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_full_admin(
  p_admin_id uuid,
  p_can_manage_admins boolean,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.super_admins%ROWTYPE;
  v_target public.super_admins%ROWTYPE;
  v_action_type text;
  v_clean_note text;
  v_req public.admin_change_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_actor
  FROM public.super_admins
  WHERE lower(email) = public.current_user_email()
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bu işlem yalnızca Süper Admin tarafından yapılabilir.';
  END IF;

  SELECT * INTO v_target
  FROM public.super_admins
  WHERE id = p_admin_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Süper Admin kaydı bulunamadı.';
  END IF;

  IF v_target.is_founder OR lower(v_target.email) = 'saidnumancaliskan1@gmail.com' THEN
    RAISE EXCEPTION 'Kurucu Süper Admin yetkisi değiştirilemez.';
  END IF;

  IF v_target.can_manage_admins = p_can_manage_admins THEN
    RAISE EXCEPTION 'Bu kullanıcının yetki düzeyi zaten seçilen durumda.';
  END IF;

  v_clean_note := NULLIF(trim(coalesce(p_note, '')), '');

  -- Yalnızca Kurucu doğrudan değiştirebilir
  IF v_actor.is_founder THEN
    UPDATE public.super_admins
    SET can_manage_admins = p_can_manage_admins
    WHERE id = v_target.id
    RETURNING * INTO v_target;

    INSERT INTO public.admin_audit_logs (
      event_type, actor_email, actor_name, target_email, target_name, details
    ) VALUES (
      CASE WHEN p_can_manage_admins THEN 'full_admin_granted' ELSE 'full_admin_revoked' END,
      v_actor.email,
      v_actor.full_name,
      v_target.email,
      v_target.full_name,
      CASE WHEN p_can_manage_admins THEN 'Kurucu tarafından Tam Yetkili yapıldı.'
           ELSE 'Kurucu tarafından Standart Süper Admin düzeyine çekildi.' END
    );

    RETURN jsonb_build_object('mode', 'applied', 'admin', to_jsonb(v_target));
  END IF;

  -- Tam Yetkili başka bir adminin yetkisini değiştirmek isterse YALNIZCA Kurucu onayına talep düşer
  IF NOT v_actor.can_manage_admins THEN
    RAISE EXCEPTION 'Tam Yetkili yetki değişikliği talebi yalnızca Tam Yetkili veya Kurucu tarafından başlatılabilir.';
  END IF;

  v_action_type := CASE WHEN p_can_manage_admins THEN 'grant_full_admin' ELSE 'revoke_full_admin' END;

  IF EXISTS (
    SELECT 1 FROM public.admin_change_requests
    WHERE status = 'pending'
      AND action_type = v_action_type
      AND lower(target_email) = lower(v_target.email)
  ) THEN
    RAISE EXCEPTION 'Bu kişi için zaten Kurucu onayında bekleyen bir yetki talebi var.';
  END IF;

  INSERT INTO public.admin_change_requests (
    action_type, target_email, target_full_name,
    requested_by_email, requested_by_name, note, status
  ) VALUES (
    v_action_type, v_target.email, v_target.full_name,
    v_actor.email, v_actor.full_name, v_clean_note, 'pending'
  )
  RETURNING * INTO v_req;

  INSERT INTO public.admin_audit_logs (
    event_type, actor_email, actor_name, target_email, target_name, details
  ) VALUES (
    'request_created',
    v_actor.email,
    v_actor.full_name,
    v_target.email,
    v_target.full_name,
    CASE WHEN p_can_manage_admins THEN 'Tam Yetkili yapma talebi Kurucu onayına gönderildi.'
         ELSE 'Tam Yetkili yetkisini alma talebi Kurucu onayına gönderildi.' END
  );

  RETURN jsonb_build_object('mode', 'requested', 'request', to_jsonb(v_req));
END;
$$;

-- 7.7 Atomik Admin Talep Onay / Reddetme RPC'si (Tek Müdahale Kilidi — FOR UPDATE)
CREATE OR REPLACE FUNCTION public.resolve_admin_change_request(
  p_request_id uuid,
  p_decision text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor public.super_admins%ROWTYPE;
  v_req public.admin_change_requests%ROWTYPE;
  v_target public.super_admins%ROWTYPE;
  v_details text;
BEGIN
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Geçersiz karar: %', p_decision;
  END IF;

  SELECT * INTO v_actor
  FROM public.super_admins
  WHERE lower(email) = public.current_user_email()
  LIMIT 1;

  IF NOT FOUND OR NOT (v_actor.is_founder OR v_actor.can_manage_admins) THEN
    RAISE EXCEPTION 'Admin taleplerini yalnızca Kurucu veya Tam Yetkili Süper Admin sonuçlandırabilir.';
  END IF;

  -- Atomik kilitleme (race-condition koruması)
  SELECT * INTO v_req
  FROM public.admin_change_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Admin değişiklik talebi bulunamadı.';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Bu talep zaten sonuçlandırıldı.';
  END IF;

  -- Kademe yetki doğrulaması
  IF v_req.action_type IN ('grant_full_admin', 'revoke_full_admin') AND NOT v_actor.is_founder THEN
    RAISE EXCEPTION 'Tam Yetkili yetki değişikliği talepleri yalnızca Kurucu Süper Admin tarafından sonuçlandırılabilir.';
  END IF;

  IF lower(v_req.target_email) = 'saidnumancaliskan1@gmail.com' THEN
    RAISE EXCEPTION 'Kurucu Süper Admin üzerinde bu işlem yapılamaz.';
  END IF;

  IF v_req.action_type = 'remove_admin' THEN
    SELECT * INTO v_target
    FROM public.super_admins
    WHERE lower(email) = lower(v_req.target_email)
    FOR UPDATE;

    IF FOUND AND v_target.can_manage_admins AND NOT v_actor.is_founder THEN
      RAISE EXCEPTION 'Tam Yetkili bir Süper Admini silme talebi yalnızca Kurucu tarafından sonuçlandırılabilir.';
    END IF;
  END IF;

  -- Onaylandıysa işlemi uygula
  IF p_decision = 'approved' THEN
    IF v_req.action_type = 'add_admin' THEN
      IF EXISTS (SELECT 1 FROM public.super_admins WHERE lower(email) = lower(v_req.target_email)) THEN
        RAISE EXCEPTION 'Hedef e-posta zaten Süper Admin olarak kayıtlı.';
      END IF;
      INSERT INTO public.super_admins (full_name, email, is_founder, can_manage_admins)
      VALUES (v_req.target_full_name, lower(v_req.target_email), false, false);
      v_details := 'Admin ekleme talebi onaylandı ve Standart Süper Admin eklendi.';

    ELSIF v_req.action_type = 'remove_admin' THEN
      IF NOT EXISTS (SELECT 1 FROM public.super_admins WHERE lower(email) = lower(v_req.target_email)) THEN
        RAISE EXCEPTION 'Silinmek istenen Süper Admin kaydı artık mevcut değil.';
      END IF;
      DELETE FROM public.super_admins WHERE lower(email) = lower(v_req.target_email);
      v_details := 'Admin silme talebi onaylandı ve Süper Admin kaldırıldı.';

    ELSIF v_req.action_type = 'grant_full_admin' THEN
      UPDATE public.super_admins
      SET can_manage_admins = true
      WHERE lower(email) = lower(v_req.target_email);
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Hedef Süper Admin bulunamadı.';
      END IF;
      v_details := 'Tam Yetkili yapma talebi Kurucu tarafından onaylandı.';

    ELSIF v_req.action_type = 'revoke_full_admin' THEN
      UPDATE public.super_admins
      SET can_manage_admins = false
      WHERE lower(email) = lower(v_req.target_email);
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Hedef Süper Admin bulunamadı.';
      END IF;
      v_details := 'Tam Yetkili yetkisini alma talebi Kurucu tarafından onaylandı.';
    END IF;
  ELSE
    v_details := CASE v_req.action_type
      WHEN 'add_admin' THEN 'Admin ekleme talebi reddedildi.'
      WHEN 'remove_admin' THEN 'Admin silme talebi reddedildi.'
      WHEN 'grant_full_admin' THEN 'Tam Yetkili yapma talebi reddedildi.'
      WHEN 'revoke_full_admin' THEN 'Tam Yetkili yetkisini alma talebi reddedildi.'
      ELSE 'Admin talebi reddedildi.'
    END;
  END IF;

  UPDATE public.admin_change_requests
  SET
    status = p_decision,
    decided_by_email = v_actor.email,
    decided_by_name = v_actor.full_name,
    decided_at = now()
  WHERE id = p_request_id
  RETURNING * INTO v_req;

  INSERT INTO public.admin_audit_logs (
    event_type, actor_email, actor_name, target_email, target_name, details
  ) VALUES (
    CASE WHEN p_decision = 'approved' THEN 'request_approved' ELSE 'request_rejected' END,
    v_actor.email,
    v_actor.full_name,
    v_req.target_email,
    v_req.target_full_name,
    v_details
  );

  RETURN to_jsonb(v_req);
END;
$$;

-- 7.8 transition_to_new_academic_term() — Yalnızca Kurucu veya Tam Yetkili + season_name snapshot
CREATE OR REPLACE FUNCTION public.transition_to_new_academic_term(
  p_next_label text,
  p_reset_isg boolean DEFAULT true,
  p_reset_team_status boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_email text;
  v_active_term public.academic_terms%ROWTYPE;
  v_next_label text;
  v_start_year integer;
  v_end_year integer;
  v_teams_snapshot jsonb;
  v_former_snapshot jsonb;
  v_snapshot_id uuid;
  v_new_term public.academic_terms%ROWTYPE;
BEGIN
  IF NOT public.is_full_super_admin() THEN
    RAISE EXCEPTION 'Yeni döneme geçiş yalnızca Kurucu veya Tam Yetkili Süper Admin tarafından yapılabilir.';
  END IF;

  v_admin_email := public.current_user_email();
  v_next_label := trim(coalesce(p_next_label, ''));

  IF v_next_label !~ '^[0-9]{4}-[0-9]{4}$' THEN
    RAISE EXCEPTION 'Yeni dönem adı YYYY-YYYY biçiminde olmalıdır (örn. 2027-2028).';
  END IF;

  v_start_year := split_part(v_next_label, '-', 1)::integer;
  v_end_year := split_part(v_next_label, '-', 2)::integer;

  IF v_end_year <> v_start_year + 1 THEN
    RAISE EXCEPTION 'Dönem bitiş yılı, başlangıç yılından 1 fazla olmalıdır (örn. 2027-2028).';
  END IF;

  IF EXISTS (SELECT 1 FROM public.academic_terms WHERE label = v_next_label) THEN
    RAISE EXCEPTION '"%" dönemi zaten kayıtlı.', v_next_label;
  END IF;

  SELECT * INTO v_active_term
  FROM public.academic_terms
  WHERE is_active = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aktif dönem kaydı bulunamadı.';
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'category', t.category,
        'status', t.status,
        'contact_note', t.contact_note,
        'drive_file_id', t.drive_file_id,
        'drive_file_name', t.drive_file_name,
        'member_count', coalesce(ms.member_count, 0),
        'isg_completed_count', coalesce(ms.isg_completed_count, 0),
        'captains', coalesce(ms.captains, '[]'::jsonb),
        'members', coalesce(ms.members, '[]'::jsonb)
      )
      ORDER BY t.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_teams_snapshot
  FROM public.teams t
  LEFT JOIN LATERAL (
    SELECT
      count(*)::integer AS member_count,
      count(*) FILTER (WHERE m.isg_status = true)::integer AS isg_completed_count,
      coalesce(
        jsonb_agg(m.full_name ORDER BY m.full_name ASC)
          FILTER (WHERE m.role = 'Takım Kaptanı'),
        '[]'::jsonb
      ) AS captains,
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', m.id,
            'full_name', m.full_name,
            'role', m.role::text,
            'phone', m.phone,
            'email', m.email,
            'student_no', m.student_no,
            'department', m.department,
            'isg_status', m.isg_status,
            'isg_form_link', m.isg_form_link,
            'tc_no', mpi.tc_no,
            'created_at', m.created_at
          )
          ORDER BY
            CASE WHEN m.role = 'Takım Kaptanı' THEN 0 ELSE 1 END,
            m.full_name ASC
        ),
        '[]'::jsonb
      ) AS members
    FROM public.members m
    LEFT JOIN public.member_private_info mpi ON mpi.member_id = m.id
    WHERE m.team_id = t.id
  ) ms ON true;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', fm.id,
        'full_name', fm.full_name,
        'tc_no', fm.tc_no,
        'role', fm.role,
        'phone', fm.phone,
        'email', fm.email,
        'student_no', fm.student_no,
        'department', fm.department,
        'isg_status', fm.isg_status,
        'isg_form_link', fm.isg_form_link,
        'team_id', fm.team_id,
        'team_name', fm.team_name,
        'team_category', fm.team_category,
        'season_name', fm.season_name,
        'joined_at', fm.joined_at,
        'left_at', fm.left_at,
        'removed_by_email', fm.removed_by_email
      )
      ORDER BY fm.left_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_former_snapshot
  FROM public.former_members fm;

  INSERT INTO public.term_snapshots (
    term_id,
    term_label,
    teams_snapshot,
    former_members_snapshot,
    created_by_email
  ) VALUES (
    v_active_term.id,
    v_active_term.label,
    v_teams_snapshot,
    v_former_snapshot,
    v_admin_email
  )
  RETURNING id INTO v_snapshot_id;

  UPDATE public.academic_terms
  SET is_active = false, closed_at = now()
  WHERE id = v_active_term.id;

  INSERT INTO public.academic_terms (label, start_year, end_year, is_active)
  VALUES (v_next_label, v_start_year, v_end_year, true)
  RETURNING * INTO v_new_term;

  IF coalesce(p_reset_isg, true) THEN
    UPDATE public.members
    SET isg_status = false, isg_form_link = NULL;
  END IF;

  IF coalesce(p_reset_team_status, true) THEN
    UPDATE public.teams
    SET status = 'Belirsiz'
    WHERE status = 'Aktif';
  END IF;

  UPDATE public.teams
  SET drive_file_id = NULL, drive_file_name = NULL;

  RETURN jsonb_build_object(
    'closed_term_id', v_active_term.id,
    'closed_term_label', v_active_term.label,
    'snapshot_id', v_snapshot_id,
    'new_term', to_jsonb(v_new_term)
  );
END;
$$;

-- ============================================================================
-- 8. REALTIME YAYINI (admin_change_requests & admin_audit_logs)
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_change_requests;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_audit_logs;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END
$$;
