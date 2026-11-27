/**
 * Unified Two-Factor Authentication (TOTP + Backup Recovery Codes + Reauthentication + MFA Enforcement)
 * Shared between Cloudflare Workers (D1) and Express (server.ts).
 */

import {
  TOTP_ISSUER,
  buildHashedRecoveryCodeList,
  buildOtpAuthUri,
  consumeHashedRecoveryCode,
  decryptSensitiveText,
  encryptSensitiveText,
  formatSetupKeyForDisplay,
  generateRecoveryCodes,
  generateTotpSecret,
  signMfaToken,
  toBase64Url,
  verifyMfaToken,
  verifyTotpCode,
  type StoredRecoveryCode,
} from "./totp";

export const MFA_PENDING_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const MFA_REAUTH_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
export const MFA_CHALLENGE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const MFA_SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours
export const MFA_MAX_ATTEMPTS = 5;
export const MFA_LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes
export const MFA_COOKIE_NAME = "tg_mfa_session";

export interface UserTwoFactorRow {
  user_id: string;
  email: string;
  enabled: number;
  method: string;
  firebase_mfa_uid?: string | null;
  active_secret_enc?: string | null;
  pending_secret_enc?: string | null;
  pending_expires_at?: string | null;
  pending_created_at?: string | null;
  last_used_step?: number | null;
  pending_last_used_step?: number | null;
  recovery_codes_json?: string | null;
  recovery_codes_remaining?: number | null;
  failed_attempts?: number | null;
  locked_until?: string | null;
  last_reauth_at?: string | null;
  enrolled_at?: string | null;
  updated_at?: string | null;
}

export interface MfaChallengeRow {
  id: string;
  user_id: string;
  email: string;
  challenge_type: string;
  expires_at: string;
  used: number;
  attempts: number;
  created_at: string;
  verified_at?: string | null;
}

export interface VerifiedAuthCaller {
  uid: string;
  email: string;
  role: string;
  authTimeSec?: number;
  firebaseSecondFactor?: string | null;
}

export interface MfaStorageAdapter {
  getMasterKeyFromEnv: () => string;
  getKvValue: (collection: string, id: string) => Promise<string | null>;
  setKvValue: (collection: string, id: string, data: string) => Promise<void>;
  setKvValueIfAbsent?: (collection: string, id: string, data: string) => Promise<void>;
  getTwoFactorByUser: (uid: string, email: string) => Promise<UserTwoFactorRow | null>;
  upsertTwoFactorRow: (row: UserTwoFactorRow) => Promise<void>;
  getChallengeById: (id: string) => Promise<MfaChallengeRow | null>;
  insertChallenge: (row: MfaChallengeRow) => Promise<void>;
  updateChallenge: (id: string, patch: { used?: number; attempts?: number; verified_at?: string | null }) => Promise<void>;
  verifyFirebaseTokenAuthTime?: (token: string, expectedUid: string, expectedEmail: string) => Promise<{ ok: boolean; authTimeSec?: number }>;
  verifyPassword?: (uid: string, email: string, password: string) => Promise<boolean>;
  writeAuditLog?: (entry: { actorId: string; actorEmail: string; action: string; details: string }) => Promise<void>;
}

function parseJsonCodes(raw?: string | null): StoredRecoveryCode[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function getOrInitMfaMasterSecret(adapter: MfaStorageAdapter): Promise<string> {
  const fromEnv = String(adapter.getMasterKeyFromEnv() || "").trim();
  if (fromEnv.length >= 16) {
    return fromEnv;
  }

  const readStoredKey = async (): Promise<string | null> => {
    const existing = await adapter.getKvValue("_internal", "mfa_master_key").catch(() => null);
    if (!existing) return null;
    try {
      const parsed = JSON.parse(existing);
      if (parsed?.key && String(parsed.key).length >= 32) {
        return String(parsed.key);
      }
    } catch {}
    return null;
  };

  const existingKey = await readStoredKey();
  if (existingKey) {
    return existingKey;
  }

  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const generatedKey = toBase64Url(randomBytes);
  const payload = JSON.stringify({ key: generatedKey, createdAt: new Date().toISOString() });

  if (adapter.setKvValueIfAbsent) {
    await adapter.setKvValueIfAbsent("_internal", "mfa_master_key", payload).catch(() => {});
  } else {
    await adapter.setKvValue("_internal", "mfa_master_key", payload).catch(() => {});
  }

  // Re-read to ensure concurrent cold-start callers converge on the exact winning persisted key
  const persistedKey = await readStoredKey();
  return persistedKey || generatedKey;
}

export function extractCookieValue(cookieHeader: string | null | undefined, cookieName: string): string {
  if (!cookieHeader) return "";
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const idx = pair.indexOf("=");
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === cookieName) {
      try {
        return decodeURIComponent(pair.slice(idx + 1).trim());
      } catch {
        return pair.slice(idx + 1).trim();
      }
    }
  }
  return "";
}

export function buildMfaSessionCookieHeader(
  token: string | null,
  isHttps: boolean,
  maxAgeSeconds = MFA_SESSION_TTL_SECONDS
): string {
  const secureFlag = isHttps ? "; Secure" : "";
  if (!token) {
    return `${MFA_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureFlag}`;
  }
  return `${MFA_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}${secureFlag}`;
}

export function isMfaReauthValid(row: UserTwoFactorRow | null, callerAuthTimeSec?: number, nowMs = Date.now()): { valid: boolean; expiresAt: string | null } {
  // Check server-recorded recent reauthentication timestamp
  if (row?.last_reauth_at) {
    const reauthMs = Date.parse(row.last_reauth_at);
    if (!Number.isNaN(reauthMs) && nowMs - reauthMs <= MFA_REAUTH_WINDOW_MS) {
      return {
        valid: true,
        expiresAt: new Date(reauthMs + MFA_REAUTH_WINDOW_MS).toISOString(),
      };
    }
  }

  // Also honor a very fresh Firebase auth_time (<= 5 minutes old) from current verified token
  if (typeof callerAuthTimeSec === "number" && callerAuthTimeSec > 0) {
    const authMs = callerAuthTimeSec * 1000;
    if (nowMs - authMs <= 5 * 60 * 1000) {
      return {
        valid: true,
        expiresAt: new Date(authMs + 5 * 60 * 1000).toISOString(),
      };
    }
  }

  return { valid: false, expiresAt: null };
}

