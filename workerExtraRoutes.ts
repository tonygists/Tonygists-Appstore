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

export interface WorkerEnv {
  DB: D1Database;
  APPS_BUCKET?: R2Bucket;
  BUCKET?: R2Bucket;
  R2_PUBLIC_URL?: string;
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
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

export async function verifyFirebaseIdToken(token: string): Promise<{ uid: string; email: string }> {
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
  return { uid, email };
}

export async function verifyWorkerUser(
  request: Request,
  env: WorkerEnv
): Promise<
  | { ok: true; uid: string; email: string; role: string; profile: any }
  | { ok: false; status: number; message: string }
> {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token || token === "null" || token === "undefined") {
    return { ok: false, status: 401, message: "Authentication required. Please sign in." };
  }

  let uid = "";
  let email = "";
  let userRow: any = null;

  if (token.split(".").length === 3) {
    try {
      const verified = await verifyFirebaseIdToken(token);
      uid = verified.uid;
      email = verified.email;
    } catch (err: any) {
      return { ok: false, status: 401, message: err?.message || "Invalid or expired authentication token." };
    }
    userRow = await env.DB.prepare(
      "SELECT * FROM users WHERE id = ? OR (email != '' AND LOWER(email) = LOWER(?)) LIMIT 1"
    )
      .bind(uid, email)
      .first()
      .catch(() => null);
  } else if (token.startsWith("user_")) {
    userRow = await env.DB.prepare("SELECT * FROM users WHERE id = ? LIMIT 1")
      .bind(token)
      .first()
      .catch(() => null);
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

  return {
    ok: true,
    uid: profile.uid || uid,
    email: profile.email || email,
    role: profile.role,
    profile,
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
  const row: any = await env.DB.prepare(
    "SELECT id, creator_id, owner_id, uploaded_by, developer_email, contact_email FROM apps WHERE id = ? OR LOWER(id) = ? OR slug = ? LIMIT 1"
  )
    .bind(appId, cleanAppId, appId)
    .first()
    .catch(() => null);
  if (!row) {
    return allowCreateIfMissing;
  }
  return isAppOwnedByUser(row, uid, email);
}

export async function requireWorkerPermission(
  request: Request,
  env: WorkerEnv,
  permissionOrList: string | string[],
  options?: { appId?: string }
): Promise<
  | { ok: true; uid: string; email: string; role: string; profile: any }
  | { ok: false; status: number; message: string }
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
      const isOwner = await checkWorkerAppOwnership(env, authRes.uid, authRes.email, options.appId, canCreate);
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
): Promise<{ ok: true; uid: string; email: string; role: string; profile: any } | { ok: false; status: number; message: string }> {
  return requireWorkerPermission(request, env, requiredPermission);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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

  // 4. REVIEWS BY APP ID: GET/POST/PUT/DELETE /api/apps/:appId/reviews*
  const reviewsBaseMatch = path.match(/^\/api\/apps\/([^\/]+)\/reviews$/);
  if (reviewsBaseMatch) {
    const rawAppId = decodeURIComponent(reviewsBaseMatch[1]);
    if (method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT * FROM reviews WHERE LOWER(app_id) = LOWER(?) ORDER BY created_at DESC LIMIT 100"
      ).bind(rawAppId).all().catch(() => ({ results: [] }));

      const reviews = (results || []).map((r: any) => ({
        id: r.id,
        appId: r.app_id,
        userId: r.user_id || "anon",
        userName: r.user_name || "Verified User",
        userEmail: r.user_email || "",
        rating: Number(r.rating || 5),
        comment: r.comment || "",
        helpfulCount: Number(r.helpful_count || 0),
        isEditorial: Boolean(r.is_editorial),
        createdAt: r.created_at,
        updatedAt: r.updated_at || r.created_at
      }));
      return Response.json({ success: true, reviews }, { headers });
    }

    if (method === "POST") {
      const body: any = await request.json().catch(() => ({}));
      let editorialActor: { uid: string; email: string } | null = null;
      if (body.isEditorial) {
        const permAuth = await requireWorkerPermission(request, env, ["reviews.reply", "reviews.moderate"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        if (permAuth.ok) {
          editorialActor = { uid: permAuth.uid, email: permAuth.email };
        }
      }
      const id = body.id || `review-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const now = new Date().toISOString();
      const userName = body.userName || body.author || "Verified User";
      const rating = Math.min(5, Math.max(1, Number(body.rating || 5)));
      const comment = String(body.comment || body.text || "").trim();

      if (!comment) {
        return Response.json({ success: false, message: "Review comment cannot be empty." }, { status: 400, headers });
      }

      await ensureAppsMissingColumns(env.DB);
      await env.DB.prepare(`
        INSERT INTO reviews (id, app_id, user_id, user_name, user_email, rating, comment, helpful_count, is_editorial, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
      `).bind(
        id, rawAppId, editorialActor?.uid || body.userId || "anon",
        userName, editorialActor?.email || body.userEmail || "",
        rating, comment, body.isEditorial ? 1 : 0, now, now
      ).run();

      await env.DB.prepare(`
        UPDATE apps SET
          reviews_count = (SELECT COUNT(*) FROM reviews WHERE LOWER(app_id) = LOWER(?)),
          average_rating = COALESCE((SELECT AVG(rating) FROM reviews WHERE LOWER(app_id) = LOWER(?)), 5.0)
        WHERE LOWER(id) = LOWER(?)
      `).bind(rawAppId, rawAppId, rawAppId).run().catch(() => {});

      const review = {
        id, appId: rawAppId, userId: editorialActor?.uid || body.userId || "anon", userName, rating, comment,
        helpfulCount: 0, isEditorial: Boolean(body.isEditorial), createdAt: now, updatedAt: now
      };
      return Response.json({ success: true, review }, { headers });
    }
  }

  const reviewItemMatch = path.match(/^\/api\/apps\/([^\/]+)\/reviews\/([^\/]+)$/);
  if (reviewItemMatch) {
    const rawAppId = decodeURIComponent(reviewItemMatch[1]);
    const reviewId = decodeURIComponent(reviewItemMatch[2]);
    if (method === "PUT") {
      const userAuth = await verifyWorkerUser(request, env);
      if (!userAuth.ok && "status" in userAuth) {
        return Response.json({ success: false, message: userAuth.message }, { status: userAuth.status, headers });
      }
      const existingReview: any = await env.DB.prepare("SELECT * FROM reviews WHERE id = ? LIMIT 1").bind(reviewId).first().catch(() => null);
      if (!existingReview) {
        return Response.json({ success: false, message: "Review not found." }, { status: 404, headers });
      }
      const isAuthor = existingReview.user_id && existingReview.user_id === (userAuth as any).uid;
      const canModerate = hasUserPermission((userAuth as any).profile, "reviews.moderate");
      if (!isAuthor && !canModerate) {
        return Response.json({ success: false, message: "Forbidden: Missing required privilege (reviews.moderate)." }, { status: 403, headers });
      }
      const body: any = await request.json().catch(() => ({}));
      const now = new Date().toISOString();
      await env.DB.prepare(
        "UPDATE reviews SET rating = COALESCE(?, rating), comment = COALESCE(?, comment), updated_at = ? WHERE id = ?"
      ).bind(body.rating !== undefined ? Number(body.rating) : null, body.comment ?? null, now, reviewId).run();

      await env.DB.prepare(`
        UPDATE apps SET
          average_rating = COALESCE((SELECT AVG(rating) FROM reviews WHERE LOWER(app_id) = LOWER(?)), 5.0)
        WHERE LOWER(id) = LOWER(?)
      `).bind(rawAppId, rawAppId).run().catch(() => {});

      return Response.json({ success: true, review: { id: reviewId, ...body, updatedAt: now } }, { headers });
    }
    if (method === "DELETE") {
      const userAuth = await verifyWorkerUser(request, env);
      if (!userAuth.ok && "status" in userAuth) {
        return Response.json({ success: false, message: userAuth.message }, { status: userAuth.status, headers });
      }
      const existingReview: any = await env.DB.prepare("SELECT * FROM reviews WHERE id = ? LIMIT 1").bind(reviewId).first().catch(() => null);
      const isAuthor = existingReview && existingReview.user_id && existingReview.user_id === (userAuth as any).uid;
      const canModerate = hasUserPermission((userAuth as any).profile, "reviews.moderate");
      if (!isAuthor && !canModerate) {
        return Response.json({ success: false, message: "Forbidden: Missing required privilege (reviews.moderate)." }, { status: 403, headers });
      }
      await env.DB.prepare("DELETE FROM reviews WHERE id = ?").bind(reviewId).run();
      await env.DB.prepare(`
        UPDATE apps SET
          reviews_count = (SELECT COUNT(*) FROM reviews WHERE LOWER(app_id) = LOWER(?)),
          average_rating = COALESCE((SELECT AVG(rating) FROM reviews WHERE LOWER(app_id) = LOWER(?)), 5.0)
        WHERE LOWER(id) = LOWER(?)
      `).bind(rawAppId, rawAppId, rawAppId).run().catch(() => {});
      return Response.json({ success: true, message: "Review deleted." }, { headers });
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
      "SELECT * FROM app_assets WHERE sha256_hash = ? LIMIT 1"
    ).bind(hash).first().catch(() => null);
    if (found) {
      const appRow: any = await env.DB.prepare("SELECT name FROM apps WHERE id = ? LIMIT 1").bind(found.app_id).first().catch(() => null);
      return Response.json({
        success: true,
        exists: true,
        message: "This picture already exists in the store asset repository.",
        existingAsset: { ...found, appName: appRow?.name || found.app_id }
      }, { headers });
    }
    return Response.json({ success: true, exists: false, message: "Image is unique.", existingAsset: null }, { headers });
  }

  // 6. R2 ASSET RECOVERY
  if (path === "/api/admin/r2/asset-recovery/list" && method === "GET") {
    const permAuth = await requireWorkerPermission(request, env, ["settings.manage", "ads.diagnostics", "storage.cleanup"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    const bucket = resolveBucket(env);
    const listed = await bucket.list({ prefix: "apps/", limit: 500 });
    return Response.json({
      success: true,
      objects: listed.objects.map(o => ({ key: o.key, size: o.size, uploaded: o.uploaded }))
    }, { headers });
  }

  if (path === "/api/admin/r2/asset-recovery/recover-metadata" && method === "POST") {
    const permAuth = await requireWorkerPermission(request, env, ["settings.manage", "ads.diagnostics", "storage.cleanup"]);
    if (!permAuth.ok && "status" in permAuth) {
      return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
    }
    const bucket = resolveBucket(env);
    const listed = await bucket.list({ prefix: "appstore/apps/", limit: 500 });
    let recovered = 0;
    for (const o of listed.objects) {
      if (o.key.endsWith("/metadata.json")) {
        recovered++;
      }
    }
    return Response.json({ success: true, recovered, message: `Verified ${recovered} R2 app metadata records.` }, { headers });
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
    try {
      const bucket = resolveBucket(env);
      const listed = await bucket.list({ prefix: `apps/${appId}/` });
      for (const obj of listed.objects) {
        await bucket.delete(obj.key).catch(() => {});
      }
      await bucket.delete(`appstore/apps/${appId}/metadata.json`).catch(() => {});
    } catch {}
    await env.DB.prepare("DELETE FROM apps WHERE LOWER(id) = ?").bind(appId).run();
    await env.DB.prepare("DELETE FROM deleted_apps WHERE LOWER(id) = ?").bind(appId).run().catch(() => {});
    return Response.json({ success: true, message: `App ${appId} permanently deleted.` }, { headers });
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
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!reportEmail || !emailRegex.test(reportEmail)) {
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

    const resendApiKey = String(env?.RESEND_API_KEY || (typeof process !== "undefined" ? process.env?.RESEND_API_KEY : "") || "").trim();
    const resendFromEmail = String(env?.RESEND_FROM_EMAIL || (typeof process !== "undefined" ? process.env?.RESEND_FROM_EMAIL : "") || "Tonygists Support <support@tonygists.name.ng>").trim();
    if (!resendApiKey) {
      return Response.json({
        success: false,
        message: "Email service is not configured. Missing RESEND_API_KEY Cloudflare Worker secret."
      }, { status: 500, headers });
    }

    const extractedFromAddress = extractEmailAddress(resendFromEmail);
    if (!emailRegex.test(extractedFromAddress)) {
      return Response.json({
        success: false,
        message: "Invalid RESEND_FROM_EMAIL format configured on server."
      }, { status: 500, headers });
    }
    if (/@(gmail\.com|yahoo\.com|hotmail\.com|outlook\.com)$/i.test(extractedFromAddress)) {
      return Response.json({
        success: false,
        message: "RESEND_FROM_EMAIL must use your verified Resend sending domain rather than a personal webmail address."
      }, { status: 500, headers });
    }

    const nowIso = new Date().toISOString();
    const emailLogId = `fmail_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    const safeHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 640px; margin: 0 auto; padding: 24px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; color: #0f172a;">
        <div style="border-bottom: 1px solid #e2e8f0; padding-bottom: 16px; margin-bottom: 20px;">
          <h2 style="margin: 0; font-size: 18px; color: #1e293b;">Tonygists App Store &mdash; Trust &amp; Safety</h2>
          <p style="margin: 6px 0 0; font-size: 12px; color: #64748b;">
            Report ID: <strong>${escapeHtml(report.id)}</strong> &bull; Application: <strong>${escapeHtml(report.app_name || report.app_id)}</strong>
          </p>
        </div>
        <div style="font-size: 14px; line-height: 1.65; color: #1e293b; white-space: pre-wrap;">${escapeHtml(cleanMessage)}</div>
        <div style="margin-top: 28px; padding-top: 16px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
          Tonygists Store Moderation Team &bull; Replies to this email help our security team follow up on your report.
        </div>
      </div>
    `.trim();

    let emailStatus: "Sent" | "Failed" = "Failed";
    let resendEmailId: string | null = null;
    let errorMessage: string | null = null;
    let httpStatus = 200;

    try {
      const resendRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${resendApiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: resendFromEmail,
          to: [reportEmail],
          subject: cleanSubject,
          text: cleanMessage,
          html: safeHtml
        })
      });

      const resText = await resendRes.text();
      let resJson: any = {};
      try { resJson = resText ? JSON.parse(resText) : {}; } catch {}

      if (resendRes.ok && resJson?.id) {
        emailStatus = "Sent";
        resendEmailId = String(resJson.id);
      } else {
        emailStatus = "Failed";
        const providerMsg = String(resJson?.message || resJson?.error?.message || resText || `Resend returned HTTP ${resendRes.status}`);
        errorMessage = providerMsg;
        httpStatus = resendRes.status >= 400 && resendRes.status < 500 ? resendRes.status : 502;
      }
    } catch (networkErr: any) {
      emailStatus = "Failed";
      errorMessage = networkErr?.message || "Failed to reach Resend email service.";
      httpStatus = 502;
    }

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
      extractedFromAddress,
      cleanSubject,
      cleanMessage,
      emailStatus,
      resendEmailId,
      errorMessage,
      adminAuth.uid,
      adminAuth.email,
      nowIso
    ).run();

    const emailRecord = {
      id: emailLogId,
      report_id: report.id,
      app_id: report.app_id || "",
      recipient_email: reportEmail,
      sender_email: extractedFromAddress,
      subject: cleanSubject,
      message: cleanMessage,
      status: emailStatus,
      resend_email_id: resendEmailId,
      error_message: errorMessage,
      admin_id: adminAuth.uid,
      admin_email: adminAuth.email,
      sent_at: nowIso
    };

    if (emailStatus !== "Sent") {
      return Response.json({
        success: false,
        message: errorMessage || "Failed to send email via Resend.",
        emailRecord
      }, { status: httpStatus, headers });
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
      return Response.json({ success: false, message: adminAuth.message }, { status: adminAuth.status, headers });
    }
    const apiKey = String(env?.RESEND_API_KEY || (typeof process !== "undefined" ? process.env?.RESEND_API_KEY : "") || "").trim();
    const fromEmail = String(env?.RESEND_FROM_EMAIL || (typeof process !== "undefined" ? process.env?.RESEND_FROM_EMAIL : "") || "Tonygists Support <support@tonygists.name.ng>").trim();
    const isConfigured = Boolean(apiKey && apiKey.startsWith("re_"));

    let lastSuccess: any = null;
    let lastError: any = null;
    try {
      lastSuccess = await env.DB.prepare("SELECT * FROM fraud_report_emails WHERE status = 'Sent' ORDER BY sent_at DESC LIMIT 1").first().catch(() => null);
      lastError = await env.DB.prepare("SELECT * FROM fraud_report_emails WHERE status != 'Sent' ORDER BY sent_at DESC LIMIT 1").first().catch(() => null);
    } catch {}

    return Response.json({
      success: true,
      diagnostics: {
        resendApiKeyStatus: isConfigured ? "CONFIGURED" : "NOT CONFIGURED",
        resendApiKeyConfigured: isConfigured,
        resendFromEmail: fromEmail,
        senderDomainValid: !/@(gmail\.com|yahoo\.com|hotmail\.com|outlook\.com)$/i.test(extractEmailAddress(fromEmail)),
        lastSuccessfulEmail: lastSuccess ? { sentAt: lastSuccess.sent_at, recipient: lastSuccess.recipient_email, subject: lastSuccess.subject } : null,
        lastEmailError: lastError ? { sentAt: lastError.sent_at, error: lastError.error_message, recipient: lastError.recipient_email } : null,
        workerEnvironment: "Cloudflare Worker",
      }
    }, { headers });
  }

  if (path === "/api/admin/email/test" && method === "POST") {
    await ensureAuxTables(env.DB);
    const adminAuth = await verifyWorkerAdmin(request, env);
    if (!adminAuth.ok && "status" in adminAuth) {
      return Response.json({ success: false, message: adminAuth.message }, { status: adminAuth.status, headers });
    }
    const body: any = await request.json().catch(() => ({}));
    const recipient = String(body.to || adminAuth.email || "").trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!recipient || !emailRegex.test(recipient)) {
      return Response.json({ success: false, message: "Valid recipient email address is required for test email." }, { status: 400, headers });
    }

    const apiKey = String(env?.RESEND_API_KEY || (typeof process !== "undefined" ? process.env?.RESEND_API_KEY : "") || "").trim();
    const fromEmail = String(env?.RESEND_FROM_EMAIL || (typeof process !== "undefined" ? process.env?.RESEND_FROM_EMAIL : "") || "Tonygists Support <support@tonygists.name.ng>").trim();
    if (!apiKey) {
      return Response.json({ success: false, message: "Email service is not configured. Missing RESEND_API_KEY Cloudflare Worker secret." }, { status: 500, headers });
    }

    const nowIso = new Date().toISOString();
    const testId = `tmail_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
    let status: "Sent" | "Failed" = "Failed";
    let resendEmailId: string | null = null;
    let errorMessage: string | null = null;

    try {
      const resendRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [recipient],
          subject: "Tonygists Store — Test Email Diagnostic",
          text: "Hello! This is a test email diagnostic sent from Tonygists Store Admin Console via Resend.",
          html: `<div style="font-family:sans-serif;padding:20px;border:1px solid #e2e8f0;border-radius:10px;"><h2>Tonygists Store Test Email</h2><p>Resend integration is configured and working successfully!</p></div>`
        })
      });
      const resText = await resendRes.text();
      let resJson: any = {};
      try { resJson = resText ? JSON.parse(resText) : {}; } catch {}

      if (resendRes.ok && resJson?.id) {
        status = "Sent";
        resendEmailId = String(resJson.id);
      } else {
        status = "Failed";
        errorMessage = String(resJson?.message || resJson?.error?.message || resText || `Resend HTTP ${resendRes.status}`);
      }
    } catch (e: any) {
      status = "Failed";
      errorMessage = e?.message || "Failed to connect to Resend API.";
    }

    await env.DB.prepare(`
      INSERT INTO fraud_report_emails (
        id, report_id, app_id, recipient_email, sender_email, subject, message,
        status, resend_email_id, error_message, admin_id, admin_email, sent_at
      ) VALUES (?, 'test_diagnostic', 'system', ?, ?, 'Tonygists Store — Test Email Diagnostic', 'Test email diagnostic body', ?, ?, ?, ?, ?, ?)
    `).bind(
      testId, recipient, extractEmailAddress(fromEmail), status, resendEmailId, errorMessage, adminAuth.uid, adminAuth.email, nowIso
    ).run().catch(() => {});

    if (status !== "Sent") {
      return Response.json({ success: false, message: errorMessage || "Test email delivery failed." }, { status: 502, headers });
    }

    return Response.json({ success: true, message: `Test email successfully accepted by Resend and delivered to ${recipient}.` }, { headers });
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
      await ensureAuxTables(env.DB);
      const payload: any = await request.json().catch(() => ({}));
      const id = `ev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const now = new Date();
      const tsIso = now.toISOString();
      const reportingDate = tsIso.slice(0, 10);
      const evType = payload.eventType || payload.type || "page_view";
      const ip = request.headers.get("CF-Connecting-IP") || "";
      const country = payload.country || request.headers.get("CF-IPCountry") || "Unknown";

      await env.DB.prepare(`
        INSERT INTO analytics_events (
          id, event_type, timestamp, timestamp_ms, reporting_date, visitor_id, session_id, user_id,
          app_id, app_name, page_url, country, device_type, os, browser, network, ip_address, referrer, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        id, evType, tsIso, Date.now(), reportingDate,
        payload.visitorId || "anon", payload.sessionId || "", payload.userId || "",
        payload.appId || "", payload.appName || "", payload.pageUrl || payload.path || "/",
        country, payload.deviceType || payload.device || "Mobile",
        payload.operatingSystem || payload.platform || "Android", payload.browser || "Chrome",
        payload.network || "Unknown", ip, payload.referrer || "", tsIso
      ).run().catch(() => {});

      return Response.json({ success: true, id }, { headers });
    } catch {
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
    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60 * 1000;
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const monthAgo = now - 30 * 24 * 60 * 60 * 1000;

    if (analyticsOwnedIds !== null) {
      if (analyticsOwnedIds.length === 0) {
        return Response.json({
          success: true,
          scope: "own",
          totalVisitors: 0,
          uniqueVisitors: 0,
          totalPageViews: 0,
          totalAppDownloads: 0,
          conversionRate: 0,
          visitorsToday: 0,
          downloadsToday: 0,
          visitorsThisWeek: 0,
          downloadsThisWeek: 0,
          downloadsThisMonth: 0,
          chartData: [],
          lastUpdated: new Date().toISOString(),
          r2StorageStats: { bucketName: "tonygists-apps", synced: true },
        }, { headers });
      }
      const placeholders = analyticsOwnedIds.map(() => "?").join(",");
      const totals: any = await env.DB.prepare(`
        SELECT
          count(*) as total_events,
          count(DISTINCT visitor_id) as unique_visitors,
          sum(CASE WHEN event_type = 'page_view' THEN 1 ELSE 0 END) as page_views,
          sum(CASE WHEN event_type IN ('app_download', 'download') THEN 1 ELSE 0 END) as event_downloads,
          sum(CASE WHEN timestamp_ms >= ? THEN 1 ELSE 0 END) as visitors_today,
          sum(CASE WHEN timestamp_ms >= ? AND event_type IN ('app_download', 'download') THEN 1 ELSE 0 END) as downloads_today,
          sum(CASE WHEN timestamp_ms >= ? THEN 1 ELSE 0 END) as visitors_week,
          sum(CASE WHEN timestamp_ms >= ? AND event_type IN ('app_download', 'download') THEN 1 ELSE 0 END) as downloads_week,
          sum(CASE WHEN timestamp_ms >= ? AND event_type IN ('app_download', 'download') THEN 1 ELSE 0 END) as downloads_month
        FROM analytics_events WHERE app_id IN (${placeholders})
      `).bind(dayAgo, dayAgo, weekAgo, weekAgo, monthAgo, ...analyticsOwnedIds).first().catch(() => ({}));

      const appDownloads: any = await env.DB.prepare(
        `SELECT COALESCE(SUM(downloads_count), 0) as total_dl FROM apps WHERE id IN (${placeholders})`
      ).bind(...analyticsOwnedIds).first().catch(() => ({ total_dl: 0 }));

      const dailyRes = await env.DB.prepare(`
        SELECT reporting_date as date,
          sum(CASE WHEN event_type = 'page_view' THEN 1 ELSE 0 END) as pageViews,
          sum(CASE WHEN event_type IN ('app_download', 'download') THEN 1 ELSE 0 END) as downloads,
          count(DISTINCT visitor_id) as visitors
        FROM analytics_events
        WHERE app_id IN (${placeholders})
        GROUP BY reporting_date
        ORDER BY reporting_date DESC
        LIMIT 14
      `).bind(...analyticsOwnedIds).all().catch(() => ({ results: [] }));

      const totalAppDownloads = Math.max(Number(appDownloads?.total_dl || 0), Number(totals?.event_downloads || 0));
      const totalPageViews = Number(totals?.page_views || 0);

      return Response.json({
        success: true,
        scope: "own",
        totalVisitors: Number(totals?.total_events || 0),
        uniqueVisitors: Number(totals?.unique_visitors || 0),
        totalPageViews,
        totalAppDownloads,
        conversionRate: totalPageViews > 0 ? Number(((totalAppDownloads / totalPageViews) * 100).toFixed(1)) : 0,
        visitorsToday: Number(totals?.visitors_today || 0),
        downloadsToday: Number(totals?.downloads_today || 0),
        visitorsThisWeek: Number(totals?.visitors_week || 0),
        downloadsThisWeek: Number(totals?.downloads_week || 0),
        downloadsThisMonth: Number(totals?.downloads_month || 0),
        chartData: (dailyRes?.results || []).reverse(),
        lastUpdated: new Date().toISOString(),
        r2StorageStats: { bucketName: "tonygists-apps", synced: true },
      }, { headers });
    }

    const totals: any = await env.DB.prepare(`
      SELECT
        count(*) as total_events,
        count(DISTINCT visitor_id) as unique_visitors,
        sum(CASE WHEN event_type = 'page_view' THEN 1 ELSE 0 END) as page_views,
        sum(CASE WHEN event_type IN ('app_download', 'download') THEN 1 ELSE 0 END) as event_downloads,
        sum(CASE WHEN timestamp_ms >= ? THEN 1 ELSE 0 END) as visitors_today,
        sum(CASE WHEN timestamp_ms >= ? AND event_type IN ('app_download', 'download') THEN 1 ELSE 0 END) as downloads_today,
        sum(CASE WHEN timestamp_ms >= ? THEN 1 ELSE 0 END) as visitors_week,
        sum(CASE WHEN timestamp_ms >= ? AND event_type IN ('app_download', 'download') THEN 1 ELSE 0 END) as downloads_week,
        sum(CASE WHEN timestamp_ms >= ? AND event_type IN ('app_download', 'download') THEN 1 ELSE 0 END) as downloads_month
      FROM analytics_events
    `).bind(dayAgo, dayAgo, weekAgo, weekAgo, monthAgo).first().catch(() => ({}));

    const appDownloads: any = await env.DB.prepare(
      "SELECT COALESCE(SUM(downloads_count), 0) as total_dl FROM apps"
    ).first().catch(() => ({ total_dl: 0 }));

    const dailyRes = await env.DB.prepare(`
      SELECT reporting_date as date,
        sum(CASE WHEN event_type = 'page_view' THEN 1 ELSE 0 END) as pageViews,
        sum(CASE WHEN event_type IN ('app_download', 'download') THEN 1 ELSE 0 END) as downloads,
        count(DISTINCT visitor_id) as visitors
      FROM analytics_events
      GROUP BY reporting_date
      ORDER BY reporting_date DESC
      LIMIT 14
    `).all().catch(() => ({ results: [] }));

    const totalAppDownloads = Math.max(Number(appDownloads?.total_dl || 0), Number(totals?.event_downloads || 0));
    const totalPageViews = Number(totals?.page_views || 0);

    return Response.json({
      success: true,
      scope: "all",
      totalVisitors: Number(totals?.total_events || 0),
      uniqueVisitors: Number(totals?.unique_visitors || 0),
      totalPageViews,
      totalAppDownloads,
      conversionRate: totalPageViews > 0 ? Number(((totalAppDownloads / totalPageViews) * 100).toFixed(1)) : 0,
      visitorsToday: Number(totals?.visitors_today || 0),
      downloadsToday: Number(totals?.downloads_today || 0),
      visitorsThisWeek: Number(totals?.visitors_week || 0),
      downloadsThisWeek: Number(totals?.downloads_week || 0),
      downloadsThisMonth: Number(totals?.downloads_month || 0),
      chartData: (dailyRes?.results || []).reverse(),
      lastUpdated: new Date().toISOString(),
      r2StorageStats: { bucketName: "tonygists-apps", synced: true }
    }, { headers });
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
    if (analyticsOwnedIds !== null) {
      if (analyticsOwnedIds.length === 0) {
        return Response.json({ events: [], total: 0, page: pageNum, totalPages: 1 }, { headers });
      }
      const ph = analyticsOwnedIds.map(() => "?").join(",");
      const { results } = await env.DB.prepare(
        `SELECT * FROM analytics_events WHERE app_id IN (${ph}) ORDER BY timestamp_ms DESC LIMIT ? OFFSET ?`
      ).bind(...analyticsOwnedIds, limit, offset).all().catch(() => ({ results: [] }));
      const countRow: any = await env.DB.prepare(`SELECT count(*) as total FROM analytics_events WHERE app_id IN (${ph})`).bind(...analyticsOwnedIds).first().catch(() => ({ total: 0 }));
      const total = Number(countRow?.total || 0);
      return Response.json({
        events: results || [],
        total,
        page: pageNum,
        totalPages: Math.max(1, Math.ceil(total / limit))
      }, { headers });
    }
    const { results } = await env.DB.prepare(
      "SELECT * FROM analytics_events ORDER BY timestamp_ms DESC LIMIT ? OFFSET ?"
    ).bind(limit, offset).all().catch(() => ({ results: [] }));
    const countRow: any = await env.DB.prepare("SELECT count(*) as total FROM analytics_events").first().catch(() => ({ total: 0 }));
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
    const { results } = await env.DB.prepare(`
      SELECT visitor_id as visitorId, count(*) as eventsCount, MAX(timestamp) as lastSeen, MAX(country) as country, MAX(device_type) as device
      FROM analytics_events
      GROUP BY visitor_id
      ORDER BY MAX(timestamp_ms) DESC
      LIMIT ? OFFSET ?
    `).bind(limit, offset).all().catch(() => ({ results: [] }));
    return Response.json({
      visitors: results || [],
      total: (results || []).length,
      page: pageNum,
      totalPages: 1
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
    if (analyticsOwnedIds !== null) {
      if (analyticsOwnedIds.length === 0) {
        return Response.json({ downloads: [], total: 0, page: pageNum, totalPages: 1 }, { headers });
      }
      const ph = analyticsOwnedIds.map(() => "?").join(",");
      const { results } = await env.DB.prepare(
        `SELECT * FROM downloads WHERE app_id IN (${ph}) ORDER BY created_at DESC LIMIT ? OFFSET ?`
      ).bind(...analyticsOwnedIds, limit, offset).all().catch(() => ({ results: [] }));
      return Response.json({ downloads: results || [], total: (results || []).length, page: pageNum, totalPages: 1 }, { headers });
    }
    const { results } = await env.DB.prepare(
      "SELECT * FROM downloads ORDER BY created_at DESC LIMIT ? OFFSET ?"
    ).bind(limit, offset).all().catch(() => ({ results: [] }));
    return Response.json({ downloads: results || [], total: (results || []).length, page: pageNum, totalPages: 1 }, { headers });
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
        ? env.DB.prepare("SELECT * FROM reviews WHERE LOWER(app_id) = LOWER(?) ORDER BY created_at DESC LIMIT 100").bind(appIdFilter)
        : env.DB.prepare("SELECT * FROM reviews ORDER BY created_at DESC LIMIT 100");
      const { results } = await stmt.all().catch(() => ({ results: [] }));
      return Response.json({ success: true, data: results || [] }, { headers });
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

    if (method === "GET") {
      const row: any = await env.DB.prepare(
        "SELECT data FROM kv_documents WHERE collection = ? AND id = ? LIMIT 1"
      ).bind(colName, docId).first().catch(() => null);
      if (!row?.data) {
        return Response.json({ success: true, data: null }, { headers });
      }
      try {
        return Response.json({ success: true, data: JSON.parse(row.data) }, { headers });
      } catch {
        return Response.json({ success: true, data: null }, { headers });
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
      return Response.json({ success: true, data: record }, { headers });
    }

    if (method === "DELETE") {
      await env.DB.prepare("DELETE FROM kv_documents WHERE collection = ? AND id = ?").bind(colName, docId).run().catch(() => {});
      return Response.json({ success: true, id: docId }, { headers });
    }
  }

  return null;
}
