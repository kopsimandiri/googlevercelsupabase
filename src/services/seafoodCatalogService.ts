import { getSupabaseClient, getSupabaseUrl, isSupabaseConfigured } from '../lib/supabase';
import { auditService } from './auditService';
import {
  BucketPhotoSyncResult,
  CATALOG_PHOTO_BUCKET,
  CatalogAvailability,
  CatalogGroup,
  CatalogItem,
  CatalogPhoto,
  CatalogPhotoType,
  PublicCatalogItem,
  PublicCatalogPhoto,
} from '../types/seafoodCatalog';

export const DEFAULT_CATALOG_GROUPS: CatalogGroup[] = [
  { id: 'P0101', kode: 'TPB', nama: 'Tuna dan Pelagis Besar', urutan: 1, aktif: true },
  { id: 'P0102', kode: 'KRP', nama: 'Ikan Karang dan Konsumsi Premium', urutan: 2, aktif: true },
  { id: 'P0103', kode: 'PLK', nama: 'Pelagis Kecil dan Ikan Ekonomis', urutan: 3, aktif: true },
  { id: 'P0104', kode: 'SNI', nama: 'Seafood Non-Ikan', urutan: 4, aktif: true },
  { id: 'P0105', kode: 'HLT', nama: 'Hasil Laut Tambahan', urutan: 5, aktif: true },
];

export function slugifyCatalogName(input: string): string {
  const cleaned = String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'produk-hasil-laut';
}

export function parseAktifFlag(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  const s = String(value ?? 'true').trim().toLowerCase();
  if (!s) return true;
  return ['true', 't', '1', 'aktif', 'active', 'yes', 'ya'].includes(s);
}

