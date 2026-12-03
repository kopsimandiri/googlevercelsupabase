-- ==============================================================================
-- KOPSIM MANDIRI: PENYELARASAN SKEMA PRODUCT_* & AUTO-SYNC BUCKET catalog-photos
-- Migration: 20261202000001_align_product_tables_and_sync_photos.sql
--
-- Tujuan:
--   1. Menyelaraskan tabel existing user:
--      - public.product_group  (id varchar(8), kode text, nama text, urutan int, aktif text)
--      - public.product_items  (id varchar(8), slug text, group_name text, ..., bentuk_tersedia text, prioritas int, ...)
--      - public.product_photos (id varchar(8), item_id text -> product_items(id), storage_path text, alt_text text, jenis text, urutan int, dibuat_pada timestamptz)
--   2. Memastikan Primary Key & Foreign Key berbasis ID 8 digit (contoh: P0102004)
--   3. Memastikan bucket 'catalog-photos' public read & admin write
--   4. Membuat fungsi & RPC sinkronisasi otomatis file di root bucket 'catalog-photos'
--      (contoh: 'P0102004-Kakap Merah.webp') -> otomatis masuk ke public.product_photos via LEFT(name, 8)
--   5. Membuat View Publik aman (product_items_public & product_photos_public) tanpa kolom internal
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ==============================================================================
-- 1. PASTIKAN TABEL & KOLOM SESUAI STRUKTUR USER (NON-DESTRUKTIF)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.product_group (
  id VARCHAR(8) PRIMARY KEY,
  kode TEXT NOT NULL,
  nama TEXT NOT NULL,
  urutan INTEGER NOT NULL DEFAULT 0,
  aktif TEXT NOT NULL DEFAULT 'true'
);

