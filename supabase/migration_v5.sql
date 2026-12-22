-- ============================================================================
-- MMK Yönetim Paneli — v5 Veritabanı Geçişi (Idempotent)
-- Mevcut verileri KORUR; hiçbir tabloyu silmez.
--
-- İçerik:
--   1. members tablosu: email NOT NULL kaldırılır, boş stringler NULL yapılır,
--      secondary_email sütunu, normalize/terfi trigger'ı, CHECK kısıtları ve indeks eklenir.
--   2. former_members tablosu: secondary_email sütunu eklenir (yalnızca DELETE ile doldurulur).
--   3. Tüm yetki yardımcıları, RLS politikaları ve RPC'ler (email OR secondary_email)
--      eşleştirmesi ve UPDATE != former_members güvencesi ile güncellenir.
-- ============================================================================

-- ============================================================================
-- 1. MEMBERS & FORMER_MEMBERS ŞEMA GÜNCELLEMELERİ
-- ============================================================================

ALTER TABLE public.members
  ALTER COLUMN email DROP NOT NULL;

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS secondary_email text;

ALTER TABLE public.former_members
  ADD COLUMN IF NOT EXISTS secondary_email text;

-- Mevcut boş string değerlerini NULL'a ve dolu değerleri lowercase + trim'e normalize et
UPDATE public.members
SET
  email = NULLIF(lower(trim(coalesce(email, ''))), ''),
  secondary_email = NULLIF(lower(trim(coalesce(secondary_email, ''))), '')
WHERE email IS NOT NULL OR secondary_email IS NOT NULL;

-- Yetim secondary_email varsa (email NULL, secondary_email dolu) ana e-postaya terfi ettir
UPDATE public.members
SET
  email = secondary_email,
  secondary_email = NULL
WHERE email IS NULL
  AND secondary_email IS NOT NULL;

-- Ana e-posta ile ek e-posta aynıysa ikincili temizle (mevcut veri güvenliği)
UPDATE public.members
SET secondary_email = NULL
WHERE email IS NOT NULL
  AND secondary_email IS NOT NULL
  AND lower(trim(email)) = lower(trim(secondary_email));

-- CHECK kısıtları (idempotent)
ALTER TABLE public.members
  DROP CONSTRAINT IF EXISTS chk_members_captain_email;

ALTER TABLE public.members
  ADD CONSTRAINT chk_members_captain_email
  CHECK (
    role <> 'Takım Kaptanı'
    OR (email IS NOT NULL AND length(trim(email)) > 0)
  );

ALTER TABLE public.members
  DROP CONSTRAINT IF EXISTS chk_members_distinct_emails;

ALTER TABLE public.members
  ADD CONSTRAINT chk_members_distinct_emails
  CHECK (
    secondary_email IS NULL
    OR email IS NULL
    OR lower(trim(secondary_email)) <> lower(trim(email))
  );

-- secondary_email indeksi
CREATE INDEX IF NOT EXISTS idx_members_secondary_email_lower
  ON public.members (lower(secondary_email))
  WHERE secondary_email IS NOT NULL;

-- ============================================================================
-- 2. MEMBERS E-POSTA NORMALİZASYON & YETİM EK MAİL TERFİ TETİKLEYİCİSİ
-- ============================================================================

CREATE OR REPLACE FUNCTION public.normalize_member_emails()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.email := NULLIF(lower(trim(coalesce(NEW.email, ''))), '');
  NEW.secondary_email := NULLIF(lower(trim(coalesce(NEW.secondary_email, ''))), '');

  -- Ana e-posta boş, ek e-posta doluysa ek e-postayı otomatik olarak ana e-postaya taşı
  IF NEW.email IS NULL AND NEW.secondary_email IS NOT NULL THEN
    NEW.email := NEW.secondary_email;
    NEW.secondary_email := NULL;
  END IF;

  -- Aynı e-posta kontrolü (CHECK kısıtından önce açıklayıcı Türkçe hata)
  IF NEW.email IS NOT NULL AND NEW.secondary_email IS NOT NULL AND NEW.email = NEW.secondary_email THEN
    RAISE EXCEPTION 'Ana e-posta ve ek e-posta aynı olamaz.';
  END IF;

  -- Format doğrulaması (doluysa geçerli e-posta olmalı)
  IF NEW.email IS NOT NULL AND NEW.email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Geçerli bir ana e-posta adresi giriniz.';
  END IF;

  IF NEW.secondary_email IS NOT NULL AND NEW.secondary_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Geçerli bir ek e-posta adresi giriniz.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_members_normalize_email ON public.members;
