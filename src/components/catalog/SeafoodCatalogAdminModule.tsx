import React, { useEffect, useMemo, useState } from 'react';
import {
  Fish,
  Search,
  Plus,
  Edit3,
  Eye,
  EyeOff,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Image as ImageIcon,
  Upload,
  Trash2,
  Layers,
  Database,
  RefreshCw,
} from 'lucide-react';
import { Card } from '../common/Card';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { Modal } from '../common/Modal';
import { LoadingState } from '../common/LoadingState';
import {
  CATALOG_PHOTO_BUCKET,
  CatalogAvailability,
  CatalogGroup,
  CatalogItem,
  CatalogPhoto,
  CatalogPhotoType,
  DEFAULT_BENTUK_TERSEDIA_OPTIONS,
  KETERSEDIAAN_META,
} from '../../types/seafoodCatalog';
import {
  generateNextItemId,
  resolveCatalogPhotoUrl,
  seafoodCatalogService,
  slugifyCatalogName,
} from '../../services/seafoodCatalogService';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';

type EditorTab = 'PROFIL' | 'INTERNAL' | 'FOTO';

interface FormState {
  id: string;
  isNew: boolean;
  slug: string;
  group_name: string;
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
  prioritas: number;
  cek_izin: boolean;
  catatan_internal: string;
  diterbitkan: boolean;
}

const EMPTY_FORM = (defaultId: string, defaultGroupName: string, nextUrutan: number): FormState => ({
  id: defaultId,
  isNew: true,
  slug: '',
  group_name: defaultGroupName,
  nama_lokal: '',
  nama_inggris: '',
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
  urutan: nextUrutan,
  prioritas: 1,
  cek_izin: false,
  catatan_internal: '',
  diterbitkan: false,
});

