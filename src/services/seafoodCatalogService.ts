import { getSupabaseClient, getSupabaseUrl, isSupabaseConfigured } from '../lib/supabase';
import { auditService } from './auditService';
import {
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
  { id: 'grp-tpb', kode: 'TPB', nama: 'Tuna dan Pelagis Besar', urutan: 1, aktif: true },
  { id: 'grp-krp', kode: 'KRP', nama: 'Ikan Karang dan Konsumsi Premium', urutan: 2, aktif: true },
  { id: 'grp-plk', kode: 'PLK', nama: 'Pelagis Kecil dan Ikan Ekonomis', urutan: 3, aktif: true },
  { id: 'grp-sni', kode: 'SNI', nama: 'Seafood Non-Ikan', urutan: 4, aktif: true },
  { id: 'grp-hlt', kode: 'HLT', nama: 'Hasil Laut Tambahan', urutan: 5, aktif: true },
];

export function slugifyCatalogName(input: string): string {
  const cleaned = String(input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'item-hasil-laut';
}

const RAW_SEED_ITEMS: Array<[number, string, string, string, string, boolean, string]> = [
  [1, 'Tuna Sirip Kuning', 'Yellowfin Tuna', 'TPB', '1', false, ''],
  [2, 'Tuna Mata Besar', 'Bigeye Tuna', 'TPB', '1', false, 'mirip nama no 22'],
  [3, 'Cakalang', 'Skipjack Tuna', 'TPB', '1', false, ''],
  [4, 'Tuna Albakora', 'Albacore', 'TPB', '1', false, ''],
  [5, 'Tenggiri', 'Spanish Mackerel', 'TPB', '1', false, ''],
  [6, 'Lemadang', 'Mahi-Mahi', 'TPB', '1', false, ''],
  [7, 'Wahoo', 'Wahoo', 'TPB', '1', false, ''],
  [8, 'Ikan Pedang', 'Swordfish', 'TPB', '1', false, ''],
  [9, 'Marlin', 'Marlin', 'TPB', '1', false, ''],
  [10, 'Kuwe', 'Trevally', 'TPB', '1', false, 'sejenis no 36'],
  [11, 'Kerapu', 'Grouper', 'KRP', '2', false, ''],
  [12, 'Kerapu Macan', 'Tiger Grouper', 'KRP', '2', false, ''],
  [13, 'Kerapu Sunu', 'Coral Trout', 'KRP', '2', false, ''],
  [14, 'Kakap Merah', 'Red Snapper', 'KRP', '2', false, ''],
  [15, 'Kakap Putih', 'Barramundi', 'KRP', '2', false, 'sering hasil budidaya'],
  [16, 'Lencam', 'Emperor Fish', 'KRP', '2', false, ''],
  [17, 'Baronang', 'Rabbitfish', 'KRP', '2', false, ''],
  [18, 'Kakatua', 'Parrotfish', 'KRP', '2', true, 'sebagian jenis dilindungi, cek jenisnya'],
  [19, 'Bibir Tebal', 'Sweetlips', 'KRP', '2', false, ''],
  [20, 'Ekor Kuning', 'Yellowtail Fusilier', 'KRP', '2', false, ''],
  [21, 'Anggoli', 'Jobfish', 'KRP', '2', false, ''],
  [22, 'Mata Besar', 'Bigeye Fish', 'KRP', '2', false, 'mirip nama no 2, isi nama ilmiah'],
  [23, 'Ikan Napoleon', 'Humphead Wrasse', 'KRP', '2', true, 'diduga dilindungi, JANGAN diterbitkan sebelum dicek'],
  [24, 'Ikan Layar', 'Sailfish', 'KRP', '2', false, 'ikan pelagis besar, tinjau kelompok'],
  [25, 'Ikan Bandeng', 'Milkfish', 'KRP', '2', false, 'umumnya budidaya, tinjau kelompok'],
  [26, 'Layang', 'Scad', 'PLK', '3', false, ''],
  [27, 'Selar', 'Yellowstripe Scad', 'PLK', '3', false, ''],
  [28, 'Kembung', 'Indian Mackerel', 'PLK', '3', false, ''],
  [29, 'Tongkol', 'Eastern Little Tuna', 'PLK', '3', false, ''],
  [30, 'Lemuru', 'Sardine', 'PLK', '3', false, 'tinjau: sama dengan no 33'],
  [31, 'Teri', 'Anchovy', 'PLK', '3', false, ''],
  [32, 'Belanak', 'Mullet', 'PLK', '3', false, ''],
  [33, 'Sarden', 'Sardine', 'PLK', '3', false, 'tinjau: sama dengan no 30'],
  [34, 'Ikan Julung-julung', 'Halfbeak', 'PLK', '3', false, ''],
  [35, 'Ikan Terbang', 'Flying Fish', 'PLK', '3', false, ''],
  [36, 'Ikan Kuwe Gerong', 'Giant Trevally', 'PLK', '3', false, 'ikan besar, tinjau kelompok'],
  [37, 'Ikan Bawal Laut', 'Pomfret', 'PLK', '3', false, ''],
  [38, 'Cumi-cumi', 'Squid', 'SNI', 'EKSPOR', false, ''],
  [39, 'Gurita', 'Octopus', 'SNI', 'EKSPOR', false, 'tinjau: sama dengan no 54'],
  [40, 'Sotong', 'Cuttlefish', 'SNI', 'EKSPOR', false, ''],
  [41, 'Udang Windu', 'Tiger Prawn', 'SNI', 'EKSPOR', false, 'umumnya budidaya'],
  [42, 'Udang Vaname', 'Whiteleg Shrimp', 'SNI', 'EKSPOR', false, 'umumnya budidaya'],
  [43, 'Lobster', 'Lobster', 'SNI', 'EKSPOR', true, 'cek aturan ukuran; tinjau: sama dengan no 55'],
  [44, 'Kepiting Bakau', 'Mud Crab', 'SNI', 'EKSPOR', false, ''],
  [45, 'Rajungan', 'Blue Swimming Crab', 'SNI', 'EKSPOR', false, ''],
  [46, 'Kerang Dara', '', 'HLT', 'LAINNYA', false, 'isi nama Inggris'],
  [47, 'Kerang Hijau', '', 'HLT', 'LAINNYA', false, 'isi nama Inggris'],
  [48, 'Kerang Simping', '', 'HLT', 'LAINNYA', false, 'isi nama Inggris'],
  [49, 'Tiram', 'Oyster', 'HLT', 'LAINNYA', false, ''],
  [50, 'Abalon', 'Abalone', 'HLT', 'LAINNYA', false, ''],
  [51, 'Teripang', 'Sea Cucumber', 'HLT', 'LAINNYA', true, 'cek aturan ukuran dan izin ekspor'],
  [52, 'Lintah Laut', '', 'HLT', 'LAINNYA', false, 'arti belum jelas, konfirmasi jenisnya'],
  [53, 'Landak Laut', 'Sea Urchin', 'HLT', 'LAINNYA', false, ''],
  [54, 'Gurita Mini', '', 'HLT', 'LAINNYA', false, 'tinjau: sama dengan no 39'],
  [55, 'Udang Karang', 'Spiny Lobster', 'HLT', 'LAINNYA', true, 'tinjau: sama dengan no 43; cek aturan'],
];

const groupByKode = Object.fromEntries(DEFAULT_CATALOG_GROUPS.map((g) => [g.kode, g]));

let inMemoryGroups: CatalogGroup[] = [...DEFAULT_CATALOG_GROUPS];
let inMemoryPhotos: CatalogPhoto[] = [];
let inMemoryItems: CatalogItem[] = RAW_SEED_ITEMS.map(
  ([urutan, nama_lokal, nama_inggris, group_kode, prioritas, cek_izin, catatan_internal]) => {
    const grp = groupByKode[group_kode] || DEFAULT_CATALOG_GROUPS[0];
    const now = new Date().toISOString();
    return {
      id: `local-cat-${String(urutan).padStart(3, '0')}`,
      slug: slugifyCatalogName(nama_lokal),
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
  if (clean.startsWith('http://') || clean.startsWith('https://') || clean.startsWith('/') || clean.startsWith('data:')) {
    return clean;
  }

  const client = getSupabaseClient();
  if (client) {
    const { data } = client.storage.from(CATALOG_PHOTO_BUCKET).getPublicUrl(clean);
    if (data?.publicUrl) return data.publicUrl;
  }

  const baseUrl = getSupabaseUrl();
  if (baseUrl) {
    return `${baseUrl}/storage/v1/object/public/${CATALOG_PHOTO_BUCKET}/${clean.replace(/^\/+/, '')}`;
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
    return { blob: file, ext: 'jpg', mimeType: file.type || 'image/jpeg' };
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
          resolve({ blob: file, ext: 'jpg', mimeType: file.type || 'image/jpeg' });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve({ blob, ext: 'webp', mimeType: 'image/webp' });
            } else {
              resolve({ blob: file, ext: 'jpg', mimeType: file.type || 'image/jpeg' });
            }
          },
          'image/webp',
          0.84
        );
      };
      img.onerror = () => resolve({ blob: file, ext: 'jpg', mimeType: file.type || 'image/jpeg' });
      img.src = String(reader.result || '');
    };
    reader.onerror = () => resolve({ blob: file, ext: 'jpg', mimeType: file.type || 'image/jpeg' });
    reader.readAsDataURL(file);
  });
}