CREATE TABLE IF NOT EXISTS public.product_items (
  id VARCHAR(8) PRIMARY KEY,
  slug TEXT,
  group_name TEXT NOT NULL DEFAULT '',
  nama_lokal TEXT NOT NULL,
  nama_inggris TEXT DEFAULT '',
  nama_ilmiah TEXT DEFAULT '',
  deskripsi TEXT DEFAULT '',
  bentuk_tersedia TEXT DEFAULT '',
  ketersediaan TEXT DEFAULT 'PRA_PESAN',
  ukuran TEXT DEFAULT '',
  kemasan TEXT DEFAULT '',
  moq_teks TEXT DEFAULT '',
  musim_teks TEXT DEFAULT '',
  perairan_asal TEXT DEFAULT '',
  label_ekspor BOOLEAN DEFAULT FALSE,
  urutan INTEGER DEFAULT 0,
  prioritas INTEGER DEFAULT 1,
  cek_izin BOOLEAN DEFAULT FALSE,
  catatan_internal TEXT DEFAULT '',
  diterbitkan BOOLEAN DEFAULT FALSE,
  diterbitkan_pada TIMESTAMPTZ,
  dibuat_pada TIMESTAMPTZ DEFAULT NOW(),
  diubah_pada TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.product_photos (
  id VARCHAR(8) PRIMARY KEY,
  item_id TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  alt_text TEXT DEFAULT '',
  jenis TEXT DEFAULT 'UTAMA',
  urutan INTEGER DEFAULT 0,
  dibuat_pada TIMESTAMPTZ DEFAULT NOW()
);

-- ==============================================================================
-- 2. GENERATOR ID 8 KARAKTER & SLUG OTOMATIS UNIK
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.generate_product_photo_id(p_seed TEXT DEFAULT NULL)
RETURNS VARCHAR(8)
LANGUAGE plpgsql
VOLATILE
AS $$
DECLARE
  v_raw TEXT;
BEGIN
  v_raw := COALESCE(p_seed, gen_random_uuid()::TEXT || clock_timestamp()::TEXT);
  RETURN ('F' || UPPER(SUBSTRING(md5(v_raw), 1, 7)))::VARCHAR(8);
END;
$$;

CREATE OR REPLACE FUNCTION public.slugify_product_text(p_input TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_slug TEXT;
BEGIN
  v_slug := LOWER(TRIM(COALESCE(p_input, '')));
  v_slug := REGEXP_REPLACE(v_slug, '[^a-z0-9]+', '-', 'g');
  v_slug := REGEXP_REPLACE(v_slug, '^-+|-+$', '', 'g');
  IF v_slug = '' THEN
    v_slug := 'produk-hasil-laut';
  END IF;
  RETURN v_slug;
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_unique_product_slug(
  p_source TEXT,
  p_exclude_id TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_base TEXT;
  v_candidate TEXT;
  v_counter INTEGER := 1;
BEGIN
  v_base := public.slugify_product_text(p_source);
  v_candidate := v_base;

  WHILE EXISTS (
    SELECT 1
    FROM public.product_items pi
    WHERE pi.slug = v_candidate
      AND (p_exclude_id IS NULL OR pi.id <> p_exclude_id)
  ) LOOP
    v_counter := v_counter + 1;
    v_candidate := v_base || '-' || v_counter::TEXT;
  END LOOP;

  RETURN v_candidate;
END;
$$;

-- Set default ID 8 karakter untuk product_photos agar insert manual/API selalu aman
ALTER TABLE public.product_photos
  ALTER COLUMN id SET DEFAULT public.generate_product_photo_id();

ALTER TABLE public.product_photos
  ALTER COLUMN dibuat_pada SET DEFAULT NOW();

ALTER TABLE public.product_items
  ALTER COLUMN dibuat_pada SET DEFAULT NOW();

ALTER TABLE public.product_items
  ALTER COLUMN diubah_pada SET DEFAULT NOW();

-- ==============================================================================
-- 3. NORMALISASI DATA EXISTING & PEMASANGAN PRIMARY KEY / FOREIGN KEY
-- ==============================================================================
-- Isi slug & diterbitkan_pada yang masih kosong pada data existing
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT id, nama_lokal
    FROM public.product_items
    WHERE slug IS NULL OR BTRIM(slug) = ''
    ORDER BY urutan ASC NULLS LAST, id ASC
  LOOP
    UPDATE public.product_items
    SET slug = public.generate_unique_product_slug(rec.nama_lokal, rec.id)
    WHERE id = rec.id;
  END LOOP;

  UPDATE public.product_items
  SET
    dibuat_pada = COALESCE(dibuat_pada, NOW()),
    diubah_pada = COALESCE(diubah_pada, NOW()),
    diterbitkan_pada = CASE
      WHEN diterbitkan = TRUE AND diterbitkan_pada IS NULL THEN NOW()
      ELSE diterbitkan_pada
    END
  WHERE dibuat_pada IS NULL
     OR diubah_pada IS NULL
     OR (diterbitkan = TRUE AND diterbitkan_pada IS NULL);
END $$;

-- Pastikan Primary Key aktif pada ketiga tabel (idempoten jika sudah ada)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.product_group'::regclass AND contype = 'p'
  ) THEN
    ALTER TABLE public.product_group ADD CONSTRAINT product_group_pkey PRIMARY KEY (id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.product_items'::regclass AND contype = 'p'
  ) THEN
    ALTER TABLE public.product_items ADD CONSTRAINT product_items_pkey PRIMARY KEY (id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.product_photos'::regclass AND contype = 'p'
  ) THEN
    ALTER TABLE public.product_photos ADD CONSTRAINT product_photos_pkey PRIMARY KEY (id);
  END IF;
END $$;

-- Pastikan Foreign Key product_photos.item_id -> product_items.id aktif
DO $$
DECLARE
  v_orphans INTEGER := 0;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.product_photos'::regclass
      AND contype = 'f'
      AND confrelid = 'public.product_items'::regclass
  ) THEN
    SELECT COUNT(*) INTO v_orphans
    FROM public.product_photos pp
    LEFT JOIN public.product_items pi ON pi.id = pp.item_id
    WHERE pi.id IS NULL;

    IF v_orphans = 0 THEN
      ALTER TABLE public.product_photos
        ADD CONSTRAINT fk_product_photos_item_id
        FOREIGN KEY (item_id) REFERENCES public.product_items(id)
        ON UPDATE CASCADE
        ON DELETE CASCADE;
    END IF;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_group_kode_unique
  ON public.product_group (kode)
  WHERE kode IS NOT NULL AND kode <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_items_slug_unique
  ON public.product_items (slug)
  WHERE slug IS NOT NULL AND slug <> '';

CREATE INDEX IF NOT EXISTS idx_product_items_diterbitkan
  ON public.product_items (diterbitkan)
  WHERE diterbitkan = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_photos_storage_path_unique
  ON public.product_photos (storage_path);

CREATE INDEX IF NOT EXISTS idx_product_photos_item_id
  ON public.product_photos (item_id, urutan ASC, dibuat_pada ASC);

-- ==============================================================================
-- 4. TRIGGER OTOMATIS UNTUK product_items
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.trg_product_items_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.id IS NULL OR BTRIM(NEW.id) = '' THEN
      NEW.id := ('P' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 7)))::VARCHAR(8);
    ELSE
      NEW.id := UPPER(TRIM(NEW.id))::VARCHAR(8);
    END IF;

    IF NEW.slug IS NULL OR BTRIM(NEW.slug) = '' THEN
      NEW.slug := public.generate_unique_product_slug(NEW.nama_lokal, NEW.id);
    ELSE
      NEW.slug := public.generate_unique_product_slug(NEW.slug, NEW.id);
    END IF;

    IF NEW.dibuat_pada IS NULL THEN
      NEW.dibuat_pada := NOW();
    END IF;
    NEW.diubah_pada := NOW();

    IF NEW.diterbitkan = TRUE AND NEW.diterbitkan_pada IS NULL THEN
      NEW.diterbitkan_pada := NOW();
    END IF;

    RETURN NEW;
  END IF;

  -- UPDATE
  NEW.diubah_pada := NOW();

  IF NEW.slug IS NULL OR BTRIM(NEW.slug) = '' THEN
    NEW.slug := public.generate_unique_product_slug(NEW.nama_lokal, NEW.id);
  ELSIF NEW.slug IS DISTINCT FROM OLD.slug THEN
    NEW.slug := public.generate_unique_product_slug(NEW.slug, NEW.id);
  END IF;

  IF NEW.diterbitkan = TRUE AND (OLD.diterbitkan IS DISTINCT FROM TRUE OR NEW.diterbitkan_pada IS NULL) THEN
    NEW.diterbitkan_pada := NOW();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_product_items_before_write ON public.product_items;
