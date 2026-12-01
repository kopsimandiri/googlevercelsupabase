-- ==============================================================================
-- KOPSIM MANDIRI: KATALOG PRODUK HASIL LAUT TERKURASI (55 ITEM)
-- Migration: 20261201000001_seafood_catalog_schema_and_seed.sql
-- Scope:
--   1. Tabel catalog_groups, catalog_items, catalog_photos
--   2. Slug otomatis & unik dari nama_lokal + trigger diubah_pada / diterbitkan_pada
--   3. RLS ketat admin/director only pada ketiga tabel (tanpa GRANT anon)
--   4. View publik aman (catalog_items_public, catalog_photos_public) -> SELECT anon & authenticated
--   5. Bucket storage catalog-photos (baca publik, tulis admin)
--   6. Seed idempotent 5 kelompok & 55 komoditas hasil laut (diterbitkan = false)
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ==============================================================================
-- 1. TABEL KELOMPOK KATALOG (catalog_groups)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.catalog_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  urutan INTEGER NOT NULL DEFAULT 0,
  aktif BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_catalog_groups_urutan
  ON public.catalog_groups (urutan ASC, kode ASC);

-- ==============================================================================
-- 2. TABEL ITEM KATALOG HASIL LAUT (catalog_items)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.catalog_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  group_id UUID NOT NULL REFERENCES public.catalog_groups(id) ON DELETE RESTRICT,
  nama_lokal TEXT NOT NULL,
  nama_inggris TEXT NOT NULL DEFAULT '',
  nama_ilmiah TEXT NOT NULL DEFAULT '',
  deskripsi TEXT NOT NULL DEFAULT '',
  bentuk_tersedia TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  ketersediaan TEXT NOT NULL DEFAULT 'PRA_PESAN'
    CHECK (ketersediaan IN ('TERSEDIA', 'MUSIMAN', 'PRA_PESAN')),
  ukuran TEXT NOT NULL DEFAULT '',
  kemasan TEXT NOT NULL DEFAULT '',
  moq_teks TEXT NOT NULL DEFAULT '',
  musim_teks TEXT NOT NULL DEFAULT '',
  perairan_asal TEXT NOT NULL DEFAULT '',
  label_ekspor BOOLEAN NOT NULL DEFAULT FALSE,
  urutan INTEGER NOT NULL DEFAULT 0,
  -- Kolom INTERNAL (dilarang tampil di view publik)
  prioritas TEXT NOT NULL DEFAULT '',
  cek_izin BOOLEAN NOT NULL DEFAULT FALSE,
  catatan_internal TEXT NOT NULL DEFAULT '',
  -- Status publikasi & timestamp
  diterbitkan BOOLEAN NOT NULL DEFAULT FALSE,
  diterbitkan_pada TIMESTAMPTZ,
  dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  diubah_pada TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catalog_items_group_urutan
  ON public.catalog_items (group_id, urutan ASC, nama_lokal ASC);

CREATE INDEX IF NOT EXISTS idx_catalog_items_diterbitkan
  ON public.catalog_items (diterbitkan)
  WHERE diterbitkan = TRUE;

