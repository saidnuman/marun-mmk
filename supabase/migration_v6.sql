-- ============================================================================
-- MMK (Marmara Üniversitesi Mekatronik Kulübü)
-- TEK DOSYA TAM VERİTABANI GEÇİŞİ & ŞEMASI — v6 (v1 + v2 + v3 + v4 + v5 + v6)
--
-- Özellikler:
--   • TAMAMEN IDEMPOTENT: Hem sıfırdan boş veritabanında hem de mevcut
--     v1 / v2 / v3 / v4 / v5 veritabanlarında TEK SEFERDE güvenle çalışır.
--   • MEVCUT VERİYİ KORUR: Hiçbir tabloyu silmez (DROP TABLE yok), mevcut
--     üyeleri, takımları, mesajları ve arşivleri korur.
--   • Kapsam:
--       - v1-v3: Takımlar, Üyeler, İSG, T.C. gizliliği (member_private_info),
--                Kaptan onay talepleri, Mesajlar, Eski Üyeler, Dönem Geçişi
--       - v4   : Kurucu kilidi (saidnumancaliskan1@gmail.com), Tam Yetkili &
--                Standart Süper Admin kotaları, Admin onay havuzu, Audit Log,
--                Drive/Dönem yetki kilidi, özel mesaj gizliliği
--       - v5   : Opsiyonel e-posta, Çift e-posta (secondary_email),
--                email OR secondary_email RLS/RPC eşleştirmesi,
--                UPDATE != former_members düzenleme güvenliği
--       - v6   : Kurucu <-> Tam Yetkili Süper Admin doğrudan sohbet &
--                hata bildirim kanalı (admin_direct_messages + RLS + RPC)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Sabit Görev Enum'u
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'member_role') THEN
    CREATE TYPE public.member_role AS ENUM (
      'Takım Kaptanı',
      'Kaptan Yardımcısı',
      'Üye',
      'Mekanik Birim Başkanı',
      'Elektronik Birim Başkanı',
      'Yazılım Birim Başkanı',
      'Bilgisayar Birim Başkanı',
      'Analiz Birim Başkanı',
      'Sponsorluk Başkanı',
      'Mekanik Birimi',
      'Elektronik Birimi',
      'Yazılım Birimi',
      'Bilgisayar Birimi',
      'Analiz Birimi',
      'Sponsorluk Birimi'
    );
  END IF;
END
$$;

-- ============================================================================
-- 2. TABLOLAR
-- ============================================================================

-- 2.1 Süper Adminler
CREATE TABLE IF NOT EXISTS public.super_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL CHECK (char_length(trim(full_name)) > 0),
  email text NOT NULL UNIQUE CHECK (email = lower(trim(email)) AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  is_founder boolean NOT NULL DEFAULT false,
  can_manage_admins boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2.2 Takımlar
CREATE TABLE IF NOT EXISTS public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  category text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif', 'Pasif', 'Belirsiz')),
  contact_note text,
  drive_file_id text,
  drive_file_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2.3 Üyeler
CREATE TABLE IF NOT EXISTS public.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  full_name text NOT NULL CHECK (char_length(trim(full_name)) > 0),
  role public.member_role NOT NULL DEFAULT 'Üye',
  phone text,
  email text,
  secondary_email text,
  student_no text,
  department text,
  isg_status boolean NOT NULL DEFAULT false,
  isg_form_link text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_members_captain_email CHECK (
    role <> 'Takım Kaptanı'
    OR (email IS NOT NULL AND length(trim(email)) > 0)
  ),
  CONSTRAINT chk_members_distinct_emails CHECK (
    secondary_email IS NULL
    OR email IS NULL
    OR lower(trim(secondary_email)) <> lower(trim(email))
  )
);

-- 2.3.1 Üye Gizli Bilgileri (T.C. Kimlik No — Yalnızca Süper Admin)
CREATE TABLE IF NOT EXISTS public.member_private_info (
  member_id uuid PRIMARY KEY REFERENCES public.members(id) ON DELETE CASCADE,
  tc_no text CHECK (tc_no IS NULL OR tc_no ~ '^[0-9]{11}$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2.4 Kulüp Genel Notları (Sadece Süper Admin)
CREATE TABLE IF NOT EXISTS public.club_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(trim(title)) > 0),
  content text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2.5 Uygulama Ayarları (Drive klasör/dosya ID vb. — Sadece Süper Admin)
CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY,
  value text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2.6 Kaptan Değişiklik Talepleri
CREATE TABLE IF NOT EXISTS public.change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  submitted_by_email text NOT NULL,
  submitted_by_name text NOT NULL,
  submission_note text CHECK (submission_note IS NULL OR char_length(submission_note) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partially_resolved', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by_email text
);

-- 2.7 Kaptan Değişiklik Talep Kalemleri
CREATE TABLE IF NOT EXISTS public.change_request_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.change_requests(id) ON DELETE CASCADE,
  entity_type text NOT NULL CHECK (entity_type IN ('team', 'member')),
  action_type text NOT NULL CHECK (action_type IN ('create', 'update', 'delete')),
  target_id uuid,
  before_data jsonb,
  after_data jsonb,
  item_status text NOT NULL DEFAULT 'pending' CHECK (item_status IN ('pending', 'approved', 'rejected')),
  resolved_at timestamptz
);

