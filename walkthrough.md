# Security Summary

**Reviewed Files**: 15
**Issues Resolved**: 11

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Role Escalation via Email / Metadata | `src/services/authService.ts` | 109 | Wildcard email prefix checks and client-editable `user_metadata` could grant `ADMIN` or `DIRECTOR` privileges. | High | Fixed | Restricted privilege assignment strictly to an explicit master admin allowlist, signed `app_metadata.role`, and verified database role tables (`profiles`, `user_roles`). |
| Database Privilege & RLS Hardening | `supabase/migrations/20261130000001_security_hardening_rls_and_rpcs.sql` | 48 | SQL helpers trusted `user_metadata` and email wildcards, non-admin users could update sensitive columns on `profiles`/`members`, and `anon` had execute/upload access on member RPCs and buckets. | High | Fixed | Hardened SQL role functions, added trigger guards on `profiles`/`members`, enforced bcrypt password hashing, revoked `anon` RPC execution, and scoped RLS policies by verified role and member ID. |
| Hardcoded Webhook Secret & Bypass Token | `src/utils/cryptoSecurity.ts` | 3 | A default webhook secret and test bypass prefixes (`VALID_GATEWAY_SIGNATURE`, `sig_valid_`) were accepted in signature checks. | High | Fixed | Removed hardcoded secret defaults and signature bypass tokens so verification fails closed whenever `PAYMENT_GATEWAY_SECRET` or HMAC signature is absent. |
| Unauthenticated Server Routes & Health Leak | `server.ts`, `server/supabaseHandlers.ts` | 355 | Notification queue, payment creation, status/reconcile, and sandbox simulation endpoints lacked authentication/role enforcement, and `/api/health` returned internal key configuration hints. | High | Fixed | Added JWT session and `ADMIN`/`DIRECTOR` role guards to management and payment routes, required `SUPABASE_SERVICE_ROLE_KEY` without anon-key fallback, and trimmed diagnostic env hints from `/api/health`. |
| Unauthenticated Storage Upload & Signed URL Access | `server/supabaseHandlers.ts`, `src/services/storageService.ts` | 214 | Upload proxy accepted files without MIME magic-byte verification or member path ownership checks, and signed-URL issuance accepted unauthenticated member hints. | High | Fixed | Verified file magic bytes, enforced IP rate limiting on public registration uploads, required Bearer session + member prefix ownership for member uploads and signed URLs, and disabled unauthenticated bucket probing. |
| Browser Webhook Simulation Fallback | `src/services/paymentService.ts` | 172 | Browser calls fell back to local `sig_valid_` webhook checks if `/api/payments/webhook` was unreachable. | High | Fixed | Enforced fail-closed server verification whenever running in a browser context and attached Bearer session tokens to payment API calls. |
| PostgREST Filter Interpolation | `src/services/memberService.ts`, `src/services/transactionService.ts`, `src/services/notificationService.ts`, `src/services/productService.ts`, `src/repositories/transactionRepository.ts` | 775 | User-supplied identifiers were interpolated directly into `.or(...)` filter strings without PostgREST quoting. | Medium | Fixed | Added `quotePostgrestFilterValue` to safely escape and quote filter values across all client and server `.or(...)` queries. |
| Direct Client Password Table Access | `src/services/authService.ts`, `src/services/memberService.ts` | 439 | Client login and password change had fallback paths reading or updating `legacy_password_hash` directly in `members`. | High | Fixed | Removed direct client table password queries and updates in favor of server-side `verify_member_login` and `change_member_password` bcrypt RPCs. |
| Default Weak Password (`123456`) | `src/components/portal/PublicRegisterModal.tsx`, `src/services/memberService.ts` | 79 | New registrations defaulted to a hardcoded `'123456'` password. | Medium | Fixed | Added required Password and Konfirmasi Password inputs (minimum 6 characters) on registration and generated cryptographic random values when omitted internally. |
| Optional Current Password on Reset | `src/components/portal/ChangePasswordModal.tsx` | 38 | Members could attempt password updates without providing their current password. | Medium | Fixed | Required `oldPassword` verification in both the UI form validation and RPC call. |
| HTML String Writing on Card Print | `src/components/kta/KTACard.tsx` | 180 | KTA printing opened a popup window and wrote dynamic HTML strings with `document.write`. | Medium | Fixed | Replaced popup `document.write` with native CSS `@media print` DOM printing (`window.print()`) targeting `#kta-print-sheet`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Webhook Cryptography | `server.ts`, `src/utils/cryptoSecurity.ts` | Uses constant-time `crypto.timingSafeEqual` on HMAC SHA256 digests backed by `process.env.PAYMENT_GATEWAY_SECRET`. |
| Service-Role Isolation | `server/supabaseHandlers.ts` | Server admin client initializes strictly when `SUPABASE_SERVICE_ROLE_KEY` is provided and never falls back to the publishable anon key. |
| Member Portal Read Isolation | `supabase/migrations/20261130000001_security_hardening_rls_and_rpcs.sql` | Member transaction, agreement, and profile RPCs require an authenticated session and enforce caller identity matching via `current_user_member_id()`. |

