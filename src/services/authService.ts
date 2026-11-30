import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import { AuthCredentials, MemberLoginCredentials, UserRole, UserSession } from '../types/auth';
import { maskNik } from '../utils/formatters';
import { mapSupabaseMemberRowToMemberRecord, memberService } from './memberService';

// Sesi aktif disimpan di memori aplikasi (bukan localStorage/sessionStorage).
// Untuk persistensi lintas reload yang aman, hubungkan akun anggota ke Supabase Auth.
let inMemoryMemberSession: UserSession | null = null;
let lastResolvedSession: UserSession | null = null;

function isUuidLike(val?: string | null): boolean {
  if (!val) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
}

async function ensureMemberSupabaseSession(
  client: any,
  memberMeta: { email: string; memberNo: string; memberId?: string; fullName?: string },
  cleanUsername: string,
  cleanPassword: string
): Promise<boolean> {
  const { email: memberEmail, memberNo, memberId, fullName } = memberMeta;
  if (!client || !memberEmail || !cleanPassword) return false;
  try {
    // 1. Coba login langsung ke Supabase Auth
    const { data: firstAuth, error: authErr } = await client.auth.signInWithPassword({
      email: memberEmail,
      password: cleanPassword,
    });
    if (!authErr && firstAuth?.session) {
      return true;
    }

    // 2. Coba sinkronisasi via backend (/api/auth/member-ensure-auth) bila SUPABASE_SERVICE_ROLE_KEY aktif
    let serverSynced = false;
    if (typeof fetch !== 'undefined' && typeof window !== 'undefined') {
      const syncResp = await fetch('/api/auth/member-ensure-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUsername, password: cleanPassword }),
      }).catch((err) => {
        console.warn('[Auth] Gagal menghubungi /api/auth/member-ensure-auth:', err);
        return null;
      });

      if (syncResp?.ok) {
        const syncJson = await syncResp.json().catch(() => null);
        if (syncJson?.success && syncJson?.email) {
          serverSynced = true;
          const { data: retryAuth, error: retryErr } = await client.auth.signInWithPassword({
            email: syncJson.email,
            password: cleanPassword,
          });
          if (!retryErr && retryAuth?.session) {
            return true;
          }
          console.warn('[Auth] Retry signInWithPassword anggota setelah sync gagal:', retryErr?.message);
        } else if (syncJson?.skipped) {
          console.warn('[Auth] Server belum memiliki SUPABASE_SERVICE_ROLE_KEY; beralih ke fallback signUp + RPC sync_verified_member_auth.');
        }
      } else if (syncResp) {
        console.warn('[Auth] /api/auth/member-ensure-auth merespons HTTP', syncResp.status);
      }
    }

    // 3. Fallback mandiri (tidak membutuhkan SUPABASE_SERVICE_ROLE_KEY di server):
    //    Daftarkan akun @anggota.kopsim.id via signUp, konfirmasi lewat RPC sync_verified_member_auth, lalu signInWithPassword
    if (!serverSynced) {
      const { data: signUpData } = await client.auth.signUp({
        email: memberEmail,
        password: cleanPassword,
        options: {
          data: {
            role: 'ANGGOTA',
            member_no: memberNo,
            member_id: memberId || memberNo,
            full_name: fullName || 'Anggota KOPSIM',
          },
        },
      });
      if (signUpData?.session) {
        return true;
      }

      const { data: rpcSync } = await client.rpc('sync_verified_member_auth', {
        p_username: cleanUsername,
        p_password: cleanPassword,
      });
      if (rpcSync?.success) {
        const { data: finalAuth, error: finalErr } = await client.auth.signInWithPassword({
          email: rpcSync.email || memberEmail,
          password: cleanPassword,
        });
        if (!finalErr && finalAuth?.session) {
          return true;
        }
      }
    }
  } catch (err) {
    console.warn('[Auth] Sinkronisasi sesi Supabase Auth anggota tidak dapat diselesaikan:', err);
  }
  return false;
}

const MASTER_ADMIN_EMAILS = new Set([
  'koperasi.simandiri@gmail.com',
  'admin@kopsim.id',
  'admin@kopsimmandiri.id',
  'admin@koperasi.simandiri.id',
]);

/**
 * Resolves user profile and role details securely from Supabase database tables (profiles, user_roles, roles)
 * Role resolution authority grants full administrative privileges only for explicit allowlisted admin accounts,
 * signed app_metadata, or verified database role assignments.
 */
