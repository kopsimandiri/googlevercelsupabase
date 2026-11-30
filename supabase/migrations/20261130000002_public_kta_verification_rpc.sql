-- ==============================================================================
-- KOPSIM MANDIRI: PUBLIC KTA DIGITAL VERIFICATION RPC
-- Migration: 20261130000002_public_kta_verification_rpc.sql
-- Tujuan:
--   Menyediakan endpoint RPC read-only yang aman untuk verifikasi keabsahan KTA
--   saat QR Code (https://kopsimandiri.com/verify/member/<NRA>) dipindai publik.
--   Hanya mengembalikan kolom non-sensitif (tanpa NIK, alamat, email, atau password).
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.verify_kta_public(p_member_no text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_clean text := LOWER(TRIM(COALESCE(p_member_no, '')));
  v_member public.members%ROWTYPE;
  v_area_label text;
BEGIN
  IF v_clean = '' THEN
    RETURN json_build_object(
      'found', false,
      'valid', false,
      'message', 'Nomor Registrasi Anggota (NRA) wajib diisi.'
    );
  END IF;

  SELECT * INTO v_member
  FROM public.members m
  WHERE LOWER(COALESCE(m.member_no, '')) = v_clean
     OR LOWER(m.id::text) = v_clean
     OR LOWER(COALESCE(m.username, '')) = v_clean
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN json_build_object(
      'found', false,
      'valid', false,
      'message', 'Nomor Registrasi Anggota tidak terdaftar pada sistem resmi KOPSIM Mandiri.'
    );
  END IF;

  SELECT a.area_name INTO v_area_label
  FROM public.areas a
  WHERE LOWER(COALESCE(a.area_code, '')) = LOWER(COALESCE(v_member.work_area, ''))
     OR LOWER(COALESCE(a.area_name, '')) = LOWER(COALESCE(v_member.work_area, ''))
  LIMIT 1;

  RETURN json_build_object(
    'found', true,
    'valid', (UPPER(COALESCE(v_member.status, '')) = 'AKTIF'),
    'member', json_build_object(
      'member_no', COALESCE(NULLIF(TRIM(v_member.member_no), ''), v_member.id::text),
      'full_name', v_member.full_name,
      'status', COALESCE(NULLIF(TRIM(v_member.status), ''), 'AKTIF'),
      'work_area', COALESCE(NULLIF(TRIM(v_area_label), ''), NULLIF(TRIM(v_member.work_area), ''), 'KOPERASI PUSAT'),
      'registered_at', v_member.registered_at,
      'city', COALESCE(v_member.city, ''),
      'province', COALESCE(v_member.province, '')
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_kta_public(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_kta_public(text) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