-- 2.8 Süper Admin <-> Takım Kaptanları Mini Sohbet
CREATE TABLE IF NOT EXISTS public.team_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  sender_email text NOT NULL,
  sender_name text NOT NULL,
  sender_role text NOT NULL CHECK (sender_role IN ('super_admin', 'captain')),
  recipient_email text,
  content text NOT NULL CHECK (char_length(trim(content)) > 0 AND char_length(content) <= 1000),
  read_by_admin boolean NOT NULL DEFAULT false,
  read_by_captain boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2.9 Silinen Üyeler Arşivi (Yalnızca Süper Admin)
CREATE TABLE IF NOT EXISTS public.former_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  tc_no text,
  role text NOT NULL,
  phone text,
  email text,
  secondary_email text,
  student_no text,
  department text,
  isg_status boolean NOT NULL DEFAULT false,
  isg_form_link text,
  team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
  team_name text NOT NULL,
  team_category text NOT NULL DEFAULT '',
  season_name text NOT NULL DEFAULT '2026-2027',
  joined_at timestamptz NOT NULL,
  left_at timestamptz NOT NULL DEFAULT now(),
  removed_by_email text NOT NULL
);

-- 2.10 Akademik Dönemler / Sezonlar (Yalnızca Süper Admin)
CREATE TABLE IF NOT EXISTS public.academic_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL UNIQUE CHECK (char_length(trim(label)) > 0),
  start_year integer NOT NULL,
  end_year integer NOT NULL CHECK (end_year = start_year + 1),
  is_active boolean NOT NULL DEFAULT false,
  drive_folder_id text,
  teams_drive_folder_id text,
  master_excel_drive_file_id text,
  master_excel_drive_file_name text,
  former_members_excel_drive_file_id text,
  former_members_excel_drive_file_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);

-- 2.11 Kapanan Dönem Anlık Görüntüleri (Yalnızca Süper Admin — Salt Okunur Arşiv)
CREATE TABLE IF NOT EXISTS public.term_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  term_id uuid NOT NULL UNIQUE REFERENCES public.academic_terms(id) ON DELETE CASCADE,
  term_label text NOT NULL,
  teams_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  former_members_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_email text NOT NULL
);

-- 2.12 Admin Değişiklik Onay Havuzu (v4)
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

-- 2.13 Admin İşlem Geçmişi / Audit Log (v4 — Değiştirilemez)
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

-- 2.14 Kurucu <-> Tam Yetkili Süper Admin Doğrudan Sohbet & Hata Bildirim Kanalı (v6)
CREATE TABLE IF NOT EXISTS public.admin_direct_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_email text NOT NULL CHECK (admin_email = lower(trim(admin_email))),
  sender_email text NOT NULL,
  sender_name text NOT NULL,
  sender_role text NOT NULL CHECK (sender_role IN ('founder', 'full_admin')),
  content text NOT NULL CHECK (char_length(trim(content)) > 0 AND char_length(content) <= 2000),
  is_error_report boolean NOT NULL DEFAULT false,
  read_by_founder boolean NOT NULL DEFAULT false,
  read_by_admin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Varsayılan ilk aktif dönem (2026-2027)
INSERT INTO public.academic_terms (label, start_year, end_year, is_active)
SELECT '2026-2027', 2026, 2027, true
WHERE NOT EXISTS (SELECT 1 FROM public.academic_terms);


-- ============================================================================
-- 2.B MEVCUT TABLOLAR İÇİN İDEMPOTENT SÜTUN, VERİ VE KISIT YÜKSELTME (v1 -> v6)
-- (Mevcut v1-v5 veritabanlarında eksik sütunları ekler, veriyi bozmadan normalize eder)
-- ============================================================================

-- super_admins (v4 hiyerarşi sütunları & Kurucu sabitleme)
ALTER TABLE public.super_admins
  ADD COLUMN IF NOT EXISTS is_founder boolean NOT NULL DEFAULT false;

ALTER TABLE public.super_admins
  ADD COLUMN IF NOT EXISTS can_manage_admins boolean NOT NULL DEFAULT false;

INSERT INTO public.super_admins (full_name, email, is_founder, can_manage_admins)
VALUES ('Said Numan Çalışkan', 'saidnumancaliskan1@gmail.com', true, true)
ON CONFLICT (email) DO UPDATE
SET
  is_founder = true,
  can_manage_admins = true;

UPDATE public.super_admins
SET is_founder = false
WHERE lower(email) <> 'saidnumancaliskan1@gmail.com'
  AND is_founder = true;

-- teams (Drive sütunları)
ALTER TABLE public.teams
  ADD COLUMN IF NOT EXISTS drive_file_id text;

ALTER TABLE public.teams
  ADD COLUMN IF NOT EXISTS drive_file_name text;

-- members (v5 opsiyonel e-posta + çift e-posta + normalizasyon + CHECK kısıtları)
ALTER TABLE public.members
  ALTER COLUMN email DROP NOT NULL;

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS secondary_email text;

UPDATE public.members
SET
  email = NULLIF(lower(trim(coalesce(email, ''))), ''),
  secondary_email = NULLIF(lower(trim(coalesce(secondary_email, ''))), '')
WHERE email IS NOT NULL OR secondary_email IS NOT NULL;