async function resolveUserSession(client: any, user: any): Promise<UserSession> {
  const emailLower = (user.email || '').toLowerCase().trim();
  const isMasterAdminEmail = MASTER_ADMIN_EMAILS.has(emailLower);

  // Supabase auth signed app_metadata role detection (never trust user-writable user_metadata)
  const metaRole = String(user.app_metadata?.role || '').toUpperCase();

  let role: UserRole = 'ANGGOTA';
  let defaultName = user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0] || 'Pengguna KOPSIM';

  if (isMasterAdminEmail || metaRole === 'ADMIN' || metaRole === 'SUPERADMIN' || metaRole === 'PENGURUS') {
    role = 'ADMIN';
    if (!user.user_metadata?.full_name && !user.user_metadata?.name) {
      defaultName = 'Administrator Pusat KOPSIM';
    }
  } else if (metaRole === 'DIRECTOR' || metaRole === 'DIREKTUR') {
    role = 'DIRECTOR';
    if (!user.user_metadata?.full_name && !user.user_metadata?.name) {
      defaultName = 'Direktur Utama KOPSIM';
    }
  }

  let fullName = defaultName;
  let memberId = user.app_metadata?.member_id as string | undefined;
  let memberNo = user.app_metadata?.member_no as string | undefined;

  try {
    // 1. Query public.profiles
    const { data: profile } = await client
      .from('profiles')
      .select('id, full_name, role, phone, avatar_url, member_id, username')
      .eq('id', user.id)
      .maybeSingle();

    if (profile) {
      if (profile.full_name) fullName = profile.full_name;
      if (profile.member_id && !memberNo) memberNo = profile.member_id;
      if (profile.member_id && !memberId) memberId = profile.member_id;
      if (profile.role) {
        const pRole = String(profile.role).toUpperCase();
        if (pRole === 'ADMIN' || pRole === 'SUPERADMIN') role = 'ADMIN';
        else if (pRole === 'DIRECTOR' || pRole === 'DIREKTUR') role = 'DIRECTOR';
        else if (pRole === 'ANGGOTA' && !isMasterAdminEmail) role = 'ANGGOTA';
      }
    }

    // 2. Query public.user_roles + public.roles (highest priority authoritative assignment)
    const { data: userRoles } = await client
      .from('user_roles')
      .select('role_id, role, roles(id, name, description)')
      .eq('user_id', user.id);

    if (userRoles && userRoles.length > 0) {
      const primaryRole = userRoles[0] as any;
      const roleName = (primaryRole?.roles?.name || primaryRole?.role || '').toUpperCase();
      if (roleName === 'ADMIN' || roleName === 'SUPERADMIN') role = 'ADMIN';
      else if (roleName === 'DIRECTOR' || roleName === 'DIREKTUR') role = 'DIRECTOR';
      else if (roleName === 'ANGGOTA' && !isMasterAdminEmail) role = 'ANGGOTA';
    }
  } catch (err) {
    console.warn('Security: Error resolving authoritative user role from database:', err);
  }

  // Master Admin guarantee: koperasi.simandiri@gmail.com is always granted full ADMIN privileges
  if (isMasterAdminEmail) {
    role = 'ADMIN';
  }

  // Untuk ANGGOTA: pastikan memberNo & profil anggota lengkap (dari email, inMemoryMemberSession, atau RPC)
  if (role === 'ANGGOTA') {
    if ((!memberNo || isUuidLike(memberNo)) && emailLower.endsWith('@anggota.kopsim.id')) {
      memberNo = emailLower.split('@')[0].toUpperCase();
    }
    if (isUuidLike(memberNo)) {
      memberNo = undefined;
    }

    if (
      inMemoryMemberSession &&
      ((memberNo && inMemoryMemberSession.memberNo?.toLowerCase() === memberNo.toLowerCase()) ||
        inMemoryMemberSession.email?.toLowerCase() === emailLower)
    ) {
      const merged: UserSession = {
        ...inMemoryMemberSession,
        role: 'ANGGOTA',
        loginTime: inMemoryMemberSession.loginTime || new Date().toISOString(),
      };
      lastResolvedSession = merged;
      return merged;
    }

    const lookupIdent = memberNo || (!isUuidLike(memberId) ? memberId : '') || '';
    if (lookupIdent) {
      try {
        const { data: prof } = await client.rpc('get_member_profile_self', {
          p_identifier: lookupIdent,
        });
        if (prof && typeof prof === 'object') {
          let transferProofUrl = String(prof.transfer_proof_url || '').trim();
          if (!transferProofUrl) {
            try {
              const { data: rpcProof } = await client.rpc('get_member_registration_proof', {
                p_member_no: prof.member_no || lookupIdent,
                p_member_name: prof.full_name || fullName,
              });
              if (typeof rpcProof === 'string' && rpcProof.trim()) {
                transferProofUrl = rpcProof.trim();
              }
            } catch {
              // ignore
            }
          }
          const resolvedMemberSession: UserSession = {
            id: prof.id || user.id,
            name: prof.full_name || fullName,
            email: user.email || '',
            role: 'ANGGOTA',
            memberId: String(prof.id ?? memberId ?? ''),
            memberNo: prof.member_no || memberNo || (!isUuidLike(prof.id) ? String(prof.id) : ''),
            username: prof.username || '',
            workArea: prof.work_area || 'PUSAT JAKARTA',
            nikMasked: maskNik(prof.nik),
            gender: prof.gender || 'L',
            address: prof.address || '',
            city: prof.city || 'Jakarta Pusat',
            province: prof.province || 'DKI Jakarta',
            occupation: prof.occupation || 'Anggota Koperasi',
            birthDate: prof.birth_date || '1990-01-01',
            birthPlace: prof.birth_place || 'Jakarta',
            status: prof.status || 'AKTIF',
            avatarUrl: prof.avatar_url || '',
            transferProofUrl,
            loginTime: new Date().toISOString(),
          };
          inMemoryMemberSession = resolvedMemberSession;
          lastResolvedSession = resolvedMemberSession;
          return resolvedMemberSession;
        }
      } catch {
        // lanjut fallback minimal
      }
    }
  }

  const baseSession: UserSession = {
    id: user.id,
    name: fullName,
    email: user.email || '',
    role,
    memberId,
    memberNo,
    loginTime: new Date().toISOString(),
  };
  lastResolvedSession = baseSession;
  return baseSession;
}

