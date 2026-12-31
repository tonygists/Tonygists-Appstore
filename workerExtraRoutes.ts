/**
 * Extended Cloudflare Worker / Pages Functions API Handlers
 * Implements APK extraction, reviews, generic D1/R2 document collections (/api/db/*),
 * R2 status/test/recovery, analytics telemetry, storage settings, fraud reports, and backups.
 */

import { analyzeApkBinary } from "./src/lib/apkBinaryParser";
import { ensureD1DatabaseInitialized } from "./d1SchemaInitializer";
import {
  normalizeToIsoTimestamp,
  normalizeFraudStatus,
  pickFraudReportTimestamp,
} from "./src/lib/dateFormat";
import {
  ALL_PERMISSIONS,
  VALID_ROLES,
  isProtectedOwnerEmail,
  normalizeUserRole,
  validateAndSanitizePermissions,
  getDefaultPermissionsForRole,
  hydrateUserPermissions,
  syncPermissionsToLegacy,
  hasUserPermission,
} from "./src/lib/permissions";
import {
  EMAIL_REGEX,
  resolveResendConfig,
  sendResendEmail,
  buildTransactionalEmailHtml,
} from "./src/lib/emailService";
import {
  LAGOS_TIMEZONE,
  getLagosDateString,
  getLagosQuickBoundaries,
  resolveLagosDateRange,
  getBucketKeyForTimestamp,
} from "./src/lib/lagosTime";
import {
  cleanR2ObjectKey,
  collectAppOwnedR2Keys,
  buildAppR2Prefixes,
  buildProtectedR2KeySet,
  classifyR2ApkObject,
  extractAppFolderIdFromKey,
} from "./src/lib/r2KeyUtils";
import {
  isD1QuotaError,
  recordD1QuotaError,
  isD1QuotaCooldownActive,
  createD1QuotaExceededResponse,
  buildPublicCacheKey,
  readFromMultiLayerCache,
  writeJsonToMultiLayerCache,
  invalidateMultiLayerCache,
  isLikelyBotUserAgent,
  shouldThrottleKey,
  getCachedAuthUserRow,
  setCachedAuthUserRow,
  invalidateAuthUserCache,
  getCachedMfaRow,
  setCachedMfaRow,
  invalidateMfaUserCache,
  getCachedKvValue,
  setCachedKvValue,
  invalidateKvValueCache,
  getCachedAppOwnership,
  setCachedAppOwnership,
} from "./src/lib/d1Optimization";
import bcryptjs from "bcryptjs";
import {
  handleMfaApiRoute,
  enforceMfaOnProtectedRequest,
  verifyMfaSessionProof,
  type MfaStorageAdapter,
  type UserTwoFactorRow,
  type MfaChallengeRow,
} from "./src/lib/mfaService";
import {
  handleCountdownAdminApi,
  handleCountdownPublicApi,
  type CountdownDbRow,
  type CountdownStorageAdapter,
} from "./src/lib/countdownService";
import {
  handlePopupAdminApi,
  handlePopupPublicApi,
  canCallerManagePopups,
  type PopupDbRow,
  type PopupStorageAdapter,
} from "./src/lib/popupService";
import {
  DEFAULT_AUTO_REVIEW_SETTINGS,
  computeCommentFingerprint,
  isReservedReviewerName,
  isRoboticMetadataReview,
  normalizeReviewerName,
  sanitizeLanguage,
  sanitizeReviewStatus,
  clampRating,
  type AppMetadataForPrompt,
  type AppReviewStats,
  type AutoReviewSettings,
  type ReviewGenerationJob,
  type ReviewerNameRecord,
} from "./src/lib/autoReviewConfig";
import {
  handleAutoReviewApiRoute,
  formatReviewRow,
  callCloudflareWorkersAi,
  callGeminiInteractionsRest,
  type AutoReviewStorageAdapter,
  type ReviewDbRow,
  type ReviewListQuery,
} from "./src/lib/autoReviewService";

export interface WorkerEnv {
  DB: D1Database;
  APPS_BUCKET?: R2Bucket;
  BUCKET?: R2Bucket;
  R2_PUBLIC_URL?: string;
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;
  RESEND_API_KEY?: string;
  RESEND_KEY?: string;
  RESEND_SECRET?: string;
  RESEND_FROM_EMAIL?: string;
  RESEND_SENDER_EMAIL?: string;
  EMAIL_API_KEY?: string;
  EMAIL_FROM?: string;
  MFA_ENCRYPTION_KEY?: string;
  TOTP_ENCRYPTION_SECRET?: string;
  AI?: any;
  GEMINI_API_KEY?: string;
  REVIEW_QUEUE?: any;
  TURNSTILE_SECRET_KEY?: string;
  ASSETS?: Fetcher | {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  };
}

const FIREBASE_PROJECT_ID = "tonygists-app-store-ad00c";
const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

const OWNERSHIP_SCOPED_PERMISSIONS = new Set([
  "apps.edit_own",
  "apps.upload_apk",
  "apps.manage_versions",
  "apps.manage_releases",
  "analytics.view_own",
]);

const KNOWN_PERMISSION_INPUT_KEYS = new Set<string>();
for (const p of ALL_PERMISSIONS) {
  KNOWN_PERMISSION_INPUT_KEYS.add(p.id);
  if (p.legacyKey) KNOWN_PERMISSION_INPUT_KEYS.add(p.legacyKey);
  if (p.legacyPrivilegeKey) KNOWN_PERMISSION_INPUT_KEYS.add(p.legacyPrivilegeKey);
}

let cachedJwks: { keys: any[]; fetchedAt: number } | null = null;

function safeParseJson<T>(val: any, fallback: T): T {
  if (val === null || val === undefined || val === "") return fallback;
  if (typeof val === "object") return val as T;
  try {
    return JSON.parse(String(val)) as T;
  } catch {
    return fallback;
  }
}

export function formatUserProfileRow(row: any): any {
  if (!row || typeof row !== "object") return null;
  const uid = String(row.id || row.uid || "").trim();
  const email = String(row.email || "").trim().toLowerCase();
  const role = normalizeUserRole(row.role, email);
  const rawPerms = safeParseJson<Record<string, any> | null>(row.permissions, null);
  const rawPrivs = safeParseJson<Record<string, any> | null>(row.admin_privileges ?? row.adminPrivileges, null);
  const hydrated = hydrateUserPermissions(role, rawPerms, rawPrivs);
  const synced = syncPermissionsToLegacy(hydrated);

  return {
    uid,
    id: uid,
    email,
    displayName: String(row.display_name || row.displayName || (email ? email.split("@")[0] : "User")),
    photoURL: String(row.photo_url || row.photoURL || ""),
    role,
    permissions: synced.permissions,
    adminPrivileges: synced.adminPrivileges,
    accountStatus: String(row.account_status || row.accountStatus || "active"),
    emailVerified: row.email_verified !== undefined ? Boolean(row.email_verified) : true,
    isPremium: Boolean(row.is_premium || row.isPremium) || role === "super_admin",
    wishlist: safeParseJson<string[]>(row.wishlist, []),
    downloads: safeParseJson<string[]>(row.downloads, []),
    purchases: safeParseJson<string[]>(row.purchases, []),
    bio: String(row.bio || ""),
    website: String(row.website || ""),
    developerName: String(row.developer_name || row.developerName || ""),
    lastActive: String(row.last_active || row.lastActive || row.updated_at || ""),
    migratedToR2At: String(row.migrated_to_r2_at || row.migratedToR2At || ""),
    createdAt: String(row.created_at || row.createdAt || ""),
    updatedAt: String(row.updated_at || row.updatedAt || ""),
  };
}