function normalizePublicItem(row: any, photosBySlug: Map<string, PublicCatalogPhoto[]>): PublicCatalogItem {
  const slug = String(row.slug || '');
  return {
    slug,
    nama_lokal: String(row.nama_lokal || ''),
    nama_inggris: String(row.nama_inggris || ''),
    nama_ilmiah: String(row.nama_ilmiah || ''),
    deskripsi: String(row.deskripsi || ''),
    bentuk_tersedia: Array.isArray(row.bentuk_tersedia) ? row.bentuk_tersedia.map(String) : [],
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
    group_kode: String(row.group_kode || ''),
    group_nama: String(row.group_nama || ''),
    group_urutan: Number(row.group_urutan ?? 0),
    photos: (photosBySlug.get(slug) || []).sort((a, b) => a.urutan - b.urutan),
  };
}

export const seafoodCatalogService = {
  /**
   * PUBLIC READ: Strictly queries public.catalog_items_public & public.catalog_photos_public.
   * Never touches private base tables or exposes internal columns (prioritas, cek_izin, catatan_internal).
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
          .from('catalog_items_public')
          .select('*')
          .order('group_urutan', { ascending: true })
          .order('urutan', { ascending: true })
          .order('nama_lokal', { ascending: true }),
        client
          .from('catalog_photos_public')
          .select('*')
          .order('urutan', { ascending: true }),
      ]);

      if (itemsRes.error) {
        if (isMissingCatalogSchemaError(itemsRes.error)) {
          return { items: [], source: 'SUPABASE', schemaMissing: true };
        }
        throw new Error(`Gagal memuat katalog publik: ${itemsRes.error.message}`);
      }

      const photosBySlug = new Map<string, PublicCatalogPhoto[]>();
      if (!photosRes.error && Array.isArray(photosRes.data)) {
        for (const p of photosRes.data) {
          const slug = String(p.item_slug || '');
          if (!slug) continue;
          const list = photosBySlug.get(slug) || [];
          list.push({
            item_slug: slug,
            storage_path: String(p.storage_path || ''),
            alt_text: String(p.alt_text || ''),
            jenis: (['UTAMA', 'DETAIL', 'LAPANGAN'].includes(String(p.jenis))
              ? String(p.jenis)
              : 'UTAMA') as CatalogPhotoType,
            urutan: Number(p.urutan ?? 0),
          });
          photosBySlug.set(slug, list);
        }
      }

      const items = (itemsRes.data || []).map((row) => normalizePublicItem(row, photosBySlug));
      return { items, source: 'SUPABASE' };
    }

    // Local fallback strictly for offline/test preview
    const activeGroups = new Map(inMemoryGroups.filter((g) => g.aktif).map((g) => [g.id, g]));
    const items: PublicCatalogItem[] = inMemoryItems
      .filter((item) => item.diterbitkan && activeGroups.has(item.group_id))
      .map((item) => {
        const grp = activeGroups.get(item.group_id)!;
        const photos: PublicCatalogPhoto[] = inMemoryPhotos
          .filter((p) => p.item_id === item.id)
          .sort((a, b) => a.urutan - b.urutan)
          .map((p) => ({
            item_slug: item.slug,
            storage_path: p.storage_path,
            alt_text: p.alt_text,
            jenis: p.jenis,
            urutan: p.urutan,
          }));
        return {
          slug: item.slug,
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
          group_kode: grp.kode,
          group_nama: grp.nama,
          group_urutan: grp.urutan,
          photos,
        };
      })
      .sort((a, b) => a.group_urutan - b.group_urutan || a.urutan - b.urutan);

    return { items, source: 'LOCAL' };
  },

  /**
   * ADMIN / DIRECTOR READ: Loads full catalog_groups, catalog_items (including internal curation columns), and catalog_photos.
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
        client.from('catalog_groups').select('*').order('urutan', { ascending: true }),
        client
          .from('catalog_items')
          .select('*')
          .order('urutan', { ascending: true })
          .order('nama_lokal', { ascending: true }),
        client.from('catalog_photos').select('*').order('urutan', { ascending: true }),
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
        kode: String(g.kode),
        nama: String(g.nama),
        urutan: Number(g.urutan ?? 0),
        aktif: Boolean(g.aktif),
      }));

      const groupMap = new Map(groups.map((g) => [g.id, g]));
      const photosByItem = new Map<string, CatalogPhoto[]>();

      if (!photosRes.error && Array.isArray(photosRes.data)) {
        for (const p of photosRes.data) {
          const itemId = String(p.item_id);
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
        const grp = groupMap.get(String(row.group_id));
        return {
          id: String(row.id),
          slug: String(row.slug || ''),
          group_id: String(row.group_id),
          group_kode: grp?.kode || '',
          group_nama: grp?.nama || '',
          nama_lokal: String(row.nama_lokal || ''),
          nama_inggris: String(row.nama_inggris || ''),
          nama_ilmiah: String(row.nama_ilmiah || ''),
          deskripsi: String(row.deskripsi || ''),
          bentuk_tersedia: Array.isArray(row.bentuk_tersedia) ? row.bentuk_tersedia.map(String) : [],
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
          prioritas: String(row.prioritas || ''),
          cek_izin: Boolean(row.cek_izin),
          catatan_internal: String(row.catatan_internal || ''),
          diterbitkan: Boolean(row.diterbitkan),
          diterbitkan_pada: row.diterbitkan_pada || null,
          dibuat_pada: String(row.dibuat_pada || ''),
          diubah_pada: String(row.diubah_pada || ''),
          photos: (photosByItem.get(String(row.id)) || []).sort((a, b) => a.urutan - b.urutan),
        };
      });

      return { groups, items, source: 'SUPABASE' };
    }

    const groupMap = new Map(inMemoryGroups.map((g) => [g.id, g]));
    const items = inMemoryItems.map((it) => {
      const grp = groupMap.get(it.group_id);
      return {
        ...it,
        group_kode: grp?.kode || it.group_kode || '',
        group_nama: grp?.nama || it.group_nama || '',
        photos: inMemoryPhotos.filter((p) => p.item_id === it.id).sort((a, b) => a.urutan - b.urutan),
      };
    });

    return {
      groups: [...inMemoryGroups].sort((a, b) => a.urutan - b.urutan),
      items: items.sort((a, b) => a.urutan - b.urutan),
      source: 'LOCAL',
    };
  },

  async saveCatalogItem(
    input: Omit<CatalogItem, 'id' | 'slug' | 'dibuat_pada' | 'diubah_pada' | 'diterbitkan_pada' | 'photos'> & {
      id?: string;
      slug?: string;
    },
    confirmComplianceGate = false
  ): Promise<{ success: boolean; data?: CatalogItem; error?: string }> {
    const namaLokal = input.nama_lokal.trim();
    if (!namaLokal) {
      return { success: false, error: 'Nama lokal wajib diisi.' };
    }
    if (!input.group_id) {
      return { success: false, error: 'Kelompok komoditas wajib dipilih.' };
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
        group_id: input.group_id,
        nama_lokal: namaLokal,
        nama_inggris: input.nama_inggris.trim(),
        nama_ilmiah: input.nama_ilmiah.trim(),
        deskripsi: input.deskripsi.trim(),
        bentuk_tersedia: input.bentuk_tersedia,
        ketersediaan: input.ketersediaan,
        ukuran: input.ukuran.trim(),
        kemasan: input.kemasan.trim(),
        moq_teks: input.moq_teks.trim(),
        musim_teks: input.musim_teks.trim(),
        perairan_asal: input.perairan_asal.trim(),
        label_ekspor: Boolean(input.label_ekspor),
        urutan: Number(input.urutan) || 0,
        prioritas: input.prioritas.trim(),
        cek_izin: Boolean(input.cek_izin),
        catatan_internal: input.catatan_internal.trim(),
        diterbitkan: Boolean(input.diterbitkan),
      };

      if (input.slug && input.slug.trim()) {
        payload.slug = slugifyCatalogName(input.slug);
      }

      const query = input.id
        ? client.from('catalog_items').update(payload).eq('id', input.id).select('*').single()
        : client.from('catalog_items').insert(payload).select('*').single();

      const { data, error } = await query;
      if (error) {
        return { success: false, error: `Gagal menyimpan item katalog: ${error.message}` };
      }

      await auditService.logActivity(
        input.id ? 'UPDATE_CATALOG_ITEM' : 'CREATE_CATALOG_ITEM',
        'catalog_items',
        String(data.id),
        null,
        { nama_lokal: data.nama_lokal, diterbitkan: data.diterbitkan, cek_izin: data.cek_izin }
      );

      return { success: true, data: data as CatalogItem };
    }

    const now = new Date().toISOString();
    const grp = inMemoryGroups.find((g) => g.id === input.group_id);
    if (input.id) {
      const idx = inMemoryItems.findIndex((x) => x.id === input.id);
      if (idx < 0) return { success: false, error: 'Item tidak ditemukan.' };
      const prev = inMemoryItems[idx];
      const updated: CatalogItem = {
        ...prev,
        ...input,
        id: prev.id,
        slug: input.slug?.trim() ? slugifyCatalogName(input.slug) : prev.slug,
        group_kode: grp?.kode || prev.group_kode,
        group_nama: grp?.nama || prev.group_nama,
        diterbitkan_pada:
          input.diterbitkan && !prev.diterbitkan_pada ? now : prev.diterbitkan_pada,
        diubah_pada: now,
      };
      inMemoryItems[idx] = updated;
      return { success: true, data: updated };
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
      id: `local-cat-${Date.now()}`,
      slug: uniqueSlug,
      group_kode: grp?.kode || '',
      group_nama: grp?.nama || '',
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
        .from('catalog_items')
        .update({ diterbitkan })
        .eq('id', item.id);

      if (error) {
        return { success: false, error: `Gagal mengubah status terbit: ${error.message}` };
      }

      await auditService.logActivity('PUBLISH_CATALOG_ITEM', 'catalog_items', item.id, null, {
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
      const { error } = await client.from('catalog_items').delete().eq('id', itemId);
      if (error) {
        return { success: false, error: `Gagal menghapus item: ${error.message}` };
      }
      await auditService.logActivity('DELETE_CATALOG_ITEM', 'catalog_items', itemId, null, {});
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
        .from('catalog_groups')
        .update({
          nama: group.nama.trim(),
          urutan: Number(group.urutan) || 0,
          aktif: Boolean(group.aktif),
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

  async uploadCatalogPhoto(
    itemId: string,
    file: File,
    jenis: CatalogPhotoType,
    altText: string,
    urutan: number
  ): Promise<{ success: boolean; data?: CatalogPhoto; error?: string }> {
    if (file.size > 5 * 1024 * 1024) {
      return { success: false, error: 'Ukuran foto maksimal 5 MB.' };
    }

    const optimized = await optimizeCatalogImage(file);
    const storagePath = `items/${itemId}/${Date.now()}-${jenis.toLowerCase()}.${optimized.ext}`;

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
        .from('catalog_photos')
        .insert({
          item_id: itemId,
          storage_path: storagePath,
          alt_text: altText.trim(),
          jenis,
          urutan: Number(urutan) || 0,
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
      id: `local-photo-${Date.now()}`,
      item_id: itemId,
      storage_path: previewUrl,
      alt_text: altText.trim(),
      jenis,
      urutan: Number(urutan) || 0,
      dibuat_pada: new Date().toISOString(),
    };
    inMemoryPhotos.push(localPhoto);
    return { success: true, data: localPhoto };
  },

  async deleteCatalogPhoto(photo: CatalogPhoto): Promise<{ success: boolean; error?: string }> {
    const client = getSupabaseClient();
    if (client && isSupabaseConfigured) {
      const { error } = await client.from('catalog_photos').delete().eq('id', photo.id);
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
