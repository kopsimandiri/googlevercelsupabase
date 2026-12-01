import { useState, useEffect, useCallback } from 'react';
import { ActivePage } from '../types/navigation';

export interface RouteMapping {
  path: string;
  page: ActivePage;
  tab?: string;
  boundary: 'PUBLIC' | 'MEMBER_PORTAL' | 'ADMIN';
  requiresAuth?: boolean;
  requiredRoles?: ('ADMIN' | 'DIRECTOR' | 'ANGGOTA')[];
}

export const ROUTE_DEFINITIONS: RouteMapping[] = [
  // PUBLIC
  { path: '/', page: 'HOME', boundary: 'PUBLIC' },
  { path: '/tentang', page: 'TEAM', boundary: 'PUBLIC' },
  { path: '/sejarah', page: 'HISTORY', boundary: 'PUBLIC' },
  { path: '/tatakelola', page: 'MANAJEMEN', boundary: 'PUBLIC' },
  { path: '/manajemen', page: 'MANAJEMEN', boundary: 'PUBLIC' },
  { path: '/visi-misi', page: 'MANAJEMEN', boundary: 'PUBLIC' },
  { path: '/gcg', page: 'MANAJEMEN', boundary: 'PUBLIC' },
  { path: '/berita', page: 'NEWS_LIST', boundary: 'PUBLIC' },
  { path: '/berita/detail', page: 'NEWS_DETAIL', boundary: 'PUBLIC' },
  { path: '/proyek', page: 'PORTOFOLIO', boundary: 'PUBLIC' },
  { path: '/katalog-hasil-laut', page: 'KATALOG_HASIL_LAUT', boundary: 'PUBLIC' },
  { path: '/berkas', page: 'FILES', boundary: 'PUBLIC' },
  { path: '/pembiayaan', page: 'LOANS', boundary: 'PUBLIC' },
  { path: '/notifikasi', page: 'NOTIFICATIONS', boundary: 'PUBLIC' },
  { path: '/pembayaran', page: 'PAYMENTS', boundary: 'PUBLIC' },
  { path: '/verify/member', page: 'KTA_VERIFY', boundary: 'PUBLIC' },

  // MEMBER PORTAL
  { path: '/portal/login', page: 'HOME', boundary: 'MEMBER_PORTAL' },
  { path: '/portal/dashboard', page: 'MEMBER_PORTAL', boundary: 'MEMBER_PORTAL', requiresAuth: true, tab: 'transaksi' },
  { path: '/portal/transaksi', page: 'MEMBER_PORTAL', boundary: 'MEMBER_PORTAL', requiresAuth: true, tab: 'transaksi' },
  { path: '/portal/profile', page: 'MEMBER_PORTAL', boundary: 'MEMBER_PORTAL', requiresAuth: true, tab: 'profile' },
  { path: '/portal/simpanan', page: 'MEMBER_PORTAL', boundary: 'MEMBER_PORTAL', requiresAuth: true, tab: 'simpanan' },
  { path: '/portal/kta', page: 'MEMBER_PORTAL', boundary: 'MEMBER_PORTAL', requiresAuth: true, tab: 'kta' },

  // ADMIN / MANAGEMENT
  { path: '/admin', page: 'REPORTS_DASHBOARD', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/dashboard', page: 'REPORTS_DASHBOARD', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/members', page: 'MEMBERSHIP', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/simpanan', page: 'SIMPANAN', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/transactions', page: 'TRANSACTIONS', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/finance', page: 'FINANCE', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/reports', page: 'REPORTS_KEUANGAN', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/reports/membership', page: 'REPORTS_KEANGGOTAAN', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/reports/project', page: 'REPORTS_PROJECT', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/projects', page: 'PROJECT', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/audit', page: 'DATABASE_AUDIT', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/news', page: 'NEWS_ADMIN', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/katalog-laut', page: 'CATALOG_ADMIN', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },

  // ADMIN / MANAGEMENT — OPERASIONAL BISNIS (PERIKANAN AMBON)
  { path: '/admin/operasional/dashboard', page: 'OPS_INVENTORY_DASHBOARD', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/operasional/produk', page: 'OPS_FISH_PRODUCTS', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/operasional/inbound', page: 'OPS_INBOUND', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/operasional/stok', page: 'OPS_WAREHOUSE_STOCK', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/operasional/barcode', page: 'OPS_BARCODE', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/operasional/mutasi', page: 'OPS_TRANSFER', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/operasional/penjualan', page: 'OPS_SALES', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/operasional/outbound', page: 'OPS_OUTBOUND', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/operasional/opname', page: 'OPS_OPNAME', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
  { path: '/admin/operasional/laporan', page: 'OPS_INVENTORY_REPORTS', boundary: 'ADMIN', requiresAuth: true, requiredRoles: ['ADMIN', 'DIRECTOR'] },
];

export function pageToPath(page: ActivePage, subTab?: string): string {
  switch (page) {
    case 'HOME':
      return '/';
    case 'TEAM':
      return '/tentang';
    case 'HISTORY':
      return '/sejarah';
    case 'MANAJEMEN':
      return '/tatakelola';
    case 'NEWS_LIST':
      return '/berita';
    case 'NEWS_DETAIL':
      return subTab ? `/berita/${subTab}` : '/berita/detail';
    case 'PORTOFOLIO':
      return '/proyek';
    case 'KATALOG_HASIL_LAUT':
      return '/katalog-hasil-laut';
    case 'FILES':
      return '/berkas';
    case 'LOANS':
      return '/pembiayaan';
    case 'NOTIFICATIONS':
      return '/notifikasi';
    case 'PAYMENTS':
      return '/pembayaran';
    case 'KTA_VERIFY':
      return subTab ? `/verify/member/${encodeURIComponent(subTab)}` : '/verify/member';
    case 'MEMBER_PORTAL':
      return subTab ? `/portal/${subTab}` : '/portal/transaksi';
    case 'SIMPANAN':
      return '/admin/simpanan';
    case 'REPORTS_DASHBOARD':
      return '/admin';
    case 'MEMBERSHIP':
      return '/admin/members';
    case 'TRANSACTIONS':
      return '/admin/transactions';
    case 'FINANCE':
      return '/admin/finance';
    case 'REPORTS_KEUANGAN':
      return '/admin/reports';
    case 'REPORTS_KEANGGOTAAN':
      return '/admin/reports/membership';
    case 'REPORTS_PROJECT':
      return '/admin/reports/project';
    case 'PROJECT':
      return '/admin/projects';
    case 'DATABASE_AUDIT':
      return '/admin/audit';
    case 'NEWS_ADMIN':
      return '/admin/news';
    case 'CATALOG_ADMIN':
      return '/admin/katalog-laut';
    case 'OPS_INVENTORY_DASHBOARD':
      return '/admin/operasional/dashboard';
    case 'OPS_FISH_PRODUCTS':
      return '/admin/operasional/produk';
    case 'OPS_INBOUND':
      return '/admin/operasional/inbound';
    case 'OPS_WAREHOUSE_STOCK':
      return '/admin/operasional/stok';
    case 'OPS_BARCODE':
      return '/admin/operasional/barcode';
    case 'OPS_TRANSFER':
      return '/admin/operasional/mutasi';
    case 'OPS_SALES':
      return '/admin/operasional/penjualan';
    case 'OPS_OUTBOUND':
      return '/admin/operasional/outbound';
    case 'OPS_OPNAME':
      return '/admin/operasional/opname';
    case 'OPS_INVENTORY_REPORTS':
      return '/admin/operasional/laporan';
    default:
      return '/';
  }
}

export function pathToPage(currentPath: string): { page: ActivePage; tab?: string; boundary: 'PUBLIC' | 'MEMBER_PORTAL' | 'ADMIN' } {
  // Normalize path from hash or pathname
  let normalized = currentPath.trim();
  if (normalized.startsWith('#')) {
    normalized = normalized.substring(1);
  }
  const qIndex = normalized.indexOf('?');
  if (qIndex !== -1) {
    normalized = normalized.substring(0, qIndex);
  }
  if (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1);
  }
  if (!normalized || normalized === '') {
    normalized = '/';
  }

  const match = ROUTE_DEFINITIONS.find((r) => r.path === normalized);
  if (match) {
    return { page: match.page, tab: match.tab, boundary: match.boundary };
  }

  // Prefix matching
  if (normalized.startsWith('/berita/')) {
    const articleId = normalized.replace('/berita/', '');
    return { page: 'NEWS_DETAIL', tab: articleId, boundary: 'PUBLIC' };
  }
  if (
    normalized.startsWith('/tatakelola') ||
    normalized.startsWith('/manajemen') ||
    normalized.startsWith('/visi-misi') ||
    normalized.startsWith('/gcg')
  ) {
    return { page: 'MANAJEMEN', boundary: 'PUBLIC' };
  }
  if (normalized.startsWith('/pembiayaan') || normalized.startsWith('/simulasi-pembiayaan')) {
    return { page: 'LOANS', boundary: 'PUBLIC' };
  }
  if (normalized.startsWith('/notifikasi')) {
    return { page: 'NOTIFICATIONS', boundary: 'PUBLIC' };
  }
  if (normalized.startsWith('/pembayaran')) {
    return { page: 'PAYMENTS', boundary: 'PUBLIC' };
  }
  if (normalized.startsWith('/katalog-hasil-laut')) {
    return { page: 'KATALOG_HASIL_LAUT', boundary: 'PUBLIC' };
  }
  if (normalized.startsWith('/admin')) {
    return { page: 'REPORTS_DASHBOARD', boundary: 'ADMIN' };
  }
  if (normalized.startsWith('/portal')) {
    const subTab = normalized.replace('/portal', '').replace(/^\/+/, '') || 'transaksi';
    return { page: 'MEMBER_PORTAL', tab: subTab, boundary: 'MEMBER_PORTAL' };
  }
  if (normalized.startsWith('/verify/member')) {
    const rawCode = normalized.replace('/verify/member', '').replace(/^\/+/, '');
    let memberCode = rawCode;
    try {
      memberCode = decodeURIComponent(rawCode);
    } catch {
      memberCode = rawCode;
    }
    return { page: 'KTA_VERIFY', tab: memberCode, boundary: 'PUBLIC' };
  }

  return { page: 'HOME', boundary: 'PUBLIC' };
}

export function useAppRouter() {
  const getInitialPath = (): string => {
    if (typeof window !== 'undefined') {
      if (window.location.hash) {
        return window.location.hash.substring(1);
      }
      if (window.location.pathname && window.location.pathname !== '/') {
        return window.location.pathname;
      }
    }
    return '/';
  };

  const [currentPath, setCurrentPath] = useState<string>(getInitialPath());

  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.hash ? window.location.hash.substring(1) : window.location.pathname;
      setCurrentPath(path || '/');
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handlePopState);
    };
  }, []);

  const navigate = useCallback((target: ActivePage | string, subTab?: string) => {
    let targetPath = '';
    if (typeof target === 'string' && target.startsWith('/')) {
      targetPath = target;
    } else {
      targetPath = pageToPath(target as ActivePage, subTab);
    }

    setCurrentPath(targetPath);
    if (typeof window !== 'undefined') {
      window.location.hash = targetPath;
    }
  }, []);

  const routeInfo = pathToPage(currentPath);

  return {
    currentPath,
    activePage: routeInfo.page,
    activeTab: routeInfo.tab,
    boundary: routeInfo.boundary,
    navigate,
  };
}
