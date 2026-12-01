export type CatalogAvailability = 'TERSEDIA' | 'MUSIMAN' | 'PRA_PESAN';

export type CatalogPhotoType = 'UTAMA' | 'DETAIL' | 'LAPANGAN';

export interface CatalogGroup {
  id: string;
  kode: string;
  nama: string;
  urutan: number;
  aktif: boolean;
}

export interface CatalogPhoto {
  id: string;
  item_id: string;
  storage_path: string;
  alt_text: string;
  jenis: CatalogPhotoType;
  urutan: number;
  dibuat_pada: string;
}

export interface PublicCatalogPhoto {
  item_slug: string;
  storage_path: string;
  alt_text: string;
  jenis: CatalogPhotoType;
  urutan: number;
}

export interface CatalogItem {
  id: string;
  slug: string;
  group_id: string;
  group_kode?: string;
  group_nama?: string;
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
  // Kolom INTERNAL (hanya admin/direktur)
  prioritas: string;
  cek_izin: boolean;
  catatan_internal: string;
  // Status terbit
  diterbitkan: boolean;
  diterbitkan_pada: string | null;
  dibuat_pada: string;
  diubah_pada: string;
  // Relasi foto (di-join di service)
  photos?: CatalogPhoto[];
}

export interface PublicCatalogItem {
  slug: string;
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
  group_kode: string;
  group_nama: string;
  group_urutan: number;
  photos: PublicCatalogPhoto[];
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