-- ==============================================================================
-- 3. TABEL FOTO KATALOG (catalog_photos)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.catalog_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES public.catalog_items(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  alt_text TEXT NOT NULL DEFAULT '',
  jenis TEXT NOT NULL DEFAULT 'UTAMA'
    CHECK (jenis IN ('UTAMA', 'DETAIL', 'LAPANGAN')),
  urutan INTEGER NOT NULL DEFAULT 0,
  dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catalog_photos_item_urutan
  ON public.catalog_photos (item_id, urutan ASC, dibuat_pada ASC);

-- ==============================================================================
-- 4. FUNGSI SLUG OTOMATIS UNIK & TRIGGER TIMESTAMP / PUBLIKASI
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.slugify_catalog_text(p_input TEXT)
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
    v_slug := 'item-hasil-laut';
  END IF;
  RETURN v_slug;
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_unique_catalog_slug(
  p_source TEXT,
  p_exclude_id UUID DEFAULT NULL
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
  v_base := public.slugify_catalog_text(p_source);
  v_candidate := v_base;

  WHILE EXISTS (
    SELECT 1
    FROM public.catalog_items ci
    WHERE ci.slug = v_candidate
      AND (p_exclude_id IS NULL OR ci.id <> p_exclude_id)
  ) LOOP
    v_counter := v_counter + 1;
    v_candidate := v_base || '-' || v_counter::TEXT;
  END LOOP;

  RETURN v_candidate;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_catalog_items_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.id IS NULL THEN
      NEW.id := gen_random_uuid();
    END IF;

    IF NEW.slug IS NULL OR BTRIM(NEW.slug) = '' THEN
      NEW.slug := public.generate_unique_catalog_slug(NEW.nama_lokal, NEW.id);
    ELSE
      NEW.slug := public.generate_unique_catalog_slug(NEW.slug, NEW.id);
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
    NEW.slug := public.generate_unique_catalog_slug(NEW.nama_lokal, NEW.id);
  ELSIF NEW.slug IS DISTINCT FROM OLD.slug THEN
    NEW.slug := public.generate_unique_catalog_slug(NEW.slug, NEW.id);
  END IF;

  IF NEW.diterbitkan = TRUE AND (OLD.diterbitkan IS DISTINCT FROM TRUE OR NEW.diterbitkan_pada IS NULL) THEN
    NEW.diterbitkan_pada := NOW();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_catalog_items_before_write ON public.catalog_items;
CREATE TRIGGER trg_catalog_items_before_write
  BEFORE INSERT OR UPDATE ON public.catalog_items
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_catalog_items_before_write();

-- ==============================================================================
-- 5. RLS KETAT PADA KETIGA TABEL (TANPA GRANT ANON)
-- ==============================================================================
ALTER TABLE public.catalog_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_photos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.catalog_groups, public.catalog_items, public.catalog_photos FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.catalog_groups, public.catalog_items, public.catalog_photos TO authenticated, service_role;

-- catalog_groups policies
DROP POLICY IF EXISTS catalog_groups_select_mgmt ON public.catalog_groups;
CREATE POLICY catalog_groups_select_mgmt
  ON public.catalog_groups
  FOR SELECT TO authenticated
  USING (public.is_director_or_admin());

DROP POLICY IF EXISTS catalog_groups_insert_admin ON public.catalog_groups;
CREATE POLICY catalog_groups_insert_admin
  ON public.catalog_groups
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_only());

DROP POLICY IF EXISTS catalog_groups_update_admin ON public.catalog_groups;
CREATE POLICY catalog_groups_update_admin
  ON public.catalog_groups
  FOR UPDATE TO authenticated
  USING (public.is_admin_only())
  WITH CHECK (public.is_admin_only());

DROP POLICY IF EXISTS catalog_groups_delete_admin ON public.catalog_groups;
CREATE POLICY catalog_groups_delete_admin
  ON public.catalog_groups
  FOR DELETE TO authenticated
  USING (public.is_admin_only());

-- catalog_items policies
DROP POLICY IF EXISTS catalog_items_select_mgmt ON public.catalog_items;
CREATE POLICY catalog_items_select_mgmt
  ON public.catalog_items
  FOR SELECT TO authenticated
  USING (public.is_director_or_admin());

DROP POLICY IF EXISTS catalog_items_insert_admin ON public.catalog_items;
CREATE POLICY catalog_items_insert_admin
  ON public.catalog_items
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_only());

DROP POLICY IF EXISTS catalog_items_update_admin ON public.catalog_items;
CREATE POLICY catalog_items_update_admin
  ON public.catalog_items
  FOR UPDATE TO authenticated
  USING (public.is_admin_only())
  WITH CHECK (public.is_admin_only());

DROP POLICY IF EXISTS catalog_items_delete_admin ON public.catalog_items;
CREATE POLICY catalog_items_delete_admin
  ON public.catalog_items
  FOR DELETE TO authenticated
  USING (public.is_admin_only());

-- catalog_photos policies
DROP POLICY IF EXISTS catalog_photos_select_mgmt ON public.catalog_photos;
CREATE POLICY catalog_photos_select_mgmt
  ON public.catalog_photos
  FOR SELECT TO authenticated
  USING (public.is_director_or_admin());

