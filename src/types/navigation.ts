export type NavSection =
  | 'HOME'
  | 'MANAJEMEN'
  | 'MEMBERSHIP'
  | 'SIMPANAN'
  | 'TRANSACTIONS'
  | 'PROJECT'
  | 'FINANCE'
  | 'REPORTS'
  | 'FILES'
  | 'PORTOFOLIO'
  | 'HISTORY'
  | 'TEAM'
  | 'DATABASE_AUDIT'
  | 'NEWS_ADMIN'
  | 'NEWS_LIST'
  | 'LOANS'
  | 'NOTIFICATIONS'
  | 'PAYMENTS'
  | 'OPS_INVENTORY';

export type ReportSubSection =
  | 'DASHBOARD'
  | 'KEUANGAN'
  | 'KEANGGOTAAN'
  | 'PROJECT';

export type ActivePage =
  | 'HOME'
  | 'MANAJEMEN'
  | 'MEMBERSHIP'
  | 'SIMPANAN'
  | 'TRANSACTIONS'
  | 'PROJECT'
  | 'FINANCE'
  | 'REPORTS_DASHBOARD'
  | 'REPORTS_KEUANGAN'
  | 'REPORTS_KEANGGOTAAN'
  | 'REPORTS_PROJECT'
  | 'FILES'
  | 'PORTOFOLIO'
  | 'KATALOG_HASIL_LAUT'
  | 'HISTORY'
  | 'TEAM'
  | 'DATABASE_AUDIT'
  | 'MEMBER_PORTAL'
  | 'NEWS_ADMIN'
  | 'CATALOG_ADMIN'
  | 'NEWS_LIST'
  | 'NEWS_DETAIL'
  | 'LOANS'
  | 'NOTIFICATIONS'
  | 'PAYMENTS'
  | 'KTA_VERIFY'
  | 'OPS_INVENTORY_DASHBOARD'
  | 'OPS_FISH_PRODUCTS'
  | 'OPS_INBOUND'
  | 'OPS_WAREHOUSE_STOCK'
  | 'OPS_BARCODE'
  | 'OPS_TRANSFER'
  | 'OPS_SALES'
  | 'OPS_OUTBOUND'
  | 'OPS_OPNAME'
  | 'OPS_INVENTORY_REPORTS';

export type UserRole = 'ADMIN' | 'DIRECTOR' | 'ANGGOTA';

export interface UserSession {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  memberNo?: string;
  memberId?: string;
  workArea?: string;
  nikMasked?: string;
  status?: string;
  areaJenis?: string;
  plantation?: string;
  avatarUrl?: string;
}

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastMessage {
  id: string;
  title?: string;
  message: string;
  type: ToastType;
  duration?: number;
}
