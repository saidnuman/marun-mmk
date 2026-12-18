-- ============================================================================
-- MMK Yönetim Paneli — v2 İdempotent Veritabanı Geçiş Dosyası (migration_v2.sql)
-- Mevcut tabloları silmeden ve verileri koruyarak v2 özelliklerini ekler.
-- Supabase SQL Editor üzerinde doğrudan çalıştırılabilir.
-- ============================================================================

-- ============================================================================
-- 1. SABİT GÖREV / BİRİM ENUM GÜNCELLEMESİ
-- ============================================================================
ALTER TYPE public.member_role ADD VALUE IF NOT EXISTS 'Analiz Birim Başkanı';
ALTER TYPE public.member_role ADD VALUE IF NOT EXISTS 'Mekanik Birimi';
ALTER TYPE public.member_role ADD VALUE IF NOT EXISTS 'Elektronik Birimi';
ALTER TYPE public.member_role ADD VALUE IF NOT EXISTS 'Yazılım Birimi';
ALTER TYPE public.member_role ADD VALUE IF NOT EXISTS 'Bilgisayar Birimi';
ALTER TYPE public.member_role ADD VALUE IF NOT EXISTS 'Analiz Birimi';
ALTER TYPE public.member_role ADD VALUE IF NOT EXISTS 'Sponsorluk Birimi';