function decodeBase64UrlToUint8Array(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson(input: string): any {
  const bytes = decodeBase64UrlToUint8Array(input);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function fetchFirebaseJwks(forceRefresh = false): Promise<any[]> {
  if (!forceRefresh && cachedJwks && Date.now() - cachedJwks.fetchedAt < 3600_000) {
    return cachedJwks.keys;
  }
  const res = await fetch(FIREBASE_JWKS_URL);
  if (!res.ok) {
    throw new Error(`Failed to load Firebase public verification keys (HTTP ${res.status})`);
  }
  const data: any = await res.json();
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  cachedJwks = { keys, fetchedAt: Date.now() };
  return keys;
}

export async function verifyFirebaseIdToken(token: string): Promise<{ uid: string; email: string; authTimeSec?: number; firebaseSecondFactor?: string | null }> {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed JWT token.");
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);

  if (header?.alg !== "RS256" || !header?.kid) {
    throw new Error("Unsupported token algorithm or missing key id.");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload?.exp !== "number" || payload.exp < nowSec - 30) {
    throw new Error("Authentication token has expired.");
  }
  if (payload?.aud !== FIREBASE_PROJECT_ID) {
    throw new Error("Invalid token audience.");
  }
  if (payload?.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error("Invalid token issuer.");
  }

  let keys = await fetchFirebaseJwks(false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchFirebaseJwks(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error("Unable to find matching Firebase verification key.");
  }

  const cryptoKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const signedBytes = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signatureBytes = decodeBase64UrlToUint8Array(sigB64);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, signatureBytes, signedBytes);
  if (!valid) {
    throw new Error("Invalid token signature.");
  }

  const uid = String(payload.user_id || payload.sub || "").trim();
  const email = String(payload.email || "").trim().toLowerCase();
  if (!uid) {
    throw new Error("Token missing user identifier.");
  }
  const authTimeSec = typeof payload.auth_time === "number" ? payload.auth_time : undefined;
  const firebaseSecondFactor =
    typeof payload?.firebase?.sign_in_second_factor === "string"
      ? payload.firebase.sign_in_second_factor
      : null;
  return { uid, email, authTimeSec, firebaseSecondFactor };
}

async function hashWorkerPasswordPbkdf2(password: string, salt = "tonygists-d1-auth-salt-v1"): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits", "deriveKey"]
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: enc.encode(salt),
      iterations: 100000,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
  const exported = await crypto.subtle.exportKey("raw", key);
  return Array.from(new Uint8Array(exported))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function createWorkerMfaAdapter(env: WorkerEnv): MfaStorageAdapter {
  return {
    getMasterKeyFromEnv: () => String(env.MFA_ENCRYPTION_KEY || env.TOTP_ENCRYPTION_SECRET || "").trim(),
    getKvValue: async (col, id) => {
      const cached = getCachedKvValue(col, id);
      if (cached.hit) return cached.value;
      if (isD1QuotaCooldownActive()) return null;
      try {
        const row: any = await env.DB.prepare("SELECT data FROM kv_documents WHERE collection = ? AND id = ? LIMIT 1")
          .bind(col, id)
          .first();
        const val = row?.data ? String(row.data) : null;
        if (val !== null || col === "_internal") {
          setCachedKvValue(col, id, val, col === "_internal" ? 300_000 : 60_000);
        }
        return val;
      } catch (err) {
        if (isD1QuotaError(err)) recordD1QuotaError(err);
        return null;
      }
    },
    setKvValue: async (col, id, data) => {
      invalidateKvValueCache(col, id);
      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO kv_documents (collection, id, data, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
      )
        .bind(col, id, data, now)
        .run();
      setCachedKvValue(col, id, data, col === "_internal" ? 300_000 : 60_000);
    },
    setKvValueIfAbsent: async (col, id, data) => {
      invalidateKvValueCache(col, id);
      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO kv_documents (collection, id, data, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(collection, id) DO NOTHING`
      )
        .bind(col, id, data, now)
        .run();
    },
    getTwoFactorByUser: async (uid, email) => {
      const cached = getCachedMfaRow(uid, email);
      if (cached.hit) return (cached.row as UserTwoFactorRow) || null;
      if (isD1QuotaCooldownActive()) return null;
      const normEmail = String(email || "").trim().toLowerCase();
      try {
        const row: any = await env.DB.prepare(
          "SELECT * FROM user_two_factor WHERE user_id = ? OR (email != '' AND LOWER(email) = LOWER(?)) LIMIT 1"
        )
          .bind(uid, normEmail)
          .first();
        setCachedMfaRow(uid, normEmail, row || null, 60_000);
        return (row as UserTwoFactorRow) || null;
      } catch (err) {
        if (isD1QuotaError(err)) recordD1QuotaError(err);
        return null;
      }
    },
    upsertTwoFactorRow: async (row) => {
      invalidateMfaUserCache(row.user_id, row.email);
      await env.DB.prepare(
        `INSERT INTO user_two_factor (
          user_id, email, enabled, method, firebase_mfa_uid,
          active_secret_enc, pending_secret_enc, pending_expires_at, pending_created_at,
          last_used_step, pending_last_used_step, recovery_codes_json, recovery_codes_remaining,
          failed_attempts, locked_until, last_reauth_at, enrolled_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          email = excluded.email,
          enabled = excluded.enabled,
          method = excluded.method,
          firebase_mfa_uid = excluded.firebase_mfa_uid,
          active_secret_enc = excluded.active_secret_enc,
          pending_secret_enc = excluded.pending_secret_enc,
          pending_expires_at = excluded.pending_expires_at,
          pending_created_at = excluded.pending_created_at,
          last_used_step = excluded.last_used_step,
          pending_last_used_step = excluded.pending_last_used_step,
          recovery_codes_json = excluded.recovery_codes_json,
          recovery_codes_remaining = excluded.recovery_codes_remaining,
          failed_attempts = excluded.failed_attempts,
          locked_until = excluded.locked_until,
          last_reauth_at = excluded.last_reauth_at,
          enrolled_at = excluded.enrolled_at,
          updated_at = excluded.updated_at`
      )
        .bind(
          row.user_id,
          row.email || "",
          row.enabled ? 1 : 0,
          row.method || "totp",
          row.firebase_mfa_uid ?? null,
          row.active_secret_enc ?? null,
          row.pending_secret_enc ?? null,
          row.pending_expires_at ?? null,
          row.pending_created_at ?? null,
          Number(row.last_used_step ?? -1),
          Number(row.pending_last_used_step ?? -1),
          row.recovery_codes_json || "[]",
          Number(row.recovery_codes_remaining ?? 0),
          Number(row.failed_attempts ?? 0),
          row.locked_until ?? null,
          row.last_reauth_at ?? null,
          row.enrolled_at ?? null,
          row.updated_at || new Date().toISOString()
        )
        .run();
      setCachedMfaRow(row.user_id, row.email, row, 60_000);
    },
    getChallengeById: async (id) => {
      const row: any = await env.DB.prepare("SELECT * FROM mfa_challenges WHERE id = ? LIMIT 1")
        .bind(id)
        .first()
        .catch(() => null);
      return (row as MfaChallengeRow) || null;
    },
    insertChallenge: async (row) => {
      await env.DB.prepare(
        `INSERT INTO mfa_challenges (id, user_id, email, challenge_type, expires_at, used, attempts, created_at, verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          row.id,
          row.user_id,
          row.email || "",
          row.challenge_type || "login",
          row.expires_at,
          row.used ? 1 : 0,
          Number(row.attempts || 0),
          row.created_at,
          row.verified_at ?? null
        )
        .run();
    },
    updateChallenge: async (id, patch) => {
      if (patch.used !== undefined && patch.verified_at !== undefined) {
        await env.DB.prepare("UPDATE mfa_challenges SET used = ?, verified_at = ? WHERE id = ?")
          .bind(patch.used ? 1 : 0, patch.verified_at, id)
          .run();
      } else if (patch.attempts !== undefined) {
        await env.DB.prepare("UPDATE mfa_challenges SET attempts = ? WHERE id = ?")
          .bind(Number(patch.attempts), id)
          .run();
      }
    },
    verifyFirebaseTokenAuthTime: async (token, expectedUid, expectedEmail) => {
      try {
        const verified = await verifyFirebaseIdToken(token);
        const uidOk = verified.uid === expectedUid;
        const emailOk = Boolean(expectedEmail && verified.email === expectedEmail.toLowerCase().trim());
        if (!uidOk && !emailOk) return { ok: false };
        return { ok: true, authTimeSec: verified.authTimeSec };
      } catch {
        return { ok: false };
      }
    },
    verifyPassword: async (uid, email, password) => {
      const userRow: any = await env.DB.prepare(
        "SELECT password_hash FROM users WHERE id = ? OR (email != '' AND LOWER(email) = LOWER(?)) LIMIT 1"
      )
        .bind(uid, email)
        .first()
        .catch(() => null);
      const storedHash = String(userRow?.password_hash || "").trim();
      if (!storedHash) return false;
      if (storedHash.startsWith("$2")) {
        return bcryptjs.compareSync(password, storedHash);
      }
      const computed = await hashWorkerPasswordPbkdf2(password);
      return computed === storedHash;
    },
    writeAuditLog: async ({ actorId, actorEmail, action, details }) => {
      await env.DB.prepare(
        "INSERT INTO audit_logs (id, admin_id, admin_email, action, details, timestamp) VALUES (?, ?, ?, ?, ?, ?)"
      )
        .bind(
          `mfa_audit_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
          actorId,
          actorEmail,
          action,
          details,
          new Date().toISOString()
        )
        .run()
        .catch(() => {});
    },
  };
}

export function createWorkerCountdownAdapter(env: WorkerEnv): CountdownStorageAdapter {
  return {
    listCountdowns: async () => {
      const { results } = await env.DB.prepare(
        "SELECT * FROM countdown_events ORDER BY is_default DESC, updated_at DESC"
      )
        .all()
        .catch(() => ({ results: [] }));
      return (results || []) as unknown as CountdownDbRow[];
    },
    getCountdownByIdOrSlug: async (idOrSlug: string) => {
      const clean = String(idOrSlug || "").trim();
      if (!clean) return null;
      const row = await env.DB.prepare(
        "SELECT * FROM countdown_events WHERE id = ? OR LOWER(slug) = LOWER(?) LIMIT 1"
      )
        .bind(clean, clean)
        .first()
        .catch(() => null);
      return (row as unknown as CountdownDbRow) || null;
    },
    getDefaultCountdown: async () => {
      const row = await env.DB.prepare(
        "SELECT * FROM countdown_events WHERE is_default = 1 AND is_active = 1 AND published = 1 ORDER BY updated_at DESC LIMIT 1"
      )
        .first()
        .catch(() => null);
      return (row as unknown as CountdownDbRow) || null;
    },
    insertCountdown: async (row: CountdownDbRow) => {
      await env.DB.prepare(`
        INSERT INTO countdown_events (
          id, slug, title, description, category, target_date, timezone, completion_message,
          theme, gradient_preset, custom_gradient, background_color, text_color, accent_color,
          background_image_url, background_image_key, show_branding, branding_text, branding_url,
          allowed_domains, is_active, published, is_default, scheduled_publish_at,
          created_by, updated_by, created_at, updated_at, published_at, version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
        .bind(
          row.id,
          row.slug,
          row.title,
          row.description,
          row.category,
          row.target_date,
          row.timezone,
          row.completion_message,
          row.theme,
          row.gradient_preset,
          row.custom_gradient,
          row.background_color,
          row.text_color,
          row.accent_color,
          row.background_image_url,
          row.background_image_key,
          row.show_branding,
          row.branding_text,
          row.branding_url,
          row.allowed_domains,
          row.is_active,
          row.published,
          row.is_default,
          row.scheduled_publish_at,
          row.created_by,
          row.updated_by,
          row.created_at,
          row.updated_at,
          row.published_at,
          row.version
        )
        .run();
    },
    updateCountdown: async (row: CountdownDbRow) => {
      await env.DB.prepare(`
        UPDATE countdown_events SET
          slug = ?, title = ?, description = ?, category = ?, target_date = ?, timezone = ?,
          completion_message = ?, theme = ?, gradient_preset = ?, custom_gradient = ?,
          background_color = ?, text_color = ?, accent_color = ?,
          background_image_url = ?, background_image_key = ?,
          show_branding = ?, branding_text = ?, branding_url = ?, allowed_domains = ?,
          is_active = ?, published = ?, is_default = ?, scheduled_publish_at = ?,
          updated_by = ?, updated_at = ?, published_at = ?, version = ?
        WHERE id = ?
      `)
        .bind(
          row.slug,
          row.title,
          row.description,
          row.category,
          row.target_date,
          row.timezone,
          row.completion_message,
          row.theme,
          row.gradient_preset,
          row.custom_gradient,
          row.background_color,
          row.text_color,
          row.accent_color,
          row.background_image_url,
          row.background_image_key,
          row.show_branding,
          row.branding_text,
          row.branding_url,
          row.allowed_domains,
          row.is_active,
          row.published,
          row.is_default,
          row.scheduled_publish_at,
          row.updated_by,
          row.updated_at,
          row.published_at,
          row.version,
          row.id
        )
        .run();
    },
    clearDefaultExcept: async (id: string) => {
      await env.DB.prepare("UPDATE countdown_events SET is_default = 0 WHERE id != ?")
        .bind(id)
        .run();
    },
    deleteCountdown: async (id: string) => {
      await env.DB.prepare("DELETE FROM countdown_events WHERE id = ?").bind(id).run();
    },
    isBackgroundKeyReferencedElsewhere: async (key: string, excludeId: string) => {
      const clean = String(key || "").trim();
      if (!clean) return false;
      const row: any = await env.DB.prepare(
        "SELECT id FROM countdown_events WHERE background_image_key = ? AND id != ? LIMIT 1"
      )
        .bind(clean, excludeId)
        .first()
        .catch(() => null);
      return Boolean(row?.id);
    },
    deleteR2Key: async (key: string) => {
      const clean = cleanKey(key);
      if (!clean || !clean.startsWith("countdowns/")) return;
      try {
        const bucket = resolveBucket(env);
        await bucket.delete(clean);
      } catch {}
    },
    logAudit: async (entry) => {
      const auditId = `cd_audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await env.DB.prepare(
        "INSERT INTO audit_logs (id, admin_id, admin_email, action, details, timestamp) VALUES (?, ?, ?, ?, ?, ?)"
      )
        .bind(auditId, entry.actorId, entry.actorEmail, entry.action, entry.details, new Date().toISOString())
        .run()
        .catch(() => {});
    },
  };
}

export function createWorkerPopupAdapter(env: WorkerEnv): PopupStorageAdapter {
  return {
    listPopups: async () => {
      const { results } = await env.DB.prepare(
        "SELECT * FROM website_popups ORDER BY updated_at DESC"
      )
        .all()
        .catch(() => ({ results: [] }));
      return (results || []) as unknown as PopupDbRow[];
    },
    getPopupById: async (id: string) => {
      const clean = String(id || "").trim();
      if (!clean) return null;
      const row = await env.DB.prepare(
        "SELECT * FROM website_popups WHERE id = ? LIMIT 1"
      )
        .bind(clean)
        .first()
        .catch(() => null);
      return (row as unknown as PopupDbRow) || null;
    },
    insertPopup: async (row: PopupDbRow) => {
      await env.DB.prepare(`
        INSERT INTO website_popups (
          id, title, business_name, headline, description, banner_image, banner_image_key,
          logo, logo_key, button_text, button_action_type, button_destination, email_subject,
          popup_status, display_delay, display_frequency, start_date, end_date,
          background_color, button_color, button_text_color, text_color, font_family,
          border_radius, popup_width, popup_max_height, overlay_opacity,
          show_business_header, open_in_new_tab, close_on_backdrop, close_on_escape,
          created_by, updated_by, created_at, updated_at, published_at, version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
        .bind(
          row.id,
          row.title,
          row.business_name,
          row.headline,
          row.description,
          row.banner_image,
          row.banner_image_key,
          row.logo,
          row.logo_key,
          row.button_text,
          row.button_action_type,
          row.button_destination,
          row.email_subject,
          row.popup_status,
          row.display_delay,
          row.display_frequency,
          row.start_date,
          row.end_date,
          row.background_color,
          row.button_color,
          row.button_text_color,
          row.text_color,
          row.font_family,
          row.border_radius,
          row.popup_width,
          row.popup_max_height,
          row.overlay_opacity,
          row.show_business_header,
          row.open_in_new_tab,
          row.close_on_backdrop,
          row.close_on_escape,
          row.created_by,
          row.updated_by,
          row.created_at,
          row.updated_at,
          row.published_at,
          row.version
        )
        .run();
    },
    updatePopup: async (row: PopupDbRow) => {
      await env.DB.prepare(`
        UPDATE website_popups SET
          title = ?, business_name = ?, headline = ?, description = ?, banner_image = ?, banner_image_key = ?,
          logo = ?, logo_key = ?, button_text = ?, button_action_type = ?, button_destination = ?, email_subject = ?,
          popup_status = ?, display_delay = ?, display_frequency = ?, start_date = ?, end_date = ?,
          background_color = ?, button_color = ?, button_text_color = ?, text_color = ?, font_family = ?,
          border_radius = ?, popup_width = ?, popup_max_height = ?, overlay_opacity = ?,
          show_business_header = ?, open_in_new_tab = ?, close_on_backdrop = ?, close_on_escape = ?,
          updated_by = ?, updated_at = ?, published_at = ?, version = ?
        WHERE id = ?
      `)
        .bind(
          row.title,
          row.business_name,
          row.headline,
          row.description,
          row.banner_image,
          row.banner_image_key,
          row.logo,
          row.logo_key,
          row.button_text,
          row.button_action_type,
          row.button_destination,
          row.email_subject,
          row.popup_status,
          row.display_delay,
          row.display_frequency,
          row.start_date,
          row.end_date,
          row.background_color,
          row.button_color,
          row.button_text_color,
          row.text_color,
          row.font_family,
          row.border_radius,
          row.popup_width,
          row.popup_max_height,
          row.overlay_opacity,
          row.show_business_header,
          row.open_in_new_tab,
          row.close_on_backdrop,
          row.close_on_escape,
          row.updated_by,
          row.updated_at,
          row.published_at,
          row.version,
          row.id
        )
        .run();
    },
    deletePopup: async (id: string) => {
      await env.DB.prepare("DELETE FROM website_popups WHERE id = ?").bind(id).run();
    },
    isAssetKeyReferencedElsewhere: async (key: string, excludeId: string) => {
      const clean = String(key || "").trim();
      if (!clean) return false;
      const row: any = await env.DB.prepare(
        "SELECT id FROM website_popups WHERE (banner_image_key = ? OR logo_key = ?) AND id != ? LIMIT 1"
      )
        .bind(clean, clean, excludeId)
        .first()
        .catch(() => null);
      return Boolean(row?.id);
    },
    deleteR2Key: async (key: string) => {
      const clean = cleanKey(key);
      if (!clean || !clean.startsWith("popups/")) return;
      try {
        const bucket = resolveBucket(env);
        await bucket.delete(clean);
      } catch {}
    },
    logAudit: async (entry) => {
      const auditId = `pop_audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await env.DB.prepare(
        "INSERT INTO audit_logs (id, admin_id, admin_email, action, details, timestamp) VALUES (?, ?, ?, ?, ?, ?)"
      )
        .bind(auditId, entry.actorId, entry.actorEmail, entry.action, entry.details, new Date().toISOString())
        .run()
        .catch(() => {});
    },
  };
}

function parseWorkerJsonStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x || "").trim()).filter(Boolean);
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((x) => String(x || "").trim()).filter(Boolean);
    } catch {
      return raw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    }
  }
  return [];
}

function mapWorkerAppMeta(row: any): AppMetadataForPrompt {
  return {
    id: String(row.id || ""),
    name: String(row.name || row.id || "Unknown App"),
    description: String(row.description || row.short_description || ""),
    shortDescription: String(row.short_description || ""),
    fullDescription: String(row.full_description || row.long_description || ""),
    category: String(row.category || "Android App"),
    developer: String(row.developer || "Tonygists Media and Tech Hub"),
    version: String(row.version || "1.0"),
    apkFileSize: String(row.apk_file_size || ""),
    minAndroid: String(row.min_android || "Android 8.0+"),
    targetAndroid: String(row.target_android || "Android 14"),
    keyFeatures: parseWorkerJsonStringArray(row.key_features),
    permissions: parseWorkerJsonStringArray(row.permissions_required),
    price: Number(row.price || 0),
    isFree: row.is_free === undefined ? true : Boolean(row.is_free),
    tags: parseWorkerJsonStringArray(row.tags),
  };
}

function emptyWorkerReviewStats(appId: string): AppReviewStats {
  return {
    appId,
    totalPublished: 0,
    totalAiEditorial: 0,
    totalSystemEditorial: 0,
    totalOfficialEditorial: 0,
    totalCustomer: 0,
    totalPending: 0,
    totalDrafts: 0,
    totalRejected: 0,
    averageRating: 0,
    distribution: [0, 0, 0, 0, 0],
  };
}

function mapWorkerStatsRow(appId: string, row: any): AppReviewStats {
  const totalPublished = Number(row?.total_published || 0);
  const avgRaw = totalPublished > 0 ? Number(row?.avg_rating || 0) : 0;
  return {
    appId,
    totalPublished,
    totalAiEditorial: Number(row?.total_ai_editorial || 0),
    totalSystemEditorial: Number(row?.total_system_editorial || 0),
    totalOfficialEditorial: Number(row?.total_official_editorial || 0),
    totalCustomer: Number(row?.total_customer || 0),
    totalPending: Number(row?.total_pending || 0),
    totalDrafts: Number(row?.total_drafts || 0),
    totalRejected: Number(row?.total_rejected || 0),
    averageRating: totalPublished > 0 ? Math.round(avgRaw * 10) / 10 : 0,
    distribution: [
      Number(row?.star_1 || 0),
      Number(row?.star_2 || 0),
      Number(row?.star_3 || 0),
      Number(row?.star_4 || 0),
      Number(row?.star_5 || 0),
    ],
  };
}

const WORKER_REVIEW_STATS_SQL = `
  COUNT(CASE WHEN status = 'published' THEN 1 END) AS total_published,
  COUNT(CASE WHEN status = 'published' AND (ai_generated = 1 OR review_type = 'ai_editorial') THEN 1 END) AS total_ai_editorial,
  COUNT(CASE WHEN status = 'published' AND ai_generated = 0 AND review_type = 'system_editorial' THEN 1 END) AS total_system_editorial,
  COUNT(CASE WHEN status = 'published' AND ai_generated = 0 AND review_type = 'editorial' THEN 1 END) AS total_official_editorial,
  COUNT(CASE WHEN status = 'published' AND ai_generated = 0 AND review_type = 'customer' AND is_editorial = 0 THEN 1 END) AS total_customer,
  COUNT(CASE WHEN status = 'pending' THEN 1 END) AS total_pending,
  COUNT(CASE WHEN status = 'draft' THEN 1 END) AS total_drafts,
  COUNT(CASE WHEN status = 'rejected' THEN 1 END) AS total_rejected,
  AVG(CASE WHEN status = 'published' THEN rating END) AS avg_rating,
  COUNT(CASE WHEN status = 'published' AND ROUND(rating) <= 1 THEN 1 END) AS star_1,
  COUNT(CASE WHEN status = 'published' AND ROUND(rating) = 2 THEN 1 END) AS star_2,
  COUNT(CASE WHEN status = 'published' AND ROUND(rating) = 3 THEN 1 END) AS star_3,
  COUNT(CASE WHEN status = 'published' AND ROUND(rating) = 4 THEN 1 END) AS star_4,
  COUNT(CASE WHEN status = 'published' AND ROUND(rating) >= 5 THEN 1 END) AS star_5
`;

function mapWorkerJobRow(row: any): ReviewGenerationJob {
  return {
    id: String(row.id || ""),
    jobType: row.job_type === "bulk" ? "bulk" : "single",
    targetAppIds: parseWorkerJsonStringArray(row.target_app_ids),
    requestedPerApp: Number(row.requested_per_app || 1),
    writingStyle: String(row.writing_style || "Professional"),
    language: String(row.language || "English"),
    status: (["queued", "processing", "completed", "partial", "failed"].includes(row.status) ? row.status : "queued") as ReviewGenerationJob["status"],
    totalTargetCount: Number(row.total_target_count || 0),
    generatedCount: Number(row.generated_count || 0),
    failedCount: Number(row.failed_count || 0),
    appsTotal: Number(row.apps_total || 0),
    appsProcessed: Number(row.apps_processed || 0),
    provider: String(row.provider || ""),
    model: String(row.model || ""),
    errorSummary: String(row.error_summary || ""),
    createdBy: String(row.created_by || ""),
    createdByEmail: String(row.created_by_email || ""),
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || row.created_at || new Date().toISOString()),
    completedAt: row.completed_at ? String(row.completed_at) : null,
  };
}

export function createWorkerAutoReviewAdapter(env: WorkerEnv): AutoReviewStorageAdapter {
  return {
    listApps: async () => {
      const res = await env.DB.prepare(
        "SELECT id, name, description, short_description, full_description, long_description, category, developer, version, apk_file_size, min_android, target_android, key_features, permissions_required, price, is_free FROM apps ORDER BY name ASC"
      ).all().catch(() => ({ results: [] }));
      return ((res?.results || []) as any[]).map(mapWorkerAppMeta);
    },
    getAppById: async (id: string) => {
      const row = await env.DB.prepare(
        "SELECT id, name, description, short_description, full_description, long_description, category, developer, version, apk_file_size, min_android, target_android, key_features, permissions_required, price, is_free FROM apps WHERE LOWER(id) = LOWER(?) LIMIT 1"
      ).bind(id).first().catch(() => null);
      return row ? mapWorkerAppMeta(row) : null;
    },
    listReviews: async (query: ReviewListQuery) => {
      const where: string[] = [];
      const args: any[] = [];
      if (query.appId && query.appId !== "all") {
        where.push("LOWER(app_id) = LOWER(?)");
        args.push(query.appId);
      }
      if (query.status && query.status !== "all") {
        where.push("status = ?");
        args.push(query.status);
      }
      if (query.reviewType && query.reviewType !== "all") {
        if (query.reviewType === "editorial_all") {
          where.push("(review_type IN ('editorial', 'ai_editorial', 'system_editorial') OR is_editorial = 1 OR ai_generated = 1)");
        } else {
          where.push("review_type = ?");
          args.push(query.reviewType);
        }
      }
      if (query.aiGenerated === "true" || query.aiGenerated === "1") {
        where.push("(ai_generated = 1 OR review_type = 'ai_editorial')");
      } else if (query.aiGenerated === "false" || query.aiGenerated === "0") {
        where.push("(ai_generated = 0 AND review_type != 'ai_editorial')");
      }
      if (query.rating && query.rating >= 1 && query.rating <= 5) {
        where.push("ROUND(rating) = ?");
        args.push(Math.round(query.rating));
      }
      if (query.date && /^\d{4}-\d{2}-\d{2}$/.test(query.date.trim())) {
        where.push("SUBSTR(created_at, 1, 10) = ?");
        args.push(query.date.trim());
      }
      if (query.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(query.dateFrom.trim())) {
        where.push("SUBSTR(created_at, 1, 10) >= ?");
        args.push(query.dateFrom.trim());
      }
      if (query.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(query.dateTo.trim())) {
        where.push("SUBSTR(created_at, 1, 10) <= ?");
        args.push(query.dateTo.trim());
      }
      if (query.search && query.search.trim()) {
        const q = `%${query.search.trim().toLowerCase()}%`;
        where.push(
          "(LOWER(id) LIKE ? OR LOWER(COALESCE(reviewer_name, user_name, '')) LIKE ? OR LOWER(COALESCE(comment, '')) LIKE ? OR LOWER(COALESCE(app_id, '')) LIKE ? OR LOWER(app_id) IN (SELECT LOWER(id) FROM apps WHERE LOWER(name) LIKE ? OR LOWER(COALESCE(category, '')) LIKE ?))"
        );
        args.push(q, q, q, q, q, q);
      }
      const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
      let orderSql = "ORDER BY created_at DESC";
      if (query.sort === "oldest") orderSql = "ORDER BY created_at ASC";
      else if (query.sort === "highest") orderSql = "ORDER BY rating DESC, created_at DESC";
      else if (query.sort === "lowest") orderSql = "ORDER BY rating ASC, created_at DESC";
      else if (query.sort === "helpful") orderSql = "ORDER BY helpful_count DESC, created_at DESC";

      const limit = Math.max(1, Math.min(200, Number(query.limit || 25)));
      const page = Math.max(1, Number(query.page || 1));
      const offset = (page - 1) * limit;

      const cntRow: any = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM reviews ${whereSql}`).bind(...args).first().catch(() => null);
      const res = await env.DB.prepare(`SELECT * FROM reviews ${whereSql} ${orderSql} LIMIT ? OFFSET ?`).bind(...args, limit, offset).all().catch(() => ({ results: [] }));
      return { rows: (res?.results || []) as ReviewDbRow[], total: Number(cntRow?.cnt || 0) };
    },
    getReviewById: async (id: string) => {
      const row = await env.DB.prepare("SELECT * FROM reviews WHERE id = ? LIMIT 1").bind(id).first().catch(() => null);
      return (row as ReviewDbRow) || null;
    },
    insertReview: async (row: ReviewDbRow) => {
      await env.DB.prepare(
        `INSERT INTO reviews (
          id, app_id, user_id, user_name, reviewer_name, user_email, rating, comment,
          helpful_count, is_editorial, editorial_title, review_type, ai_generated, status,
          writing_style, language, comment_hash, generation_job_id, approved_at, approved_by,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        row.id, row.app_id, row.user_id, row.user_name, row.reviewer_name, row.user_email,
        row.rating, row.comment, row.helpful_count, row.is_editorial, row.editorial_title,
        row.review_type, row.ai_generated, row.status, row.writing_style, row.language,
        row.comment_hash, row.generation_job_id, row.approved_at, row.approved_by,
        row.created_at, row.updated_at
      ).run();
    },
    updateReview: async (id: string, patch: Partial<ReviewDbRow>) => {
      const keys = Object.keys(patch) as Array<keyof ReviewDbRow>;
      if (keys.length === 0) return;
      const setClause = keys.map((k) => `${k} = ?`).join(", ");
      const values = keys.map((k) => (patch[k] === undefined ? null : patch[k]));
      await env.DB.prepare(`UPDATE reviews SET ${setClause} WHERE id = ?`).bind(...values, id).run();
    },
    deleteReview: async (id: string) => {
      await env.DB.prepare("DELETE FROM reviews WHERE id = ?").bind(id).run();
    },
    deleteReviewsByApp: async (appId: string) => {
      const res = await env.DB.prepare("SELECT id FROM reviews WHERE LOWER(app_id) = LOWER(?)").bind(appId).all().catch(() => ({ results: [] }));
      const ids = ((res?.results || []) as any[]).map((r) => String(r.id)).filter(Boolean);
      if (ids.length === 0) {
        return { deletedIds: [], deletedCount: 0, failedItems: [] };
      }
      try {
        // Use atomic D1 batch delete scoped strictly by app_id
        if (typeof env.DB.batch === "function") {
          await env.DB.batch([
            env.DB.prepare("DELETE FROM reviews WHERE LOWER(app_id) = LOWER(?)").bind(appId),
          ]);
        } else {
          await env.DB.prepare("DELETE FROM reviews WHERE LOWER(app_id) = LOWER(?)").bind(appId).run();
        }
        return { deletedIds: ids, deletedCount: ids.length, failedItems: [] };
      } catch {
        const deletedIds: string[] = [];
        const failedItems: Array<{ id: string; reason: string }> = [];
        for (const id of ids) {
          try {
            await env.DB.prepare("DELETE FROM reviews WHERE id = ? AND LOWER(app_id) = LOWER(?)").bind(id, appId).run();
            deletedIds.push(id);
          } catch (err: any) {
            failedItems.push({ id, reason: err?.message || "Database delete failed." });
          }
        }
        return { deletedIds, deletedCount: deletedIds.length, failedItems };
      }
    },
    getAppReviewStats: async (appId: string) => {
      const row = await env.DB.prepare(`SELECT ${WORKER_REVIEW_STATS_SQL} FROM reviews WHERE LOWER(app_id) = LOWER(?)`).bind(appId).first().catch(() => null);
      return row ? mapWorkerStatsRow(appId, row) : emptyWorkerReviewStats(appId);
    },
    syncAppAggregates: async (appId: string) => {
      const row = await env.DB.prepare(`SELECT ${WORKER_REVIEW_STATS_SQL} FROM reviews WHERE LOWER(app_id) = LOWER(?)`).bind(appId).first().catch(() => null);
      const stats = row ? mapWorkerStatsRow(appId, row) : emptyWorkerReviewStats(appId);
      const nextAvg = stats.totalPublished > 0 ? stats.averageRating : 5.0;
      await env.DB.prepare("UPDATE apps SET reviews_count = ?, average_rating = ? WHERE LOWER(id) = LOWER(?)").bind(stats.totalPublished, nextAvg, appId).run().catch(() => {});
      return stats;
    },
    getAllAppsReviewStats: async () => {
      const res = await env.DB.prepare(`SELECT app_id, ${WORKER_REVIEW_STATS_SQL} FROM reviews GROUP BY LOWER(app_id)`).all().catch(() => ({ results: [] }));
      return ((res?.results || []) as any[]).map((r) => mapWorkerStatsRow(String(r.app_id || ""), r));
    },
    getExistingCommentHashesForApp: async (appId: string) => {
      const res = await env.DB.prepare("SELECT comment_hash, comment FROM reviews WHERE LOWER(app_id) = LOWER(?)").bind(appId).all().catch(() => ({ results: [] }));
      const out = new Set<string>();
      for (const r of (res?.results || []) as any[]) {
        if (r.comment_hash) out.add(String(r.comment_hash));
        else if (r.comment) out.add(computeCommentFingerprint(String(r.comment)));
      }
      return out;
    },
    getAllNormalizedReviewerNames: async () => {
      const out = new Set<string>();
      const [regRes, revRes] = await Promise.all([
        env.DB.prepare("SELECT normalized_name FROM reviewer_names").all().catch(() => ({ results: [] })),
        env.DB.prepare("SELECT reviewer_name, user_name FROM reviews").all().catch(() => ({ results: [] })),
      ]);
      for (const r of (regRes?.results || []) as any[]) {
        if (r.normalized_name) out.add(String(r.normalized_name));
      }
      for (const r of (revRes?.results || []) as any[]) {
        const n = normalizeReviewerName(String(r.reviewer_name || r.user_name || ""));
        if (n) out.add(n);
      }
      return out;
    },
    listReviewerNames: async (params) => {
      const where: string[] = [];
      const args: any[] = [];
      if (params.search && params.search.trim()) {
        where.push("LOWER(display_name) LIKE ?");
        args.push(`%${params.search.trim().toLowerCase()}%`);
      }
      if (params.appId && params.appId !== "all") {
        where.push("LOWER(COALESCE(app_id, '')) = LOWER(?)");
        args.push(params.appId);
      }
      const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
      const limit = Math.max(1, Math.min(200, Number(params.limit || 50)));
      const page = Math.max(1, Number(params.page || 1));
      const offset = (page - 1) * limit;
      const cntRow: any = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM reviewer_names ${whereSql}`).bind(...args).first().catch(() => null);
      const res = await env.DB.prepare(`SELECT * FROM reviewer_names ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`).bind(...args, limit, offset).all().catch(() => ({ results: [] }));
      return {
        total: Number(cntRow?.cnt || 0),
        rows: ((res?.results || []) as any[]).map((r) => ({
          id: String(r.id),
          displayName: String(r.display_name),
          normalizedName: String(r.normalized_name),
          appId: r.app_id ? String(r.app_id) : null,
          reviewId: r.review_id ? String(r.review_id) : null,
          source: r.source === "manual" ? "manual" : "auto",
          createdAt: String(r.created_at || new Date().toISOString()),
        })) as ReviewerNameRecord[],
      };
    },
    getReviewerNameById: async (id: string) => {
      const r: any = await env.DB.prepare("SELECT * FROM reviewer_names WHERE id = ? LIMIT 1").bind(id).first().catch(() => null);
      if (!r) return null;
      return {
        id: String(r.id),
        displayName: String(r.display_name),
        normalizedName: String(r.normalized_name),
        appId: r.app_id ? String(r.app_id) : null,
        reviewId: r.review_id ? String(r.review_id) : null,
        source: r.source === "manual" ? "manual" : "auto",
        createdAt: String(r.created_at || new Date().toISOString()),
      };
    },
    insertReviewerName: async (rec: ReviewerNameRecord) => {
      await env.DB.prepare(
        "INSERT INTO reviewer_names (id, display_name, normalized_name, app_id, review_id, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).bind(rec.id, rec.displayName, rec.normalizedName, rec.appId, rec.reviewId, rec.source, rec.createdAt).run();
    },
    updateReviewerName: async (id: string, displayName: string, normalizedName: string) => {
      await env.DB.prepare("UPDATE reviewer_names SET display_name = ?, normalized_name = ? WHERE id = ?").bind(displayName, normalizedName, id).run();
    },
    deleteReviewerName: async (id: string) => {
      await env.DB.prepare("DELETE FROM reviewer_names WHERE id = ?").bind(id).run();
    },
    createJob: async (job: ReviewGenerationJob) => {
      await env.DB.prepare(
        `INSERT INTO review_generation_jobs (
          id, job_type, target_app_ids, requested_per_app, writing_style, language, status,
          total_target_count, generated_count, failed_count, apps_total, apps_processed,
          provider, model, error_summary, created_by, created_by_email, created_at, updated_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        job.id, job.jobType, JSON.stringify(job.targetAppIds), job.requestedPerApp,
        job.writingStyle, job.language, job.status, job.totalTargetCount,
        job.generatedCount, job.failedCount, job.appsTotal, job.appsProcessed,
        job.provider, job.model, job.errorSummary, job.createdBy, job.createdByEmail,
        job.createdAt, job.updatedAt, job.completedAt
      ).run();
    },
    updateJob: async (job: ReviewGenerationJob) => {
      await env.DB.prepare(
        `UPDATE review_generation_jobs SET
          status = ?, generated_count = ?, failed_count = ?, apps_processed = ?,
          provider = ?, model = ?, error_summary = ?, updated_at = ?, completed_at = ?
        WHERE id = ?`
      ).bind(
        job.status, job.generatedCount, job.failedCount, job.appsProcessed,
        job.provider, job.model, job.errorSummary, job.updatedAt, job.completedAt, job.id
      ).run();
    },
    getJob: async (id: string) => {
      const row = await env.DB.prepare("SELECT * FROM review_generation_jobs WHERE id = ? LIMIT 1").bind(id).first().catch(() => null);
      return row ? mapWorkerJobRow(row) : null;
    },
    listJobs: async (limit: number) => {
      const res = await env.DB.prepare("SELECT * FROM review_generation_jobs ORDER BY created_at DESC LIMIT ?").bind(Math.max(1, Math.min(100, limit))).all().catch(() => ({ results: [] }));
      return ((res?.results || []) as any[]).map(mapWorkerJobRow);
    },
    getSettings: async () => {
      try {
        const row: any = await env.DB.prepare("SELECT data_json FROM kv_documents WHERE collection = 'settings' AND id = 'auto_review' LIMIT 1").first().catch(() => null);
        if (row?.data_json) {
          return { ...DEFAULT_AUTO_REVIEW_SETTINGS, ...JSON.parse(String(row.data_json)) };
        }
      } catch {}
      return { ...DEFAULT_AUTO_REVIEW_SETTINGS };
    },
    saveSettings: async (settings: AutoReviewSettings) => {
      const now = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO kv_documents (collection, id, data_json, updated_at)
         VALUES ('settings', 'auto_review', ?, ?)
         ON CONFLICT(collection, id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`
      ).bind(JSON.stringify(settings), now).run();
    },
    logAudit: async (entry) => {
      const auditId = `rev_audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await env.DB.prepare(
        "INSERT INTO audit_logs (id, admin_id, admin_email, action, details, timestamp) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(auditId, entry.actorId, entry.actorEmail, entry.action, entry.details, new Date().toISOString()).run().catch(() => {});
    },
    getProviderStatus: () => {
      const geminiConfigured = Boolean(String(env.GEMINI_API_KEY || "").trim());
      const workersAiConfigured = Boolean(env.AI && typeof env.AI.run === "function");
      const queueConfigured = Boolean(env.REVIEW_QUEUE && typeof env.REVIEW_QUEUE.send === "function");
      const turnstileConfigured = Boolean(String(env.TURNSTILE_SECRET_KEY || "").trim());
      const missingNotes: string[] = [];
      if (!geminiConfigured && !workersAiConfigured) {
        missingNotes.push("External AI providers are optional — the built-in local editorial engine is active and requires no API key.");
      }
      if (!queueConfigured) {
        missingNotes.push("REVIEW_QUEUE binding is optional — bulk jobs will run inline with live progress tracking.");
      }
      return {
        configured: true,
        localEngineAvailable: true,
        geminiConfigured,
        workersAiConfigured,
        queueConfigured,
        turnstileConfigured,
        activeProviderLabel: "Built-in Sample Engine (No API Key)",
        missingNotes,
      };
    },
    generateWithAi: async ({ prompt, systemInstruction, expectedCount, preferredProvider }) => {
      const geminiKey = String(env.GEMINI_API_KEY || "").trim();
      const hasWorkersAi = Boolean(env.AI && typeof env.AI.run === "function");
      const tryWorkersAi = () => callCloudflareWorkersAi({ aiBinding: env.AI, prompt, systemInstruction, expectedCount });
      const tryGemini = () => callGeminiInteractionsRest({ apiKey: geminiKey, prompt, systemInstruction, expectedCount });

      if (preferredProvider === "workers_ai" && hasWorkersAi) return await tryWorkersAi();
      if (preferredProvider === "gemini" && geminiKey) return await tryGemini();
      if (geminiKey) return await tryGemini();
      if (hasWorkersAi) return await tryWorkersAi();

      const err: any = new Error("AI provider is not configured on this Cloudflare Worker. Set GEMINI_API_KEY or bind Workers AI (env.AI).");
      err.status = 503;
      throw err;
    },
    enqueueBulkJob: env.REVIEW_QUEUE && typeof env.REVIEW_QUEUE.send === "function"
      ? async (jobId: string) => {
          try {
            await env.REVIEW_QUEUE.send({ jobId });
            return true;
          } catch {
            return false;
          }
        }
      : undefined,
  };
}

export async function verifyWorkerUser(
  request: Request,
  env: WorkerEnv,
  options?: { allowPendingMfa?: boolean }
): Promise<
  | { ok: true; uid: string; email: string; role: string; profile: any; authTimeSec?: number; firebaseSecondFactor?: string | null; mfaVerified?: boolean }
  | { ok: false; status: number; message: string; code?: string }
> {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token || token === "null" || token === "undefined") {
    return { ok: false, status: 401, message: "Authentication required. Please sign in." };
  }

  let uid = "";
  let email = "";
  let authTimeSec: number | undefined = undefined;
  let firebaseSecondFactor: string | null = null;
  let userRow: any = null;

  if (token.split(".").length === 3) {
    try {
      const verified = await verifyFirebaseIdToken(token);
      uid = verified.uid;
      email = verified.email;
      authTimeSec = verified.authTimeSec;
      firebaseSecondFactor = verified.firebaseSecondFactor || null;
    } catch (err: any) {
      return { ok: false, status: 401, message: err?.message || "Invalid or expired authentication token." };
    }
    const cachedUser = getCachedAuthUserRow(uid, email);
    if (cachedUser.hit) {
      userRow = cachedUser.row;
    } else if (!isD1QuotaCooldownActive()) {
      try {
        userRow = await env.DB.prepare(
          "SELECT id, email, role, display_name, photo_url, permissions, admin_privileges, account_status, email_verified, is_premium, bio, website, developer_name, wishlist, downloads, purchases, created_at, updated_at FROM users WHERE id = ? OR (email != '' AND LOWER(email) = LOWER(?)) LIMIT 1"
        )
          .bind(uid, email)
          .first();
        setCachedAuthUserRow(uid, email, userRow || null, 60_000);
      } catch (dbErr) {
        if (isD1QuotaError(dbErr)) {
          recordD1QuotaError(dbErr);
          return { ok: false, status: 503, code: "D1_QUOTA_EXHAUSTED", message: "Cloudflare D1 daily quota has been reached. Please wait for quota reset." };
        }
        userRow = null;
      }
    }
  } else if (token.startsWith("user_")) {
    const cachedUser = getCachedAuthUserRow(token, null);
    if (cachedUser.hit) {
      userRow = cachedUser.row;
    } else if (!isD1QuotaCooldownActive()) {
      try {
        userRow = await env.DB.prepare(
          "SELECT id, email, role, display_name, photo_url, permissions, admin_privileges, account_status, email_verified, is_premium, bio, website, developer_name, wishlist, downloads, purchases, created_at, updated_at FROM users WHERE id = ? LIMIT 1"
        )
          .bind(token)
          .first();
        setCachedAuthUserRow(token, userRow?.email, userRow || null, 60_000);
      } catch (dbErr) {
        if (isD1QuotaError(dbErr)) {
          recordD1QuotaError(dbErr);
          return { ok: false, status: 503, code: "D1_QUOTA_EXHAUSTED", message: "Cloudflare D1 daily quota has been reached. Please wait for quota reset." };
        }
        userRow = null;
      }
    }
    if (!userRow) {
      return { ok: false, status: 401, message: "Invalid or expired user session." };
    }
    uid = String(userRow.id || "");
    email = String(userRow.email || "").trim().toLowerCase();
  } else {
    return { ok: false, status: 401, message: "Invalid authorization credentials." };
  }

  const profile = formatUserProfileRow(
    userRow || {
      id: uid,
      email,
      role: isProtectedOwnerEmail(email) ? "super_admin" : "user",
      display_name: email ? email.split("@")[0] : "User",
    }
  );

  const resolvedUid = profile.uid || uid;
  const resolvedEmail = profile.email || email;

  if (!options?.allowPendingMfa && env.DB) {
    const adapter = createWorkerMfaAdapter(env);
    const mfaCheck = await enforceMfaOnProtectedRequest(
      adapter,
      { uid: resolvedUid, email: resolvedEmail, role: profile.role, authTimeSec, firebaseSecondFactor },
      {
        mfaSessionHeader: request.headers.get("X-MFA-Session"),
        cookieHeader: request.headers.get("Cookie"),
      }
    );
    if (!mfaCheck.allowed && "status" in mfaCheck) {
      return {
        ok: false,
        status: mfaCheck.status,
        code: mfaCheck.code,
        message: mfaCheck.message,
      };
    }
  }

  return {
    ok: true,
    uid: resolvedUid,
    email: resolvedEmail,
    role: profile.role,
    profile,
    authTimeSec,
    firebaseSecondFactor,
  };
}

export function isAppOwnedByUser(appRow: any, uid: string, email: string): boolean {
  if (!appRow) return false;
  const cleanUid = String(uid || "").trim();
  const cleanEmail = String(email || "").trim().toLowerCase();
  const ownerFields = [
    appRow.creator_id,
    appRow.creatorId,
    appRow.owner_id,
    appRow.ownerId,
    appRow.uploaded_by,
    appRow.uploadedBy,
  ]
    .map((v) => String(v || "").trim())
    .filter(Boolean);

  if (cleanUid && ownerFields.includes(cleanUid)) {
    return true;
  }

  const emailFields = [
    appRow.developer_email,
    appRow.developerEmail,
    appRow.contact_email,
    appRow.contactEmail,
  ]
    .map((v) => String(v || "").trim().toLowerCase())
    .filter(Boolean);

  if (cleanEmail && emailFields.includes(cleanEmail)) {
    return true;
  }

  return false;
}

export async function checkWorkerAppOwnership(
  env: WorkerEnv,
  uid: string,
  email: string,
  appId: string,
  allowCreateIfMissing = false
): Promise<boolean> {
  const cleanAppId = String(appId || "").trim().toLowerCase();
  if (!cleanAppId) return allowCreateIfMissing;

  const cached = getCachedAppOwnership(uid, email, cleanAppId);
  if (cached) {
    return cached.exists ? cached.owned : allowCreateIfMissing;
  }
  if (isD1QuotaCooldownActive()) {
    return false;
  }

  try {
    const row: any = await env.DB.prepare(
      "SELECT id, creator_id, owner_id, uploaded_by, developer_email, contact_email FROM apps WHERE id = ? OR LOWER(id) = ? OR LOWER(slug) = ? LIMIT 1"
    )
      .bind(appId, cleanAppId, cleanAppId)
      .first();
    if (!row) {
      // Cache non-existent app briefly (15s) so multi-asset/multipart uploads before POST /api/apps don't hammer D1
      setCachedAppOwnership(uid, email, cleanAppId, { exists: false, owned: false }, 15_000);
      return allowCreateIfMissing;
    }
    const owned = isAppOwnedByUser(row, uid, email);
    setCachedAppOwnership(uid, email, cleanAppId, { exists: true, owned }, 45_000);
    return owned;
  } catch (err) {
    if (isD1QuotaError(err)) recordD1QuotaError(err);
    return false;
  }
}

export async function requireWorkerPermission(
  request: Request,
  env: WorkerEnv,
  permissionOrList: string | string[],
  options?: { appId?: string; existingAppRow?: any }
): Promise<
  | { ok: true; uid: string; email: string; role: string; profile: any }
  | { ok: false; status: number; code?: string; message: string }
> {
  const authRes = await verifyWorkerUser(request, env);
  if (!authRes.ok) {
    return authRes;
  }
  if (authRes.role === "super_admin" || isProtectedOwnerEmail(authRes.email)) {
    return authRes;
  }

  const perms = Array.isArray(permissionOrList) ? permissionOrList : [permissionOrList];
  for (const perm of perms) {
    if (!hasUserPermission(authRes.profile, perm)) {
      continue;
    }
    if (OWNERSHIP_SCOPED_PERMISSIONS.has(perm) && options?.appId) {
      const canCreate = hasUserPermission(authRes.profile, "apps.create");
      const isOwner = options.existingAppRow
        ? isAppOwnedByUser(options.existingAppRow, authRes.uid, authRes.email) ||
          (canCreate &&
            !options.existingAppRow.creator_id &&
            !options.existingAppRow.owner_id &&
            !options.existingAppRow.uploaded_by)
        : await checkWorkerAppOwnership(env, authRes.uid, authRes.email, options.appId, canCreate);
      if (!isOwner) {
        continue;
      }
    }
    return authRes;
  }

  return {
    ok: false,
    status: 403,
    message: `Forbidden: Missing required privilege (${perms.join(" or ")}).`,
  };
}

export async function verifyWorkerAdmin(
  request: Request,
  env: WorkerEnv,
  requiredPermission: string = "reviews.moderate"
): Promise<{ ok: true; uid: string; email: string; role: string; profile: any } | { ok: false; status: number; code?: string; message: string }> {
  return requireWorkerPermission(request, env, requiredPermission);
}

function formatFraudReportRow(row: any): any {
  if (!row || typeof row !== "object") return null;
  const createdIso = normalizeToIsoTimestamp(pickFraudReportTimestamp(row));
  const updatedIso = normalizeToIsoTimestamp(row.updated_at ?? row.updatedAt) || createdIso;
  return {
    id: String(row.id || ""),
    app_id: String(row.app_id || row.appId || ""),
    app_name: String(row.app_name || row.appName || ""),
    user_id: String(row.user_id || row.userId || "guest"),
    reporter_name: String(row.reporter_name || row.reporterName || ""),
    email: String(row.email || ""),
    reason: String(row.reason || "Other"),
    description: String(row.description || ""),
    screenshot_url: String(row.screenshot_url || row.screenshotUrl || ""),
    ip_address: String(row.ip_address || row.ipAddress || ""),
    device: String(row.device || ""),
    browser: String(row.browser || ""),
    user_agent: String(row.user_agent || row.userAgent || row.device || ""),
    app_version: String(row.app_version || row.appVersion || ""),
    status: normalizeFraudStatus(row.status),
    created_at: createdIso,
    updated_at: updatedIso,
    email_count: Number(row.email_count || 0),
  };
}

function extractEmailAddress(fromHeader: string): string {
  const angleMatch = fromHeader.match(/<([^>]+)>/);
  return (angleMatch ? angleMatch[1] : fromHeader).trim().toLowerCase();
}

export async function ensureAuxTables(db: D1Database): Promise<void> {
  await ensureD1DatabaseInitialized(db);
}

export async function ensureAppsMissingColumns(db: D1Database): Promise<void> {
  await ensureD1DatabaseInitialized(db, null, true);
}

function resolveBucket(env: WorkerEnv): R2Bucket {
  const b = env.APPS_BUCKET || env.BUCKET;
  if (!b) throw new Error("Cloudflare R2 Bucket binding (APPS_BUCKET or BUCKET) is not configured.");
  return b;
}

function cleanKey(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .trim()
    .replace(/^https?:\/\/[^\/]+\//i, "")
    .replace(/^\/?api\/apps\/[^\/]+\/download\/?/i, "")
    .replace(/^\/+/, "")
    .split("?")[0]
    .split("#")[0];
}

function cleanUserUidForR2(rawUid: string): string {
  return String(rawUid || "").trim().replace(/[^a-zA-Z0-9._-]/g, "_");
}

export async function hashWorkerPassword(
  password: string,
  salt: string = "tonygists-d1-auth-salt-v1"
): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits", "deriveKey"]
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: enc.encode(salt),
      iterations: 100000,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
  const exported = await crypto.subtle.exportKey("raw", key);
  return Array.from(new Uint8Array(exported))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function recordWorkerEmailLog(
  db: D1Database,
  entry: {
    id?: string;
    emailType: string;
    recipientEmail: string;
    senderEmail: string;
    subject: string;
    status: "Sent" | "Failed";
    resendEmailId?: string | null;
    errorCode?: string | null;
    errorMessage?: string | null;
    relatedId?: string | null;
    actorId?: string | null;
    actorEmail?: string | null;
    runtimeEnvironment?: string | null;
  }
): Promise<void> {
  const logId = entry.id || `elog_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO email_logs (
        id, email_type, recipient_email, sender_email, subject, status,
        resend_email_id, error_code, error_message, related_id,
        actor_id, actor_email, runtime_environment, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      logId,
      entry.emailType,
      entry.recipientEmail,
      entry.senderEmail,
      entry.subject,
      entry.status,
      entry.resendEmailId || null,
      entry.errorCode || null,
      entry.errorMessage || null,
      entry.relatedId || null,
      entry.actorId || null,
      entry.actorEmail || null,
      entry.runtimeEnvironment || "Cloudflare Worker",
      nowIso
    )
    .run()
    .catch(() => {});
}

async function recordR2CleanupAudit(
  db: D1Database,
  entry: {
    action: string;
    objectKey: string;
    appId?: string | null;
    classification?: string | null;
    status: string;
    errorMessage?: string | null;
    actorId?: string | null;
    actorEmail?: string | null;
  }
): Promise<void> {
  const id = `r2aud_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO r2_cleanup_audit_logs (
        id, action, object_key, app_id, classification, status, error_message, actor_id, actor_email, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      entry.action,
      entry.objectKey,
      entry.appId || null,
      entry.classification || null,
      entry.status,
      entry.errorMessage || null,
      entry.actorId || null,
      entry.actorEmail || null,
      nowIso
    )
    .run()
    .catch(() => {});
}

async function listAllBucketObjectsPaginated(
  bucket: R2Bucket,
  prefix?: string,
  maxPages = 25
): Promise<Array<{ key: string; size: number; uploaded?: Date }>> {
  const all: Array<{ key: string; size: number; uploaded?: Date }> = [];
  let cursor: string | undefined = undefined;
  let truncated = true;
  let pages = 0;

  while (truncated && pages < maxPages) {
    pages++;
    const res = await bucket.list({
      ...(prefix ? { prefix } : {}),
      ...(cursor ? { cursor } : {}),
      limit: 1000,
    });
    for (const obj of res.objects || []) {
      all.push({
        key: obj.key,
        size: Number(obj.size || 0),
        uploaded: obj.uploaded,
      });
    }
    truncated = Boolean(res.truncated);
    cursor = res.truncated ? res.cursor : undefined;
  }
  return all;
}

export async function performWorkerPermanentAppDelete(
  env: WorkerEnv,
  rawAppId: string,
  actor: { uid: string; email: string }
): Promise<{
  success: boolean;
  status: number;
  message: string;
  deletedKeys: string[];
  preservedSharedKeys: string[];
  failedKeys: Array<{ key: string; error: string }>;
  queuedCleanupIds: string[];
}> {
  await ensureAuxTables(env.DB);
  const cleanAppId = String(rawAppId || "").trim().toLowerCase();
  if (!cleanAppId || ["apps", "all", "tonygists", "public", "users"].includes(cleanAppId) || cleanAppId.includes("..")) {
    return {
      success: false,
      status: 400,
      message: "Invalid application identifier for permanent deletion.",
      deletedKeys: [],
      preservedSharedKeys: [],
      failedKeys: [],
      queuedCleanupIds: [],
    };
  }

  let bucket: R2Bucket;
  try {
    bucket = resolveBucket(env);
  } catch (err: any) {
    return {
      success: false,
      status: 500,
      message: err?.message || "R2 bucket binding not configured.",
      deletedKeys: [],
      preservedSharedKeys: [],
      failedKeys: [],
      queuedCleanupIds: [],
    };
  }

  const targetApp: any = await env.DB.prepare(
    "SELECT * FROM apps WHERE LOWER(id) = ? LIMIT 1"
  )
    .bind(cleanAppId)
    .first()
    .catch(() => null);

  const canonicalId = String(targetApp?.id || cleanAppId);

  const { results: targetBackups } = await env.DB.prepare(
    "SELECT * FROM app_backups WHERE LOWER(app_id) = ?"
  )
    .bind(cleanAppId)
    .all()
    .catch(() => ({ results: [] }));

  const { results: targetAssets } = await env.DB.prepare(
    "SELECT * FROM app_assets WHERE LOWER(app_id) = ?"
  )
    .bind(cleanAppId)
    .all()
    .catch(() => ({ results: [] }));

  const { results: otherApps } = await env.DB.prepare(
    "SELECT * FROM apps WHERE LOWER(id) != ?"
  )
    .bind(cleanAppId)
    .all()
    .catch(() => ({ results: [] }));

  const { results: otherBackups } = await env.DB.prepare(
    "SELECT * FROM app_backups WHERE LOWER(app_id) != ?"
  )
    .bind(cleanAppId)
    .all()
    .catch(() => ({ results: [] }));

  const { results: otherAssets } = await env.DB.prepare(
    "SELECT * FROM app_assets WHERE LOWER(app_id) != ?"
  )
    .bind(cleanAppId)
    .all()
    .catch(() => ({ results: [] }));

  const protectedSet = buildProtectedR2KeySet(otherApps || [], otherBackups || [], otherAssets || []);

  const ownedKeySet = new Set<string>(
    collectAppOwnedR2Keys(
      targetApp || { id: canonicalId },
      targetBackups || [],
      targetAssets || []
    )
  );

  const prefixes = buildAppR2Prefixes(canonicalId, targetApp);
  for (const prefix of prefixes) {
    try {
      const objs = await listAllBucketObjectsPaginated(bucket, prefix);
      for (const o of objs) {
        const ck = cleanR2ObjectKey(o.key);
        if (ck) ownedKeySet.add(ck);
      }
    } catch (listErr: any) {
      return {
        success: false,
        status: 500,
        message: `Failed to scan R2 storage prefix "${prefix}": ${listErr?.message || String(listErr)}`,
        deletedKeys: [],
        preservedSharedKeys: [],
        failedKeys: [],
        queuedCleanupIds: [],
      };
    }
  }

  const deletedKeys: string[] = [];
  const preservedSharedKeys: string[] = [];
  const failedKeys: Array<{ key: string; error: string }> = [];
  const queuedCleanupIds: string[] = [];

  for (const key of ownedKeySet) {
    if (protectedSet.has(key)) {
      preservedSharedKeys.push(key);
      await recordR2CleanupAudit(env.DB, {
        action: "permanent_delete_skip_shared",
        objectKey: key,
        appId: canonicalId,
        classification: "shared_asset",
        status: "preserved",
        actorId: actor.uid,
        actorEmail: actor.email,
      });
      continue;
    }

    try {
      await bucket.delete(key);
      const stillExists = await bucket.head(key).catch(() => null);
      if (stillExists) {
        throw new Error("R2 object remained present during post-delete verification.");
      }
      deletedKeys.push(key);
      await recordR2CleanupAudit(env.DB, {
        action: "permanent_delete",
        objectKey: key,
        appId: canonicalId,
        classification: key.toLowerCase().endsWith(".apk") ? "app_apk" : "app_asset",
        status: "deleted",
        actorId: actor.uid,
        actorEmail: actor.email,
      });
    } catch (delErr: any) {
      const errMsg = delErr?.message || String(delErr);
      failedKeys.push({ key, error: errMsg });
      const qId = `r2q_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
      const nowIso = new Date().toISOString();
      queuedCleanupIds.push(qId);
      await env.DB.prepare(
        `INSERT INTO r2_cleanup_queue (
          id, app_id, object_key, reason, status, attempts, last_error, created_at, updated_at
        ) VALUES (?, ?, ?, 'permanent_app_delete', 'failed', 1, ?, ?, ?)`
      )
        .bind(qId, canonicalId, key, errMsg, nowIso, nowIso)
        .run()
        .catch(() => {});
      await recordR2CleanupAudit(env.DB, {
        action: "permanent_delete",
        objectKey: key,
        appId: canonicalId,
        classification: key.toLowerCase().endsWith(".apk") ? "app_apk" : "app_asset",
        status: "failed",
        errorMessage: errMsg,
        actorId: actor.uid,
        actorEmail: actor.email,
      });
    }
  }

  if (failedKeys.length > 0) {
    return {
      success: false,
      status: 500,
      message: `Aborted final D1 purge because ${failedKeys.length} R2 object(s) failed to delete. Failed keys have been queued for retry in R2 Cleanup Queue.`,
      deletedKeys,
      preservedSharedKeys,
      failedKeys,
      queuedCleanupIds,
    };
  }

  // Only purge D1 records once all non-shared R2 objects are verified deleted
  await env.DB.prepare("DELETE FROM apps WHERE LOWER(id) = ?").bind(cleanAppId).run();
  await env.DB.prepare("DELETE FROM deleted_apps WHERE LOWER(id) = ?").bind(cleanAppId).run().catch(() => {});
  await env.DB.prepare("DELETE FROM app_backups WHERE LOWER(app_id) = ?").bind(cleanAppId).run().catch(() => {});
  await env.DB.prepare("DELETE FROM app_assets WHERE LOWER(app_id) = ?").bind(cleanAppId).run().catch(() => {});
  await env.DB.prepare("DELETE FROM reviews WHERE LOWER(app_id) = ?").bind(cleanAppId).run().catch(() => {});

  // Rebuild appstore/catalog.json so deleted app does not persist in static R2 fallback
  try {
    const { results: activeCatalog } = await env.DB.prepare(
      `SELECT * FROM apps
       WHERE (status = 'published' OR status = 'active' OR status IS NULL OR status = '')
         AND (published = 1 OR published = '1' OR published IS NULL)
         AND (visibility IN ('public', 'published', '') OR visibility IS NULL)
       ORDER BY updated_at DESC`
    )
      .all()
      .catch(() => ({ results: [] }));
    await bucket.put(
      "appstore/catalog.json",
      JSON.stringify({ updatedAt: new Date().toISOString(), count: (activeCatalog || []).length, apps: activeCatalog || [] }, null, 2),
      { httpMetadata: { contentType: "application/json", cacheControl: "no-store" } }
    );
  } catch {}

  return {
    success: true,
    status: 200,
    message: `App "${canonicalId}" permanently deleted (${deletedKeys.length} R2 objects removed${preservedSharedKeys.length ? `, ${preservedSharedKeys.length} shared assets preserved` : ""}).`,
    deletedKeys,
    preservedSharedKeys,
    failedKeys: [],
    queuedCleanupIds: [],
  };
}

function sanitizeUserForR2Record(rawUser: any): any {
  const formatted = formatUserProfileRow(rawUser);
  if (!formatted) return null;
  const clean: Record<string, any> = {
    ...formatted,
    r2SyncedAt: new Date().toISOString(),
  };
  delete clean.password;
  delete clean.password_hash;
  delete clean.passwordHash;
  return clean;
}

export async function syncUserToR2Worker(
  env: WorkerEnv,
  rawUser: any
): Promise<{ success: boolean; verified: boolean; cleanUid: string; error?: string }> {
  const clean = sanitizeUserForR2Record(rawUser);
  if (!clean || !clean.uid) {
    return { success: false, verified: false, cleanUid: "", error: "Missing user uid" };
  }
  const bucket = env.APPS_BUCKET || env.BUCKET;
  if (!bucket) {
    return { success: false, verified: false, cleanUid: cleanUserUidForR2(clean.uid), error: "R2 bucket binding not configured" };
  }
  const cleanUid = cleanUserUidForR2(clean.uid);
  const nowIso = new Date().toISOString();
  try {
    await Promise.all([
      bucket.put(`users/${cleanUid}.json`, JSON.stringify(clean, null, 2), {
        httpMetadata: { contentType: "application/json", cacheControl: "no-store" },
      }),
      bucket.put(`users/${cleanUid}/profile.json`, JSON.stringify(clean, null, 2), {
        httpMetadata: { contentType: "application/json", cacheControl: "no-store" },
      }),
      bucket.put(
        `users/${cleanUid}/activity.json`,
        JSON.stringify(
          {
            uid: clean.uid,
            email: clean.email,
            lastActive: clean.lastActive || nowIso,
            accountStatus: clean.accountStatus || "active",
            role: clean.role,
            updatedAt: nowIso,
          },
          null,
          2
        ),
        { httpMetadata: { contentType: "application/json", cacheControl: "no-store" } }
      ),
      bucket.put(
        `users/${cleanUid}/downloads.json`,
        JSON.stringify(
          {
            uid: clean.uid,
            downloads: clean.downloads || [],
            purchases: clean.purchases || [],
            wishlist: clean.wishlist || [],
            updatedAt: nowIso,
          },
          null,
          2
        ),
        { httpMetadata: { contentType: "application/json", cacheControl: "no-store" } }
      ),
    ]);
    const headRes = await bucket.head(`users/${cleanUid}.json`).catch(() => null);
    return { success: true, verified: Boolean(headRes), cleanUid };
  } catch (err: any) {
    return { success: false, verified: false, cleanUid, error: err?.message || String(err) };
  }
}

export async function deleteUserFromR2Worker(env: WorkerEnv, uid: string): Promise<void> {
  const bucket = env.APPS_BUCKET || env.BUCKET;
  if (!bucket || !uid) return;
  const cleanUid = cleanUserUidForR2(uid);
  await bucket.delete(`users/${cleanUid}.json`).catch(() => {});
  const listed = await bucket.list({ prefix: `users/${cleanUid}/` }).catch(() => ({ objects: [] as any[] }));
  for (const obj of listed.objects || []) {
    await bucket.delete(obj.key).catch(() => {});
  }
}

export async function rebuildR2UsersIndexWorker(
  env: WorkerEnv,
  explicitUsers?: any[]
): Promise<{ totalUsers: number; updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const bucket = env.APPS_BUCKET || env.BUCKET;
  let userList: any[] = [];
  if (Array.isArray(explicitUsers)) {
    userList = explicitUsers.map(sanitizeUserForR2Record).filter(Boolean);
  } else {
    const { results } = await env.DB.prepare(
      "SELECT * FROM users WHERE id NOT IN (SELECT id FROM deleted_users)"
    )
      .all()
      .catch(() => ({ results: [] }));
    userList = (results || []).map(sanitizeUserForR2Record).filter(Boolean);
  }
  if (bucket) {
    await bucket.put(
      "users/index.json",
      JSON.stringify({ totalUsers: userList.length, updatedAt, users: userList }, null, 2),
      { httpMetadata: { contentType: "application/json", cacheControl: "no-store" } }
    );
  }
  return { totalUsers: userList.length, updatedAt };
}

export async function handleExtendedWorkerRoutes(
  request: Request,
  env: WorkerEnv,
  url: URL,
  path: string,
  method: string,
  headers: Record<string, string>,
  formatAppRow: (row: any) => any
): Promise<Response | null> {
  // 0. TWO-FACTOR AUTHENTICATION ENDPOINTS: /api/2fa/*
  if (path.startsWith("/api/2fa/")) {
    let caller: { uid: string; email: string; role: string; authTimeSec?: number; firebaseSecondFactor?: string | null } | null = null;
    if (path !== "/api/2fa/logout") {
      const authRes = await verifyWorkerUser(request, env, { allowPendingMfa: true });
      if (!authRes.ok && "status" in authRes) {
        return Response.json({ success: false, message: authRes.message }, { status: authRes.status, headers });
      }
      if (authRes.ok) {
        caller = {
          uid: authRes.uid,
          email: authRes.email,
          role: authRes.role,
          authTimeSec: authRes.authTimeSec,
          firebaseSecondFactor: authRes.firebaseSecondFactor,
        };
      }
    }
    const body = method === "GET" ? {} : await request.json().catch(() => ({}));
    const mfaRes = await handleMfaApiRoute(createWorkerMfaAdapter(env), {
      path,
      method,
      body,
      isHttps: url.protocol === "https:",
      headers: {
        origin: request.headers.get("Origin"),
        host: request.headers.get("Host") || url.host,
        mfaSessionHeader: request.headers.get("X-MFA-Session"),
        cookieHeader: request.headers.get("Cookie"),
      },
      caller,
    });
    if (mfaRes) {
      const resHeaders: Record<string, string> = {
        ...headers,
        "Cache-Control": "no-store, private",
      };
      if (mfaRes.setCookie) {
        resHeaders["Set-Cookie"] = mfaRes.setCookie;
      }
      return Response.json(mfaRes.body, { status: mfaRes.status, headers: resHeaders });
    }
  }

  // 1. APK METADATA EXTRACTION: POST /api/apk/extract
  if (path === "/api/apk/extract" && method === "POST") {
    try {
      const contentType = (request.headers.get("content-type") || "").toLowerCase();
      let apkFile: File | Blob | null = null;
      let originalName = "application.apk";

      if (contentType.includes("multipart/form-data")) {
        const form = await request.formData();
        const entry = form.get("apk") || form.get("file");
        if (entry && typeof entry !== "string") {
          apkFile = entry;
          originalName = (entry as File).name || originalName;
        }
      } else {
        const body: any = await request.json().catch(() => ({}));
        originalName = body.originalName || body.fileName || originalName;
        if (body.storagePath || body.apkObjectKey) {
          const key = cleanKey(body.storagePath || body.apkObjectKey);
          const bucket = resolveBucket(env);
          const obj = await bucket.get(key);
          if (obj) {
            const bytes = new Uint8Array(await obj.arrayBuffer());
            const meta = await analyzeApkBinary(bytes, originalName);
            return Response.json({ success: true, metadata: meta }, { headers });
          }
        }
      }

      if (!apkFile) {
        return Response.json({ success: false, message: "No APK file uploaded." }, { status: 400, headers });
      }

      const meta = await analyzeApkBinary(apkFile, originalName);
      const cleanSlug = (meta.appName || "app").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "app";
      let suggestedAppId = cleanSlug;

      if (env.DB) {
        const existing: any = await env.DB.prepare("SELECT id FROM apps WHERE id = ? LIMIT 1").bind(suggestedAppId).first().catch(() => null);
        if (existing && meta.isWebApk) {
          suggestedAppId = `${cleanSlug}-${crypto.randomUUID().slice(0, 6)}`;
        }
      }

      return Response.json({
        success: true,
        metadata: {
          ...meta,
          suggestedAppId,
          apkUrl: `/api/apps/${suggestedAppId}/download`
        }
      }, { headers });
    } catch (err: any) {
      return Response.json({ success: false, message: err?.message || "Failed to extract APK metadata." }, { status: 500, headers });
    }
  }

  // 2. DETECT EXTERNAL APK SIZE: GET /api/apk/detect-size
  if (path === "/api/apk/detect-size" && method === "GET") {
    const targetUrl = url.searchParams.get("url");
    if (!targetUrl) {
      return Response.json({ success: false, message: "Missing url parameter." }, { status: 400, headers });
    }
    try {
      const headRes = await fetch(targetUrl, { method: "HEAD", redirect: "follow" });
      const cl = Number(headRes.headers.get("content-length") || 0);
      return Response.json({
        success: true,
        sizeBytes: cl,
        contentType: headRes.headers.get("content-type") || ""
      }, { headers });
    } catch (err: any) {
      return Response.json({ success: false, sizeBytes: 0, message: err?.message || "Could not probe external URL." }, { headers });
    }
  }

  // 3. GOOGLE DRIVE FOLDER CONFIG: GET /api/config/drive-folder
  if (path === "/api/config/drive-folder" && method === "GET") {
    return Response.json({
      success: true,
      folderId: "1KwJ8zwguyJWHgEZrLIAF_j3t49-f2s6y",
      folderUrl: "https://drive.google.com/drive/folders/1KwJ8zwguyJWHgEZrLIAF_j3t49-f2s6y"
    }, { headers });
  }

  // 4. REVIEWS & AUTO REVIEW GENERATOR API
  const reviewStatsMatch = path.match(/^\/api\/apps\/([^\/]+)\/reviews\/stats$/);
  if (reviewStatsMatch && method === "GET") {
    await ensureAuxTables(env.DB);
    const apiRes = await handleAutoReviewApiRoute({
      path,
      method,
      query: (() => {
        const q: Record<string, string | undefined> = {};
        url.searchParams.forEach((v, k) => { q[k] = v; });
        return q;
      })(),
      body: {},
      caller: null,
      adapter: createWorkerAutoReviewAdapter(env),
    });
    if (apiRes) {
      return Response.json(apiRes.body, { status: apiRes.status, headers: { ...headers, ...(apiRes.headers || {}) } });
    }
  }

  if (path === "/api/admin/reviews" || path.startsWith("/api/admin/reviews/")) {
    await ensureAuxTables(env.DB);
    const authRes = await verifyWorkerUser(request, env);
    if (!authRes.ok && "status" in authRes) {
      return Response.json(
        { success: false, ...(authRes.code ? { code: authRes.code } : {}), message: authRes.message },
        { status: authRes.status, headers }
      );
    }
    const body = ["POST", "PUT", "PATCH"].includes(method) ? await request.json().catch(() => ({})) : {};
    try {
      const apiRes = await handleAutoReviewApiRoute({
        path,
        method,
        query: (() => {
        const q: Record<string, string | undefined> = {};
        url.searchParams.forEach((v, k) => { q[k] = v; });
        return q;
      })(),
        body,
        caller: {
          uid: authRes.uid,
          email: authRes.email,
          role: authRes.role,
          permissions: authRes.profile?.permissions,
          adminPrivileges: authRes.profile?.adminPrivileges,
        },
        adapter: createWorkerAutoReviewAdapter(env),
      });
      if (apiRes) {
        return Response.json(apiRes.body, { status: apiRes.status, headers: { ...headers, ...(apiRes.headers || {}) } });
      }
    } catch (err: any) {
      const status = Number(err?.status || 500);
      return Response.json(
        { success: false, message: err?.message || "Review management service error." },
        { status: status >= 400 && status < 600 ? status : 500, headers }
      );
    }
  }

  const reviewsBaseMatch = path.match(/^\/api\/apps\/([^\/]+)\/reviews$/);
  if (reviewsBaseMatch) {
    const rawAppId = decodeURIComponent(reviewsBaseMatch[1]);
    await ensureAuxTables(env.DB);
    const adapter = createWorkerAutoReviewAdapter(env);
    if (method === "GET") {
      const includeAll = url.searchParams.get("includeAll") === "true";
      let statusFilter: string | undefined = "published";
      if (includeAll) {
        const permAuth = await verifyWorkerUser(request, env);
        if (permAuth.ok && (permAuth.role === "super_admin" || permAuth.role === "admin" || hasUserPermission(permAuth.profile, "reviews.moderate"))) {
          statusFilter = undefined;
        }
      }
      const page = Math.max(1, parseInt(url.searchParams.get("page") || "1") || 1);
      const limit = parseInt(url.searchParams.get("limit") || "200") || 200;
      const [listRes, stats] = await Promise.all([
        adapter.listReviews({ appId: rawAppId, status: statusFilter, sort: "newest", page, limit }),
        adapter.getAppReviewStats(rawAppId),
      ]);
      const formattedAll = listRes.rows.map(formatReviewRow);
      const isPublicView = statusFilter === "published";
      const formatted = isPublicView
        ? formattedAll.filter((r: any) => !r.isRoboticLegacy)
        : formattedAll;
      const hiddenCount = isPublicView ? formattedAll.length - formatted.length : 0;
      const publicTotal = Math.max(0, listRes.total - hiddenCount);

      let responseStats = {
        ...stats,
        averageRating: stats.totalPublished > 0 ? stats.averageRating : 5.0,
        reviewsCount: stats.totalPublished,
      };
      if (isPublicView && hiddenCount > 0) {
        const sum = formatted.reduce((acc: number, r: any) => acc + (Number(r.rating) || 0), 0);
        const avg = formatted.length > 0 ? Math.round((sum / formatted.length) * 10) / 10 : 5.0;
        responseStats = {
          ...responseStats,
          totalPublished: formatted.length,
          averageRating: avg,
          reviewsCount: formatted.length,
        };
      }

      return Response.json({
        success: true,
        reviews: formatted,
        total: publicTotal,
        page,
        stats: responseStats,
      }, { headers: { ...headers, "Cache-Control": "no-store, no-cache, must-revalidate" } });
    }

    if (method === "POST") {
      const body: any = await request.json().catch(() => ({}));
      let editorialActor: { uid: string; email: string } | null = null;
      if (body.isEditorial) {
        const permAuth = await requireWorkerPermission(request, env, ["reviews.reply", "reviews.moderate"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        if (permAuth.ok) editorialActor = { uid: permAuth.uid, email: permAuth.email };
      }

      const settings = await adapter.getSettings();
      const turnstileSecret = String(env.TURNSTILE_SECRET_KEY || "").trim();
      if (!editorialActor && settings.turnstileEnabledForPublic && turnstileSecret) {
        const token = String(body.turnstileToken || "").trim();
        if (!token) {
          return Response.json({ success: false, message: "Security verification token is required." }, { status: 400, headers });
        }
        const verifyRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ secret: turnstileSecret, response: token }).toString(),
        }).then((r) => r.json()).catch(() => ({ success: false }));
        if (!(verifyRes as any)?.success) {
          return Response.json({ success: false, message: "Security verification failed. Please retry." }, { status: 403, headers });
        }
      }

      const id = body.id || `review-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const now = new Date().toISOString();
      let userName = String(body.userName || body.reviewerName || body.author || "Verified User").trim();
      if (!editorialActor && isReservedReviewerName(userName)) {
        userName = "Verified User";
      }
      const rating = clampRating(body.rating, 5);
      const comment = String(body.comment || body.text || "").trim().slice(0, 2000);
      if (comment.length < 3) {
        return Response.json({ success: false, message: "Review comment must be at least 3 characters." }, { status: 400, headers });
      }

      const isEd = Boolean(body.isEditorial && editorialActor);
      const row: ReviewDbRow = {
        id,
        app_id: rawAppId,
        user_id: editorialActor?.uid || body.userId || "anon",
        user_name: userName,
        reviewer_name: userName,
        user_email: editorialActor?.email || body.userEmail || "",
        rating,
        comment,
        helpful_count: 0,
        is_editorial: isEd ? 1 : 0,
        editorial_title: isEd ? String(body.editorialTitle || "Official Store Editorial") : "",
        review_type: isEd ? "editorial" : "customer",
        ai_generated: 0,
        status: "published",
        writing_style: "",
        language: sanitizeLanguage(body.language),
        comment_hash: computeCommentFingerprint(comment),
        generation_job_id: "",
        approved_at: now,
        approved_by: editorialActor?.uid || null,
        created_at: now,
        updated_at: now,
      };
      await adapter.insertReview(row);
      const stats = await adapter.syncAppAggregates(rawAppId);
      return Response.json({
        success: true,
        review: formatReviewRow(row),
        stats: {
          ...stats,
          averageRating: stats.totalPublished > 0 ? stats.averageRating : 5.0,
          reviewsCount: stats.totalPublished,
        },
      }, { headers });
    }
  }

  const reviewItemMatch = path.match(/^\/api\/apps\/([^\/]+)\/reviews\/([^\/]+)$/);
  if (reviewItemMatch) {
    const rawAppId = decodeURIComponent(reviewItemMatch[1]);
    const reviewId = decodeURIComponent(reviewItemMatch[2]);
    await ensureAuxTables(env.DB);
    const adapter = createWorkerAutoReviewAdapter(env);
    if (method === "PUT") {
      const userAuth = await verifyWorkerUser(request, env);
      if (!userAuth.ok && "status" in userAuth) {
        return Response.json({ success: false, message: userAuth.message }, { status: userAuth.status, headers });
      }
      const existingReview = await adapter.getReviewById(reviewId);
      if (!existingReview) {
        return Response.json({ success: false, message: "Review not found." }, { status: 404, headers });
      }
      const isAuthor = existingReview.user_id && existingReview.user_id === (userAuth as any).uid;
      const canModerate = (userAuth as any).role === "super_admin" || (userAuth as any).role === "admin" || hasUserPermission((userAuth as any).profile, "reviews.moderate");
      if (!isAuthor && !canModerate) {
        return Response.json({ success: false, message: "Forbidden: Missing required privilege (reviews.moderate)." }, { status: 403, headers });
      }
      const body: any = await request.json().catch(() => ({}));
      const patch: Partial<ReviewDbRow> = { updated_at: new Date().toISOString() };
      if (body.rating !== undefined) patch.rating = clampRating(body.rating, existingReview.rating);
      if (body.comment !== undefined) {
        const cleanComment = String(body.comment).trim().slice(0, 2000);
        patch.comment = cleanComment;
        patch.comment_hash = computeCommentFingerprint(cleanComment);
      }
      if (body.userName !== undefined && String(body.userName).trim()) {
        const cleanName = String(body.userName).trim().slice(0, 80);
        patch.user_name = cleanName;
        patch.reviewer_name = cleanName;
      }
      if (canModerate && body.status) {
        patch.status = sanitizeReviewStatus(body.status, existingReview.status as any);
      }
      await adapter.updateReview(reviewId, patch);
      const updated = await adapter.getReviewById(reviewId);
      await adapter.syncAppAggregates(rawAppId);
      return Response.json({ success: true, review: updated ? formatReviewRow(updated) : null }, { headers });
    }
    if (method === "DELETE") {
      const userAuth = await verifyWorkerUser(request, env);
      if (!userAuth.ok && "status" in userAuth) {
        return Response.json({ success: false, message: userAuth.message }, { status: userAuth.status, headers });
      }
      const existingReview = await adapter.getReviewById(reviewId);
      if (!existingReview) {
        return Response.json({ success: false, message: "Review not found." }, { status: 404, headers });
      }
      if (rawAppId && String(existingReview.app_id || "").toLowerCase() !== String(rawAppId).toLowerCase()) {
        return Response.json({ success: false, message: "Review does not belong to the specified app." }, { status: 404, headers });
      }
      const callerEmail = String((userAuth as any).email || "").toLowerCase();
      const isAuthor =
        (existingReview.user_id && existingReview.user_id === (userAuth as any).uid) ||
        (callerEmail && existingReview.user_email && existingReview.user_email.toLowerCase() === callerEmail);
      const canModerate = (userAuth as any).role === "super_admin" || (userAuth as any).role === "admin" || hasUserPermission((userAuth as any).profile, "reviews.moderate");
      if (!isAuthor && !canModerate) {
        return Response.json({ success: false, message: "Forbidden: Missing required privilege (reviews.moderate)." }, { status: 403, headers });
      }
      await adapter.deleteReview(reviewId);
      const stats = await adapter.syncAppAggregates(existingReview.app_id);
      return Response.json({ success: true, id: reviewId, stats, message: "Review deleted." }, { headers });
    }
  }

  const reviewHelpfulMatch = path.match(/^\/api\/apps\/([^\/]+)\/reviews\/([^\/]+)\/helpful$/);
  if (reviewHelpfulMatch && method === "POST") {
    const reviewId = decodeURIComponent(reviewHelpfulMatch[2]);
    await ensureAppsMissingColumns(env.DB);
    await env.DB.prepare("UPDATE reviews SET helpful_count = COALESCE(helpful_count, 0) + 1 WHERE id = ?").bind(reviewId).run().catch(() => {});
    const row: any = await env.DB.prepare("SELECT helpful_count FROM reviews WHERE id = ?").bind(reviewId).first().catch(() => null);
    return Response.json({ success: true, helpfulCount: Number(row?.helpful_count || 1) }, { headers });
  }

  // 5. R2 TEST & STATUS & DIAGNOSTICS & DUPLICATE CHECK
  if (path === "/api/admin/r2/test" && method === "POST") {
    const permAuth = await requireWorkerPermission(request, env, ["settings.manage", "ads.diagnostics", "storage.cleanup"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    try {
      const bucket = resolveBucket(env);
      const testKey = `test-connection-${Date.now()}.txt`;
      await bucket.put(testKey, "Cloudflare R2 OK", { httpMetadata: { contentType: "text/plain" } });
      await bucket.delete(testKey);
      return Response.json({ success: true, message: "Cloudflare R2 connection successful." }, { headers });
    } catch (err: any) {
      return Response.json({ success: false, message: `R2 Connection failed: ${err?.message || err}` }, { status: 500, headers });
    }
  }

  if (path === "/api/admin/r2/status" && method === "GET") {
    const permAuth = await requireWorkerPermission(request, env, ["settings.manage", "ads.diagnostics", "storage.cleanup"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    try {
      const bucket = resolveBucket(env);
      let totalObjects = 0;
      let totalSize = 0;
      let cursor: string | undefined = undefined;
      let truncated = true;
      let iterations = 0;

      while (truncated && iterations < 10) {
        iterations++;
        const listed = await bucket.list({ cursor, limit: 1000 });
        for (const obj of listed.objects) {
          totalObjects++;
          totalSize += obj.size || 0;
        }
        truncated = listed.truncated;
        cursor = listed.truncated ? listed.cursor : undefined;
      }

      const r2AppsRes: any = await env.DB.prepare(
        "SELECT count(*) as cnt FROM apps WHERE apk_object_key IS NOT NULL AND apk_object_key != ''"
      ).first().catch(() => ({ cnt: 0 }));

      return Response.json({
        success: true,
        totalApks: totalObjects,
        totalSize,
        totalSizeFormatted: `${(totalSize / (1024 * 1024)).toFixed(1)} MB`,
        r2AppsCount: Number(r2AppsRes?.cnt || 0),
        bucketName: "tonygists-apps"
      }, { headers });
    } catch (err: any) {
      return Response.json({ success: false, message: err?.message || "Failed to inspect R2 status." }, { status: 500, headers });
    }
  }

  if (path === "/api/admin/diagnostics/r2-and-reviews" && method === "GET") {
    const permAuth = await requireWorkerPermission(request, env, ["settings.manage", "ads.diagnostics", "storage.cleanup"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    const { results: appRows } = await env.DB.prepare("SELECT * FROM apps WHERE status IS NULL OR status != 'deleted'").all().catch(() => ({ results: [] }));
    const { results: revRows } = await env.DB.prepare("SELECT * FROM reviews ORDER BY created_at DESC LIMIT 200").all().catch(() => ({ results: [] }));
    const apps = (appRows || []).map(formatAppRow);
    const reviews = revRows || [];

    const brokenOrMissingApkUrls: any[] = [];
    let apksServedFromR2 = 0;
    let totalApkVersions = 0;
    const appDownloadStats = apps.map((a: any) => {
      const isR2 = Boolean(a.apkObjectKey || (a.apkUrl && a.apkUrl.includes("download.tonygists.name.ng")));
      if (isR2) apksServedFromR2++;
      if (!a.apkUrl && !a.apkObjectKey) brokenOrMissingApkUrls.push({ id: a.id, name: a.name, reason: "Missing APK key/URL" });
      const vcCount = Array.isArray(a.releaseItems) && a.releaseItems.length > 0 ? a.releaseItems.length : 1;
      totalApkVersions += vcCount;
      return {
        appId: a.id,
        name: a.name,
        version: a.version || "1.0.0",
        versionCode: a.versionCode || 1,
        downloadsCount: Number(a.downloadsCount || 0),
        apkUrl: a.apkUrl || "",
        storageType: a.storageType || (isR2 ? "r2" : "external"),
        apkObjectKey: a.apkObjectKey || "",
        apkFileSize: a.apkSize || "—",
        isR2
      };
    });

    return Response.json({
      success: true,
      summary: {
        totalApps: apps.length,
        totalApkVersions,
        apksServedFromR2,
        filesServedFromOtherOrigins: apps.length - apksServedFromR2,
        r2MigrationFailures: [],
        brokenOrMissingApkUrls,
        lastR2VerificationTime: new Date().toISOString(),
        unresolvedAuthorsCount: 0,
        totalReviews: reviews.length,
        r2BucketName: "tonygists-apps",
        r2PublicBaseUrl: env.R2_PUBLIC_URL || "https://download.tonygists.name.ng"
      },
      appDownloadStats,
      appReviewStats: apps.map((a: any) => ({
        appId: a.id,
        name: a.name,
        reviewsCount: Number(a.reviewsCount || 0),
        averageRating: Number(a.averageRating || 5.0)
      })),
      reviewAuthorDiagnostics: reviews.slice(0, 50).map((r: any) => ({
        id: r.id,
        appId: r.app_id,
        userName: r.user_name || "Verified User",
        userId: r.user_id || "anonymous",
        isEditorial: Boolean(r.is_editorial),
        status: r.is_editorial ? "Editorial Review" : "Verified User",
        rating: Number(r.rating || 5),
        createdAt: r.created_at
      }))
    }, { headers });
  }

  if (path === "/api/admin/assets/check-duplicate" && method === "POST") {
    const permAuth = await requireWorkerPermission(request, env, ["apps.create", "apps.edit_own", "apps.edit_all", "apps.upload_apk"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    const body: any = await request.json().catch(() => ({}));
    const hash = body.sha256_hash;
    if (!hash) {
      return Response.json({ success: true, exists: false, existingAsset: null }, { headers });
    }
    const found: any = await env.DB.prepare(
      `SELECT a.id, a.app_id, a.asset_type, a.r2_key, a.r2_url, a.filename, a.file_size, p.name AS app_name
       FROM app_assets a
       LEFT JOIN apps p ON p.id = a.app_id
       WHERE a.sha256_hash = ?
       LIMIT 1`
    ).bind(hash).first().catch(() => null);
    if (found) {
      return Response.json({
        success: true,
        exists: true,
        message: "This picture already exists in the store asset repository.",
        existingAsset: { ...found, appName: found.app_name || found.app_id }
      }, { headers });
    }
    return Response.json({ success: true, exists: false, message: "Image is unique.", existingAsset: null }, { headers });
  }

  // 6. R2 ASSET RECOVERY & ORPHAN APK CLEANUP
  if (path === "/api/admin/r2/asset-recovery/list" && method === "GET") {
    const permAuth = await requireWorkerPermission(request, env, ["settings.manage", "ads.diagnostics", "storage.cleanup"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    try {
      const bucket = resolveBucket(env);
      const [appFolderObjs, metadataObjs, dbAppsRes, deletedRes] = await Promise.all([
        listAllBucketObjectsPaginated(bucket, "apps/"),
        listAllBucketObjectsPaginated(bucket, "appstore/apps/"),
        env.DB.prepare("SELECT id, name, status FROM apps").all().catch(() => ({ results: [] })),
        env.DB.prepare("SELECT id FROM deleted_apps").all().catch(() => ({ results: [] })),
      ]);

      const dbAppsMap = new Map<string, any>();
      for (const a of dbAppsRes.results || []) {
        dbAppsMap.set(String((a as any).id || "").toLowerCase(), a);
      }
      const deletedSet = new Set<string>(
        (deletedRes.results || []).map((d: any) => String(d.id || "").toLowerCase())
      );

      const folderGroups = new Map<string, {
        appId: string;
        appName: string;
        filesCount: number;
        screenshotsCount: number;
        hasApk: boolean;
        hasMetadata: boolean;
        iconUrl: string;
        lastModified: string;
      }>();

      const publicBase = (env.R2_PUBLIC_URL || "https://download.tonygists.name.ng").replace(/\/$/, "");
      for (const o of [...appFolderObjs, ...metadataObjs]) {
        const folderId = extractAppFolderIdFromKey(o.key);
        if (!folderId) continue;
        const lowerId = folderId.toLowerCase();
        const dbRow = dbAppsMap.get(lowerId);
        let group = folderGroups.get(lowerId);
        if (!group) {
          group = {
            appId: dbRow?.id || folderId,
            appName: dbRow?.name || folderId,
            filesCount: 0,
            screenshotsCount: 0,
            hasApk: false,
            hasMetadata: false,
            iconUrl: "",
            lastModified: o.uploaded ? new Date(o.uploaded).toISOString() : "",
          };
          folderGroups.set(lowerId, group);
        }
        group.filesCount++;
        const keyLower = o.key.toLowerCase();
        if (keyLower.endsWith(".apk")) group.hasApk = true;
        if (keyLower.endsWith("metadata.json")) group.hasMetadata = true;
        if (keyLower.includes("screenshot")) group.screenshotsCount++;
        if (keyLower.includes("/icon.") && !group.iconUrl) {
          group.iconUrl = `${publicBase}/${o.key}`;
        }
        if (o.uploaded) {
          const iso = new Date(o.uploaded).toISOString();
          if (!group.lastModified || iso > group.lastModified) group.lastModified = iso;
        }
      }

      const recoveryList = Array.from(folderGroups.entries()).map(([lowerId, g]) => {
        const dbRow = dbAppsMap.get(lowerId);
        let status = "Orphaned Assets (Missing from Catalog)";
        if (dbRow) {
          status = deletedSet.has(lowerId) || dbRow.status === "deleted"
            ? "Soft Deleted (Recycle Bin)"
            : "Live in D1 Catalog";
        }
        return { ...g, status };
      });

      return Response.json(
        {
          success: true,
          recoveryList,
          objects: appFolderObjs.map((o) => ({ key: o.key, size: o.size, uploaded: o.uploaded })),
        },
        { headers }
      );
    } catch (err: any) {
      return Response.json({ success: false, message: err?.message || "Failed to list R2 assets for recovery." }, { status: 500, headers });
    }
  }

  if (path === "/api/admin/r2/asset-recovery/recover-metadata" && method === "POST") {
    const permAuth = await requireWorkerPermission(request, env, ["settings.manage", "ads.diagnostics", "storage.cleanup"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    const bucket = resolveBucket(env);
    const listed = await listAllBucketObjectsPaginated(bucket, "appstore/apps/");
    let recovered = 0;
    for (const o of listed) {
      if (o.key.endsWith("/metadata.json")) {
        recovered++;
      }
    }
    return Response.json({ success: true, recovered, message: `Verified ${recovered} R2 app metadata records.` }, { headers });
  }

  // 6B. ADMIN ORPHAN APK INSPECTION & SAFE CLEANUP
  if (path === "/api/admin/r2/orphan-apks" && method === "GET") {
    await ensureAuxTables(env.DB);
    const permAuth = await requireWorkerPermission(request, env, ["storage.cleanup", "settings.manage", "apps.delete"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    try {
      const bucket = resolveBucket(env);
      const [allObjects, appsRes, deletedRes, backupsRes, assetsRes, queueRes, auditRes] = await Promise.all([
        listAllBucketObjectsPaginated(bucket),
        env.DB.prepare("SELECT * FROM apps").all().catch(() => ({ results: [] })),
        env.DB.prepare("SELECT id FROM deleted_apps").all().catch(() => ({ results: [] })),
        env.DB.prepare("SELECT * FROM app_backups").all().catch(() => ({ results: [] })),
        env.DB.prepare("SELECT * FROM app_assets").all().catch(() => ({ results: [] })),
        env.DB.prepare("SELECT * FROM r2_cleanup_queue WHERE status != 'completed' ORDER BY updated_at DESC LIMIT 100").all().catch(() => ({ results: [] })),
        env.DB.prepare("SELECT * FROM r2_cleanup_audit_logs ORDER BY created_at DESC LIMIT 50").all().catch(() => ({ results: [] })),
      ]);

      const deletedAppIds = new Set<string>(
        (deletedRes.results || []).map((d: any) => String(d.id || "").trim().toLowerCase())
      );

      const apkObjects = allObjects.filter((o) => o.key.toLowerCase().endsWith(".apk"));
      const classified = apkObjects.map((o) =>
        classifyR2ApkObject({
          key: o.key,
          size: o.size,
          uploadedAt: o.uploaded || null,
          apps: appsRes.results || [],
          deletedAppIds,
          backups: backupsRes.results || [],
          assets: assetsRes.results || [],
        })
      );

      const counts = {
        totalApks: classified.length,
        activeCurrent: classified.filter((c) => c.classification === "active_current").length,
        activeVersion: classified.filter((c) => c.classification === "active_version").length,
        backupVersion: classified.filter((c) => c.classification === "backup_version").length,
        softDeletedApp: classified.filter((c) => c.classification === "soft_deleted_app").length,
        confirmedOrphan: classified.filter((c) => c.classification === "confirmed_orphan").length,
        ambiguous: classified.filter((c) => c.classification === "ambiguous").length,
        reclaimableBytes: classified.filter((c) => c.safeToDelete).reduce((s, c) => s + c.size, 0),
        pendingQueueCount: (queueRes.results || []).length,
      };

      return Response.json(
        {
          success: true,
          counts,
          objects: classified,
          cleanupQueue: queueRes.results || [],
          auditLogs: auditRes.results || [],
        },
        { headers }
      );
    } catch (err: any) {
      return Response.json({ success: false, message: err?.message || "Failed to scan R2 orphan APKs." }, { status: 500, headers });
    }
  }

  if (path === "/api/admin/r2/orphan-apks/delete" && method === "POST") {
    await ensureAuxTables(env.DB);
    const permAuth = await requireWorkerPermission(request, env, ["storage.cleanup", "apps.delete"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    const body: any = await request.json().catch(() => ({}));
    const rawKeys: string[] = Array.isArray(body.keys) ? body.keys : [];
    if (!body.confirmDelete) {
      return Response.json({ success: false, message: "Explicit confirmation (confirmDelete: true) is required." }, { status: 400, headers });
    }
    if (rawKeys.length === 0) {
      return Response.json({ success: false, message: "No APK object keys selected for deletion." }, { status: 400, headers });
    }

    try {
      const bucket = resolveBucket(env);
      const [appsRes, deletedRes, backupsRes, assetsRes] = await Promise.all([
        env.DB.prepare("SELECT * FROM apps").all().catch(() => ({ results: [] })),
        env.DB.prepare("SELECT id FROM deleted_apps").all().catch(() => ({ results: [] })),
        env.DB.prepare("SELECT * FROM app_backups").all().catch(() => ({ results: [] })),
        env.DB.prepare("SELECT * FROM app_assets").all().catch(() => ({ results: [] })),
      ]);
      const deletedAppIds = new Set<string>(
        (deletedRes.results || []).map((d: any) => String(d.id || "").trim().toLowerCase())
      );

      const deleted: string[] = [];
      const rejected: Array<{ key: string; classification: string; reason: string }> = [];
      const failed: Array<{ key: string; error: string }> = [];

      for (const rawKey of rawKeys) {
        const clean = cleanR2ObjectKey(rawKey);
        if (!clean || !clean.toLowerCase().endsWith(".apk")) {
          rejected.push({ key: String(rawKey), classification: "invalid", reason: "Only verified .apk object keys may be deleted here." });
          continue;
        }
        const headObj = await bucket.head(clean).catch(() => null);
        const evaluation = classifyR2ApkObject({
          key: clean,
          size: Number(headObj?.size || 0),
          uploadedAt: headObj?.uploaded || null,
          apps: appsRes.results || [],
          deletedAppIds,
          backups: backupsRes.results || [],
          assets: assetsRes.results || [],
        });

        if (!evaluation.safeToDelete || evaluation.classification !== "confirmed_orphan") {
          rejected.push({
            key: clean,
            classification: evaluation.classification,
            reason: `Protected (${evaluation.classification}): ${evaluation.reason}`,
          });
          await recordR2CleanupAudit(env.DB, {
            action: "orphan_delete_blocked",
            objectKey: clean,
            appId: evaluation.linkedAppId,
            classification: evaluation.classification,
            status: "blocked",
            errorMessage: evaluation.reason,
            actorId: permAuth.uid,
            actorEmail: permAuth.email,
          });
          continue;
        }

        try {
          await bucket.delete(clean);
          const stillThere = await bucket.head(clean).catch(() => null);
          if (stillThere) {
            throw new Error("Object still exists after R2 delete verification.");
          }
          deleted.push(clean);
          await recordR2CleanupAudit(env.DB, {
            action: "orphan_apk_delete",
            objectKey: clean,
            appId: evaluation.linkedAppId,
            classification: evaluation.classification,
            status: "deleted",
            actorId: permAuth.uid,
            actorEmail: permAuth.email,
          });
        } catch (err: any) {
          const msg = err?.message || String(err);
          failed.push({ key: clean, error: msg });
          const qId = `r2q_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
          const nowIso = new Date().toISOString();
          await env.DB.prepare(
            `INSERT INTO r2_cleanup_queue (
              id, app_id, object_key, reason, status, attempts, last_error, created_at, updated_at
            ) VALUES (?, ?, ?, 'orphan_apk_delete', 'failed', 1, ?, ?, ?)`
          )
            .bind(qId, evaluation.linkedAppId || "", clean, msg, nowIso, nowIso)
            .run()
            .catch(() => {});
          await recordR2CleanupAudit(env.DB, {
            action: "orphan_apk_delete",
            objectKey: clean,
            appId: evaluation.linkedAppId,
            classification: evaluation.classification,
            status: "failed",
            errorMessage: msg,
            actorId: permAuth.uid,
            actorEmail: permAuth.email,
          });
        }
      }

      if (deleted.length === 0 && rejected.length > 0 && failed.length === 0) {
        return Response.json(
          {
            success: false,
            message: "No keys were deleted because selected objects are protected active/backup/ambiguous APKs.",
            deleted,
            rejected,
            failed,
          },
          { status: 400, headers }
        );
      }

      return Response.json(
        {
          success: failed.length === 0,
          message: `Deleted ${deleted.length} orphaned APK(s)${rejected.length ? `, skipped ${rejected.length} protected` : ""}${failed.length ? `, ${failed.length} failed & queued` : ""}.`,
          deleted,
          rejected,
          failed,
        },
        { status: failed.length > 0 ? 500 : 200, headers }
      );
    } catch (err: any) {
      return Response.json({ success: false, message: err?.message || "Failed to delete orphan APKs." }, { status: 500, headers });
    }
  }

  if (path === "/api/admin/r2/cleanup-retry" && method === "POST") {
    await ensureAuxTables(env.DB);
    const permAuth = await requireWorkerPermission(request, env, ["storage.cleanup", "apps.delete"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    try {
      const bucket = resolveBucket(env);
      const { results: queueRows } = await env.DB.prepare(
        "SELECT * FROM r2_cleanup_queue WHERE status != 'completed' ORDER BY created_at ASC LIMIT 100"
      )
        .all()
        .catch(() => ({ results: [] }));

      const [appsRes, backupsRes, assetsRes] = await Promise.all([
        env.DB.prepare("SELECT * FROM apps").all().catch(() => ({ results: [] })),
        env.DB.prepare("SELECT * FROM app_backups").all().catch(() => ({ results: [] })),
        env.DB.prepare("SELECT * FROM app_assets").all().catch(() => ({ results: [] })),
      ]);
      const protectedSet = buildProtectedR2KeySet(
        appsRes.results || [],
        backupsRes.results || [],
        assetsRes.results || []
      );

      let completed = 0;
      let failedCount = 0;
      const nowIso = new Date().toISOString();

      for (const row of queueRows || []) {
        const q = row as any;
        const clean = cleanR2ObjectKey(q.object_key);
        if (!clean || protectedSet.has(clean)) {
          await env.DB.prepare(
            "UPDATE r2_cleanup_queue SET status = 'completed', last_error = 'Preserved because asset is referenced by an active app', updated_at = ? WHERE id = ?"
          )
            .bind(nowIso, q.id)
            .run()
            .catch(() => {});
          continue;
        }
        try {
          await bucket.delete(clean);
          const stillThere = await bucket.head(clean).catch(() => null);
          if (stillThere) {
            throw new Error("Object still present after retry delete.");
          }
          completed++;
          await env.DB.prepare(
            "UPDATE r2_cleanup_queue SET status = 'completed', attempts = COALESCE(attempts, 0) + 1, last_error = NULL, updated_at = ? WHERE id = ?"
          )
            .bind(nowIso, q.id)
            .run();
          await recordR2CleanupAudit(env.DB, {
            action: "cleanup_queue_retry",
            objectKey: clean,
            appId: q.app_id,
            status: "deleted",
            actorId: permAuth.uid,
            actorEmail: permAuth.email,
          });
        } catch (err: any) {
          failedCount++;
          const msg = err?.message || String(err);
          await env.DB.prepare(
            "UPDATE r2_cleanup_queue SET status = 'failed', attempts = COALESCE(attempts, 0) + 1, last_error = ?, updated_at = ? WHERE id = ?"
          )
            .bind(msg, nowIso, q.id)
            .run();
        }
      }

      return Response.json(
        {
          success: failedCount === 0,
          retried: (queueRows || []).length,
          completed,
          failed: failedCount,
          message: `Processed ${(queueRows || []).length} queued R2 deletion(s): ${completed} completed, ${failedCount} failed.`,
        },
        { headers }
      );
    } catch (err: any) {
      return Response.json({ success: false, message: err?.message || "Failed to retry R2 cleanup queue." }, { status: 500, headers });
    }
  }

  // 7. PERMANENT DELETE ALIAS: POST /api/admin/apps/delete-permanent
  if (path === "/api/admin/apps/delete-permanent" && method === "POST") {
    const permAuth = await requireWorkerPermission(request, env, ["apps.delete"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    const body: any = await request.json().catch(() => ({}));
    const appId = String(body.appId || body.id || "").trim().toLowerCase();
    if (!appId) {
      return Response.json({ success: false, message: "Missing appId." }, { status: 400, headers });
    }
    const result = await performWorkerPermanentAppDelete(env, appId, {
      uid: permAuth.uid,
      email: permAuth.email,
    });
    return Response.json(result, { status: result.status, headers });
  }

  // 8. APP BACKUPS: GET /api/apps/:id/backups & POST /api/apps/:id/backups/:backupId/restore
  const backupsMatch = path.match(/^\/api\/apps\/([^\/]+)\/backups$/);
  if (backupsMatch && method === "GET") {
    const appId = decodeURIComponent(backupsMatch[1]);
    const permAuth = await requireWorkerPermission(request, env, ["apps.manage_versions", "apps.manage_releases", "apps.edit_all"], { appId });
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    const { results } = await env.DB.prepare(
      "SELECT * FROM app_backups WHERE LOWER(app_id) = LOWER(?) ORDER BY created_at DESC LIMIT 50"
    ).bind(appId).all().catch(() => ({ results: [] }));
    return Response.json({ success: true, backups: results || [] }, { headers });
  }

  const restoreBackupMatch = path.match(/^\/api\/apps\/([^\/]+)\/backups\/([^\/]+)\/restore$/);
  if (restoreBackupMatch && method === "POST") {
    const appId = decodeURIComponent(restoreBackupMatch[1]);
    const permAuth = await requireWorkerPermission(request, env, ["apps.manage_versions", "apps.manage_releases", "apps.edit_all"], { appId });
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    const backupKey = decodeURIComponent(restoreBackupMatch[2]);
    const backup: any = await env.DB.prepare(
      "SELECT * FROM app_backups WHERE backup_key = ? AND LOWER(app_id) = LOWER(?)"
    ).bind(backupKey, appId).first().catch(() => null);
    if (!backup) {
      return Response.json({ success: false, message: "Backup snapshot not found." }, { status: 404, headers });
    }
    if (backup.apk_object_key) {
      await env.DB.prepare(
        "UPDATE apps SET version = ?, version_code = ?, apk_object_key = ?, apk_storage_path = ?, updated_at = ? WHERE LOWER(id) = LOWER(?)"
      ).bind(backup.version, backup.version_code, backup.apk_object_key, backup.apk_object_key, new Date().toISOString(), appId).run();
    }
    return Response.json({ success: true, message: "Backup restored successfully." }, { headers });
  }

  // 9. STORAGE RETENTION SETTINGS: GET/POST /api/storage/retention-settings
  if (path === "/api/storage/retention-settings") {
    await ensureAuxTables(env.DB);
    if (method === "GET") {
      const permAuth = await requireWorkerPermission(request, env, ["storage.cleanup", "settings.manage", "ads.diagnostics"]);
      if (!permAuth.ok && "status" in permAuth) {
        return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
      }
      const row: any = await env.DB.prepare(
        "SELECT data FROM kv_documents WHERE collection = 'settings' AND id = 'storage_retention' LIMIT 1"
      ).first().catch(() => null);
      const defaults = { keepLastVersions: 3, autoCleanupOrphans: false, maxAssetAgeDays: 90 };
      const parsed = row?.data ? JSON.parse(row.data) : defaults;
      return Response.json({ success: true, ...parsed }, { headers });
    }
    if (method === "POST") {
      const permAuth = await requireWorkerPermission(request, env, ["storage.cleanup", "settings.manage"]);
      if (!permAuth.ok && "status" in permAuth) {
        return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
      }
      const body: any = await request.json().catch(() => ({}));
      const now = new Date().toISOString();
      await env.DB.prepare(`
        INSERT INTO kv_documents (collection, id, data, updated_at)
        VALUES ('settings', 'storage_retention', ?, ?)
        ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
      `).bind(JSON.stringify(body), now).run();
      return Response.json({ success: true, ...body }, { headers });
    }
  }

  // 10. FRAUD REPORTS: POST /api/fraud/report
  if (path === "/api/fraud/report" && method === "POST") {
    await ensureAuxTables(env.DB);
    const body: any = await request.json().catch(() => ({}));
    const id = String(body.id || `report-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`).trim();
    const appId = String(body.app_id || body.appId || "").trim();
    const description = String(body.description || "").trim();
    const reason = String(body.reason || "Other").trim();
    if (!appId || !description) {
      return Response.json({ success: false, message: "Application ID and report description are required." }, { status: 400, headers });
    }

    const nowIso = new Date().toISOString();
    const ipAddress = String(body.ip_address || body.ipAddress || request.headers.get("CF-Connecting-IP") || "").trim();
    const userAgent = String(body.user_agent || body.userAgent || request.headers.get("User-Agent") || body.device || "").trim();
    const device = String(body.device || userAgent || "").trim();
    const browser = String(body.browser || "").trim();
    const status = normalizeFraudStatus(body.status || "Pending");
    const appName = String(body.app_name || body.appName || "").trim();
    const userId = String(body.user_id || body.userId || "guest").trim();
    const reporterName = String(body.reporter_name || body.reporterName || "").trim();
    const email = String(body.email || "").trim();
    const screenshotUrl = String(body.screenshot_url || body.screenshotUrl || "").trim();
    const appVersion = String(body.app_version || body.appVersion || "").trim();

    await env.DB.prepare(`
      INSERT INTO fraud_reports (
        id, app_id, app_name, user_id, reporter_name, email, reason, description,
        screenshot_url, ip_address, device, browser, user_agent, app_version,
        status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        app_id = excluded.app_id,
        app_name = excluded.app_name,
        reporter_name = excluded.reporter_name,
        email = excluded.email,
        reason = excluded.reason,
        description = excluded.description,
        screenshot_url = excluded.screenshot_url,
        ip_address = excluded.ip_address,
        device = excluded.device,
        browser = excluded.browser,
        user_agent = excluded.user_agent,
        app_version = excluded.app_version,
        status = excluded.status,
        created_at = COALESCE(fraud_reports.created_at, excluded.created_at),
        updated_at = excluded.updated_at
    `).bind(
      id, appId, appName, userId, reporterName, email, reason, description,
      screenshotUrl, ipAddress, device, browser, userAgent, appVersion,
      status, nowIso, nowIso
    ).run();

    const saved = await env.DB.prepare("SELECT * FROM fraud_reports WHERE id = ? LIMIT 1").bind(id).first();
    const formatted = formatFraudReportRow(saved || {
      id, app_id: appId, app_name: appName, user_id: userId, reporter_name: reporterName,
      email, reason, description, screenshot_url: screenshotUrl, ip_address: ipAddress,
      device, browser, user_agent: userAgent, app_version: appVersion, status,
      created_at: nowIso, updated_at: nowIso
    });

    // Optional non-blocking confirmation email to reporter when email is valid & Resend is configured
    if (email && EMAIL_REGEX.test(email.toLowerCase())) {
      const cfg = resolveResendConfig(env, "Cloudflare Worker");
      if (cfg.status === "CONFIGURED" && cfg.senderDomainValid) {
        const subject = `Tonygists Store — Fraud Report Received (${id})`;
        const text = `Hello ${reporterName || "Customer"},\n\nWe have received your fraud & abuse report for "${appName || appId}" (Report ID: ${id}).\nReason: ${reason}\n\nOur Trust & Safety team will review your submission and follow up if additional information is needed.`;
        sendResendEmail({
          config: cfg,
          to: email,
          subject,
          text,
          html: buildTransactionalEmailHtml({
            title: "Tonygists App Store — Report Confirmation",
            subtitle: `Report ID: ${id} • Application: ${appName || appId}`,
            bodyText: text,
          }),
          idempotencyKey: `fraud-ack-${id}`,
        })
          .then((res) =>
            recordWorkerEmailLog(env.DB, {
              emailType: "fraud_report_confirmation",
              recipientEmail: email.toLowerCase(),
              senderEmail: cfg.senderAddress,
              subject,
              status: res.ok ? "Sent" : "Failed",
              resendEmailId: res.resendEmailId,
              errorCode: res.errorCode,
              errorMessage: res.errorMessage,
              relatedId: id,
              runtimeEnvironment: cfg.runtimeEnvironment,
            })
          )
          .catch(() => {});
      }
    }

    return Response.json({ success: true, ...formatted }, { headers });
  }

  // 10B. ADMIN FRAUD REPORT EMAIL LOGS: GET /api/admin/fraud-reports/:reportId/emails
  const fraudEmailsGetMatch = path.match(/^\/api\/admin\/fraud-reports\/([^\/]+)\/emails$/);
  if (fraudEmailsGetMatch && method === "GET") {
    await ensureAuxTables(env.DB);
    const adminAuth = await verifyWorkerAdmin(request, env);
    if (!adminAuth.ok && "status" in adminAuth) {
      return Response.json({ success: false, message: adminAuth.message }, { status: adminAuth.status, headers });
    }
    const reportId = decodeURIComponent(fraudEmailsGetMatch[1]);
    const { results } = await env.DB.prepare(
      "SELECT * FROM fraud_report_emails WHERE report_id = ? ORDER BY sent_at DESC"
    ).bind(reportId).all().catch(() => ({ results: [] }));
    return Response.json({ success: true, emails: results || [] }, { headers });
  }

  // 10C. ADMIN SEND EMAIL TO REPORTER VIA RESEND: POST /api/admin/fraud-reports/:reportId/email
  const fraudEmailSendMatch = path.match(/^\/api\/admin\/fraud-reports\/([^\/]+)\/email$/);
  if (fraudEmailSendMatch && method === "POST") {
    await ensureAuxTables(env.DB);
    const adminAuth = await verifyWorkerAdmin(request, env);
    if (!adminAuth.ok && "status" in adminAuth) {
      return Response.json({ success: false, message: adminAuth.message }, { status: adminAuth.status, headers });
    }

    const reportId = decodeURIComponent(fraudEmailSendMatch[1]).trim();
    if (!reportId) {
      return Response.json({ success: false, message: "Missing fraud report ID." }, { status: 400, headers });
    }

    let reportRow: any = await env.DB.prepare("SELECT * FROM fraud_reports WHERE id = ? LIMIT 1")
      .bind(reportId).first().catch(() => null);
    if (!reportRow) {
      const kvRow: any = await env.DB.prepare("SELECT id, data FROM kv_documents WHERE collection = 'fraud_reports' AND id = ? LIMIT 1")
        .bind(reportId).first().catch(() => null);
      if (kvRow?.data) {
        try { reportRow = { id: kvRow.id, ...JSON.parse(kvRow.data) }; } catch {}
      }
    }
    if (!reportRow) {
      return Response.json({ success: false, message: "Fraud report not found." }, { status: 404, headers });
    }

    const report = formatFraudReportRow(reportRow);
    const reportEmail = String(report?.email || "").trim().toLowerCase();
    if (!reportEmail || !EMAIL_REGEX.test(reportEmail)) {
      return Response.json({ success: false, message: "This fraud report does not contain a valid reporter email address." }, { status: 400, headers });
    }

    const body: any = await request.json().catch(() => ({}));
    const requestedTo = body.to !== undefined ? String(body.to || "").trim().toLowerCase() : reportEmail;
    if (requestedTo !== reportEmail) {
      return Response.json({
        success: false,
        message: "Recipient address must match the stored reporter email for this fraud report."
      }, { status: 400, headers });
    }

    const cleanSubject = String(body.subject || "").replace(/[\r\n]+/g, " ").trim();
    const cleanMessage = String(body.message || "").trim();
    if (!cleanSubject || cleanSubject.length > 200) {
      return Response.json({ success: false, message: "Please provide a valid email subject (1-200 characters)." }, { status: 400, headers });
    }
    if (!cleanMessage || cleanMessage.length > 10000) {
      return Response.json({ success: false, message: "Please enter a valid message body (1-10,000 characters)." }, { status: 400, headers });
    }

    const emailConfig = resolveResendConfig(env, "Cloudflare Worker");
    const safeHtml = buildTransactionalEmailHtml({
      title: "Tonygists App Store — Trust & Safety",
      subtitle: `Report ID: ${report.id} • Application: ${report.app_name || report.app_id}`,
      bodyText: cleanMessage,
      footerText: "Tonygists Store Moderation Team • Replies to this email help our security team follow up on your report.",
    });

    const sendRes = await sendResendEmail({
      config: emailConfig,
      to: reportEmail,
      subject: cleanSubject,
      text: cleanMessage,
      html: safeHtml,
      replyTo: emailConfig.senderAddress,
    });

    const nowIso = new Date().toISOString();
    const emailLogId = `fmail_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    const emailStatus: "Sent" | "Failed" = sendRes.ok ? "Sent" : "Failed";

    await env.DB.prepare(`
      INSERT INTO fraud_report_emails (
        id, report_id, app_id, recipient_email, sender_email, subject, message,
        status, resend_email_id, error_message, admin_id, admin_email, sent_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      emailLogId,
      report.id,
      report.app_id || "",
      reportEmail,
      emailConfig.senderAddress,
      cleanSubject,
      cleanMessage,
      emailStatus,
      sendRes.resendEmailId,
      sendRes.errorMessage || null,
      adminAuth.uid,
      adminAuth.email,
      nowIso
    ).run().catch(() => {});

    await recordWorkerEmailLog(env.DB, {
      id: emailLogId,
      emailType: "fraud_report_reply",
      recipientEmail: reportEmail,
      senderEmail: emailConfig.senderAddress,
      subject: cleanSubject,
      status: emailStatus,
      resendEmailId: sendRes.resendEmailId,
      errorCode: sendRes.errorCode || null,
      errorMessage: sendRes.errorMessage || null,
      relatedId: report.id,
      actorId: adminAuth.uid,
      actorEmail: adminAuth.email,
      runtimeEnvironment: emailConfig.runtimeEnvironment,
    });

    const emailRecord = {
      id: emailLogId,
      report_id: report.id,
      app_id: report.app_id || "",
      recipient_email: reportEmail,
      sender_email: emailConfig.senderAddress,
      subject: cleanSubject,
      message: cleanMessage,
      status: emailStatus,
      resend_email_id: sendRes.resendEmailId,
      error_message: sendRes.errorMessage || null,
      admin_id: adminAuth.uid,
      admin_email: adminAuth.email,
      sent_at: nowIso
    };

    if (!sendRes.ok) {
      return Response.json({
        success: false,
        errorCode: sendRes.errorCode,
        message: sendRes.errorMessage || "Failed to send email via Resend.",
        emailRecord
      }, { status: sendRes.httpStatus, headers });
    }

    return Response.json({
      success: true,
      message: `Email sent to ${reportEmail}.`,
      emailRecord
    }, { headers });
  }

  // 10D. ADMIN EMAIL SERVICE DIAGNOSTICS: GET /api/admin/email/diagnostics & POST /api/admin/email/test
  if (path === "/api/admin/email/diagnostics" && method === "GET") {
    await ensureAuxTables(env.DB);
    const adminAuth = await verifyWorkerAdmin(request, env);
    if (!adminAuth.ok && "status" in adminAuth) {
      return Response.json(
        { success: false, ...(adminAuth.code ? { code: adminAuth.code } : {}), message: adminAuth.message },
        { status: adminAuth.status, headers }
      );
    }
    const cfg = resolveResendConfig(env, "Cloudflare Worker");

    let lastSuccess: any = null;
    let lastError: any = null;
    let recentLogs: any[] = [];
    try {
      const [sEmail, eEmail, logsRes] = await Promise.all([
        env.DB.prepare("SELECT created_at, recipient_email, subject, email_type FROM email_logs WHERE status = 'Sent' ORDER BY created_at DESC LIMIT 1").first().catch(() => null),
        env.DB.prepare("SELECT created_at, error_message, error_code, recipient_email, email_type FROM email_logs WHERE status != 'Sent' ORDER BY created_at DESC LIMIT 1").first().catch(() => null),
        env.DB.prepare("SELECT id, email_type, recipient_email, sender_email, subject, status, resend_email_id, error_code, error_message, runtime_environment, created_at FROM email_logs ORDER BY created_at DESC LIMIT 20").all().catch(() => ({ results: [] })),
      ]);
      recentLogs = logsRes?.results || [];
      lastSuccess = sEmail || await env.DB.prepare("SELECT sent_at as created_at, recipient_email, subject FROM fraud_report_emails WHERE status = 'Sent' ORDER BY sent_at DESC LIMIT 1").first().catch(() => null);
      lastError = eEmail || await env.DB.prepare("SELECT sent_at as created_at, error_message, recipient_email FROM fraud_report_emails WHERE status != 'Sent' ORDER BY sent_at DESC LIMIT 1").first().catch(() => null);
    } catch {}

    let configIssueReason: string | null = null;
    let actionHint: string | null = null;
    if (!cfg.hasKey) {
      configIssueReason = "RESEND_API_KEY is not present in this Cloudflare Worker execution environment.";
      actionHint = "In Cloudflare Dashboard → Workers & Pages → your active worker/pages project → Settings → Variables and Secrets, confirm RESEND_API_KEY is defined in the active environment (Production vs Preview) and deploy a new revision.";
    } else if (!cfg.keyFormatValid) {
      configIssueReason = "RESEND_API_KEY is present but does not match the Resend key format (must start with 're_').";
      actionHint = "Verify there are no extra prefixes, spaces, or truncated characters in your Resend API key secret.";
    } else if (!cfg.senderDomainValid) {
      configIssueReason = `Sender address (${cfg.senderAddress}) uses an unverified webmail domain.`;
      actionHint = "Set RESEND_FROM_EMAIL to an address on your verified Resend domain (e.g., Tonygists Support <support@tonygists.name.ng>).";
    }

    return Response.json({
      success: true,
      diagnostics: {
        resendApiKeyStatus: cfg.status === "NOT_CONFIGURED" ? "NOT CONFIGURED" : cfg.status,
        resendApiKeyConfigured: cfg.status === "CONFIGURED",
        hasKey: cfg.hasKey,
        keyFormatValid: cfg.keyFormatValid,
        secretBindingSource: cfg.secretBindingSource,
        runtimeEnvironment: cfg.runtimeEnvironment,
        bindingPresence: cfg.bindingPresence,
        resendFromEmail: cfg.fromEmail,
        senderAddress: cfg.senderAddress,
        senderFormatValid: cfg.senderFormatValid,
        senderDomainValid: cfg.senderDomainValid,
        configIssueReason,
        actionHint,
        lastSuccessfulEmail: lastSuccess ? { sentAt: lastSuccess.created_at, recipient: lastSuccess.recipient_email, subject: lastSuccess.subject, emailType: lastSuccess.email_type || "fraud_report_reply" } : null,
        lastEmailError: lastError ? { sentAt: lastError.created_at, error: lastError.error_message, errorCode: lastError.error_code || null, recipient: lastError.recipient_email } : null,
        recentLogs,
        workerEnvironment: cfg.runtimeEnvironment,
      }
    }, { headers });
  }

  if (path === "/api/admin/email/test" && method === "POST") {
    await ensureAuxTables(env.DB);
    const adminAuth = await verifyWorkerAdmin(request, env);
    if (!adminAuth.ok && "status" in adminAuth) {
      return Response.json(
        { success: false, ...(adminAuth.code ? { code: adminAuth.code } : {}), message: adminAuth.message },
        { status: adminAuth.status, headers }
      );
    }
    const body: any = await request.json().catch(() => ({}));
    const recipient = String(body.to || adminAuth.email || "").trim().toLowerCase();
    if (!recipient || !EMAIL_REGEX.test(recipient)) {
      return Response.json({ success: false, message: "Valid recipient email address is required for test email." }, { status: 400, headers });
    }

    const emailConfig = resolveResendConfig(env, "Cloudflare Worker");
    const subject = "Tonygists Store — Test Email Diagnostic";
    const text = "Hello! This is a live diagnostic test email dispatched from Tonygists Store via Resend.";
    const html = buildTransactionalEmailHtml({
      title: "Tonygists Store — Email Service Verification",
      subtitle: `Environment: ${emailConfig.runtimeEnvironment}`,
      bodyText: text,
      footerText: "Resend transactional email integration is active and verified.",
    });

    const sendRes = await sendResendEmail({
      config: emailConfig,
      to: recipient,
      subject,
      text,
      html,
    });

    const nowIso = new Date().toISOString();
    const testId = `tmail_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
    const status: "Sent" | "Failed" = sendRes.ok ? "Sent" : "Failed";

    await env.DB.prepare(`
      INSERT INTO fraud_report_emails (
        id, report_id, app_id, recipient_email, sender_email, subject, message,
        status, resend_email_id, error_message, admin_id, admin_email, sent_at
      ) VALUES (?, 'test_diagnostic', 'system', ?, ?, ?, 'Test email diagnostic body', ?, ?, ?, ?, ?, ?)
    `).bind(
      testId, recipient, emailConfig.senderAddress, subject, status, sendRes.resendEmailId, sendRes.errorMessage || null, adminAuth.uid, adminAuth.email, nowIso
    ).run().catch(() => {});

    await recordWorkerEmailLog(env.DB, {
      id: testId,
      emailType: "admin_test",
      recipientEmail: recipient,
      senderEmail: emailConfig.senderAddress,
      subject,
      status,
      resendEmailId: sendRes.resendEmailId,
      errorCode: sendRes.errorCode || null,
      errorMessage: sendRes.errorMessage || null,
      relatedId: "diagnostic",
      actorId: adminAuth.uid,
      actorEmail: adminAuth.email,
      runtimeEnvironment: emailConfig.runtimeEnvironment,
    });

    if (!sendRes.ok) {
      return Response.json({
        success: false,
        errorCode: sendRes.errorCode,
        message: sendRes.errorMessage || "Test email delivery failed."
      }, { status: sendRes.httpStatus, headers });
    }

    return Response.json({
      success: true,
      resendEmailId: sendRes.resendEmailId,
      message: `Test email accepted by Resend (ID: ${sendRes.resendEmailId}) and sent to ${recipient}.`
    }, { headers });
  }

  // 10E. AUTH TRANSACTIONAL EMAILS (OTP VERIFICATION & PASSWORD RESET VIA RESEND + D1)
  if (path === "/api/auth/send-otp-email" && method === "POST") {
    await ensureAuxTables(env.DB);
    const body: any = await request.json().catch(() => ({}));
    const cleanEmail = String(body.email || "").trim().toLowerCase();
    const displayName = String(body.displayName || "").trim();
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      return Response.json({ success: false, message: "Valid email address is required." }, { status: 400, headers });
    }

    const existingUser: any = await env.DB.prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1")
      .bind(cleanEmail).first().catch(() => null);
    if (existingUser) {
      return Response.json({ success: false, message: "An account with this email already exists. Please sign in." }, { status: 409, headers });
    }

    const recentToken: any = await env.DB.prepare(
      "SELECT created_at_ms FROM auth_tokens WHERE email = ? AND purpose = 'otp' ORDER BY created_at_ms DESC LIMIT 1"
    ).bind(cleanEmail).first().catch(() => null);
    const nowMs = Date.now();
    if (recentToken && nowMs - Number(recentToken.created_at_ms || 0) < 60_000) {
      const waitSec = Math.max(1, Math.ceil((60_000 - (nowMs - Number(recentToken.created_at_ms || 0))) / 1000));
      return Response.json({ success: false, message: `Please wait ${waitSec}s before requesting another verification code.` }, { status: 429, headers });
    }

    const codeBuf = new Uint32Array(1);
    crypto.getRandomValues(codeBuf);
    const otpCode = String(100000 + (codeBuf[0] % 900000));
    const tokenId = `otp_${nowMs}_${crypto.randomUUID().slice(0, 8)}`;
    const expiresAtMs = nowMs + 10 * 60_000;

    await env.DB.prepare("UPDATE auth_tokens SET used = 1 WHERE email = ? AND purpose = 'otp' AND used = 0")
      .bind(cleanEmail).run().catch(() => {});
    await env.DB.prepare(
      "INSERT INTO auth_tokens (id, email, purpose, code, expires_at_ms, used, created_at_ms) VALUES (?, ?, 'otp', ?, ?, 0, ?)"
    ).bind(tokenId, cleanEmail, otpCode, expiresAtMs, nowMs).run();

    const cfg = resolveResendConfig(env, "Cloudflare Worker");
    const subject = `${otpCode} is your Tonygists Store verification code`;
    const bodyText = `Hello ${displayName || "there"},\n\nUse the verification code below to complete your Tonygists Store registration. This code expires in 10 minutes.\n\nIf you did not request this code, please ignore this email.`;
    const sendRes = await sendResendEmail({
      config: cfg,
      to: cleanEmail,
      subject,
      text: `${bodyText}\n\nVerification Code: ${otpCode}`,
      html: buildTransactionalEmailHtml({
        title: "Verify your Tonygists Store Email",
        subtitle: "Account Registration Security Code",
        bodyText,
        highlightCode: otpCode,
        highlightTone: "indigo",
        footerText: "Expires in 10 minutes • Never share your verification code with anyone.",
      }),
    });

    await recordWorkerEmailLog(env.DB, {
      emailType: "otp_verification",
      recipientEmail: cleanEmail,
      senderEmail: cfg.senderAddress,
      subject,
      status: sendRes.ok ? "Sent" : "Failed",
      resendEmailId: sendRes.resendEmailId,
      errorCode: sendRes.errorCode || null,
      errorMessage: sendRes.errorMessage || null,
      relatedId: tokenId,
      runtimeEnvironment: cfg.runtimeEnvironment,
    });

    if (!sendRes.ok) {
      return Response.json({
        success: false,
        errorCode: sendRes.errorCode,
        message: sendRes.errorMessage || "Failed to send verification email."
      }, { status: sendRes.httpStatus, headers });
    }

    return Response.json({ success: true, message: `Verification code sent to ${cleanEmail}.` }, { headers });
  }

  if (path === "/api/auth/verify-otp" && method === "POST") {
    await ensureAuxTables(env.DB);
    const body: any = await request.json().catch(() => ({}));
    const cleanEmail = String(body.email || "").trim().toLowerCase();
    const otp = String(body.otp || body.code || "").trim();
    if (!cleanEmail || !otp) {
      return Response.json({ success: false, message: "Email and verification code are required." }, { status: 400, headers });
    }
    const row: any = await env.DB.prepare(
      "SELECT * FROM auth_tokens WHERE email = ? AND purpose = 'otp' AND used = 0 ORDER BY created_at_ms DESC LIMIT 1"
    ).bind(cleanEmail).first().catch(() => null);
    if (!row) {
      return Response.json({ success: false, message: "No active verification code found. Please request a new code." }, { status: 404, headers });
    }
    if (Date.now() > Number(row.expires_at_ms || 0)) {
      return Response.json({ success: false, message: "This verification code has expired. Please request a new one." }, { status: 400, headers });
    }
    if (String(row.code) !== otp) {
      return Response.json({ success: false, message: "Incorrect verification code. Please double check and try again." }, { status: 400, headers });
    }
    await env.DB.prepare("UPDATE auth_tokens SET used = 1 WHERE id = ?").bind(row.id).run().catch(() => {});
    return Response.json({ success: true, verified: true }, { headers });
  }

  if (path === "/api/auth/forgot-password" && method === "POST") {
    await ensureAuxTables(env.DB);
    const body: any = await request.json().catch(() => ({}));
    const cleanEmail = String(body.email || "").trim().toLowerCase();
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      return Response.json({ success: false, message: "Please provide a valid email address." }, { status: 400, headers });
    }

    const userRow: any = await env.DB.prepare("SELECT id, display_name FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1")
      .bind(cleanEmail).first().catch(() => null);
    if (!userRow) {
      return Response.json({ success: false, message: "No account found matching this email address." }, { status: 404, headers });
    }

    const recentToken: any = await env.DB.prepare(
      "SELECT created_at_ms FROM auth_tokens WHERE email = ? AND purpose = 'password_reset' ORDER BY created_at_ms DESC LIMIT 1"
    ).bind(cleanEmail).first().catch(() => null);
    const nowMs = Date.now();
    if (recentToken && nowMs - Number(recentToken.created_at_ms || 0) < 60_000) {
      const waitSec = Math.max(1, Math.ceil((60_000 - (nowMs - Number(recentToken.created_at_ms || 0))) / 1000));
      return Response.json({ success: false, message: `Please wait ${waitSec}s before requesting another password reset code.` }, { status: 429, headers });
    }

    const codeBuf = new Uint32Array(1);
    crypto.getRandomValues(codeBuf);
    const resetCode = String(100000 + (codeBuf[0] % 900000));
    const tokenId = `rst_${nowMs}_${crypto.randomUUID().slice(0, 8)}`;
    const expiresAtMs = nowMs + 15 * 60_000;

    await env.DB.prepare("UPDATE auth_tokens SET used = 1 WHERE email = ? AND purpose = 'password_reset' AND used = 0")
      .bind(cleanEmail).run().catch(() => {});
    await env.DB.prepare(
      "INSERT INTO auth_tokens (id, email, purpose, code, expires_at_ms, used, created_at_ms) VALUES (?, ?, 'password_reset', ?, ?, 0, ?)"
    ).bind(tokenId, cleanEmail, resetCode, expiresAtMs, nowMs).run();

    const cfg = resolveResendConfig(env, "Cloudflare Worker");
    const subject = `Tonygists Store Password Reset Code: ${resetCode}`;
    const bodyText = `Hello ${userRow.display_name || "Customer"},\n\nUse this security code to reset your Tonygists Store password. The code expires in 15 minutes.\n\nIf you did not request a password reset, you can safely ignore this email.`;
    const sendRes = await sendResendEmail({
      config: cfg,
      to: cleanEmail,
      subject,
      text: `${bodyText}\n\nReset Code: ${resetCode}`,
      html: buildTransactionalEmailHtml({
        title: "Reset Your Tonygists Store Password",
        subtitle: "Password Recovery Security Code",
        bodyText,
        highlightCode: resetCode,
        highlightTone: "rose",
        footerText: "Expires in 15 minutes • Tonygists Security Team",
      }),
    });

    await recordWorkerEmailLog(env.DB, {
      emailType: "password_reset",
      recipientEmail: cleanEmail,
      senderEmail: cfg.senderAddress,
      subject,
      status: sendRes.ok ? "Sent" : "Failed",
      resendEmailId: sendRes.resendEmailId,
      errorCode: sendRes.errorCode || null,
      errorMessage: sendRes.errorMessage || null,
      relatedId: tokenId,
      runtimeEnvironment: cfg.runtimeEnvironment,
    });

    if (!sendRes.ok) {
      return Response.json({
        success: false,
        errorCode: sendRes.errorCode,
        message: sendRes.errorMessage || "Failed to send password reset email."
      }, { status: sendRes.httpStatus, headers });
    }

    return Response.json({ success: true, message: `Password reset code sent to ${cleanEmail}.` }, { headers });
  }

  if (path === "/api/auth/reset-password" && method === "POST") {
    await ensureAuxTables(env.DB);
    const body: any = await request.json().catch(() => ({}));
    const cleanEmail = String(body.email || "").trim().toLowerCase();
    const code = String(body.code || body.otp || "").trim();
    const newPassword = String(body.newPassword || "");

    if (!cleanEmail || !code || newPassword.length < 6) {
      return Response.json({ success: false, message: "Valid email, verification code, and password (6+ chars) are required." }, { status: 400, headers });
    }

    const tokenRow: any = await env.DB.prepare(
      "SELECT * FROM auth_tokens WHERE email = ? AND purpose = 'password_reset' AND used = 0 ORDER BY created_at_ms DESC LIMIT 1"
    ).bind(cleanEmail).first().catch(() => null);

    if (!tokenRow) {
      return Response.json({ success: false, message: "No active password reset code found. Please request a new one." }, { status: 404, headers });
    }
    if (Date.now() > Number(tokenRow.expires_at_ms || 0)) {
      return Response.json({ success: false, message: "This reset code has expired. Please request a new code." }, { status: 400, headers });
    }
    if (String(tokenRow.code) !== code) {
      return Response.json({ success: false, message: "Invalid password reset verification code." }, { status: 400, headers });
    }

    const userRow: any = await env.DB.prepare("SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1")
      .bind(cleanEmail).first().catch(() => null);
    if (!userRow) {
      return Response.json({ success: false, message: "User account not found." }, { status: 404, headers });
    }

    const newHash = await hashWorkerPassword(newPassword);
    const nowIso = new Date().toISOString();
    await env.DB.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?")
      .bind(newHash, nowIso, userRow.id).run();
    invalidateAuthUserCache(userRow.id, cleanEmail);
    await env.DB.prepare("UPDATE auth_tokens SET used = 1 WHERE id = ?")
      .bind(tokenRow.id).run().catch(() => {});

    return Response.json({ success: true, message: "Password reset successful. You may now sign in with your new password." }, { headers });
  }

  // 11. AUTHORITATIVE USER ROLE & PERMISSIONS UPDATE + R2 SYNC/MIGRATION
  if (path === "/api/auth/update-role" && method === "POST") {
    await ensureAuxTables(env.DB);
    const callerAuth = await verifyWorkerUser(request, env);
    if (!callerAuth.ok && "status" in callerAuth) {
      return Response.json({ success: false, message: callerAuth.message }, { status: callerAuth.status, headers });
    }

    const body: any = await request.json().catch(() => ({}));
    const targetUid = String(body.targetUid || body.uid || body.userId || "").trim();
    if (!targetUid) {
      return Response.json({ success: false, message: "Missing targetUid." }, { status: 400, headers });
    }

    if (body.role !== undefined) {
      const rawRoleInput = String(body.role || "").trim().toLowerCase();
      if (!VALID_ROLES.includes(rawRoleInput as any)) {
        return Response.json(
          { success: false, message: `Invalid role "${body.role}". Allowed roles: ${VALID_ROLES.join(", ")}.` },
          { status: 400, headers }
        );
      }
    }

    if (body.permissions !== undefined && (typeof body.permissions !== "object" || body.permissions === null || Array.isArray(body.permissions))) {
      return Response.json({ success: false, message: "Invalid permissions format." }, { status: 400, headers });
    }

    if (body.permissions && typeof body.permissions === "object") {
      const unknownKeys = Object.keys(body.permissions).filter((k) => !KNOWN_PERMISSION_INPUT_KEYS.has(k));
      if (unknownKeys.length > 0) {
        return Response.json(
          { success: false, message: `Unknown permission key(s): ${unknownKeys.join(", ")}.` },
          { status: 400, headers }
        );
      }
    }

    const targetRow: any = await env.DB.prepare(
      "SELECT * FROM users WHERE id = ? OR LOWER(email) = LOWER(?) LIMIT 1"
    )
      .bind(targetUid, body.email ? String(body.email).trim().toLowerCase() : targetUid)
      .first()
      .catch(() => null);

    if (!targetRow) {
      return Response.json({ success: false, message: "Target user account not found." }, { status: 404, headers });
    }

    const currentTargetProfile = formatUserProfileRow(targetRow);
    const targetEmail = currentTargetProfile.email;
    const targetIsOwner = isProtectedOwnerEmail(targetEmail);
    const callerIsSuperAdmin = callerAuth.role === "super_admin" || isProtectedOwnerEmail(callerAuth.email);
    const isSelf =
      callerAuth.uid === currentTargetProfile.uid ||
      (callerAuth.email && callerAuth.email === targetEmail);

    if (targetIsOwner && body.role !== undefined && String(body.role).trim().toLowerCase() !== "super_admin") {
      return Response.json(
        { success: false, message: "The designated primary Store Owner cannot be demoted from super_admin." },
        { status: 403, headers }
      );
    }

    if (currentTargetProfile.role === "super_admin" && !callerIsSuperAdmin) {
      return Response.json(
        { success: false, message: "Forbidden: Only a Super Admin may modify a Super Admin account." },
        { status: 403, headers }
      );
    }

    const requestedRole = body.role !== undefined
      ? normalizeUserRole(body.role, targetEmail)
      : currentTargetProfile.role;

    if (requestedRole === "super_admin" && !callerIsSuperAdmin) {
      return Response.json(
        { success: false, message: "Forbidden: Only a Super Admin may assign the super_admin role." },
        { status: 403, headers }
      );
    }

    if (isSelf && !callerIsSuperAdmin && requestedRole !== callerAuth.role) {
      return Response.json(
        { success: false, message: "Forbidden: You cannot change or escalate your own role." },
        { status: 403, headers }
      );
    }

    const roleChanged = requestedRole !== currentTargetProfile.role;
    if (roleChanged && !callerIsSuperAdmin && !hasUserPermission(callerAuth.profile, "users.manage_roles")) {
      return Response.json(
        { success: false, message: "Forbidden: Missing required privilege (users.manage_roles)." },
        { status: 403, headers }
      );
    }

    let nextCanonicalPermissions: Record<string, boolean>;
    if (targetIsOwner) {
      nextCanonicalPermissions = getDefaultPermissionsForRole("super_admin");
    } else if (body.permissions !== undefined) {
      const sanitizedIncoming = validateAndSanitizePermissions(body.permissions);
      const baseline = roleChanged
        ? getDefaultPermissionsForRole(requestedRole)
        : currentTargetProfile.permissions;
      nextCanonicalPermissions = hydrateUserPermissions(requestedRole, {
        ...baseline,
        ...sanitizedIncoming,
      });
    } else if (roleChanged) {
      nextCanonicalPermissions = getDefaultPermissionsForRole(requestedRole);
    } else {
      nextCanonicalPermissions = hydrateUserPermissions(
        requestedRole,
        currentTargetProfile.permissions,
        body.adminPrivileges ?? currentTargetProfile.adminPrivileges
      );
    }

    const oldPerms = hydrateUserPermissions(currentTargetProfile.role, currentTargetProfile.permissions, currentTargetProfile.adminPrivileges);
    const permissionsChanged = ALL_PERMISSIONS.some((p) => Boolean(oldPerms[p.id]) !== Boolean(nextCanonicalPermissions[p.id]));

    if (permissionsChanged && !callerIsSuperAdmin && !hasUserPermission(callerAuth.profile, "users.manage_permissions")) {
      const roleDefaults = getDefaultPermissionsForRole(requestedRole);
      const matchesRoleDefaults = ALL_PERMISSIONS.every((p) => Boolean(roleDefaults[p.id]) === Boolean(nextCanonicalPermissions[p.id]));
      if (!(roleChanged && matchesRoleDefaults)) {
        return Response.json(
          { success: false, message: "Forbidden: Missing required privilege (users.manage_permissions)." },
          { status: 403, headers }
        );
      }
    }

    if (!roleChanged && !permissionsChanged && !callerIsSuperAdmin && !hasUserPermission(callerAuth.profile, "users.edit") && !hasUserPermission(callerAuth.profile, "users.manage_roles")) {
      return Response.json(
        { success: false, message: "Forbidden: Missing required privilege (users.edit)." },
        { status: 403, headers }
      );
    }

    const synced = syncPermissionsToLegacy(nextCanonicalPermissions);
    const nextDisplayName = body.displayName !== undefined
      ? String(body.displayName || "").trim() || currentTargetProfile.displayName
      : currentTargetProfile.displayName;
    const nextEmail = !targetIsOwner && body.email !== undefined && String(body.email).trim()
      ? String(body.email).trim().toLowerCase()
      : targetEmail;
    const nextIsPremium =
      requestedRole === "super_admin"
        ? 1
        : body.isPremium !== undefined
          ? (body.isPremium ? 1 : 0)
          : (currentTargetProfile.isPremium ? 1 : 0);
    const nowIso = new Date().toISOString();

    await env.DB.prepare(`
      UPDATE users SET
        role = ?,
        display_name = ?,
        email = ?,
        permissions = ?,
        admin_privileges = ?,
        is_premium = ?,
        updated_at = ?
      WHERE id = ?
    `).bind(
      requestedRole,
      nextDisplayName,
      nextEmail,
      JSON.stringify(synced.permissions),
      JSON.stringify(synced.adminPrivileges),
      nextIsPremium,
      nowIso,
      currentTargetProfile.uid
    ).run();

    const refreshedRow: any = await env.DB.prepare("SELECT * FROM users WHERE id = ? LIMIT 1")
      .bind(currentTargetProfile.uid)
      .first()
      .catch(() => null);

    invalidateAuthUserCache(currentTargetProfile.uid, targetEmail);
    invalidateAuthUserCache(currentTargetProfile.uid, nextEmail);

    const updatedProfile = formatUserProfileRow(
      refreshedRow || {
        ...targetRow,
        role: requestedRole,
        display_name: nextDisplayName,
        email: nextEmail,
        permissions: JSON.stringify(synced.permissions),
        admin_privileges: JSON.stringify(synced.adminPrivileges),
        is_premium: nextIsPremium,
        updated_at: nowIso,
      }
    );

    const r2Sync = await syncUserToR2Worker(env, updatedProfile).catch(() => ({ success: false, verified: false }));
    if (r2Sync.success) {
      await env.DB.prepare("UPDATE users SET migrated_to_r2_at = ? WHERE id = ?").bind(nowIso, updatedProfile.uid).run().catch(() => {});
      updatedProfile.migratedToR2At = nowIso;
    }
    await rebuildR2UsersIndexWorker(env).catch(() => {});

    await env.DB.prepare(`
      INSERT INTO audit_logs (id, action, target_uid, performed_by, actor_email, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(
      `audit_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`,
      "user_role_permissions_updated",
      updatedProfile.uid,
      callerAuth.uid,
      callerAuth.email,
      JSON.stringify({
        previousRole: currentTargetProfile.role,
        newRole: updatedProfile.role,
        roleChanged,
        permissionsChanged,
        r2Synced: r2Sync.success,
      }),
      nowIso
    ).run().catch(() => {});

    return Response.json({
      success: true,
      uid: updatedProfile.uid,
      role: updatedProfile.role,
      permissions: updatedProfile.permissions,
      adminPrivileges: updatedProfile.adminPrivileges,
      profile: updatedProfile,
      user: updatedProfile,
    }, { headers });
  }

  if (path === "/api/admin/users/migrate-to-r2" && method === "POST") {
    await ensureAuxTables(env.DB);
    const permAuth = await requireWorkerPermission(request, env, ["users.view", "users.manage_roles", "settings.manage"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }

    try {
      const bucket = resolveBucket(env);
      const { results: deletedRows } = await env.DB.prepare("SELECT id, email FROM deleted_users").all().catch(() => ({ results: [] }));
      const deletedIds = new Set((deletedRows || []).map((r: any) => String(r.id || "").trim()).filter(Boolean));
      const deletedEmails = new Set((deletedRows || []).map((r: any) => String(r.email || "").trim().toLowerCase()).filter(Boolean));

      const { results: d1Rows } = await env.DB.prepare("SELECT * FROM users").all().catch(() => ({ results: [] }));

      const r2ExistingUsers: any[] = [];
      try {
        const indexObj = await bucket.get("users/index.json");
        if (indexObj) {
          const parsedIdx: any = await indexObj.json().catch(() => null);
          if (Array.isArray(parsedIdx?.users)) {
            r2ExistingUsers.push(...parsedIdx.users);
          }
        }
        const listed = await bucket.list({ prefix: "users/", limit: 1000 });
        for (const obj of listed.objects || []) {
          if (obj.key === "users/index.json" || !obj.key.endsWith(".json") || obj.key.slice("users/".length).includes("/")) {
            continue;
          }
          const fileObj = await bucket.get(obj.key);
          if (fileObj) {
            const parsedUser: any = await fileObj.json().catch(() => null);
            if (parsedUser && (parsedUser.uid || parsedUser.id)) {
              r2ExistingUsers.push(parsedUser);
            }
          }
        }
      } catch {}

      const byUid = new Map<string, any>();
      const uidByEmail = new Map<string, string>();
      let totalFound = 0;

      const absorbCandidate = (raw: any, preferOverwrite: boolean) => {
        if (!raw || typeof raw !== "object") return;
        const uid = String(raw.id || raw.uid || "").trim();
        const email = String(raw.email || "").trim().toLowerCase();
        if (!uid) return;
        if (deletedIds.has(uid) || (email && deletedEmails.has(email))) return;
        totalFound++;

        const formatted = formatUserProfileRow(raw);
        if (email && uidByEmail.has(email)) {
          const existingUid = uidByEmail.get(email)!;
          if (existingUid !== uid && !preferOverwrite) {
            return;
          }
          if (existingUid !== uid && preferOverwrite) {
            byUid.delete(existingUid);
          }
        }
        if (byUid.has(uid) && !preferOverwrite) {
          return;
        }
        byUid.set(uid, formatted);
        if (email) {
          uidByEmail.set(email, uid);
        }
      };

      for (const r2u of r2ExistingUsers) absorbCandidate(r2u, false);
      for (const d1u of (d1Rows || [])) absorbCandidate(d1u, true);

      const finalUsers = Array.from(byUid.values());
      const nowIso = new Date().toISOString();
      let migrated = 0;
      let verified = 0;
      let failed = 0;
      const verifiedUsers: any[] = [];

      for (const userProfile of finalUsers) {
        const res = await syncUserToR2Worker(env, userProfile);
        if (res.success) {
          migrated++;
          if (res.verified) {
            verified++;
            await env.DB.prepare(`
              INSERT INTO users (id, email, role, display_name, photo_url, permissions, admin_privileges, account_status, email_verified, is_premium, migrated_to_r2_at, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                role = excluded.role,
                permissions = excluded.permissions,
                admin_privileges = excluded.admin_privileges,
                migrated_to_r2_at = excluded.migrated_to_r2_at,
                updated_at = excluded.updated_at
            `).bind(
              userProfile.uid,
              userProfile.email,
              userProfile.role,
              userProfile.displayName,
              userProfile.photoURL || "",
              JSON.stringify(userProfile.permissions),
              JSON.stringify(userProfile.adminPrivileges),
              userProfile.accountStatus || "active",
              userProfile.emailVerified ? 1 : 0,
              userProfile.isPremium ? 1 : 0,
              nowIso,
              userProfile.createdAt || nowIso,
              nowIso
            ).run().catch(() => {});
            verifiedUsers.push({ ...userProfile, migratedToR2At: nowIso });
          } else {
            failed++;
          }
        } else {
          failed++;
        }
      }

      await rebuildR2UsersIndexWorker(env, verifiedUsers.length > 0 ? verifiedUsers : finalUsers);

      await env.DB.prepare(`
        INSERT INTO audit_logs (id, action, target_uid, performed_by, actor_email, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(
        `audit_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`,
        "users_migrated_to_r2",
        "all",
        permAuth.uid,
        permAuth.email,
        JSON.stringify({ totalFound, deduplicated: finalUsers.length, migrated, verified, failed }),
        nowIso
      ).run().catch(() => {});

      return Response.json({
        success: true,
        totalFound,
        deduplicated: finalUsers.length,
        migrated,
        verified,
        failed,
        users: verifiedUsers.length > 0 ? verifiedUsers : finalUsers,
        bucketName: "tonygists-apps",
        message: `Synchronized & verified ${verified} user profiles in Cloudflare R2 (${failed} failed).`,
      }, { headers });
    } catch (err: any) {
      return Response.json({
        success: false,
        message: `R2 user migration failed: ${err?.message || String(err)}`,
      }, { status: 500, headers });
    }
  }

  if (path === "/api/admin/users/r2-status" && method === "GET") {
    await ensureAuxTables(env.DB);
    const permAuth = await requireWorkerPermission(request, env, ["users.view", "users.manage_roles", "settings.manage"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    try {
      const bucket = resolveBucket(env);
      const d1CountRow: any = await env.DB.prepare("SELECT COUNT(*) as cnt FROM users").first().catch(() => ({ cnt: 0 }));
      let indexUsers: any[] = [];
      let lastUpdated = "";
      const indexObj = await bucket.get("users/index.json").catch(() => null);
      if (indexObj) {
        const parsed: any = await indexObj.json().catch(() => null);
        if (parsed) {
          indexUsers = Array.isArray(parsed.users) ? parsed.users.map(formatUserProfileRow).filter(Boolean) : [];
          lastUpdated = String(parsed.updatedAt || "");
        }
      }
      const listed = await bucket.list({ prefix: "users/", limit: 1000 }).catch(() => ({ objects: [] as any[] }));
      const topJsonFiles = (listed.objects || []).filter(
        (o: any) => o.key !== "users/index.json" && o.key.endsWith(".json") && !o.key.slice("users/".length).includes("/")
      );
      return Response.json({
        success: true,
        r2Ready: true,
        bucketName: "tonygists-apps",
        totalR2Users: Math.max(indexUsers.length, topJsonFiles.length),
        totalD1Users: Number(d1CountRow?.cnt || 0),
        lastUpdated,
        users: indexUsers,
      }, { headers });
    } catch (err: any) {
      return Response.json({ success: false, r2Ready: false, message: err?.message || String(err) }, { status: 500, headers });
    }
  }

  // 12. ANALYTICS ROUTES: track, error, overview, stats, live, events, visitors, visitor/:id, downloads, retention
  if (path === "/api/analytics/track" && method === "POST") {
    try {
      const ua = request.headers.get("User-Agent") || "";
      if (isLikelyBotUserAgent(ua)) {
        return Response.json({ success: true, skipped: "bot" }, { headers });
      }
      const payload: any = await request.json().catch(() => ({}));
      const timestampMs = Date.now();
      const tsIso = new Date(timestampMs).toISOString();
      const reportingDate = getLagosDateString(timestampMs);
      const evType = String(payload.eventType || payload.type || "page_view").trim();
      const visitorId = String(payload.visitorId || "anon").trim();
      const sessionId = String(payload.sessionId || "").trim();
      const appId = String(payload.appId || "").trim();
      const ip = request.headers.get("CF-Connecting-IP") || "";
      const country = payload.country || request.headers.get("CF-IPCountry") || "Unknown";

      // Throttle visitor heartbeat pings (1 write per 3 min per visitor per isolate) to prevent D1 write storms
      if (evType === "visitor_ping" || evType === "heartbeat" || evType === "ping") {
        const throttleId = visitorId && visitorId !== "anon" ? visitorId : ip || "anon";
        if (shouldThrottleKey(`analytics_ping:${throttleId}`, 180_000)) {
          return Response.json({ success: true, throttled: true }, { headers });
        }
      }

      await ensureAuxTables(env.DB);

      // Deduplicate rapid duplicate download events within 25s (uses exact app_id index when possible)
      if ((evType === "app_download" || evType === "download" || evType === "download_served") && appId) {
        const dedupCutoff = timestampMs - 25_000;
        const existingDup: any = sessionId
          ? await env.DB.prepare(
              `SELECT id FROM analytics_events
               WHERE (app_id = ? OR LOWER(app_id) = LOWER(?)) AND event_type IN ('app_download', 'download', 'download_served')
                 AND (session_id = ? OR (visitor_id = ? AND timestamp_ms >= ?))
               LIMIT 1`
            ).bind(appId, appId, sessionId, visitorId, dedupCutoff).first().catch(() => null)
          : await env.DB.prepare(
              `SELECT id FROM analytics_events
               WHERE (app_id = ? OR LOWER(app_id) = LOWER(?)) AND event_type IN ('app_download', 'download', 'download_served')
                 AND visitor_id = ? AND timestamp_ms >= ?
               LIMIT 1`
            ).bind(appId, appId, visitorId, dedupCutoff).first().catch(() => null);
        if (existingDup) {
          return Response.json({ success: true, deduplicated: true, id: existingDup.id }, { headers });
        }
      }

      const id = `ev_${timestampMs}_${Math.random().toString(36).slice(2, 7)}`;
      await env.DB.prepare(`
        INSERT INTO analytics_events (
          id, event_type, timestamp, timestamp_ms, reporting_date, visitor_id, session_id, user_id,
          app_id, app_name, page_url, country, device_type, os, browser, network, ip_address, referrer, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        id, evType, tsIso, timestampMs, reportingDate,
        visitorId, sessionId, String(payload.userId || ""),
        appId, String(payload.appName || ""), String(payload.pageUrl || payload.path || "/"),
        String(country), String(payload.deviceType || payload.device || "Mobile"),
        String(payload.operatingSystem || payload.platform || "Android"), String(payload.browser || "Chrome"),
        String(payload.network || "Unknown"), ip, String(payload.referrer || ""), tsIso
      ).run().catch((err: any) => {
        if (isD1QuotaError(err)) recordD1QuotaError(err);
      });

      return Response.json({ success: true, id }, { headers });
    } catch (err: any) {
      if (isD1QuotaError(err)) {
        recordD1QuotaError(err);
        return createD1QuotaExceededResponse(headers, err);
      }
      return Response.json({ success: false }, { headers });
    }
  }

  if (path === "/api/analytics/error" && method === "POST") {
    return Response.json({ success: true }, { headers });
  }

  const isAnalyticsReadPath =
    path === "/api/analytics/stats" ||
    path === "/api/analytics/overview" ||
    path === "/api/analytics/live" ||
    path === "/api/analytics/realtime" ||
    path === "/api/analytics/events" ||
    path === "/api/analytics/visitors" ||
    /^\/api\/analytics\/visitor\/[^\/]+$/.test(path) ||
    path === "/api/analytics/downloads";

  let analyticsOwnedIds: string[] | null = null;
  if (isAnalyticsReadPath && method === "GET") {
    await ensureAuxTables(env.DB);
    const analyticsAuth = await requireWorkerPermission(request, env, ["analytics.view_all", "analytics.view_own"]);
    if (!analyticsAuth.ok && "status" in analyticsAuth) {
      return Response.json({ success: false, message: analyticsAuth.message }, { status: analyticsAuth.status, headers });
    }
    if (analyticsAuth.ok && !hasUserPermission(analyticsAuth.profile, "analytics.view_all")) {
      const { results: ownedApps } = await env.DB.prepare("SELECT id, creator_id, owner_id, uploaded_by, developer_email, contact_email FROM apps").all().catch(() => ({ results: [] }));
      analyticsOwnedIds = (ownedApps || [])
        .filter((a: any) => isAppOwnedByUser(a, analyticsAuth.uid, analyticsAuth.email))
        .map((a: any) => String(a.id));
    }
  }

  if ((path === "/api/analytics/stats" || path === "/api/analytics/overview") && method === "GET") {
    const timeRangeParam = url.searchParams.get("timeRange") || "all";
    const startDateParam = url.searchParams.get("startDate");
    const endDateParam = url.searchParams.get("endDate");
    const range = resolveLagosDateRange(timeRangeParam, startDateParam, endDateParam);
    const quick = getLagosQuickBoundaries();

    if (range.error) {
      return Response.json({ success: false, message: range.error }, { status: 400, headers });
    }

    const noStoreHeaders = {
      ...headers,
      "Cache-Control": "no-store, no-cache, must-revalidate",
    };

    if (analyticsOwnedIds !== null && analyticsOwnedIds.length === 0) {
      return Response.json({
        success: true,
        scope: "own",
        totalVisitors: 0,
        uniqueVisitors: 0,
        totalPageViews: 0,
        totalAppDownloads: 0,
        registeredUsers: 0,
        newUserRegistrations: 0,
        activeUsers: 0,
        appInstallations: 0,
        conversionRate: 0,
        realtimeActiveVisitors: 0,
        visitorsToday: 0,
        downloadsToday: 0,
        visitorsThisWeek: 0,
        downloadsThisWeek: 0,
        visitorsThisMonth: 0,
        downloadsThisMonth: 0,
        periodLabel: range.label,
        timeRange: range.timeRange,
        startDate: range.startDateStr,
        endDate: range.endDateStr,
        timezone: "Africa/Lagos (WAT, UTC+1)",
        timeSeries: range.buckets.map((b) => ({ date: b.key, label: b.label, visitors: 0, pageViews: 0, downloads: 0 })),
        chartData: range.buckets.map((b) => ({ date: b.key, label: b.label, visitors: 0, pageViews: 0, downloads: 0 })),
        topCountries: [],
        topDevices: [],
        topOperatingSystems: [],
        topBrowsers: [],
        mostVisitedPages: [],
        mostDownloadedApps: [],
        networkBreakdown: [],
        lastUpdated: new Date().toISOString(),
        r2StorageStats: { bucketName: "tonygists-apps", totalObjects: 0, totalSizeBytes: 0, totalSizeFormatted: "0 MB", apksCount: 0, mediaCount: 0, estimatedBandwidthFormatted: "0 MB", lastSynced: new Date().toISOString() },
      }, { headers: noStoreHeaders });
    }

    const isOwnScope = analyticsOwnedIds !== null;
    const ownedPh = isOwnScope ? analyticsOwnedIds!.map(() => "?").join(",") : "";
    const appScopeSql = isOwnScope ? ` AND LOWER(app_id) IN (${ownedPh})` : "";
    const appScopeArgs = isOwnScope ? analyticsOwnedIds!.map((id) => id.toLowerCase()) : [];

    // 1. Fetch filtered period analytics events
    const { results: periodEvents } = await env.DB.prepare(`
      SELECT event_type, timestamp_ms, visitor_id, session_id, user_id, app_id, app_name,
             page_url, country, device_type, os, browser, network
      FROM analytics_events
      WHERE timestamp_ms >= ? AND timestamp_ms < ? ${appScopeSql}
    `).bind(range.startMs, range.endMs, ...appScopeArgs).all().catch(() => ({ results: [] }));

    // 2. Fetch Lagos Today/Week/Month reference counters + realtime 5m
    const refSql = isOwnScope
      ? `SELECT
          count(DISTINCT CASE WHEN timestamp_ms >= ? AND timestamp_ms < ? THEN visitor_id END) as visitors_today,
          sum(CASE WHEN timestamp_ms >= ? AND timestamp_ms < ? AND event_type IN ('app_download', 'download', 'download_served') THEN 1 ELSE 0 END) as downloads_today,
          count(DISTINCT CASE WHEN timestamp_ms >= ? AND timestamp_ms < ? THEN visitor_id END) as visitors_week,
          sum(CASE WHEN timestamp_ms >= ? AND timestamp_ms < ? AND event_type IN ('app_download', 'download', 'download_served') THEN 1 ELSE 0 END) as downloads_week,
          count(DISTINCT CASE WHEN timestamp_ms >= ? AND timestamp_ms < ? THEN visitor_id END) as visitors_month,
          sum(CASE WHEN timestamp_ms >= ? AND timestamp_ms < ? AND event_type IN ('app_download', 'download', 'download_served') THEN 1 ELSE 0 END) as downloads_month,
          count(DISTINCT CASE WHEN timestamp_ms >= ? THEN visitor_id END) as realtime_active
        FROM analytics_events WHERE LOWER(app_id) IN (${ownedPh})`
      : `SELECT
          count(DISTINCT CASE WHEN timestamp_ms >= ? AND timestamp_ms < ? THEN visitor_id END) as visitors_today,
          sum(CASE WHEN timestamp_ms >= ? AND timestamp_ms < ? AND event_type IN ('app_download', 'download', 'download_served') THEN 1 ELSE 0 END) as downloads_today,
          count(DISTINCT CASE WHEN timestamp_ms >= ? AND timestamp_ms < ? THEN visitor_id END) as visitors_week,
          sum(CASE WHEN timestamp_ms >= ? AND timestamp_ms < ? AND event_type IN ('app_download', 'download', 'download_served') THEN 1 ELSE 0 END) as downloads_week,
          count(DISTINCT CASE WHEN timestamp_ms >= ? AND timestamp_ms < ? THEN visitor_id END) as visitors_month,
          sum(CASE WHEN timestamp_ms >= ? AND timestamp_ms < ? AND event_type IN ('app_download', 'download', 'download_served') THEN 1 ELSE 0 END) as downloads_month,
          count(DISTINCT CASE WHEN timestamp_ms >= ? THEN visitor_id END) as realtime_active
        FROM analytics_events`;

    const refStats: any = await env.DB.prepare(refSql).bind(
      quick.todayStartMs, quick.todayEndMs,
      quick.todayStartMs, quick.todayEndMs,
      quick.weekStartMs, quick.todayEndMs,
      quick.weekStartMs, quick.todayEndMs,
      quick.monthStartMs, quick.todayEndMs,
      quick.monthStartMs, quick.todayEndMs,
      Date.now() - 5 * 60_000,
      ...appScopeArgs
    ).first().catch(() => ({}));

    // 3. Aggregate metrics strictly within resolved Lagos period
    const uniqueVisitorSet = new Set<string>();
    const activeUserSet = new Set<string>();
    const sessionSet = new Set<string>();
    const countryMap = new Map<string, number>();
    const deviceMap = new Map<string, number>();
    const osMap = new Map<string, number>();
    const browserMap = new Map<string, number>();
    const pageMap = new Map<string, { path: string; views: number; visitors: Set<string> }>();
    const appDlMap = new Map<string, { appId: string; appName: string; downloads: number }>();
    const networkMap = new Map<string, number>();
    const bucketAcc = new Map<string, { visitors: Set<string>; pageViews: number; downloads: number }>();

    for (const b of range.buckets) {
      bucketAcc.set(b.key, { visitors: new Set<string>(), pageViews: 0, downloads: 0 });
    }

    let totalPageViews = 0;
    let periodDownloads = 0;
    let appInstallations = 0;

    for (const ev of (periodEvents || []) as any[]) {
      const evType = String(ev.event_type || "page_view");
      const vid = String(ev.visitor_id || "anon");
      const sid = String(ev.session_id || "");
      const uid = String(ev.user_id || "");
      const tsMs = Number(ev.timestamp_ms || 0);

      uniqueVisitorSet.add(vid);
      if (sid) sessionSet.add(sid);
      if (uid) activeUserSet.add(uid);

      const bKey = getBucketKeyForTimestamp(tsMs, range);
      const bEntry = bucketAcc.get(bKey);
      if (bEntry) bEntry.visitors.add(vid);

      if (evType === "page_view") {
        totalPageViews++;
        if (bEntry) bEntry.pageViews++;
        const p = String(ev.page_url || "/");
        if (!pageMap.has(p)) pageMap.set(p, { path: p, views: 0, visitors: new Set() });
        const pe = pageMap.get(p)!;
        pe.views++;
        pe.visitors.add(vid);
      } else if (evType === "app_download" || evType === "download" || evType === "download_served") {
        periodDownloads++;
        if (bEntry) bEntry.downloads++;
        const aid = String(ev.app_id || "").trim();
        if (aid) {
          const cur = appDlMap.get(aid) || { appId: aid, appName: String(ev.app_name || aid), downloads: 0 };
          cur.downloads++;
          appDlMap.set(aid, cur);
        }
      } else if (evType === "app_install") {
        appInstallations++;
      }

      const c = String(ev.country || "Unknown").trim() || "Unknown";
      countryMap.set(c, (countryMap.get(c) || 0) + 1);
      const d = String(ev.device_type || "Mobile").trim() || "Mobile";
      deviceMap.set(d, (deviceMap.get(d) || 0) + 1);
      const os = String(ev.os || "Android").trim() || "Android";
      osMap.set(os, (osMap.get(os) || 0) + 1);
      const br = String(ev.browser || "Chrome").trim() || "Chrome";
      browserMap.set(br, (browserMap.get(br) || 0) + 1);
      const net = String(ev.network || "Unknown").trim() || "Unknown";
      networkMap.set(net, (networkMap.get(net) || 0) + 1);
    }

    // Also include recorded rows in `downloads` table within period if not already counted in `analytics_events`
    const { results: periodDlRows } = await env.DB.prepare(
      isOwnScope
        ? `SELECT app_id, app_name, created_at FROM downloads WHERE LOWER(app_id) IN (${ownedPh}) AND created_at IS NOT NULL`
        : `SELECT app_id, app_name, created_at FROM downloads WHERE created_at IS NOT NULL`
    ).bind(...appScopeArgs).all().catch(() => ({ results: [] }));

    let dlTableCount = 0;
    for (const dl of (periodDlRows || []) as any[]) {
      const ms = Date.parse(String(dl.created_at || ""));
      if (!Number.isFinite(ms) || ms < range.startMs || ms >= range.endMs) continue;
      dlTableCount++;
    }

    // Apps table metadata (icons + baseline all-time counts ONLY when timeRange === "all")
    const { results: appsMetaRows } = await env.DB.prepare(
      isOwnScope
        ? `SELECT id, name, icon, icon_url, downloads_count FROM apps WHERE LOWER(id) IN (${ownedPh})`
        : `SELECT id, name, icon, icon_url, downloads_count FROM apps WHERE status IS NULL OR status != 'deleted'`
    ).bind(...appScopeArgs).all().catch(() => ({ results: [] }));

    const appMetaMap = new Map<string, any>();
    let allTimeAppDlSum = 0;
    for (const a of (appsMetaRows || []) as any[]) {
      appMetaMap.set(String(a.id).toLowerCase(), a);
      allTimeAppDlSum += Number(a.downloads_count || 0);
    }

    const totalAppDownloads =
      range.timeRange === "all"
        ? Math.max(allTimeAppDlSum, periodDownloads, dlTableCount)
        : Math.max(periodDownloads, dlTableCount);

    // Registered users & new registrations in period
    let registeredUsers = 0;
    let newUserRegistrations = 0;
    if (!isOwnScope) {
      const { results: userRows } = await env.DB.prepare("SELECT id, created_at, last_active FROM users").all().catch(() => ({ results: [] }));
      registeredUsers = (userRows || []).length;
      for (const u of (userRows || []) as any[]) {
        const cMs = Date.parse(String(u.created_at || ""));
        if (Number.isFinite(cMs) && cMs >= range.startMs && cMs < range.endMs) {
          newUserRegistrations++;
        }
        const aMs = Date.parse(String(u.last_active || ""));
        if (Number.isFinite(aMs) && aMs >= range.startMs && aMs < range.endMs) {
          activeUserSet.add(String(u.id));
        }
      }
    }

    const timeSeries = range.buckets.map((b) => {
      const acc = bucketAcc.get(b.key);
      return {
        date: b.key,
        label: b.label,
        visitors: acc ? acc.visitors.size : 0,
        pageViews: acc ? acc.pageViews : 0,
        downloads: acc ? acc.downloads : 0,
      };
    });

    const totalEvCount = Math.max(1, (periodEvents || []).length);
    const toRanked = (m: Map<string, number>) =>
      Array.from(m.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8);

    const topCountries = toRanked(countryMap).map(([country, count]) => ({
      country,
      countryCode: country.length === 2 ? country : country.slice(0, 2).toUpperCase(),
      count,
      percentage: Number(((count / totalEvCount) * 100).toFixed(1)),
    }));
    const topDevices = toRanked(deviceMap).map(([device, count]) => ({
      device,
      count,
      percentage: Number(((count / totalEvCount) * 100).toFixed(1)),
    }));
    const topOperatingSystems = toRanked(osMap).map(([os, count]) => ({
      os,
      count,
      percentage: Number(((count / totalEvCount) * 100).toFixed(1)),
    }));
    const topBrowsers = toRanked(browserMap).map(([browser, count]) => ({
      browser,
      count,
      percentage: Number(((count / totalEvCount) * 100).toFixed(1)),
    }));
    const mostVisitedPages = Array.from(pageMap.values())
      .sort((a, b) => b.views - a.views)
      .slice(0, 10)
      .map((p) => ({
        path: p.path,
        title: p.path === "/" ? "Storefront Home" : p.path,
        views: p.views,
        uniqueVisitors: p.visitors.size,
      }));
    const networkBreakdown = toRanked(networkMap).map(([network, count]) => ({ network, count }));

    let mostDownloadedApps = Array.from(appDlMap.values())
      .sort((a, b) => b.downloads - a.downloads)
      .slice(0, 10)
      .map((entry) => {
        const meta = appMetaMap.get(entry.appId.toLowerCase());
        return {
          appId: entry.appId,
          appName: meta?.name || entry.appName || entry.appId,
          downloads: entry.downloads,
          icon: meta?.icon_url || meta?.icon || "",
        };
      });

    if (range.timeRange === "all" && mostDownloadedApps.length === 0) {
      mostDownloadedApps = ((appsMetaRows || []) as any[])
        .filter((a) => Number(a.downloads_count || 0) > 0)
        .sort((a, b) => Number(b.downloads_count || 0) - Number(a.downloads_count || 0))
        .slice(0, 10)
        .map((a) => ({
          appId: a.id,
          appName: a.name || a.id,
          downloads: Number(a.downloads_count || 0),
          icon: a.icon_url || a.icon || "",
        }));
    }

    // Real R2 storage summary from bucket binding when available
    let r2StorageStats: any = {
      totalObjects: 0,
      totalSizeBytes: 0,
      totalSizeFormatted: "0 MB",
      apksCount: 0,
      mediaCount: 0,
      estimatedBandwidthFormatted: "0 MB",
      bucketName: "tonygists-apps",
      lastSynced: new Date().toISOString(),
    };
    try {
      const bucket = env.APPS_BUCKET || env.BUCKET;
      if (bucket) {
        const objs = await listAllBucketObjectsPaginated(bucket, undefined, 5);
        let bytes = 0;
        let apksCount = 0;
        let mediaCount = 0;
        for (const o of objs) {
          bytes += o.size;
          if (o.key.toLowerCase().endsWith(".apk")) apksCount++;
          else if (/\.(png|jpg|jpeg|webp|gif|svg)$/i.test(o.key)) mediaCount++;
        }
        r2StorageStats = {
          totalObjects: objs.length,
          totalSizeBytes: bytes,
          totalSizeFormatted: `${(bytes / (1024 * 1024)).toFixed(2)} MB`,
          apksCount,
          mediaCount,
          estimatedBandwidthFormatted: `${((bytes * Math.max(1, totalAppDownloads)) / (1024 * 1024 * Math.max(1, apksCount))).toFixed(1)} MB`,
          bucketName: "tonygists-apps",
          lastSynced: new Date().toISOString(),
        };
      }
    } catch {}

    const uniqueVisitors = uniqueVisitorSet.size;
    const totalVisitors = sessionSet.size > 0 ? Math.max(uniqueVisitors, sessionSet.size) : (periodEvents || []).length;

    return Response.json({
      success: true,
      scope: isOwnScope ? "own" : "all",
      totalVisitors,
      uniqueVisitors,
      totalPageViews,
      totalAppDownloads,
      registeredUsers,
      newUserRegistrations,
      activeUsers: activeUserSet.size || uniqueVisitors,
      appInstallations,
      conversionRate: totalPageViews > 0 ? Number(((totalAppDownloads / totalPageViews) * 100).toFixed(1)) : 0,
      realtimeActiveVisitors: Number(refStats?.realtime_active || 0),
      visitorsToday: Number(refStats?.visitors_today || 0),
      downloadsToday: Number(refStats?.downloads_today || 0),
      visitorsThisWeek: Number(refStats?.visitors_week || 0),
      downloadsThisWeek: Number(refStats?.downloads_week || 0),
      visitorsThisMonth: Number(refStats?.visitors_month || 0),
      downloadsThisMonth: Number(refStats?.downloads_month || 0),
      periodLabel: range.label,
      timeRange: range.timeRange,
      startDate: range.startDateStr,
      endDate: range.endDateStr,
      timezone: `${LAGOS_TIMEZONE} (WAT, UTC+1)`,
      timeSeries,
      chartData: timeSeries,
      topCountries,
      topDevices,
      topOperatingSystems,
      topBrowsers,
      mostVisitedPages,
      mostDownloadedApps,
      networkBreakdown,
      r2StorageStats,
      lastUpdated: new Date().toISOString(),
    }, { headers: noStoreHeaders });
  }

  if ((path === "/api/analytics/live" || path === "/api/analytics/realtime") && method === "GET") {
    const fiveMinsAgo = Date.now() - 5 * 60 * 1000;
    const { results } = await env.DB.prepare(`
      SELECT visitor_id, MAX(timestamp) as lastSeen, MAX(page_url) as currentPath, MAX(country) as country, MAX(device_type) as device, MAX(app_id) as appId
      FROM analytics_events
      WHERE timestamp_ms >= ?
      GROUP BY visitor_id
      LIMIT 50
    `).bind(fiveMinsAgo).all().catch(() => ({ results: [] }));
    const filtered = analyticsOwnedIds !== null
      ? (results || []).filter((r: any) => analyticsOwnedIds!.includes(String(r.appId || "")))
      : (results || []);
    return Response.json({
      activeCount: filtered.length,
      activeSessions: filtered,
      lastUpdated: new Date().toISOString()
    }, { headers });
  }

  if (path === "/api/analytics/events" && method === "GET") {
    const limit = Math.min(100, Number(url.searchParams.get("limit")) || 25);
    const pageNum = Math.max(1, Number(url.searchParams.get("page")) || 1);
    const offset = (pageNum - 1) * limit;
    const timeRange = url.searchParams.get("timeRange") || "all";
    const range = resolveLagosDateRange(timeRange, url.searchParams.get("startDate"), url.searchParams.get("endDate"));
    const searchQ = (url.searchParams.get("search") || "").trim().toLowerCase();
    const typeFilter = (url.searchParams.get("type") || "").trim();
    const countryFilter = (url.searchParams.get("country") || "").trim();
    const deviceFilter = (url.searchParams.get("device") || "").trim();
    const appIdFilter = (url.searchParams.get("appId") || "").trim();

    if (analyticsOwnedIds !== null && analyticsOwnedIds.length === 0) {
      return Response.json({ events: [], total: 0, page: pageNum, totalPages: 1 }, { headers });
    }

    const whereParts: string[] = ["timestamp_ms >= ?", "timestamp_ms < ?"];
    const params: any[] = [range.startMs, range.endMs];

    if (analyticsOwnedIds !== null) {
      whereParts.push(`LOWER(app_id) IN (${analyticsOwnedIds.map(() => "?").join(",")})`);
      params.push(...analyticsOwnedIds.map((id) => id.toLowerCase()));
    }
    if (typeFilter && typeFilter !== "all") {
      whereParts.push("event_type = ?");
      params.push(typeFilter);
    }
    if (countryFilter && countryFilter !== "all") {
      whereParts.push("country = ?");
      params.push(countryFilter);
    }
    if (deviceFilter && deviceFilter !== "all") {
      whereParts.push("device_type = ?");
      params.push(deviceFilter);
    }
    if (appIdFilter && appIdFilter !== "all") {
      whereParts.push("LOWER(app_id) = LOWER(?)");
      params.push(appIdFilter);
    }
    if (searchQ) {
      whereParts.push("(LOWER(visitor_id) LIKE ? OR LOWER(page_url) LIKE ? OR LOWER(app_name) LIKE ? OR LOWER(country) LIKE ?)");
      const like = `%${searchQ}%`;
      params.push(like, like, like, like);
    }

    const whereSql = `WHERE ${whereParts.join(" AND ")}`;
    const { results } = await env.DB.prepare(
      `SELECT * FROM analytics_events ${whereSql} ORDER BY timestamp_ms DESC LIMIT ? OFFSET ?`
    ).bind(...params, limit, offset).all().catch(() => ({ results: [] }));
    const countRow: any = await env.DB.prepare(
      `SELECT count(*) as total FROM analytics_events ${whereSql}`
    ).bind(...params).first().catch(() => ({ total: 0 }));
    const total = Number(countRow?.total || 0);
    return Response.json({
      events: results || [],
      total,
      page: pageNum,
      totalPages: Math.max(1, Math.ceil(total / limit))
    }, { headers });
  }

  if (path === "/api/analytics/visitors" && method === "GET") {
    const limit = Math.min(100, Number(url.searchParams.get("limit")) || 20);
    const pageNum = Math.max(1, Number(url.searchParams.get("page")) || 1);
    const offset = (pageNum - 1) * limit;
    const range = resolveLagosDateRange(
      url.searchParams.get("timeRange") || "all",
      url.searchParams.get("startDate"),
      url.searchParams.get("endDate")
    );
    const { results } = await env.DB.prepare(`
      SELECT visitor_id as visitorId, count(*) as eventsCount, MAX(timestamp) as lastSeen, MAX(country) as country, MAX(device_type) as device
      FROM analytics_events
      WHERE timestamp_ms >= ? AND timestamp_ms < ?
      GROUP BY visitor_id
      ORDER BY MAX(timestamp_ms) DESC
      LIMIT ? OFFSET ?
    `).bind(range.startMs, range.endMs, limit, offset).all().catch(() => ({ results: [] }));
    const countRow: any = await env.DB.prepare(
      "SELECT count(DISTINCT visitor_id) as total FROM analytics_events WHERE timestamp_ms >= ? AND timestamp_ms < ?"
    ).bind(range.startMs, range.endMs).first().catch(() => ({ total: 0 }));
    const total = Number(countRow?.total || 0);
    return Response.json({
      visitors: results || [],
      total,
      page: pageNum,
      totalPages: Math.max(1, Math.ceil(total / limit))
    }, { headers });
  }

  if (path.match(/^\/api\/analytics\/visitor\/[^\/]+$/) && method === "GET") {
    const vid = decodeURIComponent(path.split("/").pop()!);
    const { results } = await env.DB.prepare(
      "SELECT * FROM analytics_events WHERE visitor_id = ? ORDER BY timestamp_ms DESC LIMIT 100"
    ).bind(vid).all().catch(() => ({ results: [] }));
    return Response.json({ visitorId: vid, events: results || [] }, { headers });
  }

  if (path === "/api/analytics/downloads" && method === "GET") {
    const limit = Math.min(100, Number(url.searchParams.get("limit")) || 25);
    const pageNum = Math.max(1, Number(url.searchParams.get("page")) || 1);
    const offset = (pageNum - 1) * limit;
    const range = resolveLagosDateRange(
      url.searchParams.get("timeRange") || "all",
      url.searchParams.get("startDate"),
      url.searchParams.get("endDate")
    );
    if (analyticsOwnedIds !== null && analyticsOwnedIds.length === 0) {
      return Response.json({ downloads: [], total: 0, page: pageNum, totalPages: 1 }, { headers });
    }
    const whereSql = analyticsOwnedIds !== null
      ? `WHERE LOWER(app_id) IN (${analyticsOwnedIds.map(() => "?").join(",")}) AND created_at >= ? AND created_at < ?`
      : `WHERE created_at >= ? AND created_at < ?`;
    const params = analyticsOwnedIds !== null
      ? [...analyticsOwnedIds.map((id) => id.toLowerCase()), range.startIso, range.endIso]
      : [range.startIso, range.endIso];

    const { results } = await env.DB.prepare(
      `SELECT * FROM downloads ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`
    ).bind(...params, limit, offset).all().catch(() => ({ results: [] }));
    const countRow: any = await env.DB.prepare(
      `SELECT count(*) as total FROM downloads ${whereSql}`
    ).bind(...params).first().catch(() => ({ total: 0 }));
    const total = Number(countRow?.total || 0);
    return Response.json({
      downloads: results || [],
      total,
      page: pageNum,
      totalPages: Math.max(1, Math.ceil(total / limit))
    }, { headers });
  }

  if (path === "/api/analytics/retention" && method === "POST") {
    const permAuth = await requireWorkerPermission(request, env, ["storage.cleanup", "settings.manage"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    const body: any = await request.json().catch(() => ({}));
    if (body.action === "anonymize_ips") {
      await env.DB.prepare("UPDATE analytics_events SET ip_address = '0.0.0.0'").run().catch(() => {});
      return Response.json({ success: true, message: "Anonymized recorded IP addresses." }, { headers });
    }
    const cutoff = Date.now() - (Number(body.days) || 90) * 86400000;
    await env.DB.prepare("DELETE FROM analytics_events WHERE timestamp_ms < ?").bind(cutoff).run().catch(() => {});
    return Response.json({ success: true, message: "Pruned old telemetry events." }, { headers });
  }

  // 12B. SMART COUNTDOWN MANAGER PUBLIC & ADMIN ROUTES
  if (path === "/api/countdowns/public" || path.startsWith("/api/countdowns/public/")) {
    const countdownCacheKey = buildPublicCacheKey(url.origin, path, {
      host: url.searchParams.get("host"),
      category: url.searchParams.get("category"),
    });
    if (method === "GET") {
      const cached = await readFromMultiLayerCache(
        countdownCacheKey,
        { ...headers, "Access-Control-Allow-Origin": "*" },
        300
      );
      if (cached) return cached;
    }

    await ensureAuxTables(env.DB);
    const pubRes = await handleCountdownPublicApi(createWorkerCountdownAdapter(env), {
      path,
      method,
      query: {
        host: url.searchParams.get("host"),
        category: url.searchParams.get("category"),
      },
      headers: {
        origin: request.headers.get("Origin") || undefined,
        referer: request.headers.get("Referer") || undefined,
        host: request.headers.get("Host") || undefined,
        ifNoneMatch: request.headers.get("If-None-Match") || undefined,
      },
    });
    if (pubRes) {
      const mergedHeaders = {
        ...headers,
        "Access-Control-Allow-Origin": "*",
        ...(pubRes.headers || {}),
      };
      if (pubRes.notModified) {
        return new Response(null, { status: 304, headers: mergedHeaders });
      }
      if (method === "GET" && pubRes.status === 200) {
        return writeJsonToMultiLayerCache(countdownCacheKey, pubRes.body, mergedHeaders, 300);
      }
      return Response.json(pubRes.body, { status: pubRes.status, headers: mergedHeaders });
    }
  }

  if (path === "/api/admin/countdowns/upload-bg" && method === "POST") {
    const permAuth = await requireWorkerPermission(request, env, [
      "countdowns.configure",
      "countdowns.create",
      "countdowns.edit",
    ]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json(
        { success: false, ...(permAuth.code ? { code: permAuth.code } : {}), message: permAuth.message },
        { status: permAuth.status, headers }
      );
    }
    try {
      const form = await request.formData();
      const file = form.get("file");
      const eventIdRaw = String(form.get("eventId") || "general")
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, "_");
      if (!file || typeof file === "string") {
        return Response.json({ success: false, message: "No background image file provided." }, { status: 400, headers });
      }
      const typedFile = file as File;
      const mime = String(typedFile.type || "").toLowerCase();
      const allowedMimes = ["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif", "image/avif"];
      if (!allowedMimes.includes(mime)) {
        return Response.json(
          { success: false, message: "Unsupported image format. Please upload PNG, JPG, WebP, GIF, or AVIF." },
          { status: 400, headers }
        );
      }
      const bytes = await typedFile.arrayBuffer();
      if (bytes.byteLength > 5 * 1024 * 1024) {
        return Response.json(
          { success: false, message: "Background image exceeds 5 MB maximum size limit." },
          { status: 400, headers }
        );
      }
      const extMap: Record<string, string> = {
        "image/png": "png",
        "image/jpeg": "jpg",
        "image/jpg": "jpg",
        "image/webp": "webp",
        "image/gif": "gif",
        "image/avif": "avif",
      };
      const ext = extMap[mime] || "jpg";
      const storagePath = `countdowns/${eventIdRaw}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const bucket = resolveBucket(env);
      await bucket.put(storagePath, bytes, {
        httpMetadata: {
          contentType: mime,
          cacheControl: "public, max-age=31536000, immutable",
        },
      });
      return Response.json(
        {
          success: true,
          url: `/uploads/${storagePath}`,
          storagePath,
        },
        { headers }
      );
    } catch (err: any) {
      return Response.json(
        { success: false, message: err?.message || "Failed to upload countdown background image." },
        { status: 500, headers }
      );
    }
  }

  if (path === "/api/admin/countdowns" || path.startsWith("/api/admin/countdowns/")) {
    await ensureAuxTables(env.DB);
    const authRes = await verifyWorkerUser(request, env);
    if (!authRes.ok && "status" in authRes) {
      return Response.json(
        { success: false, ...(authRes.code ? { code: authRes.code } : {}), message: authRes.message },
        { status: authRes.status, headers }
      );
    }
    const body = method === "POST" || method === "PUT" ? await request.json().catch(() => ({})) : {};
    const apiRes = await handleCountdownAdminApi(createWorkerCountdownAdapter(env), {
      path,
      method,
      body,
      caller: {
        uid: authRes.uid,
        email: authRes.email,
        role: authRes.role,
        permissions: authRes.profile?.permissions,
        adminPrivileges: authRes.profile?.adminPrivileges,
      },
    });
    if (apiRes) {
      if (method === "POST" || method === "PUT" || method === "DELETE") {
        invalidateMultiLayerCache(url.origin, ["/api/countdowns/public"]);
      }
      return Response.json(apiRes.body, {
        status: apiRes.status,
        headers: { ...headers, ...(apiRes.headers || {}) },
      });
    }
  }

  // 12C. DYNAMIC WEBSITE POPUP MANAGEMENT PUBLIC & ADMIN ROUTES
  if (path === "/api/popups/public" || path.startsWith("/api/popups/public/")) {
    const popupCacheKey = buildPublicCacheKey(url.origin, path);
    const popupClientCc = "no-store, no-cache, must-revalidate";
    const ifNoneMatch = request.headers.get("If-None-Match") || undefined;
    if (method === "GET") {
      const cached = await readFromMultiLayerCache(
        popupCacheKey,
        {
          ...headers,
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Expose-Headers": "ETag",
        },
        300,
        { clientCacheControl: popupClientCc, ifNoneMatch }
      );
      if (cached) return cached;
    }

    await ensureAuxTables(env.DB);
    const pubRes = await handlePopupPublicApi(createWorkerPopupAdapter(env), {
      path,
      method,
      headers: {
        ifNoneMatch,
      },
    });
    if (pubRes) {
      const mergedHeaders = {
        ...headers,
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Expose-Headers": "ETag",
        ...(pubRes.headers || {}),
      };
      if (pubRes.notModified) {
        return new Response(null, { status: 304, headers: mergedHeaders });
      }
      if (method === "GET" && pubRes.status === 200) {
        return writeJsonToMultiLayerCache(
          popupCacheKey,
          pubRes.body,
          mergedHeaders,
          300,
          undefined,
          200,
          { clientCacheControl: popupClientCc }
        );
      }
      return Response.json(pubRes.body, { status: pubRes.status, headers: mergedHeaders });
    }
  }

  if (path === "/api/admin/popups/upload-image" && method === "POST") {
    const authRes = await verifyWorkerUser(request, env);
    if (!authRes.ok && "status" in authRes) {
      return Response.json(
        { success: false, ...(authRes.code ? { code: authRes.code } : {}), message: authRes.message },
        { status: authRes.status, headers }
      );
    }
    const caller = {
      uid: authRes.uid,
      email: authRes.email,
      role: authRes.role,
      permissions: authRes.profile?.permissions,
      adminPrivileges: authRes.profile?.adminPrivileges,
    };
    if (!canCallerManagePopups(caller)) {
      return Response.json(
        { success: false, message: "Permission denied: missing popup management privilege." },
        { status: 403, headers }
      );
    }
    try {
      const form = await request.formData();
      const file = form.get("file");
      const popupIdRaw = String(form.get("popupId") || "general")
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, "_");
      const assetKind = String(form.get("kind") || "banner").trim().toLowerCase() === "logo" ? "logo" : "banner";
      if (!file || typeof file === "string") {
        return Response.json({ success: false, message: "No image file provided." }, { status: 400, headers });
      }
      const typedFile = file as File;
      const mime = String(typedFile.type || "").toLowerCase();
      const allowedMimes = ["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif", "image/avif"];
      if (!allowedMimes.includes(mime)) {
        return Response.json(
          { success: false, message: "Unsupported image format. Please upload PNG, JPG, WebP, GIF, or AVIF." },
          { status: 400, headers }
        );
      }
      const bytes = await typedFile.arrayBuffer();
      if (bytes.byteLength > 5 * 1024 * 1024) {
        return Response.json(
          { success: false, message: "Popup image exceeds 5 MB maximum size limit." },
          { status: 400, headers }
        );
      }
      const extMap: Record<string, string> = {
        "image/png": "png",
        "image/jpeg": "jpg",
        "image/jpg": "jpg",
        "image/webp": "webp",
        "image/gif": "gif",
        "image/avif": "avif",
      };
      const ext = extMap[mime] || "jpg";
      const storagePath = `popups/${popupIdRaw}/${assetKind}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const bucket = resolveBucket(env);
      await bucket.put(storagePath, bytes, {
        httpMetadata: {
          contentType: mime,
          cacheControl: "public, max-age=31536000, immutable",
        },
      });
      return Response.json(
        {
          success: true,
          url: `/uploads/${storagePath}`,
          storagePath,
        },
        { headers }
      );
    } catch (err: any) {
      return Response.json(
        { success: false, message: err?.message || "Failed to upload popup image." },
        { status: 500, headers }
      );
    }
  }

  if (path === "/api/admin/popups" || path.startsWith("/api/admin/popups/")) {
    await ensureAuxTables(env.DB);
    const authRes = await verifyWorkerUser(request, env);
    if (!authRes.ok && "status" in authRes) {
      return Response.json(
        { success: false, ...(authRes.code ? { code: authRes.code } : {}), message: authRes.message },
        { status: authRes.status, headers }
      );
    }
    const body = method === "POST" || method === "PUT" ? await request.json().catch(() => ({})) : {};
    const apiRes = await handlePopupAdminApi(createWorkerPopupAdapter(env), {
      path,
      method,
      body,
      caller: {
        uid: authRes.uid,
        email: authRes.email,
        role: authRes.role,
        permissions: authRes.profile?.permissions,
        adminPrivileges: authRes.profile?.adminPrivileges,
      },
    });
    if (apiRes) {
      if (method === "POST" || method === "PUT" || method === "DELETE") {
        invalidateMultiLayerCache(url.origin, ["/api/popups/public"]);
      }
      return Response.json(apiRes.body, {
        status: apiRes.status,
        headers: { ...headers, ...(apiRes.headers || {}) },
      });
    }
  }

  // 13. GENERIC UPLOAD FALLBACK: POST /api/upload
  if (path === "/api/upload" && method === "POST") {
    const permAuth = await requireWorkerPermission(request, env, ["apps.upload_apk", "apps.create", "apps.edit_own", "apps.edit_all"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    try {
      const form = await request.formData();
      const file = form.get("file");
      const storagePath = cleanKey(String(form.get("storagePath") || "")) || `uploads/${Date.now()}_file`;
      if (!file || typeof file === "string") {
        return Response.json({ success: false, message: "No file provided." }, { status: 400, headers });
      }
      const bucket = resolveBucket(env);
      const bytes = await file.arrayBuffer();
      await bucket.put(storagePath, bytes, {
        httpMetadata: {
          contentType: (file as File).type || "application/octet-stream",
          cacheControl: "public, max-age=31536000, immutable"
        }
      });
      const publicBase = (env.R2_PUBLIC_URL || "https://download.tonygists.name.ng").replace(/\/$/, "");
      return Response.json({
        success: true,
        url: `${publicBase}/${storagePath}`,
        storagePath
      }, { headers });
    } catch (err: any) {
      return Response.json({ success: false, message: err?.message || "Upload failed." }, { status: 500, headers });
    }
  }

  // 14. GENERIC /api/db/:colName & /api/db/:colName/:docId
  const dbColMatch = path.match(/^\/api\/db\/([^\/]+)$/);
  if (dbColMatch) {
    const colName = decodeURIComponent(dbColMatch[1]);
    if (colName.startsWith("_")) {
      return Response.json({ success: false, message: "Forbidden: Internal system collection is not accessible." }, { status: 403, headers });
    }
    await ensureAuxTables(env.DB);

    if (colName === "fraud_reports" && method === "GET") {
      const adminAuth = await verifyWorkerAdmin(request, env, "reviews.moderate");
      if (!adminAuth.ok && "status" in adminAuth) {
        return Response.json({ success: false, message: adminAuth.message }, { status: adminAuth.status, headers });
      }
      const { results } = await env.DB.prepare(`
        SELECT fr.*,
          (SELECT COUNT(*) FROM fraud_report_emails fre WHERE fre.report_id = fr.id) as email_count
        FROM fraud_reports fr
        ORDER BY COALESCE(fr.created_at, fr.updated_at, '') DESC
      `).all().catch(() => ({ results: [] }));
      const items = (results || []).map(formatFraudReportRow).filter(Boolean);
      return Response.json({ success: true, data: items }, { headers });
    }

    if (colName === "audit_logs" || colName === "publishing_audit_logs") {
      const auditAuth = await requireWorkerPermission(request, env, "audit_logs.view");
      if (!auditAuth.ok && "status" in auditAuth) {
        return Response.json({ success: false, message: auditAuth.message }, { status: auditAuth.status, headers });
      }
    }

    if (colName === "users" && method === "GET") {
      const userListAuth = await requireWorkerPermission(request, env, ["users.view", "users.edit", "users.manage_roles"]);
      if (!userListAuth.ok && "status" in userListAuth) {
        return Response.json({ success: false, message: userListAuth.message }, { status: userListAuth.status, headers });
      }
      const { results } = await env.DB.prepare("SELECT * FROM users").all().catch(() => ({ results: [] }));
      return Response.json({ success: true, data: (results || []).map(formatUserProfileRow) }, { headers });
    }

    if (colName === "premium_requests" && method === "GET") {
      const premAuth = await requireWorkerPermission(request, env, ["users.edit", "settings.manage", "users.view"]);
      if (!premAuth.ok && "status" in premAuth) {
        return Response.json({ success: false, message: premAuth.message }, { status: premAuth.status, headers });
      }
    }

    if (colName === "reviews" && method === "GET") {
      const appIdFilter = url.searchParams.get("appId");
      const stmt = appIdFilter
        ? env.DB.prepare("SELECT * FROM reviews WHERE LOWER(app_id) = LOWER(?) AND status = 'published' ORDER BY created_at DESC LIMIT 100").bind(appIdFilter)
        : env.DB.prepare("SELECT * FROM reviews WHERE status = 'published' ORDER BY created_at DESC LIMIT 100");
      const { results } = await stmt.all().catch(() => ({ results: [] }));
      const cleanRows = ((results || []) as any[]).filter(
        (r) =>
          !isRoboticMetadataReview(r.comment, {
            reviewType: r.review_type,
            aiGenerated: r.ai_generated,
            isEditorial: r.is_editorial,
            editorialTitle: r.editorial_title,
          })
      );
      return Response.json({ success: true, data: cleanRows }, { headers: { ...headers, "Cache-Control": "no-store, no-cache, must-revalidate" } });
    }

    if (method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT id, data FROM kv_documents WHERE collection = ? ORDER BY updated_at DESC"
      ).bind(colName).all().catch(() => ({ results: [] }));
      const items = (results || []).map((r: any) => {
        try { return { id: r.id, ...JSON.parse(r.data) }; } catch { return { id: r.id }; }
      });
      return Response.json({ success: true, data: items }, { headers });
    }
  }

  const dbDocMatch = path.match(/^\/api\/db\/([^\/]+)\/([^\/]+)$/);
  if (dbDocMatch) {
    const colName = decodeURIComponent(dbDocMatch[1]);
    const docId = decodeURIComponent(dbDocMatch[2]);
    if (colName.startsWith("_")) {
      return Response.json({ success: false, message: "Forbidden: Internal system collection is not accessible." }, { status: 403, headers });
    }
    await ensureAuxTables(env.DB);

    if (colName === "fraud_reports") {
      const adminAuth = await verifyWorkerAdmin(request, env, "reviews.moderate");
      if (!adminAuth.ok && "status" in adminAuth) {
        return Response.json({ success: false, message: adminAuth.message }, { status: adminAuth.status, headers });
      }

      if (method === "GET") {
        const row: any = await env.DB.prepare(`
          SELECT fr.*,
            (SELECT COUNT(*) FROM fraud_report_emails fre WHERE fre.report_id = fr.id) as email_count
          FROM fraud_reports fr WHERE fr.id = ? LIMIT 1
        `).bind(docId).first().catch(() => null);
        if (!row) {
          return Response.json({ success: false, data: null, message: "Fraud report not found." }, { status: 404, headers });
        }
        return Response.json({ success: true, data: formatFraudReportRow(row) }, { headers });
      }

      if (method === "POST") {
        const existing: any = await env.DB.prepare("SELECT * FROM fraud_reports WHERE id = ? LIMIT 1")
          .bind(docId).first().catch(() => null);
        if (!existing) {
          return Response.json({ success: false, message: "Fraud report not found." }, { status: 404, headers });
        }
        const body: any = await request.json().catch(() => ({}));
        const nowIso = new Date().toISOString();
        const nextStatus = body.status !== undefined ? normalizeFraudStatus(body.status) : normalizeFraudStatus(existing.status);
        await env.DB.prepare(
          "UPDATE fraud_reports SET status = ?, updated_at = ? WHERE id = ?"
        ).bind(nextStatus, nowIso, docId).run();

        const updated: any = await env.DB.prepare("SELECT * FROM fraud_reports WHERE id = ? LIMIT 1").bind(docId).first();
        return Response.json({ success: true, data: formatFraudReportRow(updated) }, { headers });
      }

      if (method === "DELETE") {
        await env.DB.prepare("DELETE FROM fraud_reports WHERE id = ?").bind(docId).run().catch(() => {});
        await env.DB.prepare("DELETE FROM fraud_report_emails WHERE report_id = ?").bind(docId).run().catch(() => {});
        await env.DB.prepare("DELETE FROM kv_documents WHERE collection = 'fraud_reports' AND id = ?").bind(docId).run().catch(() => {});
        return Response.json({ success: true, id: docId }, { headers });
      }
    }

    if (colName === "audit_logs" || colName === "publishing_audit_logs") {
      if (method === "GET") {
        const auditAuth = await requireWorkerPermission(request, env, "audit_logs.view");
        if (!auditAuth.ok && "status" in auditAuth) {
          return Response.json({ success: false, message: auditAuth.message }, { status: auditAuth.status, headers });
        }
      } else {
        return Response.json({ success: false, message: "Audit logs are system-managed and read-only." }, { status: 403, headers });
      }
    }

    if (colName === "users") {
      if (method === "GET") {
        const authRes = await verifyWorkerUser(request, env);
        if (!authRes.ok && "status" in authRes) {
          return Response.json({ success: false, message: authRes.message }, { status: authRes.status, headers });
        }
        if (authRes.ok && authRes.uid !== docId && !hasUserPermission(authRes.profile, "users.view") && !hasUserPermission(authRes.profile, "users.manage_roles")) {
          return Response.json({ success: false, message: "Forbidden: Missing required privilege (users.view)." }, { status: 403, headers });
        }
      } else if (method === "POST") {
        const permAuth = await requireWorkerPermission(request, env, ["users.edit", "users.manage_roles"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
      } else if (method === "DELETE") {
        const permAuth = await requireWorkerPermission(request, env, ["users.manage_roles"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
      }
    }

    if (method === "POST" || method === "DELETE") {
      if (colName === "settings") {
        const requiredPerms =
          docId === "about"
            ? ["about.manage", "settings.manage"]
            : docId === "seo"
              ? ["settings.seo_manage", "settings.manage"]
              : ["settings.manage"];
        const permAuth = await requireWorkerPermission(request, env, requiredPerms);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
      } else if (colName === "coupons") {
        const permAuth = await requireWorkerPermission(request, env, "coupons.manage");
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
      } else if (colName === "notifications") {
        const permAuth = await requireWorkerPermission(request, env, ["push_notifications.manage", "announcements.manage"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
      } else if (colName === "html_blocks") {
        const permAuth = await requireWorkerPermission(request, env, "ads.manage");
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
      } else if (colName === "premium_requests" && method === "DELETE") {
        const permAuth = await requireWorkerPermission(request, env, ["users.edit", "settings.manage"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
      }
    }

    const noStoreDbHeaders = {
      ...headers,
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
      "Pragma": "no-cache",
      "Expires": "0",
      "Surrogate-Control": "no-store"
    };

    if (method === "GET") {
      const row: any = await env.DB.prepare(
        "SELECT data FROM kv_documents WHERE collection = ? AND id = ? LIMIT 1"
      ).bind(colName, docId).first().catch(() => null);
      if (!row?.data) {
        return Response.json({ success: true, data: null }, { headers: noStoreDbHeaders });
      }
      try {
        return Response.json({ success: true, data: JSON.parse(row.data) }, { headers: noStoreDbHeaders });
      } catch {
        return Response.json({ success: true, data: null }, { headers: noStoreDbHeaders });
      }
    }

    if (method === "POST") {
      const existingRow: any = await env.DB.prepare(
        "SELECT data FROM kv_documents WHERE collection = ? AND id = ? LIMIT 1"
      ).bind(colName, docId).first().catch(() => null);
      let existingData: Record<string, any> = {};
      if (existingRow?.data) {
        try { existingData = JSON.parse(existingRow.data); } catch {}
      }
      const body: any = await request.json().catch(() => ({}));
      const now = new Date().toISOString();
      const sanitizedBody = { ...body };
      if (colName === "users") {
        delete sanitizedBody.role;
        delete sanitizedBody.permissions;
        delete sanitizedBody.adminPrivileges;
        delete sanitizedBody.password;
        delete sanitizedBody.password_hash;
      }
      const record = { ...existingData, ...sanitizedBody, id: sanitizedBody.id || existingData.id || docId, updatedAt: now };
      await env.DB.prepare(`
        INSERT INTO kv_documents (collection, id, data, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
      `).bind(colName, docId, JSON.stringify(record), now).run();
      return Response.json({ success: true, data: record }, { headers: noStoreDbHeaders });
    }

    if (method === "DELETE") {
      await env.DB.prepare("DELETE FROM kv_documents WHERE collection = ? AND id = ?").bind(colName, docId).run().catch(() => {});
      return Response.json({ success: true, id: docId }, { headers: noStoreDbHeaders });
    }
  }

  return null;
}