DROP POLICY IF EXISTS catalog_photos_insert_admin ON public.catalog_photos;
CREATE POLICY catalog_photos_insert_admin
  ON public.catalog_photos
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_only());

DROP POLICY IF EXISTS catalog_photos_update_admin ON public.catalog_photos;
CREATE POLICY catalog_photos_update_admin
  ON public.catalog_photos
  FOR UPDATE TO authenticated
  USING (public.is_admin_only())
  WITH CHECK (public.is_admin_only());

DROP POLICY IF EXISTS catalog_photos_delete_admin ON public.catalog_photos;
CREATE POLICY catalog_photos_delete_admin
  ON public.catalog_photos
  FOR DELETE TO authenticated
  USING (public.is_admin_only());

-- ==============================================================================
-- 6. PUBLIC VIEWS AMAN (HANYA BARIS DITERBITKAN = TRUE, TANPA KOLOM INTERNAL)
-- ==============================================================================
-- Catatan: View menggunakan hak pemilik view (default PostgreSQL, bukan security_invoker)
-- sehingga tabel dasar tetap tertutup bagi anon/non-admin, sementara kolom aman bisa dibaca publik.
DROP VIEW IF EXISTS public.catalog_photos_public;
DROP VIEW IF EXISTS public.catalog_items_public;

CREATE VIEW public.catalog_items_public AS
SELECT
  ci.slug,
  ci.nama_lokal,
  ci.nama_inggris,
  ci.nama_ilmiah,
  ci.deskripsi,
  ci.bentuk_tersedia,
  ci.ketersediaan,
  ci.ukuran,
  ci.kemasan,
  ci.moq_teks,
  ci.musim_teks,
  ci.perairan_asal,
  ci.label_ekspor,
  ci.urutan,
  ci.diterbitkan_pada,
  cg.kode AS group_kode,
  cg.nama AS group_nama,
  cg.urutan AS group_urutan
FROM public.catalog_items ci
JOIN public.catalog_groups cg ON cg.id = ci.group_id
WHERE ci.diterbitkan = TRUE
  AND cg.aktif = TRUE;

CREATE VIEW public.catalog_photos_public AS
SELECT
  ci.slug AS item_slug,
  cp.storage_path,
  cp.alt_text,
  cp.jenis,
  cp.urutan
FROM public.catalog_photos cp
JOIN public.catalog_items ci ON ci.id = cp.item_id
JOIN public.catalog_groups cg ON cg.id = ci.group_id
WHERE ci.diterbitkan = TRUE
  AND cg.aktif = TRUE;

REVOKE ALL ON public.catalog_items_public, public.catalog_photos_public FROM PUBLIC;
GRANT SELECT ON public.catalog_items_public, public.catalog_photos_public TO anon, authenticated, service_role;

-- ==============================================================================
-- 7. STORAGE BUCKET KHUSUS FOTO KATALOG HASIL LAUT ('catalog-photos')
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
  ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'catalog-photos');

DROP POLICY IF EXISTS "catalog_photos_bucket_admin_insert" ON storage.objects;
CREATE POLICY "catalog_photos_bucket_admin_insert"
  ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'catalog-photos' AND public.is_admin_only());

DROP POLICY IF EXISTS "catalog_photos_bucket_admin_update" ON storage.objects;
CREATE POLICY "catalog_photos_bucket_admin_update"
  ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'catalog-photos' AND public.is_admin_only())
  WITH CHECK (bucket_id = 'catalog-photos' AND public.is_admin_only());

DROP POLICY IF EXISTS "catalog_photos_bucket_admin_delete" ON storage.objects;
CREATE POLICY "catalog_photos_bucket_admin_delete"
  ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'catalog-photos' AND public.is_admin_only());

-- ==============================================================================
-- 8. DATA AWAL IDEMPOTENT: 5 KELOMPOK & 55 ITEM HASIL LAUT
-- ==============================================================================
INSERT INTO public.catalog_groups (kode, nama, urutan, aktif)
VALUES
  ('TPB', 'Tuna dan Pelagis Besar', 1, TRUE),
  ('KRP', 'Ikan Karang dan Konsumsi Premium', 2, TRUE),
  ('PLK', 'Pelagis Kecil dan Ikan Ekonomis', 3, TRUE),
  ('SNI', 'Seafood Non-Ikan', 4, TRUE),
  ('HLT', 'Hasil Laut Tambahan', 5, TRUE)
