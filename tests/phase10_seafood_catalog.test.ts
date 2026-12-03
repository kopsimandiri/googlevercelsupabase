import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_CATALOG_GROUPS,
  generate8CharPhotoId,
  generateNextItemId,
  parseAktifFlag,
  parseBentukTersedia,
  resolveCatalogPhotoUrl,
  seafoodCatalogService,
  serializeBentukTersedia,
  slugifyCatalogName,
} from '../src/services/seafoodCatalogService';
import { ROUTE_DEFINITIONS, pageToPath, pathToPage } from '../src/hooks/useAppRouter';

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string) {
  if (condition) {
    console.log(`  ✅ [PASS] ${message}`);
    passed++;
  } else {
    console.error(`  ❌ [FAIL] ${message}`);
    failed++;
  }
}

async function runPhase10Tests() {
  console.log('================================================================');
  console.log('  KOPSIM MANDIRI — PHASE 10 SEAFOOD CATALOG (PRODUCT_* + BUCKET SYNC)');
  console.log('================================================================');

  // 1. Routing & Access Control Checks
  const pubPath = pageToPath('KATALOG_HASIL_LAUT');
  const pubParsed = pathToPage(pubPath);
  const pubDef = ROUTE_DEFINITIONS.find((r) => r.page === 'KATALOG_HASIL_LAUT');
  assert(
    pubPath === '/katalog-hasil-laut' &&
      pubParsed.page === 'KATALOG_HASIL_LAUT' &&
      pubDef?.boundary === 'PUBLIC' &&
      !pubDef?.requiresAuth,
    'Rute publik /katalog-hasil-laut aktif tanpa autentikasi'
  );

  const admPath = pageToPath('CATALOG_ADMIN');
  const admParsed = pathToPage(admPath);
  const admDef = ROUTE_DEFINITIONS.find((r) => r.page === 'CATALOG_ADMIN');
  assert(
    admPath === '/admin/katalog-laut' &&
      admParsed.page === 'CATALOG_ADMIN' &&
      admDef?.boundary === 'ADMIN' &&
      admDef?.requiresAuth === true &&
      admDef?.requiredRoles?.includes('ADMIN') === true &&
      admDef?.requiredRoles?.includes('DIRECTOR') === true &&
      admDef?.requiredRoles?.includes('ANGGOTA') === false,
    'Rute admin /admin/katalog-laut terproteksi khusus ADMIN & DIRECTOR'
  );

  // 2. Seed Data & 8-Char Primary Key Alignment
  assert(
    DEFAULT_CATALOG_GROUPS.length === 5 &&
      DEFAULT_CATALOG_GROUPS.every((g) => g.id.length <= 8 && g.id.startsWith('P010')),
    'Tepat 5 kelompok katalog tersedia (P0101..P0105: TPB, KRP, PLK, SNI, HLT)'
  );

  const adminData = await seafoodCatalogService.getAdminCatalogData();
  assert(adminData.items.length === 55, `Seed katalog memiliki tepat 55 item (aktual: ${adminData.items.length})`);

  const uniqueIds = new Set(adminData.items.map((i) => i.id));
  const uniqueSlugs = new Set(adminData.items.map((i) => i.slug));
  assert(
    uniqueIds.size === 55 && adminData.items.every((i) => i.id.length === 8),
    'Seluruh 55 item memiliki Primary Key 8 karakter yang unik'
  );
  assert(uniqueSlugs.size === 55, 'Seluruh 55 slug hasil generate otomatis bersifat unik');

  const kakapMerahSeed = adminData.items.find((i) => i.id === 'P0102004');
  assert(
    Boolean(kakapMerahSeed) &&
      kakapMerahSeed?.nama_lokal === 'Kakap Merah' &&
      kakapMerahSeed?.group_name === 'KRP' &&
      typeof kakapMerahSeed?.prioritas === 'number',
    'ID P0102004 terpetakan ke Kakap Merah (group_name=KRP, prioritas integer)'
  );

  const allDraftInitially = adminData.items.every(
    (i) => i.diterbitkan === false && i.deskripsi === '' && i.nama_ilmiah === ''
  );
  assert(allDraftInitially, 'Semua 55 item awal berstatus diterbitkan=false, deskripsi kosong, nama_ilmiah kosong');

  const cekIzinItems = adminData.items.filter((i) => i.cek_izin);
  assert(
    cekIzinItems.length === 5 &&
      cekIzinItems.some((i) => i.nama_lokal === 'Ikan Napoleon') &&
      cekIzinItems.some((i) => i.nama_lokal === 'Teripang'),
    'Tepat 5 item bertanda cek_izin = true termasuk Ikan Napoleon & Teripang'
  );

  // 3. Schema Type Adapters & ID/URL Helpers
  assert(
    parseAktifFlag('true') === true &&
      parseAktifFlag('aktif') === true &&
      parseAktifFlag('false') === false &&
      parseAktifFlag('0') === false,
    'Adapter parseAktifFlag memetakan kolom product_group.aktif (TEXT) secara akurat'
  );
  assert(
    parseBentukTersedia('Utuh, Fillet, Loin').length === 3 &&
      parseBentukTersedia('{"Utuh","Beku"}').length === 2 &&
      serializeBentukTersedia(['Utuh', 'Fillet']) === 'Utuh, Fillet',
    'Adapter bentuk_tersedia (TEXT <-> string[]) bekerja dua arah'
  );
  assert(
    generate8CharPhotoId('P0102004-Kakap Merah.webp').length === 8 &&
      generateNextItemId('P0102', adminData.items) === 'P0102016',
    'Generator ID 8 karakter untuk product_photos & item baru valid'
  );
  assert(
    resolveCatalogPhotoUrl('https://demo.supabase.co/storage/v1/object/public/catalog-photos/P0102004-Kakap Merah.webp') ===
      'https://demo.supabase.co/storage/v1/object/public/catalog-photos/P0102004-Kakap%20Merah.webp',
    'Resolver URL foto bucket meng-encode spasi (%20) dengan aman untuk file seperti P0102004-Kakap Merah.webp'
  );

  // 4. Public View Initially Empty & Compliance Gate
  const pubBefore = await seafoodCatalogService.getPublicCatalog();
  assert(pubBefore.items.length === 0, 'Katalog publik awal kosong (0 item) sebelum ada yang diterbitkan');

  const napoleon = adminData.items.find((i) => i.nama_lokal === 'Ikan Napoleon')!;
  const blockedPub = await seafoodCatalogService.setPublishStatus(napoleon, true, false);
  assert(
    blockedPub.success === false,
    'Penerbitan Ikan Napoleon (cek_izin=true) ditolak jika belum ada konfirmasi verifikasi izin'
  );

  // 5. Publish Item without Photo (Must Stay Hidden) + Item with Photo (Must Appear)
  const tuna = adminData.items.find((i) => i.id === 'P0101001')!;
  const pubTuna = await seafoodCatalogService.setPublishStatus(tuna, true, false);
  assert(pubTuna.success === true, 'Tuna Sirip Kuning (P0101001) berstatus diterbitkan=true tanpa foto');

  const pubOnlyTunaNoPhoto = await seafoodCatalogService.getPublicCatalog();
  assert(
    pubOnlyTunaNoPhoto.items.length === 0,
    'Item tanpa foto (Tuna Sirip Kuning) TIDAK dimunculkan di katalog publik meski diterbitkan=true'
  );

  seafoodCatalogService.addInMemoryPhotoForTest({
    id: 'F102004A',
    item_id: 'P0102004',
    storage_path:
      'https://demo.supabase.co/storage/v1/object/public/catalog-photos/P0102004-Kakap Merah.webp',
    alt_text: 'Kakap Merah Segar',
    jenis: 'UTAMA',
    urutan: 1,
    dibuat_pada: new Date().toISOString(),
  });

  const pubKakap = await seafoodCatalogService.setPublishStatus(kakapMerahSeed!, true, false);
  assert(pubKakap.success === true, 'Kakap Merah (P0102004, cek_izin=false) berhasil diterbitkan');

  const pubAfter = await seafoodCatalogService.getPublicCatalog();
  assert(
    pubAfter.items.length === 1 &&
      pubAfter.items[0].id === 'P0102004' &&
      pubAfter.items[0].slug === 'kakap-merah' &&
      pubAfter.items[0].photos.length === 1 &&
      pubAfter.items[0].photos[0].item_id === 'P0102004',
    'Katalog publik hanya menampilkan item yang memiliki foto (Kakap Merah P0102004)'
  );

  const publicRow = pubAfter.items[0] as unknown as Record<string, unknown>;
  assert(
    !('prioritas' in publicRow) &&
      !('cek_izin' in publicRow) &&
      !('catatan_internal' in publicRow),
    'Output publik tidak mengandung kolom internal (prioritas, cek_izin, catatan_internal)'
  );

  // 6. SQL Migration Alignment & Photo-Required View Verification
  const sqlPath = path.resolve(
    process.cwd(),
    'supabase/migrations/20261202000001_align_product_tables_and_sync_photos.sql'
  );
  const sql = fs.readFileSync(sqlPath, 'utf8');
  assert(
    sql.includes('public.product_group') &&
      sql.includes('public.product_items') &&
      sql.includes('public.product_photos') &&
      sql.includes('FOREIGN KEY (item_id) REFERENCES public.product_items(id)') &&
      sql.includes('CREATE VIEW public.product_items_public') &&
      sql.includes('CREATE VIEW public.product_photos_public') &&
      sql.includes('REVOKE ALL ON TABLE public.product_group, public.product_items, public.product_photos FROM anon, PUBLIC;') &&
      sql.includes('GRANT SELECT ON public.product_items_public, public.product_photos_public TO anon, authenticated, service_role;') &&
      sql.includes('CREATE OR REPLACE FUNCTION public.sync_product_photos_from_bucket()') &&
      sql.includes('SELECT public.sync_product_photos_from_bucket();') &&
      !sql.includes('security_invoker = true'),
    'Migrasi SQL 20261202000001 valid: PK/FK 8-digit, RLS ketat tanpa anon, 2 view aman, & auto-sync bucket catalog-photos'
  );

  const photoReqSqlPath = path.resolve(
    process.cwd(),
    'supabase/migrations/20261203000001_public_catalog_require_photos.sql'
  );
  const photoReqSql = fs.readFileSync(photoReqSqlPath, 'utf8');
  assert(
    photoReqSql.includes('CREATE OR REPLACE VIEW public.product_items_public') &&
      photoReqSql.includes('FROM public.product_photos pp') &&
      photoReqSql.includes('pp.item_id = pi.id') &&
      photoReqSql.includes('GRANT SELECT ON public.product_items_public TO anon, authenticated, service_role;') &&
      !photoReqSql.includes('security_invoker = true'),
    'Migrasi SQL 20261203000001 valid: view public.product_items_public mensyaratkan minimal 1 foto di product_photos'
  );

  assert(slugifyCatalogName('Ikan Julung-julung') === 'ikan-julung-julung', 'Fungsi slugify konsisten huruf kecil + tanda hubung');

  console.log(`\nRingkasan Phase 10: ${passed} PASS, ${failed} FAIL`);
  if (failed > 0) {
    process.exit(1);
  }
}

runPhase10Tests().catch((err) => {
  console.error(err);
  process.exit(1);
});
