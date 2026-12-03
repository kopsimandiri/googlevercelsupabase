-- ==============================================================================
-- KOPSIM MANDIRI: FILTER KATALOG PUBLIK KHUSUS KOMODITAS YANG MEMILIKI FOTO
-- Migration: 20261203000001_public_catalog_require_photos.sql
--
-- Tujuan:
--   Memperbarui view public.product_items_public agar hanya menampilkan
--   komoditas yang:
--     1. Berstatus diterbitkan = TRUE
--     2. Kelompoknya aktif
--     3. Memiliki minimal 1 foto tertaut di public.product_photos
--   Item tanpa foto tetap tersimpan utuh di public.product_items untuk panel Admin.
-- ==============================================================================

CREATE OR REPLACE VIEW public.product_items_public AS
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
  )
  AND EXISTS (
    SELECT 1
    FROM public.product_photos pp
    WHERE pp.item_id = pi.id
      AND NULLIF(BTRIM(pp.storage_path), '') IS NOT NULL
  );

REVOKE ALL ON public.product_items_public FROM PUBLIC;
GRANT SELECT ON public.product_items_public TO anon, authenticated, service_role;