ON CONFLICT (kode) DO UPDATE SET
  nama = EXCLUDED.nama,
  urutan = EXCLUDED.urutan;

WITH seed_items (
  urutan, nama_lokal, nama_inggris, group_kode, prioritas, cek_izin, catatan_internal
) AS (
  VALUES
    (1,  'Tuna Sirip Kuning',  'Yellowfin Tuna',       'TPB', '1',       FALSE, ''),
    (2,  'Tuna Mata Besar',    'Bigeye Tuna',          'TPB', '1',       FALSE, 'mirip nama no 22'),
    (3,  'Cakalang',           'Skipjack Tuna',        'TPB', '1',       FALSE, ''),
    (4,  'Tuna Albakora',      'Albacore',             'TPB', '1',       FALSE, ''),
    (5,  'Tenggiri',           'Spanish Mackerel',     'TPB', '1',       FALSE, ''),
    (6,  'Lemadang',           'Mahi-Mahi',            'TPB', '1',       FALSE, ''),
    (7,  'Wahoo',              'Wahoo',                'TPB', '1',       FALSE, ''),
    (8,  'Ikan Pedang',        'Swordfish',            'TPB', '1',       FALSE, ''),
    (9,  'Marlin',             'Marlin',               'TPB', '1',       FALSE, ''),
    (10, 'Kuwe',               'Trevally',             'TPB', '1',       FALSE, 'sejenis no 36'),
    (11, 'Kerapu',             'Grouper',              'KRP', '2',       FALSE, ''),
    (12, 'Kerapu Macan',       'Tiger Grouper',        'KRP', '2',       FALSE, ''),
    (13, 'Kerapu Sunu',        'Coral Trout',          'KRP', '2',       FALSE, ''),
    (14, 'Kakap Merah',        'Red Snapper',          'KRP', '2',       FALSE, ''),
    (15, 'Kakap Putih',        'Barramundi',           'KRP', '2',       FALSE, 'sering hasil budidaya'),
    (16, 'Lencam',             'Emperor Fish',         'KRP', '2',       FALSE, ''),
    (17, 'Baronang',           'Rabbitfish',           'KRP', '2',       FALSE, ''),
    (18, 'Kakatua',            'Parrotfish',           'KRP', '2',       TRUE,  'sebagian jenis dilindungi, cek jenisnya'),
    (19, 'Bibir Tebal',        'Sweetlips',            'KRP', '2',       FALSE, ''),
    (20, 'Ekor Kuning',        'Yellowtail Fusilier',  'KRP', '2',       FALSE, ''),
    (21, 'Anggoli',            'Jobfish',              'KRP', '2',       FALSE, ''),
    (22, 'Mata Besar',         'Bigeye Fish',          'KRP', '2',       FALSE, 'mirip nama no 2, isi nama ilmiah'),
    (23, 'Ikan Napoleon',      'Humphead Wrasse',      'KRP', '2',       TRUE,  'diduga dilindungi, JANGAN diterbitkan sebelum dicek'),
    (24, 'Ikan Layar',         'Sailfish',             'KRP', '2',       FALSE, 'ikan pelagis besar, tinjau kelompok'),
    (25, 'Ikan Bandeng',       'Milkfish',             'KRP', '2',       FALSE, 'umumnya budidaya, tinjau kelompok'),
    (26, 'Layang',             'Scad',                 'PLK', '3',       FALSE, ''),
    (27, 'Selar',              'Yellowstripe Scad',    'PLK', '3',       FALSE, ''),
    (28, 'Kembung',            'Indian Mackerel',      'PLK', '3',       FALSE, ''),
    (29, 'Tongkol',            'Eastern Little Tuna',  'PLK', '3',       FALSE, ''),
    (30, 'Lemuru',             'Sardine',              'PLK', '3',       FALSE, 'tinjau: sama dengan no 33'),
    (31, 'Teri',               'Anchovy',              'PLK', '3',       FALSE, ''),
    (32, 'Belanak',            'Mullet',               'PLK', '3',       FALSE, ''),
    (33, 'Sarden',             'Sardine',              'PLK', '3',       FALSE, 'tinjau: sama dengan no 30'),
    (34, 'Ikan Julung-julung', 'Halfbeak',             'PLK', '3',       FALSE, ''),
    (35, 'Ikan Terbang',       'Flying Fish',          'PLK', '3',       FALSE, ''),
    (36, 'Ikan Kuwe Gerong',   'Giant Trevally',       'PLK', '3',       FALSE, 'ikan besar, tinjau kelompok'),
    (37, 'Ikan Bawal Laut',    'Pomfret',              'PLK', '3',       FALSE, ''),
    (38, 'Cumi-cumi',          'Squid',                'SNI', 'EKSPOR',  FALSE, ''),
    (39, 'Gurita',             'Octopus',              'SNI', 'EKSPOR',  FALSE, 'tinjau: sama dengan no 54'),
    (40, 'Sotong',             'Cuttlefish',           'SNI', 'EKSPOR',  FALSE, ''),
    (41, 'Udang Windu',        'Tiger Prawn',          'SNI', 'EKSPOR',  FALSE, 'umumnya budidaya'),
    (42, 'Udang Vaname',       'Whiteleg Shrimp',      'SNI', 'EKSPOR',  FALSE, 'umumnya budidaya'),
    (43, 'Lobster',            'Lobster',              'SNI', 'EKSPOR',  TRUE,  'cek aturan ukuran; tinjau: sama dengan no 55'),
    (44, 'Kepiting Bakau',     'Mud Crab',             'SNI', 'EKSPOR',  FALSE, ''),
    (45, 'Rajungan',           'Blue Swimming Crab',   'SNI', 'EKSPOR',  FALSE, ''),
    (46, 'Kerang Dara',        '',                     'HLT', 'LAINNYA', FALSE, 'isi nama Inggris'),
    (47, 'Kerang Hijau',       '',                     'HLT', 'LAINNYA', FALSE, 'isi nama Inggris'),
    (48, 'Kerang Simping',     '',                     'HLT', 'LAINNYA', FALSE, 'isi nama Inggris'),
    (49, 'Tiram',              'Oyster',               'HLT', 'LAINNYA', FALSE, ''),
    (50, 'Abalon',             'Abalone',              'HLT', 'LAINNYA', FALSE, ''),
    (51, 'Teripang',           'Sea Cucumber',         'HLT', 'LAINNYA', TRUE,  'cek aturan ukuran dan izin ekspor'),
    (52, 'Lintah Laut',        '',                     'HLT', 'LAINNYA', FALSE, 'arti belum jelas, konfirmasi jenisnya'),
    (53, 'Landak Laut',        'Sea Urchin',           'HLT', 'LAINNYA', FALSE, ''),
    (54, 'Gurita Mini',        '',                     'HLT', 'LAINNYA', FALSE, 'tinjau: sama dengan no 39'),
    (55, 'Udang Karang',       'Spiny Lobster',        'HLT', 'LAINNYA', TRUE,  'tinjau: sama dengan no 43; cek aturan')
)
INSERT INTO public.catalog_items (
  slug,
  group_id,
  nama_lokal,
  nama_inggris,
  nama_ilmiah,
  deskripsi,
  bentuk_tersedia,
  ketersediaan,
  ukuran,
  kemasan,
  moq_teks,
  musim_teks,
  perairan_asal,
  label_ekspor,
  urutan,
  prioritas,
  cek_izin,
  catatan_internal,
  diterbitkan
)
SELECT
  public.slugify_catalog_text(s.nama_lokal) AS slug,
  cg.id AS group_id,
  s.nama_lokal,
  s.nama_inggris,
  '' AS nama_ilmiah,
  '' AS deskripsi,
  '{}'::TEXT[] AS bentuk_tersedia,
  'PRA_PESAN' AS ketersediaan,
  '' AS ukuran,
  '' AS kemasan,
  '' AS moq_teks,
  '' AS musim_teks,
  '' AS perairan_asal,
  FALSE AS label_ekspor,
  s.urutan,
  s.prioritas,
  s.cek_izin,
  s.catatan_internal,
  FALSE AS diterbitkan
FROM seed_items s
JOIN public.catalog_groups cg ON cg.kode = s.group_kode
ON CONFLICT (slug) DO NOTHING;