UPDATE public.members
SET
  email = secondary_email,
  secondary_email = NULL
WHERE email IS NULL
  AND secondary_email IS NOT NULL;

UPDATE public.members
SET secondary_email = NULL
WHERE email IS NOT NULL
  AND secondary_email IS NOT NULL
  AND lower(trim(email)) = lower(trim(secondary_email));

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

-- change_requests (açıklama notu)
ALTER TABLE public.change_requests
  ADD COLUMN IF NOT EXISTS submission_note text;

-- team_messages (v4 kişiye özel alıcı sütunu)
ALTER TABLE public.team_messages
  ADD COLUMN IF NOT EXISTS recipient_email text;

-- former_members (v4 sezon adı + v5 ek e-posta)
ALTER TABLE public.former_members
  ADD COLUMN IF NOT EXISTS season_name text NOT NULL DEFAULT '2026-2027';

ALTER TABLE public.former_members
  ADD COLUMN IF NOT EXISTS secondary_email text;

-- academic_terms (v4 Drive klasör/dosya sütunları)
ALTER TABLE public.academic_terms
  ADD COLUMN IF NOT EXISTS teams_drive_folder_id text;

ALTER TABLE public.academic_terms
  ADD COLUMN IF NOT EXISTS master_excel_drive_file_name text;

ALTER TABLE public.academic_terms
  ADD COLUMN IF NOT EXISTS former_members_excel_drive_file_name text;

-- v4 ek indeksleri
CREATE INDEX IF NOT EXISTS idx_admin_change_requests_status_created
  ON public.admin_change_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
  ON public.admin_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_former_members_season_name
  ON public.former_members (season_name);
CREATE INDEX IF NOT EXISTS idx_team_messages_recipient_email
  ON public.team_messages (lower(recipient_email))
  WHERE recipient_email IS NOT NULL;

