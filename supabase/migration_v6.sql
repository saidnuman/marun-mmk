-- ============================================================================
-- MMK Yönetim Paneli — v6 Veritabanı Geçişi (Idempotent)
-- Mevcut verileri KORUR; hiçbir tabloyu silmez.
--
-- İçerik:
--   1. Kurucu Admin (saidnumancaliskan1@gmail.com) <-> Tam Yetkili Süper Admin
--      doğrudan sohbet & hata bildirim kanalı (admin_direct_messages).
--   2. Sıkı RLS politikaları: Yalnızca Kurucu Admin ve ilgili Tam Yetkili
--      Süper Admin erişebilir; Standart Adminler, Kaptanlar ve Üyeler erişemez.
--   3. send_admin_direct_message() ve mark_admin_direct_messages_read() RPC'leri.
--   4. Realtime yayınına admin_direct_messages eklenmesi.
-- ============================================================================

-- 1. Tablo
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

-- 2. İndeksler
CREATE INDEX IF NOT EXISTS idx_admin_direct_messages_admin_created
  ON public.admin_direct_messages (lower(admin_email), created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_direct_messages_unread_founder
  ON public.admin_direct_messages (lower(admin_email))
  WHERE read_by_founder = false;

CREATE INDEX IF NOT EXISTS idx_admin_direct_messages_unread_admin
  ON public.admin_direct_messages (lower(admin_email))
  WHERE read_by_admin = false;

-- 3. RLS Politikaları (Yalnızca Kurucu + ilgili Tam Yetkili Süper Admin)
ALTER TABLE public.admin_direct_messages ENABLE ROW LEVEL SECURITY;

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

-- 4. RPC: Kurucu <-> Tam Yetkili Süper Admin Mesaj / Hata Bildirimi Gönderme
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

-- 5. RPC: Kurucu <-> Tam Yetkili Süper Admin Mesajlarını Okundu İşaretle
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

-- 6. Realtime Yayını
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'admin_direct_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_direct_messages;
  END IF;
END
$$;
