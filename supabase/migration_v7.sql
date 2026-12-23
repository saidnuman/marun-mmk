-- ============================================================================
-- MMK (Marmara Üniversitesi Mekatronik Kulübü)
-- TEK DOSYA VERİTABANI GEÇİŞİ — v7
--
-- Özellikler:
--   • TAMAMEN IDEMPOTENT: Mevcut v1-v6.1 veritabanlarında (üyeler, takımlar,
--     dönemler, eski üyeler, audit loglar korunarak) tek seferde güvenle çalışır.
--   • 1) Süper Admin Kotaları: Kurucu (kota dışı), Tam Yetkili (max 2),
--        Standart Süper Admin (max 3).
--   • 2) T.C. Kimlik No Sıkılaştırması: member_private_info & former_members.tc_no
--        ve term_snapshots.tc_no yalnızca Kurucu + Tam Yetkili Süper Adminlere açık;
--        Standart Süper Admin üye sildiğinde T.C. kayıpsız olarak arşivlenir.
--   • 3) Yeni İzole ve Gruplu Mesajlaşma Mimarisi:
--        conversations, conversation_participants, messages + composite indeksler,
--        rol matrisi RLS/RPC kilitleri, dinamik grup senkronizasyonu,
--        kaptan değişimi / üye ayrılışında otomatik salt-okunur arşivleme,
--        keyset (cursor) 30'arlık sayfalama, Benden Temizle, kendi mesajını silme,
--        Kurucu kalıcı silme & Gözüyle Gör salt-okunur inceleme.
--   • 4) Global Hata & Geri Bildirim Sistemi (error_feedback_reports + RLS + RPC).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. YETKİ, KOTA VE T.C. KİMLİK NO SIKILAŞTIRMASI
-- ============================================================================

-- 1.1 Süper Admin Kotaları: Kurucu (kota dışı), Tam Yetkili (max 2), Standart (max 3)
CREATE OR REPLACE FUNCTION public.enforce_super_admin_rules()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_full_count integer;
  v_std_count integer;
BEGIN
  NEW.email := lower(trim(NEW.email));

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

  IF lower(NEW.email) = 'saidnumancaliskan1@gmail.com' THEN
    NEW.is_founder := true;
    NEW.can_manage_admins := true;
  ELSIF NEW.is_founder = true THEN
    RAISE EXCEPTION 'Kurucu Süper Admin yetkisi başka bir hesaba atanamaz.';
  END IF;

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

      IF v_std_count >= 3 THEN
        RAISE EXCEPTION 'Kurucu ve Tam Yetkililer dışında en fazla 3 Standart Süper Admin tanımlanabilir.';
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

-- 1.2 member_private_info RLS: Yalnızca Kurucu ve Tam Yetkili Süper Adminler erişebilir
ALTER TABLE public.member_private_info ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "member_private_info_admin_all" ON public.member_private_info;
DROP POLICY IF EXISTS "member_private_info_full_admin_all" ON public.member_private_info;
DROP POLICY IF EXISTS "member_private_info_select" ON public.member_private_info;
DROP POLICY IF EXISTS "member_private_info_insert" ON public.member_private_info;
DROP POLICY IF EXISTS "member_private_info_update" ON public.member_private_info;
DROP POLICY IF EXISTS "member_private_info_delete" ON public.member_private_info;

CREATE POLICY "member_private_info_full_admin_all" ON public.member_private_info
  FOR ALL TO authenticated
  USING (public.is_full_super_admin())
  WITH CHECK (public.is_full_super_admin());

-- 1.3 former_members RLS + Güvenli Okuma RPC'si (Standart Süper Admin tc_no sütununu asla okuyamaz)
ALTER TABLE public.former_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "former_members_admin_all" ON public.former_members;
DROP POLICY IF EXISTS "former_members_full_admin_all" ON public.former_members;

-- Doğrudan tablo erişimi yalnızca Kurucu & Tam Yetkili Süper Adminlere açıktır;
-- Standart Süper Adminler get_former_members_safe() RPC'si üzerinden tc_no = NULL olarak okur.
CREATE POLICY "former_members_full_admin_all" ON public.former_members
  FOR ALL TO authenticated
  USING (public.is_full_super_admin())
  WITH CHECK (public.is_full_super_admin());

DROP FUNCTION IF EXISTS public.get_former_members_safe();
CREATE OR REPLACE FUNCTION public.get_former_members_safe()
RETURNS TABLE (
  id uuid,
  full_name text,
  tc_no text,
  role text,
  phone text,
  email text,
  secondary_email text,
  student_no text,
  department text,
  isg_status boolean,
  isg_form_link text,
  team_id uuid,
  team_name text,
  team_category text,
  season_name text,
  joined_at timestamptz,
  left_at timestamptz,
  removed_by_email text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_can_see_tc boolean;
BEGIN
  IF NOT public.is_super_admin() THEN
    RETURN;
  END IF;

  v_can_see_tc := public.is_full_super_admin();

  RETURN QUERY
  SELECT
    fm.id,
    fm.full_name,
    CASE WHEN v_can_see_tc THEN fm.tc_no ELSE NULL END AS tc_no,
    fm.role,
    fm.phone,
    fm.email,
    fm.secondary_email,
    fm.student_no,
    fm.department,
    fm.isg_status,
    fm.isg_form_link,
    fm.team_id,
    fm.team_name,
    fm.team_category,
    fm.season_name,
    fm.joined_at,
    fm.left_at,
    fm.removed_by_email
  FROM public.former_members fm
  ORDER BY fm.left_at DESC;
END;
$$;

-- 1.4 term_snapshots RLS + Güvenli Okuma RPC'si (Standart Süper Admin geçmiş dönem tc_no'larını da okuyamaz)
ALTER TABLE public.term_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "term_snapshots_admin_all" ON public.term_snapshots;
DROP POLICY IF EXISTS "term_snapshots_full_admin_all" ON public.term_snapshots;

CREATE POLICY "term_snapshots_full_admin_all" ON public.term_snapshots
  FOR ALL TO authenticated
  USING (public.is_full_super_admin())
  WITH CHECK (public.is_full_super_admin());

