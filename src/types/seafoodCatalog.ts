export type CatalogAvailability = 'TERSEDIA' | 'MUSIMAN' | 'PRA_PESAN';

export type CatalogPhotoType = 'UTAMA' | 'DETAIL' | 'LAPANGAN';

export interface CatalogGroup {
  id: string; // varchar(8), misal P0101..P0105
  kode: string;
  nama: string;
  urutan: number;
  aktif: boolean;
}

export interface CatalogPhoto {
  id: string; // varchar(8), misal F3A9C102
  item_id: string; // text -> product_items.id (8 digit, misal P0102004)
  storage_path: string;
  alt_text: string;
  jenis: CatalogPhotoType;
  urutan: number;
  dibuat_pada: string;
}

export interface PublicCatalogPhoto {
  id?: string;
  item_id: string;
  item_slug: string;
  storage_path: string;
  alt_text: string;
  jenis: CatalogPhotoType;
  urutan: number;
}

export interface CatalogItem {
  id: string; // varchar(8), primary key & connection key (misal P0102004)
  slug: string;
  group_name: string; // kolom referensi grup pada product_items
  group_id?: string;
  group_kode?: string;
  group_nama?: string;
  nama_lokal: string;
  nama_inggris: string;
  nama_ilmiah: string;
  deskripsi: string;
  bentuk_tersedia: string[]; // di UI sebagai array, disimpan ke DB kolom text
  ketersediaan: CatalogAvailability;
  ukuran: string;
  kemasan: string;
  moq_teks: string;
  musim_teks: string;
  perairan_asal: string;
  label_ekspor: boolean;
  urutan: number;
  // Kolom INTERNAL (integer & boolean & text — tidak tampil di view publik)
  prioritas: number;
  cek_izin: boolean;
  catatan_internal: string;
  // Status terbit
  diterbitkan: boolean;
  diterbitkan_pada: string | null;
  dibuat_pada: string;
  diubah_pada: string;
  // Relasi foto (di-join by item.id)
  photos?: CatalogPhoto[];
}

export interface PublicCatalogItem {
  id: string; // kode 8 digit publik (P0102004)
  slug: string;
  group_name: string;
  group_id: string;
  group_kode: string;
  group_nama: string;
  group_urutan: number;
  nama_lokal: string;
  nama_inggris: string;
  nama_ilmiah: string;
  deskripsi: string;
  bentuk_tersedia: string[];
  ketersediaan: CatalogAvailability;
  ukuran: string;
  kemasan: string;
  moq_teks: string;
  musim_teks: string;
  perairan_asal: string;
  label_ekspor: boolean;
  urutan: number;
  diterbitkan_pada: string | null;
  photos: PublicCatalogPhoto[];
}

export interface BucketPhotoSyncResult {
  success: boolean;
  total_bucket_files: number;
  synced_count: number;
  already_linked_count: number;
  unmatched_count: number;
  unmatched_files: string[];
  error?: string;
}

export const CATALOG_PHOTO_BUCKET = 'catalog-photos';

export const DEFAULT_BENTUK_TERSEDIA_OPTIONS: string[] = [
  'Utuh (Whole Round)',
  'Gilled & Gutted (GG)',
  'Loin',
  'Saku',
  'Steak',
  'Fillet',
  'Fillet Skinless',
  'Beku (Frozen / ABF)',
  'Segar (Fresh / Chilled)',
  'Kupas (PND / HOSO)',
  'Kering / Asin',
  'Asap / Fufu',
];

export const KETERSEDIAAN_META: Record<
  CatalogAvailability,
  { label: string; badgeVariant: 'success' | 'gold' | 'neutral'; shortDesc: string }
> = {
  TERSEDIA: {
    label: 'Tersedia',
    badgeVariant: 'success',
    shortDesc: 'Stok reguler siap suplai & pengapalan',
  },
  MUSIMAN: {
    label: 'Musiman',
    badgeVariant: 'gold',
    shortDesc: 'Tersedia mengikuti musim tangkap/panen',
  },
  PRA_PESAN: {
    label: 'Pra-Pesan',
    badgeVariant: 'neutral',
    shortDesc: 'Disiapkan berdasarkan pemesanan kontrak (PO)',
  },
};