export function isLockedOut(row: UserTwoFactorRow | null, nowMs = Date.now()): { locked: boolean; retryAfterSeconds: number; lockedUntil: string | null } {
  if (!row?.locked_until) {
    return { locked: false, retryAfterSeconds: 0, lockedUntil: null };
  }
  const lockedMs = Date.parse(row.locked_until);
  if (Number.isNaN(lockedMs) || lockedMs <= nowMs) {
    return { locked: false, retryAfterSeconds: 0, lockedUntil: null };
  }
  return {
    locked: true,
    retryAfterSeconds: Math.max(1, Math.ceil((lockedMs - nowMs) / 1000)),
    lockedUntil: row.locked_until,
  };
}

export function isAllowedOriginForMutation(headersMap: { origin?: string | null; host?: string | null }): boolean {
  const origin = String(headersMap.origin || "").trim();
  if (!origin) return true; // Non-browser clients / native / server calls
  try {
    const originUrl = new URL(origin);
    const reqHost = String(headersMap.host || "").trim().toLowerCase();
    if (reqHost && originUrl.host.toLowerCase() === reqHost) return true;
    if (
      originUrl.hostname === "tonygists.name.ng" ||
      originUrl.hostname.endsWith(".tonygists.name.ng") ||
      originUrl.hostname === "localhost" ||
      originUrl.hostname === "127.0.0.1"
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isRowTwoFactorEnabled(row: UserTwoFactorRow | null): boolean {
  if (!row || !row.enabled) return false;
  return Boolean(row.active_secret_enc || row.method === "firebase_totp");
}

export async function verifyMfaSessionProof(
  adapter: MfaStorageAdapter,
  row: UserTwoFactorRow | null,
  headersMap: { mfaSessionHeader?: string | null; cookieHeader?: string | null },
  caller?: VerifiedAuthCaller | null
): Promise<{ required: boolean; verified: boolean }> {
  if (!isRowTwoFactorEnabled(row) || !row) {
    return { required: false, verified: true };
  }

  // Recognize Firebase Identity Platform second-factor assertion from verified Firebase JWT
  if (row.method === "firebase_totp" && caller?.firebaseSecondFactor) {
    return { required: true, verified: true };
  }

  const candidateToken =
    String(headersMap.mfaSessionHeader || "").trim() ||
    extractCookieValue(headersMap.cookieHeader, MFA_COOKIE_NAME);

  if (!candidateToken) {
    return { required: true, verified: false };
  }

  const masterSecret = await getOrInitMfaMasterSecret(adapter);
  const claims = await verifyMfaToken<{
    purpose?: string;
    uid?: string;
    enrolledAt?: string;
    exp?: number;
  }>(candidateToken, masterSecret);

  if (!claims || claims.purpose !== "mfa_session" || !claims.uid) {
    return { required: true, verified: false };
  }

  if (claims.uid !== row.user_id) {
    return { required: true, verified: false };
  }

  if (row.enrolled_at && claims.enrolledAt && claims.enrolledAt !== row.enrolled_at) {
    return { required: true, verified: false };
  }

  return { required: true, verified: true };
}

export async function enforceMfaOnProtectedRequest(
  adapter: MfaStorageAdapter,
  caller: VerifiedAuthCaller,
  headersMap: { mfaSessionHeader?: string | null; cookieHeader?: string | null }
): Promise<{ allowed: true } | { allowed: false; status: number; code: string; message: string }> {
  const row = await adapter.getTwoFactorByUser(caller.uid, caller.email).catch(() => null);
  const res = await verifyMfaSessionProof(adapter, row, headersMap, caller);
  if (res.required && !res.verified) {
    return {
      allowed: false,
      status: 403,
      code: "MFA_REQUIRED",
      message: "Two-factor authentication verification required for this session.",
    };
  }
  return { allowed: true };
}

function formatSafeMfaStatus(
  row: UserTwoFactorRow | null,
  caller: VerifiedAuthCaller,
  sessionVerified: boolean,
  nowMs = Date.now()
) {
  const hasPending = Boolean(
    row?.pending_secret_enc &&
      row?.pending_expires_at &&
      Date.parse(row.pending_expires_at) > nowMs
  );
  const reauth = isMfaReauthValid(row, caller.authTimeSec, nowMs);
  const lock = isLockedOut(row, nowMs);
  const codes = parseJsonCodes(row?.recovery_codes_json);
  const enabled = isRowTwoFactorEnabled(row);
  const remainingCount = enabled
    ? codes.filter((c) => !c.used).length
    : 0;

  return {
    enabled,
    method: row?.method || "totp",
    firebaseMfaLinked: Boolean(row?.firebase_mfa_uid || row?.method === "firebase_totp"),
    recoveryCodesRemaining: remainingCount,
    hasPendingEnrollment: hasPending,
    pendingExpiresAt: hasPending ? row?.pending_expires_at || null : null,
    enrolledAt: row?.enrolled_at || null,
    updatedAt: row?.updated_at || null,
    reauthValid: reauth.valid,
    reauthExpiresAt: reauth.expiresAt,
    mfaVerifiedSession: enabled ? sessionVerified : true,
    locked: lock.locked,
    retryAfterSeconds: lock.retryAfterSeconds,
  };
}

function buildEmptyRow(uid: string, email: string): UserTwoFactorRow {
  return {
    user_id: uid,
    email: email.toLowerCase().trim(),
    enabled: 0,
    method: "totp",
    firebase_mfa_uid: null,
    active_secret_enc: null,
    pending_secret_enc: null,
    pending_expires_at: null,
    pending_created_at: null,
    last_used_step: -1,
    pending_last_used_step: -1,
    recovery_codes_json: "[]",
    recovery_codes_remaining: 0,
    failed_attempts: 0,
    locked_until: null,
    last_reauth_at: null,
    enrolled_at: null,
    updated_at: new Date().toISOString(),
  };
}

async function expireStalePendingIfNeeded(adapter: MfaStorageAdapter, row: UserTwoFactorRow | null, nowMs = Date.now()): Promise<UserTwoFactorRow | null> {
  if (!row || !row.pending_secret_enc) return row;
  const expMs = row.pending_expires_at ? Date.parse(row.pending_expires_at) : 0;
  if (!expMs || expMs <= nowMs) {
    const cleaned: UserTwoFactorRow = {
      ...row,
      pending_secret_enc: null,
      pending_expires_at: null,
      pending_created_at: null,
      pending_last_used_step: -1,
      updated_at: new Date(nowMs).toISOString(),
    };
    await adapter.upsertTwoFactorRow(cleaned);
    return cleaned;
  }
  return row;
}

export interface MfaRouteRequest {
  path: string;
  method: string;
  body: any;
  isHttps: boolean;
  headers: {
    origin?: string | null;
    host?: string | null;
    mfaSessionHeader?: string | null;
    cookieHeader?: string | null;
  };
  caller: VerifiedAuthCaller | null;
}

export interface MfaRouteResponse {
  status: number;
  body: Record<string, any>;
  setCookie?: string;
}

export async function handleMfaApiRoute(
  adapter: MfaStorageAdapter,
  req: MfaRouteRequest
): Promise<MfaRouteResponse | null> {
  const { path, method, body, caller, isHttps, headers } = req;
  if (!path.startsWith("/api/2fa/")) return null;

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Logout (clear cookie) works even if auth session already cleared
  if (path === "/api/2fa/logout" && method === "POST") {
    return {
      status: 200,
      body: { success: true, message: "MFA session cleared." },
      setCookie: buildMfaSessionCookieHeader(null, isHttps),
    };
  }

  // All other /api/2fa/* routes require verified primary user identity
  if (!caller || !caller.uid) {
    return {
      status: 401,
      body: { success: false, message: "Authentication required. Please sign in." },
    };
  }

  if (method !== "GET" && !isAllowedOriginForMutation({ origin: headers.origin, host: headers.host })) {
    return {
      status: 403,
      body: { success: false, message: "Cross-origin state-changing request rejected." },
    };
  }

  let row = await adapter.getTwoFactorByUser(caller.uid, caller.email);
  row = await expireStalePendingIfNeeded(adapter, row, nowMs);

  // 1. GET /api/2fa/status
  if (path === "/api/2fa/status" && method === "GET") {
    const proof = await verifyMfaSessionProof(adapter, row, {
      mfaSessionHeader: headers.mfaSessionHeader,
      cookieHeader: headers.cookieHeader,
    }, caller);
    return {
      status: 200,
      body: {
        success: true,
        status: formatSafeMfaStatus(row, caller, proof.verified, nowMs),
      },
    };
  }

  // 2. POST /api/2fa/reauthenticate
  if (path === "/api/2fa/reauthenticate" && method === "POST") {
    const freshIdToken = String(body?.freshIdToken || "").trim();
    const password = String(body?.password || "");

    let verifiedReauth = false;

    if (freshIdToken && adapter.verifyFirebaseTokenAuthTime) {
      const check = await adapter.verifyFirebaseTokenAuthTime(freshIdToken, caller.uid, caller.email).catch(() => ({ ok: false as const }));
      if (check.ok && typeof check.authTimeSec === "number" && nowMs - check.authTimeSec * 1000 <= 5 * 60 * 1000) {
        verifiedReauth = true;
      }
    }

    if (!verifiedReauth && password && adapter.verifyPassword) {
      const pwdValid = await adapter.verifyPassword(caller.uid, caller.email, password).catch(() => false);
      if (pwdValid) {
        verifiedReauth = true;
      }
    }

    // Also allow if the current caller token itself has a fresh auth_time (<= 5 min) AND user confirmed intent
    if (!verifiedReauth && body?.confirmRecentFirebaseAuth && typeof caller.authTimeSec === "number" && nowMs - caller.authTimeSec * 1000 <= 5 * 60 * 1000) {
      verifiedReauth = true;
    }

    if (!verifiedReauth) {
      return {
        status: 401,
        body: {
          success: false,
          code: "REAUTH_FAILED",
          message: "Reauthentication failed. Please re-enter your password or verify with Google again.",
        },
      };
    }

    const baseRow = row || buildEmptyRow(caller.uid, caller.email);
    const updatedRow: UserTwoFactorRow = {
      ...baseRow,
      email: caller.email || baseRow.email,
      last_reauth_at: nowIso,
      updated_at: nowIso,
    };
    await adapter.upsertTwoFactorRow(updatedRow);
    await adapter.writeAuditLog?.({
      actorId: caller.uid,
      actorEmail: caller.email,
      action: "2fa_reauthenticated",
      details: "User completed recent reauthentication for MFA security settings.",
    }).catch(() => {});

    const proof = await verifyMfaSessionProof(adapter, updatedRow, {
      mfaSessionHeader: headers.mfaSessionHeader,
      cookieHeader: headers.cookieHeader,
    }, caller);
    return {
      status: 200,
      body: {
        success: true,
        message: "Identity verified. You may now manage 2FA settings.",
        status: formatSafeMfaStatus(updatedRow, caller, proof.verified, nowMs),
      },
    };
  }

  // 3. POST /api/2fa/login/challenge
  if (path === "/api/2fa/login/challenge" && method === "POST") {
    if (!isRowTwoFactorEnabled(row) || !row) {
      return {
        status: 200,
        body: {
          success: true,
          requires2fa: false,
          mfaVerified: true,
        },
      };
    }

    const proof = await verifyMfaSessionProof(adapter, row, {
      mfaSessionHeader: headers.mfaSessionHeader,
      cookieHeader: headers.cookieHeader,
    }, caller);
    if (proof.verified) {
      let issuedToken: string | undefined;
      let cookieHeader: string | undefined;
      if (row.method === "firebase_totp" && caller.firebaseSecondFactor) {
        const masterSecret = await getOrInitMfaMasterSecret(adapter);
        issuedToken = await signMfaToken(
          {
            purpose: "mfa_session",
            uid: row.user_id,
            enrolledAt: row.enrolled_at || nowIso,
            amr: ["pwd", "mfa"],
            exp: Math.floor(nowMs / 1000) + MFA_SESSION_TTL_SECONDS,
          },
          masterSecret
        );
        cookieHeader = buildMfaSessionCookieHeader(issuedToken, isHttps);
      }
      return {
        status: 200,
        body: {
          success: true,
          requires2fa: false,
          mfaVerified: true,
          ...(issuedToken ? { mfaSessionToken: issuedToken } : {}),
        },
        ...(cookieHeader ? { setCookie: cookieHeader } : {}),
      };
    }

    const challengeId = `mfa_chk_${crypto.randomUUID().replace(/-/g, "")}`;
    const expiresAt = new Date(nowMs + MFA_CHALLENGE_TTL_MS).toISOString();
    await adapter.insertChallenge({
      id: challengeId,
      user_id: row.user_id,
      email: caller.email || row.email,
      challenge_type: "login",
      expires_at: expiresAt,
      used: 0,
      attempts: 0,
      created_at: nowIso,
      verified_at: null,
    });

    const masterSecret = await getOrInitMfaMasterSecret(adapter);
    const challengeToken = await signMfaToken(
      {
        purpose: "mfa_challenge",
        jti: challengeId,
        uid: row.user_id,
        exp: Math.floor((nowMs + MFA_CHALLENGE_TTL_MS) / 1000),
      },
      masterSecret
    );

    const remainingCodes = parseJsonCodes(row.recovery_codes_json).filter((c) => !c.used).length;
    return {
      status: 200,
      body: {
        success: true,
        requires2fa: true,
        challengeToken,
        expiresAt,
        recoveryCodesRemaining: remainingCodes,
      },
    };
  }

  // 4. POST /api/2fa/login/verify
  if (path === "/api/2fa/login/verify" && method === "POST") {
    const challengeToken = String(body?.challengeToken || "").trim();
    const otpCode = String(body?.code || "").trim();
    const recoveryCode = String(body?.recoveryCode || "").trim();

    if (!challengeToken) {
      return { status: 400, body: { success: false, message: "Missing MFA challenge token." } };
    }
    if (!otpCode && !recoveryCode) {
      return { status: 400, body: { success: false, message: "Enter a 6-digit authenticator code or a backup recovery code." } };
    }

    if (!isRowTwoFactorEnabled(row) || !row) {
      return { status: 400, body: { success: false, message: "Two-factor authentication is not active on this account." } };
    }

    const lock = isLockedOut(row, nowMs);
    if (lock.locked) {
      return {
        status: 429,
        body: {
          success: false,
          code: "RATE_LIMITED",
          retryAfterSeconds: lock.retryAfterSeconds,
          message: `Too many failed 2FA attempts. Try again in ${Math.ceil(lock.retryAfterSeconds / 60)} minute(s).`,
        },
      };
    }

    const masterSecret = await getOrInitMfaMasterSecret(adapter);
    const claims = await verifyMfaToken<{ purpose?: string; jti?: string; uid?: string }>(challengeToken, masterSecret);
    if (!claims || claims.purpose !== "mfa_challenge" || !claims.jti || claims.uid !== row.user_id) {
      return { status: 401, body: { success: false, message: "Invalid or expired MFA challenge session. Please sign in again." } };
    }

    const challengeRow = await adapter.getChallengeById(claims.jti);
    if (!challengeRow || challengeRow.user_id !== row.user_id || challengeRow.used || Date.parse(challengeRow.expires_at) <= nowMs) {
      return { status: 401, body: { success: false, message: "MFA challenge has expired or was already completed. Please sign in again." } };
    }
    if (challengeRow.attempts >= MFA_MAX_ATTEMPTS) {
      return {
        status: 429,
        body: {
          success: false,
          code: "RATE_LIMITED",
          message: "Maximum verification attempts reached for this login challenge. Please sign in again.",
        },
      };
    }

    let verified = false;
    let nextLastStep = Number(row.last_used_step ?? -1);
    let nextCodesJson = row.recovery_codes_json || "[]";
    let nextCodesRemaining = Number(row.recovery_codes_remaining ?? 0);
    let usedRecoveryCode = false;
    let replayedError = false;

    if (recoveryCode) {
      const currentCodes = parseJsonCodes(row.recovery_codes_json);
      const consumed = await consumeHashedRecoveryCode(currentCodes, recoveryCode);
      if (consumed.matched) {
        verified = true;
        usedRecoveryCode = true;
        nextCodesJson = JSON.stringify(consumed.updatedList);
        nextCodesRemaining = consumed.remainingCount;
      }
    } else if (row.active_secret_enc) {
      const activeSecret = await decryptSensitiveText(row.active_secret_enc, masterSecret);
      const check = await verifyTotpCode(activeSecret, otpCode, {
        window: 1,
        nowMs,
        minStepExclusive: nextLastStep,
      });
      if (check.valid && typeof check.matchedStep === "number") {
        verified = true;
        nextLastStep = check.matchedStep;
      } else if (check.replayed) {
        replayedError = true;
      }
    } else if (row.method === "firebase_totp") {
      return {
        status: 400,
        body: {
          success: false,
          code: "FIREBASE_MFA_REQUIRED",
          message: "Sign in with Firebase Authentication to verify your authenticator code, or enter a single-use backup recovery code.",
        },
      };
    }

    if (!verified) {
      const nextAttempts = Number(row.failed_attempts || 0) + 1;
      const shouldLock = nextAttempts >= MFA_MAX_ATTEMPTS;
      await adapter.upsertTwoFactorRow({
        ...row,
        failed_attempts: nextAttempts,
        locked_until: shouldLock ? new Date(nowMs + MFA_LOCKOUT_MS).toISOString() : null,
        updated_at: nowIso,
      });
      await adapter.updateChallenge(challengeRow.id, {
        attempts: Number(challengeRow.attempts || 0) + 1,
      });
      return {
        status: shouldLock ? 429 : 400,
        body: {
          success: false,
          code: shouldLock ? "RATE_LIMITED" : replayedError ? "CODE_REPLAYED" : "INVALID_OTP",
          attemptsRemaining: Math.max(0, MFA_MAX_ATTEMPTS - nextAttempts),
          message: shouldLock
            ? "Too many invalid verification codes. Verification is temporarily locked for 5 minutes."
            : replayedError
            ? "This verification code was already used. Wait for the next 30-second code."
            : recoveryCode
            ? "Invalid or already used backup recovery code."
            : "Invalid 6-digit verification code. Please check your authenticator app and try again.",
        },
      };
    }

    const updatedRow: UserTwoFactorRow = {
      ...row,
      last_used_step: nextLastStep,
      recovery_codes_json: nextCodesJson,
      recovery_codes_remaining: nextCodesRemaining,
      failed_attempts: 0,
      locked_until: null,
      updated_at: nowIso,
    };
    await adapter.upsertTwoFactorRow(updatedRow);
    await adapter.updateChallenge(challengeRow.id, { used: 1, verified_at: nowIso });

    const mfaSessionToken = await signMfaToken(
      {
        purpose: "mfa_session",
        uid: row.user_id,
        enrolledAt: row.enrolled_at || nowIso,
        amr: ["pwd", "mfa"],
        exp: Math.floor(nowMs / 1000) + MFA_SESSION_TTL_SECONDS,
      },
      masterSecret
    );

    await adapter.writeAuditLog?.({
      actorId: row.user_id,
      actorEmail: caller.email || row.email,
      action: usedRecoveryCode ? "2fa_login_recovery_code" : "2fa_login_totp",
      details: usedRecoveryCode
        ? `User verified login using single-use backup recovery code (${nextCodesRemaining} remaining).`
        : "User verified login using TOTP authenticator code.",
    }).catch(() => {});

    return {
      status: 200,
      body: {
        success: true,
        verified: true,
        mfaSessionToken,
        usedRecoveryCode,
        recoveryCodesRemaining: nextCodesRemaining,
        status: formatSafeMfaStatus(updatedRow, caller, true, nowMs),
      },
      setCookie: buildMfaSessionCookieHeader(mfaSessionToken, isHttps),
    };
  }

  // Remaining management routes require existing active MFA session verification (if 2FA is already enabled)
  if (isRowTwoFactorEnabled(row)) {
    const proof = await verifyMfaSessionProof(adapter, row, {
      mfaSessionHeader: headers.mfaSessionHeader,
      cookieHeader: headers.cookieHeader,
    }, caller);
    if (!proof.verified) {
      return {
        status: 403,
        body: {
          success: false,
          code: "MFA_REQUIRED",
          message: "Complete two-factor verification before modifying security settings.",
        },
      };
    }
  }

  // 5. POST /api/2fa/enroll/cancel (safe cancellation without touching active authenticator)
  if (path === "/api/2fa/enroll/cancel" && method === "POST") {
    if (row && row.pending_secret_enc) {
      await adapter.upsertTwoFactorRow({
        ...row,
        pending_secret_enc: null,
        pending_expires_at: null,
        pending_created_at: null,
        pending_last_used_step: -1,
        updated_at: nowIso,
      });
    }
    const refreshed = await adapter.getTwoFactorByUser(caller.uid, caller.email);
    return {
      status: 200,
      body: {
        success: true,
        message: "Pending authenticator setup cancelled. Existing security settings remain unchanged.",
        status: formatSafeMfaStatus(refreshed, caller, true, nowMs),
      },
    };
  }

  // 6. All mutating enrollment / regen / disable endpoints require recent reauthentication
  const reauth = isMfaReauthValid(row, caller.authTimeSec, nowMs);
  if (!reauth.valid) {
    return {
      status: 403,
      body: {
        success: false,
        code: "REAUTH_REQUIRED",
        message: "Recent identity verification is required before modifying 2FA settings.",
      },
    };
  }

  // 7. POST /api/2fa/enroll/start
  if (path === "/api/2fa/enroll/start" && method === "POST") {
    const masterSecret = await getOrInitMfaMasterSecret(adapter);
    const baseRow = row || buildEmptyRow(caller.uid, caller.email);
    const pendingSecret = generateTotpSecret(20);
    const pendingSecretEnc = await encryptSensitiveText(pendingSecret, masterSecret);
    const pendingExpiresAt = new Date(nowMs + MFA_PENDING_TTL_MS).toISOString();

    // IMPORTANT: Keep active_secret_enc & enabled untouched so existing authenticator continues working!
    const nextRow: UserTwoFactorRow = {
      ...baseRow,
      email: caller.email || baseRow.email,
      pending_secret_enc: pendingSecretEnc,
      pending_expires_at: pendingExpiresAt,
      pending_created_at: nowIso,
      pending_last_used_step: -1,
      updated_at: nowIso,
    };
    await adapter.upsertTwoFactorRow(nextRow);

    const accountLabel = caller.email || caller.uid;
    const otpauthUri = buildOtpAuthUri({
      secret: pendingSecret,
      accountName: accountLabel,
      issuer: TOTP_ISSUER,
    });

    await adapter.writeAuditLog?.({
      actorId: caller.uid,
      actorEmail: caller.email,
      action: baseRow.enabled ? "2fa_replacement_started" : "2fa_enrollment_started",
      details: baseRow.enabled
        ? "User initiated Switch / Re-link Authenticator setup (existing authenticator remains active)."
        : "User initiated new TOTP authenticator enrollment.",
    }).catch(() => {});

    return {
      status: 200,
      body: {
        success: true,
        otpauthUri,
        setupKey: pendingSecret,
        formattedSetupKey: formatSetupKeyForDisplay(pendingSecret),
        issuer: TOTP_ISSUER,
        accountName: accountLabel,
        expiresAt: pendingExpiresAt,
        isReplacement: Boolean(baseRow.enabled && baseRow.active_secret_enc),
        status: formatSafeMfaStatus(nextRow, caller, true, nowMs),
      },
    };
  }

  // 8. POST /api/2fa/enroll/verify
  if (path === "/api/2fa/enroll/verify" && method === "POST") {
    const code = String(body?.code || "").trim();
    if (!row || !row.pending_secret_enc || !row.pending_expires_at) {
      return {
        status: 400,
        body: { success: false, message: "No active authenticator setup session found. Start a new setup." },
      };
    }
    if (Date.parse(row.pending_expires_at) <= nowMs) {
      await expireStalePendingIfNeeded(adapter, row, nowMs);
      return {
        status: 410,
        body: { success: false, code: "ENROLLMENT_EXPIRED", message: "Enrollment session expired. Please generate a new QR code." },
      };
    }

    const lock = isLockedOut(row, nowMs);
    if (lock.locked) {
      return {
        status: 429,
        body: {
          success: false,
          code: "RATE_LIMITED",
          retryAfterSeconds: lock.retryAfterSeconds,
          message: `Too many failed verification attempts. Try again in ${Math.ceil(lock.retryAfterSeconds / 60)} minute(s).`,
        },
      };
    }

    const masterSecret = await getOrInitMfaMasterSecret(adapter);
    const pendingSecret = await decryptSensitiveText(row.pending_secret_enc, masterSecret);
    const check = await verifyTotpCode(pendingSecret, code, {
      window: 1,
      nowMs,
      minStepExclusive: Number(row.pending_last_used_step ?? -1),
    });

    if (!check.valid || typeof check.matchedStep !== "number") {
      const nextAttempts = Number(row.failed_attempts || 0) + 1;
      const shouldLock = nextAttempts >= MFA_MAX_ATTEMPTS;
      await adapter.upsertTwoFactorRow({
        ...row,
        failed_attempts: nextAttempts,
        locked_until: shouldLock ? new Date(nowMs + MFA_LOCKOUT_MS).toISOString() : null,
        updated_at: nowIso,
      });
      return {
        status: shouldLock ? 429 : 400,
        body: {
          success: false,
          code: shouldLock ? "RATE_LIMITED" : check.replayed ? "CODE_REPLAYED" : "INVALID_OTP",
          attemptsRemaining: Math.max(0, MFA_MAX_ATTEMPTS - nextAttempts),
          message: shouldLock
            ? "Too many invalid codes. Verification locked for 5 minutes; your existing security settings were not changed."
            : check.replayed
            ? "This 6-digit code was already used. Please wait for the next code."
            : "Invalid 6-digit verification code. Verify your device clock and try again.",
        },
      };
    }

    const isReplacement = Boolean(row.enabled && row.active_secret_enc);
    const plaintextRecoveryCodes = generateRecoveryCodes(10);
    const hashedCodes = await buildHashedRecoveryCodeList(plaintextRecoveryCodes);
    const firebaseMfaUid = body?.firebaseMfaUid ? String(body.firebaseMfaUid) : row.firebase_mfa_uid || null;

    const committedRow: UserTwoFactorRow = {
      ...row,
      email: caller.email || row.email,
      enabled: 1,
      method: firebaseMfaUid ? "firebase_totp" : "totp",
      firebase_mfa_uid: firebaseMfaUid,
      active_secret_enc: row.pending_secret_enc,
      pending_secret_enc: null,
      pending_expires_at: null,
      pending_created_at: null,
      last_used_step: check.matchedStep,
      pending_last_used_step: -1,
      recovery_codes_json: JSON.stringify(hashedCodes),
      recovery_codes_remaining: plaintextRecoveryCodes.length,
      failed_attempts: 0,
      locked_until: null,
      enrolled_at: nowIso,
      updated_at: nowIso,
    };
    await adapter.upsertTwoFactorRow(committedRow);

    const mfaSessionToken = await signMfaToken(
      {
        purpose: "mfa_session",
        uid: committedRow.user_id,
        enrolledAt: nowIso,
        amr: ["pwd", "mfa"],
        exp: Math.floor(nowMs / 1000) + MFA_SESSION_TTL_SECONDS,
      },
      masterSecret
    );

    await adapter.writeAuditLog?.({
      actorId: caller.uid,
      actorEmail: caller.email,
      action: isReplacement ? "2fa_authenticator_replaced" : "2fa_activated",
      details: isReplacement
        ? "User verified replacement authenticator and rotated backup recovery codes."
        : "User verified and activated TOTP two-factor authentication.",
    }).catch(() => {});

    return {
      status: 200,
      body: {
        success: true,
        enabled: true,
        isReplacement,
        recoveryCodes: plaintextRecoveryCodes,
        recoveryCodesRemaining: plaintextRecoveryCodes.length,
        mfaSessionToken,
        message: isReplacement
          ? "Authenticator switched successfully. Your previous authenticator is now deactivated."
          : "Two-factor authentication is now enabled on your account.",
        status: formatSafeMfaStatus(committedRow, caller, true, nowMs),
      },
      setCookie: buildMfaSessionCookieHeader(mfaSessionToken, isHttps),
    };
  }

  // 9. POST /api/2fa/recovery-codes/regenerate
  if (path === "/api/2fa/recovery-codes/regenerate" && method === "POST") {
    const code = String(body?.code || "").trim();
    if (!row || !row.enabled || !row.active_secret_enc) {
      return { status: 400, body: { success: false, message: "Enable 2FA before regenerating recovery codes." } };
    }

    const lock = isLockedOut(row, nowMs);
    if (lock.locked) {
      return {
        status: 429,
        body: {
          success: false,
          code: "RATE_LIMITED",
          retryAfterSeconds: lock.retryAfterSeconds,
          message: `Too many failed attempts. Try again in ${Math.ceil(lock.retryAfterSeconds / 60)} minute(s).`,
        },
      };
    }

    const masterSecret = await getOrInitMfaMasterSecret(adapter);
    const activeSecret = await decryptSensitiveText(row.active_secret_enc, masterSecret);
    const check = await verifyTotpCode(activeSecret, code, {
      window: 1,
      nowMs,
      minStepExclusive: Number(row.last_used_step ?? -1),
    });

    if (!check.valid || typeof check.matchedStep !== "number") {
      const nextAttempts = Number(row.failed_attempts || 0) + 1;
      const shouldLock = nextAttempts >= MFA_MAX_ATTEMPTS;
      await adapter.upsertTwoFactorRow({
        ...row,
        failed_attempts: nextAttempts,
        locked_until: shouldLock ? new Date(nowMs + MFA_LOCKOUT_MS).toISOString() : null,
        updated_at: nowIso,
      });
      return {
        status: shouldLock ? 429 : 400,
        body: {
          success: false,
          code: shouldLock ? "RATE_LIMITED" : check.replayed ? "CODE_REPLAYED" : "INVALID_OTP",
          attemptsRemaining: Math.max(0, MFA_MAX_ATTEMPTS - nextAttempts),
          message: shouldLock
            ? "Too many invalid verification codes. Locked for 5 minutes; existing recovery codes were preserved."
            : check.replayed
            ? "Code already used. Wait for the next 30-second code."
            : "Enter a valid 6-digit code from your active authenticator app to regenerate recovery codes.",
        },
      };
    }

    // Only replace old recovery codes AFTER verification succeeds
    const plaintextCodes = generateRecoveryCodes(10);
    const hashedCodes = await buildHashedRecoveryCodeList(plaintextCodes);
    const updatedRow: UserTwoFactorRow = {
      ...row,
      last_used_step: check.matchedStep,
      recovery_codes_json: JSON.stringify(hashedCodes),
      recovery_codes_remaining: plaintextCodes.length,
      failed_attempts: 0,
      locked_until: null,
      updated_at: nowIso,
    };
    await adapter.upsertTwoFactorRow(updatedRow);

    await adapter.writeAuditLog?.({
      actorId: caller.uid,
      actorEmail: caller.email,
      action: "2fa_recovery_codes_regenerated",
      details: "User regenerated backup recovery codes (previous unused codes invalidated).",
    }).catch(() => {});

    return {
      status: 200,
      body: {
        success: true,
        recoveryCodes: plaintextCodes,
        recoveryCodesRemaining: plaintextCodes.length,
        message: "New backup recovery codes generated. Previous recovery codes are now invalid.",
        status: formatSafeMfaStatus(updatedRow, caller, true, nowMs),
      },
    };
  }

  // 10. POST /api/2fa/disable
  if (path === "/api/2fa/disable" && method === "POST") {
    const code = String(body?.code || "").trim();
    const recoveryCode = String(body?.recoveryCode || "").trim();
    if (!row || !row.enabled || !row.active_secret_enc) {
      return { status: 400, body: { success: false, message: "Two-factor authentication is not enabled." } };
    }

    const lock = isLockedOut(row, nowMs);
    if (lock.locked) {
      return {
        status: 429,
        body: {
          success: false,
          code: "RATE_LIMITED",
          retryAfterSeconds: lock.retryAfterSeconds,
          message: `Too many failed attempts. Try again in ${Math.ceil(lock.retryAfterSeconds / 60)} minute(s).`,
        },
      };
    }

    const masterSecret = await getOrInitMfaMasterSecret(adapter);
    let verified = false;
    let replayed = false;

    if (recoveryCode) {
      const currentCodes = parseJsonCodes(row.recovery_codes_json);
      const consumed = await consumeHashedRecoveryCode(currentCodes, recoveryCode);
      verified = consumed.matched;
    } else {
      const activeSecret = await decryptSensitiveText(row.active_secret_enc, masterSecret);
      const check = await verifyTotpCode(activeSecret, code, {
        window: 1,
        nowMs,
        minStepExclusive: Number(row.last_used_step ?? -1),
      });
      verified = check.valid;
      replayed = Boolean(check.replayed);
    }

    if (!verified) {
      const nextAttempts = Number(row.failed_attempts || 0) + 1;
      const shouldLock = nextAttempts >= MFA_MAX_ATTEMPTS;
      await adapter.upsertTwoFactorRow({
        ...row,
        failed_attempts: nextAttempts,
        locked_until: shouldLock ? new Date(nowMs + MFA_LOCKOUT_MS).toISOString() : null,
        updated_at: nowIso,
      });
      return {
        status: shouldLock ? 429 : 400,
        body: {
          success: false,
          code: shouldLock ? "RATE_LIMITED" : replayed ? "CODE_REPLAYED" : "INVALID_OTP",
          attemptsRemaining: Math.max(0, MFA_MAX_ATTEMPTS - nextAttempts),
          message: shouldLock
            ? "Too many invalid attempts. Try again in 5 minutes."
            : replayed
            ? "This code was already used. Wait for the next 30-second code."
            : "Valid 6-digit authenticator code or backup recovery code is required to disable 2FA.",
        },
      };
    }

    const disabledRow: UserTwoFactorRow = {
      ...buildEmptyRow(row.user_id, caller.email || row.email),
      last_reauth_at: row.last_reauth_at || nowIso,
      updated_at: nowIso,
    };
    await adapter.upsertTwoFactorRow(disabledRow);

    await adapter.writeAuditLog?.({
      actorId: caller.uid,
      actorEmail: caller.email,
      action: "2fa_disabled",
      details: "User verified identity and disabled two-factor authentication.",
    }).catch(() => {});

    return {
      status: 200,
      body: {
        success: true,
        enabled: false,
        message: "Two-factor authentication has been disabled.",
        status: formatSafeMfaStatus(disabledRow, caller, true, nowMs),
      },
      setCookie: buildMfaSessionCookieHeader(null, isHttps),
    };
  }

  // 11. POST /api/2fa/firebase/enrolled (Syncs Firebase Identity Platform TOTP enrollment & issues recovery codes)
  if (path === "/api/2fa/firebase/enrolled" && method === "POST") {
    const factorUid = String(body?.factorUid || "").trim() || "totp";
    const baseRow = row || buildEmptyRow(caller.uid, caller.email);
    const isReplacement = Boolean(body?.isReplacement || isRowTwoFactorEnabled(baseRow));
    const plaintextRecoveryCodes = generateRecoveryCodes(10);
    const hashedCodes = await buildHashedRecoveryCodeList(plaintextRecoveryCodes);
    const masterSecret = await getOrInitMfaMasterSecret(adapter);

    const committedRow: UserTwoFactorRow = {
      ...baseRow,
      email: caller.email || baseRow.email,
      enabled: 1,
      method: "firebase_totp",
      firebase_mfa_uid: factorUid,
      active_secret_enc: null,
      pending_secret_enc: null,
      pending_expires_at: null,
      pending_created_at: null,
      last_used_step: -1,
      pending_last_used_step: -1,
      recovery_codes_json: JSON.stringify(hashedCodes),
      recovery_codes_remaining: plaintextRecoveryCodes.length,
      failed_attempts: 0,
      locked_until: null,
      enrolled_at: nowIso,
      updated_at: nowIso,
    };
    await adapter.upsertTwoFactorRow(committedRow);

    const mfaSessionToken = await signMfaToken(
      {
        purpose: "mfa_session",
        uid: committedRow.user_id,
        enrolledAt: nowIso,
        amr: ["pwd", "mfa"],
        exp: Math.floor(nowMs / 1000) + MFA_SESSION_TTL_SECONDS,
      },
      masterSecret
    );

    await adapter.writeAuditLog?.({
      actorId: caller.uid,
      actorEmail: caller.email,
      action: isReplacement ? "2fa_authenticator_replaced" : "2fa_activated",
      details: isReplacement
        ? "User replaced Firebase Identity Platform TOTP authenticator and rotated backup recovery codes."
        : "User activated Firebase Identity Platform TOTP two-factor authentication.",
    }).catch(() => {});

    return {
      status: 200,
      body: {
        success: true,
        enabled: true,
        method: "firebase_totp",
        isReplacement,
        recoveryCodes: plaintextRecoveryCodes,
        recoveryCodesRemaining: plaintextRecoveryCodes.length,
        mfaSessionToken,
        message: isReplacement
          ? "Authenticator switched successfully via Firebase MFA. Your previous authenticator is now deactivated."
          : "Two-factor authentication is now enabled via Firebase Identity Platform.",
        status: formatSafeMfaStatus(committedRow, caller, true, nowMs),
      },
      setCookie: buildMfaSessionCookieHeader(mfaSessionToken, isHttps),
    };
  }

  // 12. POST /api/2fa/firebase/recovery-codes/regenerate
  if (path === "/api/2fa/firebase/recovery-codes/regenerate" && method === "POST") {
    if (!isRowTwoFactorEnabled(row) || !row || row.method !== "firebase_totp") {
      return {
        status: 400,
        body: { success: false, message: "Firebase Identity Platform 2FA is not currently enabled on this account." },
      };
    }

    const plaintextCodes = generateRecoveryCodes(10);
    const hashedCodes = await buildHashedRecoveryCodeList(plaintextCodes);
    const updatedRow: UserTwoFactorRow = {
      ...row,
      recovery_codes_json: JSON.stringify(hashedCodes),
      recovery_codes_remaining: plaintextCodes.length,
      failed_attempts: 0,
      locked_until: null,
      updated_at: nowIso,
    };
    await adapter.upsertTwoFactorRow(updatedRow);

    await adapter.writeAuditLog?.({
      actorId: caller.uid,
      actorEmail: caller.email,
      action: "2fa_recovery_codes_regenerated",
      details: "User regenerated backup recovery codes for Firebase MFA.",
    }).catch(() => {});

    return {
      status: 200,
      body: {
        success: true,
        recoveryCodes: plaintextCodes,
        recoveryCodesRemaining: plaintextCodes.length,
        message: "New backup recovery codes generated. Previous recovery codes are now invalid.",
        status: formatSafeMfaStatus(updatedRow, caller, true, nowMs),
      },
    };
  }

  // 13. POST /api/2fa/firebase/unenrolled
  if (path === "/api/2fa/firebase/unenrolled" && method === "POST") {
    const disabledRow: UserTwoFactorRow = {
      ...buildEmptyRow(row?.user_id || caller.uid, caller.email || row?.email || ""),
      last_reauth_at: row?.last_reauth_at || nowIso,
      updated_at: nowIso,
    };
    await adapter.upsertTwoFactorRow(disabledRow);

    await adapter.writeAuditLog?.({
      actorId: caller.uid,
      actorEmail: caller.email,
      action: "2fa_disabled",
      details: "User unenrolled Firebase Identity Platform TOTP authenticator and disabled 2FA.",
    }).catch(() => {});

    return {
      status: 200,
      body: {
        success: true,
        enabled: false,
        message: "Two-factor authentication has been disabled.",
        status: formatSafeMfaStatus(disabledRow, caller, true, nowMs),
      },
      setCookie: buildMfaSessionCookieHeader(null, isHttps),
    };
  }

  return null;
}