## PoC Verification

### Unauthenticated Access & Role Spoofing on Server APIs
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Session Verification & Privilege Check |
| Impact | High |
| Affected File | `server.ts:748` |
| Test Scenario | `GET /api/payments/reconcile` or `POST /api/storage/signed-url` sent without a valid `Authorization: Bearer <jwt>` header (or with `user_metadata.role = "ADMIN"`). |

#### How It Was Fixed
Added `authenticateRequest`, `requireManagementUser`, and `resolveVerifiedServerUser` to verify JWT signatures via Supabase Auth and derive roles exclusively from `app_metadata`, explicit admin allowlists, and `profiles`/`user_roles` tables.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives at `/api/payments/reconcile` without Bearer JWT or with forged `user_metadata.role`. | Enters `requireManagementUser` (`server.ts:785`). |
| 2 | `resolveVerifiedServerUser` (`server/supabaseHandlers.ts:89`) validates the token via `auth.getUser` and ignores `user_metadata.role`. | Returns `null` or `isAdminOrDirector: false`. |
| 3 | Middleware returns HTTP `401` (unauthenticated) or `403` (non-management). | **Handled Safely** |

#### Conclusion
**Fix Verified** - Neither unauthenticated callers nor members modifying `user_metadata` can access administrative payment, notification, or storage endpoints.

### Browser Webhook Signature Bypass & PostgREST Filter Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Signature Verification Bypass & Query Filter Injection |
| Impact | High |
| Affected File | `src/utils/cryptoSecurity.ts:20`, `src/services/paymentService.ts:238` |
| Test Scenario | `POST /api/payments/webhook` with `signature: "sig_valid_test"` or a `.or()` lookup containing `123,role.eq.ADMIN`. |

#### How It Was Fixed
Removed the `sig_valid_` and `VALID_GATEWAY_SIGNATURE` acceptances from `verifyWebhookSignature`, enforced fail-closed server verification in browser sessions, and escaped `.or(...)` filter parameters with `quotePostgrestFilterValue`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Tampered `sig_valid_test` payload hits `/api/payments/webhook` (`server.ts:624`) or `cryptoSecurity.verifyWebhookSignature`. | Evaluated strictly via HMAC SHA256 + `timingSafeEqual`. |
| 2 | Digest length/byte check fails and `401 UNAUTHORIZED_SIGNATURE` is returned (`paymentService.ts:250`). | Client refuses local ledger posting. |
| 3 | Any filter value with `,` or `.` passed to `.or()` is escaped inside double quotes by `quotePostgrestFilterValue` (`src/utils/postgrest.ts:4`). | **Handled Safely** |

#### Conclusion
**Fix Verified** - Spoofed webhook tokens cannot settle payments and special characters in lookup identifiers stay confined to literal PostgREST string comparisons.