export const SeafoodCatalogAdminModule: React.FC = () => {
  const { role } = useAuth();
  const { showToast } = useNotification();
  const isAdmin = role === 'ADMIN';

  const [groups, setGroups] = useState<CatalogGroup[]>([]);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [schemaMissing, setSchemaMissing] = useState<boolean>(false);
  const [dataSource, setDataSource] = useState<'SUPABASE' | 'LOCAL'>('SUPABASE');

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [publishFilter, setPublishFilter] = useState<'ALL' | 'PUBLISHED' | 'DRAFT'>('ALL');
  const [izinFilter, setIzinFilter] = useState<
    'ALL' | 'HAS_PHOTO' | 'NO_PHOTO' | 'CEK_IZIN' | 'HAS_NOTES'
  >('ALL');
  const [priorityFilter, setPriorityFilter] = useState<string>('ALL');

  // Editor Modal
  const [editorOpen, setEditorOpen] = useState<boolean>(false);
  const [editorTab, setEditorTab] = useState<EditorTab>('PROFIL');
  const [editingItem, setEditingItem] = useState<CatalogItem | null>(null);
  const [form, setForm] = useState<FormState>(() => EMPTY_FORM('P0101001', 'TPB', 1));
  const [customBentuk, setCustomBentuk] = useState<string>('');
  const [complianceConfirmed, setComplianceConfirmed] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [syncingBucket, setSyncingBucket] = useState<boolean>(false);

  // Photo upload form inside modal
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoJenis, setPhotoJenis] = useState<CatalogPhotoType>('UTAMA');
  const [photoAlt, setPhotoAlt] = useState<string>('');
  const [photoUrutan, setPhotoUrutan] = useState<number>(1);
  const [uploadingPhoto, setUploadingPhoto] = useState<boolean>(false);
  const [brokenPhotoIds, setBrokenPhotoIds] = useState<Record<string, boolean>>({});

  // Group Manager Modal
  const [groupModalOpen, setGroupModalOpen] = useState<boolean>(false);
  const [savingGroupId, setSavingGroupId] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await seafoodCatalogService.getAdminCatalogData();
      setGroups(res.groups);
      setItems(res.items);
      setDataSource(res.source);
      setSchemaMissing(Boolean(res.schemaMissing));
    } catch (err: any) {
      showToast(err?.message || 'Gagal memuat data katalog hasil laut.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const stats = useMemo(() => {
    const published = items.filter((i) => i.diterbitkan).length;
    const cekIzin = items.filter((i) => i.cek_izin).length;
    const withPhotos = items.filter((i) => (i.photos?.length || 0) > 0).length;
    const withNotes = items.filter((i) => Boolean(i.catatan_internal.trim())).length;
    return {
      total: items.length,
      published,
      draft: items.length - published,
      cekIzin,
      withPhotos,
      withNotes,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const itemGroupCode = (item.group_kode || item.group_name || '').toUpperCase();
      if (groupFilter !== 'ALL' && itemGroupCode !== groupFilter.toUpperCase()) return false;
      if (publishFilter === 'PUBLISHED' && !item.diterbitkan) return false;
      if (publishFilter === 'DRAFT' && item.diterbitkan) return false;
      if (izinFilter === 'HAS_PHOTO' && (item.photos?.length || 0) === 0) return false;
      if (izinFilter === 'NO_PHOTO' && (item.photos?.length || 0) > 0) return false;
      if (izinFilter === 'CEK_IZIN' && !item.cek_izin) return false;
      if (izinFilter === 'HAS_NOTES' && !item.catatan_internal.trim()) return false;
      if (priorityFilter !== 'ALL' && String(item.prioritas) !== priorityFilter) return false;
      if (q) {
        const hay = [
          item.id,
          item.nama_lokal,
          item.nama_inggris,
          item.nama_ilmiah,
          item.slug,
          item.catatan_internal,
          item.perairan_asal,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, searchQuery, groupFilter, publishFilter, izinFilter, priorityFilter]);

  const openCreateModal = () => {
    const defaultGrp = groups[0];
    const defaultGroupName = defaultGrp?.kode || defaultGrp?.nama || 'TPB';
    const nextId = generateNextItemId(defaultGrp?.id || 'P0101', items);
    const nextUrutan = items.reduce((max, it) => Math.max(max, it.urutan), 0) + 1;
    setEditingItem(null);
    setForm(EMPTY_FORM(nextId, defaultGroupName, nextUrutan));
    setComplianceConfirmed(false);
    setBrokenPhotoIds({});
    setEditorTab('PROFIL');
    setEditorOpen(true);
  };

  const openEditModal = (item: CatalogItem, initialTab: EditorTab = 'PROFIL') => {
    setEditingItem(item);
    setForm({
      id: item.id,
      isNew: false,
      slug: item.slug,
      group_name: item.group_kode || item.group_name,
      nama_lokal: item.nama_lokal,
      nama_inggris: item.nama_inggris,
      nama_ilmiah: item.nama_ilmiah,
      deskripsi: item.deskripsi,
      bentuk_tersedia: [...item.bentuk_tersedia],
      ketersediaan: item.ketersediaan,
      ukuran: item.ukuran,
      kemasan: item.kemasan,
      moq_teks: item.moq_teks,
      musim_teks: item.musim_teks,
      perairan_asal: item.perairan_asal,
      label_ekspor: item.label_ekspor,
      urutan: item.urutan,
      prioritas: Number(item.prioritas) || 1,
      cek_izin: item.cek_izin,
      catatan_internal: item.catatan_internal,
      diterbitkan: item.diterbitkan,
    });
    setComplianceConfirmed(item.diterbitkan && item.cek_izin);
    setPhotoFile(null);
    setPhotoAlt(item.nama_lokal);
    setPhotoUrutan((item.photos?.length || 0) + 1);
    setBrokenPhotoIds({});
    setEditorTab(initialTab);
    setEditorOpen(true);
  };

  const toggleBentuk = (label: string) => {
    setForm((prev) => {
      const exists = prev.bentuk_tersedia.includes(label);
      return {
        ...prev,
        bentuk_tersedia: exists
          ? prev.bentuk_tersedia.filter((b) => b !== label)
          : [...prev.bentuk_tersedia, label],
      };
    });
  };

  const addCustomBentuk = () => {
    const clean = customBentuk.trim();
    if (!clean) return;
    if (!form.bentuk_tersedia.includes(clean)) {
      setForm((prev) => ({ ...prev, bentuk_tersedia: [...prev.bentuk_tersedia, clean] }));
    }
    setCustomBentuk('');
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    try {
      const res = await seafoodCatalogService.saveCatalogItem(
        {
          id: form.id,
          isNew: form.isNew,
          slug: form.slug,
          group_name: form.group_name,
          nama_lokal: form.nama_lokal,
          nama_inggris: form.nama_inggris,
          nama_ilmiah: form.nama_ilmiah,
          deskripsi: form.deskripsi,
          bentuk_tersedia: form.bentuk_tersedia,
          ketersediaan: form.ketersediaan,
          ukuran: form.ukuran,
          kemasan: form.kemasan,
          moq_teks: form.moq_teks,
          musim_teks: form.musim_teks,
          perairan_asal: form.perairan_asal,
          label_ekspor: form.label_ekspor,
          urutan: form.urutan,
          prioritas: form.prioritas,
          cek_izin: form.cek_izin,
          catatan_internal: form.catatan_internal,
          diterbitkan: form.diterbitkan,
        },
        complianceConfirmed
      );
      if (!res.success) {
        showToast(res.error || 'Gagal menyimpan item.', 'error');
        return;
      }
      showToast(
        `Komoditas [${form.id.toUpperCase()}] "${form.nama_lokal}" berhasil disimpan${
          form.diterbitkan ? ' dan diterbitkan' : ' sebagai draft'
        }.`,
        'success'
      );
      await loadData();
      if (form.isNew && res.data) {
        setEditingItem({ ...res.data, photos: [] });
        setForm((prev) => ({
          ...prev,
          id: res.data!.id,
          isNew: false,
          slug: res.data!.slug,
        }));
      } else {
        setEditorOpen(false);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleQuickTogglePublish = async (item: CatalogItem) => {
    if (!isAdmin) return;
    if (!item.diterbitkan && item.cek_izin) {
      openEditModal(item, 'INTERNAL');
      showToast(
        `"${item.nama_lokal}" bertanda Cek Izin. Verifikasi izin pada tab Kurasi Internal sebelum menerbitkan.`,
        'warning'
      );
      return;
    }

    const nextPublish = !item.diterbitkan;
    const res = await seafoodCatalogService.setPublishStatus(item, nextPublish, false);
    if (!res.success) {
      showToast(res.error || 'Gagal mengubah status terbit.', 'error');
      return;
    }
    showToast(
      `"${item.nama_lokal}" ${nextPublish ? 'diterbitkan ke katalog publik' : 'ditarik ke draft'}.`,
      'success'
    );
    await loadData();
  };

  const handleSyncBucketPhotos = async () => {
    if (!isAdmin) return;
    setSyncingBucket(true);
    try {
      const res = await seafoodCatalogService.syncPhotosFromBucket();
      if (!res.success) {
        showToast(
          `Gagal sinkronisasi foto bucket '${CATALOG_PHOTO_BUCKET}': ${res.error || 'Pastikan migrasi RPC sudah dijalankan.'}`,
          'error'
        );
        return;
      }
      const unmatchedMsg =
        res.unmatched_count > 0
          ? ` (${res.unmatched_count} file belum cocok ID 8 digit: ${res.unmatched_files.slice(0, 3).join(', ')})`
          : '';
      showToast(
        `Sinkronisasi bucket selesai: ${res.synced_count} foto baru ditautkan, ${res.already_linked_count} sudah tertaut dari ${res.total_bucket_files} file.${unmatchedMsg}`,
        res.unmatched_count > 0 ? 'warning' : 'success'
      );
      await loadData();
    } finally {
      setSyncingBucket(false);
    }
  };

  const handleUploadPhoto = async () => {
    if (!isAdmin || !form.id || !photoFile) return;
    setUploadingPhoto(true);
    try {
      const res = await seafoodCatalogService.uploadCatalogPhoto(
        form.id,
        form.nama_lokal || form.id,
        photoFile,
        photoJenis,
        photoAlt || form.nama_lokal,
        photoUrutan
      );
      if (!res.success || !res.data) {
        showToast(res.error || 'Gagal mengunggah foto.', 'error');
        return;
      }
      showToast('Foto komoditas berhasil diunggah ke root bucket.', 'success');
      setPhotoFile(null);
      setPhotoUrutan((prev) => prev + 1);
      await loadData();
      setEditingItem((prev) =>
        prev
          ? { ...prev, photos: [...(prev.photos || []), res.data!] }
          : prev
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleDeletePhoto = async (photo: CatalogPhoto) => {
    if (!isAdmin) return;
    const res = await seafoodCatalogService.deleteCatalogPhoto(photo);
    if (!res.success) {
      showToast(res.error || 'Gagal menghapus foto.', 'error');
      return;
    }
    showToast('Foto dihapus.', 'info');
    await loadData();
    setEditingItem((prev) =>
      prev
        ? { ...prev, photos: (prev.photos || []).filter((p) => p.id !== photo.id) }
        : prev
    );
  };

  const handleSaveGroup = async (grp: CatalogGroup) => {
    if (!isAdmin) return;
    setSavingGroupId(grp.id);
    try {
      const res = await seafoodCatalogService.updateCatalogGroup(grp);
      if (!res.success) {
        showToast(res.error || 'Gagal memperbarui kelompok.', 'error');
        return;
      }
      showToast(`Kelompok ${grp.kode} diperbarui.`, 'success');
      await loadData();
    } finally {
      setSavingGroupId(null);
    }
  };

  if (loading) {
    return (
      <LoadingState
        message="Memuat Panel Kurasi Katalog Hasil Laut..."
        subMessage="Menghubungkan data kelompok, item kurasi, catatan izin, dan galeri foto"
      />
    );
  }

  return (
    <div className="space-y-6" id="seafood-catalog-admin-root">
      {schemaMissing && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-3">
          <Database className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="font-bold">Tabel / View Katalog Hasil Laut Belum Tersinkron di Supabase</h4>
            <p className="leading-relaxed">
              Jalankan file migrasi{' '}
              <code className="px-1.5 py-0.5 rounded bg-amber-100 font-mono">
                supabase/migrations/20261202000001_align_product_tables_and_sync_photos.sql
              </code>{' '}
              di SQL Editor Supabase / HeidiSQL untuk menyelaraskan tabel{' '}
              <code className="font-mono">product_group</code>,{' '}
              <code className="font-mono">product_items</code>,{' '}
              <code className="font-mono">product_photos</code>, view publik aman, serta sinkronisasi otomatis foto dari bucket{' '}
              <code className="font-mono">{CATALOG_PHOTO_BUCKET}</code>.
            </p>
          </div>
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-4 rounded-2xl bg-white border border-stone-200 shadow-2xs">
          <span className="text-[11px] text-stone-500 block">Total Komoditas</span>
          <span className="text-2xl font-bold font-mono text-stone-900">{stats.total}</span>
          <span className="text-[10px] text-stone-400 block mt-0.5">Sumber: {dataSource}</span>
        </div>
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200">
          <span className="text-[11px] text-emerald-800 block">Sudah Terbit (Publik)</span>
          <span className="text-2xl font-bold font-mono text-emerald-950">{stats.published}</span>
          <span className="text-[10px] text-emerald-700 block mt-0.5">Tayang di View Publik</span>
        </div>
        <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200">
          <span className="text-[11px] text-stone-600 block">Draft Kurasi Internal</span>
          <span className="text-2xl font-bold font-mono text-stone-800">{stats.draft}</span>
          <span className="text-[10px] text-stone-500 block mt-0.5">Tersembunyi dari publik</span>
        </div>
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200">
          <span className="text-[11px] text-rose-800 block">Wajib Cek Izin</span>
          <span className="text-2xl font-bold font-mono text-rose-900">{stats.cekIzin}</span>
          <span className="text-[10px] text-rose-700 block mt-0.5">Perlu verifikasi regulasi</span>
        </div>
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 col-span-2 lg:col-span-1">
          <span className="text-[11px] text-amber-800 block">Sudah Ada Foto</span>
          <span className="text-2xl font-bold font-mono text-amber-950">{stats.withPhotos}</span>
          <span className="text-[10px] text-amber-700 block mt-0.5">
            {stats.withNotes} item punya catatan kurasi
          </span>
        </div>
      </div>

      {/* Controls & Filters */}
      <Card
        title="Daftar Kerja Kurasi 55 Komoditas Hasil Laut"
        subtitle="Lengkapi nama ilmiah, deskripsi, bentuk olahan, foto, serta verifikasi cek izin sebelum menerbitkan ke etalase publik"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={loadData}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            >
              Muat Ulang
            </Button>
            {isAdmin && (
              <Button
                variant="outline"
                size="sm"
                disabled={syncingBucket}
                onClick={handleSyncBucketPhotos}
                leftIcon={<ImageIcon className="w-3.5 h-3.5" />}
              >
                {syncingBucket ? 'Menyinkronkan...' : 'Sinkronkan Foto Bucket'}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setGroupModalOpen(true)}
              leftIcon={<Layers className="w-3.5 h-3.5" />}
            >
              5 Kelompok
            </Button>
            {isAdmin && (
              <Button
                variant="primary"
                size="sm"
                onClick={openCreateModal}
                leftIcon={<Plus className="w-3.5 h-3.5" />}
              >
                Tambah Komoditas
              </Button>
            )}
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama lokal, Inggris, ilmiah, catatan..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-xl"
            >
              <option value="ALL">Semua Kelompok ({groups.length})</option>
              {groups.map((g) => (
                <option key={g.id} value={g.kode}>
                  {g.kode} — {g.nama}
                </option>
              ))}
            </select>

            <select
              value={publishFilter}
              onChange={(e) => setPublishFilter(e.target.value as 'ALL' | 'PUBLISHED' | 'DRAFT')}
              className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-xl"
            >
              <option value="ALL">Status: Semua</option>
              <option value="DRAFT">Draft (Belum Terbit)</option>
              <option value="PUBLISHED">Sudah Terbit</option>
            </select>

            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-xl"
            >
              <option value="ALL">Prioritas: Semua</option>
              <option value="1">Prioritas 1</option>
              <option value="2">Prioritas 2</option>
              <option value="3">Prioritas 3</option>
              <option value="4">Prioritas 4</option>
              <option value="5">Prioritas 5</option>
            </select>

            <select
              value={izinFilter}
              onChange={(e) =>
                setIzinFilter(
                  e.target.value as 'ALL' | 'HAS_PHOTO' | 'NO_PHOTO' | 'CEK_IZIN' | 'HAS_NOTES'
                )
              }
              className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-xl"
            >
              <option value="ALL">Kurasi & Foto: Semua</option>
              <option value="HAS_PHOTO">Tayang Publik / Ada Foto ({stats.withPhotos})</option>
              <option value="NO_PHOTO">Belum Ada Foto ({stats.total - stats.withPhotos})</option>
              <option value="CEK_IZIN">Wajib Cek Izin ({stats.cekIzin})</option>
              <option value="HAS_NOTES">Ada Catatan Internal ({stats.withNotes})</option>
            </select>
          </div>

          {/* Curation Table */}
          <div className="overflow-x-auto border border-stone-200 rounded-2xl">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-stone-600 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-2.5 px-3">ID & No</th>
                  <th className="py-2.5 px-3">Komoditas & Taksonomi</th>
                  <th className="py-2.5 px-3">Kelompok</th>
                  <th className="py-2.5 px-3">Prioritas & Ketersediaan</th>
                  <th className="py-2.5 px-3">Cek Izin & Catatan Internal</th>
                  <th className="py-2.5 px-3 text-center">Foto</th>
                  <th className="py-2.5 px-3 text-center">Terbit</th>
                  <th className="py-2.5 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 bg-white">
                {filteredItems.map((item) => {
                  const avail = KETERSEDIAAN_META[item.ketersediaan];
                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-stone-50/90 ${
                        item.cek_izin ? 'bg-rose-50/30' : ''
                      }`}
                    >
                      <td className="py-3 px-3 font-mono whitespace-nowrap">
                        <div className="text-[11px] font-bold text-emerald-900">{item.id}</div>
                        <div className="text-[10px] text-stone-400">#{item.urutan}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-stone-900">{item.nama_lokal}</div>
                        <div className="text-[11px] text-stone-500">
                          {item.nama_inggris || (
                            <span className="text-amber-700 italic">Nama Inggris kosong</span>
                          )}
                          {item.nama_ilmiah ? (
                            <span className="italic"> • {item.nama_ilmiah}</span>
                          ) : (
                            <span className="text-stone-400"> • Nama ilmiah belum diisi</span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-stone-400">/{item.slug}</div>
                      </td>
                      <td className="py-3 px-3">
                        <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-900 border border-emerald-200">
                          {item.group_kode || item.group_name}
                        </span>
                      </td>
                      <td className="py-3 px-3 space-y-1">
                        <div className="flex items-center gap-1">
                          <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-700 font-mono text-[10px] font-bold">
                            P:{item.prioritas || '-'}
                          </span>
                          {item.label_ekspor && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                              EKSPOR
                            </span>
                          )}
                        </div>
                        <div>
                          <Badge variant={avail.badgeVariant} size="sm">
                            {avail.label}
                          </Badge>
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-[260px]">
                        {item.cek_izin && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-900 text-[10px] font-bold mb-1">
                            <ShieldAlert className="w-3 h-3" />
                            <span>CEK IZIN / REGULASI</span>
                          </div>
                        )}
                        {item.catatan_internal ? (
                          <p className="text-[11px] text-stone-700 leading-snug">
                            {item.catatan_internal}
                          </p>
                        ) : (
                          <span className="text-[11px] text-stone-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => openEditModal(item, 'FOTO')}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-mono border ${
                            (item.photos?.length || 0) > 0
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-stone-50 text-stone-500 border-stone-200'
                          }`}
                        >
                          <ImageIcon className="w-3 h-3" />
                          <span>{item.photos?.length || 0}</span>
                        </button>
                      </td>
                      <td className="py-3 px-3 text-center">
                        {item.diterbitkan ? (
                          <Badge variant="success" size="sm">
                            Terbit
                          </Badge>
                        ) : (
                          <Badge variant="neutral" size="sm">
                            Draft
                          </Badge>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openEditModal(item, 'PROFIL')}
                            leftIcon={<Edit3 className="w-3 h-3" />}
                          >
                            {isAdmin ? 'Kurasi' : 'Lihat'}
                          </Button>
                          {isAdmin && (
                            <Button
                              variant={item.diterbitkan ? 'outline' : 'primary'}
                              size="sm"
                              onClick={() => handleQuickTogglePublish(item)}
                              leftIcon={
                                item.diterbitkan ? (
                                  <EyeOff className="w-3 h-3" />
                                ) : (
                                  <Eye className="w-3 h-3" />
                                )
                              }
                            >
                              {item.diterbitkan ? 'Tarik' : 'Terbitkan'}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {filteredItems.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-stone-500">
                      Tidak ada item yang cocok dengan filter kurasi saat ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </Card>

      {/* Item Curation Modal */}
      <Modal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        size="xl"
        title={
          !form.isNew
            ? `Kurasi Komoditas [${form.id}]: ${form.nama_lokal}`
            : 'Tambah Komoditas Hasil Laut'
        }
        subtitle={
          !form.isNew
            ? `ID PK: ${form.id} • Slug URL: /${form.slug || slugifyCatalogName(form.nama_lokal)}`
            : 'ID 8 karakter (contoh: P0102004) menjadi kunci utama & penghubung foto bucket.'
        }
      >
        <div className="space-y-5 text-xs">
          {/* Sub Tabs */}
          <div className="flex flex-wrap gap-1.5 p-1 bg-stone-100 rounded-xl border border-stone-200">
            <button
              type="button"
              onClick={() => setEditorTab('PROFIL')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-all ${
                editorTab === 'PROFIL' ? 'bg-white text-emerald-950 shadow-2xs' : 'text-stone-600'
              }`}
            >
              1. Profil Publik & Spesifikasi
            </button>
            <button
              type="button"
              onClick={() => setEditorTab('INTERNAL')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-all flex items-center gap-1.5 ${
                editorTab === 'INTERNAL' ? 'bg-white text-emerald-950 shadow-2xs' : 'text-stone-600'
              }`}
            >
              <span>2. Kurasi Internal & Terbit</span>
              {form.cek_izin && <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />}
            </button>
            <button
              type="button"
              onClick={() => setEditorTab('FOTO')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-all flex items-center gap-1.5 ${
                editorTab === 'FOTO' ? 'bg-white text-emerald-950 shadow-2xs' : 'text-stone-600'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>3. Galeri Foto ({editingItem?.photos?.length || 0})</span>
            </button>
          </div>

          {editorTab !== 'FOTO' ? (
            <form onSubmit={handleSaveItem} className="space-y-4">
              {editorTab === 'PROFIL' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-stone-700 mb-1">
                        ID Produk (8 Digit PK) *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={8}
                        disabled={!isAdmin || !form.isNew}
                        value={form.id}
                        onChange={(e) =>
                          setForm({ ...form, id: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })
                        }
                        placeholder="P0102004"
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg font-mono uppercase disabled:bg-stone-100 disabled:text-stone-600"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-stone-700 mb-1">
                        Kelompok Komoditas *
                      </label>
                      <select
                        value={form.group_name}
                        disabled={!isAdmin}
                        onChange={(e) => {
                          const nextGroupName = e.target.value;
                          const matched = groups.find(
                            (g) => g.kode === nextGroupName || g.nama === nextGroupName
                          );
                          setForm((prev) => ({
                            ...prev,
                            group_name: nextGroupName,
                            id: prev.isNew && matched ? generateNextItemId(matched.id, items) : prev.id,
                          }));
                        }}
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg"
                      >
                        {groups.map((g) => (
                          <option key={g.id} value={g.kode}>
                            {g.kode} — {g.nama}
                          </option>
                        ))}
                        {form.group_name &&
                          !groups.some((g) => g.kode === form.group_name) && (
                            <option value={form.group_name}>{form.group_name}</option>
                          )}
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-stone-700 mb-1">
                        Ketersediaan Publik
                      </label>
                      <select
                        value={form.ketersediaan}
                        disabled={!isAdmin}
                        onChange={(e) =>
                          setForm({ ...form, ketersediaan: e.target.value as CatalogAvailability })
                        }
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg"
                      >
                        <option value="TERSEDIA">TERSEDIA — Siap Pasok Reguler</option>
                        <option value="MUSIMAN">MUSIMAN — Mengikuti Musim</option>
                        <option value="PRA_PESAN">PRA_PESAN — Berdasarkan Kontrak/PO</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-stone-700 mb-1">
                        Nama Lokal (Wajib) *
                      </label>
                      <input
                        type="text"
                        required
                        disabled={!isAdmin}
                        value={form.nama_lokal}
                        onChange={(e) => setForm({ ...form, nama_lokal: e.target.value })}
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-stone-700 mb-1">Nama Inggris</label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={form.nama_inggris}
                        onChange={(e) => setForm({ ...form, nama_inggris: e.target.value })}
                        placeholder="Contoh: Yellowfin Tuna"
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-stone-700 mb-1">Nama Ilmiah</label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={form.nama_ilmiah}
                        onChange={(e) => setForm({ ...form, nama_ilmiah: e.target.value })}
                        placeholder="Contoh: Thunnus albacares"
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg italic"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">
                      Bentuk Tersedia (Multi-pilih)
                    </label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {DEFAULT_BENTUK_TERSEDIA_OPTIONS.map((opt) => {
                        const active = form.bentuk_tersedia.includes(opt);
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={!isAdmin}
                            onClick={() => toggleBentuk(opt)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-all ${
                              active
                                ? 'bg-emerald-800 text-white border-emerald-800'
                                : 'bg-stone-50 text-stone-700 border-stone-200 hover:border-emerald-600'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                    {isAdmin && (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={customBentuk}
                          onChange={(e) => setCustomBentuk(e.target.value)}
                          placeholder="Tambah bentuk lain (misal: Blok Beku, Sashimi Cut)..."
                          className="flex-1 px-3 py-1.5 bg-stone-50 border border-stone-300 rounded-lg"
                        />
                        <Button type="button" variant="outline" size="sm" onClick={addCustomBentuk}>
                          Tambah Tag
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-stone-700 mb-1">
                        Ukuran / Size Grading
                      </label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={form.ukuran}
                        onChange={(e) => setForm({ ...form, ukuran: e.target.value })}
                        placeholder="Misal: 300–500 gr/ekor atau Loin 3–5 kg"
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-stone-700 mb-1">Kemasan</label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={form.kemasan}
                        onChange={(e) => setForm({ ...form, kemasan: e.target.value })}
                        placeholder="Misal: Vacuum Pack + Master Carton 20kg"
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-stone-700 mb-1">
                        MOQ (Minimum Order)
                      </label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={form.moq_teks}
                        onChange={(e) => setForm({ ...form, moq_teks: e.target.value })}
                        placeholder="Misal: Minimal 100 Kg / 1 Pallet"
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-stone-700 mb-1">Musim Tangkap</label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={form.musim_teks}
                        onChange={(e) => setForm({ ...form, musim_teks: e.target.value })}
                        placeholder="Misal: Sepanjang tahun (puncak Okt–Mar)"
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-stone-700 mb-1">Perairan Asal</label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={form.perairan_asal}
                        onChange={(e) => setForm({ ...form, perairan_asal: e.target.value })}
                        placeholder="Misal: Laut Banda, Seram & Ambon"
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-semibold text-stone-700 mb-1">Urutan Tampil</label>
                        <input
                          type="number"
                          disabled={!isAdmin}
                          value={form.urutan}
                          onChange={(e) => setForm({ ...form, urutan: Number(e.target.value) })}
                          className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg font-mono"
                        />
                      </div>
                      <div className="flex items-end pb-1">
                        <label className="flex items-center gap-2 cursor-pointer p-2 rounded-lg bg-amber-50 border border-amber-200 w-full">
                          <input
                            type="checkbox"
                            disabled={!isAdmin}
                            checked={form.label_ekspor}
                            onChange={(e) => setForm({ ...form, label_ekspor: e.target.checked })}
                          />
                          <span className="font-semibold text-amber-950">Label Ekspor</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">
                      Deskripsi Komoditas (Tampil ke Publik)
                    </label>
                    <textarea
                      rows={3}
                      disabled={!isAdmin}
                      value={form.deskripsi}
                      onChange={(e) => setForm({ ...form, deskripsi: e.target.value })}
                      placeholder="Jelaskan mutu, metode pembekuan (ABF/IQF), sertifikasi, atau kesesuaian pasar..."
                      className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg resize-none"
                    />
                  </div>
                </div>
              )}

              {editorTab === 'INTERNAL' && (
                <div className="space-y-4">
                  <div className="p-3 rounded-xl bg-stone-100 border border-stone-200 text-[11px] text-stone-700">
                    Seluruh kolom pada tab ini (<strong>prioritas</strong>, <strong>cek_izin</strong>,{' '}
                    <strong>catatan_internal</strong>) bersifat rahasia internal dan{' '}
                    <strong>tidak pernah dimasukkan</strong> ke view publik{' '}
                    <code className="font-mono">product_items_public</code>.
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-stone-700 mb-1">
                        Prioritas Kurasi (Integer 1–5, Internal)
                      </label>
                      <select
                        value={form.prioritas}
                        disabled={!isAdmin}
                        onChange={(e) => setForm({ ...form, prioritas: Number(e.target.value) || 1 })}
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg"
                      >
                        <option value={1}>1 — Utama / Pelagis Besar</option>
                        <option value={2}>2 — Ikan Karang & Premium</option>
                        <option value={3}>3 — Pelagis Kecil & Ekonomis</option>
                        <option value={4}>4 — Seafood Non-Ikan Ekspor</option>
                        <option value={5}>5 — Hasil Laut Tambahan</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-stone-700 mb-1">
                        Slug URL (Otomatis Unik)
                      </label>
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={form.slug}
                        onChange={(e) => setForm({ ...form, slug: e.target.value })}
                        placeholder={slugifyCatalogName(form.nama_lokal)}
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg font-mono"
                      />
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200 space-y-2">
                    <label className="flex items-center gap-2.5 cursor-pointer font-bold text-rose-950">
                      <input
                        type="checkbox"
                        disabled={!isAdmin}
                        checked={form.cek_izin}
                        onChange={(e) => {
                          setForm({ ...form, cek_izin: e.target.checked });
                          if (!e.target.checked) setComplianceConfirmed(false);
                        }}
                      />
                      <span>Tandai Perlu Cek Izin / Regulasi Penangkapan & Ekspor</span>
                    </label>
                    <p className="text-[11px] text-rose-800">
                      Aktifkan untuk spesies yang dibatasi ukuran minimumnya, masuk kuota ekspor/CITES, atau berstatus dilindungi (contoh: Ikan Napoleon, Kakatua, Teripang, Lobster).
                    </p>
                  </div>

                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">
                      Catatan Internal Tim Kurasi
                    </label>
                    <textarea
                      rows={3}
                      disabled={!isAdmin}
                      value={form.catatan_internal}
                      onChange={(e) => setForm({ ...form, catatan_internal: e.target.value })}
                      placeholder="Catatan pengecekan jenis, duplikasi item, izin KKP, atau sumber nelayan..."
                      className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-lg resize-none"
                    />
                  </div>

                  <div className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-3">
                    <label className="flex items-center gap-2.5 cursor-pointer font-bold text-emerald-950">
                      <input
                        type="checkbox"
                        disabled={!isAdmin}
                        checked={form.diterbitkan}
                        onChange={(e) => setForm({ ...form, diterbitkan: e.target.checked })}
                      />
                      <span>Terbitkan ke Katalog Publik (diterbitkan = true)</span>
                    </label>

                    {form.diterbitkan && form.cek_izin && (
                      <div className="p-3 rounded-lg bg-rose-100 border border-rose-300 space-y-2 text-rose-950">
                        <div className="font-bold flex items-center gap-1.5">
                          <ShieldAlert className="w-4 h-4 text-rose-700" />
                          <span>Peringatan Kepatuhan Regulasi (Cek Izin Aktif)</span>
                        </div>
                        <p className="text-[11px] leading-relaxed">
                          Komoditas ini bertanda <strong>cek_izin = ya</strong>. Pastikan legalitas tangkap/budidaya, batas ukuran minimum, dan aturan perlindungan jenis (Kepmen KP / CITES) sudah terverifikasi sebelum tayang ke publik.
                        </p>
                        <label className="flex items-center gap-2 font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={complianceConfirmed}
                            onChange={(e) => setComplianceConfirmed(e.target.checked)}
                          />
                          <span>
                            Saya mengonfirmasi izin & legalitas komoditas ini telah diverifikasi resmi.
                          </span>
                        </label>
                      </div>
                    )}

                    {editingItem && (
                      <div className="text-[11px] text-emerald-900/80 flex flex-wrap gap-4 pt-1">
                        <span>
                          Dibuat:{' '}
                          {editingItem.dibuat_pada
                            ? new Date(editingItem.dibuat_pada).toLocaleString('id-ID')
                            : '—'}
                        </span>
                        <span>
                          Diubah:{' '}
                          {editingItem.diubah_pada
                            ? new Date(editingItem.diubah_pada).toLocaleString('id-ID')
                            : '—'}
                        </span>
                        <span>
                          Diterbitkan:{' '}
                          {editingItem.diterbitkan_pada
                            ? new Date(editingItem.diterbitkan_pada).toLocaleString('id-ID')
                            : 'Belum pernah'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-stone-200 flex items-center justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setEditorOpen(false)}>
                  Tutup
                </Button>
                {isAdmin && (
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={saving}
                    leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                  >
                    {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                  </Button>
                )}
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              {form.isNew ? (
                <div className="p-6 rounded-xl bg-stone-50 border border-stone-200 text-center text-stone-600">
                  Simpan profil komoditas terlebih dahulu agar dapat mengunggah galeri foto.
                </div>
              ) : (
                <>
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-950 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Foto diunggah langsung ke root bucket{' '}
                      <code className="font-mono font-bold">{CATALOG_PHOTO_BUCKET}</code> dengan awalan ID{' '}
                      <code className="font-mono font-bold">
                        {form.id}-{form.nama_lokal || 'Produk'}.webp
                      </code>
                      .
                    </span>
                    {isAdmin && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={syncingBucket}
                        onClick={handleSyncBucketPhotos}
                      >
                        {syncingBucket ? 'Menyinkronkan...' : 'Sinkronkan dari Bucket'}
                      </Button>
                    )}
                  </div>

                  {isAdmin && (
                    <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 space-y-3">
                      <h4 className="font-bold text-stone-900">Unggah Foto Komoditas</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block font-semibold text-stone-700 mb-1">Jenis Foto</label>
                          <select
                            value={photoJenis}
                            onChange={(e) => setPhotoJenis(e.target.value as CatalogPhotoType)}
                            className="w-full px-3 py-2 bg-white border border-stone-300 rounded-lg"
                          >
                            <option value="UTAMA">UTAMA (Sampul Kartu)</option>
                            <option value="DETAIL">DETAIL (Potongan/Kemasan)</option>
                            <option value="LAPANGAN">LAPANGAN (Tangkapan/Gudang)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block font-semibold text-stone-700 mb-1">Alt Text</label>
                          <input
                            type="text"
                            value={photoAlt}
                            onChange={(e) => setPhotoAlt(e.target.value)}
                            placeholder={form.nama_lokal}
                            className="w-full px-3 py-2 bg-white border border-stone-300 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-stone-700 mb-1">Urutan</label>
                          <input
                            type="number"
                            value={photoUrutan}
                            onChange={(e) => setPhotoUrutan(Number(e.target.value))}
                            className="w-full px-3 py-2 bg-white border border-stone-300 rounded-lg font-mono"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
                          className="text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-emerald-100 file:text-emerald-900 file:font-semibold"
                        />
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          disabled={!photoFile || uploadingPhoto}
                          onClick={handleUploadPhoto}
                          leftIcon={<Upload className="w-3.5 h-3.5" />}
                        >
                          {uploadingPhoto ? 'Mengunggah...' : 'Unggah Foto'}
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {(editingItem?.photos || []).map((ph) => {
                      const imgBroken = Boolean(brokenPhotoIds[ph.id]);
                      return (
                        <div
                          key={ph.id}
                          className="rounded-xl border border-stone-200 overflow-hidden bg-white"
                        >
                          <div className="aspect-4/3 bg-stone-100 relative">
                            <img
                              src={resolveCatalogPhotoUrl(ph.storage_path)}
                              alt={ph.alt_text || form.nama_lokal}
                              onError={() =>
                                setBrokenPhotoIds((prev) => ({ ...prev, [ph.id]: true }))
                              }
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-stone-900/75 text-white text-[10px] font-mono">
                              {ph.jenis} #{ph.urutan}
                            </span>
                            {imgBroken && (
                              <span className="absolute bottom-2 left-2 right-2 px-2 py-1 rounded bg-rose-900/90 text-white text-[10px] leading-tight">
                                Gambar gagal dimuat dari bucket ({ph.storage_path})
                              </span>
                            )}
                          </div>
                          <div className="p-2.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="block truncate text-[11px] text-stone-700 font-medium">
                                {ph.alt_text || 'Tanpa alt text'}
                              </span>
                              <span className="block truncate text-[10px] font-mono text-stone-400">
                                {ph.id} • {ph.storage_path}
                              </span>
                            </div>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => handleDeletePhoto(ph)}
                                className="p-1 text-rose-600 hover:bg-rose-50 rounded shrink-0"
                                title="Hapus Foto"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {(editingItem?.photos?.length || 0) === 0 && (
                      <div className="col-span-full p-6 text-center text-stone-500 border border-dashed border-stone-300 rounded-xl">
                        Belum ada foto tertaut untuk ID <span className="font-mono font-bold">{form.id}</span>. Jika file <span className="font-mono">{form.id}-*.webp</span> sudah ada di bucket <span className="font-mono">{CATALOG_PHOTO_BUCKET}</span>, klik <strong>Sinkronkan dari Bucket</strong>.
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Group Manager Modal */}
      <Modal
        isOpen={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        size="lg"
        title="Kelola 5 Kelompok Katalog Hasil Laut"
        subtitle="Nonaktifkan kelompok jika sementara tidak ingin ditayangkan di katalog publik."
      >
        <div className="space-y-3 text-xs">
          {groups.map((grp) => (
            <div
              key={grp.id}
              className="p-3 rounded-xl border border-stone-200 bg-stone-50 flex flex-col sm:flex-row sm:items-center gap-3"
            >
              <span className="font-mono font-bold px-2.5 py-1 rounded bg-emerald-900 text-white shrink-0">
                {grp.kode}
              </span>
              <input
                type="text"
                disabled={!isAdmin}
                value={grp.nama}
                onChange={(e) =>
                  setGroups((prev) =>
                    prev.map((g) => (g.id === grp.id ? { ...g, nama: e.target.value } : g))
                  )
                }
                className="flex-1 px-3 py-1.5 bg-white border border-stone-300 rounded-lg"
              />
              <input
                type="number"
                disabled={!isAdmin}
                value={grp.urutan}
                onChange={(e) =>
                  setGroups((prev) =>
                    prev.map((g) => (g.id === grp.id ? { ...g, urutan: Number(e.target.value) } : g))
                  )
                }
                className="w-16 px-2.5 py-1.5 bg-white border border-stone-300 rounded-lg font-mono"
              />
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={grp.aktif}
                  onChange={(e) =>
                    setGroups((prev) =>
                      prev.map((g) => (g.id === grp.id ? { ...g, aktif: e.target.checked } : g))
                    )
                  }
                />
                <span>Aktif</span>
              </label>
              {isAdmin && (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={savingGroupId === grp.id}
                  onClick={() => handleSaveGroup(grp)}
                >
                  {savingGroupId === grp.id ? '...' : 'Simpan'}
                </Button>
              )}
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
};