CREATE TRIGGER trg_product_items_before_write
  BEFORE INSERT OR UPDATE ON public.product_items
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_product_items_before_write();

-- ==============================================================================
-- 5. RLS KETAT PADA KETIGA TABEL (TANPA GRANT ANON)
-- ==============================================================================
ALTER TABLE public.product_group ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_photos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.product_group, public.product_items, public.product_photos FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.product_group, public.product_items, public.product_photos TO authenticated, service_role;

-- product_group policies
DROP POLICY IF EXISTS product_group_select_mgmt ON public.product_group;
CREATE POLICY product_group_select_mgmt
  ON public.product_group FOR SELECT TO authenticated
  USING (public.is_director_or_admin());

DROP POLICY IF EXISTS product_group_insert_admin ON public.product_group;
CREATE POLICY product_group_insert_admin
  ON public.product_group FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_only());

DROP POLICY IF EXISTS product_group_update_admin ON public.product_group;
CREATE POLICY product_group_update_admin
  ON public.product_group FOR UPDATE TO authenticated
  USING (public.is_admin_only())
  WITH CHECK (public.is_admin_only());

DROP POLICY IF EXISTS product_group_delete_admin ON public.product_group;
CREATE POLICY product_group_delete_admin
  ON public.product_group FOR DELETE TO authenticated
  USING (public.is_admin_only());

-- product_items policies
DROP POLICY IF EXISTS product_items_select_mgmt ON public.product_items;
CREATE POLICY product_items_select_mgmt
  ON public.product_items FOR SELECT TO authenticated
  USING (public.is_director_or_admin());

DROP POLICY IF EXISTS product_items_insert_admin ON public.product_items;
CREATE POLICY product_items_insert_admin
  ON public.product_items FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_only());

DROP POLICY IF EXISTS product_items_update_admin ON public.product_items;
CREATE POLICY product_items_update_admin
  ON public.product_items FOR UPDATE TO authenticated
  USING (public.is_admin_only())
  WITH CHECK (public.is_admin_only());

DROP POLICY IF EXISTS product_items_delete_admin ON public.product_items;
CREATE POLICY product_items_delete_admin
  ON public.product_items FOR DELETE TO authenticated
  USING (public.is_admin_only());

-- product_photos policies
DROP POLICY IF EXISTS product_photos_select_mgmt ON public.product_photos;
CREATE POLICY product_photos_select_mgmt
  ON public.product_photos FOR SELECT TO authenticated
  USING (public.is_director_or_admin());

DROP POLICY IF EXISTS product_photos_insert_admin ON public.product_photos;
CREATE POLICY product_photos_insert_admin
  ON public.product_photos FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_only());