CREATE TRIGGER trg_members_normalize_email
  BEFORE INSERT OR UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.normalize_member_emails();

-- Kaptan kuralları trigger'ını secondary_email değişiminde de kapsayacak şekilde yenile
DROP TRIGGER IF EXISTS trg_members_enforce_captain_rules ON public.members;
CREATE CONSTRAINT TRIGGER trg_members_enforce_captain_rules
  AFTER INSERT OR UPDATE OF role, team_id, email, secondary_email ON public.members
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.enforce_captain_rules();

-- ============================================================================
-- 3. YETKİ YARDIMCI FONKSİYONLARI (email OR secondary_email)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_captain_of_team(p_team_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.members m
    WHERE m.team_id = p_team_id
      AND m.role = 'Takım Kaptanı'
      AND public.current_user_email() <> ''
      AND (
        (m.email IS NOT NULL AND lower(m.email) = public.current_user_email())
        OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = public.current_user_email())
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_member_of_team(p_team_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.members m
    WHERE m.team_id = p_team_id
      AND public.current_user_email() <> ''
      AND (
        (m.email IS NOT NULL AND lower(m.email) = public.current_user_email())
        OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = public.current_user_email())
      )
  );
$$;

-- ============================================================================
-- 4. RLS POLİTİKALARI (members & team_messages)
-- ============================================================================

DROP POLICY IF EXISTS "members_select" ON public.members;
CREATE POLICY "members_select" ON public.members
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_captain_of_team(team_id)
    OR (
      public.current_user_email() <> ''
      AND (
        (email IS NOT NULL AND lower(email) = public.current_user_email())
        OR (secondary_email IS NOT NULL AND lower(secondary_email) = public.current_user_email())
      )
    )
  );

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
        OR (
          sender_role = 'captain'
          AND public.current_user_email() <> ''
          AND EXISTS (
            SELECT 1
            FROM public.members m
            WHERE m.team_id = team_messages.team_id
              AND m.role = 'Takım Kaptanı'
              AND (
                (m.email IS NOT NULL AND lower(m.email) = public.current_user_email())
                OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = public.current_user_email())
              )
              AND (
                (m.email IS NOT NULL AND lower(m.email) = lower(team_messages.sender_email))
                OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = lower(team_messages.sender_email))
              )
          )
        )
      )
    )
  );

-- ============================================================================
-- 5. RPC FONKSİYONLARI (Çift E-posta + Düzenleme Güvenliği)
-- ============================================================================

-- 5.1 get_my_access_profile() — email OR secondary_email ile tek kişi çözümleme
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

  -- 1) Süper Admin kontrolü (yalnızca tek e-posta)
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

  -- Tüm üye/kaptan olunan takımlar (Ana veya Ek E-posta ile)
  SELECT array_agg(DISTINCT m.team_id) INTO v_member_teams
  FROM public.members m
  WHERE (m.email IS NOT NULL AND lower(m.email) = v_email)
     OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_email);

  -- 2) Takım Kaptanı kontrolü (Ana veya Ek E-posta ile)
  SELECT array_agg(DISTINCT m.team_id) INTO v_captain_teams
  FROM public.members m
  WHERE m.role = 'Takım Kaptanı'
    AND (
      (m.email IS NOT NULL AND lower(m.email) = v_email)
      OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_email)
    );

  IF v_captain_teams IS NOT NULL AND array_length(v_captain_teams, 1) > 0 THEN
    SELECT m.full_name INTO v_full_name
    FROM public.members m
    WHERE m.role = 'Takım Kaptanı'
      AND (
        (m.email IS NOT NULL AND lower(m.email) = v_email)
        OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_email)
      )
    ORDER BY m.created_at ASC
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

  -- 3) Normal Üye / Birim Başkanı kontrolü (Salt Okunur)
  IF v_member_teams IS NOT NULL AND array_length(v_member_teams, 1) > 0 THEN
    SELECT m.full_name INTO v_full_name
    FROM public.members m
    WHERE (m.email IS NOT NULL AND lower(m.email) = v_email)
       OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_email)
    ORDER BY m.created_at ASC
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

  -- 4) Yetkisiz Erişim (değiştirilen veya silinen eski e-postalar anında buraya düşer)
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

