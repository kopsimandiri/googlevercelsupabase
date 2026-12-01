import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_CATALOG_GROUPS,
  seafoodCatalogService,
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
  console.log('  KOPSIM MANDIRI — PHASE 10 SEAFOOD CATALOG (55 ITEMS) TESTS');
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

  // 2. Seed Data Completeness (5 Groups, 55 Items, Unique Slugs, Draft-First)
  assert(DEFAULT_CATALOG_GROUPS.length === 5, 'Tepat 5 kelompok katalog tersedia (TPB, KRP, PLK, SNI, HLT)');
  const adminData = await seafoodCatalogService.getAdminCatalogData();
  assert(adminData.items.length === 55, `Seed katalog memiliki tepat 55 item (aktual: ${adminData.items.length})`);

  const uniqueSlugs = new Set(adminData.items.map((i) => i.slug));
  assert(uniqueSlugs.size === 55, 'Seluruh 55 slug hasil generate otomatis bersifat unik');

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

  // 3. Public View Initially Empty & No Internal Columns Leak
  const pubBefore = await seafoodCatalogService.getPublicCatalog();
  assert(pubBefore.items.length === 0, 'Katalog publik awal kosong (0 item) sebelum ada yang diterbitkan');

  // 4. Compliance Gate Enforcement on cek_izin = true
  const napoleon = adminData.items.find((i) => i.nama_lokal === 'Ikan Napoleon')!;
  const blockedPub = await seafoodCatalogService.setPublishStatus(napoleon, true, false);
  assert(
    blockedPub.success === false,
    'Penerbitan Ikan Napoleon (cek_izin=true) ditolak jika belum ada konfirmasi verifikasi izin'
  );

  // 5. Publish Safe Item & Verify Public Output Excludes Internal Fields
  const tuna = adminData.items.find((i) => i.nama_lokal === 'Tuna Sirip Kuning')!;
  const pubTuna = await seafoodCatalogService.setPublishStatus(tuna, true, false);
  assert(pubTuna.success === true, 'Tuna Sirip Kuning (cek_izin=false) berhasil diterbitkan');

  const pubAfter = await seafoodCatalogService.getPublicCatalog();
  assert(pubAfter.items.length === 1 && pubAfter.items[0].slug === 'tuna-sirip-kuning', 'Katalog publik hanya menampilkan item yang diterbitkan');

  const publicRow = pubAfter.items[0] as unknown as Record<string, unknown>;
  assert(
    !('prioritas' in publicRow) &&
      !('cek_izin' in publicRow) &&
      !('catatan_internal' in publicRow),
    'Output publik tidak mengandung kolom internal (prioritas, cek_izin, catatan_internal)'
  );

  // 6. SQL Migration File Verification
  const sqlPath = path.resolve(
    process.cwd(),
    'supabase/migrations/20261201000001_seafood_catalog_schema_and_seed.sql'
  );
  const sql = fs.readFileSync(sqlPath, 'utf8');
  assert(
    sql.includes('CREATE TABLE IF NOT EXISTS public.catalog_groups') &&
      sql.includes('CREATE TABLE IF NOT EXISTS public.catalog_items') &&
      sql.includes('CREATE TABLE IF NOT EXISTS public.catalog_photos') &&
      sql.includes('CREATE VIEW public.catalog_items_public') &&
      sql.includes('CREATE VIEW public.catalog_photos_public') &&
      sql.includes('REVOKE ALL ON TABLE public.catalog_groups, public.catalog_items, public.catalog_photos FROM anon, PUBLIC;') &&
      sql.includes('GRANT SELECT ON public.catalog_items_public, public.catalog_photos_public TO anon, authenticated') &&
      !sql.includes('security_invoker = true'),
    'Migrasi SQL valid: 3 tabel RLS ketat tanpa GRANT anon + 2 view publik aman dengan GRANT SELECT ke anon & authenticated'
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