-- ============================================================================
-- 3. İNDEKSLER
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_super_admins_email_lower ON public.super_admins (lower(email));
CREATE INDEX IF NOT EXISTS idx_members_team_id ON public.members (team_id);
CREATE INDEX IF NOT EXISTS idx_members_email_lower ON public.members (lower(email));
CREATE INDEX IF NOT EXISTS idx_members_secondary_email_lower ON public.members (lower(secondary_email)) WHERE secondary_email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_members_team_role ON public.members (team_id, role);
CREATE INDEX IF NOT EXISTS idx_change_requests_team_id ON public.change_requests (team_id);
CREATE INDEX IF NOT EXISTS idx_change_requests_status ON public.change_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_change_request_items_request_id ON public.change_request_items (request_id);
CREATE INDEX IF NOT EXISTS idx_team_messages_team_created ON public.team_messages (team_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_team_messages_unread_admin ON public.team_messages (team_id) WHERE read_by_admin = false;
CREATE INDEX IF NOT EXISTS idx_team_messages_unread_captain ON public.team_messages (team_id) WHERE read_by_captain = false;
CREATE INDEX IF NOT EXISTS idx_former_members_left_at ON public.former_members (left_at DESC);
CREATE INDEX IF NOT EXISTS idx_former_members_team_id ON public.former_members (team_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_academic_terms_single_active
  ON public.academic_terms (is_active)
  WHERE is_active = true;
CREATE INDEX IF NOT EXISTS idx_academic_terms_start_year ON public.academic_terms (start_year DESC);
CREATE INDEX IF NOT EXISTS idx_term_snapshots_created_at ON public.term_snapshots (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_direct_messages_admin_created ON public.admin_direct_messages (lower(admin_email), created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_direct_messages_unread_founder ON public.admin_direct_messages (lower(admin_email)) WHERE read_by_founder = false;
CREATE INDEX IF NOT EXISTS idx_admin_direct_messages_unread_admin ON public.admin_direct_messages (lower(admin_email)) WHERE read_by_admin = false;

-- Bekleyen Talep Kilidi (Çakışma Önleme): Bir takım için aynı anda yalnızca 1 açık talep olabilir
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open_change_request_per_team
  ON public.change_requests (team_id)
  WHERE resolved_at IS NULL;

-- ============================================================================
-- 4. TETİKLEYİCİLER (TRIGGERS) VE İŞ KURALLARI
-- ============================================================================

-- 4.1 updated_at otomatik güncelleme
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_teams_updated_at ON public.teams;
CREATE TRIGGER trg_teams_updated_at
  BEFORE UPDATE ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_members_updated_at ON public.members;
CREATE TRIGGER trg_members_updated_at
  BEFORE UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_member_private_info_updated_at ON public.member_private_info;
CREATE TRIGGER trg_member_private_info_updated_at
  BEFORE UPDATE ON public.member_private_info
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_club_notes_updated_at ON public.club_notes;
CREATE TRIGGER trg_club_notes_updated_at
  BEFORE UPDATE ON public.club_notes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_app_settings_updated_at ON public.app_settings;
CREATE TRIGGER trg_app_settings_updated_at
  BEFORE UPDATE ON public.app_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4.2 E-posta normalizasyonu (lowercase + trim)
CREATE OR REPLACE FUNCTION public.normalize_email_field()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.email IS NOT NULL THEN
    NEW.email := NULLIF(lower(trim(NEW.email)), '');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_super_admins_normalize_email ON public.super_admins;
CREATE TRIGGER trg_super_admins_normalize_email
  BEFORE INSERT OR UPDATE ON public.super_admins
  FOR EACH ROW EXECUTE FUNCTION public.normalize_email_field();

CREATE OR REPLACE FUNCTION public.normalize_member_emails()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.email := NULLIF(lower(trim(coalesce(NEW.email, ''))), '');
  NEW.secondary_email := NULLIF(lower(trim(coalesce(NEW.secondary_email, ''))), '');

  IF NEW.email IS NULL AND NEW.secondary_email IS NOT NULL THEN
    NEW.email := NEW.secondary_email;
    NEW.secondary_email := NULL;
  END IF;

  IF NEW.email IS NOT NULL AND NEW.secondary_email IS NOT NULL AND NEW.email = NEW.secondary_email THEN
    RAISE EXCEPTION 'Ana e-posta ve ek e-posta aynı olamaz.';
  END IF;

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

-- 4.3 Takım Kaptanı kuralları: En fazla 2 kaptan + geçerli e-posta zorunluluğu
-- DEFERRABLE INITIALLY DEFERRED sayesinde aynı işlemde bir kaptanı düşürüp diğerini atamak mümkün olur
CREATE OR REPLACE FUNCTION public.enforce_captain_rules()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_captain_count integer;
BEGIN
  IF NEW.role = 'Takım Kaptanı' THEN
    IF NEW.email IS NULL OR NEW.email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
      RAISE EXCEPTION 'Takım Kaptanı rolü için geçerli bir e-posta adresi zorunludur.';
    END IF;

    SELECT count(*) INTO v_captain_count
    FROM public.members
    WHERE team_id = NEW.team_id
      AND role = 'Takım Kaptanı';

    IF v_captain_count > 2 THEN
      RAISE EXCEPTION 'Bir takımda en fazla 2 adet Takım Kaptanı bulunabilir.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_members_enforce_captain_rules ON public.members;
CREATE CONSTRAINT TRIGGER trg_members_enforce_captain_rules
  AFTER INSERT OR UPDATE OF role, team_id, email, secondary_email ON public.members
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.enforce_captain_rules();

-- 4.4 Süper Admin Kurucu Koruması, Kademe Kotaları ve Silme Kilidi (v4)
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

-- ============================================================================
-- 5. YETKİ YARDIMCI FONKSİYONLARI (SECURITY DEFINER)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_user_email()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT lower(trim(coalesce(auth.jwt() ->> 'email', '')));
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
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
  );
$$;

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
-- 6. ROW LEVEL SECURITY (RLS) POLİTİKALARI
-- ============================================================================

ALTER TABLE public.super_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_private_info ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.change_request_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.former_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.term_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_direct_messages ENABLE ROW LEVEL SECURITY;

-- 6.1 super_admins: Hiyerarşik RLS politikaları (v4)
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

-- 6.2 teams:
-- Süper Admin tüm CRUD işlemlerini yapar.
-- Kaptan yalnızca kaptanı olduğu takımları görür (doğrudan yazamaz).
-- Üye yalnızca üyesi olduğu takımları görür (doğrudan yazamaz).
DROP POLICY IF EXISTS "teams_select" ON public.teams;
CREATE POLICY "teams_select" ON public.teams
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_captain_of_team(id)
    OR public.is_member_of_team(id)
  );

DROP POLICY IF EXISTS "teams_insert_admin" ON public.teams;
CREATE POLICY "teams_insert_admin" ON public.teams
  FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "teams_update_admin" ON public.teams;
CREATE POLICY "teams_update_admin" ON public.teams
  FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "teams_delete_admin" ON public.teams;
CREATE POLICY "teams_delete_admin" ON public.teams
  FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- 6.3 members:
-- KRİTİK SÜTUN GİZLİLİĞİ:
-- Süper Admin tüm satır ve sütunlara tam yetkili.
-- Kaptan sadece kaptanı olduğu takımın üyelerini okuyabilir (doğrudan yazamaz).
-- Normal Üye doğrudan members tablosundan YALNIZCA KENDİ satırını okuyabilir!
-- Takımdaki diğer üyelerin maskelenmiş listesini ise get_team_members_safe() RPC üzerinden görür.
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

DROP POLICY IF EXISTS "members_insert_admin" ON public.members;
CREATE POLICY "members_insert_admin" ON public.members
  FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "members_update_admin" ON public.members;
CREATE POLICY "members_update_admin" ON public.members
  FOR UPDATE TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "members_delete_admin" ON public.members;
CREATE POLICY "members_delete_admin" ON public.members
  FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- 6.4 club_notes: Sadece Süper Admin
DROP POLICY IF EXISTS "club_notes_admin_all" ON public.club_notes;
CREATE POLICY "club_notes_admin_all" ON public.club_notes
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 6.5 app_settings: Okuma tüm Süper Adminlere, yazma YALNIZCA Kurucu + Tam Yetkiliye açık (v4)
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

-- 6.6 change_requests:
-- Süper Admin tüm talepleri görür ve yönetir.
-- Kaptan sadece kendi takımının taleplerini görebilir (yeni talep submit_team_change_request RPC ile oluşturulur).
DROP POLICY IF EXISTS "change_requests_select" ON public.change_requests;
CREATE POLICY "change_requests_select" ON public.change_requests
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_captain_of_team(team_id)
  );

DROP POLICY IF EXISTS "change_requests_admin_modify" ON public.change_requests;
CREATE POLICY "change_requests_admin_modify" ON public.change_requests
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 6.7 change_request_items:
DROP POLICY IF EXISTS "change_request_items_select" ON public.change_request_items;
CREATE POLICY "change_request_items_select" ON public.change_request_items
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.change_requests cr
      WHERE cr.id = change_request_items.request_id
        AND public.is_captain_of_team(cr.team_id)
    )
  );