-- 5.2 get_team_members_safe() — secondary_email döndürür ve email OR secondary_email ile is_self çözer
DROP FUNCTION IF EXISTS public.get_team_members_safe(uuid);
CREATE OR REPLACE FUNCTION public.get_team_members_safe(p_team_id uuid)
RETURNS TABLE (
  id uuid,
  team_id uuid,
  full_name text,
  role public.member_role,
  phone text,
  email text,
  secondary_email text,
  student_no text,
  department text,
  isg_status boolean,
  isg_form_link text,
  is_self boolean,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_full_access boolean;
BEGIN
  v_email := public.current_user_email();
  IF v_email = '' THEN
    RETURN;
  END IF;

  v_full_access := public.is_super_admin() OR public.is_captain_of_team(p_team_id);

  IF NOT v_full_access AND NOT public.is_member_of_team(p_team_id) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    m.id,
    m.team_id,
    m.full_name,
    m.role,
    CASE
      WHEN v_full_access
        OR (m.email IS NOT NULL AND lower(m.email) = v_email)
        OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_email)
      THEN m.phone
      ELSE NULL
    END AS phone,
    m.email,
    m.secondary_email,
    CASE
      WHEN v_full_access
        OR (m.email IS NOT NULL AND lower(m.email) = v_email)
        OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_email)
      THEN m.student_no
      ELSE NULL
    END AS student_no,
    CASE
      WHEN v_full_access
        OR (m.email IS NOT NULL AND lower(m.email) = v_email)
        OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_email)
      THEN m.department
      ELSE NULL
    END AS department,
    CASE
      WHEN v_full_access
        OR (m.email IS NOT NULL AND lower(m.email) = v_email)
        OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_email)
      THEN m.isg_status
      ELSE NULL
    END AS isg_status,
    CASE
      WHEN v_full_access
        OR (m.email IS NOT NULL AND lower(m.email) = v_email)
        OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_email)
      THEN m.isg_form_link
      ELSE NULL
    END AS isg_form_link,
    (
      (m.email IS NOT NULL AND lower(m.email) = v_email)
      OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_email)
    ) AS is_self,
    m.created_at,
    m.updated_at
  FROM public.members m
  WHERE m.team_id = p_team_id
  ORDER BY
    CASE WHEN m.role = 'Takım Kaptanı' THEN 0 ELSE 1 END,
    m.full_name ASC;
END;
$$;

-- 5.3 archive_and_delete_member() — YALNIZCA açık silme işleminde her iki e-postayı arşive kopyalar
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
    full_name, tc_no, role, phone, email, secondary_email, student_no, department,
    isg_status, isg_form_link, team_id, team_name, team_category,
    joined_at, left_at, removed_by_email, season_name
  ) VALUES (
    v_member.full_name, v_tc_no, v_member.role::text, v_member.phone,
    v_member.email, v_member.secondary_email, v_member.student_no, v_member.department,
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

-- 5.4 send_team_message() — kaptan adını email OR secondary_email üzerinden çözümler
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
    SELECT m.full_name INTO v_sender_name
    FROM public.members m
    WHERE m.team_id = p_team_id
      AND m.role = 'Takım Kaptanı'
      AND (
        (m.email IS NOT NULL AND lower(m.email) = v_email)
        OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_email)
      )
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