export function parseBentukTersedia(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((v) => String(v || '').trim()).filter(Boolean);
  }
  const raw = String(value ?? '').trim();
  if (!raw || raw === '{}' || raw === '[]') return [];

  if (raw.startsWith('[') && raw.endsWith(']')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v || '').trim()).filter(Boolean);
      }
    } catch {
      // fallback to split below
    }
  }

  let cleaned = raw;
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    cleaned = cleaned.slice(1, -1);
  }

  return cleaned
    .split(/[,;|]/)
    .map((part) => part.replace(/^["']|["']$/g, '').trim())
    .filter(Boolean);
}

export function serializeBentukTersedia(list: string[]): string {
  return (list || [])
    .map((v) => String(v || '').trim())
    .filter(Boolean)
    .join(', ');
}

export function generate8CharPhotoId(seed?: string): string {
  const src = `${seed || ''}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let hash = 2166136261;
  for (let i = 0; i < src.length; i += 1) {
    hash ^= src.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).toUpperCase().padStart(7, '0').slice(0, 7);
  return `F${hex}`;
}

export function generateNextItemId(groupPrefix: string, existingItems: CatalogItem[]): string {
  const cleanPrefix = (groupPrefix || 'P0101').toUpperCase().slice(0, 5);
  const matching = existingItems
    .map((it) => it.id.toUpperCase())
    .filter((id) => id.startsWith(cleanPrefix) && id.length === 8);
  let maxSeq = 0;
  for (const id of matching) {
    const seq = Number(id.slice(5));
    if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
  }
  return `${cleanPrefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

const RAW_SEED_ITEMS: Array<[string, number, string, string, string, number, boolean, string]> = [
  ['P0101001', 1, 'Tuna Sirip Kuning', 'Yellowfin Tuna', 'TPB', 1, false, ''],
  ['P0101002', 2, 'Tuna Mata Besar', 'Bigeye Tuna', 'TPB', 1, false, 'mirip nama no 22'],
  ['P0101003', 3, 'Cakalang', 'Skipjack Tuna', 'TPB', 1, false, ''],
  ['P0101004', 4, 'Tuna Albakora', 'Albacore', 'TPB', 1, false, ''],
  ['P0101005', 5, 'Tenggiri', 'Spanish Mackerel', 'TPB', 1, false, ''],
  ['P0101006', 6, 'Lemadang', 'Mahi-Mahi', 'TPB', 1, false, ''],
  ['P0101007', 7, 'Wahoo', 'Wahoo', 'TPB', 1, false, ''],
  ['P0101008', 8, 'Ikan Pedang', 'Swordfish', 'TPB', 1, false, ''],
  ['P0101009', 9, 'Marlin', 'Marlin', 'TPB', 1, false, ''],
  ['P0101010', 10, 'Kuwe', 'Trevally', 'TPB', 1, false, 'sejenis no 36'],
  ['P0102001', 11, 'Kerapu', 'Grouper', 'KRP', 2, false, ''],
  ['P0102002', 12, 'Kerapu Macan', 'Tiger Grouper', 'KRP', 2, false, ''],
  ['P0102003', 13, 'Kerapu Sunu', 'Coral Trout', 'KRP', 2, false, ''],
  ['P0102004', 14, 'Kakap Merah', 'Red Snapper', 'KRP', 2, false, ''],
  ['P0102005', 15, 'Kakap Putih', 'Barramundi', 'KRP', 2, false, 'sering hasil budidaya'],
  ['P0102006', 16, 'Lencam', 'Emperor Fish', 'KRP', 2, false, ''],
  ['P0102007', 17, 'Baronang', 'Rabbitfish', 'KRP', 2, false, ''],
  ['P0102008', 18, 'Kakatua', 'Parrotfish', 'KRP', 2, true, 'sebagian jenis dilindungi, cek jenisnya'],
  ['P0102009', 19, 'Bibir Tebal', 'Sweetlips', 'KRP', 2, false, ''],
  ['P0102010', 20, 'Ekor Kuning', 'Yellowtail Fusilier', 'KRP', 2, false, ''],
  ['P0102011', 21, 'Anggoli', 'Jobfish', 'KRP', 2, false, ''],
  ['P0102012', 22, 'Mata Besar', 'Bigeye Fish', 'KRP', 2, false, 'mirip nama no 2, isi nama ilmiah'],
  ['P0102013', 23, 'Ikan Napoleon', 'Humphead Wrasse', 'KRP', 2, true, 'diduga dilindungi, JANGAN diterbitkan sebelum dicek'],
  ['P0102014', 24, 'Ikan Layar', 'Sailfish', 'KRP', 2, false, 'ikan pelagis besar, tinjau kelompok'],
  ['P0102015', 25, 'Ikan Bandeng', 'Milkfish', 'KRP', 2, false, 'umumnya budidaya, tinjau kelompok'],
  ['P0103001', 26, 'Layang', 'Scad', 'PLK', 3, false, ''],
  ['P0103002', 27, 'Selar', 'Yellowstripe Scad', 'PLK', 3, false, ''],
  ['P0103003', 28, 'Kembung', 'Indian Mackerel', 'PLK', 3, false, ''],
  ['P0103004', 29, 'Tongkol', 'Eastern Little Tuna', 'PLK', 3, false, ''],
  ['P0103005', 30, 'Lemuru', 'Sardine', 'PLK', 3, false, 'tinjau: sama dengan no 33'],
  ['P0103006', 31, 'Teri', 'Anchovy', 'PLK', 3, false, ''],
  ['P0103007', 32, 'Belanak', 'Mullet', 'PLK', 3, false, ''],
  ['P0103008', 33, 'Sarden', 'Sardine', 'PLK', 3, false, 'tinjau: sama dengan no 30'],
  ['P0103009', 34, 'Ikan Julung-julung', 'Halfbeak', 'PLK', 3, false, ''],
  ['P0103010', 35, 'Ikan Terbang', 'Flying Fish', 'PLK', 3, false, ''],
  ['P0103011', 36, 'Ikan Kuwe Gerong', 'Giant Trevally', 'PLK', 3, false, 'ikan besar, tinjau kelompok'],
  ['P0103012', 37, 'Ikan Bawal Laut', 'Pomfret', 'PLK', 3, false, ''],
  ['P0104001', 38, 'Cumi-cumi', 'Squid', 'SNI', 4, false, ''],
  ['P0104002', 39, 'Gurita', 'Octopus', 'SNI', 4, false, 'tinjau: sama dengan no 54'],
  ['P0104003', 40, 'Sotong', 'Cuttlefish', 'SNI', 4, false, ''],
  ['P0104004', 41, 'Udang Windu', 'Tiger Prawn', 'SNI', 4, false, 'umumnya budidaya'],
  ['P0104005', 42, 'Udang Vaname', 'Whiteleg Shrimp', 'SNI', 4, false, 'umumnya budidaya'],
  ['P0104006', 43, 'Lobster', 'Lobster', 'SNI', 4, true, 'cek aturan ukuran; tinjau: sama dengan no 55'],
  ['P0104007', 44, 'Kepiting Bakau', 'Mud Crab', 'SNI', 4, false, ''],
  ['P0104008', 45, 'Rajungan', 'Blue Swimming Crab', 'SNI', 4, false, ''],
  ['P0105001', 46, 'Kerang Dara', '', 'HLT', 5, false, 'isi nama Inggris'],
  ['P0105002', 47, 'Kerang Hijau', '', 'HLT', 5, false, 'isi nama Inggris'],
  ['P0105003', 48, 'Kerang Simping', '', 'HLT', 5, false, 'isi nama Inggris'],
  ['P0105004', 49, 'Tiram', 'Oyster', 'HLT', 5, false, ''],
  ['P0105005', 50, 'Abalon', 'Abalone', 'HLT', 5, false, ''],
  ['P0105006', 51, 'Teripang', 'Sea Cucumber', 'HLT', 5, true, 'cek aturan ukuran dan izin ekspor'],
  ['P0105007', 52, 'Lintah Laut', '', 'HLT', 5, false, 'arti belum jelas, konfirmasi jenisnya'],
  ['P0105008', 53, 'Landak Laut', 'Sea Urchin', 'HLT', 5, false, ''],
  ['P0105009', 54, 'Gurita Mini', '', 'HLT', 5, false, 'tinjau: sama dengan no 39'],
  ['P0105010', 55, 'Udang Karang', 'Spiny Lobster', 'HLT', 5, true, 'tinjau: sama dengan no 43; cek aturan'],
];

const groupByKode = Object.fromEntries(DEFAULT_CATALOG_GROUPS.map((g) => [g.kode, g]));

let inMemoryGroups: CatalogGroup[] = [...DEFAULT_CATALOG_GROUPS];
let inMemoryPhotos: CatalogPhoto[] = [];
let inMemoryItems: CatalogItem[] = RAW_SEED_ITEMS.map(
  ([id, urutan, nama_lokal, nama_inggris, group_kode, prioritas, cek_izin, catatan_internal]) => {
    const grp = groupByKode[group_kode] || DEFAULT_CATALOG_GROUPS[0];
    const now = new Date().toISOString();
    return {
      id,
      slug: slugifyCatalogName(nama_lokal),
      group_name: grp.kode,
      group_id: grp.id,
      group_kode: grp.kode,
      group_nama: grp.nama,
      nama_lokal,
      nama_inggris,
      nama_ilmiah: '',
      deskripsi: '',
      bentuk_tersedia: [],
      ketersediaan: 'PRA_PESAN',
      ukuran: '',
      kemasan: '',
      moq_teks: '',
      musim_teks: '',
      perairan_asal: '',
      label_ekspor: false,
      urutan,
      prioritas,
      cek_izin,
      catatan_internal,
      diterbitkan: false,
      diterbitkan_pada: null,
      dibuat_pada: now,
      diubah_pada: now,
      photos: [],
    };
  }
);

function findMatchingGroup(groupNameRaw: string, groups: CatalogGroup[]): CatalogGroup | undefined {
  const key = String(groupNameRaw || '').trim().toUpperCase();
  if (!key) return undefined;
  return groups.find(
    (g) =>
      g.kode.trim().toUpperCase() === key ||
      g.nama.trim().toUpperCase() === key ||
      g.id.trim().toUpperCase() === key
  );
}

function isMissingCatalogSchemaError(error: any): boolean {
  const msg = String(error?.message || '').toLowerCase();
  const code = String(error?.code || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

export function resolveCatalogPhotoUrl(storagePath: string): string {
  const clean = String(storagePath || '').trim();
  if (!clean) return '/assets/portfolio/perikanan-tuna-ambon.jpg';
  if (
    clean.startsWith('http://') ||
    clean.startsWith('https://') ||
    clean.startsWith('/') ||
    clean.startsWith('data:') ||
    clean.startsWith('blob:')
  ) {
    return clean.replace(/ /g, '%20');
  }

  const client = getSupabaseClient();
  if (client) {
    const { data } = client.storage.from(CATALOG_PHOTO_BUCKET).getPublicUrl(clean);
    if (data?.publicUrl) {
      return data.publicUrl.replace(/ /g, '%20');
    }
  }

  const baseUrl = getSupabaseUrl();
  if (baseUrl) {
    const encodedPath = clean
      .replace(/^\/+/, '')
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    return `${baseUrl}/storage/v1/object/public/${CATALOG_PHOTO_BUCKET}/${encodedPath}`;
  }

  return '/assets/portfolio/perikanan-tuna-ambon.jpg';
}

export function getGroupFallbackImage(groupKode?: string): string {
  switch ((groupKode || '').toUpperCase()) {
    case 'TPB':
      return '/assets/portfolio/perikanan-tuna-ambon.jpg';
    case 'PLK':
      return '/assets/portfolio/perikanan-ikan-layang-ambon.jpg';
    default:
      return '/assets/portfolio/perikanan-tuna-ambon.jpg';
  }
}

async function optimizeCatalogImage(file: File): Promise<{ blob: Blob; ext: string; mimeType: string }> {
  if (!file.type.startsWith('image/')) {
    throw new Error('File foto harus berupa gambar (JPG, PNG, atau WebP).');
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return { blob: file, ext: 'webp', mimeType: file.type || 'image/webp' };
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxWidth = 1280;
        const maxHeight = 960;
        let width = img.width;
        let height = img.height;

        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ blob: file, ext: 'webp', mimeType: file.type || 'image/webp' });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve({ blob, ext: 'webp', mimeType: 'image/webp' });
            } else {
              resolve({ blob: file, ext: 'webp', mimeType: file.type || 'image/webp' });
            }
          },
          'image/webp',
          0.84
        );
      };
      img.onerror = () => resolve({ blob: file, ext: 'webp', mimeType: file.type || 'image/webp' });
      img.src = String(reader.result || '');
    };
    reader.onerror = () => resolve({ blob: file, ext: 'webp', mimeType: file.type || 'image/webp' });
    reader.readAsDataURL(file);
  });
}

