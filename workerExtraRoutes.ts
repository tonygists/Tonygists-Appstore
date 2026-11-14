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
const DESIGNATED_ADMIN_EMAILS = new Set([
  "tonygists2@gmail.com",
  "tonygiststv@gmail.com",
  "tonygists@gmail.com",
  "tonyonosemudiana@gmail.com",
  "honestwebsolutions@gmail.com",
]);

let cachedJwks: { keys: any[]; fetchedAt: number } | null = null;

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

async function verifyFirebaseIdToken(token: string): Promise<{ uid: string; email: string }> {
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

export async function verifyWorkerAdmin(
  request: Request,
  env: WorkerEnv
): Promise<{ ok: true; uid: string; email: string; role: string } | { ok: false; status: number; message: string }> {
  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token || token === "null" || token === "undefined") {
    return { ok: false, status: 401, message: "Authentication required. Please sign in as an administrator." };
  }

  let uid = "";
  let email = "";
  let dbRole = "";

  if (token.split(".").length === 3) {
    try {
      const verified = await verifyFirebaseIdToken(token);
      uid = verified.uid;
      email = verified.email;
    } catch (err: any) {
      return { ok: false, status: 401, message: err?.message || "Invalid or expired authentication token." };
    }
  } else if (token.startsWith("user_")) {
    const userRow: any = await env.DB.prepare("SELECT id, email, role FROM users WHERE id = ? LIMIT 1")
      .bind(token)
      .first()
      .catch(() => null);
    if (!userRow) {
      return { ok: false, status: 401, message: "Invalid or expired user session." };
    }
    uid = String(userRow.id || "");
    email = String(userRow.email || "").trim().toLowerCase();
    dbRole = String(userRow.role || "user").trim().toLowerCase();
  } else {
    return { ok: false, status: 401, message: "Invalid authorization credentials." };
  }

  if (DESIGNATED_ADMIN_EMAILS.has(email)) {
    return { ok: true, uid, email, role: "super_admin" };
  }

  if (!dbRole) {
    const userRow: any = await env.DB.prepare(
      "SELECT role FROM users WHERE id = ? OR (email != '' AND LOWER(email) = LOWER(?)) LIMIT 1"
    )
      .bind(uid, email)
      .first()
      .catch(() => null);
    dbRole = String(userRow?.role || "user").trim().toLowerCase();
  }

  if (dbRole === "super_admin" || dbRole === "admin") {
    return { ok: true, uid, email, role: dbRole };
  }

  return { ok: false, status: 403, message: "Forbidden: administrator privileges required." };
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
        id, rawAppId, body.userId || request.headers.get("x-user-id") || "anon",
        userName, body.userEmail || request.headers.get("x-user-email") || "",
        rating, comment, body.isEditorial ? 1 : 0, now, now
      ).run();

      await env.DB.prepare(`
        UPDATE apps SET
          reviews_count = (SELECT COUNT(*) FROM reviews WHERE LOWER(app_id) = LOWER(?)),
          average_rating = COALESCE((SELECT AVG(rating) FROM reviews WHERE LOWER(app_id) = LOWER(?)), 5.0)
        WHERE LOWER(id) = LOWER(?)
      `).bind(rawAppId, rawAppId, rawAppId).run().catch(() => {});

      const review = {
        id, appId: rawAppId, userId: body.userId || "anon", userName, rating, comment,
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
    const bucket = resolveBucket(env);
    const listed = await bucket.list({ prefix: "apps/", limit: 500 });
    return Response.json({
      success: true,
      objects: listed.objects.map(o => ({ key: o.key, size: o.size, uploaded: o.uploaded }))
    }, { headers });
  }

  if (path === "/api/admin/r2/asset-recovery/recover-metadata" && method === "POST") {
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
    const { results } = await env.DB.prepare(
      "SELECT * FROM app_backups WHERE LOWER(app_id) = LOWER(?) ORDER BY created_at DESC LIMIT 50"
    ).bind(appId).all().catch(() => ({ results: [] }));
    return Response.json({ success: true, backups: results || [] }, { headers });
  }

  const restoreBackupMatch = path.match(/^\/api\/apps\/([^\/]+)\/backups\/([^\/]+)\/restore$/);
  if (restoreBackupMatch && method === "POST") {
    const appId = decodeURIComponent(restoreBackupMatch[1]);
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
      const row: any = await env.DB.prepare(
        "SELECT data FROM kv_documents WHERE collection = 'settings' AND id = 'storage_retention' LIMIT 1"
      ).first().catch(() => null);
      const defaults = { keepLastVersions: 3, autoCleanupOrphans: false, maxAssetAgeDays: 90 };
      const parsed = row?.data ? JSON.parse(row.data) : defaults;
      return Response.json({ success: true, ...parsed }, { headers });
    }
    if (method === "POST") {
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

    const resendApiKey = String(env.RESEND_API_KEY || "").trim();
    const resendFromEmail = String(env.RESEND_FROM_EMAIL || "").trim();
    if (!resendApiKey) {
      return Response.json({
        success: false,
        message: "Email service is not configured. Missing RESEND_API_KEY Cloudflare Worker secret."
      }, { status: 500, headers });
    }
    if (!resendFromEmail) {
      return Response.json({
        success: false,
        message: "Email sender is not configured. Missing RESEND_FROM_EMAIL Cloudflare Worker variable."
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

  // 11. UPDATE USER ROLE: POST /api/auth/update-role
  if (path === "/api/auth/update-role" && method === "POST") {
    const body: any = await request.json().catch(() => ({}));
    const targetUid = body.uid || body.userId;
    const role = body.role || "user";
    if (!targetUid) {
      return Response.json({ success: false, message: "Missing user uid." }, { status: 400, headers });
    }
    await env.DB.prepare("UPDATE users SET role = ?, updated_at = ? WHERE id = ? OR LOWER(email) = LOWER(?)")
      .bind(role, new Date().toISOString(), targetUid, targetUid).run();
    return Response.json({ success: true, uid: targetUid, role }, { headers });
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

  if ((path === "/api/analytics/stats" || path === "/api/analytics/overview") && method === "GET") {
    await ensureAuxTables(env.DB);
    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60 * 1000;
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const monthAgo = now - 30 * 24 * 60 * 60 * 1000;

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
    await ensureAuxTables(env.DB);
    const fiveMinsAgo = Date.now() - 5 * 60 * 1000;
    const { results } = await env.DB.prepare(`
      SELECT visitor_id, MAX(timestamp) as lastSeen, MAX(page_url) as currentPath, MAX(country) as country, MAX(device_type) as device
      FROM analytics_events
      WHERE timestamp_ms >= ?
      GROUP BY visitor_id
      LIMIT 50
    `).bind(fiveMinsAgo).all().catch(() => ({ results: [] }));
    return Response.json({
      activeCount: (results || []).length,
      activeSessions: results || [],
      lastUpdated: new Date().toISOString()
    }, { headers });
  }

  if (path === "/api/analytics/events" && method === "GET") {
    await ensureAuxTables(env.DB);
    const limit = Math.min(100, Number(url.searchParams.get("limit")) || 25);
    const pageNum = Math.max(1, Number(url.searchParams.get("page")) || 1);
    const offset = (pageNum - 1) * limit;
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
    await ensureAuxTables(env.DB);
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
    const { results } = await env.DB.prepare(
      "SELECT * FROM downloads ORDER BY created_at DESC LIMIT ? OFFSET ?"
    ).bind(limit, offset).all().catch(() => ({ results: [] }));
    return Response.json({ downloads: results || [], total: (results || []).length, page: pageNum, totalPages: 1 }, { headers });
  }

  if (path === "/api/analytics/retention" && method === "POST") {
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
      const adminAuth = await verifyWorkerAdmin(request, env);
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
      const adminAuth = await verifyWorkerAdmin(request, env);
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
      const record = { ...existingData, ...body, id: body.id || existingData.id || docId, updatedAt: now };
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
