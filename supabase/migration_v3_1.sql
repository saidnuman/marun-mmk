-- ============================================================================
-- MMK Yönetim Paneli — v3.1 Veritabanı Geçişi (Idempotent)
-- Mevcut verileri KORUR; hiçbir tabloyu silmez.
--
-- İçerik:
--   1. teams tablosu RLS doğrulaması (yalnızca Süper Admin update edebilir)
--   2. submit_team_change_request(): Kaptanların takım durumu (status /
--      team_status) değiştirmesini veritabanı seviyesinde reddeder
--   3. approve_change_request_items(): Takım güncellemesinde status alanına
--      müdahale edilmesini engeller (eski bekleyen taleplerde güvenle yoksayar)
-- ============================================================================

-- 1. teams tablosu UPDATE politikasının yalnızca Süper Admin'e açık olduğunu garanti et
DROP POLICY IF EXISTS "teams_update_admin" ON public.teams;
CREATE POLICY "teams_update_admin" ON public.teams
  FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 2. Kaptan Değişiklik Talebi Gönderme RPC'si (v3.1)
-- Kaptanlar yalnızca takım adı (name) ve iletişim notu (contact_note) için talep gönderebilir.
-- Takım durumu (status / team_status), İSG ve T.C. Kimlik No alanları sunucu tarafında reddedilir.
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

      -- Takım durumu yalnızca Süper Admin tarafından değiştirilebilir
      IF v_after ? 'status' OR v_after ? 'team_status' THEN
        RAISE EXCEPTION 'Takım Kaptanları takım durumunu değiştiremez. Bu yetki yalnızca Süper Admin''e aittir.';
      END IF;

      SELECT * INTO v_existing_team FROM public.teams WHERE id = p_team_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Takım bulunamadı.';
      END IF;

      -- Kaptan yalnızca takım adı ve iletişim notunu düzenleyebilir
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

-- 3. Atomik Onay / Reddetme RPC'si (v3.1)
-- Takım güncellemesinde status alanına kesinlikle dokunulmaz (eski bekleyen taleplerde güvenle yoksayılır).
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
        -- Güvenlik: status alanına kaptan talebi üzerinden kesinlikle dokunulmaz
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
