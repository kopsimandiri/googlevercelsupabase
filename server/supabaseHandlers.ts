import { createClient, SupabaseClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';

let cachedAdminClient: SupabaseClient | null | undefined = undefined;

const MASTER_ADMIN_EMAILS = new Set([
  'koperasi.simandiri@gmail.com',
  'admin@kopsim.id',
  'admin@kopsimmandiri.id',
  'admin@koperasi.simandiri.id',
]);

const ALLOWED_PROOF_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

// Lightweight in-memory sliding window rate limiter
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  if (rateLimitBuckets.size > 5000) {
    for (const [k, v] of rateLimitBuckets.entries()) {
      if (v.resetAt <= now) rateLimitBuckets.delete(k);
    }
  }
  const entry = rateLimitBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) {
    return false;
  }
  entry.count += 1;
  return true;
}

export function getClientIp(req: any): string {
  const fwd = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || String(req?.ip || req?.socket?.remoteAddress || 'unknown');
}

export function quotePostgrestValue(val: string): string {
  const escaped = String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}"`;
}

function verifyFileMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (!buffer || buffer.length < 4) return false;
  const normalizedMime = mimeType.toLowerCase().trim();
  if (normalizedMime === 'image/jpeg' || normalizedMime === 'image/jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (normalizedMime === 'image/png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (normalizedMime === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (normalizedMime === 'application/pdf') {
    return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  return false;
}

export interface VerifiedServerUser {
  userId: string;
  email: string;
  role: 'ADMIN' | 'DIRECTOR' | 'ANGGOTA';
  isAdminOrDirector: boolean;
  memberNo: string;
  memberPk: string;
  memberUsername: string;
}

export async function resolveVerifiedServerUser(
  supabaseAdmin: SupabaseClient | null,
  req: any
): Promise<VerifiedServerUser | null> {
  if (!supabaseAdmin) return null;
  const authHeader = String(req?.headers?.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;

  try {
    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
    if (userErr || !userData?.user) return null;

    const user = userData.user;
    const email = String(user.email || '').trim().toLowerCase();
    const appMetaRole = String(user.app_metadata?.role || '').trim().toUpperCase();

    let resolvedRole = '';
    if (MASTER_ADMIN_EMAILS.has(email)) {
      resolvedRole = 'ADMIN';
    } else if (['ADMIN', 'SUPERADMIN', 'DIRECTOR', 'PENGURUS'].includes(appMetaRole)) {
      resolvedRole = appMetaRole;
    }

    let profileMemberId = '';
    let profileUsername = '';
    try {
      const { data: profileRow } = await supabaseAdmin
        .from('profiles')
        .select('role, member_id, username')
        .eq('id', user.id)
        .limit(1)
        .maybeSingle();
      if (profileRow) {
        if (!resolvedRole && profileRow.role) {
          resolvedRole = String(profileRow.role).trim().toUpperCase();
        }
        profileMemberId = String(profileRow.member_id || '').trim();
        profileUsername = String(profileRow.username || '').trim();
      }
    } catch {
      // ignore if profiles unavailable
    }

    if (!resolvedRole) {
      try {
        const { data: roleRow } = await supabaseAdmin
          .from('user_roles')
          .select('roles(name)')
          .eq('user_id', user.id)
          .limit(1)
          .maybeSingle();
        const roleName = String((roleRow as any)?.roles?.name || '').trim().toUpperCase();
        if (roleName) resolvedRole = roleName;
      } catch {
        // ignore
      }
    }

    const isAdminOrDirector = ['ADMIN', 'SUPERADMIN', 'DIRECTOR', 'PENGURUS'].includes(resolvedRole);
    const normalizedRole: 'ADMIN' | 'DIRECTOR' | 'ANGGOTA' =
      resolvedRole === 'DIRECTOR' || resolvedRole === 'PENGURUS'
        ? 'DIRECTOR'
        : isAdminOrDirector
        ? 'ADMIN'
        : 'ANGGOTA';

    const appMetaMemberNo = String(user.app_metadata?.member_no || '').trim();
    const emailMemberNo = email.endsWith('@anggota.kopsim.id') ? email.split('@')[0] : '';
    const candidateMemberRef = (appMetaMemberNo || profileMemberId || emailMemberNo).trim();

    let resolvedMemberNo = candidateMemberRef;
    let resolvedMemberPk = '';
    let resolvedUsername = profileUsername;

    if (!isAdminOrDirector && candidateMemberRef) {
      try {
        const isNumOrUuid = isUuidLike(candidateMemberRef) || /^\d+$/.test(candidateMemberRef);
        const quotedRef = quotePostgrestValue(candidateMemberRef);
        const filterStr = isNumOrUuid
          ? `id.eq.${candidateMemberRef},member_no.ilike.${quotedRef},username.ilike.${quotedRef}`
          : `member_no.ilike.${quotedRef},username.ilike.${quotedRef}`;
        const { data: mRow } = await supabaseAdmin
          .from('members')
          .select('id, member_no, username')
          .or(filterStr)
          .limit(1)
          .maybeSingle();
        if (mRow) {
          resolvedMemberPk = String(mRow.id || '').trim();
          resolvedMemberNo = String(mRow.member_no || candidateMemberRef).trim();
          resolvedUsername = String(mRow.username || profileUsername).trim();
        }
      } catch {
        // retain candidateMemberRef
      }
    }

    return {
      userId: user.id,
      email,
      role: normalizedRole,
      isAdminOrDirector,
      memberNo: resolvedMemberNo.toLowerCase(),
      memberPk: resolvedMemberPk.toLowerCase(),
      memberUsername: resolvedUsername.toLowerCase(),
    };
  } catch {
    return null;
  }
}

function getSupabaseServerConfig(): {
  url: string;
  key: string;
  hasServiceRoleKey: boolean;
  hasUrl: boolean;
} {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleCandidates: Array<[string, string | undefined]> = [
    ['SUPABASE_SERVICE_ROLE_KEY', process.env.SUPABASE_SERVICE_ROLE_KEY],
    ['SUPABASE_SERVICE_KEY', process.env.SUPABASE_SERVICE_KEY],
    ['SUPABASE_SECRET_KEY', process.env.SUPABASE_SECRET_KEY],
  ];
  const matchedServiceVar = serviceRoleCandidates.find(([, val]) => Boolean(val && val.trim()));
  const serviceKey = (matchedServiceVar?.[1] || '').trim();

  return {
    url,
    key: serviceKey,
    hasServiceRoleKey: Boolean(serviceKey),
    hasUrl: Boolean(url && url !== 'https://your-project.supabase.co'),
  };
}

export async function handleHealthRequest(req: any, res: any) {
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }
  const cfg = getSupabaseServerConfig();
  const { client } = getSupabaseAdminClient();

  return res.json({
    status: 'ok',
    app: 'KOPSIM Mandiri Platform',
    version: '2.5.0',
    supabase_connected: Boolean(client),
    has_supabase_url: cfg.hasUrl,
    service_role_active: cfg.hasServiceRoleKey,
    timestamp: new Date().toISOString(),
  });
}

export function getSupabaseAdminClient(): {
  client: SupabaseClient | null;
  hasServiceRoleKey: boolean;
} {
  const { url, key, hasServiceRoleKey } = getSupabaseServerConfig();
  if (cachedAdminClient !== undefined) {
    return { client: cachedAdminClient, hasServiceRoleKey };
  }
  if (url && key && hasServiceRoleKey && url !== 'https://your-project.supabase.co') {
    cachedAdminClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } else {
    cachedAdminClient = null;
  }
  return { client: cachedAdminClient, hasServiceRoleKey };
}

function isUuidLike(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
}

const GENERIC_PLACEHOLDER_MEMBER_IDS = new Set([
  'member',
  'all',
  'non-anggota',
  'non anggota',
  'umum',
  'null',
  'none',
  '-',
  '0',
  'na',
  'n/a',
]);

const INDONESIAN_NAME_PREFIXES = new Set([
  'h', 'hj', 'dr', 'drs', 'dra', 'ir', 'prof', 'kh', 'ust', 'ustadz', 'ustadzah', 'bpk', 'bp', 'ibu',
]);

const INDONESIAN_NAME_SUFFIXES = new Set([
  'se', 'mm', 'semm', 'sh', 'mh', 'msi', 'mpd', 'spd', 'sag', 'skom', 'mkom', 'st', 'mt',
  'ssos', 'sip', 'skm', 'mak', 'ma', 'msc', 'phd', 'imd', 'amd', 'ak', 'akt', 'ca', 'mba',
  'ssi', 'stp', 'spt', 'apt', 'sp', 'spi', 'shut', 'skep', 'mkep', 'mked', 'sked', 'skh',
  'drh', 'spsi', 'mpsi', 'llm', 'bsc', 'ba', 'med', 'lc',
]);

function normalizePersonName(val: unknown): string {
  return String(val || '')
    .toLowerCase()
    .replace(/[.,;:/\\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b(s)\s+(e|h|t|p|d|pd|ag|ip|km|kom|sos|psi|si|tp|pt|pi|kep|ked|hut|kh)\b/g, '$1$2')
    .replace(/\b(m)\s+(m|h|pd|si|ag|kom|ak|sc|ba|kes|hum|kn|ed|psi|kep|ked)\b/g, '$1$2')
    .replace(/\b(a)\s+(md)\b/g, '$1$2')
    .replace(/\b(ph)\s+(d)\b/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCorePersonName(val: unknown): string {
  const norm = normalizePersonName(val);
  if (!norm) return '';
  const words = norm.split(' ').filter(Boolean);
  while (words.length > 1 && INDONESIAN_NAME_PREFIXES.has(words[0])) {
    words.shift();
  }
  while (words.length > 1 && INDONESIAN_NAME_SUFFIXES.has(words[words.length - 1])) {
    words.pop();
  }
  const core = words.join(' ').trim();
  if (words.length >= 2 || core.length >= 6) {
    return core;
  }
  return norm;
}

function normalizePathRef(val: unknown): string {
  const s = String(val || '').trim();
  if (!s) return '';
  try {
    return decodeURIComponent(s).toLowerCase();
  } catch {
    return s.toLowerCase();
  }
}

export function parseStorageRef(
  rawInput: string,
  preferredBucket?: string
): { bucket: string; objectPath: string } | null {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return null;
  if (
    trimmed.toLowerCase().includes('drive.google.com') ||
    trimmed.toLowerCase().includes('docs.google.com') ||
    trimmed.toLowerCase().includes('googleusercontent.com')
  ) {
    return null;
  }

  let bucket = preferredBucket === 'bukti-transfer' ? 'bukti-transfer' : 'bukti_transfer';
  let objectPath = trimmed;

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const u = new URL(trimmed);
      const match = u.pathname.match(
        /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^\/]+)\/(.*)/
      );
      if (match && match[1] && match[2]) {
        bucket = match[1];
        objectPath = decodeURIComponent(match[2]);
      } else {
        return null;
      }
    } catch {
      return null;
    }
  } else {
    objectPath = objectPath.replace(/^\/+/, '');
    if (objectPath.startsWith('bukti-transfer/')) {
      bucket = 'bukti-transfer';
      objectPath = objectPath.replace(/^bukti-transfer\/+/, '');
    } else if (objectPath.startsWith('bukti_transfer/')) {
      bucket = 'bukti_transfer';
      objectPath = objectPath.replace(/^bukti_transfer\/+/, '');
    }
  }

  objectPath = objectPath.replace(/^\/+|\/+$/g, '');
  if (!objectPath || objectPath.includes('..')) return null;
  if (bucket !== 'bukti-transfer' && bucket !== 'bukti_transfer') return null;

  return { bucket, objectPath };
}

function parseJsonBody(req: any): Record<string, any> {
  if (!req?.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body;
}

export async function handleUploadProofRequest(req: any, res: any) {
  if (req.method && req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const { client: supabaseAdmin, hasServiceRoleKey } = getSupabaseAdminClient();
    if (!supabaseAdmin || !hasServiceRoleKey) {
      return res.status(503).json({
        success: false,
        error: 'Supabase storage server belum dikonfigurasi.',
      });
    }

    const body = parseJsonBody(req);
    const { path: rawPath, mimeType = 'image/webp', dataUrl } = body;
    const cleanPath = String(rawPath || '').trim().replace(/^\/+/, '');
    const allowedPrefixes = [
      'pendaftaran/',
      'investasi/',
      'setoran/',
      'avatar/',
      'berita/',
      'migrasi/',
    ];

    if (
      !cleanPath ||
      cleanPath.includes('..') ||
      !/^[a-zA-Z0-9/_.-]+$/.test(cleanPath) ||
      !allowedPrefixes.some((p) => cleanPath.startsWith(p))
    ) {
      return res.status(400).json({ success: false, error: 'Path penyimpanan tidak diizinkan.' });
    }

    const cleanMime = String(mimeType || '').toLowerCase().trim();
    if (!ALLOWED_PROOF_MIME_TYPES.has(cleanMime)) {
      return res.status(400).json({ success: false, error: 'Tipe berkas tidak diizinkan.' });
    }

    const clientIp = getClientIp(req);
    if (cleanPath.startsWith('pendaftaran/')) {
      if (!checkRateLimit(`upload-reg:${clientIp}`, 10, 15 * 60 * 1000)) {
        return res.status(429).json({
          success: false,
          error: 'Terlalu banyak percobaan unggah pendaftaran. Coba lagi beberapa menit lagi.',
        });
      }
    } else {
      const verifiedUser = await resolveVerifiedServerUser(supabaseAdmin, req);
      if (!verifiedUser) {
        return res.status(401).json({
          success: false,
          error: 'Autentikasi diperlukan untuk mengunggah berkas ini.',
        });
      }

      if (cleanPath.startsWith('berita/') || cleanPath.startsWith('migrasi/')) {
        if (!verifiedUser.isAdminOrDirector) {
          return res.status(403).json({
            success: false,
            error: 'Akses ditolak: Hanya Admin/Direksi yang dapat mengunggah berkas ini.',
          });
        }
      } else if (!verifiedUser.isAdminOrDirector) {
        const lowerPath = cleanPath.toLowerCase();
        const slashIdx = lowerPath.indexOf('/');
        const subPath = slashIdx >= 0 ? lowerPath.slice(slashIdx + 1) : lowerPath;
        const memberPrefixes = [
          verifiedUser.memberNo,
          verifiedUser.memberPk,
          verifiedUser.memberUsername,
        ].filter(Boolean);
        const ownsTargetPath = memberPrefixes.some(
          (idPrefix) => subPath.startsWith(`${idPrefix}_`) || subPath.startsWith(`${idPrefix}/`)
        );
        if (!ownsTargetPath) {
          return res.status(403).json({
            success: false,
            error: 'Akses ditolak: Anda hanya dapat mengunggah berkas milik akun Anda.',
          });
        }
      }
    }

    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.includes(',')) {
      return res.status(400).json({ success: false, error: 'Payload berkas tidak valid.' });
    }

    const base64Data = dataUrl.split(',')[1];
    const buffer = Buffer.from(base64Data, 'base64');
    const maxBytes = cleanPath.startsWith('pendaftaran/') ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
    if (!buffer.length || buffer.length > maxBytes) {
      return res.status(413).json({ success: false, error: 'Ukuran berkas melebihi batas yang diizinkan.' });
    }

    if (!verifyFileMagicBytes(buffer, cleanMime)) {
      return res.status(400).json({
        success: false,
        error: 'Isi berkas tidak sesuai dengan format gambar/PDF yang valid.',
      });
    }

    let usedBucket = 'bukti_transfer';
    let { data, error } = await supabaseAdmin.storage.from(usedBucket).upload(cleanPath, buffer, {
      contentType: cleanMime,
      cacheControl: '3600',
      upsert: false,
    });

    if (error) {
      usedBucket = 'bukti-transfer';
      const retry = await supabaseAdmin.storage.from(usedBucket).upload(cleanPath, buffer, {
        contentType: cleanMime,
        cacheControl: '3600',
        upsert: false,
      });
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) {
      return res.status(403).json({
        success: false,
        error: error?.message || 'Gagal mengunggah berkas ke Supabase Storage.',
      });
    }

    const finalPath = data.path || cleanPath;
    const { data: urlData } = supabaseAdmin.storage.from(usedBucket).getPublicUrl(finalPath);
    let signedUrl: string | null = null;
    try {
      const { data: signedData } = await supabaseAdmin.storage
        .from(usedBucket)
        .createSignedUrl(finalPath, 3600);
      signedUrl = signedData?.signedUrl || null;
    } catch {
      signedUrl = null;
    }

    return res.json({
      success: true,
      path: finalPath,
      publicUrl: urlData?.publicUrl,
      signedUrl,
      bucket: usedBucket,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Storage upload server error',
    });
  }
}

export async function handleSignedUrlRequest(req: any, res: any) {
  if (req.method && req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const { client: supabaseAdmin, hasServiceRoleKey } = getSupabaseAdminClient();
    if (!supabaseAdmin || !hasServiceRoleKey) {
      return res.status(401).json({
        success: false,
        code: 'MISSING_SERVICE_KEY',
        error:
          'SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi di server sehingga backend tidak dapat menerbitkan Signed URL.',
      });
    }

    const verifiedUser = await resolveVerifiedServerUser(supabaseAdmin, req);
    if (!verifiedUser) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'Autentikasi sesi yang valid diperlukan untuk mengakses bukti transfer.',
      });
    }

    const body = parseJsonBody(req);
    const {
      pathOrUrl,
      bucket: preferredBucket,
      expiresIn = 3600,
      memberNo,
      memberName,
      transactionNo,
    } = body;

    const parsed = parseStorageRef(String(pathOrUrl || ''), preferredBucket);
    if (!parsed) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_REF',
        error: 'Referensi berkas storage tidak valid.',
      });
    }

    const isAdminOrDir = verifiedUser.isAdminOrDirector;
    const jwtMemberNo = verifiedUser.memberNo;

    if (!isAdminOrDir) {
      const requestedMemberNo = String(memberNo || '').trim().toLowerCase();
      const cleanMemberNo = jwtMemberNo || requestedMemberNo;
      const cleanMemberName = String(memberName || '').trim().toLowerCase();
      const normMemberName = normalizePersonName(memberName);
      const obj = parsed.objectPath;
      const normObj = normalizePathRef(obj);

      if (jwtMemberNo && requestedMemberNo && jwtMemberNo !== requestedMemberNo) {
        let isSameMemberAlias = false;
        try {
          const isNumericOrUuidJwt = isUuidLike(jwtMemberNo) || /^\d+$/.test(jwtMemberNo);
          const quotedJwtMemberNo = quotePostgrestValue(jwtMemberNo);
          const { data: aliasByNo } = await supabaseAdmin
            .from('members')
            .select('id, member_no, username')
            .or(
              isNumericOrUuidJwt
                ? `id.eq.${jwtMemberNo},member_no.ilike.${quotedJwtMemberNo},username.ilike.${quotedJwtMemberNo}`
                : `member_no.ilike.${quotedJwtMemberNo},username.ilike.${quotedJwtMemberNo}`
            )
            .limit(1)
            .maybeSingle();
          if (aliasByNo) {
            const candidates = [
              String(aliasByNo.id || '').trim().toLowerCase(),
              String(aliasByNo.member_no || '').trim().toLowerCase(),
              String(aliasByNo.username || '').trim().toLowerCase(),
            ].filter(Boolean);
            if (candidates.includes(requestedMemberNo)) {
              isSameMemberAlias = true;
            }
          }
        } catch {
          isSameMemberAlias = false;
        }
        if (!isSameMemberAlias) {
          return res.status(403).json({
            success: false,
            code: 'FORBIDDEN',
            error: 'Akses ditolak: Identitas anggota tidak sesuai dengan sesi login.',
          });
        }
      }

      if (!cleanMemberNo) {
        return res.status(403).json({
          success: false,
          code: 'FORBIDDEN',
          error: 'Akses ditolak: Sesi akun belum terhubung dengan data anggota.',
        });
      }

      let owned = false;
      if (
        normObj.startsWith(`avatar/${cleanMemberNo}`) ||
        normObj.startsWith(`setoran/${cleanMemberNo}`) ||
        normObj.startsWith(`investasi/${cleanMemberNo}`)
      ) {
        owned = true;
      }

      const allowedMemberIds = new Set<string>();
      allowedMemberIds.add(cleanMemberNo);
      const allowedNameForms = new Set<string>();
      if (normMemberName.length >= 4) allowedNameForms.add(normMemberName);
      const coreMemberName = extractCorePersonName(memberName);
      if (coreMemberName.length >= 4) allowedNameForms.add(coreMemberName);

      try {
        const isNumOrUuid = isUuidLike(cleanMemberNo) || /^\d+$/.test(cleanMemberNo);
        const quotedCleanMemberNo = quotePostgrestValue(cleanMemberNo);
        const { data: memberRow } = await supabaseAdmin
          .from('members')
          .select('id, member_no, username, full_name')
          .or(
            isNumOrUuid
              ? `id.eq.${cleanMemberNo},member_no.ilike.${quotedCleanMemberNo},username.ilike.${quotedCleanMemberNo}`
              : `member_no.ilike.${quotedCleanMemberNo},username.ilike.${quotedCleanMemberNo}`
          )
          .limit(1)
          .maybeSingle();
        if (memberRow) {
          [memberRow.id, memberRow.member_no, memberRow.username]
            .map((v) => String(v || '').trim().toLowerCase())
            .filter(Boolean)
            .forEach((v) => allowedMemberIds.add(v));
          const dbNorm = normalizePersonName(memberRow.full_name);
          const dbCore = extractCorePersonName(memberRow.full_name);
          if (dbNorm.length >= 4) allowedNameForms.add(dbNorm);
          if (dbCore.length >= 4) allowedNameForms.add(dbCore);
        }
      } catch {
        // ignore lookup failure; retain session cleanMemberNo
      }

      if (!owned && (allowedMemberIds.size > 0 || allowedNameForms.size > 0)) {
        let trxRows: any[] | null = null;
        const { data: rpcRows, error: rpcErr } = await supabaseAdmin.rpc('get_member_portal_transactions', {
          p_member_no: cleanMemberNo,
          p_member_name: cleanMemberName,
        });
        if (!rpcErr && Array.isArray(rpcRows)) {
          trxRows = rpcRows;
        } else if (allowedMemberIds.size > 0) {
          const { data: directRows } = await supabaseAdmin
            .from('transactions')
            .select('transaction_no, member_id, customer_name, account_name_legacy, description, bukti_url, file_url')
            .in('member_id', Array.from(allowedMemberIds))
            .limit(200);
          if (Array.isArray(directRows)) {
            trxRows = directRows;
          }
        }

        const genericAccounts = new Set([
          'dana project',
          'kas umum koperasi',
          'kas umum koperasi non anggota',
          'bank bsi',
          'bank mandiri',
          'kas besar bank',
          'kas tunai kantor pusat',
        ]);

        if (
          Array.isArray(trxRows) &&
          trxRows.some((r: any) => {
            const rowMemberId = String(r?.member_id || '').trim().toLowerCase();
            const isRealRowMemberId = Boolean(
              rowMemberId && !GENERIC_PLACEHOLDER_MEMBER_IDS.has(rowMemberId)
            );
            if (isRealRowMemberId && allowedMemberIds.size > 0 && !allowedMemberIds.has(rowMemberId)) {
              return false;
            }
            const bUrl = normalizePathRef(r?.bukti_url);
            const fUrl = normalizePathRef(r?.file_url);
            if ((bUrl && bUrl.includes(normObj)) || (fUrl && fUrl.includes(normObj))) {
              return true;
            }
            const rowTrxNo = String(r?.transaction_no || r?.id || '').trim().toLowerCase();
            const normCust = normalizePersonName(r?.customer_name);
            const coreCust = extractCorePersonName(r?.customer_name);
            const normAcc = normalizePersonName(r?.account_name_legacy);
            const coreAcc = extractCorePersonName(r?.account_name_legacy);
            const nameMatchesRow = Array.from(allowedNameForms).some((target) => {
              if (normCust.length >= 4 && (normCust === target || coreCust === target)) return true;
              if (
                normAcc.length >= 4 &&
                !genericAccounts.has(normAcc) &&
                (normAcc === target || coreAcc === target)
              ) {
                return true;
              }
              return false;
            });

            const matchesFileByTrxNo =
              rowTrxNo.length >= 6 &&
              (normObj.includes(`/${rowTrxNo}-`) ||
                normObj.includes(`/${rowTrxNo}_`) ||
                normObj.includes(`/${rowTrxNo}.`) ||
                normObj.startsWith(`${rowTrxNo}-`) ||
                normObj.startsWith(`${rowTrxNo}_`) ||
                normObj.startsWith(`${rowTrxNo}.`));

            if (matchesFileByTrxNo) {
              return Boolean(
                (isRealRowMemberId && allowedMemberIds.has(rowMemberId)) ||
                  nameMatchesRow ||
                  (cleanMemberNo && !isRealRowMemberId)
              );
            }
            return false;
          })
        ) {
          owned = true;
        }
      }

      if (!owned && cleanMemberNo) {
        const { data: invRows } = await supabaseAdmin
          .from('investment_transactions')
          .select('bukti_url, payment_proof_url')
          .ilike('member_no', cleanMemberNo);
        if (
          Array.isArray(invRows) &&
          invRows.some((r: any) => {
            const bUrl = normalizePathRef(r?.bukti_url);
            const pUrl = normalizePathRef(r?.payment_proof_url);
            return (bUrl && bUrl.includes(normObj)) || (pUrl && pUrl.includes(normObj));
          })
        ) {
          owned = true;
        }
      }

      if (!owned && (cleanMemberNo || cleanMemberName)) {
        const { data: regProof } = await supabaseAdmin.rpc('get_member_registration_proof', {
          p_member_no: cleanMemberNo,
          p_member_name: cleanMemberName,
        });
        if (typeof regProof === 'string' && normalizePathRef(regProof).includes(normObj)) {
          owned = true;
        }
      }

      if (!owned && cleanMemberNo) {
        let mRow: any = null;
        if (isUuidLike(cleanMemberNo) || /^\d+$/.test(cleanMemberNo)) {
          const { data } = await supabaseAdmin
            .from('members')
            .select('avatar_url')
            .eq('id', cleanMemberNo)
            .limit(1)
            .maybeSingle();
          mRow = data;
        }
        if (!mRow) {
          const { data } = await supabaseAdmin
            .from('members')
            .select('avatar_url')
            .ilike('member_no', cleanMemberNo)
            .limit(1)
            .maybeSingle();
          mRow = data;
        }
        if (mRow?.avatar_url && normalizePathRef(mRow.avatar_url).includes(normObj)) {
          owned = true;
        }
      }

      if (!owned) {
        return res.status(403).json({
          success: false,
          code: 'FORBIDDEN',
          error: 'Akses ditolak: Berkas bukti transfer ini bukan milik akun anggota Anda.',
        });
      }
    }

    const ttl = Math.max(60, Math.min(86400, Number(expiresIn) || 3600));
    const bucketsToTry = Array.from(
      new Set([parsed.bucket, 'bukti_transfer', 'bukti-transfer'])
    );

    // 1. Coba path persis di seluruh bucket kandidat
    for (const b of bucketsToTry) {
      const { data, error } = await supabaseAdmin.storage
        .from(b)
        .createSignedUrl(parsed.objectPath, ttl);
      if (!error && data?.signedUrl) {
        return res.json({
          success: true,
          signedUrl: data.signedUrl,
          bucket: b,
          path: parsed.objectPath,
          expiresIn: ttl,
        });
      }
    }

    // 2. Fallback cerdas: cari file pada folder yang sama / folder berdasarkan nomor transaksi (case-insensitive)
    const slashIdx = parsed.objectPath.lastIndexOf('/');
    const targetFolder = slashIdx >= 0 ? parsed.objectPath.slice(0, slashIdx) : '';
    const targetFileLower = (
      slashIdx >= 0 ? parsed.objectPath.slice(slashIdx + 1) : parsed.objectPath
    ).toLowerCase();
    const cleanTrxNo = String(transactionNo || '').trim().toLowerCase().replace(/[-_.]\d+$/, '');

    for (const b of bucketsToTry) {
      const { data: listed } = await supabaseAdmin.storage.from(b).list(targetFolder, { limit: 200 });
      if (Array.isArray(listed) && listed.length > 0) {
        const matched = listed.find((f) => {
          const nameLower = String(f.name || '').toLowerCase();
          return (
            nameLower === targetFileLower ||
            (cleanTrxNo.length >= 6 && nameLower.includes(cleanTrxNo))
          );
        });
        if (matched?.name) {
          const fullMatchedPath = targetFolder ? `${targetFolder}/${matched.name}` : matched.name;
          const { data: signedData } = await supabaseAdmin.storage
            .from(b)
            .createSignedUrl(fullMatchedPath, ttl);
          if (signedData?.signedUrl) {
            return res.json({
              success: true,
              signedUrl: signedData.signedUrl,
              bucket: b,
              path: fullMatchedPath,
              expiresIn: ttl,
            });
          }
        }
      }
    }

    return res.status(404).json({
      success: false,
      code: 'NOT_FOUND',
      error: `Berkas bukti "${parsed.objectPath}" tidak ditemukan di bucket Supabase Storage (${bucketsToTry.join(' / ')}).`,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      error: err?.message || 'Gagal membuat Signed URL.',
    });
  }
}