DROP POLICY IF EXISTS product_photos_update_admin ON public.product_photos;
CREATE POLICY product_photos_update_admin
  ON public.product_photos FOR UPDATE TO authenticated
  USING (public.is_admin_only())
  WITH CHECK (public.is_admin_only());

DROP POLICY IF EXISTS product_photos_delete_admin ON public.product_photos;
CREATE POLICY product_photos_delete_admin
  ON public.product_photos FOR DELETE TO authenticated
  USING (public.is_admin_only());

-- ==============================================================================
-- 6. PUBLIC VIEWS AMAN (DITERBITKAN = TRUE, TANPA KOLOM INTERNAL)
-- ==============================================================================
DROP VIEW IF EXISTS public.product_photos_public;
DROP VIEW IF EXISTS public.product_items_public;

CREATE VIEW public.product_items_public AS
SELECT
  pi.id,
  pi.slug,
  pi.group_name,
  COALESCE(pg.id, '') AS group_id,
  COALESCE(NULLIF(pg.kode, ''), pi.group_name) AS group_kode,
  COALESCE(NULLIF(pg.nama, ''), pi.group_name) AS group_nama,
  COALESCE(pg.urutan, 99) AS group_urutan,
  pi.nama_lokal,
  pi.nama_inggris,
  pi.nama_ilmiah,
  pi.deskripsi,
  pi.bentuk_tersedia,
  pi.ketersediaan,
  pi.ukuran,
  pi.kemasan,
  pi.moq_teks,
  pi.musim_teks,
  pi.perairan_asal,
  pi.label_ekspor,
  pi.urutan,
  pi.diterbitkan_pada
FROM public.product_items pi
LEFT JOIN public.product_group pg
  ON UPPER(TRIM(COALESCE(pi.group_name, ''))) IN (
    UPPER(TRIM(COALESCE(pg.id, ''))),
    UPPER(TRIM(COALESCE(pg.kode, ''))),
    UPPER(TRIM(COALESCE(pg.nama, '')))
  )
WHERE pi.diterbitkan = TRUE
  AND (
    pg.id IS NULL
    OR LOWER(TRIM(COALESCE(pg.aktif, 'true'))) IN ('true', 't', '1', 'aktif', 'yes', 'ya')
  );

CREATE VIEW public.product_photos_public AS
SELECT
  pp.id,
  pp.item_id,
  pi.slug AS item_slug,
  pp.storage_path,
  pp.alt_text,
  pp.jenis,
  pp.urutan
FROM public.product_photos pp
JOIN public.product_items pi ON pi.id = pp.item_id
LEFT JOIN public.product_group pg
  ON UPPER(TRIM(COALESCE(pi.group_name, ''))) IN (
    UPPER(TRIM(COALESCE(pg.id, ''))),
    UPPER(TRIM(COALESCE(pg.kode, ''))),
    UPPER(TRIM(COALESCE(pg.nama, '')))
  )
WHERE pi.diterbitkan = TRUE
  AND (
    pg.id IS NULL
    OR LOWER(TRIM(COALESCE(pg.aktif, 'true'))) IN ('true', 't', '1', 'aktif', 'yes', 'ya')
  );

REVOKE ALL ON public.product_items_public, public.product_photos_public FROM PUBLIC;
GRANT SELECT ON public.product_items_public, public.product_photos_public TO anon, authenticated, service_role;

-- ==============================================================================
-- 7. BUCKET 'catalog-photos' PUBLIC READ + ADMIN WRITE
-- ==============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'catalog-photos',
  'catalog-photos',
  TRUE,
  5242880, -- 5MB per foto
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = TRUE,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS "catalog_photos_bucket_public_read" ON storage.objects;
CREATE POLICY "catalog_photos_bucket_public_read"
  ON storage.objects FOR SELECT TO anon, authenticated
  USING (bucket_id = 'catalog-photos');

DROP POLICY IF EXISTS "catalog_photos_bucket_admin_insert" ON storage.objects;
CREATE POLICY "catalog_photos_bucket_admin_insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'catalog-photos' AND public.is_admin_only());

DROP POLICY IF EXISTS "catalog_photos_bucket_admin_update" ON storage.objects;
CREATE POLICY "catalog_photos_bucket_admin_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'catalog-photos' AND public.is_admin_only())
  WITH CHECK (bucket_id = 'catalog-photos' AND public.is_admin_only());

DROP POLICY IF EXISTS "catalog_photos_bucket_admin_delete" ON storage.objects;
CREATE POLICY "catalog_photos_bucket_admin_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'catalog-photos' AND public.is_admin_only());