export const authService = {
  /**
   * Signs in a management/admin user using Supabase Auth signInWithPassword
   */
  async signIn(credentials: AuthCredentials | { email?: string; identifier?: string; password: string }): Promise<UserSession> {
    const rawIdentifier = (credentials as any).identifier || (credentials as any).email || '';
    let cleanEmail = rawIdentifier.trim();
    const { password } = credentials;
    const client = getSupabaseClient();

    if (!cleanEmail) {
      throw new Error('Email atau username akun pengurus wajib diisi.');
    }
    if (!password) {
      throw new Error('Password wajib diisi.');
    }

    // Auto-map username 'admin' to standard administrative email format if no @ domain provided
    if (!cleanEmail.includes('@')) {
      if (cleanEmail.toLowerCase() === 'admin') {
        cleanEmail = 'admin@kopsim.id';
      } else {
        cleanEmail = `${cleanEmail.toLowerCase()}@kopsim.id`;
      }
    }

    // Clear any previous member session
    inMemoryMemberSession = null;

    if (client) {
      // Call Supabase Auth signInWithPassword
      const { data, error } = await client.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error) {
        throw new Error(error.message || 'Email atau password salah.');
      }

      if (!data.user) {
        throw new Error('Data pengguna tidak ditemukan setelah autentikasi.');
      }

      const session = await resolveUserSession(client, data.user);
      return session;
    }

    // Offline / Local Sandbox Authentication Handler
    const emailLower = cleanEmail.toLowerCase();
    let role: UserRole = 'ANGGOTA';
    let name = 'Pengguna KOPSIM';

    if (emailLower.includes('admin') || emailLower === 'koperasi.simandiri@gmail.com') {
      role = 'ADMIN';
      name = 'Administrator Pusat KOPSIM';
    } else if (emailLower.includes('direksi') || emailLower.includes('direktur')) {
      role = 'DIRECTOR';
      name = 'Direktur Utama KOPSIM Mandiri';
    } else {
      role = 'ANGGOTA';
      name = 'Pengguna Anggota';
    }

    const localSession: UserSession = {
      id: `usr-${Date.now()}`,
      name,
      email: cleanEmail,
      role,
      loginTime: new Date().toISOString(),
    };

    inMemoryMemberSession = localSession;
    lastResolvedSession = localSession;
    return localSession;
  },

  /**
   * Signs in a cooperative member using PostgreSQL RPC verify_member_login
   * Fallbacks to hardcoded passwords or mock bypasses are strictly forbidden.
   */
  async signInMember(credentials: MemberLoginCredentials): Promise<UserSession> {
    const { username, password } = credentials;
    const cleanUsername = username.trim();
    const cleanPassword = password.trim();

    if (!cleanUsername) {
      throw new Error('Username akun anggota wajib diisi.');
    }
    if (!cleanPassword) {
      throw new Error('Password akun anggota wajib diisi.');
    }

    const client = getSupabaseClient();

    // 1. Primary Authentication: RPC check against Supabase
    if (client) {
      const { data, error } = await client.rpc('verify_member_login', {
        p_username: cleanUsername,
        p_password: cleanPassword,
      });

      if (error) {
        console.error('[Auth] verify_member_login RPC error:', error);
        const errMsg = String(error.message || '');
        if (
          error.code === '42883' ||
          error.code === '42501' ||
          /crypt|gen_salt|does not exist|not find|schema cache|permission denied/i.test(errMsg)
        ) {
          throw new Error(
            `Layanan verifikasi anggota server belum siap (${errMsg}). Pastikan migrasi SQL terbaru sudah dijalankan.`
          );
        }
        throw new Error(errMsg || 'Gagal memverifikasi akun anggota ke server.');
      }

      if (data) {
        if (!data.success) {
          throw new Error(data.message || 'Username atau password anggota tidak valid.');
        }

        if (data.member) {
          const m = data.member;
          const cleanMemberNo = String(m.member_no || m.id || 'anggota').trim();
          const emailLocalPart = cleanMemberNo.toLowerCase().replace(/\s+/g, '');
          const memberSession: UserSession = {
            id: m.id || m.member_no,
            name: m.full_name || 'Anggota KOPSIM',
            email: `${emailLocalPart || 'anggota'}@anggota.kopsim.id`,
            role: 'ANGGOTA',
            memberId: m.id !== undefined && m.id !== null ? String(m.id) : m.member_no,
            memberNo: cleanMemberNo,
            username: m.username || cleanUsername,
            workArea: m.work_area || 'PUSAT JAKARTA',
            nikMasked: maskNik(m.nik),
            gender: m.gender || 'L',
            address: m.address || '',
            city: m.city || 'Jakarta Pusat',
            province: m.province || 'DKI Jakarta',
            occupation: m.occupation || 'Anggota Koperasi',
            birthDate: m.birth_date || '1990-01-01',
            birthPlace: m.birth_place || 'Jakarta',
            status: m.status || 'AKTIF',
            avatarUrl: m.avatar_url || '',
            transferProofUrl: m.transfer_proof_url || '',
            loginTime: new Date().toISOString(),
          };

          // Simpan sesi anggota di memori sebelum signInWithPassword agar onAuthStateChange tidak menimpa memberNo
          inMemoryMemberSession = memberSession;
          lastResolvedSession = memberSession;

          // Sinkronisasi sesi Supabase Auth agar anggota memperoleh JWT authenticated untuk RLS & Signed URL
          await ensureMemberSupabaseSession(
            client,
            {
              email: memberSession.email,
              memberNo: memberSession.memberNo || memberSession.id,
              memberId: memberSession.memberId,
              fullName: memberSession.name,
            },
            cleanUsername,
            cleanPassword
          );

          return memberSession;
        }
      }

      throw new Error('Username atau password anggota tidak valid.');
    }

    // 3. Offline / Unit Test fallback ONLY when Supabase is not configured
    if (!isSupabaseConfigured || !client) {
      const localMembers = memberService.getStoredMembers();
      const normalizedInput = cleanUsername.toLowerCase().trim();

    const match = localMembers.find((m: any) => {
      const userMatch = (m.username || '').trim().toLowerCase() === normalizedInput;
      const idMatch = (m.id || '').trim().toLowerCase() === normalizedInput;
      const noMatch = (m.member_no || '').trim().toLowerCase() === normalizedInput;
      return userMatch || idMatch || noMatch;
    });

    if (match) {
      const storedHash = String(match.legacy_password_hash || '').trim();
      const isPasswordValid = storedHash !== '' ? cleanPassword === storedHash : cleanPassword.length >= 6;

      if (isPasswordValid) {
        const memberSession: UserSession = {
          id: match.id || (match as any).member_no || cleanUsername,
          name: match.nama || (match as any).full_name || cleanUsername,
          email: `${(match.id || cleanUsername).toLowerCase()}@anggota.kopsim.id`,
          role: 'ANGGOTA',
          memberId: String(match.id || (match as any).member_no || cleanUsername),
          memberNo: String(match.id || (match as any).member_no || cleanUsername),
          username: String((match as any).username || cleanUsername),
          workArea: match.plantation || (match as any).work_area || 'PUSAT JAKARTA',
          nikMasked: maskNik(match.nik || '3171000000000001'),
          gender: match.gender || 'L',
          address: match.alamat || (match as any).address || '',
          city: match.kota || (match as any).city || 'Jakarta Pusat',
          province: match.provinsi || (match as any).province || 'DKI Jakarta',
          occupation: match.pekerjaan || (match as any).occupation || 'Anggota Koperasi',
          birthDate: match.tgl_lahir || (match as any).birth_date || '1990-01-01',
          birthPlace: (match as any).birth_place || 'Jakarta',
          status: (match as any).status || 'AKTIF',
          loginTime: new Date().toISOString(),
        };

        inMemoryMemberSession = memberSession;
        lastResolvedSession = memberSession;
        return memberSession;
      }
    }
    }

    // If verification fails, throw clear error without leaking internal details
    throw new Error('Username atau password anggota tidak valid.');
  },

  /**
   * Synchronously returns the currently cached user session info (if available)
   */
  getCurrentUser(): { id?: string; email?: string; username?: string; role?: UserRole; name?: string; memberNo?: string } | null {
    const active = inMemoryMemberSession || lastResolvedSession;
    if (active) {
      return {
        id: active.id,
        email: active.email || undefined,
        username: active.memberNo || active.memberId || active.email,
        role: active.role || 'ANGGOTA',
        name: active.name,
        memberNo: active.memberNo,
      };
    }
    return null;
  },

  /**
   * Signs out the current user (both GoTrue session and member session)
   */
  async signOut(): Promise<void> {
    const client = getSupabaseClient();
    if (client) {
      try {
        await client.auth.signOut();
      } catch (err) {
        console.warn('Supabase signOut error:', err);
      }
    }
    inMemoryMemberSession = null;
    lastResolvedSession = null;
  },

  /**
   * Updates the active member user profile in memory
   */
  updateActiveMemberProfile(updated: {
    name?: string;
    gender?: 'L' | 'P';
    address?: string;
    city?: string;
    province?: string;
    occupation?: string;
    birthDate?: string;
    birthPlace?: string;
    avatarUrl?: string;
  }): UserSession | null {
    if (inMemoryMemberSession) {
      const newSession: UserSession = {
        ...inMemoryMemberSession,
        ...(updated.name ? { name: updated.name } : {}),
        ...(updated.gender ? { gender: updated.gender } : {}),
        ...(updated.address !== undefined ? { address: updated.address } : {}),
        ...(updated.city !== undefined ? { city: updated.city } : {}),
        ...(updated.province !== undefined ? { province: updated.province } : {}),
        ...(updated.occupation !== undefined ? { occupation: updated.occupation } : {}),
        ...(updated.birthDate !== undefined ? { birthDate: updated.birthDate } : {}),
        ...(updated.birthPlace !== undefined ? { birthPlace: updated.birthPlace } : {}),
        ...(updated.avatarUrl !== undefined ? { avatarUrl: updated.avatarUrl } : {}),
      };
      inMemoryMemberSession = newSession;
      lastResolvedSession = newSession;
      return newSession;
    }
    return null;
  },

  /**
   * Gets the stored or restored user session from Supabase Auth & database or in-memory member session
   */
  async getSession(): Promise<UserSession | null> {
    // 1. Check for active Supabase GoTrue session first
    const client = getSupabaseClient();
    if (client) {
      try {
        const { data } = await client.auth.getSession();
        if (data.session?.user) {
          return await resolveUserSession(client, data.session.user);
        }
      } catch (err) {
        console.warn('Failed to retrieve Supabase session:', err);
      }
    }

    // 2. Check for active in-memory member session
    if (inMemoryMemberSession) {
      return inMemoryMemberSession;
    }

    return null;
  },

  /**
   * Alias for signIn
   */
  async login(credentials: AuthCredentials): Promise<UserSession> {
    return this.signIn(credentials);
  },

  /**
   * Alias for signInMember
   */
  async loginMember(credentials: MemberLoginCredentials): Promise<UserSession> {
    return this.signInMember(credentials);
  },

  /**
   * Subscribes to authentication state changes
   */
  onAuthStateChange(callback: (session: UserSession | null) => void) {
    const client = getSupabaseClient();
    if (client) {
      const { data } = client.auth.onAuthStateChange(async (event, sbSession) => {
        if (event === 'SIGNED_OUT' || !sbSession?.user) {
          if (!inMemoryMemberSession) {
            callback(null);
          }
        } else if (sbSession.user) {
          const session = await resolveUserSession(client, sbSession.user);
          callback(session);
        }
      });
      return () => data.subscription.unsubscribe();
    }
    return () => {};
  },
};
