import React, { useEffect, useMemo, useState } from 'react';
import {
  Fish,
  Search,
  Globe,
  Anchor,
  Package,
  Calendar,
  MapPin,
  LayoutGrid,
  Table2,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Image as ImageIcon,
  Ruler,
  Layers,
  Info,
} from 'lucide-react';
import { Card } from '../common/Card';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { Modal } from '../common/Modal';
import { LoadingState } from '../common/LoadingState';
import {
  CatalogAvailability,
  KETERSEDIAAN_META,
  PublicCatalogItem,
} from '../../types/seafoodCatalog';
import {
  DEFAULT_CATALOG_GROUPS,
  getGroupFallbackImage,
  resolveCatalogPhotoUrl,
  seafoodCatalogService,
} from '../../services/seafoodCatalogService';
import { buildAdminWhatsAppUrl } from '../../constants/contact';
import { useAuth } from '../../context/AuthContext';

interface PublicSeafoodCatalogViewProps {
  onOpenAdminCatalog?: () => void;
}

const ITEMS_PER_PAGE = 12;

export const PublicSeafoodCatalogView: React.FC<PublicSeafoodCatalogViewProps> = ({
  onOpenAdminCatalog,
}) => {
  const { role } = useAuth();
  const isInternalMgmt = role === 'ADMIN' || role === 'DIRECTOR';

  const [items, setItems] = useState<PublicCatalogItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [schemaMissing, setSchemaMissing] = useState<boolean>(false);

  const [selectedGroupKode, setSelectedGroupKode] = useState<string>('ALL');
  const [availabilityFilter, setAvailabilityFilter] = useState<CatalogAvailability | 'ALL'>('ALL');
  const [exportOnly, setExportOnly] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'GRID' | 'TABLE'>('GRID');
  const [currentPage, setCurrentPage] = useState<number>(1);

  const [selectedItem, setSelectedItem] = useState<PublicCatalogItem | null>(null);
  const [activePhotoIndex, setActivePhotoIndex] = useState<number>(0);

  useEffect(() => {
    let active = true;
    async function fetchCatalog() {
      setLoading(true);
      setErrorMsg('');
      try {
        const res = await seafoodCatalogService.getPublicCatalog();
        if (!active) return;
        setItems(res.items);
        setSchemaMissing(Boolean(res.schemaMissing));
      } catch (err: any) {
        if (!active) return;
        setErrorMsg(err?.message || 'Gagal memuat katalog produk hasil laut.');
      } finally {
        if (active) setLoading(false);
      }
    }
    fetchCatalog();
    return () => {
      active = false;
    };
  }, []);

  const groupsSummary = useMemo(() => {
    const map = new Map<string, { kode: string; nama: string; urutan: number; count: number }>();
    for (const g of DEFAULT_CATALOG_GROUPS) {
      map.set(g.kode.toUpperCase(), { kode: g.kode, nama: g.nama, urutan: g.urutan, count: 0 });
    }
    for (const item of items) {
      const kode = (item.group_kode || item.group_name || 'LAINNYA').toUpperCase();
      const existing = map.get(kode);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(kode, {
          kode,
          nama: item.group_nama || kode,
          urutan: item.group_urutan || 99,
          count: 1,
        });
      }
    }
    const allGroups = Array.from(map.values()).sort((a, b) => a.urutan - b.urutan);
    return items.length > 0 ? allGroups.filter((g) => g.count > 0) : allGroups;
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const itemGroup = (item.group_kode || item.group_name || '').toUpperCase();
      if (selectedGroupKode !== 'ALL' && itemGroup !== selectedGroupKode.toUpperCase()) return false;
      if (availabilityFilter !== 'ALL' && item.ketersediaan !== availabilityFilter) return false;
      if (exportOnly && !item.label_ekspor) return false;
      if (q) {
        const hay = [
          item.id,
          item.nama_lokal,
          item.nama_inggris,
          item.nama_ilmiah,
          item.perairan_asal,
          item.kemasan,
          item.group_nama,
          ...item.bentuk_tersedia,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, selectedGroupKode, availabilityFilter, exportOnly, searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedGroupKode, availabilityFilter, exportOnly, searchQuery, viewMode]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / ITEMS_PER_PAGE));
  const paginatedGridItems = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredItems.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredItems, currentPage]);

  const openDetailModal = (item: PublicCatalogItem) => {
    setSelectedItem(item);
    setActivePhotoIndex(0);
  };

  const getPrimaryPhotoUrl = (item: PublicCatalogItem): string => {
    const utama =
      item.photos.find((p) => p.jenis === 'UTAMA') || item.photos[0];
    if (utama?.storage_path) {
      return resolveCatalogPhotoUrl(utama.storage_path);
    }
    return getGroupFallbackImage(item.group_kode);
  };

  const buildInquiryWhatsAppHref = (item: PublicCatalogItem): string => {
    const lines = [
      `Assalamu'alaikum Tim Niaga KOPSIM Mandiri,`,
      `Saya tertarik meminta penawaran komoditas hasil laut berikut:`,
      item.id ? `• Kode Produk: ${item.id}` : '',
      `• Produk: ${item.nama_lokal}${item.nama_inggris ? ` (${item.nama_inggris})` : ''}`,
      `• Kelompok: ${item.group_nama} (${item.group_kode || item.group_name})`,
      item.bentuk_tersedia.length > 0 ? `• Bentuk Olahan: ${item.bentuk_tersedia.join(', ')}` : '',
      item.kemasan ? `• Kemasan: ${item.kemasan}` : '',
      item.moq_teks ? `• MOQ Tercantum: ${item.moq_teks}` : '',
      `• Status Katalog: ${KETERSEDIAAN_META[item.ketersediaan].label}`,
      `Mohon informasi ketersediaan jadwal pasok dan penawaran harga terbarunya. Terima kasih.`,
    ].filter(Boolean);
    return buildAdminWhatsAppUrl(lines.join('\n'));
  };

  return (
    <div className="space-y-6" id="public-seafood-catalog-root">
      {/* Hero Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-950 via-emerald-900 to-emerald-800 text-white p-6 sm:p-8 shadow-lg border border-emerald-800">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="gold" size="sm">
                KATALOG MARITIM & PERIKANAN TERKURASI
              </Badge>
              <span className="text-[11px] font-mono text-emerald-200 bg-emerald-900/70 px-2.5 py-0.5 rounded-full border border-emerald-700">
                B2B • Horeka • Ekspor
              </span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-serif font-bold text-amber-300 leading-snug">
              Komoditas Hasil Laut Nusantara KOPSIM Mandiri
            </h2>
            <p className="text-xs sm:text-sm text-emerald-100/90 leading-relaxed">
              Setiap komoditas melalui kurasi mutu, verifikasi perizinan tangkap, dan standar penanganan rantai dingin (cold-chain) sebelum diterbitkan ke etalase kemitraan publik.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 shrink-0">
            <div className="p-3 rounded-2xl bg-emerald-950/55 border border-emerald-700/60">
              <span className="text-[10px] text-emerald-200 block uppercase tracking-wider font-mono">
                Kelompok Produk
              </span>
              <span className="text-lg font-bold text-white font-mono">
                {groupsSummary.length} Grup
              </span>
            </div>
            <div className="p-3 rounded-2xl bg-emerald-950/55 border border-emerald-700/60">
              <span className="text-[10px] text-emerald-200 block uppercase tracking-wider font-mono">
                Komoditas Terbit
              </span>
              <span className="text-lg font-bold text-amber-300 font-mono">
                {items.length} Item
              </span>
            </div>
            <div className="p-3 rounded-2xl bg-emerald-950/55 border border-emerald-700/60 col-span-2 sm:col-span-1">
              <span className="text-[10px] text-emerald-200 block uppercase tracking-wider font-mono">
                Siap Ekspor
              </span>
              <span className="text-lg font-bold text-emerald-300 font-mono">
                {items.filter((i) => i.label_ekspor).length} Item
              </span>
            </div>
          </div>
        </div>

        {isInternalMgmt && onOpenAdminCatalog && (
          <div className="mt-4 pt-4 border-t border-emerald-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-emerald-200">
              Mode Pengurus Aktif: Kurasi, lengkapi nama ilmiah, foto, dan terbitkan 55 item dari Panel Admin.
            </span>
            <Button variant="gold" size="sm" onClick={onOpenAdminCatalog}>
              Buka Kurasi Admin Katalog
            </Button>
          </div>
        )}
      </div>

      {/* Group Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSelectedGroupKode('ALL')}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all flex items-center gap-2 ${
            selectedGroupKode === 'ALL'
              ? 'bg-emerald-900 text-white border-emerald-900 shadow-xs'
              : 'bg-white text-stone-700 border-stone-200 hover:border-emerald-600'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Semua Kelompok</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-black/10">
            {items.length}
          </span>
        </button>

        {groupsSummary.map((g) => (
          <button
            key={g.kode}
            type="button"
            onClick={() => setSelectedGroupKode(g.kode)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all flex items-center gap-2 ${
              selectedGroupKode === g.kode
                ? 'bg-emerald-900 text-white border-emerald-900 shadow-xs'
                : 'bg-white text-stone-700 border-stone-200 hover:border-emerald-600'
            }`}
          >
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-800">
              {g.kode}
            </span>
            <span>{g.nama}</span>
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-black/10">
              {g.count}
            </span>
          </button>
        ))}
      </div>

      {/* Filter & View Bar */}
      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama Indonesia, nama Inggris, nama ilmiah, atau perairan asal..."
              className="w-full pl-10 pr-4 py-2 text-xs bg-stone-50 border border-stone-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-emerald-700"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={availabilityFilter}
              onChange={(e) => setAvailabilityFilter(e.target.value as CatalogAvailability | 'ALL')}
              aria-label="Filter Ketersediaan"
              className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-emerald-700"
            >
              <option value="ALL">Semua Ketersediaan</option>
              <option value="TERSEDIA">Tersedia</option>
              <option value="MUSIMAN">Musiman</option>
              <option value="PRA_PESAN">Pra-Pesan</option>
            </select>

            <button
              type="button"
              onClick={() => setExportOnly((prev) => !prev)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 ${
                exportOnly
                  ? 'bg-amber-500/15 text-amber-900 border-amber-500/60'
                  : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Label Ekspor</span>
            </button>

            <div className="inline-flex rounded-xl border border-stone-200 bg-stone-50 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('GRID')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 ${
                  viewMode === 'GRID'
                    ? 'bg-white text-emerald-900 shadow-2xs'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Kartu</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('TABLE')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 ${
                  viewMode === 'TABLE'
                    ? 'bg-white text-emerald-900 shadow-2xs'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>Tabel B2B</span>
              </button>
            </div>
          </div>
        </div>
      </Card>

      {/* Main Content */}
      {loading ? (
        <LoadingState
          message="Memuat Katalog Hasil Laut KOPSIM Mandiri..."
          subMessage="Mengambil daftar komoditas terkurasi dari tampilan publik resmi"
        />
      ) : errorMsg ? (
        <Card>
          <div className="p-6 text-center space-y-2">
            <p className="text-xs font-semibold text-rose-700">{errorMsg}</p>
            <p className="text-xs text-stone-500">
              Silakan muat ulang halaman atau hubungi Tim Niaga KOPSIM Mandiri via WhatsApp.
            </p>
          </div>
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <div className="p-8 text-center space-y-4 max-w-2xl mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-center mx-auto">
              <Anchor className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <Badge variant="gold" size="sm">
                TAHAP KURASI & VERIFIKASI MUTU
              </Badge>
              <h3 className="text-lg font-serif font-bold text-stone-900">
                Katalog Hasil Laut Sedang Disiapkan untuk Publikasi
              </h3>
              <p className="text-xs text-stone-600 leading-relaxed">
                {schemaMissing
                  ? 'View publik katalog (product_items_public & product_photos_public) belum diaktifkan pada basis data. Pengurus dapat menjalankan migrasi supabase/migrations/20261202000001_align_product_tables_and_sync_photos.sql di SQL Editor Supabase.'
                  : 'Tim Kurasi & Pengendalian Mutu KOPSIM Mandiri sedang melengkapi spesifikasi teknis, foto produk, serta verifikasi izin tangkap/ekspor untuk 55 komoditas hasil laut sebelum diterbitkan ke publik.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-left pt-2">
              {DEFAULT_CATALOG_GROUPS.map((g) => (
                <div
                  key={g.kode}
                  className="p-3 rounded-xl bg-stone-50 border border-stone-200/80 space-y-0.5"
                >
                  <span className="text-[10px] font-mono font-bold text-emerald-800">{g.kode}</span>
                  <div className="text-xs font-semibold text-stone-900">{g.nama}</div>
                </div>
              ))}
            </div>

            <div className="pt-3 flex flex-wrap items-center justify-center gap-3">
              <a
                href={buildAdminWhatsAppUrl(
                  "Assalamu'alaikum Tim Niaga KOPSIM Mandiri, saya ingin menanyakan daftar komoditas hasil laut & peluang kemitraan pasok."
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold shadow-xs transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Hubungi Tim Niaga via WhatsApp</span>
              </a>

              {isInternalMgmt && onOpenAdminCatalog && (
                <Button variant="gold" size="sm" onClick={onOpenAdminCatalog}>
                  Masuk Panel Kurasi Admin
                </Button>
              )}
            </div>
          </div>
        </Card>
      ) : filteredItems.length === 0 ? (
        <Card>
          <div className="p-8 text-center space-y-3">
            <Fish className="w-8 h-8 text-stone-400 mx-auto" />
            <p className="text-sm font-semibold text-stone-800">
              Tidak ada komoditas yang cocok dengan filter pencarian Anda.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSelectedGroupKode('ALL');
                setAvailabilityFilter('ALL');
                setExportOnly(false);
                setSearchQuery('');
              }}
            >
              Reset Semua Filter
            </Button>
          </div>
        </Card>
      ) : viewMode === 'GRID' ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {paginatedGridItems.map((item) => {
              const avail = KETERSEDIAAN_META[item.ketersediaan];
              const photoUrl = getPrimaryPhotoUrl(item);
              return (
                <div
                  key={item.slug}
                  className="bg-white rounded-2xl border border-stone-200/90 shadow-2xs hover:shadow-md hover:border-emerald-700/60 transition-all overflow-hidden flex flex-col justify-between group"
                >
                  <div>
                    <div
                      onClick={() => openDetailModal(item)}
                      className="relative aspect-16/10 bg-stone-100 overflow-hidden cursor-pointer"
                    >
                      <img
                        src={photoUrl}
                        alt={item.photos[0]?.alt_text || item.nama_lokal}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const imgEl = e.currentTarget as HTMLImageElement;
                          if (imgEl.dataset.fallbackApplied === '1') return;
                          imgEl.dataset.fallbackApplied = '1';
                          imgEl.src = getGroupFallbackImage(item.group_kode);
                        }}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-emerald-950/85 text-white text-[10px] font-mono font-bold">
                          {item.group_kode || item.group_name}
                        </span>
                        {item.id && (
                          <span className="px-2 py-0.5 rounded-md bg-stone-900/75 text-amber-200 text-[10px] font-mono">
                            {item.id}
                          </span>
                        )}
                        {item.label_ekspor && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500 text-emerald-950 text-[10px] font-bold flex items-center gap-1">
                            <Globe className="w-3 h-3" />
                            EKSPOR
                          </span>
                        )}
                      </div>
                      <div className="absolute top-3 right-3">
                        <Badge variant={avail.badgeVariant} size="sm">
                          {avail.label}
                        </Badge>
                      </div>
                      {item.photos.length > 0 && (
                        <div className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-stone-900/70 text-white text-[10px] font-mono flex items-center gap-1">
                          <ImageIcon className="w-3 h-3" />
                          <span>{item.photos.length}</span>
                        </div>
                      )}
                    </div>

                    <div className="p-4 space-y-2.5">
                      <div>
                        <span className="text-[10px] text-emerald-800 font-semibold uppercase tracking-wide block">
                          {item.group_nama}
                        </span>
                        <h3
                          onClick={() => openDetailModal(item)}
                          className="text-base font-bold text-stone-900 font-serif leading-snug cursor-pointer group-hover:text-emerald-800 transition-colors"
                        >
                          {item.nama_lokal}
                        </h3>
                        {(item.nama_inggris || item.nama_ilmiah) && (
                          <p className="text-[11px] text-stone-500">
                            {item.nama_inggris}
                            {item.nama_inggris && item.nama_ilmiah ? ' • ' : ''}
                            {item.nama_ilmiah && <span className="italic">{item.nama_ilmiah}</span>}
                          </p>
                        )}
                      </div>

                      {item.bentuk_tersedia.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {item.bentuk_tersedia.slice(0, 4).map((b) => (
                            <span
                              key={b}
                              className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-900 border border-emerald-200/80 text-[10px] font-medium"
                            >
                              {b}
                            </span>
                          ))}
                          {item.bentuk_tersedia.length > 4 && (
                            <span className="px-2 py-0.5 rounded-md bg-stone-100 text-stone-600 text-[10px]">
                              +{item.bentuk_tersedia.length - 4}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-100 space-y-1 text-[11px] text-stone-700">
                        <div className="flex justify-between gap-2">
                          <span className="text-stone-500">Ukuran:</span>
                          <span className="font-semibold text-right truncate">
                            {item.ukuran || 'Sesuai permintaan buyer'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-stone-500">Kemasan:</span>
                          <span className="font-semibold text-right truncate">
                            {item.kemasan || 'Master Carton / Styrofoam'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-stone-500">MOQ:</span>
                          <span className="font-semibold text-emerald-900 text-right truncate">
                            {item.moq_teks || 'Hubungi Tim Niaga'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="px-4 pb-4 pt-2 border-t border-stone-100 flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => openDetailModal(item)}
                    >
                      Detail & Foto
                    </Button>
                    <a
                      href={buildInquiryWhatsAppHref(item)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold shadow-xs transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Penawaran</span>
                    </a>
                  </div>
                </div>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-stone-500">
                Menampilkan {(currentPage - 1) * ITEMS_PER_PAGE + 1}–
                {Math.min(currentPage * ITEMS_PER_PAGE, filteredItems.length)} dari{' '}
                {filteredItems.length} komoditas
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  leftIcon={<ChevronLeft className="w-3.5 h-3.5" />}
                >
                  Sebelumnya
                </Button>
                <span className="px-3 text-xs font-mono font-bold text-stone-700">
                  {currentPage} / {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
                >
                  Berikutnya
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <Card title="Daftar Spesifikasi Komoditas B2B" subtitle="Tampilan ringkas seluruh komoditas hasil laut terbit">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-stone-600 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-2.5 px-3">Komoditas</th>
                  <th className="py-2.5 px-3">Kelompok</th>
                  <th className="py-2.5 px-3">Bentuk Tersedia</th>
                  <th className="py-2.5 px-3">Ukuran & Kemasan</th>
                  <th className="py-2.5 px-3">MOQ</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredItems.map((item) => {
                  const avail = KETERSEDIAAN_META[item.ketersediaan];
                  return (
                    <tr key={item.slug} className="hover:bg-stone-50/80">
                      <td className="py-3 px-3">
                        <div className="font-bold text-stone-900 flex items-center gap-1.5 flex-wrap">
                          {item.id && (
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-700 border border-stone-200">
                              {item.id}
                            </span>
                          )}
                          <span>{item.nama_lokal}</span>
                          {item.label_ekspor && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-bold">
                              EKSPOR
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-stone-500">
                          {item.nama_inggris}
                          {item.nama_ilmiah ? ` (${item.nama_ilmiah})` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <span className="font-mono text-[10px] font-bold text-emerald-900 bg-emerald-50 px-2 py-0.5 rounded">
                          {item.group_kode}
                        </span>
                      </td>
                      <td className="py-3 px-3 max-w-[200px]">
                        {item.bentuk_tersedia.length > 0 ? item.bentuk_tersedia.join(', ') : '—'}
                      </td>
                      <td className="py-3 px-3">
                        <div>{item.ukuran || '—'}</div>
                        <div className="text-[11px] text-stone-500">{item.kemasan || '—'}</div>
                      </td>
                      <td className="py-3 px-3 font-medium text-emerald-900">
                        {item.moq_teks || 'Hubungi Admin'}
                      </td>
                      <td className="py-3 px-3">
                        <Badge variant={avail.badgeVariant} size="sm">
                          {avail.label}
                        </Badge>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button variant="outline" size="sm" onClick={() => openDetailModal(item)}>
                            Detail
                          </Button>
                          <a
                            href={buildInquiryWhatsAppHref(item)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white text-[11px] font-semibold"
                          >
                            <MessageCircle className="w-3 h-3" />
                            <span>RFQ</span>
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Detail Modal */}
      <Modal
        isOpen={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        size="xl"
        title={
          selectedItem && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-serif">{selectedItem.nama_lokal}</span>
              <Badge variant={KETERSEDIAAN_META[selectedItem.ketersediaan].badgeVariant} size="sm">
                {KETERSEDIAAN_META[selectedItem.ketersediaan].label}
              </Badge>
              {selectedItem.label_ekspor && (
                <Badge variant="gold" size="sm">
                  Kualitas Ekspor
                </Badge>
              )}
            </div>
          )
        }
        subtitle={
          selectedItem &&
          `${selectedItem.id ? `[${selectedItem.id}] • ` : ''}${selectedItem.group_nama} (${selectedItem.group_kode || selectedItem.group_name})${
            selectedItem.nama_inggris ? ` • ${selectedItem.nama_inggris}` : ''
          }${selectedItem.nama_ilmiah ? ` • ${selectedItem.nama_ilmiah}` : ''}`
        }
        footer={
          selectedItem && (
            <>
              <Button variant="outline" size="sm" onClick={() => setSelectedItem(null)}>
                Tutup
              </Button>
              <a
                href={buildInquiryWhatsAppHref(selectedItem)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold shadow-xs transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Ajukan Permintaan Pasok (WhatsApp)</span>
              </a>
            </>
          )
        }
      >
        {selectedItem && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            {/* Gallery */}
            <div className="space-y-3">
              <div className="aspect-4/3 rounded-2xl overflow-hidden bg-stone-100 border border-stone-200 relative">
                {(() => {
                  const photos = selectedItem.photos;
                  const currentPhoto = photos[activePhotoIndex] || photos[0];
                  const imgSrc = currentPhoto
                    ? resolveCatalogPhotoUrl(currentPhoto.storage_path)
                    : getGroupFallbackImage(selectedItem.group_kode);
                  return (
                    <>
                      <img
                        src={imgSrc}
                        alt={currentPhoto?.alt_text || selectedItem.nama_lokal}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const imgEl = e.currentTarget as HTMLImageElement;
                          if (imgEl.dataset.fallbackApplied === '1') return;
                          imgEl.dataset.fallbackApplied = '1';
                          imgEl.src = getGroupFallbackImage(selectedItem.group_kode);
                        }}
                        className="w-full h-full object-cover"
                      />
                      {currentPhoto && (
                        <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-stone-900/75 text-white text-[10px] font-mono">
                          {currentPhoto.jenis}
                        </span>
                      )}
                    </>
                  );
                })()}
              </div>

              {selectedItem.photos.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {selectedItem.photos.map((ph, idx) => (
                    <button
                      key={`${ph.storage_path}-${idx}`}
                      type="button"
                      onClick={() => setActivePhotoIndex(idx)}
                      className={`w-16 h-16 rounded-xl overflow-hidden border-2 shrink-0 transition-all ${
                        idx === activePhotoIndex
                          ? 'border-emerald-800 ring-2 ring-emerald-600/30'
                          : 'border-stone-200 opacity-75 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={resolveCatalogPhotoUrl(ph.storage_path)}
                        alt={ph.alt_text || `${selectedItem.nama_lokal} ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}

              {selectedItem.deskripsi && (
                <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1">
                  <span className="font-bold text-stone-800 flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-emerald-800" />
                    <span>Deskripsi Komoditas</span>
                  </span>
                  <p className="text-stone-700 leading-relaxed whitespace-pre-line">
                    {selectedItem.deskripsi}
                  </p>
                </div>
              )}
            </div>

            {/* Technical Spec */}
            <div className="space-y-4">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500 block mb-1.5">
                  Bentuk Olahan Tersedia
                </span>
                {selectedItem.bentuk_tersedia.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedItem.bentuk_tersedia.map((b) => (
                      <span
                        key={b}
                        className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-950 border border-emerald-200 font-semibold"
                      >
                        {b}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-stone-500 italic">Disesuaikan dengan permintaan pesanan.</p>
                )}
              </div>

              <div className="rounded-2xl border border-stone-200 divide-y divide-stone-100 overflow-hidden">
                <div className="p-3 flex items-center justify-between gap-3 bg-white">
                  <span className="text-stone-500 flex items-center gap-1.5">
                    <Ruler className="w-3.5 h-3.5 text-emerald-800" />
                    <span>Ukuran / Size</span>
                  </span>
                  <span className="font-semibold text-stone-900 text-right">
                    {selectedItem.ukuran || 'Hubungi Tim Niaga'}
                  </span>
                </div>
                <div className="p-3 flex items-center justify-between gap-3 bg-stone-50/50">
                  <span className="text-stone-500 flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-emerald-800" />
                    <span>Kemasan Standar</span>
                  </span>
                  <span className="font-semibold text-stone-900 text-right">
                    {selectedItem.kemasan || 'Master Carton / Cold-Chain Box'}
                  </span>
                </div>
                <div className="p-3 flex items-center justify-between gap-3 bg-white">
                  <span className="text-stone-500 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-800" />
                    <span>Minimum Order (MOQ)</span>
                  </span>
                  <span className="font-bold text-emerald-900 text-right">
                    {selectedItem.moq_teks || 'Menyesuaikan rute pengiriman'}
                  </span>
                </div>
                <div className="p-3 flex items-center justify-between gap-3 bg-stone-50/50">
                  <span className="text-stone-500 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-emerald-800" />
                    <span>Musim Panen / Tangkap</span>
                  </span>
                  <span className="font-semibold text-stone-900 text-right">
                    {selectedItem.musim_teks || 'Sepanjang tahun / musiman'}
                  </span>
                </div>
                <div className="p-3 flex items-center justify-between gap-3 bg-white">
                  <span className="text-stone-500 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-emerald-800" />
                    <span>Perairan Asal</span>
                  </span>
                  <span className="font-semibold text-stone-900 text-right">
                    {selectedItem.perairan_asal || 'Perairan Indonesia Timur & Maluku'}
                  </span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-emerald-50/80 border border-emerald-200 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-800 shrink-0 mt-0.5" />
                <div className="text-[11px] text-emerald-950 leading-relaxed">
                  <strong>Jaminan Mutu KOPSIM Mandiri:</strong> Pengiriman mengikuti standar rantai dingin, penyortiran grade ketat, serta dukungan dokumen perizinan niaga resmi.
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