DROP FUNCTION IF EXISTS public.get_term_snapshots_safe();
CREATE OR REPLACE FUNCTION public.get_term_snapshots_safe()
RETURNS TABLE (
  id uuid,
  term_id uuid,
  term_label text,
  teams_snapshot jsonb,
  former_members_snapshot jsonb,
  created_at timestamptz,
  created_by_email text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_can_see_tc boolean;
BEGIN
  IF NOT public.is_super_admin() THEN
    RETURN;
  END IF;

  v_can_see_tc := public.is_full_super_admin();

  IF v_can_see_tc THEN
    RETURN QUERY
    SELECT
      ts.id,
      ts.term_id,
      ts.term_label,
      ts.teams_snapshot,
      ts.former_members_snapshot,
      ts.created_at,
      ts.created_by_email
    FROM public.term_snapshots ts
    ORDER BY ts.created_at DESC;
  ELSE
    RETURN QUERY
    SELECT
      ts.id,
      ts.term_id,
      ts.term_label,
      coalesce(
        (
          SELECT jsonb_agg(
            t_elem || jsonb_build_object(
              'members',
              coalesce(
                (
                  SELECT jsonb_agg(m_elem - 'tc_no')
                  FROM jsonb_array_elements(coalesce(t_elem -> 'members', '[]'::jsonb)) AS m_elem
                ),
                '[]'::jsonb
              )
            )
          )
          FROM jsonb_array_elements(coalesce(ts.teams_snapshot, '[]'::jsonb)) AS t_elem
        ),
        '[]'::jsonb
      ) AS teams_snapshot,
      coalesce(
        (
          SELECT jsonb_agg(fm_elem - 'tc_no')
          FROM jsonb_array_elements(coalesce(ts.former_members_snapshot, '[]'::jsonb)) AS fm_elem
        ),
        '[]'::jsonb
      ) AS former_members_snapshot,
      ts.created_at,
      ts.created_by_email
    FROM public.term_snapshots ts
    ORDER BY ts.created_at DESC;
  END IF;
END;
$$;

-- 1.5 archive_and_delete_member: SECURITY DEFINER ile Standart Süper Admin silse bile T.C. kayıpsız arşivlenir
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

  -- Arka planda SECURITY DEFINER ayrıcalığıyla mevcut T.C. okunur ve kayıpsız arşivlenir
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

-- ============================================================================
-- 2. YENİ İZOLE VE GRUPLU MESAJLAŞMA MİMARİSİ (TEMİZ BAŞLANGIÇ)
-- ============================================================================

-- 2.1 Eski mesajlaşma tablolarını ve fonksiyonlarını güvenle temizle
DROP FUNCTION IF EXISTS public.send_team_message(uuid, text);
DROP FUNCTION IF EXISTS public.send_team_message(uuid, text, text);
DROP FUNCTION IF EXISTS public.mark_team_messages_read(uuid);
DROP FUNCTION IF EXISTS public.send_admin_direct_message(text, text, boolean);
DROP FUNCTION IF EXISTS public.mark_admin_direct_messages_read(text);
DROP TABLE IF EXISTS public.team_messages CASCADE;
DROP TABLE IF EXISTS public.admin_direct_messages CASCADE;

-- 2.2 Yeni hafif ve indeksli mesajlaşma tabloları
CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('direct', 'team_group', 'super_admin_group')),
  team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  direct_key text UNIQUE,
  is_archived boolean NOT NULL DEFAULT false,
  archived_reason text,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  last_message_preview text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.conversation_participants (
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_email text NOT NULL CHECK (user_email = lower(trim(user_email))),
  user_name text,
  participant_role text,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  cleared_at timestamptz,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_email)
);

CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_email text NOT NULL CHECK (sender_email = lower(trim(sender_email))),
  sender_name text NOT NULL,
  content text NOT NULL CHECK (char_length(content) <= 1000),
  is_deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2.3 Zorunlu bileşik ve tekillik indeksleri
CREATE INDEX IF NOT EXISTS idx_messages_conv_created
  ON public.messages (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_conv_part_email
  ON public.conversation_participants (user_email, conversation_id);

CREATE INDEX IF NOT EXISTS idx_conversations_last_msg
  ON public.conversations (last_message_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_unique_team_group
  ON public.conversations (team_id)
  WHERE type = 'team_group' AND team_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_unique_sa_group
  ON public.conversations (type)
  WHERE type = 'super_admin_group';

-- 2.4 Kanonik E-posta & Rol Çözümleme Yardımcıları (Çift E-posta v5 uyumlu)
CREATE OR REPLACE FUNCTION public.resolve_canonical_email(p_email text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text;
  v_primary text;
BEGIN
  v_clean := lower(trim(coalesce(p_email, '')));
  IF v_clean = '' THEN
    RETURN '';
  END IF;

  -- Süper Admin ise kendi admin e-postası kanoniktir
  IF EXISTS (SELECT 1 FROM public.super_admins WHERE lower(email) = v_clean) THEN
    RETURN v_clean;
  END IF;

  -- Üye tablosunda ana veya ek e-posta ile eşleşiyorsa ana e-postasını döndür
  SELECT lower(m.email) INTO v_primary
  FROM public.members m
  WHERE m.email IS NOT NULL
    AND (
      lower(m.email) = v_clean
      OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_clean)
    )
  ORDER BY
    CASE WHEN m.role = 'Takım Kaptanı' THEN 0 ELSE 1 END,
    m.created_at ASC
  LIMIT 1;

  RETURN coalesce(v_primary, v_clean);
END;
$$;

CREATE OR REPLACE FUNCTION public.current_user_canonical_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.resolve_canonical_email(public.current_user_email());
$$;

CREATE OR REPLACE FUNCTION public.get_user_messaging_tier(p_email text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_canon text;
  v_sa record;
BEGIN
  v_canon := public.resolve_canonical_email(p_email);
  IF v_canon = '' THEN
    RETURN 'unauthorized';
  END IF;

  SELECT is_founder, can_manage_admins INTO v_sa
  FROM public.super_admins
  WHERE lower(email) = v_canon
  LIMIT 1;

  IF FOUND THEN
    IF v_sa.is_founder OR v_canon = 'saidnumancaliskan1@gmail.com' THEN
      RETURN 'founder';
    ELSIF v_sa.can_manage_admins THEN
      RETURN 'full_admin';
    ELSE
      RETURN 'standard_admin';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.members m
    WHERE m.role = 'Takım Kaptanı'
      AND (
        (m.email IS NOT NULL AND lower(m.email) = v_canon)
        OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_canon)
      )
  ) THEN
    RETURN 'captain';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.members m
    WHERE (m.email IS NOT NULL AND lower(m.email) = v_canon)
       OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_canon)
  ) THEN
    RETURN 'member';
  END IF;

  RETURN 'unauthorized';
END;
$$;

CREATE OR REPLACE FUNCTION public.get_user_display_name(p_email text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_canon text;
  v_name text;
BEGIN
  v_canon := public.resolve_canonical_email(p_email);
  IF v_canon = '' THEN
    RETURN '';
  END IF;

  SELECT full_name INTO v_name
  FROM public.super_admins
  WHERE lower(email) = v_canon
  LIMIT 1;
  IF v_name IS NOT NULL THEN
    RETURN v_name;
  END IF;

  SELECT m.full_name INTO v_name
  FROM public.members m
  WHERE (m.email IS NOT NULL AND lower(m.email) = v_canon)
     OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_canon)
  ORDER BY CASE WHEN m.role = 'Takım Kaptanı' THEN 0 ELSE 1 END, m.created_at ASC
  LIMIT 1;

  RETURN coalesce(v_name, v_canon);
