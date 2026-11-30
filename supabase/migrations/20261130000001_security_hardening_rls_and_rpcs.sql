-- ==============================================================================
-- KOPSIM MANDIRI: COMPREHENSIVE SECURITY HARDENING (RLS, TRIGGERS & RPCs)
-- Migration: 20261130000001_security_hardening_rls_and_rpcs.sql
-- Tujuan:
--   1. Menghapus kepercayaan terhadap klaim client-writable (user_metadata)
--      serta wildcard email (LIKE 'admin@%', '%direksi%', '%direktur%').
--   2. Mengenkripsi sisa legacy_password_hash plaintext dengan bcrypt (pgcrypto)
--      dan menegakkan enkripsi otomatis pada penulisan ke public.members.
--   3. Melindungi kolom sensitif public.profiles (role, member_id) dan
--      public.members (status, member_no, nik, legacy_password_hash, work_area)
--      dari modifikasi langsung oleh non-Admin via trigger.
--   4. Membatasi Portal RPCs (get_member_portal_transactions, get_member_profile_self,
--      get_member_investment_transactions, get_member_digital_agreements,
--      get_member_registration_proof) hanya untuk role authenticated & service_role
--      dengan pengikatan identitas sesi.
--   5. Memperketat policy INSERT pada member_registrations, audit_logs, dan storage.objects.
-- ==============================================================================

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA extensions;

-- Pastikan sesi migrasi dapat menemukan fungsi pgcrypto baik di schema public maupun extensions
SET search_path TO public, extensions;

-- ==============================================================================
-- 0. SINKRONISASI KOLOM WAJIB (IDEMPOTEN, MENCEGAH ERROR KOLOM HILANG)
-- ==============================================================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS member_id VARCHAR(50),
  ADD COLUMN IF NOT EXISTS username VARCHAR(100);

ALTER TABLE public.member_registrations
  ADD COLUMN IF NOT EXISTS member_no VARCHAR(50),
  ADD COLUMN IF NOT EXISTS transfer_proof_url TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS bukti_url TEXT DEFAULT '';

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS avatar_url TEXT DEFAULT '';

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS file_url TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS bukti_url TEXT DEFAULT '';

-- ==============================================================================
-- 1. MIGRASI BCRYPT UNTUK PASSWORD ANGGOTA LEGACY YANG MASIH PLAINTEXT
-- ==============================================================================
UPDATE public.members
SET legacy_password_hash = crypt(TRIM(legacy_password_hash), gen_salt('bf')),
    updated_at = NOW()
WHERE COALESCE(TRIM(legacy_password_hash), '') <> ''
  AND legacy_password_hash NOT LIKE '$2%';

-- ==============================================================================
-- 2. HARDENED AUTHORITATIVE ROLE & IDENTITY RESOLUTION FUNCTIONS
--    (Tidak pernah membaca user_metadata atau mencocokkan substring/wildcard email)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_email text;
  v_app_role text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  -- 1. Master Admin Allowlist Eksplisit (bukan wildcard) & JWT app_metadata (server-signed only)
  v_email := LOWER(TRIM(COALESCE(auth.jwt() ->> 'email', '')));
  v_app_role := UPPER(TRIM(COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '')));

  IF v_email IN (
    'koperasi.simandiri@gmail.com',
    'admin@kopsim.id',
    'admin@kopsimmandiri.id',
    'admin@koperasi.simandiri.id'
  ) OR v_app_role IN ('ADMIN', 'SUPERADMIN', 'PENGURUS') THEN
    RETURN 'ADMIN';
  END IF;

  IF v_app_role IN ('DIRECTOR', 'DIREKTUR') THEN
    RETURN 'DIRECTOR';
  END IF;

  -- 2. Authoritative database role tables: user_roles + roles
  SELECT UPPER(r.name) INTO v_role
  FROM public.user_roles ur
  JOIN public.roles r ON ur.role_id = r.id
  WHERE ur.user_id = auth.uid()
  LIMIT 1;

  IF v_role IN ('ADMIN', 'SUPERADMIN', 'PENGURUS') THEN
    RETURN 'ADMIN';
  ELSIF v_role IN ('DIRECTOR', 'DIREKTUR') THEN
    RETURN 'DIRECTOR';
  ELSIF v_role IS NOT NULL THEN
    RETURN v_role;
  END IF;

  -- 3. Direct role column in user_roles
  SELECT UPPER(ur.role) INTO v_role
  FROM public.user_roles ur
  WHERE ur.user_id = auth.uid()
  LIMIT 1;

  IF v_role IN ('ADMIN', 'SUPERADMIN', 'PENGURUS') THEN
    RETURN 'ADMIN';
  ELSIF v_role IN ('DIRECTOR', 'DIREKTUR') THEN
    RETURN 'DIRECTOR';
  ELSIF v_role IS NOT NULL THEN
    RETURN v_role;
  END IF;

  -- 4. Profiles table (protected against self-escalation by trigger below)
  SELECT UPPER(p.role) INTO v_role
  FROM public.profiles p
  WHERE p.id = auth.uid()
  LIMIT 1;

  IF v_role IN ('ADMIN', 'SUPERADMIN', 'PENGURUS') THEN
    RETURN 'ADMIN';
  ELSIF v_role IN ('DIRECTOR', 'DIREKTUR') THEN
    RETURN 'DIRECTOR';
  ELSIF v_role IS NOT NULL THEN
    RETURN v_role;
  END IF;

  RETURN 'ANGGOTA';