-- ============================================================================
-- 2. T.C. KİMLİK NO GİZLİLİĞİ: member_private_info TABLOSU (SADECE SÜPER ADMİN)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.member_private_info (
  member_id uuid PRIMARY KEY REFERENCES public.members(id) ON DELETE CASCADE,
  tc_no text CHECK (tc_no IS NULL OR tc_no ~ '^[0-9]{11}$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_member_private_info_updated_at ON public.member_private_info;
CREATE TRIGGER trg_member_private_info_updated_at
  BEFORE UPDATE ON public.member_private_info
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.member_private_info ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "member_private_info_admin_all" ON public.member_private_info;
CREATE POLICY "member_private_info_admin_all" ON public.member_private_info
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- ============================================================================
-- 3. ONAY TALEBİ AÇIKLAMA NOTU: change_requests.submission_note
-- ============================================================================
ALTER TABLE public.change_requests
  ADD COLUMN IF NOT EXISTS submission_note text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'change_requests_submission_note_length_check'
  ) THEN
    ALTER TABLE public.change_requests
      ADD CONSTRAINT change_requests_submission_note_length_check
      CHECK (submission_note IS NULL OR char_length(submission_note) <= 500);
  END IF;
END
$$;

-- ============================================================================
-- 4. SÜPER ADMİN <-> TAKIM KAPTANLARI MİNİ SOHBET: team_messages
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.team_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  sender_email text NOT NULL,
  sender_name text NOT NULL,
  sender_role text NOT NULL CHECK (sender_role IN ('super_admin', 'captain')),
  content text NOT NULL CHECK (char_length(trim(content)) > 0 AND char_length(content) <= 1000),
  read_by_admin boolean NOT NULL DEFAULT false,
  read_by_captain boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_team_messages_team_created
  ON public.team_messages (team_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_team_messages_unread_admin
  ON public.team_messages (team_id)
  WHERE read_by_admin = false;

CREATE INDEX IF NOT EXISTS idx_team_messages_unread_captain
  ON public.team_messages (team_id)
  WHERE read_by_captain = false;

ALTER TABLE public.team_messages ENABLE ROW LEVEL SECURITY;

-- Yalnızca Süper Admin ve ilgili takımın Takım Kaptanı okuyabilir; normal üyeler kesinlikle erişemez.
DROP POLICY IF EXISTS "team_messages_select" ON public.team_messages;
CREATE POLICY "team_messages_select" ON public.team_messages
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_captain_of_team(team_id)
  );

-- Mesaj gönderme ve okundu işaretleme güvenli SECURITY DEFINER RPC'ler üzerinden yapılır.

-- ============================================================================
-- 5. SİLİNEN ÜYELER ARŞİVİ: former_members (SADECE SÜPER ADMİN)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.former_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  tc_no text,
  role text NOT NULL,
  phone text,
  email text,
  student_no text,
  department text,
  isg_status boolean NOT NULL DEFAULT false,
  isg_form_link text,
  team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  team_name text NOT NULL,
  team_category text NOT NULL DEFAULT '',
  joined_at timestamptz NOT NULL,
  left_at timestamptz NOT NULL DEFAULT now(),
  removed_by_email text NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_former_members_left_at
  ON public.former_members (left_at DESC);

CREATE INDEX IF NOT EXISTS idx_former_members_team_id
  ON public.former_members (team_id);

ALTER TABLE public.former_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "former_members_admin_all" ON public.former_members;
CREATE POLICY "former_members_admin_all" ON public.former_members
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- ============================================================================
-- 6. RPC FONKSİYONLARI (GÜVENLİ İLETİŞİM, SOHBET, ATOMİK ARŞİVLEME, ONAY)
-- ============================================================================

-- 6.1 Tüm oturum açmış kullanıcılar için Süper Admin iletişim bilgisi (super_admins tablosunu açmadan)
CREATE OR REPLACE FUNCTION public.get_super_admin_contacts()
RETURNS TABLE (
  full_name text,
  email text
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
  SELECT sa.full_name, sa.email
  FROM public.super_admins sa
  ORDER BY sa.created_at ASC;
END;
$$;

-- 6.2 Atomik Üye Arşivleme ve Silme (Sadece Süper Admin)
-- Önce members + member_private_info + teams verilerini former_members'a yazar, ardından members satırını siler.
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

  INSERT INTO public.former_members (
    full_name,
    tc_no,
    role,
    phone,
    email,
    student_no,
    department,
    isg_status,
    isg_form_link,
    team_id,
    team_name,
    team_category,
    joined_at,
    left_at,
    removed_by_email
  ) VALUES (
    v_member.full_name,
    v_tc_no,
    v_member.role::text,
    v_member.phone,
    v_member.email,
    v_member.student_no,
    v_member.department,
    v_member.isg_status,
    v_member.isg_form_link,
    v_member.team_id,
    coalesce(v_team_name, 'Bilinmeyen Takım'),
    coalesce(v_team_category, ''),
    v_member.created_at,
    now(),
    v_admin_email
  )
  RETURNING id INTO v_former_id;

  DELETE FROM public.members WHERE id = v_member.id;

  RETURN jsonb_build_object(
    'archived_member_id', p_member_id,
    'former_member_id', v_former_id
  );
END;
$$;

-- 6.3 Mesaj Gönderme RPC'si (Sadece Süper Admin ve ilgili Takım Kaptanı)
CREATE OR REPLACE FUNCTION public.send_team_message(
  p_team_id uuid,
  p_content text
)
RETURNS public.team_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_content text;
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

  IF public.is_super_admin() THEN
    v_sender_role := 'super_admin';
    SELECT full_name INTO v_sender_name
    FROM public.super_admins
    WHERE lower(email) = v_email
    LIMIT 1;
    v_read_admin := true;
    v_read_captain := false;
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
    team_id,
    sender_email,
    sender_name,
    sender_role,
    content,
    read_by_admin,
    read_by_captain
  ) VALUES (
    p_team_id,
    v_email,
    coalesce(v_sender_name, v_email),
    v_sender_role,
    v_content,
    v_read_admin,
    v_read_captain
  )
  RETURNING * INTO v_msg;

  RETURN v_msg;
END;
$$;

-- 6.4 Mesajları Okundu İşaretleme RPC'si
CREATE OR REPLACE FUNCTION public.mark_team_messages_read(p_team_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated integer := 0;
BEGIN
  IF public.is_super_admin() THEN
    UPDATE public.team_messages
    SET read_by_admin = true
    WHERE team_id = p_team_id
      AND read_by_admin = false;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    RETURN v_updated;
  ELSIF public.is_captain_of_team(p_team_id) THEN
    UPDATE public.team_messages
    SET read_by_captain = true
    WHERE team_id = p_team_id
      AND read_by_captain = false;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    RETURN v_updated;
  ELSE
    RAISE EXCEPTION 'Bu takımın mesajlarına erişim yetkiniz yok.';
  END IF;
END;
$$;

-- 6.5 Kaptan Değişiklik Talebi Gönderme RPC'si (v2: submission_note + tc_no engeli)
DROP FUNCTION IF EXISTS public.submit_team_change_request(uuid, jsonb);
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
  v_role_text text;
  v_new_email text;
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

  -- Bekleyen talep kilidi kontrolü
  IF EXISTS (
    SELECT 1 FROM public.change_requests
    WHERE team_id = p_team_id AND resolved_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Önceki talebiniz onay bekliyor. Yeni talep gönderemezsiniz.';
  END IF;

  SELECT full_name INTO v_submitter_name
  FROM public.members
  WHERE team_id = p_team_id AND lower(email) = v_email AND role = 'Takım Kaptanı'
  LIMIT 1;

  SELECT count(*) INTO v_current_captains
  FROM public.members
  WHERE team_id = p_team_id AND role = 'Takım Kaptanı';

  SELECT full_name INTO v_primary_admin_name
  FROM public.super_admins
  ORDER BY created_at ASC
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

      SELECT * INTO v_existing_team FROM public.teams WHERE id = p_team_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Takım bulunamadı.';
      END IF;

      IF v_after ? 'status' AND (v_after ->> 'status') NOT IN ('Aktif', 'Pasif', 'Belirsiz') THEN
        RAISE EXCEPTION 'Geçersiz takım durumu.';
      END IF;

      v_before := jsonb_build_object(
        'status', v_existing_team.status,
        'contact_note', coalesce(v_existing_team.contact_note, '')
      );

      v_after := jsonb_build_object(
        'status', coalesce(v_after ->> 'status', v_existing_team.status),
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
      -- İSG ve T.C. Kimlik No alanları kesinlikle kaptan payload'ında reddedilir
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

        IF trim(coalesce(v_after ->> 'full_name', '')) = '' THEN
          RAISE EXCEPTION 'Üye Ad-Soyad alanı boş olamaz.';
        END IF;

        IF v_role_text = 'Takım Kaptanı' THEN
          IF v_new_email IS NULL OR v_new_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
            RAISE EXCEPTION 'Takım Kaptanı için geçerli bir e-posta adresi zorunludur.';
          END IF;
          v_added_captains := v_added_captains + 1;
        END IF;

        v_after := jsonb_build_object(
          'full_name', trim(v_after ->> 'full_name'),
          'role', v_role_text,
          'phone', NULLIF(trim(coalesce(v_after ->> 'phone', '')), ''),
          'email', v_new_email,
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

        IF trim(coalesce(v_after ->> 'full_name', '')) = '' THEN
          RAISE EXCEPTION 'Üye Ad-Soyad alanı boş olamaz.';
        END IF;

        IF v_role_text = 'Takım Kaptanı' THEN
          IF v_new_email IS NULL OR v_new_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
            RAISE EXCEPTION 'Takım Kaptanı için geçerli bir e-posta adresi zorunludur.';
          END IF;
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
          'student_no', v_existing_member.student_no,
          'department', v_existing_member.department
        );

        v_after := jsonb_build_object(
          'full_name', trim(v_after ->> 'full_name'),
          'role', v_role_text,
          'phone', NULLIF(trim(coalesce(v_after ->> 'phone', '')), ''),
          'email', v_new_email,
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

-- 6.6 Atomik Onay / Reddetme RPC'si (v2: üye silme onayında former_members arşivleme)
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
          status = coalesce(v_item.after_data ->> 'status', status),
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
            team_id, full_name, role, phone, email, student_no, department, isg_status, isg_form_link
          ) VALUES (
            v_req.team_id,
            trim(v_item.after_data ->> 'full_name'),
            (v_item.after_data ->> 'role')::public.member_role,
            NULLIF(trim(coalesce(v_item.after_data ->> 'phone', '')), ''),
            NULLIF(lower(trim(coalesce(v_item.after_data ->> 'email', ''))), ''),
            NULLIF(trim(coalesce(v_item.after_data ->> 'student_no', '')), ''),
            NULLIF(trim(coalesce(v_item.after_data ->> 'department', '')), ''),
            false,
            NULL
          );

        ELSIF v_item.action_type = 'update' THEN
          UPDATE public.members
          SET
            full_name = trim(coalesce(v_item.after_data ->> 'full_name', full_name)),
            role = coalesce((v_item.after_data ->> 'role')::public.member_role, role),
            phone = NULLIF(trim(coalesce(v_item.after_data ->> 'phone', '')), ''),
            email = NULLIF(lower(trim(coalesce(v_item.after_data ->> 'email', ''))), ''),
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

-- ============================================================================
-- 7. REALTIME YAYINI (team_messages anlık sohbet)
-- ============================================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'team_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.team_messages;
  END IF;
END
$$;