DROP POLICY IF EXISTS "change_request_items_admin_modify" ON public.change_request_items;
CREATE POLICY "change_request_items_admin_modify" ON public.change_request_items
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 6.8 member_private_info: Sadece Süper Admin (T.C. Kimlik No gizliliği)
DROP POLICY IF EXISTS "member_private_info_admin_all" ON public.member_private_info;
CREATE POLICY "member_private_info_admin_all" ON public.member_private_info
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 6.9 team_messages: Kişiye özel alıcı gizliliği dahil (v4)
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

-- 6.10 former_members: Sadece Süper Admin
DROP POLICY IF EXISTS "former_members_admin_all" ON public.former_members;
CREATE POLICY "former_members_admin_all" ON public.former_members
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 6.11 academic_terms: Okuma tüm Süper Adminlere, yazma YALNIZCA Kurucu + Tam Yetkiliye açık (v4)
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

-- 6.12 term_snapshots: Sadece Süper Admin
DROP POLICY IF EXISTS "term_snapshots_admin_all" ON public.term_snapshots;
CREATE POLICY "term_snapshots_admin_all" ON public.term_snapshots
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- 6.13 admin_change_requests: Yalnızca yetkili onaycılar ve talebi oluşturan okuyabilir (v4)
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

-- 6.14 admin_audit_logs: Yalnızca Süper Admin SELECT (UPDATE/DELETE kesinlikle yasak — v4)
DROP POLICY IF EXISTS "admin_audit_logs_select" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_select" ON public.admin_audit_logs
  FOR SELECT TO authenticated
  USING (public.is_super_admin());

-- 6.15 admin_direct_messages: Yalnızca Kurucu Admin ve ilgili Tam Yetkili Süper Admin (v6)
DROP POLICY IF EXISTS "admin_direct_messages_select" ON public.admin_direct_messages;
CREATE POLICY "admin_direct_messages_select" ON public.admin_direct_messages
  FOR SELECT TO authenticated
  USING (
    public.is_founder_admin()
    OR (
      public.is_full_super_admin()
      AND lower(admin_email) = public.current_user_email()
    )
  );

-- ============================================================================
-- 7. RPC FONKSİYONLARI (VERİTABANI KATMANI GÜVENLİK & ATOMİK İŞLEMLER)
-- ============================================================================

-- 7.1 Giriş yapan kullanıcının rolünü ve kapsamını çözümler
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

  -- Tüm üye/kaptan olunan takımlar (Ana veya Ek E-posta ile)
  SELECT array_agg(DISTINCT m.team_id) INTO v_member_teams
  FROM public.members m
  WHERE (m.email IS NOT NULL AND lower(m.email) = v_email)
     OR (m.secondary_email IS NOT NULL AND lower(m.secondary_email) = v_email);

  -- 2) Takım Kaptanı kontrolü (hibrit yetki dahil: üye olduğu tüm takımlar member_team_ids içinde döner)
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

  -- 4) Hiçbir tabloda eşleşmiyorsa Yetkisiz Erişim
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

-- 7.2 Sütun Bazlı Gizlilik Sağlayan Üye Listeleme RPC'si
-- Üye rolündeki kullanıcılar için diğer üyelerin telefon, öğrenci no, bölüm, İSG durumu ve İSG linki
-- veritabanı seviyesinde NULL olarak maskelenir; kendi satırı tam döner.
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

-- 7.2.1 Tüm oturum açmış kullanıcılar için Süper Admin iletişim bilgisi (Kurucu her zaman ilk sırada)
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

-- 7.2.2 Atomik Üye Arşivleme ve Silme (Sadece Süper Admin)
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

-- 7.2.3 Mini Sohbet: Mesaj Gönderme ve Okundu İşaretleme (v4 alıcı gizliliği dahil)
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

-- 7.3 Kaptan Değişiklik Talebi Gönderme RPC'si
-- İSG ve T.C. alanlarının değiştirilmesini, bekleyen talep varken yeni talep gönderilmesini ve
-- >2 kaptan / e-postasız kaptan atamasını sunucu tarafında reddeder.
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

  -- Bekleyen talep kilidi kontrolü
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
        -- Enum geçerliliğini doğrula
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