END;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
BEGIN
  RETURN (public.current_user_role() = 'ADMIN');
END;
$$;

CREATE OR REPLACE FUNCTION public.is_admin_only()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
BEGIN
  RETURN (public.current_user_role() = 'ADMIN');
END;
$$;

CREATE OR REPLACE FUNCTION public.is_director_or_admin()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_role text;
BEGIN
  v_role := public.current_user_role();
  RETURN (v_role = 'ADMIN' OR v_role = 'DIRECTOR');
END;
$$;

CREATE OR REPLACE FUNCTION public.current_user_member_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_member_no text;
  v_email text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  -- 1. Baca hanya dari app_metadata (server-signed), TIDAK PERNAH user_metadata
  v_member_no := NULLIF(TRIM(COALESCE(
    auth.jwt() -> 'app_metadata' ->> 'member_no',
    ''
  )), '');

  IF v_member_no IS NOT NULL THEN
    RETURN v_member_no;
  END IF;

  -- 2. Baca dari tabel public.profiles (terikat ke auth.uid() & diproteksi trigger)
  SELECT COALESCE(NULLIF(TRIM(p.member_id), ''), m.member_no, m.id::TEXT)
  INTO v_member_no
  FROM public.profiles p
  LEFT JOIN public.members m
    ON LOWER(COALESCE(m.member_no, '')) = LOWER(COALESCE(p.member_id, ''))
    OR LOWER(COALESCE(m.username, '')) = LOWER(COALESCE(p.username, ''))
  WHERE p.id = auth.uid()
  LIMIT 1;

  IF v_member_no IS NOT NULL THEN
    RETURN v_member_no;
  END IF;

  -- 3. Email anggota terverifikasi (@anggota.kopsim.id)
  v_email := LOWER(TRIM(COALESCE(auth.jwt() ->> 'email', '')));
  IF v_email LIKE '%@anggota.kopsim.id' THEN
    SELECT COALESCE(m.member_no, SPLIT_PART(v_email, '@', 1))
    INTO v_member_no
    FROM public.members m
    WHERE LOWER(COALESCE(m.member_no, '')) = SPLIT_PART(v_email, '@', 1)
       OR LOWER(COALESCE(m.username, '')) = SPLIT_PART(v_email, '@', 1)
    LIMIT 1;

    RETURN COALESCE(v_member_no, SPLIT_PART(v_email, '@', 1));
  END IF;

  RETURN NULL;
END;
$$;

-- ==============================================================================
-- 3. TRIGGER PERLINDUNGAN KOLOM SENSITIF (ANTI PRIVILEGE ESCALATION & AUTO-HASH)
-- ==============================================================================

-- 3A. Cegah user non-admin memodifikasi role atau member_id di public.profiles
CREATE OR REPLACE FUNCTION public.guard_profiles_sensitive_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_trusted_ctx BOOLEAN;
BEGIN
  v_is_trusted_ctx :=
    current_user IN ('service_role', 'postgres', 'supabase_admin')
    OR COALESCE(auth.role(), '') = 'service_role'
    OR COALESCE(current_setting('kopsim.allow_privileged_profile_sync', true), '') = 'true'
    OR public.is_admin_only();

  IF NOT v_is_trusted_ctx THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.member_id IS DISTINCT FROM OLD.member_id THEN
      RAISE EXCEPTION 'Otorisasi ditolak: Hanya Admin yang dapat mengubah role atau member_id profil.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profiles_sensitive_columns ON public.profiles;
CREATE TRIGGER trg_guard_profiles_sensitive_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_profiles_sensitive_columns();

-- 3B. Cegah anggota non-admin memodifikasi kolom status/NRA/NIK/password secara langsung
CREATE OR REPLACE FUNCTION public.guard_members_sensitive_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_is_admin_ctx BOOLEAN;
  v_is_pwd_rpc BOOLEAN;
BEGIN
  v_is_admin_ctx :=
    current_user IN ('service_role', 'postgres', 'supabase_admin')
    OR COALESCE(auth.role(), '') = 'service_role'
    OR public.is_admin_only();

  v_is_pwd_rpc :=
    COALESCE(current_setting('kopsim.allow_member_password_rpc', true), '') = 'true';

  IF NOT v_is_admin_ctx THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.member_no IS DISTINCT FROM OLD.member_no
       OR NEW.nik IS DISTINCT FROM OLD.nik
       OR NEW.work_area IS DISTINCT FROM OLD.work_area
       OR NEW.registered_at IS DISTINCT FROM OLD.registered_at THEN
      RAISE EXCEPTION 'Otorisasi ditolak: Kolom keanggotaan ini hanya dapat diubah oleh Admin.';
    END IF;

    IF NEW.legacy_password_hash IS DISTINCT FROM OLD.legacy_password_hash AND NOT v_is_pwd_rpc THEN
      RAISE EXCEPTION 'Otorisasi ditolak: Perubahan kata sandi harus melalui prosedur RPC terverifikasi.';
    END IF;
  END IF;

  -- Otomatis hash legacy_password_hash jika ditulis dalam bentuk plaintext
  IF NEW.legacy_password_hash IS DISTINCT FROM OLD.legacy_password_hash
     AND COALESCE(TRIM(NEW.legacy_password_hash), '') <> ''
     AND NEW.legacy_password_hash NOT LIKE '$2%' THEN
    NEW.legacy_password_hash := crypt(TRIM(NEW.legacy_password_hash), gen_salt('bf'));
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_members_sensitive_columns ON public.members;
CREATE TRIGGER trg_guard_members_sensitive_columns
  BEFORE UPDATE ON public.members
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_members_sensitive_columns();