-- 5.5 mark_team_messages_read() — kaptanın her iki e-postasıyla da tutarlı okundu işaretleme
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
        OR (
          sender_role = 'captain'
          AND EXISTS (
            SELECT 1
            FROM public.members m
            WHERE m.team_id = p_team_id
              AND m.role = 'Takım Kaptanı'
              AND (
                (m.email IS NOT NULL AND lower(m.email) = v_email)
                OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_email)
              )
              AND (
                (m.email IS NOT NULL AND lower(m.email) = lower(team_messages.sender_email))
                OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = lower(team_messages.sender_email))
              )
          )
        )
      );
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    RETURN v_updated;
  ELSE
    RAISE EXCEPTION 'Bu takımın mesajlarına erişim yetkiniz yok.';
  END IF;
END;
$$;

-- 5.6 submit_team_change_request() — secondary_email desteği + email OR secondary_email kaptan kimliği
CREATE OR REPLACE FUNCTION public.submit_team_change_request(
  p_team_id uuid,
  p_items jsonb,
  p_submission_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_submitter_name text;
  v_request_id uuid;
  v_primary_admin_name text;
  v_note text;
  v_item jsonb;
  v_entity_type text;
  v_action_type text;
  v_target_id uuid;
  v_after jsonb;
  v_before jsonb;
  v_existing_team public.teams%ROWTYPE;
  v_existing_member public.members%ROWTYPE;
  v_new_team_name text;
  v_role_text text;
  v_new_email text;
  v_new_secondary_email text;
  v_projected_captains integer;
  v_added_captains integer := 0;
  v_removed_captains integer := 0;
  v_current_captains integer := 0;
  v_item_count integer := 0;
BEGIN
  v_email := public.current_user_email();

  IF NOT public.is_captain_of_team(p_team_id) THEN
    RAISE EXCEPTION 'Bu takım için değişiklik talebi gönderme yetkiniz yok.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Gönderilecek en az bir değişiklik bulunmalıdır.';
  END IF;

  v_note := NULLIF(trim(coalesce(p_submission_note, '')), '');
  IF v_note IS NOT NULL AND char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'Açıklama notu en fazla 500 karakter olabilir.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.change_requests
    WHERE team_id = p_team_id AND resolved_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Önceki talebiniz onay bekliyor. Yeni talep gönderemezsiniz.';
  END IF;

  SELECT m.full_name INTO v_submitter_name
  FROM public.members m
  WHERE m.team_id = p_team_id
    AND m.role = 'Takım Kaptanı'
    AND (
      (m.email IS NOT NULL AND lower(m.email) = v_email)
      OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_email)
    )
  LIMIT 1;

  SELECT count(*) INTO v_current_captains
  FROM public.members
  WHERE team_id = p_team_id AND role = 'Takım Kaptanı';

  SELECT full_name INTO v_primary_admin_name
  FROM public.super_admins
  ORDER BY is_founder DESC, created_at ASC
  LIMIT 1;

  INSERT INTO public.change_requests (team_id, submitted_by_email, submitted_by_name, status, submission_note)
  VALUES (p_team_id, v_email, coalesce(v_submitter_name, v_email), 'pending', v_note)
  RETURNING id INTO v_request_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_entity_type := v_item ->> 'entity_type';
    v_action_type := v_item ->> 'action_type';
    v_target_id := NULLIF(v_item ->> 'target_id', '')::uuid;
    v_after := coalesce(v_item -> 'after_data', '{}'::jsonb);

    IF v_entity_type = 'team' THEN
      IF v_action_type <> 'update' THEN
        RAISE EXCEPTION 'Kaptanlar yeni takım oluşturamaz veya takım silemez.';
      END IF;

      IF v_after ? 'status' OR v_after ? 'team_status' THEN
        RAISE EXCEPTION 'Takım Kaptanları takım durumunu değiştiremez. Bu yetki yalnızca Süper Admin''e aittir.';
      END IF;

      SELECT * INTO v_existing_team FROM public.teams WHERE id = p_team_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Takım bulunamadı.';
      END IF;

      IF v_after ? 'name' THEN
        v_new_team_name := trim(coalesce(v_after ->> 'name', ''));
        IF v_new_team_name = '' THEN
          RAISE EXCEPTION 'Takım adı boş bırakılamaz.';
        END IF;
      ELSE
        v_new_team_name := v_existing_team.name;
      END IF;

      v_before := jsonb_build_object(
        'name', v_existing_team.name,
        'contact_note', coalesce(v_existing_team.contact_note, '')
      );

      v_after := jsonb_build_object(
        'name', v_new_team_name,
        'contact_note', coalesce(v_after ->> 'contact_note', coalesce(v_existing_team.contact_note, ''))
      );

      IF v_before = v_after THEN
        CONTINUE;
      END IF;

      INSERT INTO public.change_request_items (
        request_id, entity_type, action_type, target_id, before_data, after_data
      ) VALUES (
        v_request_id, 'team', 'update', p_team_id, v_before, v_after
      );
      v_item_count := v_item_count + 1;

    ELSIF v_entity_type = 'member' THEN
      IF v_after ? 'isg_status' OR v_after ? 'isg_form_link' THEN
        RAISE EXCEPTION 'Takım Kaptanları İSG Durumu veya İSG Form Linki alanlarını değiştiremez.';
      END IF;

      IF v_after ? 'tc_no' THEN
        RAISE EXCEPTION 'Takım Kaptanları T.C. Kimlik No alanını gönderemez veya değiştiremez.';
      END IF;

      IF v_action_type = 'create' THEN
        v_role_text := coalesce(v_after ->> 'role', 'Üye');
        PERFORM v_role_text::public.member_role;

        v_new_email := NULLIF(lower(trim(coalesce(v_after ->> 'email', ''))), '');
        v_new_secondary_email := NULLIF(lower(trim(coalesce(v_after ->> 'secondary_email', ''))), '');

        -- Ana e-posta boş, ek e-posta doluysa ek e-postayı ana e-postaya taşı
        IF v_new_email IS NULL AND v_new_secondary_email IS NOT NULL THEN
          v_new_email := v_new_secondary_email;
          v_new_secondary_email := NULL;
        END IF;

        IF trim(coalesce(v_after ->> 'full_name', '')) = '' THEN
          RAISE EXCEPTION 'Üye Ad-Soyad alanı boş olamaz.';
        END IF;

        IF v_new_email IS NOT NULL AND v_new_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
          RAISE EXCEPTION 'Geçerli bir ana e-posta adresi giriniz.';
        END IF;

        IF v_new_secondary_email IS NOT NULL AND v_new_secondary_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
          RAISE EXCEPTION 'Geçerli bir ek e-posta adresi giriniz.';
        END IF;

        IF v_new_email IS NOT NULL AND v_new_secondary_email IS NOT NULL AND v_new_email = v_new_secondary_email THEN
          RAISE EXCEPTION 'Ana e-posta ve ek e-posta aynı olamaz.';
        END IF;

        IF v_role_text = 'Takım Kaptanı' THEN
          IF v_new_email IS NULL THEN
            RAISE EXCEPTION 'Takım Kaptanı için geçerli bir e-posta adresi zorunludur.';
          END IF;
          v_added_captains := v_added_captains + 1;
        END IF;

        v_after := jsonb_build_object(
          'full_name', trim(v_after ->> 'full_name'),
          'role', v_role_text,
          'phone', NULLIF(trim(coalesce(v_after ->> 'phone', '')), ''),
          'email', v_new_email,
          'secondary_email', v_new_secondary_email,
          'student_no', NULLIF(trim(coalesce(v_after ->> 'student_no', '')), ''),
          'department', NULLIF(trim(coalesce(v_after ->> 'department', '')), '')
        );

        INSERT INTO public.change_request_items (
          request_id, entity_type, action_type, target_id, before_data, after_data
        ) VALUES (
          v_request_id, 'member', 'create', NULL, NULL, v_after
        );
        v_item_count := v_item_count + 1;

      ELSIF v_action_type = 'update' THEN
        SELECT * INTO v_existing_member
        FROM public.members
        WHERE id = v_target_id AND team_id = p_team_id;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Güncellenmek istenen üye bu takımda bulunamadı.';
        END IF;

        v_role_text := coalesce(v_after ->> 'role', v_existing_member.role::text);
        PERFORM v_role_text::public.member_role;

        v_new_email := NULLIF(lower(trim(coalesce(v_after ->> 'email', ''))), '');
        v_new_secondary_email := NULLIF(lower(trim(coalesce(v_after ->> 'secondary_email', ''))), '');

        IF v_new_email IS NULL AND v_new_secondary_email IS NOT NULL THEN
          v_new_email := v_new_secondary_email;
          v_new_secondary_email := NULL;
        END IF;

        IF trim(coalesce(v_after ->> 'full_name', '')) = '' THEN
          RAISE EXCEPTION 'Üye Ad-Soyad alanı boş olamaz.';
        END IF;

        IF v_new_email IS NOT NULL AND v_new_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
          RAISE EXCEPTION 'Geçerli bir ana e-posta adresi giriniz.';
        END IF;

        IF v_new_secondary_email IS NOT NULL AND v_new_secondary_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
          RAISE EXCEPTION 'Geçerli bir ek e-posta adresi giriniz.';
        END IF;

        IF v_new_email IS NOT NULL AND v_new_secondary_email IS NOT NULL AND v_new_email = v_new_secondary_email THEN
          RAISE EXCEPTION 'Ana e-posta ve ek e-posta aynı olamaz.';
        END IF;

        IF v_role_text = 'Takım Kaptanı' AND v_new_email IS NULL THEN
          RAISE EXCEPTION 'Takım Kaptanı için geçerli bir e-posta adresi zorunludur.';
        END IF;

        IF v_existing_member.role::text <> 'Takım Kaptanı' AND v_role_text = 'Takım Kaptanı' THEN
          v_added_captains := v_added_captains + 1;
        ELSIF v_existing_member.role::text = 'Takım Kaptanı' AND v_role_text <> 'Takım Kaptanı' THEN
          v_removed_captains := v_removed_captains + 1;
        END IF;

        v_before := jsonb_build_object(
          'full_name', v_existing_member.full_name,
          'role', v_existing_member.role::text,
          'phone', v_existing_member.phone,
          'email', v_existing_member.email,
          'secondary_email', v_existing_member.secondary_email,
          'student_no', v_existing_member.student_no,
          'department', v_existing_member.department
        );

        v_after := jsonb_build_object(
          'full_name', trim(v_after ->> 'full_name'),
          'role', v_role_text,
          'phone', NULLIF(trim(coalesce(v_after ->> 'phone', '')), ''),
          'email', v_new_email,
          'secondary_email', v_new_secondary_email,
          'student_no', NULLIF(trim(coalesce(v_after ->> 'student_no', '')), ''),
          'department', NULLIF(trim(coalesce(v_after ->> 'department', '')), '')
        );

        IF v_before = v_after THEN
          CONTINUE;
        END IF;

        INSERT INTO public.change_request_items (
          request_id, entity_type, action_type, target_id, before_data, after_data
        ) VALUES (
          v_request_id, 'member', 'update', v_target_id, v_before, v_after
        );
        v_item_count := v_item_count + 1;

      ELSIF v_action_type = 'delete' THEN
        SELECT * INTO v_existing_member
        FROM public.members
        WHERE id = v_target_id AND team_id = p_team_id;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Silinmek istenen üye bu takımda bulunamadı.';
        END IF;

        IF v_existing_member.role::text = 'Takım Kaptanı' THEN
          v_removed_captains := v_removed_captains + 1;
        END IF;

        v_before := jsonb_build_object(
          'full_name', v_existing_member.full_name,
          'role', v_existing_member.role::text,
          'phone', v_existing_member.phone,
          'email', v_existing_member.email,
          'secondary_email', v_existing_member.secondary_email,
          'student_no', v_existing_member.student_no,
          'department', v_existing_member.department
        );

        INSERT INTO public.change_request_items (
          request_id, entity_type, action_type, target_id, before_data, after_data
        ) VALUES (
          v_request_id, 'member', 'delete', v_target_id, v_before, NULL
        );
        v_item_count := v_item_count + 1;

      ELSE
        RAISE EXCEPTION 'Geçersiz işlem türü: %', v_action_type;
      END IF;
    ELSE
      RAISE EXCEPTION 'Geçersiz varlık türü: %', v_entity_type;
    END IF;
  END LOOP;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'Kaydedilecek gerçek bir değişiklik bulunamadı.';
  END IF;

  v_projected_captains := v_current_captains + v_added_captains - v_removed_captains;
  IF v_projected_captains > 2 THEN
    RAISE EXCEPTION 'Bir takımda en fazla 2 adet Takım Kaptanı bulunabilir.';
  END IF;

  RETURN jsonb_build_object(
    'request_id', v_request_id,
    'primary_super_admin_name', coalesce(v_primary_admin_name, 'Süper Admin')
  );