export async function handleMemberEnsureAuthRequest(req: any, res: any) {
  if (req.method && req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const clientIp = getClientIp(req);
    if (!checkRateLimit(`member-auth:${clientIp}`, 20, 5 * 60 * 1000)) {
      return res.status(429).json({
        success: false,
        error: 'Terlalu banyak percobaan login. Silakan tunggu beberapa menit.',
      });
    }

    const { client: supabaseAdmin, hasServiceRoleKey } = getSupabaseAdminClient();
    if (!supabaseAdmin || !hasServiceRoleKey) {
      return res.json({ success: false, skipped: true });
    }

    const body = parseJsonBody(req);
    const { username, password } = body;
    const cleanUser = String(username || '').trim();
    const cleanPass = String(password || '').trim();
    if (!cleanUser || !cleanPass) {
      return res.status(400).json({ success: false, error: 'Username dan password wajib diisi.' });
    }

    let verifiedMember: any = null;
    const { data: verifyData, error: verifyErr } = await supabaseAdmin.rpc(
      'verify_member_login',
      {
        p_username: cleanUser,
        p_password: cleanPass,
      }
    );

    if (!verifyErr && verifyData?.success && verifyData?.member) {
      verifiedMember = verifyData.member;
    } else {
      const isNumeric = /^\d+$/.test(cleanUser);
      const quotedUser = quotePostgrestValue(cleanUser);
      let memberQuery = supabaseAdmin
        .from('members')
        .select('id, member_no, full_name, username, legacy_password_hash, status');
      if (isNumeric) {
        memberQuery = memberQuery.or(
          `username.ilike.${quotedUser},member_no.ilike.${quotedUser},nik.eq.${quotedUser},id.eq.${cleanUser}`
        );
      } else {
        memberQuery = memberQuery.or(
          `username.ilike.${quotedUser},member_no.ilike.${quotedUser},nik.eq.${quotedUser}`
        );
      }
      const { data: memberRows } = await memberQuery.limit(5);
      const target = cleanUser.toLowerCase();
      const matched = (memberRows || []).find((row: any) => {
        const u = String(row.username || '').trim().toLowerCase();
        const n = String(row.member_no || '').trim().toLowerCase();
        const i = String(row.id || '').trim().toLowerCase();
        return u === target || n === target || i === target;
      });
      if (matched && matched.status !== 'NONAKTIF' && matched.status !== 'SUSPENDED') {
        const storedHash = String(matched.legacy_password_hash || '').trim();
        let passwordMatches = false;
        if (storedHash.startsWith('$2')) {
          passwordMatches = bcrypt.compareSync(cleanPass, storedHash);
        } else if (storedHash !== '' && storedHash === cleanPass) {
          passwordMatches = true;
        }
        if (passwordMatches) {
          verifiedMember = matched;
        }
      }
    }

    if (!verifiedMember) {
      return res.status(401).json({ success: false, error: 'Kredensial anggota tidak valid.' });
    }

    const m = verifiedMember;
    const memberNo = String(m.member_no || m.id || cleanUser).trim();
    const memberEmail = `${memberNo.toLowerCase()}@anggota.kopsim.id`;

    let existingUser: any = null;
    try {
      const { data: profileRow } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .ilike('member_id', memberNo)
        .limit(1)
        .maybeSingle();
      if (profileRow?.id) {
        const { data: byIdData } = await supabaseAdmin.auth.admin.getUserById(profileRow.id);
        if (byIdData?.user) {
          existingUser = byIdData.user;
        }
      }
    } catch {
      // lanjut ke listUsers
    }

    if (!existingUser) {
      for (let page = 1; page <= 5; page++) {
        const { data: existingList } = await supabaseAdmin.auth.admin.listUsers({
          page,
          perPage: 1000,
        });
        const usersArr: any[] = Array.isArray((existingList as any)?.users)
          ? (existingList as any).users
          : [];
        existingUser = usersArr.find(
          (u: any) => String(u?.email || '').toLowerCase() === memberEmail
        );
        if (existingUser || usersArr.length < 1000) break;
      }
    }

    if (!existingUser) {
      const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email: memberEmail,
        password: cleanPass,
        email_confirm: true,
        user_metadata: {
          member_no: memberNo,
          member_id: m.id,
          full_name: m.full_name,
        },
        app_metadata: {
          role: 'ANGGOTA',
          member_no: memberNo,
        },
      });
      if (createErr) {
        return res.status(500).json({ success: false, error: createErr.message });
      }
      if (created?.user?.id) {
        await supabaseAdmin.from('profiles').upsert({
          id: created.user.id,
          full_name: m.full_name,
          role: 'ANGGOTA',
          member_id: memberNo,
          username: m.username || memberNo,
        });
      }
    } else {
      await supabaseAdmin.auth.admin.updateUserById(existingUser.id, {
        password: cleanPass,
        email_confirm: true,
        user_metadata: {
          ...(existingUser.user_metadata || {}),
          member_no: memberNo,
          member_id: m.id,
          full_name: m.full_name,
        },
        app_metadata: {
          ...(existingUser.app_metadata || {}),
          role: 'ANGGOTA',
          member_no: memberNo,
        },
      });
      await supabaseAdmin.from('profiles').upsert({
        id: existingUser.id,
        full_name: m.full_name,
        role: 'ANGGOTA',
        member_id: memberNo,
        username: m.username || memberNo,
      });
    }

    return res.json({ success: true, email: memberEmail, memberNo });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Auth sync error' });
  }
}