END;
$$;

CREATE OR REPLACE FUNCTION public.is_conversation_participant(p_conv_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_participants cp
    WHERE cp.conversation_id = p_conv_id
      AND cp.user_email = public.current_user_canonical_email()
      AND public.current_user_canonical_email() <> ''
  );
$$;

-- 2.5 Performans Trigger'ı: Yeni mesaj veya mesaj silmede son mesaj özetini güncelle
CREATE OR REPLACE FUNCTION public.update_conversation_last_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_latest record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.conversations
    SET
      last_message_at = NEW.created_at,
      last_message_preview = CASE
        WHEN NEW.is_deleted THEN 'Bu mesaj silindi'
        ELSE left(NEW.content, 80)
      END
    WHERE id = NEW.conversation_id;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.is_deleted = true AND OLD.is_deleted = false THEN
    SELECT id, created_at, content, is_deleted INTO v_latest
    FROM public.messages
    WHERE conversation_id = NEW.conversation_id
    ORDER BY created_at DESC
    LIMIT 1;

    IF FOUND AND v_latest.id = NEW.id THEN
      UPDATE public.conversations
      SET last_message_preview = 'Bu mesaj silindi'
      WHERE id = NEW.conversation_id;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_messages_update_conversation ON public.messages;
CREATE TRIGGER trg_messages_update_conversation
  AFTER INSERT OR UPDATE OF is_deleted ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.update_conversation_last_message();

-- 2.6 Dinamik Grup Senkronizasyon Fonksiyonları
CREATE OR REPLACE FUNCTION public.sync_super_admin_group()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conv_id uuid;
BEGIN
  SELECT id INTO v_conv_id
  FROM public.conversations
  WHERE type = 'super_admin_group'
  LIMIT 1;

  IF v_conv_id IS NULL THEN
    INSERT INTO public.conversations (type, team_id, direct_key, is_archived, last_message_preview)
    VALUES ('super_admin_group', NULL, NULL, false, '')
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_conv_id;

    IF v_conv_id IS NULL THEN
      SELECT id INTO v_conv_id
      FROM public.conversations
      WHERE type = 'super_admin_group'
      LIMIT 1;
    END IF;
  END IF;

  -- Aktif tüm Süper Adminleri ekle/güncelle
  INSERT INTO public.conversation_participants (conversation_id, user_email, user_name, participant_role)
  SELECT
    v_conv_id,
    lower(sa.email),
    sa.full_name,
    CASE
      WHEN sa.is_founder THEN 'Kurucu Süper Admin'
      WHEN sa.can_manage_admins THEN 'Tam Yetkili Süper Admin'
      ELSE 'Standart Süper Admin'
    END
  FROM public.super_admins sa
  ON CONFLICT (conversation_id, user_email) DO UPDATE
  SET
    user_name = EXCLUDED.user_name,
    participant_role = EXCLUDED.participant_role;

  -- Artık Süper Admin olmayanları çıkar
  DELETE FROM public.conversation_participants cp
  WHERE cp.conversation_id = v_conv_id
    AND NOT EXISTS (
      SELECT 1 FROM public.super_admins sa WHERE lower(sa.email) = cp.user_email
    );

  RETURN v_conv_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_team_group(p_team_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conv_id uuid;
BEGIN
  IF p_team_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.teams WHERE id = p_team_id) THEN
    RETURN NULL;
  END IF;

  SELECT id INTO v_conv_id
  FROM public.conversations
  WHERE type = 'team_group' AND team_id = p_team_id
  LIMIT 1;

  IF v_conv_id IS NULL THEN
    INSERT INTO public.conversations (type, team_id, direct_key, is_archived, last_message_preview)
    VALUES ('team_group', p_team_id, NULL, false, '')
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_conv_id;

    IF v_conv_id IS NULL THEN
      SELECT id INTO v_conv_id
      FROM public.conversations
      WHERE type = 'team_group' AND team_id = p_team_id
      LIMIT 1;
    END IF;
  END IF;

  -- 1) Kurucu ve Tam Yetkili Süper Adminler (Standart Süper Adminler HARİÇ!)
  INSERT INTO public.conversation_participants (conversation_id, user_email, user_name, participant_role)
  SELECT
    v_conv_id,
    lower(sa.email),
    sa.full_name,
    CASE WHEN sa.is_founder THEN 'Kurucu Süper Admin' ELSE 'Tam Yetkili Süper Admin' END
  FROM public.super_admins sa
  WHERE sa.is_founder = true OR sa.can_manage_admins = true
  ON CONFLICT (conversation_id, user_email) DO UPDATE
  SET
    user_name = EXCLUDED.user_name,
    participant_role = EXCLUDED.participant_role;

  -- 2) Takımın e-postası olan aktif üyeleri ve kaptanları
  INSERT INTO public.conversation_participants (conversation_id, user_email, user_name, participant_role)
  SELECT DISTINCT ON (lower(m.email))
    v_conv_id,
    lower(m.email),
    m.full_name,
    m.role::text
  FROM public.members m
  WHERE m.team_id = p_team_id
    AND m.email IS NOT NULL
    AND length(trim(m.email)) > 0
  ORDER BY lower(m.email), CASE WHEN m.role = 'Takım Kaptanı' THEN 0 ELSE 1 END, m.created_at ASC
  ON CONFLICT (conversation_id, user_email) DO UPDATE
  SET
    user_name = EXCLUDED.user_name,
    participant_role = CASE
      WHEN conversation_participants.participant_role IN ('Kurucu Süper Admin', 'Tam Yetkili Süper Admin')
        THEN conversation_participants.participant_role
      ELSE EXCLUDED.participant_role
    END;

  -- 3) Yetkisi kalmayanları çıkar (takımdan ayrılan üyeler, yetkisi düşürülen/silinen adminler)
  DELETE FROM public.conversation_participants cp
  WHERE cp.conversation_id = v_conv_id
    AND NOT EXISTS (
      SELECT 1 FROM public.super_admins sa
      WHERE lower(sa.email) = cp.user_email
        AND (sa.is_founder = true OR sa.can_manage_admins = true)
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.team_id = p_team_id
        AND m.email IS NOT NULL
        AND lower(m.email) = cp.user_email
    );

  RETURN v_conv_id;
END;
$$;

-- 2.7 Otomatik Grup Senkronizasyonu ve Arşivleme Trigger'ları
CREATE OR REPLACE FUNCTION public.trg_fn_super_admins_sync_groups()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_team_id uuid;
BEGIN
  PERFORM public.sync_super_admin_group();
  FOR v_team_id IN SELECT id FROM public.teams LOOP
    PERFORM public.sync_team_group(v_team_id);
  END LOOP;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_super_admins_sync_groups ON public.super_admins;