-- ==============================================================================
-- 8. FUNGSI AUTO-SYNC BUCKET 'catalog-photos' -> public.product_photos
--    Membaca 8 karakter pertama nama file (contoh: P0102004-Kakap Merah.webp)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.sync_product_photos_from_bucket()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage, extensions
AS $$
DECLARE
  v_rec RECORD;
  v_filename TEXT;
  v_prefix8 TEXT;
  v_matched_item_id VARCHAR(8);
  v_matched_nama TEXT;
  v_existing_count INTEGER;
  v_photo_id VARCHAR(8);
  v_salt INTEGER;
  v_total_files INTEGER := 0;
  v_inserted_count INTEGER := 0;
  v_already_linked INTEGER := 0;
  v_unmatched TEXT[] := '{}'::TEXT[];
BEGIN
  -- Izinkan eksekusi langsung dari SQL Editor (auth.uid() IS NULL) atau Admin terotentikasi
  IF auth.uid() IS NOT NULL AND NOT public.is_admin_only() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin yang dapat menyinkronkan foto bucket.';
  END IF;

  FOR v_rec IN
    SELECT obj.name
    FROM storage.objects obj
    WHERE obj.bucket_id = 'catalog-photos'
      AND obj.name IS NOT NULL
      AND obj.name <> '.emptyFolderPlaceholder'
      AND RIGHT(obj.name, 1) <> '/'
    ORDER BY obj.name ASC
  LOOP
    v_total_files := v_total_files + 1;
    v_filename := REGEXP_REPLACE(v_rec.name, '^.*/', '');
    v_prefix8 := UPPER(LEFT(v_filename, 8));

    -- Cek apakah storage_path sudah tercatat di product_photos
    IF EXISTS (
      SELECT 1 FROM public.product_photos pp WHERE pp.storage_path = v_rec.name
    ) THEN
      v_already_linked := v_already_linked + 1;
      CONTINUE;
    END IF;

    -- Cocokkan 8 karakter pertama dengan product_items.id
    SELECT pi.id, pi.nama_lokal
    INTO v_matched_item_id, v_matched_nama
    FROM public.product_items pi
    WHERE UPPER(TRIM(pi.id)) = v_prefix8
    LIMIT 1;

    IF v_matched_item_id IS NULL THEN
      v_unmatched := array_append(v_unmatched, v_rec.name);
      CONTINUE;
    END IF;

    SELECT COUNT(*) INTO v_existing_count
    FROM public.product_photos pp
    WHERE pp.item_id = v_matched_item_id;

    -- Buat ID 8 karakter unik untuk product_photos
    v_salt := 0;
    LOOP
      v_photo_id := public.generate_product_photo_id(
        CASE WHEN v_salt = 0 THEN v_rec.name ELSE v_rec.name || '#' || v_salt::TEXT END
      );
      EXIT WHEN NOT EXISTS (SELECT 1 FROM public.product_photos pp WHERE pp.id = v_photo_id);
      v_salt := v_salt + 1;
    END LOOP;

    INSERT INTO public.product_photos (
      id,
      item_id,
      storage_path,
      alt_text,
      jenis,
      urutan,
      dibuat_pada
    )
    VALUES (
      v_photo_id,
      v_matched_item_id,
      v_rec.name,
      COALESCE(
        NULLIF(BTRIM(v_matched_nama), ''),
        NULLIF(BTRIM(REGEXP_REPLACE(REGEXP_REPLACE(v_filename, '^[A-Za-z0-9]{8}[-_ ]*', ''), '\.[^.]+$', '')), ''),
        v_matched_item_id
      ),
      CASE WHEN v_existing_count = 0 THEN 'UTAMA' ELSE 'DETAIL' END,
      v_existing_count + 1,
      NOW()
    )
    ON CONFLICT (storage_path) DO NOTHING;

    v_inserted_count := v_inserted_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'total_bucket_files', v_total_files,
    'synced_count', v_inserted_count,
    'already_linked_count', v_already_linked,
    'unmatched_count', COALESCE(array_length(v_unmatched, 1), 0),
    'unmatched_files', to_jsonb(v_unmatched)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sync_product_photos_from_bucket() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_product_photos_from_bucket() TO authenticated, service_role;

-- Jalankan langsung auto-sync untuk menyambungkan seluruh file .webp yang sudah ada di bucket 'catalog-photos'
SELECT public.sync_product_photos_from_bucket();
