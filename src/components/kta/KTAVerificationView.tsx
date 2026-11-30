import React, { useEffect, useState, useCallback } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Search,
  CheckCircle2,
  XCircle,
  Calendar,
  MapPin,
  Hash,
  UserCheck,
  ArrowLeft,
  RefreshCw,
} from 'lucide-react';
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabase';
import { memberService } from '../../services/memberService';
import { formatIndonesianKTADates } from './ktaRenderer';
import { KopsimLogo } from '../common/KopsimLogo';
import { Button } from '../common/Button';

interface PublicKTAVerificationData {
  member_no: string;
  full_name: string;
  status: string;
  work_area: string;
  registered_at?: string;
  city?: string;
  province?: string;
}

interface KTAVerificationViewProps {
  memberCode?: string;
  onBackHome: () => void;
}

export const KTAVerificationView: React.FC<KTAVerificationViewProps> = ({
  memberCode = '',
  onBackHome,
}) => {
  const [queryCode, setQueryCode] = useState<string>(memberCode || '');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [verifiedData, setVerifiedData] = useState<PublicKTAVerificationData | null>(null);
  const [isValidMember, setIsValidMember] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState<boolean>(false);

  const runVerification = useCallback(async (rawCode: string) => {
    const clean = (rawCode || '').trim();
    if (!clean) {
      setVerifiedData(null);
      setIsValidMember(false);
      setErrorMessage(null);
      setHasSearched(false);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setHasSearched(true);

    try {
      const client = getSupabaseClient();
      if (client) {
        const { data, error } = await client.rpc('verify_kta_public', {
          p_member_no: clean,
        });

        if (error) {
          throw new Error(error.message || 'Gagal menghubungi layanan verifikasi KTA.');
        }

        if (data && data.found && data.member) {
          setVerifiedData(data.member as PublicKTAVerificationData);
          setIsValidMember(Boolean(data.valid));
          return;
        }

        setVerifiedData(null);
        setIsValidMember(false);
        setErrorMessage(
          data?.message || 'Nomor Registrasi Anggota tidak terdaftar di sistem resmi KOPSIM Mandiri.'
        );
        return;
      }

      if (!isSupabaseConfigured) {
        const local = memberService.getStoredMembers();
        const target = clean.toLowerCase();
        const match = local.find(
          (m: any) =>
            String(m.id || '').trim().toLowerCase() === target ||
            String(m.member_no || '').trim().toLowerCase() === target ||
            String(m.username || '').trim().toLowerCase() === target
        );
        if (match) {
          const status = String((match as any).status || 'AKTIF').toUpperCase();
          setVerifiedData({
            member_no: String((match as any).member_no || match.id),
            full_name: match.nama || (match as any).full_name || 'Anggota KOPSIM',
            status,
            work_area: match.plantation || (match as any).work_area || 'PUSAT JAKARTA',
            registered_at: match.tgl_reg,
            city: match.kota,
            province: match.provinsi,
          });
          setIsValidMember(status === 'AKTIF');
          return;
        }
      }

      setVerifiedData(null);
      setIsValidMember(false);
      setErrorMessage('Nomor Registrasi Anggota tidak terdaftar di sistem resmi KOPSIM Mandiri.');
    } catch (err: any) {
      setVerifiedData(null);
      setIsValidMember(false);
      setErrorMessage(err?.message || 'Gagal memverifikasi keabsahan KTA.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    setQueryCode(memberCode || '');
    if (memberCode && memberCode.trim()) {
      runVerification(memberCode);
    }
  }, [memberCode, runVerification]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runVerification(queryCode);
  };

  const dates = verifiedData ? formatIndonesianKTADates(verifiedData.registered_at) : null;

  return (
    <div className="max-w-2xl mx-auto space-y-6" id="kta-public-verification-page">
      {/* Search / Manual NRA Verification Card */}
      <div className="bg-white rounded-2xl border border-stone-200 shadow-sm p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-stone-100">
          <div className="flex items-center gap-3">
            <KopsimLogo size="md" badgeBackground />
            <div>
              <h2 className="text-base sm:text-lg font-bold font-serif text-emerald-950">
                Verifikasi Resmi KTA Digital
              </h2>
              <p className="text-xs text-stone-500">
                Koperasi Syarikat Islam Mandiri (kopsimandiri.com)
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={onBackHome}
            leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
          >
            Beranda
          </Button>
        </div>

        <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="input-verify-nra"
              type="text"
              value={queryCode}
              onChange={(e) => setQueryCode(e.target.value)}
              placeholder="Masukkan NRA anggota (contoh: 1225-02001)"
              className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-stone-50 border border-stone-300 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-emerald-700 focus:bg-white font-mono"
            />
          </div>
          <Button
            id="btn-verify-nra-submit"
            type="submit"
            variant="primary"
            isLoading={isLoading}
            className="bg-emerald-800 hover:bg-emerald-700 text-white font-semibold"
          >
            Cek Keabsahan
          </Button>
        </form>
      </div>

      {/* Loading State */}
      {isLoading && (
        <div className="bg-white rounded-2xl border border-stone-200 p-10 flex flex-col items-center gap-3 text-stone-500 text-xs">
          <RefreshCw className="w-7 h-7 animate-spin text-emerald-800" />
          <span className="font-medium">Memeriksa keabsahan Kartu Tanda Anggota di server resmi...</span>
        </div>
      )}

      {/* Verification Result: Found */}
      {!isLoading && verifiedData && (
        <div
          id="kta-verify-result-card"
          className={`bg-white rounded-2xl border-2 shadow-lg overflow-hidden ${
            isValidMember ? 'border-emerald-600' : 'border-amber-500'
          }`}
        >
          <div
            className={`px-6 py-4 flex items-center justify-between gap-3 ${
              isValidMember ? 'bg-emerald-900 text-white' : 'bg-amber-700 text-white'
            }`}
          >
            <div className="flex items-center gap-3">
              {isValidMember ? (
                <ShieldCheck className="w-7 h-7 text-amber-300 shrink-0" />
              ) : (
                <ShieldAlert className="w-7 h-7 text-amber-200 shrink-0" />
              )}
              <div>
                <p className="text-[11px] uppercase tracking-widest text-emerald-200 font-semibold">
                  Status Validasi Kartu Anggota
                </p>
                <h3 className="text-base sm:text-lg font-bold">
                  {isValidMember
                    ? 'KTA TERDAFTAR & AKTIF RESMI'
                    : `KEANGGOTAAN ${verifiedData.status.toUpperCase()}`}
                </h3>
              </div>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold inline-flex items-center gap-1.5 ${
                isValidMember
                  ? 'bg-emerald-700 text-emerald-50 border border-emerald-500/40'
                  : 'bg-amber-900/50 text-amber-100 border border-amber-300/40'
              }`}
            >
              {isValidMember ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
              {verifiedData.status.toUpperCase()}
            </span>
          </div>

          <div className="p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1">
                <span className="text-[11px] font-semibold text-stone-500 uppercase flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                  Nama Anggota
                </span>
                <p className="text-sm font-bold text-stone-900">{verifiedData.full_name}</p>
              </div>

              <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1">
                <span className="text-[11px] font-semibold text-stone-500 uppercase flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5 text-emerald-700" />
                  Nomor Registrasi (NRA)
                </span>
                <p className="text-sm font-bold font-mono text-emerald-900">{verifiedData.member_no}</p>
              </div>

              <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1">
                <span className="text-[11px] font-semibold text-stone-500 uppercase flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-emerald-700" />
                  Wilayah Kerja / Unit
                </span>
                <p className="text-sm font-semibold text-stone-800">{verifiedData.work_area}</p>
              </div>

              <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1">
                <span className="text-[11px] font-semibold text-stone-500 uppercase flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-emerald-700" />
                  Masa Berlaku KTA
                </span>
                <p className="text-sm font-semibold text-stone-800">
                  {dates ? `${dates.issueDateStr} — ${dates.validUntilStr}` : '-'}
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-900 leading-relaxed">
              Halaman ini memverifikasi keabsahan keanggotaan langsung dari pangkalan data resmi{' '}
              <strong>kopsimandiri.com</strong>. Data pribadi sensitif (NIK, alamat, dan data akun)
              dilindungi dan tidak ditampilkan pada halaman verifikasi publik.
            </div>
          </div>
        </div>
      )}

      {/* Verification Result: Not Found / Error */}
      {!isLoading && hasSearched && !verifiedData && errorMessage && (
        <div
          id="kta-verify-error-card"
          className="bg-white rounded-2xl border-2 border-rose-300 shadow-sm p-6 flex items-start gap-3.5 text-rose-900"
        >
          <XCircle className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h3 className="text-sm font-bold">KTA Tidak Terverifikasi</h3>
            <p className="text-xs text-rose-800 leading-relaxed">{errorMessage}</p>
          </div>
        </div>
      )}
    </div>
  );
};