CREATE TRIGGER trg_super_admins_sync_groups
  AFTER INSERT OR UPDATE OR DELETE ON public.super_admins
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_fn_super_admins_sync_groups();

CREATE OR REPLACE FUNCTION public.trg_fn_teams_sync_group()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.sync_team_group(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_teams_sync_group ON public.teams;
CREATE TRIGGER trg_teams_sync_group
  AFTER INSERT ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.trg_fn_teams_sync_group();

CREATE OR REPLACE FUNCTION public.trg_fn_members_sync_and_archive()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_email text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_old_email := lower(trim(coalesce(OLD.email, '')));
    IF v_old_email <> '' THEN
      -- Bu takım bağlamında kaptan-üye arasındaki aktif birebir sohbetleri salt-okunur arşive al
      UPDATE public.conversations c
      SET
        is_archived = true,
        direct_key = NULL,
        archived_reason = CASE
          WHEN OLD.role = 'Takım Kaptanı' THEN 'Kaptan değişikliği'
          ELSE 'Üye takımdan ayrıldı'
        END
      WHERE c.type = 'direct'
        AND c.team_id = OLD.team_id
        AND c.is_archived = false
        AND EXISTS (
          SELECT 1 FROM public.conversation_participants cp
          WHERE cp.conversation_id = c.id
            AND cp.user_email = v_old_email
        );
    END IF;

    PERFORM public.sync_team_group(OLD.team_id);
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_old_email := lower(trim(coalesce(OLD.email, '')));

    -- Kaptan görevi değiştirildiyse o takımın eski kaptan-üye birebir sohbetlerini arşivle
    IF OLD.role = 'Takım Kaptanı' AND NEW.role <> 'Takım Kaptanı' AND v_old_email <> '' THEN
      UPDATE public.conversations c
      SET
        is_archived = true,
        direct_key = NULL,
        archived_reason = 'Kaptan değişikliği'
      WHERE c.type = 'direct'
        AND c.team_id = OLD.team_id
        AND c.is_archived = false
        AND EXISTS (
          SELECT 1 FROM public.conversation_participants cp
          WHERE cp.conversation_id = c.id
            AND cp.user_email = v_old_email
        );
    END IF;

    -- Takım değişikliği olduysa eski takımın sohbetlerini arşivle ve eski grubu senkronize et
    IF OLD.team_id IS DISTINCT FROM NEW.team_id THEN
      IF v_old_email <> '' THEN
        UPDATE public.conversations c
        SET
          is_archived = true,
          direct_key = NULL,
          archived_reason = CASE
            WHEN OLD.role = 'Takım Kaptanı' THEN 'Kaptan değişikliği'
            ELSE 'Üye takımdan ayrıldı'
          END
        WHERE c.type = 'direct'
          AND c.team_id = OLD.team_id
          AND c.is_archived = false
          AND EXISTS (
            SELECT 1 FROM public.conversation_participants cp
            WHERE cp.conversation_id = c.id
              AND cp.user_email = v_old_email
          );
      END IF;
      PERFORM public.sync_team_group(OLD.team_id);
    END IF;

    PERFORM public.sync_team_group(NEW.team_id);
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    PERFORM public.sync_team_group(NEW.team_id);
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_members_sync_and_archive ON public.members;
CREATE TRIGGER trg_members_sync_and_archive
  AFTER INSERT OR UPDATE OR DELETE ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.trg_fn_members_sync_and_archive();

-- 2.8 Mesajlaşma Tabloları RLS Politikaları (%100 İzolasyon)
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "conversations_select" ON public.conversations;
CREATE POLICY "conversations_select" ON public.conversations
  FOR SELECT TO authenticated
  USING (public.is_conversation_participant(id));

DROP POLICY IF EXISTS "conversations_delete_founder" ON public.conversations;
CREATE POLICY "conversations_delete_founder" ON public.conversations
  FOR DELETE TO authenticated
  USING (public.is_founder_admin());

DROP POLICY IF EXISTS "conversation_participants_select" ON public.conversation_participants;
CREATE POLICY "conversation_participants_select" ON public.conversation_participants
  FOR SELECT TO authenticated
  USING (public.is_conversation_participant(conversation_id));

DROP POLICY IF EXISTS "conversation_participants_update_self" ON public.conversation_participants;
CREATE POLICY "conversation_participants_update_self" ON public.conversation_participants
  FOR UPDATE TO authenticated
  USING (user_email = public.current_user_canonical_email())
  WITH CHECK (user_email = public.current_user_canonical_email());

DROP POLICY IF EXISTS "messages_select" ON public.messages;
CREATE POLICY "messages_select" ON public.messages
  FOR SELECT TO authenticated
  USING (
    public.is_conversation_participant(conversation_id)
    AND created_at > coalesce(
      (
        SELECT cp.cleared_at
        FROM public.conversation_participants cp
        WHERE cp.conversation_id = messages.conversation_id
          AND cp.user_email = public.current_user_canonical_email()
      ),
      '-infinity'::timestamptz
    )
  );

DROP POLICY IF EXISTS "messages_insert" ON public.messages;
CREATE POLICY "messages_insert" ON public.messages
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_conversation_participant(conversation_id)
    AND sender_email = public.current_user_canonical_email()
    AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND c.is_archived = false
    )
  );

DROP POLICY IF EXISTS "messages_update_own" ON public.messages;
CREATE POLICY "messages_update_own" ON public.messages
  FOR UPDATE TO authenticated
  USING (sender_email = public.current_user_canonical_email())
  WITH CHECK (sender_email = public.current_user_canonical_email());

DROP POLICY IF EXISTS "messages_delete_founder" ON public.messages;
CREATE POLICY "messages_delete_founder" ON public.messages
  FOR DELETE TO authenticated
  USING (public.is_founder_admin());

-- 2.9 Mesajlaşma RPC'leri (Tek Sorgu Sohbet Listesi, Keyset Sayfalama, Rol Matrisi Kilidi)