CREATE OR REPLACE FUNCTION public.hash_members_password_on_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF COALESCE(TRIM(NEW.legacy_password_hash), '') <> ''
     AND NEW.legacy_password_hash NOT LIKE '$2%' THEN
    NEW.legacy_password_hash := crypt(TRIM(NEW.legacy_password_hash), gen_salt('bf'));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_hash_members_password_on_insert ON public.members;
CREATE TRIGGER trg_hash_members_password_on_insert
  BEFORE INSERT ON public.members
  FOR EACH ROW
  EXECUTE FUNCTION public.hash_members_password_on_insert();

-- ==============================================================================
-- 4. HARDENED AUTHENTICATION & SELF-SERVICE MUTATION RPCS
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.verify_member_login(p_username text, p_password text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_member public.members%ROWTYPE;
  v_clean_username text;
  v_clean_password text;
  v_proof_url text;
  v_matched boolean := false;
BEGIN
  v_clean_username := LOWER(TRIM(COALESCE(p_username, '')));
  v_clean_password := TRIM(COALESCE(p_password, ''));

  IF v_clean_username = '' OR v_clean_password = '' THEN
    RETURN json_build_object('success', false, 'message', 'Username dan password wajib diisi.');
  END IF;

  SELECT * INTO v_member
  FROM public.members
  WHERE LOWER(COALESCE(username, '')) = v_clean_username
     OR LOWER(COALESCE(member_no, '')) = v_clean_username
     OR LOWER(id::text) = v_clean_username
     OR LOWER(COALESCE(nik, '')) = v_clean_username
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'message', 'Akun anggota dengan username tersebut tidak ditemukan.');
  END IF;

  IF UPPER(COALESCE(v_member.status, '')) IN ('NONAKTIF', 'SUSPENDED') THEN
    RETURN json_build_object('success', false, 'message', 'Status keanggotaan Anda sedang tidak aktif. Silakan hubungi pengurus.');
  END IF;

  IF COALESCE(TRIM(v_member.legacy_password_hash), '') <> '' THEN
    IF v_member.legacy_password_hash LIKE '$2%' THEN
      v_matched := (v_member.legacy_password_hash = crypt(v_clean_password, v_member.legacy_password_hash));
    ELSE
      v_matched := (v_member.legacy_password_hash = v_clean_password);
    END IF;
  END IF;

  IF NOT v_matched THEN
    RETURN json_build_object('success', false, 'message', 'Password yang dimasukkan tidak sesuai.');
  END IF;

  BEGIN
    SELECT COALESCE(NULLIF(TRIM(mr.transfer_proof_url), ''), NULLIF(TRIM(mr.bukti_url), ''), '')
    INTO v_proof_url
    FROM public.member_registrations mr
    WHERE (COALESCE(mr.member_no, '') <> '' AND LOWER(mr.member_no) = LOWER(COALESCE(v_member.member_no, '')))
       OR LOWER(TRIM(COALESCE(mr.full_name, ''))) = LOWER(TRIM(COALESCE(v_member.full_name, '')))
    ORDER BY mr.submitted_at DESC NULLS LAST, mr.created_at DESC
    LIMIT 1;
  EXCEPTION WHEN OTHERS THEN
    v_proof_url := '';
  END;

  RETURN json_build_object(
    'success', true,
    'member', json_build_object(
      'id', v_member.id,
      'member_no', v_member.member_no,
      'registered_at', v_member.registered_at,
      'full_name', v_member.full_name,
      'gender', v_member.gender,
      'province', v_member.province,
      'city', v_member.city,
      'address', v_member.address,
      'occupation', v_member.occupation,
      'username', v_member.username,
      'birth_date', v_member.birth_date,
      'birth_place', v_member.birth_place,
      'nik', v_member.nik,
      'work_area', v_member.work_area,
      'avatar_url', COALESCE(v_member.avatar_url, ''),
      'transfer_proof_url', COALESCE(v_proof_url, ''),
      'status', v_member.status
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.change_member_password(
  p_member_no text,
  p_new_password text,
  p_old_password text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_clean_pass text;
  v_clean_old text;
  v_target text;
  v_is_service boolean;
  v_is_admin boolean;
  v_session_member text;
  v_member public.members%ROWTYPE;
BEGIN
  v_is_service := (current_user = 'service_role' OR COALESCE(auth.role(), '') = 'service_role');
  v_is_admin := public.is_admin_only();

  IF NOT v_is_service AND auth.uid() IS NULL THEN
    RETURN json_build_object('success', false, 'message', 'Sesi login wajib aktif untuk mengubah kata sandi.');
  END IF;

  v_clean_pass := TRIM(COALESCE(p_new_password, ''));
  v_clean_old := TRIM(COALESCE(p_old_password, ''));
  v_target := TRIM(COALESCE(p_member_no, ''));

  IF LENGTH(v_clean_pass) < 6 THEN
    RETURN json_build_object('success', false, 'message', 'Password baru minimal 6 karakter.');
  END IF;

  IF NOT v_is_service AND NOT v_is_admin THEN
    v_session_member := TRIM(COALESCE(public.current_user_member_id(), ''));
    IF v_session_member = '' THEN
      RETURN json_build_object('success', false, 'message', 'Identitas anggota pada sesi login tidak ditemukan.');
    END IF;
    v_target := v_session_member;
  END IF;

  SELECT * INTO v_member
  FROM public.members
  WHERE LOWER(COALESCE(member_no, '')) = LOWER(v_target)
     OR LOWER(id::text) = LOWER(v_target)
     OR LOWER(COALESCE(username, '')) = LOWER(v_target)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'message', 'Data anggota tidak ditemukan.');
  END IF;

  -- Non-admin wajib memverifikasi password lama jika sudah memiliki password
  IF NOT v_is_service AND NOT v_is_admin AND COALESCE(TRIM(v_member.legacy_password_hash), '') <> '' THEN
    IF v_clean_old = '' THEN
      RETURN json_build_object('success', false, 'message', 'Password saat ini wajib diisi.');
    END IF;
    IF NOT (
      (v_member.legacy_password_hash LIKE '$2%' AND v_member.legacy_password_hash = crypt(v_clean_old, v_member.legacy_password_hash))
      OR (v_member.legacy_password_hash NOT LIKE '$2%' AND v_member.legacy_password_hash = v_clean_old)
    ) THEN
      RETURN json_build_object('success', false, 'message', 'Password lama yang Anda masukkan tidak sesuai.');
    END IF;
  END IF;

  PERFORM set_config('kopsim.allow_member_password_rpc', 'true', true);

  UPDATE public.members
  SET legacy_password_hash = crypt(v_clean_pass, gen_salt('bf')),
      updated_at = NOW()
  WHERE id = v_member.id;

  RETURN json_build_object('success', true, 'message', 'Password berhasil diperbarui dan dienkripsi.');
END;
$$;

CREATE OR REPLACE FUNCTION public.update_member_profile_self(
  p_member_no text,
  p_full_name text DEFAULT NULL,
  p_gender text DEFAULT NULL,
  p_birth_place text DEFAULT NULL,
  p_birth_date date DEFAULT NULL,
  p_occupation text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_province text DEFAULT NULL,
  p_avatar_url text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_service boolean;
  v_is_admin boolean;
  v_target text;
  v_session_member text;
  v_updated public.members%ROWTYPE;
BEGIN
  v_is_service := (current_user = 'service_role' OR COALESCE(auth.role(), '') = 'service_role');
  v_is_admin := public.is_admin_only();

  IF NOT v_is_service AND auth.uid() IS NULL THEN
    RETURN json_build_object('success', false, 'message', 'Sesi login wajib aktif untuk memperbarui profil.');
  END IF;

  v_target := TRIM(COALESCE(p_member_no, ''));
  IF NOT v_is_service AND NOT v_is_admin THEN
    v_session_member := TRIM(COALESCE(public.current_user_member_id(), ''));
    IF v_session_member = '' THEN
      RETURN json_build_object('success', false, 'message', 'Identitas anggota pada sesi login tidak ditemukan.');
    END IF;
    v_target := v_session_member;
  END IF;

  UPDATE public.members
  SET full_name = COALESCE(NULLIF(TRIM(p_full_name), ''), full_name),
      gender = COALESCE(NULLIF(TRIM(p_gender), ''), gender),
      birth_place = COALESCE(NULLIF(TRIM(p_birth_place), ''), birth_place),
      birth_date = COALESCE(p_birth_date, birth_date),
      occupation = COALESCE(NULLIF(TRIM(p_occupation), ''), occupation),
      address = COALESCE(p_address, address),
      city = COALESCE(NULLIF(TRIM(p_city), ''), city),
      province = COALESCE(NULLIF(TRIM(p_province), ''), province),
      avatar_url = CASE WHEN p_avatar_url IS NOT NULL THEN p_avatar_url ELSE avatar_url END,
      updated_at = NOW()
  WHERE LOWER(COALESCE(member_no, '')) = LOWER(v_target)
     OR LOWER(id::text) = LOWER(v_target)
     OR LOWER(COALESCE(username, '')) = LOWER(v_target)
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'message', 'Data anggota tidak ditemukan.');
  END IF;

  RETURN json_build_object(
    'success', true,
    'member', json_build_object(
      'id', v_updated.id,
      'member_no', v_updated.member_no,
      'full_name', v_updated.full_name,
      'gender', v_updated.gender,
      'birth_place', v_updated.birth_place,
      'birth_date', v_updated.birth_date,
      'occupation', v_updated.occupation,
      'address', v_updated.address,
      'city', v_updated.city,
      'province', v_updated.province,
      'avatar_url', COALESCE(v_updated.avatar_url, '')
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_verified_member_auth(
  p_username TEXT,
  p_password TEXT
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, auth
AS $$
DECLARE
  v_clean_username TEXT := LOWER(TRIM(COALESCE(p_username, '')));
  v_clean_password TEXT := TRIM(COALESCE(p_password, ''));
  v_member public.members%ROWTYPE;
  v_member_no TEXT;
  v_email TEXT;
  v_auth_id UUID;
  v_password_valid BOOLEAN := FALSE;
BEGIN
  IF v_clean_username = '' OR v_clean_password = '' THEN
    RETURN json_build_object('success', FALSE, 'message', 'Username dan password wajib diisi.');
  END IF;

  SELECT * INTO v_member
  FROM public.members
  WHERE LOWER(COALESCE(username, '')) = v_clean_username
     OR LOWER(COALESCE(member_no, '')) = v_clean_username
     OR LOWER(id::TEXT) = v_clean_username
     OR LOWER(COALESCE(nik, '')) = v_clean_username
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN json_build_object('success', FALSE, 'message', 'Akun anggota tidak ditemukan.');
  END IF;

  IF v_member.status IN ('NONAKTIF', 'SUSPENDED') THEN
    RETURN json_build_object('success', FALSE, 'message', 'Status keanggotaan tidak aktif.');
  END IF;

  IF COALESCE(TRIM(v_member.legacy_password_hash), '') <> '' THEN
    IF v_member.legacy_password_hash LIKE '$2%' THEN
      v_password_valid := (v_member.legacy_password_hash = crypt(v_clean_password, v_member.legacy_password_hash));
    ELSE
      v_password_valid := (v_member.legacy_password_hash = v_clean_password);
    END IF;
  END IF;

  IF NOT v_password_valid THEN
    RETURN json_build_object('success', FALSE, 'message', 'Kredensial anggota tidak sesuai.');
  END IF;

  v_member_no := TRIM(COALESCE(NULLIF(v_member.member_no, ''), v_member.id::TEXT));
  v_email := LOWER(v_member_no) || '@anggota.kopsim.id';

  IF v_email NOT LIKE '%@anggota.kopsim.id' THEN
    RETURN json_build_object('success', FALSE, 'message', 'Domain akun tidak diizinkan.');
  END IF;

  BEGIN
    SELECT u.id INTO v_auth_id
    FROM auth.users u
    WHERE LOWER(COALESCE(u.email, '')) = v_email
    LIMIT 1;

    IF v_auth_id IS NULL THEN
      RETURN json_build_object(
        'success', FALSE,
        'needs_signup', TRUE,
        'email', v_email,
        'member_no', v_member_no,
        'message', 'Akun Supabase Auth anggota belum terdaftar; silakan panggil auth.signUp terlebih dahulu.'
      );
    END IF;

    UPDATE auth.users
    SET
      email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
      encrypted_password = crypt(v_clean_password, gen_salt('bf')),
      raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object(
        'role', 'ANGGOTA',
        'member_no', v_member_no,
        'member_id', v_member.id::TEXT,
        'full_name', COALESCE(v_member.full_name, '')
      ),
      raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object(
        'role', 'ANGGOTA',
        'member_no', v_member_no
      ),
      updated_at = NOW()
    WHERE id = v_auth_id;

    PERFORM set_config('kopsim.allow_privileged_profile_sync', 'true', true);

    INSERT INTO public.profiles (id, full_name, role, member_id, username)
    VALUES (
      v_auth_id,
      COALESCE(v_member.full_name, 'Anggota KOPSIM'),
      'ANGGOTA',
      v_member_no,
      COALESCE(NULLIF(v_member.username, ''), v_member_no)
    )
    ON CONFLICT (id) DO UPDATE SET
      full_name = EXCLUDED.full_name,
      role = 'ANGGOTA',
      member_id = EXCLUDED.member_id,
      username = EXCLUDED.username;

    RETURN json_build_object(
      'success', TRUE,
      'email', v_email,
      'member_no', v_member_no,
      'auth_id', v_auth_id
    );
  EXCEPTION WHEN OTHERS THEN
    RETURN json_build_object(
      'success', FALSE,
      'code', SQLSTATE,
      'message', SQLERRM
    );
  END;
END;
$$;

-- ==============================================================================
-- 5. HARDENED PORTAL READ RPCS (AUTH + SESSION BINDING REQUIRED)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.get_member_portal_transactions(
  p_member_no TEXT,
  p_member_name TEXT DEFAULT ''
)
RETURNS SETOF public.transactions
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_is_service BOOLEAN := (current_user = 'service_role' OR COALESCE(auth.role(), '') = 'service_role');
  v_is_mgmt BOOLEAN := public.is_director_or_admin();
  v_session_member TEXT := LOWER(TRIM(COALESCE(public.current_user_member_id(), '')));
  v_no TEXT := LOWER(TRIM(COALESCE(p_member_no, '')));
  v_name TEXT := LOWER(TRIM(COALESCE(p_member_name, '')));
  v_norm_name TEXT;
  v_core_name TEXT;
  v_escaped_name TEXT;
  v_escaped_core TEXT;
  v_escaped_no TEXT;
  v_escaped_no_db TEXT;
  v_escaped_username TEXT;
  v_member_pk TEXT;
  v_member_no_db TEXT;
  v_member_username TEXT;
  v_member_full_name TEXT;
BEGIN
  IF NOT v_is_service THEN
    IF auth.uid() IS NULL THEN
      RETURN;
    END IF;
    IF NOT v_is_mgmt THEN
      IF v_session_member = '' THEN
        RETURN;
      END IF;
      v_no := v_session_member;
      v_name := '';
    END IF;
  END IF;

  IF v_no = '' AND v_name = '' THEN
    RETURN;
  END IF;

  SELECT
    m.id::TEXT,
    LOWER(TRIM(COALESCE(m.member_no, ''))),
    LOWER(TRIM(COALESCE(m.username, ''))),
    LOWER(TRIM(COALESCE(m.full_name, '')))
  INTO v_member_pk, v_member_no_db, v_member_username, v_member_full_name
  FROM public.members m
  WHERE (v_no <> '' AND (LOWER(COALESCE(m.member_no, '')) = v_no OR LOWER(m.id::TEXT) = v_no OR LOWER(COALESCE(m.username, '')) = v_no))
     OR (v_no = '' AND LENGTH(v_name) >= 4 AND (
          public.normalize_person_name(m.full_name) = public.normalize_person_name(v_name)
          OR public.extract_core_person_name(m.full_name) = public.extract_core_person_name(v_name)
        ))
  LIMIT 1;

  IF COALESCE(v_member_full_name, '') <> '' AND (v_name = '' OR (NOT v_is_service AND NOT v_is_mgmt)) THEN
    v_name := v_member_full_name;
  END IF;

  v_norm_name := public.normalize_person_name(v_name);
  v_core_name := public.extract_core_person_name(v_name);
  v_escaped_name := public.escape_regex_literal(v_norm_name);
  v_escaped_core := public.escape_regex_literal(v_core_name);
  v_escaped_no := public.escape_regex_literal(v_no);
  v_escaped_no_db := public.escape_regex_literal(COALESCE(v_member_no_db, ''));
  v_escaped_username := public.escape_regex_literal(COALESCE(v_member_username, ''));

  RETURN QUERY
  SELECT t.*
  FROM public.transactions t
  WHERE
    (
      NOT public.is_placeholder_member_id(t.member_id)
      AND (
        (v_no <> '' AND LOWER(TRIM(t.member_id)) = v_no)
        OR (COALESCE(v_member_no_db, '') <> '' AND LOWER(TRIM(t.member_id)) = v_member_no_db)
        OR (COALESCE(v_member_pk, '') <> '' AND LOWER(TRIM(t.member_id)) = LOWER(v_member_pk))
        OR (COALESCE(v_member_username, '') <> '' AND LOWER(TRIM(t.member_id)) = v_member_username)
      )
    )
    OR (
      public.is_placeholder_member_id(t.member_id)
      AND (
        (v_no <> '' AND LENGTH(v_no) >= 3 AND (
          LOWER(COALESCE(t.customer_name, '')) ~ ('(^|[^a-z0-9])' || v_escaped_no || '([^a-z0-9]|$)')
          OR LOWER(COALESCE(t.account_name_legacy, '')) ~ ('(^|[^a-z0-9])' || v_escaped_no || '([^a-z0-9]|$)')
          OR LOWER(COALESCE(t.description, '')) ~ ('(^|[^a-z0-9])' || v_escaped_no || '([^a-z0-9]|$)')
        ))
        OR (COALESCE(v_member_no_db, '') <> '' AND LENGTH(v_member_no_db) >= 3 AND (
          LOWER(COALESCE(t.customer_name, '')) ~ ('(^|[^a-z0-9])' || v_escaped_no_db || '([^a-z0-9]|$)')
          OR LOWER(COALESCE(t.account_name_legacy, '')) ~ ('(^|[^a-z0-9])' || v_escaped_no_db || '([^a-z0-9]|$)')
          OR LOWER(COALESCE(t.description, '')) ~ ('(^|[^a-z0-9])' || v_escaped_no_db || '([^a-z0-9]|$)')
        ))
        OR (COALESCE(v_member_username, '') <> '' AND LENGTH(v_member_username) >= 4 AND (
          LOWER(COALESCE(t.customer_name, '')) ~ ('(^|[^a-z0-9])' || v_escaped_username || '([^a-z0-9]|$)')
          OR LOWER(COALESCE(t.account_name_legacy, '')) ~ ('(^|[^a-z0-9])' || v_escaped_username || '([^a-z0-9]|$)')
          OR LOWER(COALESCE(t.description, '')) ~ ('(^|[^a-z0-9])' || v_escaped_username || '([^a-z0-9]|$)')
        ))
        OR (
          LENGTH(v_norm_name) >= 4 AND (
            public.normalize_person_name(t.customer_name) = v_norm_name
            OR public.extract_core_person_name(t.customer_name) = v_core_name
            OR (LENGTH(v_norm_name) >= 5 AND public.normalize_person_name(t.customer_name) ~ ('(^| )' || v_escaped_name || '( |$)'))
            OR (LENGTH(v_core_name) >= 5 AND public.normalize_person_name(t.customer_name) ~ ('(^| )' || v_escaped_core || '( |$)'))
            OR (
              public.normalize_person_name(t.account_name_legacy) NOT IN (
                'dana project', 'kas umum koperasi', 'kas umum koperasi non anggota',
                'bank bsi', 'bank mandiri', 'kas besar bank', 'kas besar',
                'kas tunai kantor pusat', 'kas tunai', 'koperasi pusat', 'pusat jakarta'
              )
              AND (
                public.normalize_person_name(t.account_name_legacy) = v_norm_name
                OR public.extract_core_person_name(t.account_name_legacy) = v_core_name
                OR (LENGTH(v_norm_name) >= 5 AND public.normalize_person_name(t.account_name_legacy) ~ ('(^| )' || v_escaped_name || '( |$)'))
                OR (LENGTH(v_core_name) >= 5 AND public.normalize_person_name(t.account_name_legacy) ~ ('(^| )' || v_escaped_core || '( |$)'))
                OR (
                  LENGTH(public.extract_core_person_name(t.account_name_legacy)) >= 5
                  AND (
                    COALESCE(ARRAY_LENGTH(STRING_TO_ARRAY(public.extract_core_person_name(t.account_name_legacy), ' '), 1), 0) >= 2
                    OR LENGTH(public.extract_core_person_name(t.account_name_legacy)) >= 6
                  )
                  AND v_core_name ~ ('(^| )' || public.escape_regex_literal(public.extract_core_person_name(t.account_name_legacy)) || '( |$)')
                )
              )
            )
            OR (
              (LENGTH(v_norm_name) >= 6 OR COALESCE(ARRAY_LENGTH(STRING_TO_ARRAY(v_norm_name, ' '), 1), 0) >= 2)
              AND public.normalize_person_name(t.description) ~ ('(^| )' || v_escaped_name || '( |$)')
            )
            OR (
              (LENGTH(v_core_name) >= 6 OR COALESCE(ARRAY_LENGTH(STRING_TO_ARRAY(v_core_name, ' '), 1), 0) >= 2)
              AND public.normalize_person_name(t.description) ~ ('(^| )' || v_escaped_core || '( |$)')
            )
          )
        )
      )
    )
  ORDER BY t.transaction_date DESC, t.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_member_profile_self(p_identifier TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_is_service BOOLEAN := (current_user = 'service_role' OR COALESCE(auth.role(), '') = 'service_role');
  v_is_mgmt BOOLEAN := public.is_director_or_admin();
  v_session_member TEXT := LOWER(TRIM(COALESCE(public.current_user_member_id(), '')));
  v_clean TEXT := LOWER(TRIM(COALESCE(p_identifier, '')));
  v_m public.members%ROWTYPE;
BEGIN
  IF NOT v_is_service THEN
    IF auth.uid() IS NULL THEN
      RETURN NULL;
    END IF;
    IF NOT v_is_mgmt THEN
      IF v_session_member = '' THEN
        RETURN NULL;
      END IF;
      v_clean := v_session_member;
    END IF;
  END IF;

  IF v_clean = '' THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_m
  FROM public.members m
  WHERE LOWER(COALESCE(m.member_no, '')) = v_clean
     OR LOWER(m.id::TEXT) = v_clean
     OR LOWER(COALESCE(m.username, '')) = v_clean
     OR (v_is_mgmt AND LOWER(TRIM(COALESCE(m.full_name, ''))) = v_clean)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN json_build_object(
    'id', v_m.id,
    'member_no', v_m.member_no,
    'registered_at', v_m.registered_at,
    'full_name', v_m.full_name,
    'gender', v_m.gender,
    'province', v_m.province,
    'city', v_m.city,
    'address', v_m.address,
    'occupation', v_m.occupation,
    'username', v_m.username,
    'birth_date', v_m.birth_date,
    'birth_place', v_m.birth_place,
    'nik', v_m.nik,
    'work_area', v_m.work_area,
    'avatar_url', COALESCE(v_m.avatar_url, ''),
    'status', v_m.status
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_member_investment_transactions(p_member_no TEXT)
RETURNS SETOF public.investment_transactions
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_is_service BOOLEAN := (current_user = 'service_role' OR COALESCE(auth.role(), '') = 'service_role');
  v_is_mgmt BOOLEAN := public.is_director_or_admin();
  v_session_member TEXT := LOWER(TRIM(COALESCE(public.current_user_member_id(), '')));
  v_no TEXT := LOWER(TRIM(COALESCE(p_member_no, '')));
BEGIN
  IF NOT v_is_service THEN
    IF auth.uid() IS NULL THEN
      RETURN;
    END IF;
    IF NOT v_is_mgmt THEN
      IF v_session_member = '' THEN
        RETURN;
      END IF;
      v_no := v_session_member;
    END IF;
  END IF;

  IF v_no = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT it.*
  FROM public.investment_transactions it
  WHERE LOWER(COALESCE(it.member_no, '')) = v_no
  ORDER BY it.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_member_digital_agreements(p_member_no TEXT)
RETURNS SETOF public.digital_agreements
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_is_service BOOLEAN := (current_user = 'service_role' OR COALESCE(auth.role(), '') = 'service_role');
  v_is_mgmt BOOLEAN := public.is_director_or_admin();
  v_session_member TEXT := LOWER(TRIM(COALESCE(public.current_user_member_id(), '')));
  v_no TEXT := LOWER(TRIM(COALESCE(p_member_no, '')));
BEGIN
  IF NOT v_is_service THEN
    IF auth.uid() IS NULL THEN
      RETURN;
    END IF;
    IF NOT v_is_mgmt THEN
      IF v_session_member = '' THEN
        RETURN;
      END IF;
      v_no := v_session_member;
    END IF;
  END IF;

  IF v_no = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT da.*
  FROM public.digital_agreements da
  WHERE LOWER(COALESCE(da.member_no, '')) = v_no
  ORDER BY da.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_member_registration_proof(
  p_member_no text,
  p_member_name text DEFAULT ''
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_is_service BOOLEAN := (current_user = 'service_role' OR COALESCE(auth.role(), '') = 'service_role');
  v_is_mgmt BOOLEAN := public.is_director_or_admin();
  v_session_member TEXT := LOWER(TRIM(COALESCE(public.current_user_member_id(), '')));
  v_proof text;
  v_no text := LOWER(TRIM(COALESCE(p_member_no, '')));
  v_name text := LOWER(TRIM(COALESCE(p_member_name, '')));
BEGIN
  IF NOT v_is_service THEN
    IF auth.uid() IS NULL THEN
      RETURN '';
    END IF;
    IF NOT v_is_mgmt THEN
      IF v_session_member = '' THEN
        RETURN '';
      END IF;
      v_no := v_session_member;
      v_name := '';
    END IF;
  END IF;

  SELECT mr.transfer_proof_url INTO v_proof
  FROM public.member_registrations mr
  WHERE COALESCE(mr.transfer_proof_url, '') <> ''
    AND (
      (v_no <> '' AND LOWER(COALESCE(mr.member_no, '')) = v_no)
      OR (v_is_mgmt AND LENGTH(v_name) >= 3 AND LOWER(TRIM(mr.full_name)) = v_name)
    )
  ORDER BY mr.submitted_at DESC NULLS LAST, mr.created_at DESC
  LIMIT 1;

  RETURN COALESCE(v_proof, '');
END;
$$;

-- Cabut eksekusi anon dari seluruh RPC sensitif Portal Anggota
REVOKE ALL ON FUNCTION public.get_member_portal_transactions(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_member_portal_transactions(TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_member_profile_self(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_member_profile_self(TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_member_investment_transactions(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_member_investment_transactions(TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_member_digital_agreements(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_member_digital_agreements(TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_member_registration_proof(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_member_registration_proof(TEXT, TEXT) TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.verify_member_login(TEXT, TEXT) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.change_member_password(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_member_password(TEXT, TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.update_member_profile_self(TEXT, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_member_profile_self(TEXT, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;

-- ==============================================================================
-- 6. PERKETAT RLS PENDAFTARAN, AUDIT LOGS & STORAGE OBJECTS
-- ==============================================================================

DROP POLICY IF EXISTS "reg_insert_authenticated" ON public.member_registrations;
DROP POLICY IF EXISTS "member_reg_insert_public" ON public.member_registrations;
CREATE POLICY "reg_insert_pending_only"
  ON public.member_registrations FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    COALESCE(approval_status, 'PENDING') = 'PENDING'
  );

DROP POLICY IF EXISTS "audit_insert_auth" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs_insert" ON public.audit_logs;
CREATE POLICY "audit_insert_authenticated_only"
  ON public.audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL);

-- Storage: hapus policy upload anon langsung; upload publik pendaftaran diproses melalui endpoint backend tervalidasi (/api/storage/upload-proof)
DROP POLICY IF EXISTS "bukti_transfer_public_scoped_insert" ON storage.objects;
DROP POLICY IF EXISTS "bukti-transfer_auth_insert" ON storage.objects;
CREATE POLICY "bukti-transfer_auth_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id IN ('bukti-transfer', 'bukti_transfer')
    AND (
      public.is_director_or_admin()
      OR (
        public.current_user_member_id() IS NOT NULL
        AND (
          LOWER(name) LIKE ('investasi/' || LOWER(public.current_user_member_id()) || '%')
          OR LOWER(name) LIKE ('setoran/' || LOWER(public.current_user_member_id()) || '%')
          OR LOWER(name) LIKE ('avatar/' || LOWER(public.current_user_member_id()) || '%')
        )
      )
    )
  );