-- 7.4 Atomik Onay / Reddetme RPC'si (Sadece Süper Admin)
-- p_decisions formatı: [{"item_id": "uuid", "decision": "approved" | "rejected"}, ...]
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

  -- Önce delete ve demotion/update, sonra create işlemlerini uygula (kaptan değişimi çakışmasını önlemek için)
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
      -- APPROVED: Ana tablolara uygula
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
        -- Güvenlik doğrulaması: İSG ve T.C. alanları kesinlikle payload üzerinden değiştirilemez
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
          -- İSG alanlarına kesinlikle dokunulmaz; YALNIZCA mevcut satır üzerinde UPDATE (asla former_members'a yazmaz)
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

  -- İşlem sonunda takımın kaptan sayısını sunucu tarafında kesin doğrula (<= 2)
  SELECT count(*) INTO v_captain_count
  FROM public.members
  WHERE team_id = v_req.team_id AND role = 'Takım Kaptanı';

  IF v_captain_count > 2 THEN
    RAISE EXCEPTION 'Onay reddedildi: Bir takımda en fazla 2 adet Takım Kaptanı bulunabilir.';
  END IF;

  -- Üst talep durumunu güncelle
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

-- 7.5 Atomik Yeni Dönem Geçişi RPC'si (Sadece Süper Admin)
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

-- 7.6 Süper Admin Yönetimi ve Onay Havuzu RPC'leri (v4)
-- (Bkz. supabase/migration_v4.sql — birebir aynı atomik fonksiyonlar)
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

  IF v_actor.is_founder THEN
    INSERT INTO public.super_admins (full_name, email, is_founder, can_manage_admins)
    VALUES (v_clean_name, v_clean_email, false, coalesce(p_can_manage_admins, false))
    RETURNING * INTO v_new_admin;

    INSERT INTO public.admin_audit_logs (
      event_type, actor_email, actor_name, target_email, target_name, details
    ) VALUES (
      'admin_added', v_actor.email, v_actor.full_name, v_new_admin.email, v_new_admin.full_name,
      CASE WHEN v_new_admin.can_manage_admins THEN 'Tam Yetkili Süper Admin olarak doğrudan eklendi.'
           ELSE 'Standart Süper Admin olarak doğrudan eklendi.' END
    );
    RETURN jsonb_build_object('mode', 'applied', 'admin', to_jsonb(v_new_admin));
  END IF;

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
      'admin_added', v_actor.email, v_actor.full_name, v_new_admin.email, v_new_admin.full_name,
      'Tam Yetkili tarafından Standart Süper Admin olarak doğrudan eklendi.'
    );
    RETURN jsonb_build_object('mode', 'applied', 'admin', to_jsonb(v_new_admin));
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.admin_change_requests
    WHERE status = 'pending' AND action_type = 'add_admin' AND lower(target_email) = v_clean_email
  ) THEN
    RAISE EXCEPTION 'Bu kişi için zaten onay bekleyen bir admin ekleme talebi bulunuyor.';
  END IF;

  INSERT INTO public.admin_change_requests (
    action_type, target_email, target_full_name, requested_by_email, requested_by_name, note, status
  ) VALUES (
    'add_admin', v_clean_email, v_clean_name, v_actor.email, v_actor.full_name, v_clean_note, 'pending'
  ) RETURNING * INTO v_req;

  INSERT INTO public.admin_audit_logs (
    event_type, actor_email, actor_name, target_email, target_name, details
  ) VALUES (
    'request_created', v_actor.email, v_actor.full_name, v_clean_email, v_clean_name,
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
  SELECT * INTO v_actor FROM public.super_admins WHERE lower(email) = public.current_user_email() LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bu işlem yalnızca Süper Admin tarafından yapılabilir.'; END IF;

  SELECT * INTO v_target FROM public.super_admins WHERE id = p_admin_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Süper Admin kaydı bulunamadı.'; END IF;
  IF v_target.is_founder OR lower(v_target.email) = 'saidnumancaliskan1@gmail.com' THEN
    RAISE EXCEPTION 'Kurucu Süper Admin hesabı hiçbir koşulda silinemez.';
  END IF;
  IF lower(v_target.email) = lower(v_actor.email) THEN
    RAISE EXCEPTION 'Kendi Süper Admin hesabınızı silemezsiniz.';
  END IF;

  v_clean_note := NULLIF(trim(coalesce(p_note, '')), '');

  IF v_actor.is_founder OR (v_actor.can_manage_admins AND NOT v_target.can_manage_admins) THEN
    DELETE FROM public.super_admins WHERE id = v_target.id;
    INSERT INTO public.admin_audit_logs (
      event_type, actor_email, actor_name, target_email, target_name, details
    ) VALUES (
      'admin_removed', v_actor.email, v_actor.full_name, v_target.email, v_target.full_name,
      CASE WHEN v_actor.is_founder THEN 'Kurucu tarafından Süper Admin yetkisi kaldırıldı.'
           ELSE 'Tam Yetkili tarafından Standart Süper Admin yetkisi kaldırıldı.' END
    );
    RETURN jsonb_build_object('mode', 'applied', 'removed_email', v_target.email);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.admin_change_requests
    WHERE status = 'pending' AND action_type = 'remove_admin' AND lower(target_email) = lower(v_target.email)
  ) THEN
    RAISE EXCEPTION 'Bu kişi için zaten onay bekleyen bir admin silme talebi bulunuyor.';
  END IF;

  INSERT INTO public.admin_change_requests (
    action_type, target_email, target_full_name, requested_by_email, requested_by_name, note, status
  ) VALUES (
    'remove_admin', v_target.email, v_target.full_name, v_actor.email, v_actor.full_name, v_clean_note, 'pending'
  ) RETURNING * INTO v_req;

  INSERT INTO public.admin_audit_logs (
    event_type, actor_email, actor_name, target_email, target_name, details
  ) VALUES (
    'request_created', v_actor.email, v_actor.full_name, v_target.email, v_target.full_name,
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
  SELECT * INTO v_actor FROM public.super_admins WHERE lower(email) = public.current_user_email() LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bu işlem yalnızca Süper Admin tarafından yapılabilir.'; END IF;

  SELECT * INTO v_target FROM public.super_admins WHERE id = p_admin_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Süper Admin kaydı bulunamadı.'; END IF;
  IF v_target.is_founder OR lower(v_target.email) = 'saidnumancaliskan1@gmail.com' THEN
    RAISE EXCEPTION 'Kurucu Süper Admin yetkisi değiştirilemez.';
  END IF;
  IF v_target.can_manage_admins = p_can_manage_admins THEN
    RAISE EXCEPTION 'Bu kullanıcının yetki düzeyi zaten seçilen durumda.';
  END IF;

  v_clean_note := NULLIF(trim(coalesce(p_note, '')), '');

  IF v_actor.is_founder THEN
    UPDATE public.super_admins SET can_manage_admins = p_can_manage_admins WHERE id = v_target.id RETURNING * INTO v_target;
    INSERT INTO public.admin_audit_logs (
      event_type, actor_email, actor_name, target_email, target_name, details
    ) VALUES (
      CASE WHEN p_can_manage_admins THEN 'full_admin_granted' ELSE 'full_admin_revoked' END,
      v_actor.email, v_actor.full_name, v_target.email, v_target.full_name,
      CASE WHEN p_can_manage_admins THEN 'Kurucu tarafından Tam Yetkili yapıldı.'
           ELSE 'Kurucu tarafından Standart Süper Admin düzeyine çekildi.' END
    );
    RETURN jsonb_build_object('mode', 'applied', 'admin', to_jsonb(v_target));
  END IF;

  IF NOT v_actor.can_manage_admins THEN
    RAISE EXCEPTION 'Tam Yetkili yetki değişikliği talebi yalnızca Tam Yetkili veya Kurucu tarafından başlatılabilir.';
  END IF;

  v_action_type := CASE WHEN p_can_manage_admins THEN 'grant_full_admin' ELSE 'revoke_full_admin' END;
  IF EXISTS (
    SELECT 1 FROM public.admin_change_requests
    WHERE status = 'pending' AND action_type = v_action_type AND lower(target_email) = lower(v_target.email)
  ) THEN
    RAISE EXCEPTION 'Bu kişi için zaten Kurucu onayında bekleyen bir yetki talebi var.';
  END IF;

  INSERT INTO public.admin_change_requests (
    action_type, target_email, target_full_name, requested_by_email, requested_by_name, note, status
  ) VALUES (
    v_action_type, v_target.email, v_target.full_name, v_actor.email, v_actor.full_name, v_clean_note, 'pending'
  ) RETURNING * INTO v_req;

  INSERT INTO public.admin_audit_logs (
    event_type, actor_email, actor_name, target_email, target_name, details
  ) VALUES (
    'request_created', v_actor.email, v_actor.full_name, v_target.email, v_target.full_name,
    CASE WHEN p_can_manage_admins THEN 'Tam Yetkili yapma talebi Kurucu onayına gönderildi.'
         ELSE 'Tam Yetkili yetkisini alma talebi Kurucu onayına gönderildi.' END
  );
  RETURN jsonb_build_object('mode', 'requested', 'request', to_jsonb(v_req));
END;
$$;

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

  SELECT * INTO v_actor FROM public.super_admins WHERE lower(email) = public.current_user_email() LIMIT 1;
  IF NOT FOUND OR NOT (v_actor.is_founder OR v_actor.can_manage_admins) THEN
    RAISE EXCEPTION 'Admin taleplerini yalnızca Kurucu veya Tam Yetkili Süper Admin sonuçlandırabilir.';
  END IF;

  SELECT * INTO v_req FROM public.admin_change_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Admin değişiklik talebi bulunamadı.'; END IF;
  IF v_req.status <> 'pending' THEN RAISE EXCEPTION 'Bu talep zaten sonuçlandırıldı.'; END IF;

  IF v_req.action_type IN ('grant_full_admin', 'revoke_full_admin') AND NOT v_actor.is_founder THEN
    RAISE EXCEPTION 'Tam Yetkili yetki değişikliği talepleri yalnızca Kurucu Süper Admin tarafından sonuçlandırılabilir.';
  END IF;
  IF lower(v_req.target_email) = 'saidnumancaliskan1@gmail.com' THEN
    RAISE EXCEPTION 'Kurucu Süper Admin üzerinde bu işlem yapılamaz.';
  END IF;

  IF v_req.action_type = 'remove_admin' THEN
    SELECT * INTO v_target FROM public.super_admins WHERE lower(email) = lower(v_req.target_email) FOR UPDATE;
    IF FOUND AND v_target.can_manage_admins AND NOT v_actor.is_founder THEN
      RAISE EXCEPTION 'Tam Yetkili bir Süper Admini silme talebi yalnızca Kurucu tarafından sonuçlandırılabilir.';
    END IF;
  END IF;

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
      UPDATE public.super_admins SET can_manage_admins = true WHERE lower(email) = lower(v_req.target_email);
      IF NOT FOUND THEN RAISE EXCEPTION 'Hedef Süper Admin bulunamadı.'; END IF;
      v_details := 'Tam Yetkili yapma talebi Kurucu tarafından onaylandı.';
    ELSIF v_req.action_type = 'revoke_full_admin' THEN
      UPDATE public.super_admins SET can_manage_admins = false WHERE lower(email) = lower(v_req.target_email);
      IF NOT FOUND THEN RAISE EXCEPTION 'Hedef Süper Admin bulunamadı.'; END IF;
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
  SET status = p_decision, decided_by_email = v_actor.email, decided_by_name = v_actor.full_name, decided_at = now()
  WHERE id = p_request_id
  RETURNING * INTO v_req;

  INSERT INTO public.admin_audit_logs (
    event_type, actor_email, actor_name, target_email, target_name, details
  ) VALUES (
    CASE WHEN p_decision = 'approved' THEN 'request_approved' ELSE 'request_rejected' END,
    v_actor.email, v_actor.full_name, v_req.target_email, v_req.target_full_name, v_details
  );

  RETURN to_jsonb(v_req);
END;
$$;

-- 7.7 Kurucu <-> Tam Yetkili Süper Admin Doğrudan Mesaj & Hata Bildirimi RPC'leri (v6)
CREATE OR REPLACE FUNCTION public.send_admin_direct_message(
  p_content text,
  p_target_admin_email text DEFAULT NULL,
  p_is_error_report boolean DEFAULT false
)
RETURNS public.admin_direct_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_content text;
  v_actor public.super_admins%ROWTYPE;
  v_channel_admin_email text;
  v_sender_role text;
  v_read_founder boolean;
  v_read_admin boolean;
  v_msg public.admin_direct_messages;
BEGIN
  v_email := public.current_user_email();
  IF v_email = '' THEN
    RAISE EXCEPTION 'Oturum doğrulanamadı.';
  END IF;

  SELECT * INTO v_actor
  FROM public.super_admins
  WHERE lower(email) = v_email
  LIMIT 1;

  IF NOT FOUND OR NOT (v_actor.is_founder OR v_actor.can_manage_admins) THEN
    RAISE EXCEPTION 'Bu kanal yalnızca Kurucu ve Tam Yetkili Süper Adminler tarafından kullanılabilir.';
  END IF;

  v_content := trim(coalesce(p_content, ''));
  IF char_length(v_content) = 0 THEN
    RAISE EXCEPTION 'Mesaj içeriği boş olamaz.';
  END IF;
  IF char_length(v_content) > 2000 THEN
    RAISE EXCEPTION 'Mesaj en fazla 2000 karakter olabilir.';
  END IF;

  IF v_actor.is_founder THEN
    v_channel_admin_email := lower(trim(coalesce(p_target_admin_email, '')));
    IF v_channel_admin_email = '' THEN
      RAISE EXCEPTION 'Hedef Tam Yetkili Süper Admin seçilmelidir.';
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM public.super_admins
      WHERE lower(email) = v_channel_admin_email
        AND is_founder = false
        AND can_manage_admins = true
    ) THEN
      RAISE EXCEPTION 'Seçilen kişi aktif bir Tam Yetkili Süper Admin değil.';
    END IF;
    v_sender_role := 'founder';
    v_read_founder := true;
    v_read_admin := false;
  ELSE
    v_channel_admin_email := v_email;
    v_sender_role := 'full_admin';
    v_read_founder := false;
    v_read_admin := true;
  END IF;

  INSERT INTO public.admin_direct_messages (
    admin_email,
    sender_email,
    sender_name,
    sender_role,
    content,
    is_error_report,
    read_by_founder,
    read_by_admin
  ) VALUES (
    v_channel_admin_email,
    v_email,
    coalesce(v_actor.full_name, v_email),
    v_sender_role,
    v_content,
    coalesce(p_is_error_report, false),
    v_read_founder,
    v_read_admin
  )
  RETURNING * INTO v_msg;

  RETURN v_msg;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_admin_direct_messages_read(
  p_admin_email text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_target text;
  v_updated integer := 0;
BEGIN
  v_email := public.current_user_email();
  IF v_email = '' THEN
    RETURN 0;
  END IF;

  IF public.is_founder_admin() THEN
    v_target := lower(trim(coalesce(p_admin_email, '')));
    IF v_target = '' THEN
      RETURN 0;
    END IF;

    UPDATE public.admin_direct_messages
    SET read_by_founder = true
    WHERE lower(admin_email) = v_target
      AND read_by_founder = false;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    RETURN v_updated;
  ELSIF public.is_full_super_admin() THEN
    UPDATE public.admin_direct_messages
    SET read_by_admin = true
    WHERE lower(admin_email) = v_email
      AND read_by_admin = false;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    RETURN v_updated;
  ELSE
    RAISE EXCEPTION 'Bu mesajlara erişim yetkiniz yok.';
  END IF;
END;
$$;

-- ============================================================================
-- 8. REALTIME YAYINI (Süper Admin Anlık Bildirim Rozeti)
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'change_requests'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.change_requests;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'change_request_items'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.change_request_items;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'team_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.team_messages;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'admin_change_requests'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_change_requests;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'admin_audit_logs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_audit_logs;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'admin_direct_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_direct_messages;
  END IF;
END
$$;

-- PostgREST şema önbelleğini yenile
NOTIFY pgrst, 'reload schema';