END;
$$;

-- 5.7 approve_change_request_items() — secondary_email desteği; UPDATE asla former_members'a yazmaz
CREATE OR REPLACE FUNCTION public.approve_change_request_items(
  p_request_id uuid,
  p_decisions jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_email text;
  v_req public.change_requests%ROWTYPE;
  v_dec jsonb;
  v_item_id uuid;
  v_decision text;
  v_item public.change_request_items%ROWTYPE;
  v_pending_count integer;
  v_approved_count integer;
  v_rejected_count integer;
  v_new_status text;
  v_captain_count integer;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Bu işlem yalnızca Süper Admin tarafından yapılabilir.';
  END IF;

  v_admin_email := public.current_user_email();

  SELECT * INTO v_req
  FROM public.change_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Değişiklik talebi bulunamadı.';
  END IF;

  IF v_req.resolved_at IS NOT NULL THEN
    RAISE EXCEPTION 'Bu talep zaten sonuçlandırılmış.';
  END IF;

  IF p_decisions IS NULL OR jsonb_typeof(p_decisions) <> 'array' OR jsonb_array_length(p_decisions) = 0 THEN
    RAISE EXCEPTION 'En az bir karar belirtilmelidir.';
  END IF;

  FOR v_dec IN
    SELECT d
    FROM jsonb_array_elements(p_decisions) AS d
    JOIN public.change_request_items ci ON ci.id = (d ->> 'item_id')::uuid AND ci.request_id = p_request_id
    ORDER BY
      CASE ci.action_type
        WHEN 'delete' THEN 1
        WHEN 'update' THEN 2
        WHEN 'create' THEN 3
        ELSE 4
      END
  LOOP
    v_item_id := (v_dec ->> 'item_id')::uuid;
    v_decision := v_dec ->> 'decision';

    IF v_decision NOT IN ('approved', 'rejected') THEN
      RAISE EXCEPTION 'Geçersiz karar: %', v_decision;
    END IF;

    SELECT * INTO v_item
    FROM public.change_request_items
    WHERE id = v_item_id AND request_id = p_request_id
    FOR UPDATE;

    IF NOT FOUND OR v_item.item_status <> 'pending' THEN
      CONTINUE;
    END IF;

    IF v_decision = 'rejected' THEN
      UPDATE public.change_request_items
      SET item_status = 'rejected', resolved_at = now()
      WHERE id = v_item_id;
    ELSE
      IF v_item.entity_type = 'team' AND v_item.action_type = 'update' THEN
        UPDATE public.teams
        SET
          name = CASE
            WHEN v_item.after_data ? 'name' AND char_length(trim(coalesce(v_item.after_data ->> 'name', ''))) > 0
              THEN trim(v_item.after_data ->> 'name')
            ELSE name
          END,
          contact_note = CASE
            WHEN v_item.after_data ? 'contact_note' THEN NULLIF(trim(v_item.after_data ->> 'contact_note'), '')
            ELSE contact_note
          END
        WHERE id = v_req.team_id;

      ELSIF v_item.entity_type = 'member' THEN
        IF (v_item.after_data IS NOT NULL) AND (v_item.after_data ? 'isg_status' OR v_item.after_data ? 'isg_form_link' OR v_item.after_data ? 'tc_no') THEN
          RAISE EXCEPTION 'Güvenlik ihlali: Kaptan talebi İSG veya T.C. Kimlik No alanlarını değiştiremez.';
        END IF;

        IF v_item.action_type = 'create' THEN
          INSERT INTO public.members (
            team_id, full_name, role, phone, email, secondary_email, student_no, department, isg_status, isg_form_link
          ) VALUES (
            v_req.team_id,
            trim(v_item.after_data ->> 'full_name'),
            (v_item.after_data ->> 'role')::public.member_role,
            NULLIF(trim(coalesce(v_item.after_data ->> 'phone', '')), ''),
            NULLIF(lower(trim(coalesce(v_item.after_data ->> 'email', ''))), ''),
            NULLIF(lower(trim(coalesce(v_item.after_data ->> 'secondary_email', ''))), ''),
            NULLIF(trim(coalesce(v_item.after_data ->> 'student_no', '')), ''),
            NULLIF(trim(coalesce(v_item.after_data ->> 'department', '')), ''),
            false,
            NULL
          );

        ELSIF v_item.action_type = 'update' THEN
          -- YALNIZCA mevcut satır üzerinde UPDATE yapılır; id/created_at korunur, former_members'a ASLA yazılmaz
          UPDATE public.members
          SET
            full_name = trim(coalesce(v_item.after_data ->> 'full_name', full_name)),
            role = coalesce((v_item.after_data ->> 'role')::public.member_role, role),
            phone = NULLIF(trim(coalesce(v_item.after_data ->> 'phone', '')), ''),
            email = NULLIF(lower(trim(coalesce(v_item.after_data ->> 'email', ''))), ''),
            secondary_email = CASE
              WHEN v_item.after_data ? 'secondary_email'
                THEN NULLIF(lower(trim(coalesce(v_item.after_data ->> 'secondary_email', ''))), '')
              ELSE secondary_email
            END,
            student_no = NULLIF(trim(coalesce(v_item.after_data ->> 'student_no', '')), ''),
            department = NULLIF(trim(coalesce(v_item.after_data ->> 'department', '')), '')
          WHERE id = v_item.target_id AND team_id = v_req.team_id;

        ELSIF v_item.action_type = 'delete' THEN
          IF EXISTS (
            SELECT 1 FROM public.members
            WHERE id = v_item.target_id AND team_id = v_req.team_id
          ) THEN
            PERFORM public.archive_and_delete_member(v_item.target_id);
          END IF;
        END IF;
      END IF;

      UPDATE public.change_request_items
      SET item_status = 'approved', resolved_at = now()
      WHERE id = v_item_id;
    END IF;
  END LOOP;

  SELECT count(*) INTO v_captain_count
  FROM public.members
  WHERE team_id = v_req.team_id AND role = 'Takım Kaptanı';

  IF v_captain_count > 2 THEN
    RAISE EXCEPTION 'Onay reddedildi: Bir takımda en fazla 2 adet Takım Kaptanı bulunabilir.';
  END IF;

  SELECT
    count(*) FILTER (WHERE item_status = 'pending'),
    count(*) FILTER (WHERE item_status = 'approved'),
    count(*) FILTER (WHERE item_status = 'rejected')
  INTO v_pending_count, v_approved_count, v_rejected_count
  FROM public.change_request_items
  WHERE request_id = p_request_id;

  IF v_pending_count = 0 THEN
    IF v_approved_count > 0 AND v_rejected_count = 0 THEN
      v_new_status := 'approved';
    ELSIF v_rejected_count > 0 AND v_approved_count = 0 THEN
      v_new_status := 'rejected';
    ELSE
      v_new_status := 'partially_resolved';
    END IF;

    UPDATE public.change_requests
    SET
      status = v_new_status,
      resolved_at = now(),
      resolved_by_email = v_admin_email
    WHERE id = p_request_id;
  ELSE
    v_new_status := CASE
      WHEN v_approved_count > 0 OR v_rejected_count > 0 THEN 'partially_resolved'
      ELSE 'pending'
    END;

    UPDATE public.change_requests
    SET status = v_new_status
    WHERE id = p_request_id;
  END IF;

  RETURN jsonb_build_object(
    'request_id', p_request_id,
    'status', v_new_status,
    'pending_count', v_pending_count,
    'approved_count', v_approved_count,
    'rejected_count', v_rejected_count,
    'closed', (v_pending_count = 0)
  );
END;
$$;

-- 5.8 transition_to_new_academic_term() — snapshot JSON içine secondary_email eklenir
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
            'secondary_email', m.secondary_email,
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
        'secondary_email', fm.secondary_email,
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

-- PostgREST şema önbelleğini yenile
NOTIFY pgrst, 'reload schema';
