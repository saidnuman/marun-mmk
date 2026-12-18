-- ============================================================================
-- MMK Yönetim Paneli — v3 Veritabanı Geçişi (Idempotent)
-- Mevcut verileri KORUR; hiçbir tabloyu silmez.
--
-- İçerik:
--   1. Dönem/Sezon Yönetimi: academic_terms ve term_snapshots tabloları + RLS
--   2. Başlangıç aktif dönemi: 2026-2027 (otomatik oluşturma)
--   3. Atomik Yeni Dönem Geçişi RPC: transition_to_new_academic_term()
--   4. Hibrit Yetki Desteği: get_my_access_profile() tüm üye olunan takımları döner
--   5. Kaptan Takım Adı Düzenleme: submit_team_change_request() ve
--      approve_change_request_items() güncellemesi
-- ============================================================================

-- 1. academic_terms tablosu
CREATE TABLE IF NOT EXISTS public.academic_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL UNIQUE CHECK (char_length(trim(label)) > 0),
  start_year integer NOT NULL,
  end_year integer NOT NULL CHECK (end_year = start_year + 1),
  is_active boolean NOT NULL DEFAULT false,
  drive_folder_id text,
  master_excel_drive_file_id text,
  former_members_excel_drive_file_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);

-- Aynı anda yalnızca bir dönem aktif olabilir
CREATE UNIQUE INDEX IF NOT EXISTS idx_academic_terms_single_active
  ON public.academic_terms (is_active)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_academic_terms_start_year
  ON public.academic_terms (start_year DESC);

-- 2. term_snapshots tablosu (Yalnızca Süper Admin okuma/yazma)
CREATE TABLE IF NOT EXISTS public.term_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id uuid NOT NULL UNIQUE REFERENCES public.academic_terms(id) ON DELETE CASCADE,
  term_label text NOT NULL,
  teams_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  former_members_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_email text NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_term_snapshots_created_at
  ON public.term_snapshots (created_at DESC);

-- 3. Başlangıç aktif dönemi (2026-2027) — idempotent
INSERT INTO public.academic_terms (label, start_year, end_year, is_active)
SELECT '2026-2027', 2026, 2027, true
WHERE NOT EXISTS (SELECT 1 FROM public.academic_terms);

-- 4. RLS Politikaları (Yalnızca Süper Admin)
ALTER TABLE public.academic_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.term_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "academic_terms_admin_all" ON public.academic_terms;
CREATE POLICY "academic_terms_admin_all" ON public.academic_terms
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "term_snapshots_admin_all" ON public.term_snapshots;
CREATE POLICY "term_snapshots_admin_all" ON public.term_snapshots
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- ============================================================================
-- 5. ATOMİK YENİ DÖNEM GEÇİŞİ RPC (Yalnızca Süper Admin)
-- ============================================================================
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
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Yeni döneme geçiş yalnızca Süper Admin tarafından yapılabilir.';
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

  -- 1) Kapanan dönemin tüm takım ve üye (T.C. dahil) anlık görüntüsü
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

  -- Eski üyeler anlık görüntüsü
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

  -- 2) Eski dönemi kapat, yeni dönemi aktif olarak aç
  UPDATE public.academic_terms
  SET is_active = false, closed_at = now()
  WHERE id = v_active_term.id;

  INSERT INTO public.academic_terms (label, start_year, end_year, is_active)
  VALUES (v_next_label, v_start_year, v_end_year, true)
  RETURNING * INTO v_new_term;

  -- 3) Seçili seçeneklere göre İSG ve takım durumlarını sıfırla
  IF coalesce(p_reset_isg, true) THEN
    UPDATE public.members
    SET isg_status = false, isg_form_link = NULL;
  END IF;

  IF coalesce(p_reset_team_status, true) THEN
    UPDATE public.teams
    SET status = 'Belirsiz'
    WHERE status = 'Aktif';
  END IF;

  -- 4) Yeni dönemde eski Drive dosyalarının üzerine yazılmaması için takım Drive ID'lerini temizle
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
-- 6. HİBRİT YETKİ: get_my_access_profile() GÜNCELLEMESİ
-- Kullanıcı bir takımda Kaptan, başka bir takımda Üye/Birim Başkanı olabilir.
-- member_team_ids daima üye/kaptan olunan TÜM takımları içerir.
-- ============================================================================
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
      'captain_team_ids', '[]'::jsonb,
      'member_team_ids', '[]'::jsonb,
      'primary_super_admin_name', 'Süper Admin'
    );
  END IF;

  SELECT full_name INTO v_primary_admin_name
  FROM public.super_admins
  ORDER BY created_at ASC
  LIMIT 1;

  -- 1) Süper Admin kontrolü
  SELECT id, full_name, email INTO v_super_admin
  FROM public.super_admins
  WHERE lower(email) = v_email
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'role', 'super_admin',
      'email', v_email,
      'full_name', v_super_admin.full_name,
      'captain_team_ids', '[]'::jsonb,
      'member_team_ids', '[]'::jsonb,
      'primary_super_admin_name', coalesce(v_primary_admin_name, 'Süper Admin')
    );
  END IF;

  -- Tüm üye/kaptan olunan takımlar
  SELECT array_agg(DISTINCT team_id) INTO v_member_teams
  FROM public.members
  WHERE lower(email) = v_email;

  -- Kaptan olunan takımlar
  SELECT array_agg(DISTINCT team_id) INTO v_captain_teams
  FROM public.members
  WHERE lower(email) = v_email
    AND role = 'Takım Kaptanı';

  -- 2) En az bir takımda Takım Kaptanı ise (hibrit dahil)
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
      'captain_team_ids', to_jsonb(v_captain_teams),
      'member_team_ids', to_jsonb(coalesce(v_member_teams, v_captain_teams)),
      'primary_super_admin_name', coalesce(v_primary_admin_name, 'Süper Admin')
    );
  END IF;

  -- 3) Yalnızca Üye / Birim Başkanı (Salt Okunur)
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
      'captain_team_ids', '[]'::jsonb,
      'member_team_ids', to_jsonb(v_member_teams),
      'primary_super_admin_name', coalesce(v_primary_admin_name, 'Süper Admin')
    );
  END IF;

  -- 4) Hiçbir tabloda eşleşmiyorsa Yetkisiz Erişim
  RETURN jsonb_build_object(
    'role', 'unauthorized',
    'email', v_email,
    'full_name', '',
    'captain_team_ids', '[]'::jsonb,
    'member_team_ids', '[]'::jsonb,
    'primary_super_admin_name', ''
  );
END;
$$;

-- ============================================================================
-- 7. KAPTAN TAKIM ADI DÜZENLEME: submit_team_change_request & approve_change_request_items
-- ============================================================================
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

      -- Kaptan takım adı, durum ve iletişim notunu düzenleyebilir
      IF v_after ? 'name' THEN
        v_new_team_name := trim(coalesce(v_after ->> 'name', ''));
        IF v_new_team_name = '' THEN
          RAISE EXCEPTION 'Takım adı boş bırakılamaz.';
        END IF;
      ELSE
        v_new_team_name := v_existing_team.name;
      END IF;

      IF v_after ? 'status' AND (v_after ->> 'status') NOT IN ('Aktif', 'Pasif', 'Belirsiz') THEN
        RAISE EXCEPTION 'Geçersiz takım durumu.';
      END IF;

      v_before := jsonb_build_object(
        'name', v_existing_team.name,
        'status', v_existing_team.status,
        'contact_note', coalesce(v_existing_team.contact_note, '')
      );

      v_after := jsonb_build_object(
        'name', v_new_team_name,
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