-- 2.9.1 Rol matrisine göre birebir sohbet izni kontrolü
CREATE OR REPLACE FUNCTION public.can_start_direct_chat(
  p_sender_email text,
  p_target_email text,
  p_team_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me text;
  v_target text;
  v_my_tier text;
  v_target_tier text;
BEGIN
  v_me := public.resolve_canonical_email(p_sender_email);
  v_target := public.resolve_canonical_email(p_target_email);

  IF v_me = '' OR v_target = '' OR v_me = v_target THEN
    RETURN false;
  END IF;

  v_my_tier := public.get_user_messaging_tier(v_me);
  v_target_tier := public.get_user_messaging_tier(v_target);

  IF v_my_tier = 'unauthorized' OR v_target_tier = 'unauthorized' THEN
    RETURN false;
  END IF;

  -- Kurucu & Tam Yetkili Süper Admin: HERKES ile mesajlaşabilir
  IF v_my_tier IN ('founder', 'full_admin') THEN
    RETURN true;
  END IF;

  -- Standart Süper Admin: Yalnızca Süper Adminler ve Takım Kaptanları (Normal üyelere KAPALI)
  IF v_my_tier = 'standard_admin' THEN
    RETURN v_target_tier IN ('founder', 'full_admin', 'standard_admin', 'captain');
  END IF;

  -- Takım Kaptanı: Tüm Süper Adminler + Kendi kaptanı olduğu takımlardaki her bir üye
  IF v_my_tier = 'captain' THEN
    IF v_target_tier IN ('founder', 'full_admin', 'standard_admin') THEN
      RETURN true;
    END IF;
    RETURN EXISTS (
      SELECT 1
      FROM public.members mc
      JOIN public.members mt ON mt.team_id = mc.team_id
      WHERE mc.role = 'Takım Kaptanı'
        AND mc.email IS NOT NULL AND lower(mc.email) = v_me
        AND mt.email IS NOT NULL AND lower(mt.email) = v_target
        AND (p_team_id IS NULL OR mc.team_id = p_team_id)
    );
  END IF;

  -- Normal Üye: Kurucu + Tam Yetkili Süper Adminler + Bulunduğu takım(lar)ın Takım Kaptan(lar)ı
  -- (Standart Süper Adminlere ve diğer normal üyelere KAPALI)
  IF v_my_tier = 'member' THEN
    IF v_target_tier IN ('founder', 'full_admin') THEN
      RETURN true;
    END IF;
    RETURN EXISTS (
      SELECT 1
      FROM public.members mm
      JOIN public.members mc ON mc.team_id = mm.team_id
      WHERE mm.email IS NOT NULL AND lower(mm.email) = v_me
        AND mc.role = 'Takım Kaptanı'
        AND mc.email IS NOT NULL AND lower(mc.email) = v_target
        AND (p_team_id IS NULL OR mm.team_id = p_team_id)
    );
  END IF;

  RETURN false;
END;
$$;

-- 2.9.2 "+ Yeni Mesaj" için yetkili alıcı listesi (Rol Matrisi)
DROP FUNCTION IF EXISTS public.get_messageable_contacts();
CREATE OR REPLACE FUNCTION public.get_messageable_contacts()
RETURNS TABLE (
  email text,
  full_name text,
  role_group text,
  role_label text,
  team_id uuid,
  team_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me text;
  v_tier text;
BEGIN
  v_me := public.current_user_canonical_email();
  IF v_me = '' THEN
    RETURN;
  END IF;

  v_tier := public.get_user_messaging_tier(v_me);
  IF v_tier = 'unauthorized' THEN
    RETURN;
  END IF;

  -- 1) Süper Admin alıcıları
  IF v_tier IN ('founder', 'full_admin', 'standard_admin', 'captain') THEN
    RETURN QUERY
    SELECT
      lower(sa.email)::text AS email,
      sa.full_name::text AS full_name,
      'admin'::text AS role_group,
      CASE
        WHEN sa.is_founder THEN 'Kurucu Süper Admin'
        WHEN sa.can_manage_admins THEN 'Tam Yetkili Süper Admin'
        ELSE 'Standart Süper Admin'
      END::text AS role_label,
      NULL::uuid AS team_id,
      NULL::text AS team_name
    FROM public.super_admins sa
    WHERE lower(sa.email) <> v_me
    ORDER BY sa.is_founder DESC, sa.can_manage_admins DESC, sa.full_name ASC;
  ELSIF v_tier = 'member' THEN
    -- Normal üye yalnızca Kurucu ve Tam Yetkili Süper Adminlere yazabilir
    RETURN QUERY
    SELECT
      lower(sa.email)::text AS email,
      sa.full_name::text AS full_name,
      'admin'::text AS role_group,
      CASE
        WHEN sa.is_founder THEN 'Kurucu Süper Admin'
        ELSE 'Tam Yetkili Süper Admin'
      END::text AS role_label,
      NULL::uuid AS team_id,
      NULL::text AS team_name
    FROM public.super_admins sa
    WHERE (sa.is_founder = true OR sa.can_manage_admins = true)
      AND lower(sa.email) <> v_me
    ORDER BY sa.is_founder DESC, sa.full_name ASC;
  END IF;

  -- 2) Takım Kaptanları ve Üyeler
  IF v_tier IN ('founder', 'full_admin') THEN
    -- Tüm kaptanlar (tekil e-posta + takım bilgisi)
    RETURN QUERY
    SELECT DISTINCT ON (lower(m.email))
      lower(m.email)::text AS email,
      m.full_name::text AS full_name,
      CASE WHEN m.role = 'Takım Kaptanı' THEN 'captain' ELSE 'member' END::text AS role_group,
      m.role::text AS role_label,
      m.team_id,
      t.name::text AS team_name
    FROM public.members m
    JOIN public.teams t ON t.id = m.team_id
    WHERE m.email IS NOT NULL
      AND length(trim(m.email)) > 0
      AND lower(m.email) <> v_me
      AND NOT EXISTS (SELECT 1 FROM public.super_admins sa WHERE lower(sa.email) = lower(m.email))
    ORDER BY lower(m.email), CASE WHEN m.role = 'Takım Kaptanı' THEN 0 ELSE 1 END, t.name ASC;

  ELSIF v_tier = 'standard_admin' THEN
    -- Yalnızca Takım Kaptanları (Normal üyelere kesinlikle kapalı)
    RETURN QUERY
    SELECT DISTINCT ON (lower(m.email))
      lower(m.email)::text AS email,
      m.full_name::text AS full_name,
      'captain'::text AS role_group,
      'Takım Kaptanı'::text AS role_label,
      m.team_id,
      t.name::text AS team_name
    FROM public.members m
    JOIN public.teams t ON t.id = m.team_id
    WHERE m.role = 'Takım Kaptanı'
      AND m.email IS NOT NULL
      AND length(trim(m.email)) > 0
      AND lower(m.email) <> v_me
      AND NOT EXISTS (SELECT 1 FROM public.super_admins sa WHERE lower(sa.email) = lower(m.email))
    ORDER BY lower(m.email), t.name ASC;

  ELSIF v_tier = 'captain' THEN
    -- Kaptanı olduğu takımların üyeleri (takım bağlamıyla birlikte)
    RETURN QUERY
    SELECT
      lower(mt.email)::text AS email,
      mt.full_name::text AS full_name,
      CASE WHEN mt.role = 'Takım Kaptanı' THEN 'captain' ELSE 'member' END::text AS role_group,
      mt.role::text AS role_label,
      mt.team_id,
      t.name::text AS team_name
    FROM public.members mc
    JOIN public.members mt ON mt.team_id = mc.team_id
    JOIN public.teams t ON t.id = mc.team_id
    WHERE mc.role = 'Takım Kaptanı'
      AND mc.email IS NOT NULL AND lower(mc.email) = v_me
      AND mt.email IS NOT NULL AND length(trim(mt.email)) > 0
      AND lower(mt.email) <> v_me
      AND NOT EXISTS (SELECT 1 FROM public.super_admins sa WHERE lower(sa.email) = lower(mt.email))
    ORDER BY t.name ASC, mt.full_name ASC;

  ELSIF v_tier = 'member' THEN
    -- Bulunduğu takımların Takım Kaptanları
    RETURN QUERY
    SELECT
      lower(mc.email)::text AS email,
      mc.full_name::text AS full_name,
      'captain'::text AS role_group,
      'Takım Kaptanı'::text AS role_label,
      mc.team_id,
      t.name::text AS team_name
    FROM public.members mm
    JOIN public.members mc ON mc.team_id = mm.team_id
    JOIN public.teams t ON t.id = mm.team_id
    WHERE mm.email IS NOT NULL AND lower(mm.email) = v_me
      AND mc.role = 'Takım Kaptanı'
      AND mc.email IS NOT NULL AND length(trim(mc.email)) > 0
      AND lower(mc.email) <> v_me
      AND NOT EXISTS (SELECT 1 FROM public.super_admins sa WHERE lower(sa.email) = lower(mc.email))
    ORDER BY t.name ASC, mc.full_name ASC;
  END IF;
