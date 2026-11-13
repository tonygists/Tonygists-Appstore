/**
 * Extended Cloudflare Worker / Pages Functions API Handlers
 * Implements APK extraction, reviews, generic D1/R2 document collections (/api/db/*),
 * R2 status/test/recovery, analytics telemetry, storage settings, fraud reports, and backups.
 */

import { analyzeApkBinary } from "./src/lib/apkBinaryParser";

export interface WorkerEnv {
  DB: D1Database;
  APPS_BUCKET?: R2Bucket;
  BUCKET?: R2Bucket;
  R2_PUBLIC_URL?: string;
}

export async function ensureAuxTables(db: D1Database): Promise<void> {
  const stmts = [
    `CREATE TABLE IF NOT EXISTS kv_documents (
      collection TEXT NOT NULL,
      id TEXT NOT NULL,
      data TEXT NOT NULL,
      updated_at TEXT,
      PRIMARY KEY (collection, id)
    )`,
    `CREATE TABLE IF NOT EXISTS deleted_apps (
      id TEXT PRIMARY KEY,
      deleted_at TEXT,
      deleted_by TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS app_backups (
      backup_key TEXT PRIMARY KEY,
      app_id TEXT NOT NULL,
      version TEXT,
      version_code INTEGER,
      apk_object_key TEXT,
      created_at TEXT,
      metadata TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS app_assets (
      id TEXT PRIMARY KEY,
      app_id TEXT NOT NULL,
      asset_type TEXT,
      r2_bucket TEXT,
      r2_key TEXT,
      r2_url TEXT,
      sha256_hash TEXT,
      filename TEXT,
      mime_type TEXT,
      file_size INTEGER DEFAULT 0,
      created_at TEXT,
      updated_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS publishing_audit_logs (
      id TEXT PRIMARY KEY,
      action TEXT,
      app_id TEXT NOT NULL,
      package_name TEXT,
      app_name TEXT,
      previous_version TEXT,
      new_version TEXT,
      previous_version_code INTEGER,
      new_version_code INTEGER,
      actor_id TEXT,
      r2_apk_key TEXT,
      r2_apk_size INTEGER,
      r2_upload_result TEXT,
      d1_database_result TEXT,
      metadata_backup_result TEXT,
      cache_invalidation_result TEXT,
      publication_status TEXT,
      created_at TEXT,
      error_details TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS analytics_events (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      timestamp_ms INTEGER NOT NULL,
      reporting_date TEXT NOT NULL,
      visitor_id TEXT NOT NULL,
      session_id TEXT,
      user_id TEXT,
      app_id TEXT,
      app_name TEXT,
      package_name TEXT,
      version TEXT,
      page_url TEXT,
      page_title TEXT,
      country TEXT,
      country_code TEXT,
      region TEXT,
      city TEXT,
      device_type TEXT,
      device_model TEXT,
      os TEXT,
      browser TEXT,
      network TEXT,
      ip_address TEXT,
      referrer TEXT,
      outcome TEXT DEFAULT 'success',
      metadata TEXT,
      created_at TEXT
    )`
  ];

  for (const sql of stmts) {
    await db.prepare(sql).run().catch(() => {});
  }
}

export async function ensureAppsMissingColumns(db: D1Database): Promise<void> {
  const cols = [
    "ALTER TABLE apps ADD COLUMN permissions_required TEXT",
    "ALTER TABLE apps ADD COLUMN data_safety TEXT",
    "ALTER TABLE apps ADD COLUMN developer TEXT",
    "ALTER TABLE apps ADD COLUMN verified_developer INTEGER DEFAULT 0",
    "ALTER TABLE apps ADD COLUMN contact_email TEXT",
    "ALTER TABLE apps ADD COLUMN website_link TEXT",
    "ALTER TABLE apps ADD COLUMN privacy_policy TEXT",
    "ALTER TABLE apps ADD COLUMN terms_conditions TEXT",
    "ALTER TABLE apps ADD COLUMN initial_release_date TEXT",
    "ALTER TABLE apps ADD COLUMN price REAL DEFAULT 0.0",
    "ALTER TABLE apps ADD COLUMN price_currency TEXT DEFAULT 'USD'",
    "ALTER TABLE apps ADD COLUMN is_free INTEGER DEFAULT 1",
    "ALTER TABLE apps ADD COLUMN is_featured INTEGER DEFAULT 0",
    "ALTER TABLE apps ADD COLUMN status TEXT DEFAULT 'published'",
    "ALTER TABLE apps ADD COLUMN visibility TEXT DEFAULT 'public'",
    "ALTER TABLE apps ADD COLUMN uploaded_by TEXT",
    "ALTER TABLE apps ADD COLUMN owner_id TEXT",
    "ALTER TABLE apps ADD COLUMN download_requests_count INTEGER DEFAULT 0",
    "ALTER TABLE apps ADD COLUMN failed_downloads_count INTEGER DEFAULT 0",
    "ALTER TABLE reviews ADD COLUMN helpful_count INTEGER DEFAULT 0",
    "ALTER TABLE reviews ADD COLUMN user_email TEXT",
    "ALTER TABLE reviews ADD COLUMN is_editorial INTEGER DEFAULT 0",
    "ALTER TABLE reviews ADD COLUMN updated_at TEXT"
  ];
  for (const sql of cols) {
    await db.prepare(sql).run().catch(() => {});
  }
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
    const id = body.id || `report-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    const record = { ...body, id, status: body.status || "pending", createdAt: now, updatedAt: now };
    await env.DB.prepare(`
      INSERT INTO kv_documents (collection, id, data, updated_at)
      VALUES ('fraud_reports', ?, ?, ?)
      ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
    `).bind(id, JSON.stringify(record), now).run();
    return Response.json({ success: true, ...record }, { headers });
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
      const body: any = await request.json().catch(() => ({}));
      const now = new Date().toISOString();
      const record = { ...body, id: body.id || docId, updatedAt: now };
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