function normalizePublicItem(
  row: any,
  photosByItemId: Map<string, PublicCatalogPhoto[]>,
  photosBySlug: Map<string, PublicCatalogPhoto[]>
): PublicCatalogItem {
  const id = String(row.id || '').trim();
  const slug = String(row.slug || '').trim() || slugifyCatalogName(row.nama_lokal);
  const groupName = String(row.group_name || '').trim();
  const matchedGroup = findMatchingGroup(
    String(row.group_kode || groupName || ''),
    DEFAULT_CATALOG_GROUPS
  );

  const attachedPhotos =
    (id && photosByItemId.get(id.toUpperCase())) ||
    (slug && photosBySlug.get(slug)) ||
    [];

  return {
    id,
    slug,
    group_name: groupName,
    group_id: String(row.group_id || matchedGroup?.id || ''),
    group_kode: String(row.group_kode || matchedGroup?.kode || groupName || ''),
    group_nama: String(row.group_nama || matchedGroup?.nama || groupName || ''),
    group_urutan: Number(row.group_urutan ?? matchedGroup?.urutan ?? 99),
    nama_lokal: String(row.nama_lokal || ''),
    nama_inggris: String(row.nama_inggris || ''),
    nama_ilmiah: String(row.nama_ilmiah || ''),
    deskripsi: String(row.deskripsi || ''),
    bentuk_tersedia: parseBentukTersedia(row.bentuk_tersedia),
    ketersediaan: (['TERSEDIA', 'MUSIMAN', 'PRA_PESAN'].includes(String(row.ketersediaan))
      ? String(row.ketersediaan)
      : 'PRA_PESAN') as CatalogAvailability,
    ukuran: String(row.ukuran || ''),
    kemasan: String(row.kemasan || ''),
    moq_teks: String(row.moq_teks || ''),
    musim_teks: String(row.musim_teks || ''),
    perairan_asal: String(row.perairan_asal || ''),
    label_ekspor: Boolean(row.label_ekspor),
    urutan: Number(row.urutan ?? 0),
    diterbitkan_pada: row.diterbitkan_pada || null,
    photos: [...attachedPhotos].sort((a, b) => a.urutan - b.urutan),
  };
}