END;
$$;

-- 2.9.3 Birebir Sohbet Başlat veya Mevcut Aktif Sohbeti Getir
DROP FUNCTION IF EXISTS public.start_or_get_direct_conversation(text, uuid);
CREATE OR REPLACE FUNCTION public.start_or_get_direct_conversation(
  p_target_email text,
  p_team_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me text;
  v_target text;
  v_my_tier text;
  v_target_tier text;
  v_ctx_team_id uuid;
  v_direct_key text;
  v_conv_id uuid;
  v_my_role_label text;
  v_target_role_label text;
BEGIN
  v_me := public.current_user_canonical_email();
  v_target := public.resolve_canonical_email(p_target_email);

  IF v_me = '' OR v_target = '' THEN
    RAISE EXCEPTION 'Geçerli bir kullanıcı e-postası gereklidir.';
  END IF;

  IF v_me = v_target THEN
    RAISE EXCEPTION 'Kendinizle birebir sohbet başlatamazsınız.';
  END IF;

  IF NOT public.can_start_direct_chat(v_me, v_target, p_team_id) THEN
    RAISE EXCEPTION 'Bu kişiyle birebir mesajlaşma yetkiniz bulunmuyor.';
  END IF;

  v_my_tier := public.get_user_messaging_tier(v_me);
  v_target_tier := public.get_user_messaging_tier(v_target);

  -- Kaptan <-> Üye sohbetlerinde takım bağlamını kaydet (kaptan değişimi / üye ayrılışında arşivleme için)
  v_ctx_team_id := NULL;
  IF v_my_tier IN ('captain', 'member') AND v_target_tier IN ('captain', 'member') THEN
    IF p_team_id IS NOT NULL THEN
      v_ctx_team_id := p_team_id;
    ELSE
      SELECT m1.team_id INTO v_ctx_team_id
      FROM public.members m1
      JOIN public.members m2 ON m2.team_id = m1.team_id
      WHERE m1.email IS NOT NULL AND lower(m1.email) = v_me
        AND m2.email IS NOT NULL AND lower(m2.email) = v_target
        AND (m1.role = 'Takım Kaptanı' OR m2.role = 'Takım Kaptanı')
      LIMIT 1;
    END IF;
  END IF;

  v_direct_key := least(v_me, v_target) || '::' || greatest(v_me, v_target)
    || CASE WHEN v_ctx_team_id IS NOT NULL THEN '::' || v_ctx_team_id::text ELSE '' END;

  SELECT id INTO v_conv_id
  FROM public.conversations
  WHERE direct_key = v_direct_key
    AND is_archived = false
  LIMIT 1;

  IF v_conv_id IS NOT NULL THEN
    RETURN v_conv_id;
  END IF;

  v_my_role_label := CASE v_my_tier
    WHEN 'founder' THEN 'Kurucu Süper Admin'
    WHEN 'full_admin' THEN 'Tam Yetkili Süper Admin'
    WHEN 'standard_admin' THEN 'Standart Süper Admin'
    WHEN 'captain' THEN 'Takım Kaptanı'
    ELSE 'Üye'
  END;

  v_target_role_label := CASE v_target_tier
    WHEN 'founder' THEN 'Kurucu Süper Admin'
    WHEN 'full_admin' THEN 'Tam Yetkili Süper Admin'
    WHEN 'standard_admin' THEN 'Standart Süper Admin'
    WHEN 'captain' THEN 'Takım Kaptanı'
    ELSE 'Üye'
  END;

  INSERT INTO public.conversations (type, team_id, direct_key, is_archived, last_message_preview)
  VALUES ('direct', v_ctx_team_id, v_direct_key, false, '')
  RETURNING id INTO v_conv_id;

  INSERT INTO public.conversation_participants (conversation_id, user_email, user_name, participant_role)
  VALUES
    (v_conv_id, v_me, public.get_user_display_name(v_me), v_my_role_label),
    (v_conv_id, v_target, public.get_user_display_name(v_target), v_target_role_label)
  ON CONFLICT (conversation_id, user_email) DO NOTHING;

  RETURN v_conv_id;
END;
$$;

-- 2.9.4 Tek Optimize Sorguda Sohbet Listesi + Son Mesaj + Okunmamış Sayacı (Sıfır N+1)
-- Kurucu Admin, Gözüyle Gör modunda p_preview_email vererek salt-okunur liste çekebilir.
DROP FUNCTION IF EXISTS public.get_my_conversations(text);
CREATE OR REPLACE FUNCTION public.get_my_conversations(
  p_preview_email text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  type text,
  team_id uuid,
  team_name text,
  is_archived boolean,
  archived_reason text,
  last_message_at timestamptz,
  last_message_preview text,
  last_read_at timestamptz,
  cleared_at timestamptz,
  unread_count integer,
  other_email text,
  other_name text,
  other_role text,
  participant_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
BEGIN
  IF p_preview_email IS NOT NULL AND trim(p_preview_email) <> '' THEN
    IF NOT public.is_founder_admin() THEN
      RAISE EXCEPTION 'Başka bir kullanıcının mesaj kutusunu yalnızca Kurucu Admin önizleyebilir.';
    END IF;
    v_email := public.resolve_canonical_email(p_preview_email);
  ELSE
    v_email := public.current_user_canonical_email();
  END IF;

  IF v_email = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    c.id,
    c.type,
    c.team_id,
    t.name AS team_name,
    c.is_archived,
    c.archived_reason,
    c.last_message_at,
    CASE
      WHEN cp.cleared_at IS NOT NULL AND c.last_message_at <= cp.cleared_at THEN ''
      ELSE c.last_message_preview
    END AS last_message_preview,
    cp.last_read_at,
    cp.cleared_at,
    (
      SELECT count(*)::integer
      FROM public.messages m
      WHERE m.conversation_id = c.id
        AND m.is_deleted = false
        AND m.sender_email <> v_email
        AND m.created_at > greatest(cp.last_read_at, coalesce(cp.cleared_at, '-infinity'::timestamptz))
    ) AS unread_count,
    other_p.user_email AS other_email,
    other_p.user_name AS other_name,
    other_p.participant_role AS other_role,
    (
      SELECT count(*)::integer
      FROM public.conversation_participants cp2
      WHERE cp2.conversation_id = c.id
    ) AS participant_count
  FROM public.conversation_participants cp
  JOIN public.conversations c ON c.id = cp.conversation_id
  LEFT JOIN public.teams t ON t.id = c.team_id
  LEFT JOIN LATERAL (
    SELECT op.user_email, op.user_name, op.participant_role
    FROM public.conversation_participants op
    WHERE op.conversation_id = c.id
      AND op.user_email <> v_email
    LIMIT 1
  ) other_p ON c.type = 'direct'
  WHERE cp.user_email = v_email
  ORDER BY c.is_archived ASC, c.last_message_at DESC;
END;
$$;

-- 2.9.5 Keyset (Cursor) Sayfalamalı Mesaj Çekme (Varsayılan 30, OFFSET yok)
DROP FUNCTION IF EXISTS public.get_conversation_messages(uuid, timestamptz, integer, text);
CREATE OR REPLACE FUNCTION public.get_conversation_messages(
  p_conversation_id uuid,
  p_before timestamptz DEFAULT NULL,
  p_limit integer DEFAULT 30,
  p_preview_email text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  conversation_id uuid,
  sender_email text,
  sender_name text,
  content text,
  is_deleted boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_cleared_at timestamptz;
  v_safe_limit integer;
BEGIN
  IF p_preview_email IS NOT NULL AND trim(p_preview_email) <> '' THEN
    IF NOT public.is_founder_admin() THEN
      RAISE EXCEPTION 'Başka bir kullanıcının mesajlarını yalnızca Kurucu Admin önizleyebilir.';
    END IF;
    v_email := public.resolve_canonical_email(p_preview_email);
  ELSE
    v_email := public.current_user_canonical_email();
  END IF;

  IF v_email = '' THEN
    RETURN;
  END IF;

  SELECT cp.cleared_at INTO v_cleared_at
  FROM public.conversation_participants cp
  WHERE cp.conversation_id = p_conversation_id
    AND cp.user_email = v_email;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bu sohbete erişim yetkiniz bulunmuyor.';
  END IF;

  v_safe_limit := least(greatest(coalesce(p_limit, 30), 1), 100);

  RETURN QUERY
  SELECT
    m.id,
    m.conversation_id,
    m.sender_email,
    m.sender_name,
    CASE WHEN m.is_deleted THEN '' ELSE m.content END AS content,
    m.is_deleted,
    m.created_at
  FROM public.messages m
  WHERE m.conversation_id = p_conversation_id
    AND (v_cleared_at IS NULL OR m.created_at > v_cleared_at)
    AND (p_before IS NULL OR m.created_at < p_before)
  ORDER BY m.created_at DESC
  LIMIT v_safe_limit;
END;
$$;

-- 2.9.6 Mesaj Gönderme RPC'si
DROP FUNCTION IF EXISTS public.send_conversation_message(uuid, text);
CREATE OR REPLACE FUNCTION public.send_conversation_message(
  p_conversation_id uuid,
  p_content text
)
RETURNS public.messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me text;
  v_content text;
  v_is_archived boolean;
  v_sender_name text;
  v_msg public.messages;
BEGIN
  v_me := public.current_user_canonical_email();
  IF v_me = '' THEN
    RAISE EXCEPTION 'Oturum doğrulanamadı.';
  END IF;

  v_content := trim(coalesce(p_content, ''));
  IF char_length(v_content) = 0 THEN
    RAISE EXCEPTION 'Mesaj içeriği boş olamaz.';
  END IF;
  IF char_length(v_content) > 1000 THEN
    RAISE EXCEPTION 'Mesaj en fazla 1000 karakter olabilir.';
  END IF;

  SELECT c.is_archived INTO v_is_archived
  FROM public.conversations c
  JOIN public.conversation_participants cp ON cp.conversation_id = c.id
  WHERE c.id = p_conversation_id
    AND cp.user_email = v_me;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bu sohbete mesaj gönderme yetkiniz yok.';
  END IF;

  IF v_is_archived THEN
    RAISE EXCEPTION 'Bu sohbet arşivlenmiştir (salt okunur); yeni mesaj gönderilemez.';
  END IF;

  v_sender_name := public.get_user_display_name(v_me);

  INSERT INTO public.messages (conversation_id, sender_email, sender_name, content, is_deleted)
  VALUES (p_conversation_id, v_me, v_sender_name, v_content, false)
  RETURNING * INTO v_msg;

  UPDATE public.conversation_participants
  SET last_read_at = now()
  WHERE conversation_id = p_conversation_id
    AND user_email = v_me;

  RETURN v_msg;
END;
$$;

-- 2.9.7 Okundu İşaretleme (Hafif last_read_at güncellemesi)
DROP FUNCTION IF EXISTS public.mark_conversation_read(uuid);
CREATE OR REPLACE FUNCTION public.mark_conversation_read(p_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me text;
BEGIN
  v_me := public.current_user_canonical_email();
  IF v_me = '' THEN
    RETURN;
  END IF;

  UPDATE public.conversation_participants
  SET last_read_at = now()
  WHERE conversation_id = p_conversation_id
    AND user_email = v_me;
END;
$$;

-- 2.9.8 Benden Temizle (cleared_at = now(), karşı taraf etkilenmez)
DROP FUNCTION IF EXISTS public.clear_conversation_for_me(uuid);
CREATE OR REPLACE FUNCTION public.clear_conversation_for_me(p_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me text;
BEGIN
  v_me := public.current_user_canonical_email();
  IF v_me = '' THEN
    RAISE EXCEPTION 'Oturum doğrulanamadı.';
  END IF;

  UPDATE public.conversation_participants
  SET cleared_at = now(), last_read_at = now()
  WHERE conversation_id = p_conversation_id
    AND user_email = v_me;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bu sohbete erişim yetkiniz yok.';
  END IF;
END;
$$;

-- 2.9.9 Kendi Mesajını Silme (Disk tasarrufu: content = '', is_deleted = true)
DROP FUNCTION IF EXISTS public.delete_own_message(uuid);
CREATE OR REPLACE FUNCTION public.delete_own_message(p_message_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me text;
BEGIN
  v_me := public.current_user_canonical_email();
  IF v_me = '' THEN
    RAISE EXCEPTION 'Oturum doğrulanamadı.';
  END IF;

  UPDATE public.messages
  SET content = '', is_deleted = true
  WHERE id = p_message_id
    AND sender_email = v_me
    AND is_deleted = false;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Yalnızca kendi gönderdiğiniz mesajları silebilirsiniz.';
  END IF;
END;
$$;

-- 2.9.10 Kalıcı Sohbet Silme (Yalnızca Kurucu Admin — CASCADE ile disk tamamen boşalır)
DROP FUNCTION IF EXISTS public.founder_delete_conversation(uuid);
CREATE OR REPLACE FUNCTION public.founder_delete_conversation(p_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type text;
  v_team_id uuid;
BEGIN
  IF NOT public.is_founder_admin() THEN
    RAISE EXCEPTION 'Sohbetleri kalıcı olarak yalnızca Kurucu Süper Admin silebilir.';
  END IF;

  SELECT type, team_id INTO v_type, v_team_id
  FROM public.conversations
  WHERE id = p_conversation_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  DELETE FROM public.conversations WHERE id = p_conversation_id;

  -- Eğer silinen bir grup kanalıysa, temiz boş grup kanalını yeniden oluştur (mesaj geçmişi sıfırlanmış olur)
  IF v_type = 'super_admin_group' THEN
    PERFORM public.sync_super_admin_group();
  ELSIF v_type = 'team_group' AND v_team_id IS NOT NULL THEN
    PERFORM public.sync_team_group(v_team_id);
  END IF;
END;
$$;

-- 2.10 Mevcut tüm Süper Admin ve Takımlar için grup kanallarını oluştur ve senkronize et
DO $$
DECLARE
  v_tid uuid;
BEGIN
  PERFORM public.sync_super_admin_group();
  FOR v_tid IN SELECT id FROM public.teams LOOP
    PERFORM public.sync_team_group(v_tid);
  END LOOP;
END
$$;

-- ============================================================================
-- 3. GLOBAL HATA VE GERİ BİLDİRİM SİSTEMİ (error_feedback_reports)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.error_feedback_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_type text NOT NULL CHECK (report_type IN ('system_error', 'user_feedback')),
  reporter_email text NOT NULL,
  reporter_name text,
  reporter_role text,
  context_page text NOT NULL DEFAULT 'Genel',
  error_details text CHECK (error_details IS NULL OR char_length(error_details) <= 1500),
  user_note text CHECK (user_note IS NULL OR char_length(user_note) <= 1500),
  is_read boolean NOT NULL DEFAULT false,
  is_resolved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reports_status_created
  ON public.error_feedback_reports (is_read, is_resolved, created_at DESC);

ALTER TABLE public.error_feedback_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "error_feedback_reports_insert" ON public.error_feedback_reports;
CREATE POLICY "error_feedback_reports_insert" ON public.error_feedback_reports
  FOR INSERT TO authenticated
  WITH CHECK (
    NOT public.is_founder_admin()
    AND lower(reporter_email) = public.current_user_email()
    AND public.get_user_messaging_tier(public.current_user_email()) <> 'unauthorized'
  );

DROP POLICY IF EXISTS "error_feedback_reports_founder_select" ON public.error_feedback_reports;
CREATE POLICY "error_feedback_reports_founder_select" ON public.error_feedback_reports
  FOR SELECT TO authenticated
  USING (public.is_founder_admin());

DROP POLICY IF EXISTS "error_feedback_reports_founder_update" ON public.error_feedback_reports;
CREATE POLICY "error_feedback_reports_founder_update" ON public.error_feedback_reports
  FOR UPDATE TO authenticated
  USING (public.is_founder_admin())
  WITH CHECK (public.is_founder_admin());

DROP POLICY IF EXISTS "error_feedback_reports_founder_delete" ON public.error_feedback_reports;
CREATE POLICY "error_feedback_reports_founder_delete" ON public.error_feedback_reports
  FOR DELETE TO authenticated
  USING (public.is_founder_admin());

-- Güvenli Hata / Geri Bildirim Gönderme RPC'si
DROP FUNCTION IF EXISTS public.submit_error_feedback_report(text, text, text, text);
CREATE OR REPLACE FUNCTION public.submit_error_feedback_report(
  p_report_type text,
  p_context_page text,
  p_error_details text DEFAULT NULL,
  p_user_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_tier text;
  v_role_label text;
  v_name text;
  v_details text;
  v_note text;
  v_ctx text;
  v_id uuid;
BEGIN
  v_email := public.current_user_email();
  IF v_email = '' THEN
    RAISE EXCEPTION 'Oturum doğrulanamadı.';
  END IF;

  IF public.is_founder_admin() THEN
    RAISE EXCEPTION 'Kurucu Admin kendi bildirim kutusuna rapor gönderemez.';
  END IF;

  v_tier := public.get_user_messaging_tier(v_email);
  IF v_tier = 'unauthorized' THEN
    RAISE EXCEPTION 'Yetkisiz hesaplar bildirim gönderemez.';
  END IF;

  IF p_report_type NOT IN ('system_error', 'user_feedback') THEN
    RAISE EXCEPTION 'Geçersiz bildirim türü.';
  END IF;

  v_ctx := left(coalesce(NULLIF(trim(p_context_page), ''), 'Genel'), 120);
  v_details := NULLIF(left(trim(coalesce(p_error_details, '')), 1500), '');
  v_note := NULLIF(left(trim(coalesce(p_user_note, '')), 1500), '');

  IF v_details IS NULL AND v_note IS NULL THEN
    RAISE EXCEPTION 'Hata detayı veya kullanıcı açıklaması girilmelidir.';
  END IF;

  v_name := public.get_user_display_name(v_email);
  v_role_label := CASE v_tier
    WHEN 'full_admin' THEN 'Tam Yetkili Süper Admin'
    WHEN 'standard_admin' THEN 'Standart Süper Admin'
    WHEN 'captain' THEN 'Takım Kaptanı'
    ELSE 'Üye'
  END;

  INSERT INTO public.error_feedback_reports (
    report_type, reporter_email, reporter_name, reporter_role,
    context_page, error_details, user_note, is_read, is_resolved
  ) VALUES (
    p_report_type, v_email, v_name, v_role_label,
    v_ctx, v_details, v_note, false, false
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- ============================================================================
-- 4. REALTIME YAYINI (Minimal & Hafif)
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'conversations'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'error_feedback_reports'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.error_feedback_reports;
  END IF;
END
$$;

-- PostgREST şema önbelleğini yenile
NOTIFY pgrst, 'reload schema';