export const seafoodCatalogService = {
  /**
   * Helper test-only hook untuk menyisipkan foto contoh pada mode offline
   */
  addInMemoryPhotoForTest(photo: CatalogPhoto) {
    inMemoryPhotos = [...inMemoryPhotos.filter((p) => p.storage_path !== photo.storage_path), photo];
  },

  /**
   * PUBLIC READ: Strictly queries public.product_items_public & public.product_photos_public.
   * Joins photos using 8-character item_id (e.g. P0102004). Never reads internal columns.
   */
  async getPublicCatalog(): Promise<{
    items: PublicCatalogItem[];
    source: 'SUPABASE' | 'LOCAL';
    schemaMissing?: boolean;
  }> {
    const client = getSupabaseClient();
    if (client && isSupabaseConfigured) {
      const [itemsRes, photosRes] = await Promise.all([
        client
          .from('product_items_public')
          .select('*')
          .order('group_urutan', { ascending: true })
          .order('urutan', { ascending: true })
          .order('nama_lokal', { ascending: true }),
        client
          .from('product_photos_public')
          .select('*')
          .order('urutan', { ascending: true }),
      ]);

      if (itemsRes.error) {
        if (isMissingCatalogSchemaError(itemsRes.error)) {
          return { items: [], source: 'SUPABASE', schemaMissing: true };
        }
        throw new Error(`Gagal memuat katalog publik: ${itemsRes.error.message}`);
      }

      const photosByItemId = new Map<string, PublicCatalogPhoto[]>();
      const photosBySlug = new Map<string, PublicCatalogPhoto[]>();

      if (!photosRes.error && Array.isArray(photosRes.data)) {
        for (const p of photosRes.data) {
          const itemId = String(p.item_id || '').trim().toUpperCase();
          const slug = String(p.item_slug || '').trim();
          const photoObj: PublicCatalogPhoto = {
            id: p.id ? String(p.id) : undefined,
            item_id: itemId,
            item_slug: slug,
            storage_path: String(p.storage_path || ''),
            alt_text: String(p.alt_text || ''),
            jenis: (['UTAMA', 'DETAIL', 'LAPANGAN'].includes(String(p.jenis))
              ? String(p.jenis)
              : 'UTAMA') as CatalogPhotoType,
            urutan: Number(p.urutan ?? 0),
          };

          if (itemId) {
            const listById = photosByItemId.get(itemId) || [];
            listById.push(photoObj);
            photosByItemId.set(itemId, listById);
          }
          if (slug) {
            const listBySlug = photosBySlug.get(slug) || [];
            listBySlug.push(photoObj);
            photosBySlug.set(slug, listBySlug);
          }
        }
      }

      const items = (itemsRes.data || [])
        .map((row) => normalizePublicItem(row, photosByItemId, photosBySlug))
        .filter((item) => item.photos.length > 0);
      return { items, source: 'SUPABASE' };
    }

    // Local fallback strictly for offline/test preview
    const activeGroups = inMemoryGroups.filter((g) => g.aktif);
    const items: PublicCatalogItem[] = inMemoryItems
      .filter((item) => {
        if (!item.diterbitkan) return false;
        const grp = findMatchingGroup(item.group_name, inMemoryGroups);
        return grp ? grp.aktif : true;
      })
      .map((item) => {
        const grp = findMatchingGroup(item.group_name, activeGroups) || {
          id: '',
          kode: item.group_name,
          nama: item.group_name,
          urutan: 99,
          aktif: true,
        };
        const photos: PublicCatalogPhoto[] = inMemoryPhotos
          .filter((p) => p.item_id.toUpperCase() === item.id.toUpperCase())
          .sort((a, b) => a.urutan - b.urutan)
          .map((p) => ({
            id: p.id,
            item_id: p.item_id,
            item_slug: item.slug,
            storage_path: p.storage_path,
            alt_text: p.alt_text,
            jenis: p.jenis,
            urutan: p.urutan,
          }));
        return {
          id: item.id,
          slug: item.slug,
          group_name: item.group_name,
          group_id: grp.id,
          group_kode: grp.kode,
          group_nama: grp.nama,
          group_urutan: grp.urutan,
          nama_lokal: item.nama_lokal,
          nama_inggris: item.nama_inggris,
          nama_ilmiah: item.nama_ilmiah,
          deskripsi: item.deskripsi,
          bentuk_tersedia: item.bentuk_tersedia,
          ketersediaan: item.ketersediaan,
          ukuran: item.ukuran,
          kemasan: item.kemasan,
          moq_teks: item.moq_teks,
          musim_teks: item.musim_teks,
          perairan_asal: item.perairan_asal,
          label_ekspor: item.label_ekspor,
          urutan: item.urutan,
          diterbitkan_pada: item.diterbitkan_pada,
          photos,
        };
      })
      .filter((item) => item.photos.length > 0)
      .sort((a, b) => a.group_urutan - b.group_urutan || a.urutan - b.urutan);

    return { items, source: 'LOCAL' };
  },

  /**
   * ADMIN / DIRECTOR READ: Loads full product_group, product_items, and product_photos.
   */
  async getAdminCatalogData(): Promise<{
    groups: CatalogGroup[];
    items: CatalogItem[];
    source: 'SUPABASE' | 'LOCAL';
    schemaMissing?: boolean;
  }> {
    const client = getSupabaseClient();
    if (client && isSupabaseConfigured) {
      const [groupsRes, itemsRes, photosRes] = await Promise.all([
        client.from('product_group').select('*').order('urutan', { ascending: true }),
        client
          .from('product_items')
          .select('*')
          .order('urutan', { ascending: true })
          .order('id', { ascending: true }),
        client.from('product_photos').select('*').order('urutan', { ascending: true }),
      ]);

      if (groupsRes.error || itemsRes.error) {
        const err = groupsRes.error || itemsRes.error;
        if (isMissingCatalogSchemaError(err)) {
          return { groups: [], items: [], source: 'SUPABASE', schemaMissing: true };
        }
        throw new Error(`Gagal memuat data kurasi katalog: ${err?.message}`);
      }

      const groups: CatalogGroup[] = (groupsRes.data || []).map((g: any) => ({
        id: String(g.id),
        kode: String(g.kode || g.id || ''),
        nama: String(g.nama || g.kode || ''),
        urutan: Number(g.urutan ?? 0),
        aktif: parseAktifFlag(g.aktif),
      }));

      const photosByItem = new Map<string, CatalogPhoto[]>();
      if (!photosRes.error && Array.isArray(photosRes.data)) {
        for (const p of photosRes.data) {
          const itemId = String(p.item_id || '').trim().toUpperCase();
          if (!itemId) continue;
          const list = photosByItem.get(itemId) || [];
          list.push({
            id: String(p.id),
            item_id: itemId,
            storage_path: String(p.storage_path || ''),
            alt_text: String(p.alt_text || ''),
            jenis: (['UTAMA', 'DETAIL', 'LAPANGAN'].includes(String(p.jenis))
              ? String(p.jenis)
              : 'UTAMA') as CatalogPhotoType,
            urutan: Number(p.urutan ?? 0),
            dibuat_pada: String(p.dibuat_pada || ''),
          });
          photosByItem.set(itemId, list);
        }
      }

      const items: CatalogItem[] = (itemsRes.data || []).map((row: any) => {
        const id = String(row.id || '').trim().toUpperCase();
        const rawGroupName = String(row.group_name || '').trim();
        const grp = findMatchingGroup(rawGroupName, groups);
        return {
          id,
          slug: String(row.slug || '') || slugifyCatalogName(row.nama_lokal),
          group_name: rawGroupName,
          group_id: grp?.id || '',
          group_kode: grp?.kode || rawGroupName,
          group_nama: grp?.nama || rawGroupName,
          nama_lokal: String(row.nama_lokal || ''),
          nama_inggris: String(row.nama_inggris || ''),
          nama_ilmiah: String(row.nama_ilmiah || ''),
          deskripsi: String(row.deskripsi || ''),
          bentuk_tersedia: parseBentukTersedia(row.bentuk_tersedia),
          ketersediaan: (['TERSEDIA', 'MUSIMAN', 'PRA_PESAN'].includes(String(row.ketersediaan))
            ? String(row.ketersediaan)
            : 'PRA_PESAN') as CatalogAvailability,
          ukuran: String(row.ukuran || ''),
          kemasan: String(row.kemasan || ''),
          moq_teks: String(row.moq_teks || ''),
          musim_teks: String(row.musim_teks || ''),
          perairan_asal: String(row.perairan_asal || ''),
          label_ekspor: Boolean(row.label_ekspor),
          urutan: Number(row.urutan ?? 0),
          prioritas: Number(row.prioritas ?? 1) || 1,
          cek_izin: Boolean(row.cek_izin),
          catatan_internal: String(row.catatan_internal || ''),
          diterbitkan: Boolean(row.diterbitkan),
          diterbitkan_pada: row.diterbitkan_pada || null,
          dibuat_pada: String(row.dibuat_pada || ''),
          diubah_pada: String(row.diubah_pada || ''),
          photos: (photosByItem.get(id) || []).sort((a, b) => a.urutan - b.urutan),
        };
      });

      return { groups, items, source: 'SUPABASE' };
    }

    const items = inMemoryItems.map((it) => {
      const grp = findMatchingGroup(it.group_name, inMemoryGroups);
      return {
        ...it,
        group_id: grp?.id || it.group_id || '',
        group_kode: grp?.kode || it.group_name,
        group_nama: grp?.nama || it.group_name,
        photos: inMemoryPhotos
          .filter((p) => p.item_id.toUpperCase() === it.id.toUpperCase())
          .sort((a, b) => a.urutan - b.urutan),
      };
    });

    return {
      groups: [...inMemoryGroups].sort((a, b) => a.urutan - b.urutan),
      items: items.sort((a, b) => a.urutan - b.urutan),
      source: 'LOCAL',
    };
  },

  async saveCatalogItem(
    input: Omit<CatalogItem, 'dibuat_pada' | 'diubah_pada' | 'diterbitkan_pada' | 'photos'> & {
      isNew?: boolean;
      slug?: string;
    },
    confirmComplianceGate = false
  ): Promise<{ success: boolean; data?: CatalogItem; error?: string }> {
    const namaLokal = input.nama_lokal.trim();
    const cleanId = input.id.trim().toUpperCase();

    if (!cleanId || cleanId.length > 8) {
      return { success: false, error: 'ID Produk wajib diisi (maksimal 8 karakter, contoh: P0102004).' };
    }
    if (!namaLokal) {
      return { success: false, error: 'Nama lokal wajib diisi.' };
    }
    if (!input.group_name.trim()) {
      return { success: false, error: 'Kelompok komoditas (group_name) wajib dipilih.' };
    }
    if (input.diterbitkan && input.cek_izin && !confirmComplianceGate) {
      return {
        success: false,
        error:
          'Item ini ditandai Cek Izin (regulasi/kuota/spesies dilindungi). Centang konfirmasi verifikasi izin sebelum menerbitkan.',
      };
    }

    const client = getSupabaseClient();
    if (client && isSupabaseConfigured) {
      const payload: Record<string, any> = {
        group_name: input.group_name.trim(),
        nama_lokal: namaLokal,
        nama_inggris: input.nama_inggris.trim(),
        nama_ilmiah: input.nama_ilmiah.trim(),
        deskripsi: input.deskripsi.trim(),
        bentuk_tersedia: serializeBentukTersedia(input.bentuk_tersedia),
        ketersediaan: input.ketersediaan,
        ukuran: input.ukuran.trim(),
        kemasan: input.kemasan.trim(),
        moq_teks: input.moq_teks.trim(),
        musim_teks: input.musim_teks.trim(),
        perairan_asal: input.perairan_asal.trim(),
        label_ekspor: Boolean(input.label_ekspor),
        urutan: Number(input.urutan) || 0,
        prioritas: Number(input.prioritas) || 1,
        cek_izin: Boolean(input.cek_izin),
        catatan_internal: input.catatan_internal.trim(),
        diterbitkan: Boolean(input.diterbitkan),
      };

      if (input.slug && input.slug.trim()) {
        payload.slug = slugifyCatalogName(input.slug);
      }

      const query = input.isNew
        ? client.from('product_items').insert({ id: cleanId, ...payload }).select('*').single()
        : client.from('product_items').update(payload).eq('id', cleanId).select('*').single();

      const { data, error } = await query;
      if (error) {
        return { success: false, error: `Gagal menyimpan item katalog: ${error.message}` };
      }

      await auditService.logActivity(
        input.isNew ? 'CREATE_PRODUCT_ITEM' : 'UPDATE_PRODUCT_ITEM',
        'product_items',
        String(data.id),
        null,
        { nama_lokal: data.nama_lokal, diterbitkan: data.diterbitkan, cek_izin: data.cek_izin }
      );

      return {
        success: true,
        data: {
          ...data,
          bentuk_tersedia: parseBentukTersedia(data.bentuk_tersedia),
          prioritas: Number(data.prioritas ?? 1) || 1,
        } as CatalogItem,
      };
    }

    const now = new Date().toISOString();
    const grp = findMatchingGroup(input.group_name, inMemoryGroups);
    const existingIdx = inMemoryItems.findIndex((x) => x.id.toUpperCase() === cleanId);

    if (!input.isNew && existingIdx >= 0) {
      const prev = inMemoryItems[existingIdx];
      const updated: CatalogItem = {
        ...prev,
        ...input,
        id: prev.id,
        slug: input.slug?.trim() ? slugifyCatalogName(input.slug) : prev.slug,
        group_id: grp?.id || prev.group_id,
        group_kode: grp?.kode || input.group_name,
        group_nama: grp?.nama || input.group_name,
        prioritas: Number(input.prioritas) || 1,
        diterbitkan_pada:
          input.diterbitkan && !prev.diterbitkan_pada ? now : prev.diterbitkan_pada,
        diubah_pada: now,
      };
      inMemoryItems[existingIdx] = updated;
      return { success: true, data: updated };
    }

    if (existingIdx >= 0) {
      return { success: false, error: `ID ${cleanId} sudah digunakan oleh produk lain.` };
    }

    const baseSlug = slugifyCatalogName(input.slug || namaLokal);
    let uniqueSlug = baseSlug;
    let counter = 1;
    while (inMemoryItems.some((x) => x.slug === uniqueSlug)) {
      counter += 1;
      uniqueSlug = `${baseSlug}-${counter}`;
    }

    const created: CatalogItem = {
      ...input,
      id: cleanId,
      slug: uniqueSlug,
      group_id: grp?.id || '',
      group_kode: grp?.kode || input.group_name,
      group_nama: grp?.nama || input.group_name,
      prioritas: Number(input.prioritas) || 1,
      diterbitkan_pada: input.diterbitkan ? now : null,
      dibuat_pada: now,
      diubah_pada: now,
      photos: [],
    };
    inMemoryItems.push(created);
    return { success: true, data: created };
  },

  async setPublishStatus(
    item: CatalogItem,
    diterbitkan: boolean,
    confirmComplianceGate = false
  ): Promise<{ success: boolean; error?: string }> {
    if (diterbitkan && item.cek_izin && !confirmComplianceGate) {
      return {
        success: false,
        error:
          'Item ini memiliki tanda Cek Izin. Buka editor untuk memverifikasi izin terlebih dahulu sebelum menerbitkan.',
      };
    }

    const client = getSupabaseClient();
    if (client && isSupabaseConfigured) {
      const { error } = await client
        .from('product_items')
        .update({ diterbitkan })
        .eq('id', item.id);

      if (error) {
        return { success: false, error: `Gagal mengubah status terbit: ${error.message}` };
      }

      await auditService.logActivity('PUBLISH_PRODUCT_ITEM', 'product_items', item.id, null, {
        nama_lokal: item.nama_lokal,
        diterbitkan,
      });
      return { success: true };
    }

    const now = new Date().toISOString();
    inMemoryItems = inMemoryItems.map((it) =>
      it.id === item.id
        ? {
            ...it,
            diterbitkan,
            diterbitkan_pada: diterbitkan && !it.diterbitkan_pada ? now : it.diterbitkan_pada,
            diubah_pada: now,
          }
        : it
    );
    return { success: true };
  },

  async deleteCatalogItem(itemId: string): Promise<{ success: boolean; error?: string }> {
    const client = getSupabaseClient();
    if (client && isSupabaseConfigured) {
      const { error } = await client.from('product_items').delete().eq('id', itemId);
      if (error) {
        return { success: false, error: `Gagal menghapus item: ${error.message}` };
      }
      await auditService.logActivity('DELETE_PRODUCT_ITEM', 'product_items', itemId, null, {});
      return { success: true };
    }
    inMemoryItems = inMemoryItems.filter((it) => it.id !== itemId);
    inMemoryPhotos = inMemoryPhotos.filter((p) => p.item_id !== itemId);
    return { success: true };
  },

  async updateCatalogGroup(group: CatalogGroup): Promise<{ success: boolean; error?: string }> {
    const client = getSupabaseClient();
    if (client && isSupabaseConfigured) {
      const { error } = await client
        .from('product_group')
        .update({
          nama: group.nama.trim(),
          urutan: Number(group.urutan) || 0,
          aktif: group.aktif ? 'true' : 'false',
        })
        .eq('id', group.id);
      if (error) {
        return { success: false, error: `Gagal memperbarui kelompok: ${error.message}` };
      }
      return { success: true };
    }
    inMemoryGroups = inMemoryGroups.map((g) => (g.id === group.id ? { ...group } : g));
    return { success: true };
  },

  /**
   * Memanggil RPC PostgreSQL `sync_product_photos_from_bucket()` yang membaca
   * file di root bucket `catalog-photos` (contoh: P0102004-Kakap Merah.webp)
   * dan mengaitkannya ke `public.product_photos` lewat 8 karakter pertama (P0102004).
   */
  async syncPhotosFromBucket(): Promise<BucketPhotoSyncResult> {
    const client = getSupabaseClient();
    if (client && isSupabaseConfigured) {
      const { data, error } = await client.rpc('sync_product_photos_from_bucket');
      if (error) {
        return {
          success: false,
          total_bucket_files: 0,
          synced_count: 0,
          already_linked_count: 0,
          unmatched_count: 0,
          unmatched_files: [],
          error: error.message,
        };
      }
      const res = (data || {}) as any;
      return {
        success: true,
        total_bucket_files: Number(res.total_bucket_files ?? 0),
        synced_count: Number(res.synced_count ?? 0),
        already_linked_count: Number(res.already_linked_count ?? 0),
        unmatched_count: Number(res.unmatched_count ?? 0),
        unmatched_files: Array.isArray(res.unmatched_files) ? res.unmatched_files.map(String) : [],
      };
    }

    return {
      success: true,
      total_bucket_files: inMemoryPhotos.length,
      synced_count: 0,
      already_linked_count: inMemoryPhotos.length,
      unmatched_count: 0,
      unmatched_files: [],
    };
  },

  async uploadCatalogPhoto(
    itemId: string,
    itemNamaLokal: string,
    file: File,
    jenis: CatalogPhotoType,
    altText: string,
    urutan: number
  ): Promise<{ success: boolean; data?: CatalogPhoto; error?: string }> {
    if (file.size > 5 * 1024 * 1024) {
      return { success: false, error: 'Ukuran foto maksimal 5 MB.' };
    }

    const cleanItemId = itemId.trim().toUpperCase();
    const optimized = await optimizeCatalogImage(file);
    const safeLabel = (itemNamaLokal || 'Produk')
      .replace(/[^A-Za-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, ' ');
    const suffix = jenis === 'UTAMA' && urutan <= 1 ? '' : `-${jenis}-${Date.now().toString().slice(-4)}`;
    // Simpan langsung di root bucket sesuai pola: P0102004-Kakap Merah.webp
    const storagePath = `${cleanItemId}-${safeLabel}${suffix}.${optimized.ext}`;
    const photoId = generate8CharPhotoId(storagePath);

    const client = getSupabaseClient();
    if (client && isSupabaseConfigured) {
      const { error: uploadErr } = await client.storage
        .from(CATALOG_PHOTO_BUCKET)
        .upload(storagePath, optimized.blob, {
          contentType: optimized.mimeType,
          upsert: false,
        });

      if (uploadErr) {
        return {
          success: false,
          error: `Gagal mengunggah foto ke bucket '${CATALOG_PHOTO_BUCKET}': ${uploadErr.message}`,
        };
      }

      const { data, error: dbErr } = await client
        .from('product_photos')
        .insert({
          id: photoId,
          item_id: cleanItemId,
          storage_path: storagePath,
          alt_text: altText.trim() || itemNamaLokal,
          jenis,
          urutan: Number(urutan) || 1,
        })
        .select('*')
        .single();

      if (dbErr) {
        await client.storage.from(CATALOG_PHOTO_BUCKET).remove([storagePath]).catch(() => undefined);
        return { success: false, error: `Gagal mencatat metadata foto: ${dbErr.message}` };
      }

      return { success: true, data: data as CatalogPhoto };
    }

    const previewUrl =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(optimized.blob)
        : '/assets/portfolio/perikanan-tuna-ambon.jpg';
    const localPhoto: CatalogPhoto = {
      id: photoId,
      item_id: cleanItemId,
      storage_path: previewUrl,
      alt_text: altText.trim() || itemNamaLokal,
      jenis,
      urutan: Number(urutan) || 1,
      dibuat_pada: new Date().toISOString(),
    };
    inMemoryPhotos.push(localPhoto);
    return { success: true, data: localPhoto };
  },

  async deleteCatalogPhoto(photo: CatalogPhoto): Promise<{ success: boolean; error?: string }> {
    const client = getSupabaseClient();
    if (client && isSupabaseConfigured) {
      const { error } = await client.from('product_photos').delete().eq('id', photo.id);
      if (error) {
        return { success: false, error: `Gagal menghapus foto: ${error.message}` };
      }
      if (
        photo.storage_path &&
        !photo.storage_path.startsWith('http') &&
        !photo.storage_path.startsWith('/')
      ) {
        await client.storage
          .from(CATALOG_PHOTO_BUCKET)
          .remove([photo.storage_path])
          .catch(() => undefined);
      }
      return { success: true };
    }
    inMemoryPhotos = inMemoryPhotos.filter((p) => p.id !== photo.id);
    return { success: true };
  },
};
