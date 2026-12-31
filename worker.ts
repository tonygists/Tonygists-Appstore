import {
  handleExtendedWorkerRoutes,
  verifyWorkerUser,
  requireWorkerPermission,
  isAppOwnedByUser,
  formatUserProfileRow,
  syncUserToR2Worker,
  deleteUserFromR2Worker,
  rebuildR2UsersIndexWorker,
  performWorkerPermanentAppDelete,
  createWorkerMfaAdapter,
  createWorkerAutoReviewAdapter,
} from "./workerExtraRoutes";
import { processBulkReviewJob } from "./src/lib/autoReviewService";
import { handleMfaApiRoute, verifyMfaSessionProof } from "./src/lib/mfaService";
import {
  ensureD1DatabaseInitialized,
  inspectD1SchemaStatus,
  REQUIRED_TABLES,
  EXPECTED_D1_DATABASE_ID,
  type D1InitReport,
} from "./d1SchemaInitializer";
import {
  isProtectedOwnerEmail,
  normalizeUserRole,
  getDefaultPermissionsForRole,
  syncPermissionsToLegacy,
  hasUserPermission,
} from "./src/lib/permissions";
import {
  LAGOS_TIMEZONE,
  getLagosDateString,
  resolveLagosDateRange,
} from "./src/lib/lagosTime";
import {
  buildSeoMetadata,
  injectSeoIntoHtml,
  extractTargetAppIdentifier,
  isGenericPlaceholderImage,
  safeEncodeImageUrl,
  inferImageMimeType,
  slugifyAppName,
} from "./src/lib/seoMeta";
import { buildCountdownWidgetScript } from "./src/lib/countdownWidgetScript";
import {
  checkSlidingRateLimit,
  extractTrustedRequestMetadata,
  type DownloadEventStage,
} from "./src/lib/downloadTracking";
import {
  createD1MonitoringAdapter,
  dispatchDownloadAlertEmail,
  exportDownloadActivitiesCsv,
  getDownloadNotificationSettings,
  mapDownloadRowToActivity,
  mapNotificationLogRow,
  queryDownloadMonitoringData,
  recordDownloadActivity,
  recordHtmlAdEvent,
  saveDownloadNotificationSettings,
} from "./src/lib/downloadMonitoringService";
import {
  isAdActiveForVisitor,
  normalizeAdDeviceTarget,
  normalizeAdPlacement,
  validateAdHtmlCode,
} from "./src/lib/htmlAdSecurity";
import {
  isD1QuotaError,
  recordD1QuotaError,
  isD1QuotaCooldownActive,
  resetD1QuotaCooldown,
  createD1QuotaExceededResponse,
  buildPublicCacheKey,
  readFromMultiLayerCache,
  writeJsonToMultiLayerCache,
  invalidateMultiLayerCache,
  recordD1Usage,
  getD1UsageSnapshot,
  validateAppPublishPayload,
  buildPublishFingerprint,
  getIdempotentPublishResult,
  recordIdempotentPublishResult,
  getInflightPublish,
  trackInflightPublish,
  diffAppColumnsForUpdate,
  savePendingPublishToR2,
  listPendingPublishesInR2,
  getPendingPublishFromR2,
  deletePendingPublishFromR2,
  invalidateAuthUserCache,
  invalidateMfaUserCache,
  invalidateAppOwnershipCache,
} from "./src/lib/d1Optimization";

export interface Env {
  DB: D1Database;
  APPS_BUCKET?: R2Bucket;
  BUCKET?: R2Bucket;
  ASSETS?: Fetcher | {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  };
  R2_PUBLIC_URL?: string;
  FIREBASE_SERVICE_ACCOUNT_JSON?: string;
  RESEND_API_KEY?: string;
  RESEND_KEY?: string;
  RESEND_SECRET?: string;
  RESEND_FROM_EMAIL?: string;
  RESEND_SENDER_EMAIL?: string;
  EMAIL_API_KEY?: string;
  EMAIL_FROM?: string;
  DOWNLOAD_ALERT_EMAIL?: string;
  MFA_ENCRYPTION_KEY?: string;
  TOTP_ENCRYPTION_SECRET?: string;
  AI?: any;
  GEMINI_API_KEY?: string;
  REVIEW_QUEUE?: any;
  TURNSTILE_SECRET_KEY?: string;
}

let schemaVerified = false;
let schemaInitPromise: Promise<D1InitReport> | null = null;
let lastSchemaReport: D1InitReport | null = null;

async function ensureWorkerDatabaseReady(env: Env, force = false): Promise<D1InitReport> {
  if (schemaVerified && !force && lastSchemaReport) {
    return lastSchemaReport;
  }
  if (!force && isD1QuotaCooldownActive()) {
    throw new Error("D1_ERROR: Your account has exceeded D1's free tier daily row read limit. Cooldown active.");
  }
  if (!force && schemaInitPromise) {
    return schemaInitPromise;
  }
  const bucket = env.APPS_BUCKET || env.BUCKET || null;
  const runPromise = ensureD1DatabaseInitialized(env.DB, bucket, force)
    .then((report) => {
      schemaVerified = report.ready;
      lastSchemaReport = report;
      if (report.ready) {
        resetD1QuotaCooldown();
      }
      return report;
    })
    .catch((err) => {
      schemaVerified = false;
      schemaInitPromise = null;
      if (isD1QuotaError(err)) {
        recordD1QuotaError(err);
      }
      throw err;
    });

  if (!force) {
    schemaInitPromise = runPromise;
  }
  return runPromise;
}

function getR2Bucket(env: Env): R2Bucket {
  const bucket = env.APPS_BUCKET || env.BUCKET;
  if (!bucket) {
    throw new Error("Cloudflare R2 Bucket binding (APPS_BUCKET or BUCKET) is not configured.");
  }
  return bucket;
}

function corsHeaders(origin: string = "*") {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With, X-MFA-Session, x-admin-request, x-user-id, x-user-email",
    "Access-Control-Expose-Headers": "ETag",
    "Access-Control-Max-Age": "86400",
  };
}

function formatBytes(bytes: number, decimals = 1): string {
  if (!bytes || bytes === 0) return "0 MB";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i] || "MB"}`;
}

function parseJsonField<T>(value: any, fallback: T): T {
  if (!value) return fallback;
  if (typeof value === "object") return value as T;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function cleanR2Key(raw: string | undefined | null): string {
  if (!raw || typeof raw !== "string") return "";
  let clean = raw.trim();
  // Strip protocol and domain if full URL was passed
  clean = clean.replace(/^https?:\/\/[^\/]+\//i, "");
  // Strip /api/apps/.../download prefix if passed
  clean = clean.replace(/^\/?api\/apps\/[^\/]+\/download\/?/i, "");
  // Strip leading slashes
  clean = clean.replace(/^\/+/, "");
  // Strip query params
  clean = clean.split("?")[0].split("#")[0];
  return clean;
}

async function verifyAndDeleteR2Key(bucket: R2Bucket, rawKey: string): Promise<{ success: boolean; key: string; verifiedDeleted: boolean }> {
  const exactKey = cleanR2Key(rawKey);
  if (!exactKey || exactKey === "/" || exactKey === "apps" || exactKey.endsWith("/")) {
    return { success: false, key: exactKey, verifiedDeleted: false };
  }

  try {
    // Delete target key
    await bucket.delete(exactKey);

    // Also attempt deletion of common alternate path variations to guarantee complete removal
    const variations: string[] = [];
    if (exactKey.startsWith("apps/")) {
      variations.push(exactKey.replace(/^apps\//, "uploads/"));
      variations.push(exactKey.replace(/^apps\//, "appstore/"));
    }
    for (const vKey of variations) {
      await bucket.delete(vKey).catch(() => {});
    }

    // Verify deletion
    const verifyHead = await bucket.head(exactKey);
    const verifiedDeleted = (verifyHead === null || verifyHead === undefined);

    return {
      success: verifiedDeleted,
      key: exactKey,
      verifiedDeleted
    };
  } catch (err: any) {
    console.error(`[R2 Deletion Error for ${exactKey}]`, err);
    return { success: false, key: exactKey, verifiedDeleted: false };
  }
}

async function hashPassword(password: string, salt: string = "tonygists-d1-auth-salt-v1"): Promise<string> {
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
      hash: "SHA-256"
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
  const exported = await crypto.subtle.exportKey("raw", key);
  return Array.from(new Uint8Array(exported)).map(b => b.toString(16).padStart(2, "0")).join("");
}

function extractAppIdFromR2Key(rawKey: string): string {
  const m = cleanR2Key(rawKey).match(/^apps\/([^\/]+)\//i);
  return m ? decodeURIComponent(m[1]) : "";
}

function formatAppRow(row: any): any {
  if (!row) return null;
  const hasPublishedFlag = row.published === 1 || row.published === true || row.published === "1";
  const hasLegacyNullFlag = row.published === null || row.published === undefined;
  const blockedStatus = ["unpublished", "suspended", "draft", "deleted"].includes(String(row.status || "").toLowerCase());
  const isPublished = hasPublishedFlag || (hasLegacyNullFlag && !blockedStatus);
  const normalizedVisibility = row.visibility === "published" ? "public" : (row.visibility || (isPublished ? "public" : "private"));
  return {
    ...row,
    status: row.status || (isPublished ? "published" : "draft"),
    visibility: normalizedVisibility,
    packageName: row.package_name || row.packageName || "",
    shortDescription: row.short_description || row.shortDescription || "",
    fullDescription: row.full_description || row.fullDescription || row.description || "",
    longDescription: row.long_description || row.longDescription || row.description || "",
    iconUrl: row.icon_url || row.icon || "",
    promoBanner: row.promo_banner || row.promoBanner || "",
    featureGraphic: row.feature_graphic || row.featureGraphic || "",
    apkObjectKey: row.apk_object_key || row.apkObjectKey || row.apk_storage_path || "",
    apkStoragePath: row.apk_storage_path || row.apkStoragePath || row.apk_object_key || "",
    apkUrl: row.apk_url || row.apkUrl || `/api/apps/${row.id}/download`,
    apkSize: row.apk_file_size || row.apkSize || (row.file_size_bytes ? formatBytes(row.file_size_bytes) : "25 MB"),
    apkFileSize: row.apk_file_size || row.apkSize || "",
    fileSizeBytes: Number(row.file_size_bytes || row.fileSizeBytes || 0),
    apkSha256: row.apk_sha256 || row.apkSha256 || "",
    apkMimeType: row.apk_mime_type || "application/vnd.android.package-archive",
    storageType: row.storage_type || "r2",
    apkSource: row.apk_source || "r2",
    lastUpdated: row.last_updated || row.lastUpdated || "",
    updatedAt: row.updated_at || row.updatedAt || "",
    createdAt: row.created_at || row.createdAt || "",
    initialReleaseDate: row.initial_release_date || row.initialReleaseDate || "",
    downloadsCount: Number(row.downloads_count || row.downloadsCount || 0),
    averageRating: Number(row.average_rating || row.averageRating || 5.0),
    reviewsCount: Number(row.reviews_count || row.reviewsCount || 0),
    price: Number(row.price || 0.0),
    priceCurrency: row.price_currency || "USD",
    developerEmail: row.developer_email || row.developerEmail || "",
    contactEmail: row.contact_email || row.contactEmail || "",
    websiteLink: row.website_link || row.websiteLink || "",
    privacyPolicy: row.privacy_policy || row.privacyPolicy || "",
    termsConditions: row.terms_conditions || row.termsConditions || "",
    creatorId: row.creator_id || row.creatorId || "",
    uploadedBy: row.uploaded_by || row.uploadedBy || "",
    ownerId: row.owner_id || row.ownerId || "",
    versionCode: Number(row.version_code || row.versionCode || 1),
    minAndroid: String(row.min_android || row.minAndroid || row.minSdk || "").trim() || "Android 8.0 (Oreo)",
    min_android: String(row.min_android || row.minAndroid || row.minSdk || "").trim() || "Android 8.0 (Oreo)",
    targetAndroid: String(row.target_android || row.targetAndroid || row.targetSdk || "").trim() || "Android 14 (U)",
    target_android: String(row.target_android || row.targetAndroid || row.targetSdk || "").trim() || "Android 14 (U)",
    
    // Boolean flags
    verifiedDeveloper: Boolean(row.verified_developer),
    isFree: Boolean(row.is_free),
    isFeatured: Boolean(row.is_featured),
    published: isPublished,

    // JSON Arrays
    screenshots: parseJsonField<string[]>(row.screenshots, []),
    keyFeatures: parseJsonField<string[]>(row.key_features, []),
    releaseItems: parseJsonField<any[]>(row.release_items, []),
    permissionsRequired: parseJsonField<string[]>(row.permissions_required, []),
    dataSafety: parseJsonField<string[]>(row.data_safety, []),
  };
}

function formatHtmlBlockRow(row: any): any {
  if (!row) return null;
  const code = row.html_code !== undefined ? row.html_code : (row.htmlContent !== undefined ? row.htmlContent : (row.html_content || row.code || ""));
  const name = row.title || row.name || "HTML Block";
  const placement = row.placement || row.placement_location || row.placementLocation || "homepage";
  const rawStatus = String(row.status ?? "active").trim().toLowerCase();
  const status = rawStatus === "inactive" ? "inactive" : rawStatus === "paused" ? "paused" : "active";
  const published =
    row.published === 1 ||
    row.published === "1" ||
    row.published === true ||
    String(row.published ?? "").trim().toLowerCase() === "true" ||
    String(row.visibility ?? "").trim().toLowerCase() === "published";
  const now = new Date().toISOString();
  return {
    id: row.id,
    title: name,
    name: name,
    html_code: code,
    htmlContent: code,
    code: code,
    placement: placement,
    placement_location: placement,
    placementLocation: placement,
    custom_page_id: row.custom_page_id || row.customPageId || null,
    customPageId: row.custom_page_id || row.customPageId || null,
    status: status,
    published: published,
    visibility: published ? "published" : "draft",
    device_target: normalizeAdDeviceTarget(row.device_target || row.deviceTarget),
    deviceTarget: normalizeAdDeviceTarget(row.device_target || row.deviceTarget),
    start_date: row.start_date || row.startDate || null,
    startDate: row.start_date || row.startDate || null,
    expiry_date: row.expiry_date || row.expiryDate || null,
    expiryDate: row.expiry_date || row.expiryDate || null,
    impressions_count: Number(row.impressions_count ?? row.impressionsCount ?? 0),
    impressionsCount: Number(row.impressions_count ?? row.impressionsCount ?? 0),
    clicks_count: Number(row.clicks_count ?? row.clicksCount ?? 0),
    clicksCount: Number(row.clicks_count ?? row.clicksCount ?? 0),
    created_by: row.created_by || row.createdBy || "admin",
    createdBy: row.created_by || row.createdBy || "admin",
    created_at: row.created_at || row.createdAt || now,
    createdAt: row.created_at || row.createdAt || now,
    updated_at: row.updated_at || row.updatedAt || now,
    updatedAt: row.updated_at || row.updatedAt || now,
    published_at: row.published_at || row.publishedAt || (published ? (row.updated_at || now) : null),
    publishedAt: row.published_at || row.publishedAt || (published ? (row.updated_at || now) : null),
    version: Number(row.version || 1),
    audit_logs: parseJsonField<any[]>(row.audit_logs || row.auditLogs, []),
    auditLogs: parseJsonField<any[]>(row.audit_logs || row.auditLogs, []),
    r2_key: row.r2_key || `app-store/html-blocks/${row.id}.json`
  };
}

function mergeAndProtectApp(existing: any, incoming: any): any {
  const existingVc = Number(existing?.versionCode || existing?.version_code) || 0;
  const incomingVc = Number(incoming?.versionCode || incoming?.version_code) || 0;

  const isExplicitUpload = !!incoming.apkObjectKey && (
    incoming.apkObjectKey !== existing?.apkObjectKey ||
    (incoming.apkSha256 && incoming.apkSha256 !== existing?.apkSha256) ||
    incoming.storageType === "r2" ||
    incoming.apkSource === "r2"
  );

  const isRollbackAttempt = !isExplicitUpload && existingVc > incomingVc && incomingVc > 0;

  const existingReleases: any[] = Array.isArray(existing?.releaseItems) ? existing.releaseItems : [];
  const incomingReleases: any[] = Array.isArray(incoming?.releaseItems) ? incoming.releaseItems : [];

  const releasesMap = new Map<number, any>();
  for (const rel of existingReleases) {
    if (rel && (rel.versionCode || rel.versionName)) {
      releasesMap.set(Number(rel.versionCode) || 1, rel);
    }
  }
  for (const rel of incomingReleases) {
    if (rel && (rel.versionCode || rel.versionName)) {
      const vc = Number(rel.versionCode) || 1;
      const prev = releasesMap.get(vc);
      releasesMap.set(vc, { ...(prev || {}), ...rel });
    }
  }
  const combinedReleases = Array.from(releasesMap.values())
    .sort((a, b) => (Number(b.versionCode) || 0) - (Number(a.versionCode) || 0));

  const nowUtc = new Date();
  const serverUtcDate = nowUtc.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  const serverUtcIso = nowUtc.toISOString();

  const isNewRelease = isExplicitUpload || (incomingVc > existingVc) || (incomingVc > 0 && incomingVc === existingVc && incoming.apkObjectKey);

  let finalVersion = incoming.version || existing?.version || "1.0.0";
  let finalVersionCode = incomingVc || existingVc || 1;
  let finalLastUpdated = isNewRelease ? serverUtcDate : (incoming.lastUpdated || existing?.lastUpdated || serverUtcDate);
  let finalUpdatedAt = isNewRelease ? serverUtcIso : (incoming.updatedAt || existing?.updatedAt || serverUtcIso);
  let finalApkObjectKey = incoming.apkObjectKey || incoming.apkStoragePath || existing?.apkObjectKey || "";
  let finalApkStoragePath = incoming.apkStoragePath || incoming.apkObjectKey || existing?.apkStoragePath || "";
  let finalApkUrl = incoming.apkUrl || existing?.apkUrl || "";
  let finalApkSize = incoming.apkSize || incoming.apkFileSize || existing?.apkSize || existing?.apkFileSize || "";
  let finalFileSizeBytes = incoming.fileSizeBytes || existing?.fileSizeBytes || 0;
  let finalApkSha256 = incoming.apkSha256 || existing?.apkSha256 || "";

  if (isExplicitUpload) {
    finalApkObjectKey = incoming.apkObjectKey;
    finalApkStoragePath = incoming.apkStoragePath || incoming.apkObjectKey;
    finalApkUrl = incoming.apkUrl || `/api/apps/${incoming.id || existing?.id}/download`;
    finalApkSize = incoming.apkSize || incoming.apkFileSize || finalApkSize;
    finalFileSizeBytes = incoming.fileSizeBytes || finalFileSizeBytes;
    finalApkSha256 = incoming.apkSha256 || finalApkSha256;
    finalVersion = incoming.version || finalVersion;
    finalVersionCode = incomingVc > 0 ? incomingVc : (existingVc || 1);
    finalLastUpdated = serverUtcDate;
    finalUpdatedAt = serverUtcIso;
  } else if (isRollbackAttempt) {
    finalVersion = existing?.version || finalVersion;
    finalVersionCode = existingVc;
    finalLastUpdated = existing?.lastUpdated || finalLastUpdated;
    finalUpdatedAt = existing?.updatedAt || finalUpdatedAt;
    finalApkObjectKey = existing?.apkObjectKey || finalApkObjectKey;
    finalApkStoragePath = existing?.apkStoragePath || finalApkStoragePath;
    finalApkUrl = existing?.apkUrl || finalApkUrl;
    finalApkSize = existing?.apkSize || finalApkSize;
    finalFileSizeBytes = existing?.fileSizeBytes || finalFileSizeBytes;
    finalApkSha256 = existing?.apkSha256 || finalApkSha256;
  } else if (incomingVc >= existingVc && incomingVc > 0) {
    finalVersion = incoming.version || finalVersion;
    finalVersionCode = incomingVc;
    finalLastUpdated = incoming.lastUpdated || serverUtcDate;
    finalUpdatedAt = incoming.updatedAt || serverUtcIso;
    finalApkObjectKey = incoming.apkObjectKey || incoming.apkStoragePath || finalApkObjectKey;
    finalApkStoragePath = incoming.apkStoragePath || incoming.apkObjectKey || finalApkStoragePath;
    finalApkUrl = incoming.apkUrl || finalApkUrl;
    finalApkSize = incoming.apkSize || incoming.apkFileSize || finalApkSize;
    finalFileSizeBytes = incoming.fileSizeBytes || finalFileSizeBytes;
    finalApkSha256 = incoming.apkSha256 || finalApkSha256;
  }

  let finalStatus = existing?.status || "published";
  let finalPublished = existing?.published !== undefined ? (Number(existing.published) === 1 || existing.published === true || existing.published === "1" ? 1 : 0) : 1;
  let finalVisibility = existing?.visibility || (finalPublished === 1 ? "public" : "private");

  if (incoming.status && typeof incoming.status === "string" && ["published", "unpublished", "suspended"].includes(incoming.status.toLowerCase())) {
    finalStatus = incoming.status.toLowerCase();
    if (finalStatus === "published") {
      finalPublished = 1;
      finalVisibility = "public";
    } else if (finalStatus === "unpublished" || finalStatus === "suspended") {
      finalPublished = 0;
      finalVisibility = "private";
    }
  } else if (incoming.published !== undefined && incoming.published !== null) {
    const incPub = incoming.published === 1 || incoming.published === "1" || incoming.published === true;
    finalPublished = incPub ? 1 : 0;
    if (!incPub && finalStatus === "published") {
      finalStatus = "unpublished";
      finalVisibility = "private";
    } else if (incPub && (finalStatus === "unpublished" || finalStatus === "suspended")) {
      finalStatus = "published";
      finalVisibility = "public";
    }
  }

  return {
    ...existing,
    ...incoming,
    id: (incoming.id || existing?.id || "").trim().toLowerCase(),
    status: finalStatus,
    published: finalPublished,
    visibility: finalVisibility,
    version: finalVersion,
    versionCode: finalVersionCode,
    lastUpdated: finalLastUpdated,
    updatedAt: finalUpdatedAt,
    apkObjectKey: finalApkObjectKey,
    apkStoragePath: finalApkStoragePath,
    apkUrl: finalApkUrl,
    apkSize: finalApkSize,
    apkFileSize: finalApkSize,
    fileSizeBytes: finalFileSizeBytes,
    apkSha256: finalApkSha256,
    releaseItems: combinedReleases.length > 0 ? combinedReleases : (incoming.releaseItems || existing?.releaseItems || []),
    createdAt: existing?.createdAt || incoming.createdAt || serverUtcIso,
    initialReleaseDate: existing?.initialReleaseDate || incoming.initialReleaseDate || serverUtcDate,
    averageRating: existing?.averageRating !== undefined && existing.averageRating > 0 ? existing.averageRating : (incoming.averageRating !== undefined ? incoming.averageRating : 5.0),
    reviewsCount: existing?.reviewsCount !== undefined && existing.reviewsCount > 0 ? existing.reviewsCount : (incoming.reviewsCount !== undefined ? incoming.reviewsCount : 0),
    downloadsCount: incoming.downloadsCount !== undefined && incoming.downloadsCount > 0 ? incoming.downloadsCount : (existing?.downloadsCount !== undefined ? existing.downloadsCount : 0),
    icon: incoming.icon || incoming.iconUrl || existing?.icon || existing?.iconUrl || "",
    iconUrl: incoming.iconUrl || incoming.icon || existing?.iconUrl || existing?.icon || "",
    promoBanner: incoming.promoBanner || existing?.promoBanner || "",
    featureGraphic: incoming.featureGraphic || existing?.featureGraphic || "",
    minAndroid: String(incoming.minAndroid || incoming.min_android || "").trim() || String(existing?.minAndroid || existing?.min_android || "").trim() || "Android 8.0 (Oreo)",
    min_android: String(incoming.minAndroid || incoming.min_android || "").trim() || String(existing?.minAndroid || existing?.min_android || "").trim() || "Android 8.0 (Oreo)",
    targetAndroid: String(incoming.targetAndroid || incoming.target_android || "").trim() || String(existing?.targetAndroid || existing?.target_android || "").trim() || "Android 14 (U)",
    target_android: String(incoming.targetAndroid || incoming.target_android || "").trim() || String(existing?.targetAndroid || existing?.target_android || "").trim() || "Android 14 (U)",
    screenshots: (Array.isArray(incoming.screenshots) && incoming.screenshots.length > 0) ? incoming.screenshots : (existing?.screenshots || []),
    keyFeatures: (Array.isArray(incoming.keyFeatures) && incoming.keyFeatures.length > 0) ? incoming.keyFeatures : (existing?.keyFeatures || []),
    permissionsRequired: (Array.isArray(incoming.permissionsRequired) && incoming.permissionsRequired.length > 0) ? incoming.permissionsRequired : (existing?.permissionsRequired || []),
    dataSafety: (Array.isArray(incoming.dataSafety) && incoming.dataSafety.length > 0) ? incoming.dataSafety : (existing?.dataSafety || [])
  };
}

async function recordWorkerPublishingAuditLog(env: Env, entry: {
  action: string;
  appId: string;
  packageName?: string;
  appName?: string;
  previousVersion?: string;
  newVersion?: string;
  previousVersionCode?: number;
  newVersionCode?: number;
  actorId?: string;
  r2ApkKey?: string;
  r2ApkSize?: number;
  r2UploadResult?: string;
  d1DatabaseResult?: string;
  metadataBackupResult?: string;
  cacheInvalidationResult?: string;
  publicationStatus?: string;
  errorDetails?: string;
}) {
  try {
    const id = `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO publishing_audit_logs (
        id, action, app_id, package_name, app_name,
        previous_version, new_version, previous_version_code, new_version_code,
        actor_id, r2_apk_key, r2_apk_size, r2_upload_result,
        d1_database_result, metadata_backup_result, cache_invalidation_result,
        publication_status, created_at, error_details
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id,
      entry.action || "publish",
      entry.appId,
      entry.packageName || "",
      entry.appName || entry.appId,
      entry.previousVersion || "",
      entry.newVersion || "",
      entry.previousVersionCode !== undefined ? Number(entry.previousVersionCode) : null,
      entry.newVersionCode !== undefined ? Number(entry.newVersionCode) : null,
      entry.actorId || "admin",
      entry.r2ApkKey || "",
      entry.r2ApkSize ? Number(entry.r2ApkSize) : 0,
      entry.r2UploadResult || "success",
      entry.d1DatabaseResult || "success",
      entry.metadataBackupResult || "success",
      entry.cacheInvalidationResult || "success",
      entry.publicationStatus || "published",
      nowIso,
      entry.errorDetails || ""
    ).run();
  } catch (err: any) {
    console.warn("[Worker Audit Log Warning]:", err?.message || err);
  }
}

async function updateWorkerR2Catalog(env: Env, patchedApp?: any | null, removedAppId?: string | null) {
  try {
    const bucket = getR2Bucket(env);

    // Incremental patch avoids a full `SELECT * FROM apps` table scan on every single save/edit/delete
    if (patchedApp || removedAppId) {
      const existingObj = await bucket.get("appstore/catalog.json").catch(() => null);
      if (existingObj) {
        const parsed: any = await existingObj.json().catch(() => null);
        if (parsed && Array.isArray(parsed.apps)) {
          let nextApps: any[] = parsed.apps;
          const targetId = String(removedAppId || patchedApp?.id || "").trim().toLowerCase();
          if (targetId) {
            nextApps = nextApps.filter((a: any) => String(a?.id || "").trim().toLowerCase() !== targetId);
          }
          if (patchedApp) {
            const st = String(patchedApp.status || "published").toLowerCase();
            const vis = String(patchedApp.visibility || "public").toLowerCase();
            const isPub =
              !["deleted", "unpublished", "suspended", "draft"].includes(st) &&
              patchedApp.published !== false &&
              patchedApp.published !== 0 &&
              patchedApp.published !== "0" &&
              !["private", "draft"].includes(vis);
            if (isPub) {
              nextApps.unshift(patchedApp);
            }
          }
          await bucket.put("appstore/catalog.json", JSON.stringify({
            total: nextApps.length,
            updatedAt: new Date().toISOString(),
            apps: nextApps
          }, null, 2), {
            httpMetadata: {
              contentType: "application/json",
              cacheControl: "public, max-age=60"
            }
          });
          return;
        }
      }
    }

    const { results } = await env.DB.prepare(`
      SELECT * FROM apps 
      WHERE (status = 'published' OR status = 'active' OR status IS NULL OR status = '')
        AND (published = 1 OR published = '1' OR published IS NULL)
        AND (visibility IN ('public', 'published', '') OR visibility IS NULL)
        AND NOT EXISTS (SELECT 1 FROM deleted_apps d WHERE d.id = apps.id)
      ORDER BY updated_at DESC
    `).all();
    // Always replace the catalogue, including when there are zero published apps.
    const formatted = (Array.isArray(results) ? results : []).map(formatAppRow).filter(Boolean);
    await bucket.put("appstore/catalog.json", JSON.stringify({
      total: formatted.length,
      updatedAt: new Date().toISOString(),
      apps: formatted
    }, null, 2), {
      httpMetadata: {
        contentType: "application/json",
        cacheControl: "public, max-age=60"
      }
    });
  } catch (err) {
    if (isD1QuotaError(err)) {
      recordD1QuotaError(err);
    }
    console.warn("[Worker R2 Catalog Update Warning]:", err);
  }
}

function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlEncodeString(str: string): string {
  return base64UrlEncodeBytes(new TextEncoder().encode(str));
}

async function importPkcs8PrivateKey(pem: string): Promise<CryptoKey> {
  const cleaned = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(cleaned);
  const der = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    der[i] = binary.charCodeAt(i);
  }
  return crypto.subtle.importKey(
    "pkcs8",
    der.buffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

async function getGoogleMessagingAccessToken(serviceAccountJson: string): Promise<{ accessToken: string; projectId: string }> {
  const sa = JSON.parse(serviceAccountJson);
  const clientEmail = String(sa.client_email || "").trim();
  const privateKeyPem = String(sa.private_key || "").trim();
  const projectId = String(sa.project_id || "").trim();
  if (!clientEmail || !privateKeyPem || !projectId) {
    throw new Error("Invalid FIREBASE_SERVICE_ACCOUNT_JSON secret.");
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncodeString(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64UrlEncodeString(JSON.stringify({
    iss: clientEmail,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const signingInput = `${header}.${claim}`;
  const key = await importPkcs8PrivateKey(privateKeyPem);
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(signingInput)
  );
  const jwt = `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(signature))}`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(jwt)}`
  });
  const tokenJson: any = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || tokenJson.error || `OAuth token request failed (${tokenRes.status})`);
  }
  return { accessToken: tokenJson.access_token, projectId };
}

async function dispatchFcmBroadcast(
  env: Env,
  payload: { id: string; title: string; body: string; appId?: string; type?: string }
): Promise<{ configured: boolean; attempted: number; sent: number; failed: number; reason?: string }> {
  const { results } = await env.DB.prepare("SELECT token FROM fcm_tokens LIMIT 200").all().catch(() => ({ results: [] }));
  const tokens = (results || []).map((r: any) => String(r.token || "").trim()).filter(Boolean);

  if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    return {
      configured: false,
      attempted: tokens.length,
      sent: 0,
      failed: 0,
      reason: "FIREBASE_SERVICE_ACCOUNT_JSON secret not configured; broadcast saved to D1 for in-app bell & drawer."
    };
  }
  if (tokens.length === 0) {
    return {
      configured: true,
      attempted: 0,
      sent: 0,
      failed: 0,
      reason: "No browser/device FCM tokens registered yet; broadcast saved to D1."
    };
  }

  try {
    const { accessToken, projectId } = await getGoogleMessagingAccessToken(env.FIREBASE_SERVICE_ACCOUNT_JSON);
    let sent = 0;
    let failed = 0;

    for (const token of tokens) {
      try {
        const fcmRes = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${accessToken}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            message: {
              token,
              notification: {
                title: payload.title,
                body: payload.body
              },
              data: {
                notificationId: payload.id,
                title: payload.title,
                body: payload.body,
                appId: payload.appId || "",
                type: payload.type || "general",
                url: payload.appId ? `/?app=${encodeURIComponent(payload.appId)}` : "/"
              }
            }
          })
        });
        if (fcmRes.ok) {
          sent++;
        } else {
          failed++;
          const errText = await fcmRes.text().catch(() => "");
          if (/UNREGISTERED|NOT_FOUND/i.test(errText)) {
            await env.DB.prepare("DELETE FROM fcm_tokens WHERE token = ?").bind(token).run().catch(() => {});
          }
        }
      } catch {
        failed++;
      }
    }

    return { configured: true, attempted: tokens.length, sent, failed };
  } catch (err: any) {
    return {
      configured: true,
      attempted: tokens.length,
      sent: 0,
      failed: tokens.length,
      reason: err?.message || String(err)
    };
  }
}

const seoAppLookupCache = new Map<string, { expiresAt: number; app: any | null }>();
let seoAppsListCache: { expiresAt: number; apps: any[] } | null = null;

function clearSeoAppLookupCache(identifiers?: Array<string | undefined | null>) {
  seoAppsListCache = null;
  if (!identifiers || identifiers.length === 0) {
    seoAppLookupCache.clear();
    return;
  }
  for (const id of identifiers) {
    const k = String(id || "").trim().toLowerCase();
    if (k) seoAppLookupCache.delete(k);
  }
}

export async function findWorkerAppByIdOrSlug(env: Env, rawIdentifier: string): Promise<any | null> {
  const cleanId = String(rawIdentifier || "").trim();
  if (!cleanId || !env.DB) return null;
  const cleanLower = cleanId.toLowerCase();

  const cached = seoAppLookupCache.get(cleanLower);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.app;
  }

  if (isD1QuotaCooldownActive()) {
    return cached ? cached.app : null;
  }

  try {
    await ensureWorkerDatabaseReady(env);
  } catch {
    return null;
  }

  try {
    const directRow: any = await env.DB.prepare(`
      SELECT * FROM apps
      WHERE (id = ? OR LOWER(id) = ? OR LOWER(slug) = ? OR package_name = ?)
        AND (status IS NULL OR status NOT IN ('deleted', 'unpublished', 'suspended', 'draft'))
        AND (published = 1 OR published = '1' OR published IS NULL)
        AND (visibility IN ('public', 'published', '') OR visibility IS NULL)
        AND NOT EXISTS (SELECT 1 FROM deleted_apps d WHERE d.id = apps.id)
      LIMIT 1
    `).bind(cleanId, cleanLower, cleanLower, cleanId).first();

    if (directRow) {
      const formatted = formatAppRow(directRow);
      seoAppLookupCache.set(cleanLower, { expiresAt: Date.now() + 300_000, app: formatted });
      return formatted;
    }

    // Narrow-column fallback scan for generated slug matches (avoids transferring large descriptions/JSON blobs)
    const { results } = await env.DB.prepare(`
      SELECT id, name, slug FROM apps
      WHERE (status IS NULL OR status NOT IN ('deleted', 'unpublished', 'suspended', 'draft'))
        AND (published = 1 OR published = '1' OR published IS NULL)
        AND (visibility IN ('public', 'published', '') OR visibility IS NULL)
        AND NOT EXISTS (SELECT 1 FROM deleted_apps d WHERE d.id = apps.id)
      ORDER BY updated_at DESC
      LIMIT 120
    `).all();

    let matchedId: string | null = null;
    for (const r of (results || []) as any[]) {
      const gSlug = slugifyAppName(String(r?.name || ""));
      const aSlug = slugifyAppName(String(r?.slug || ""));
      if (gSlug === cleanLower || aSlug === cleanLower) {
        matchedId = String(r.id);
        break;
      }
    }

    if (matchedId) {
      const matchedRow: any = await env.DB.prepare("SELECT * FROM apps WHERE id = ? LIMIT 1").bind(matchedId).first();
      const formatted = matchedRow ? formatAppRow(matchedRow) : null;
      seoAppLookupCache.set(cleanLower, { expiresAt: Date.now() + 300_000, app: formatted });
      return formatted;
    }

    // Cache negative miss for 60s so bots probing non-existent slugs don't repeat full scans
    if (seoAppLookupCache.size > 300) seoAppLookupCache.clear();
    seoAppLookupCache.set(cleanLower, { expiresAt: Date.now() + 60_000, app: null });
  } catch (err) {
    if (isD1QuotaError(err)) {
      recordD1QuotaError(err);
    }
    console.warn("[Worker SEO App Lookup Warning]:", err);
  }
  return null;
}

export async function listWorkerPublicAppsForSeo(env: Env): Promise<any[]> {
  const now = Date.now();
  if (seoAppsListCache && seoAppsListCache.expiresAt > now) {
    return seoAppsListCache.apps;
  }
  if (!env.DB || isD1QuotaCooldownActive()) {
    return seoAppsListCache ? seoAppsListCache.apps : [];
  }
  try {
    const { results } = await env.DB.prepare(`
      SELECT id, name, slug, short_description, description, category, updated_at
      FROM apps
      WHERE (status IS NULL OR status NOT IN ('deleted', 'unpublished', 'suspended', 'draft'))
        AND (published = 1 OR published = '1' OR published IS NULL)
        AND (visibility IN ('public', 'published', '') OR visibility IS NULL)
        AND NOT EXISTS (SELECT 1 FROM deleted_apps d WHERE d.id = apps.id)
      ORDER BY updated_at DESC
      LIMIT 80
    `).all();
    const formatted = (results || []).map(formatAppRow).filter(Boolean);
    seoAppsListCache = { expiresAt: now + 180_000, apps: formatted };
    return formatted;
  } catch (err) {
    if (isD1QuotaError(err)) recordD1QuotaError(err);
    return seoAppsListCache ? seoAppsListCache.apps : [];
  }
}

export function isWorkerHtmlRoute(pathname: string, request: Request): boolean {
  const path = pathname.endsWith("/") && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
  if (path.startsWith("/api/") || path.startsWith("/assets/") || path.startsWith("/locales/")) {
    return false;
  }
  if (
    path === "/" ||
    path.startsWith("/app/") ||
    path.startsWith("/apps/") ||
    path.startsWith("/category/") ||
    path === "/search" ||
    path === "/sitemap" ||
    path === "/site-directory" ||
    path === "/seo-directory" ||
    path === "/about" ||
    path === "/contact" ||
    path === "/faq" ||
    path === "/policies" ||
    path === "/download-policy" ||
    path === "/submission-policy" ||
    path === "/security-policy" ||
    path === "/refund-policy" ||
    path === "/terms" ||
    path === "/privacy" ||
    path === "/gdpr" ||
    path === "/gdpr-privacy-policy" ||
    path === "/wishlist" ||
    path === "/downloads" ||
    path === "/purchases" ||
    path === "/security" ||
    path === "/account-security" ||
    path === "/admin" ||
    path.startsWith("/admin/")
  ) {
    return true;
  }
  if (/\.[a-z0-9]{1,8}$/i.test(path)) {
    return false;
  }
  const accept = (request.headers.get("Accept") || "").toLowerCase();
  const ua = (request.headers.get("User-Agent") || "").toLowerCase();
  const isSocialOrSearchCrawler =
    /facebookexternalhit|facebot|whatsapp|twitterbot|linkedinbot|slackbot|discordbot|telegrambot|pinterest|googlebot|bingbot|applebot|yandex/i.test(ua);
  return isSocialOrSearchCrawler || accept.includes("text/html");
}

export async function renderWorkerSeoHtmlResponse(
  request: Request,
  env: Env,
  rawHtml: string,
  rendererTag: string = "cloudflare-worker-ssr"
): Promise<Response> {
  const url = new URL(request.url);
  const queryObj: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    queryObj[k] = v;
  });

  const baseUrl = `https://${url.host}`;
  const extracted = extractTargetAppIdentifier(url.pathname, queryObj);
  const targetApp = extracted.identifier
    ? await findWorkerAppByIdOrSlug(env, extracted.identifier)
    : null;
  const appsList = await listWorkerPublicAppsForSeo(env);

  const seo = buildSeoMetadata({
    reqPath: url.pathname,
    query: queryObj,
    baseUrl,
    app: targetApp,
    r2PublicUrl: env.R2_PUBLIC_URL || "https://download.tonygists.name.ng",
  });

  const ifNoneMatch = request.headers.get("If-None-Match");
  const baseHeaders: Record<string, string> = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "public, max-age=0, must-revalidate",
    "ETag": seo.etag,
    "Vary": "Accept-Encoding",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "index, follow",
    "X-SEO-Rendered": rendererTag,
    "Access-Control-Allow-Origin": "*",
  };

  if (ifNoneMatch && ifNoneMatch === seo.etag) {
    return new Response(null, { status: 304, headers: baseHeaders });
  }

  const transformedHtml = injectSeoIntoHtml(rawHtml, seo, appsList, baseUrl);
  return new Response(request.method === "HEAD" ? null : transformedHtml, {
    status: 200,
    headers: baseHeaders,
  });
}

function decodeBase64DataUri(dataUri: string): { mimeType: string; bytes: Uint8Array } | null {
  const m = dataUri.match(/^data:(image\/[a-zA-Z0-9+\-]+);base64,(.+)$/);
  if (!m || !m[2]) return null;
  try {
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return { mimeType: m[1], bytes };
  } catch {
    return null;
  }
}

async function serveWorkerPublicAppImage(
  request: Request,
  env: Env,
  rawIdentifier: string,
  mode: "preview" | "icon",
  baseHeaders: Record<string, string>
): Promise<Response> {
  const url = new URL(request.url);
  const identifier = decodeURIComponent(rawIdentifier || "").trim();
  const app = await findWorkerAppByIdOrSlug(env, identifier);

  const rawPromo = String(app?.promoBanner || "").trim();
  const rawFeature = String(app?.featureGraphic || "").trim();
  const rawIcon = String(app?.iconUrl || app?.icon || "").trim();
  const rawScreens: string[] = Array.isArray(app?.screenshots)
    ? app.screenshots.map((s: any) => String(s || "").trim()).filter(Boolean)
    : [];

  const candidates =
    mode === "preview"
      ? [rawPromo, rawFeature, rawIcon, ...rawScreens].filter((c) => !isGenericPlaceholderImage(c))
      : [rawIcon].filter((c) => !isGenericPlaceholderImage(c));

  const cacheHeader = url.searchParams.has("v")
    ? "public, max-age=3600, s-maxage=3600"
    : "public, max-age=60, must-revalidate";

  // 1. Direct Base64 Data URI decode
  for (const cand of candidates) {
    if (cand.startsWith("data:image/")) {
      const decoded = decodeBase64DataUri(cand);
      if (decoded && decoded.bytes.byteLength > 0) {
        return new Response(request.method === "HEAD" ? null : decoded.bytes, {
          status: 200,
          headers: {
            ...baseHeaders,
            "Content-Type": decoded.mimeType,
            "Content-Length": String(decoded.bytes.byteLength),
            "Cache-Control": cacheHeader,
          },
        });
      }
    }
  }

  // 2. Direct Cloudflare R2 Bucket Lookup (candidate keys + app_assets table + conventional paths)
  try {
    const bucket = env.APPS_BUCKET || env.BUCKET;
    if (bucket) {
      const cleanAppId = String(app?.id || identifier).toLowerCase().replace(/[^a-z0-9_-]/g, "-");
      const keyCandidates: string[] = [];

      for (const cand of candidates) {
        if (!cand.startsWith("data:")) {
          const cleaned = cleanR2Key(cand);
          if (cleaned) {
            keyCandidates.push(cleaned);
            if (cleaned.startsWith("uploads/")) {
              keyCandidates.push(cleaned.replace(/^uploads\//, ""));
            }
            try {
              const decodedKey = decodeURIComponent(cleaned);
              if (decodedKey !== cleaned) keyCandidates.push(decodedKey);
            } catch {}
          }
        }
      }

      if (env.DB && cleanAppId) {
        try {
          const assetTypes = mode === "preview" ? "('banner', 'feature', 'icon', 'screenshot')" : "('icon')";
          const { results } = await env.DB.prepare(
            `SELECT r2_key FROM app_assets WHERE LOWER(app_id) = ? AND asset_type IN ${assetTypes} ORDER BY updated_at DESC LIMIT 8`
          ).bind(cleanAppId).all();
          for (const row of results || []) {
            if ((row as any)?.r2_key) keyCandidates.push(String((row as any).r2_key));
          }
        } catch {}
      }

      if (mode === "preview") {
        keyCandidates.push(
          `apps/${cleanAppId}/banner/banner.jpg`,
          `apps/${cleanAppId}/banner/banner.png`,
          `apps/${cleanAppId}/banner.jpg`,
          `apps/${cleanAppId}/banner.png`
        );
      }
      keyCandidates.push(
        `appstore/apps/${cleanAppId}/icon/icon.png`,
        `appstore/apps/${cleanAppId}/icon/icon.jpg`,
        `apps/${cleanAppId}/icon/icon.png`,
        `apps/${cleanAppId}/icon/icon.jpg`,
        `apps/${cleanAppId}/icon.png`,
        `apps/${cleanAppId}/icon.jpg`
      );

      const tried = new Set<string>();
      for (const rawKey of keyCandidates) {
        const key = rawKey.replace(/^\/+/, "");
        if (!key || tried.has(key)) continue;
        tried.add(key);
        const obj = request.method === "HEAD" ? await bucket.head(key) : await bucket.get(key);
        if (obj && obj.size > 0) {
          const ct = obj.httpMetadata?.contentType || inferImageMimeType(key) || "image/jpeg";
          return new Response(request.method === "HEAD" ? null : (obj as R2ObjectBody).body, {
            status: 200,
            headers: {
              ...baseHeaders,
              "Content-Type": ct,
              "Content-Length": String(obj.size),
              "Cache-Control": cacheHeader,
              "ETag": obj.httpEtag || "",
            },
          });
        }
      }
    }
  } catch (r2Err) {
    console.warn("[Worker Public App Image R2 Error]:", r2Err);
  }

  // 3. Fetch valid external HTTPS candidate directly (avoiding recursion into /api/app-preview or /api/app-icon)
  for (const cand of candidates) {
    if (/^https?:\/\//i.test(cand) && !/\/api\/(app-preview|app-icon)\//i.test(cand)) {
      const targetUrl = safeEncodeImageUrl(cand);
      try {
        const upstream = await fetch(targetUrl, { method: request.method === "HEAD" ? "HEAD" : "GET" });
        const ct = upstream.headers.get("content-type") || "";
        if (upstream.ok && ct.toLowerCase().startsWith("image/")) {
          const outHeaders: Record<string, string> = {
            ...baseHeaders,
            "Content-Type": ct,
            "Cache-Control": cacheHeader,
          };
          const cl = upstream.headers.get("content-length");
          if (cl) outHeaders["Content-Length"] = cl;
          return new Response(request.method === "HEAD" ? null : upstream.body, {
            status: 200,
            headers: outHeaders,
          });
        }
      } catch {}
    }
  }

  // 4. Fallback to store icon asset
  if (env.ASSETS) {
    try {
      const assetRes = await env.ASSETS.fetch(new Request(new URL("/android-chrome-512x512.png", url.origin)));
      if (assetRes.ok) {
        return new Response(request.method === "HEAD" ? null : assetRes.body, {
          status: 200,
          headers: {
            ...baseHeaders,
            "Content-Type": "image/png",
            "Cache-Control": "public, max-age=3600",
          },
        });
      }
    } catch {}
  }

  return Response.redirect(`${url.origin}/android-chrome-512x512.png`, 302);
}

async function serveWorkerUploadFromR2(
  request: Request,
  env: Env,
  rawPathname: string,
  baseHeaders: Record<string, string>
): Promise<Response | null> {
  const bucket = env.APPS_BUCKET || env.BUCKET;
  if (!bucket) return null;

  const cleanRel = rawPathname.replace(/^\/+/, "");
  const withoutUploads = cleanRel.replace(/^uploads\//, "");
  let decodedRel = cleanRel;
  let decodedWithout = withoutUploads;
  try {
    decodedRel = decodeURIComponent(cleanRel);
    decodedWithout = decodeURIComponent(withoutUploads);
  } catch {}

  const candidateKeys = Array.from(
    new Set([cleanRel, decodedRel, withoutUploads, decodedWithout].filter(Boolean))
  );

  for (const key of candidateKeys) {
    try {
      const obj = request.method === "HEAD" ? await bucket.head(key) : await bucket.get(key);
      if (obj && obj.size > 0) {
        const ct = obj.httpMetadata?.contentType || inferImageMimeType(key) || "application/octet-stream";
        return new Response(request.method === "HEAD" ? null : (obj as R2ObjectBody).body, {
          status: 200,
          headers: {
            ...baseHeaders,
            "Content-Type": ct,
            "Content-Length": String(obj.size),
            "Cache-Control": "public, max-age=86400",
            "ETag": obj.httpEtag || "",
          },
        });
      }
    } catch {}
  }
  return null;
}

function invalidateWorkerSeoCache(
  requestUrl: string,
  identifiers: Array<string | undefined | null>,
  ctx?: ExecutionContext
): void {
  clearSeoAppLookupCache(identifiers);
  try {
    const origin = new URL(requestUrl).origin;
    const exactUrls = new Set<string>([`${origin}/`, `${origin}/sitemap`]);
    for (const rawId of identifiers) {
      const clean = String(rawId || "").trim();
      if (!clean) continue;
      const enc = encodeURIComponent(clean);
      exactUrls.add(`${origin}/app/${enc}`);
      exactUrls.add(`${origin}/apps/${enc}`);
      exactUrls.add(`${origin}/?app=${enc}`);
      exactUrls.add(`${origin}/api/app-preview/${enc}`);
      exactUrls.add(`${origin}/api/app-icon/${enc}`);
      exactUrls.add(`${origin}/api/apps/${enc}`);
      exactUrls.add(`${origin}/api/apps/${enc}/metadata`);
    }
    invalidateMultiLayerCache(
      origin,
      ["/api/apps", "/api/reviews", "/api/categories"],
      Array.from(exactUrls),
      ctx
    );
  } catch {}
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const rawPath = url.pathname;
    const path = rawPath.endsWith("/") && rawPath.length > 1 ? rawPath.slice(0, -1) : rawPath;
    const method = request.method;
    const origin = request.headers.get("Origin") || "*";
    const headers = corsHeaders(origin);

    if (method === "OPTIONS") {
      return new Response(null, { headers });
    }

    try {
      // 0A. PUBLIC APP PREVIEW & ICON ROUTES FOR SOCIAL CRAWLERS (Facebook, WhatsApp, X, Telegram)
      if ((method === "GET" || method === "HEAD") && path.match(/^\/api\/app-preview\/[^\/]+$/)) {
        const idOrSlug = path.slice("/api/app-preview/".length);
        return serveWorkerPublicAppImage(request, env, idOrSlug, "preview", headers);
      }
      if ((method === "GET" || method === "HEAD") && (path.match(/^\/api\/app-icon\/[^\/]+$/) || path.match(/^\/api\/apps\/[^\/]+\/icon$/))) {
        const parts = path.split("/");
        const idOrSlug = path.endsWith("/icon") ? parts[3] : parts[3];
        return serveWorkerPublicAppImage(request, env, idOrSlug, "icon", headers);
      }

      // 0A-2. EMBEDDABLE SMART COUNTDOWN WIDGET SCRIPT
      if ((method === "GET" || method === "HEAD") && path === "/countdown-widget.js") {
        const script = buildCountdownWidgetScript();
        return new Response(method === "HEAD" ? null : script, {
          status: 200,
          headers: {
            ...corsHeaders("*"),
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "public, max-age=120, stale-while-revalidate=300",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }

      // 0B. STATIC /uploads/* R2 FALLBACK
      if ((method === "GET" || method === "HEAD") && rawPath.startsWith("/uploads/")) {
        if (env.ASSETS) {
          const assetRes = await env.ASSETS.fetch(request).catch(() => null);
          const ct = (assetRes?.headers.get("content-type") || "").toLowerCase();
          if (assetRes && assetRes.ok && !ct.includes("text/html")) {
            return assetRes;
          }
        }
        const r2Res = await serveWorkerUploadFromR2(request, env, rawPath, headers);
        if (r2Res) return r2Res;
      }

      // 0C. SSR HTML METADATA INJECTION FOR APP & STORE ROUTES (when served via Worker Assets)
      if ((method === "GET" || method === "HEAD") && !path.startsWith("/api/") && env.ASSETS) {
        if (isWorkerHtmlRoute(rawPath, request)) {
          const indexReq = new Request(new URL("/index.html", url.origin), { method: "GET" });
          const indexRes = await env.ASSETS.fetch(indexReq);
          if (indexRes.ok) {
            const rawHtml = await indexRes.text();
            return renderWorkerSeoHtmlResponse(request, env, rawHtml, "cloudflare-worker-ssr");
          }
        }
        return env.ASSETS.fetch(request);
      }

      // 1. HEALTH CHECK & AUTO SCHEMA VERIFICATION: GET /api/health
      if (path === "/api/health" && method === "GET") {
        let d1Ok = false;
        let r2Ok = false;
        let d1Error = "";
        let r2Error = "";
        let schemaReport: D1InitReport | null = null;

        if (!env.DB) {
          d1Error = `Missing Cloudflare D1 binding (DB -> tonygists_db ${EXPECTED_D1_DATABASE_ID}).`;
        } else {
          try {
            schemaReport = await ensureWorkerDatabaseReady(env);
            d1Ok = Boolean(schemaReport.ready);
            if (!d1Ok && schemaReport.missingTables.length > 0) {
              d1Error = `Missing required D1 tables: ${schemaReport.missingTables.join(", ")}`;
            }
          } catch (e: any) {
            d1Ok = false;
            d1Error = e?.message || String(e);
          }
        }

        try {
          const bucket = getR2Bucket(env);
          await bucket.list({ limit: 1 });
          r2Ok = true;
        } catch (e: any) {
          r2Error = e?.message || String(e);
        }

        const schemaReady = Boolean(schemaReport?.ready);
        const healthy = d1Ok && r2Ok && schemaReady;
        const statusCode = !env.DB ? 503 : (!d1Ok || !schemaReady ? 500 : 200);

        return Response.json({
          status: healthy ? "healthy" : (!env.DB ? "misconfigured" : "degraded"),
          d1: d1Ok,
          d1Binding: Boolean(env.DB),
          d1DatabaseId: EXPECTED_D1_DATABASE_ID,
          d1Error: d1Error || null,
          schemaReady,
          tablesCount: schemaReport?.existingTables?.length ?? 0,
          requiredTablesCount: REQUIRED_TABLES.length,
          missingTables: schemaReport?.missingTables ?? [...REQUIRED_TABLES],
          createdTables: schemaReport?.createdTables ?? [],
          addedColumns: schemaReport?.addedColumns ?? [],
          restoredFromR2Catalog: schemaReport?.restoredFromR2Catalog ?? 0,
          migrationLogs: schemaReport?.logs ?? [],
          r2: r2Ok,
          r2Binding: Boolean(env.APPS_BUCKET || env.BUCKET),
          r2Error: r2Error || null,
          timestamp: new Date().toISOString()
        }, { status: statusCode, headers });
      }

      // Allow stateless APK metadata extraction even before checking DB
      if (path === "/api/apk/extract" || path === "/api/apk/detect-size" || path === "/api/config/drive-folder") {
        const earlyExtra = await handleExtendedWorkerRoutes(request, env, url, path, method, headers, formatAppRow);
        if (earlyExtra) return earlyExtra;
      }

      if (!env.DB) {
        return Response.json({
          success: false,
          message: `Cloudflare D1 database binding 'DB' (tonygists_db: ${EXPECTED_D1_DATABASE_ID}) is not attached to this Cloudflare Pages / Worker environment.`,
        }, { status: 503, headers });
      }

      // Serve cacheable public GET routes BEFORE ensuring DB schema when cached!
      const hasAuthHeader = Boolean((request.headers.get("authorization") || "").trim());
      if (method === "GET" && !hasAuthHeader && path === "/api/apps" && url.searchParams.get("include_deleted") !== "true") {
        const earlyKey = buildPublicCacheKey(url.origin, "/api/apps", {
          category: url.searchParams.get("category"),
          q: url.searchParams.get("q") || url.searchParams.get("search"),
          limit: url.searchParams.get("limit"),
          offset: url.searchParams.get("offset"),
        });
        const earlyHit = await readFromMultiLayerCache(earlyKey, headers, 300);
        if (earlyHit) return earlyHit;
      }
      if (method === "GET" && !hasAuthHeader && (path === "/api/html-blocks" || path === "/api/db/html_blocks")) {
        const earlyKey = buildPublicCacheKey(url.origin, path, {
          placement: url.searchParams.get("placement"),
          published: url.searchParams.get("published"),
          status: url.searchParams.get("status"),
        });
        const earlyHit = await readFromMultiLayerCache(earlyKey, headers, 300);
        if (earlyHit) return earlyHit;
      }
      if (method === "GET" && !hasAuthHeader && path === "/api/reviews") {
        const earlyKey = buildPublicCacheKey(url.origin, "/api/reviews", {
          appId: url.searchParams.get("appId"),
        });
        const earlyHit = await readFromMultiLayerCache(earlyKey, headers, 180);
        if (earlyHit) return earlyHit;
      }
      if (method === "GET" && !hasAuthHeader && (path === "/api/notifications" || path === "/api/db/notifications")) {
        const earlyKey = buildPublicCacheKey(url.origin, path, {
          type: url.searchParams.get("type"),
          appId: url.searchParams.get("appId") || url.searchParams.get("target_app"),
        });
        const earlyHit = await readFromMultiLayerCache(earlyKey, headers, 120);
        if (earlyHit) return earlyHit;
      }
      if (method === "GET" && !hasAuthHeader && path.match(/^\/api\/apps\/[^\/]+$/) && path !== "/api/apps/deleted") {
        const earlyKey = buildPublicCacheKey(url.origin, path);
        const earlyHit = await readFromMultiLayerCache(earlyKey, headers, 300);
        if (earlyHit) return earlyHit;
      }
      if (method === "GET" && !hasAuthHeader && path.match(/^\/api\/apps\/[^\/]+\/metadata$/)) {
        const earlyKey = buildPublicCacheKey(url.origin, path);
        const earlyHit = await readFromMultiLayerCache(earlyKey, headers, 300);
        if (earlyHit) return earlyHit;
      }

      if (isD1QuotaCooldownActive()) {
        // On app publish attempts during active D1 quota cooldown, preserve the draft safely in R2
        if (path === "/api/apps" && method === "POST") {
          const appData: any = await request.json().catch(() => null);
          const validation = validateAppPublishPayload(appData);
          if (!validation.valid) {
            return Response.json(
              { success: false, code: "VALIDATION_ERROR", message: validation.errors[0], errors: validation.errors },
              { status: 400, headers }
            );
          }
          const idempHeader = (request.headers.get("Idempotency-Key") || appData.idempotencyKey || "").trim();
          const draft = await savePendingPublishToR2(env.APPS_BUCKET || env.BUCKET, appData, {
            actorId: request.headers.get("x-user-email") || "admin",
            reason: "Cloudflare D1 daily quota cooldown active",
            idempotencyKey: idempHeader || undefined,
          }).catch(() => null);
          return Response.json(
            {
              success: false,
              verifiedInD1: false,
              code: "D1_QUOTA_EXHAUSTED",
              quotaExhausted: true,
              savedAsDraftInR2: Boolean(draft),
              pendingPublishId: draft?.pendingPublishId || null,
              message: draft
                ? "Cloudflare D1 daily limit has been reached. Your app was NOT published yet, and your draft has been safely saved for resuming once quota resets."
                : "Cloudflare D1 daily limit has been reached. Your app was NOT published yet. Please save locally and retry after quota resets.",
              retryAfterSeconds: 300,
            },
            {
              status: 503,
              headers: {
                ...headers,
                "Cache-Control": "no-store, no-cache, must-revalidate",
                "Retry-After": "300",
                "X-D1-Quota-Exhausted": "true",
              },
            }
          );
        }
        return createD1QuotaExceededResponse(headers);
      }

      try {
        await ensureWorkerDatabaseReady(env);
      } catch (initErr: any) {
        if (isD1QuotaError(initErr)) {
          recordD1QuotaError(initErr);
          return createD1QuotaExceededResponse(headers, initErr);
        }
        const errMsg = initErr?.message || String(initErr);
        console.error("[Worker D1 Auto-Init Failed]", errMsg);
        return Response.json({
          success: false,
          message: `Cloudflare D1 initialization failed: ${errMsg}`,
          error: errMsg,
          d1DatabaseId: EXPECTED_D1_DATABASE_ID,
        }, { status: 500, headers });
      }

      // 1B. ADMIN D1 SCHEMA STATUS & EXPLICIT MIGRATION ROUTES
      if (path === "/api/admin/d1/status" && method === "GET") {
        const permAuth = await requireWorkerPermission(request, env, ["settings.manage", "ads.diagnostics", "audit_logs.view"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const statusInfo = await inspectD1SchemaStatus(env.DB);
        const countTables = ["apps", "users", "reviews", "downloads", "html_blocks", "analytics_events", "publishing_audit_logs", "app_assets"] as const;
        const rowCounts: Record<string, number> = {};
        for (const tbl of countTables) {
          if (statusInfo.existingTables.includes(tbl)) {
            const cRow = await env.DB.prepare(`SELECT COUNT(*) as cnt FROM ${tbl}`).first<{ cnt: number }>();
            rowCounts[tbl] = Number(cRow?.cnt || 0);
          } else {
            rowCounts[tbl] = 0;
          }
        }
        return Response.json({
          success: true,
          d1DatabaseId: EXPECTED_D1_DATABASE_ID,
          ...statusInfo,
          requiredTablesCount: REQUIRED_TABLES.length,
          rowCounts,
        }, { headers });
      }

      if (path === "/api/admin/d1/migrate" && method === "POST") {
        const permAuth = await requireWorkerPermission(request, env, "settings.manage");
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        try {
          const report = await ensureWorkerDatabaseReady(env, true);
          return Response.json({
            success: true,
            d1DatabaseId: EXPECTED_D1_DATABASE_ID,
            ...report,
          }, { headers });
        } catch (migErr: any) {
          const errMsg = migErr?.message || String(migErr);
          return Response.json({
            success: false,
            d1DatabaseId: EXPECTED_D1_DATABASE_ID,
            message: `D1 migration failed: ${errMsg}`,
            error: errMsg,
          }, { status: 500, headers });
        }
      }

      // 2. PUBLIC & ADMIN APPS LISTING: GET /api/apps
      if (path === "/api/apps" && method === "GET") {
        const category = url.searchParams.get("category");
        const query = url.searchParams.get("q") || url.searchParams.get("search");
        const wantsDeleted = url.searchParams.get("include_deleted") === "true";
        const rawLimit = Number(url.searchParams.get("limit") || 0);
        const rawOffset = Number(url.searchParams.get("offset") || 0);
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(200, Math.floor(rawLimit)) : 0;
        const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? Math.floor(rawOffset) : 0;

        let viewerProfile: any = null;
        if ((request.headers.get("authorization") || "").trim()) {
          const authRes = await verifyWorkerUser(request, env);
          if (authRes.ok) {
            viewerProfile = authRes.profile;
          }
        }

        const isPublicRequest = !viewerProfile && !wantsDeleted;
        const appsCacheKey = buildPublicCacheKey(url.origin, "/api/apps", {
          category,
          q: query,
          limit: limit > 0 ? String(limit) : null,
          offset: offset > 0 ? String(offset) : null,
        });
        if (isPublicRequest) {
          const cached = await readFromMultiLayerCache(appsCacheKey, headers, 300);
          if (cached) return cached;
        }

        const canSeeAllApps = Boolean(
          viewerProfile &&
            (hasUserPermission(viewerProfile, "apps.edit_all") ||
              hasUserPermission(viewerProfile, "apps.publish") ||
              hasUserPermission(viewerProfile, "apps.delete"))
        );
        const canSeeOwnDrafts = Boolean(
          viewerProfile &&
            (canSeeAllApps ||
              hasUserPermission(viewerProfile, "apps.edit_own") ||
              hasUserPermission(viewerProfile, "apps.create") ||
              hasUserPermission(viewerProfile, "apps.upload_apk") ||
              hasUserPermission(viewerProfile, "apps.manage_versions") ||
              hasUserPermission(viewerProfile, "apps.manage_releases") ||
              hasUserPermission(viewerProfile, "analytics.view_own"))
        );
        const includeDeleted = wantsDeleted && Boolean(viewerProfile && hasUserPermission(viewerProfile, "apps.delete"));

        let sql = "SELECT * FROM apps";
        const whereClauses: string[] = [];
        const params: any[] = [];

        if (!includeDeleted) {
          whereClauses.push("(status IS NULL OR status != 'deleted')");
          whereClauses.push("NOT EXISTS (SELECT 1 FROM deleted_apps d WHERE d.id = apps.id)");
        }

        if (!canSeeAllApps && !canSeeOwnDrafts) {
          whereClauses.push("(status = 'published' OR status = 'active' OR status IS NULL)");
          whereClauses.push("(published = 1 OR published = '1' OR published IS NULL)");
          whereClauses.push("(visibility IN ('public', 'published', '') OR visibility IS NULL)");
        }

        if (category && category !== "All") {
          whereClauses.push("LOWER(category) = LOWER(?)");
          params.push(category);
        }

        if (query) {
          whereClauses.push("(LOWER(name) LIKE ? OR LOWER(description) LIKE ? OR LOWER(id) LIKE ? OR LOWER(package_name) LIKE ?)");
          const qParam = `%${query.toLowerCase()}%`;
          params.push(qParam, qParam, qParam, qParam);
        }

        if (whereClauses.length > 0) {
          sql += " WHERE " + whereClauses.join(" AND ");
        }

        sql += " ORDER BY updated_at DESC, created_at DESC";
        if (limit > 0) {
          sql += " LIMIT ? OFFSET ?";
          params.push(limit, offset);
        } else {
          // Guardrail cap to prevent unbounded full-table row reads as catalog grows
          sql += " LIMIT 200";
        }

        const stmt = params.length > 0 ? env.DB.prepare(sql).bind(...params) : env.DB.prepare(sql);
        const { results } = await stmt.all();

        const filteredRows = (results || []).filter((row: any) => {
          if (canSeeAllApps) return true;
          const isPublic =
            !["unpublished", "suspended", "draft", "deleted"].includes(String(row.status || "").toLowerCase()) &&
            row.published !== 0 &&
            row.published !== "0" &&
            !["private", "draft"].includes(String(row.visibility || "").toLowerCase());
          if (isPublic) return true;
          if (canSeeOwnDrafts && viewerProfile) {
            return isAppOwnedByUser(row, viewerProfile.uid, viewerProfile.email);
          }
          return false;
        });

        const formatted = filteredRows.map(formatAppRow);

        if (isPublicRequest) {
          return writeJsonToMultiLayerCache(appsCacheKey, formatted, headers, 300, ctx);
        }

        const responseHeaders = {
          ...headers,
          "Cache-Control": "no-store, no-cache, must-revalidate",
          "Pragma": "no-cache",
        };

        return Response.json(formatted, { headers: responseHeaders });
      }

      // 3. SINGLE APP DETAILS: GET /api/apps/:id
      if (method === "GET" && path.match(/^\/api\/apps\/[^\/]+$/)) {
        const idOrSlug = path.split("/")[3];
        const isPublicReq = !(request.headers.get("authorization") || "").trim();
        const appCacheKey = buildPublicCacheKey(url.origin, path);
        if (isPublicReq) {
          const cached = await readFromMultiLayerCache(appCacheKey, headers, 300);
          if (cached) return cached;
        }

        const row: any = await env.DB.prepare(`
          SELECT * FROM apps
          WHERE (id = ? OR LOWER(id) = ? OR LOWER(slug) = ? OR LOWER(package_name) = ?)
            AND NOT EXISTS (SELECT 1 FROM deleted_apps d WHERE LOWER(d.id) = LOWER(apps.id))
          LIMIT 1
        `).bind(idOrSlug, idOrSlug.toLowerCase(), idOrSlug.toLowerCase(), idOrSlug.toLowerCase()).first();

        if (!row || row.status === "deleted") {
          return Response.json({ success: false, message: "App not found" }, {
            status: 404,
            headers: { ...headers, "Cache-Control": "public, max-age=60" }
          });
        }

        const isRestricted =
          row.status === "unpublished" ||
          row.status === "suspended" ||
          row.status === "draft" ||
          row.published === 0 ||
          row.published === "0" ||
          row.visibility === "private" ||
          row.visibility === "draft";

        if (isRestricted) {
          let allowed = false;
          if (!isPublicReq) {
            const authRes = await verifyWorkerUser(request, env);
            if (authRes.ok) {
              allowed =
                hasUserPermission(authRes.profile, "apps.edit_all") ||
                hasUserPermission(authRes.profile, "apps.publish") ||
                hasUserPermission(authRes.profile, "apps.delete") ||
                (hasUserPermission(authRes.profile, "apps.edit_own") &&
                  isAppOwnedByUser(row, authRes.uid, authRes.email));
            }
          }
          if (!allowed) {
            return Response.json({ success: false, message: "This application is currently unpublished or suspended.", status: row.status }, { status: 403, headers });
          }
        }

        const formattedApp = formatAppRow(row);
        if (!isRestricted && isPublicReq) {
          return writeJsonToMultiLayerCache(appCacheKey, formattedApp, headers, 300, ctx);
        }

        return Response.json(formattedApp, {
          headers: {
            ...headers,
            "Cache-Control": "no-store, no-cache, must-revalidate",
          }
        });
      }

      // 3B. APP METADATA ENDPOINT: GET /api/apps/:id/metadata
      if (method === "GET" && path.match(/^\/api\/apps\/[^\/]+\/metadata$/)) {
        const idOrSlug = path.split("/")[3];
        const metaCacheKey = buildPublicCacheKey(url.origin, path);
        const cached = await readFromMultiLayerCache(metaCacheKey, headers, 300);
        if (cached) return cached;

        const row: any = await env.DB.prepare(
          "SELECT * FROM apps WHERE (id = ? OR LOWER(id) = ? OR LOWER(slug) = ? OR LOWER(package_name) = ?) AND status != 'deleted' LIMIT 1"
        ).bind(idOrSlug, idOrSlug.toLowerCase(), idOrSlug.toLowerCase(), idOrSlug.toLowerCase()).first().catch(() => null);

        if (row) {
          return writeJsonToMultiLayerCache(metaCacheKey, { success: true, source: "cloudflare_d1", app: formatAppRow(row) }, headers, 300, ctx);
        }

        try {
          const bucket = getR2Bucket(env);
          const metaObj = await bucket.get(`appstore/apps/${idOrSlug}/metadata.json`);
          if (metaObj) {
            const data: any = await metaObj.json();
            return writeJsonToMultiLayerCache(metaCacheKey, { success: true, source: "cloudflare_r2", app: formatAppRow(data) }, headers, 300, ctx);
          }
        } catch (_) {}

        return Response.json({ success: false, message: "App metadata not found" }, { status: 404, headers });
      }

      // 3C. QUOTA-RECOVERY PENDING PUBLISH DRAFTS (Stored in R2 — 0 D1 reads/writes)
      if (path === "/api/admin/apps/pending-publishes" && method === "GET") {
        const permAuth = await requireWorkerPermission(request, env, ["apps.create", "apps.edit_all", "apps.publish"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const drafts = await listPendingPublishesInR2(env.APPS_BUCKET || env.BUCKET);
        return Response.json({ success: true, drafts, total: drafts.length, quota: getD1UsageSnapshot() }, {
          headers: { ...headers, "Cache-Control": "no-store" }
        });
      }

      if (method === "DELETE" && path.match(/^\/api\/admin\/apps\/pending-publishes\/[^\/]+$/)) {
        const permAuth = await requireWorkerPermission(request, env, ["apps.create", "apps.edit_all", "apps.publish"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const pendingId = decodeURIComponent(path.split("/").pop() || "");
        await deletePendingPublishFromR2(env.APPS_BUCKET || env.BUCKET, pendingId);
        return Response.json({ success: true, pendingPublishId: pendingId }, { headers });
      }

      if (method === "POST" && path.match(/^\/api\/admin\/apps\/pending-publishes\/[^\/]+\/resume$/)) {
        const permAuth = await requireWorkerPermission(request, env, ["apps.create", "apps.edit_all", "apps.publish"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const pendingId = decodeURIComponent(path.split("/")[5] || "");
        const bucket = env.APPS_BUCKET || env.BUCKET;
        const draft = await getPendingPublishFromR2(bucket, pendingId);
        if (!draft) {
          return Response.json({ success: false, message: "Pending publish draft not found." }, { status: 404, headers });
        }
        const fwdHeaders = new Headers({
          "Content-Type": "application/json",
          ...(request.headers.get("authorization") ? { Authorization: request.headers.get("authorization")! } : {}),
          ...(request.headers.get("x-mfa-session") ? { "X-MFA-Session": request.headers.get("x-mfa-session")! } : {}),
          ...(draft.idempotencyKey ? { "Idempotency-Key": draft.idempotencyKey } : {}),
        });
        const replayReq = new Request(new URL("/api/apps", url.origin).toString(), {
          method: "POST",
          headers: fwdHeaders,
          body: JSON.stringify(draft.appData),
        });
        const replayRes = await this.fetch(replayReq, env, ctx);
        const replayJson: any = await replayRes.json().catch(() => ({}));
        if (replayRes.ok && replayJson?.success === true && replayJson?.verifiedInD1 === true) {
          await deletePendingPublishFromR2(bucket, pendingId);
        }
        return Response.json(
          { ...replayJson, resumedFromPendingId: pendingId },
          { status: replayRes.status, headers: { ...headers, "Cache-Control": "no-store" } }
        );
      }

      // 4. SAVE OR UPDATE APP: POST /api/apps (Minimal queries, pre-validated, idempotent, diff-updated, atomic)
      if (path === "/api/apps" && method === "POST") {
        let appData: any = null;
        try {
          appData = await request.json();
        } catch (jsonErr: any) {
          return Response.json({ success: false, code: "INVALID_JSON", message: `Invalid JSON payload: ${jsonErr.message}` }, { status: 400, headers });
        }

        // Step 1: Pre-publishing validation BEFORE making ANY D1 database request (0 D1 reads/writes on failure)
        const validation = validateAppPublishPayload(appData);
        if (!validation.valid) {
          return Response.json(
            {
              success: false,
              code: "VALIDATION_ERROR",
              message: validation.errors[0] || "Invalid application data.",
              errors: validation.errors,
            },
            { status: 400, headers }
          );
        }

        // Step 2: Resolve idempotency key / double-click fingerprint (0 D1 reads/writes on duplicate clicks/retries)
        const explicitIdempKey = String(request.headers.get("Idempotency-Key") || appData.idempotencyKey || "").trim();
        const actorHint = request.headers.get("authorization") || request.headers.get("x-user-email") || "anon";
        const effectiveIdempKey = explicitIdempKey || buildPublishFingerprint(appData, actorHint);
        const idempTtlMs = explicitIdempKey ? 10 * 60_000 : 60_000;

        const cachedPublish = getIdempotentPublishResult(effectiveIdempKey);
        if (cachedPublish) {
          return Response.json(
            {
              ...cachedPublish.payload,
              deduplicated: true,
              idempotencyKey: effectiveIdempKey,
              quotaMetrics: {
                d1Queries: 0,
                rowsRead: 0,
                rowsWritten: 0,
                ...getD1UsageSnapshot(),
              },
            },
            {
              status: cachedPublish.status,
              headers: {
                ...headers,
                "Cache-Control": "no-store, no-cache, must-revalidate",
                "X-Publish-Deduplicated": "true",
              },
            }
          );
        }

        // Step 3: Coalesce concurrent double-click submissions into a single in-flight publish promise
        const inflight = getInflightPublish(effectiveIdempKey);
        if (inflight) {
          const shared = await inflight;
          return Response.json(
            { ...shared.payload, deduplicated: true, coalescedInFlight: true, idempotencyKey: effectiveIdempKey },
            {
              status: shared.status,
              headers: {
                ...headers,
                "Cache-Control": "no-store, no-cache, must-revalidate",
                "X-Publish-Deduplicated": "inflight",
              },
            }
          );
        }

        let publishQueries = 0;
        let publishRowsRead = 0;
        let publishRowsWritten = 0;
        const trackMeta = (res: any) => {
          publishQueries += 1;
          const rr = Number(res?.meta?.rows_read ?? 0);
          const rw = Number(res?.meta?.rows_written ?? 0);
          publishRowsRead += rr;
          publishRowsWritten += rw;
          recordD1Usage(rr, rw, 1);
        };

        const preserveDraftAndRespondQuota = async (err: unknown, actorLabel?: string) => {
          recordD1QuotaError(err);
          const draft = await savePendingPublishToR2(env.APPS_BUCKET || env.BUCKET, appData, {
            actorId: actorLabel || request.headers.get("x-user-email") || "admin",
            reason: String((err as any)?.message || err || "D1 quota reached"),
            idempotencyKey: explicitIdempKey || undefined,
          }).catch(() => null);
          return {
            status: 503,
            payload: {
              success: false,
              verifiedInD1: false,
              code: "D1_QUOTA_EXHAUSTED",
              quotaExhausted: true,
              savedAsDraftInR2: Boolean(draft),
              pendingPublishId: draft?.pendingPublishId || null,
              message: draft
                ? "Cloudflare D1 daily limit has been reached. Your app was NOT published yet, and your draft has been safely saved for resuming once quota resets."
                : "Cloudflare D1 daily limit has been reached. Your app was NOT published yet. Please retry after quota resets.",
              retryAfterSeconds: 300,
              quotaMetrics: {
                d1Queries: publishQueries,
                rowsRead: publishRowsRead,
                rowsWritten: publishRowsWritten,
                ...getD1UsageSnapshot(),
              },
            },
          };
        };

        const executePublish = async (): Promise<{ status: number; payload: any }> => {
        let cleanId = String(appData.id || appData.appId || "").trim().toLowerCase();
        const incomingPkg = String(appData.packageName || appData.package_name || "").trim().toLowerCase();
        const usePkgLookup = Boolean(incomingPkg && !incomingPkg.includes("webapk"));

        // Single combined indexed lookup (no repeated verification reads)
        let existingRow: any = null;
        try {
          if (usePkgLookup && cleanId) {
            const lookupStmt = env.DB.prepare(
              "SELECT * FROM apps WHERE LOWER(package_name) = ? OR id = ? OR LOWER(slug) = ? ORDER BY CASE WHEN LOWER(package_name) = ? THEN 0 ELSE 1 END LIMIT 1"
            ).bind(incomingPkg, cleanId, cleanId, incomingPkg);
            existingRow = await lookupStmt.first();
            trackMeta({ meta: { rows_read: existingRow ? 1 : 0, rows_written: 0 } });
          } else if (usePkgLookup) {
            existingRow = await env.DB.prepare(
              "SELECT * FROM apps WHERE LOWER(package_name) = ? LIMIT 1"
            ).bind(incomingPkg).first();
            trackMeta({ meta: { rows_read: existingRow ? 1 : 0, rows_written: 0 } });
          } else if (cleanId) {
            existingRow = await env.DB.prepare(
              "SELECT * FROM apps WHERE id = ? OR LOWER(slug) = ? LIMIT 1"
            ).bind(cleanId, cleanId).first();
            trackMeta({ meta: { rows_read: existingRow ? 1 : 0, rows_written: 0 } });
          }
        } catch (lookupErr: any) {
          if (isD1QuotaError(lookupErr)) {
            return preserveDraftAndRespondQuota(lookupErr);
          }
          throw lookupErr;
        }

        if (existingRow && existingRow.id && usePkgLookup) {
          cleanId = existingRow.id;
          appData.id = existingRow.id;
        }

        if (!cleanId) {
          cleanId = incomingPkg.replace(/[^a-z0-9_-]/g, "-") || `app-${Date.now()}`;
          appData.id = cleanId;
        }

        const isUnownedStub =
          existingRow &&
          !existingRow.creator_id &&
          !existingRow.owner_id &&
          !existingRow.uploaded_by &&
          (!existingRow.name || existingRow.name === existingRow.id) &&
          !existingRow.description;

        // Pass preloaded existingRow to avoid a redundant ownership SELECT on apps
        const appPermAuth = (existingRow && !isUnownedStub)
          ? await requireWorkerPermission(request, env, ["apps.edit_all", "apps.edit_own"], {
              appId: existingRow.id,
              existingAppRow: existingRow,
            })
          : await requireWorkerPermission(request, env, ["apps.create", "apps.edit_all", "apps.edit_own"]);
        if (!appPermAuth.ok && "status" in appPermAuth) {
          return { status: appPermAuth.status, payload: { success: false, message: appPermAuth.message } };
        }
        const actorAuth = appPermAuth;

        const existing = formatAppRow(existingRow);
        const existingVc = Number(existing?.versionCode || existing?.version_code || 0);
        const incomingVc = Number(appData.versionCode || 0);

        // Explicit new APK upload or intentional update check
        const hasNewApkKey = !!appData.apkObjectKey && (!existing || appData.apkObjectKey !== existing.apkObjectKey);
        const isExplicitUpload = !!appData.apkObjectKey || !!appData.apkStoragePath || appData.storageType === "r2" || appData.apkSource === "r2" || !!appData.forceUpdateLastUpdated;

        const nowUtc = new Date();
        const serverFormattedDate = nowUtc.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
        const nowIso = nowUtc.toISOString();

        let finalVersion = appData.version || existing?.version || "1.0.0";
        let finalVersionCode = incomingVc || existingVc || 1;
        let finalApkObjectKey = appData.apkObjectKey || appData.apkStoragePath || existing?.apkObjectKey || "";
        let finalApkStoragePath = appData.apkStoragePath || appData.apkObjectKey || existing?.apkStoragePath || "";
        let finalApkUrl = appData.apkUrl || existing?.apkUrl || `/api/apps/${cleanId}/download`;
        let finalApkSize = appData.apkSize || appData.apkFileSize || existing?.apkSize || "25 MB";
        let finalFileSizeBytes = Number(appData.fileSizeBytes || existing?.fileSizeBytes || 0);
        let finalLastUpdated = appData.lastUpdated || (existing ? existing.lastUpdated : serverFormattedDate);
        let finalUpdatedAt = nowIso;

        if (isExplicitUpload || hasNewApkKey) {
          // Explicit upload/update must NEVER roll back version, versionCode, or lastUpdated!
          finalVersion = appData.version || existing?.version || "1.0.0";
          finalVersionCode = incomingVc > 0 ? incomingVc : (existingVc || 1);
          finalApkObjectKey = appData.apkObjectKey || appData.apkStoragePath || existing?.apkObjectKey || "";
          finalApkStoragePath = appData.apkStoragePath || appData.apkObjectKey || existing?.apkStoragePath || "";
          finalApkUrl = appData.apkUrl || `/api/apps/${cleanId}/download`;
          finalApkSize = appData.apkSize || appData.apkFileSize || existing?.apkSize || "25 MB";
          finalFileSizeBytes = Number(appData.fileSizeBytes || existing?.fileSizeBytes || 0);
          finalLastUpdated = appData.lastUpdated || serverFormattedDate;
          finalUpdatedAt = nowIso;
        } else if (appData.version && existing && appData.version !== existing.version) {
          // Explicit version string modification by admin
          finalVersion = appData.version;
          finalVersionCode = incomingVc > 0 ? incomingVc : (existingVc || 1);
          finalLastUpdated = appData.lastUpdated || serverFormattedDate;
          finalUpdatedAt = nowIso;
        } else if (existing) {
          // Normal metadata edit (e.g. description, pricing) - preserve existing APK and version
          finalVersion = existing.version || appData.version || "1.0.0";
          finalVersionCode = existingVc || incomingVc || 1;
          finalApkObjectKey = existing.apkObjectKey || appData.apkObjectKey || "";
          finalApkStoragePath = existing.apkStoragePath || appData.apkStoragePath || "";
          finalApkUrl = existing.apkUrl || appData.apkUrl || `/api/apps/${cleanId}/download`;
          finalApkSize = existing.apkSize || appData.apkSize || "25 MB";
          finalFileSizeBytes = existing.fileSizeBytes || Number(appData.fileSizeBytes || 0);
          finalLastUpdated = appData.forceUpdateLastUpdated ? serverFormattedDate : (appData.lastUpdated || existing.lastUpdated || serverFormattedDate);
          finalUpdatedAt = nowIso;
        }

        // Merge release items without losing any version history
        const existingReleases: any[] = Array.isArray(existing?.releaseItems) ? existing.releaseItems : [];
        const incomingReleases: any[] = Array.isArray(appData.releaseItems) ? appData.releaseItems : [];
        const releaseMap = new Map<number, any>();
        for (const rel of existingReleases) {
          if (rel && (rel.versionCode || rel.versionName)) {
            releaseMap.set(Number(rel.versionCode) || 1, rel);
          }
        }
        for (const rel of incomingReleases) {
          if (rel && (rel.versionCode || rel.versionName)) {
            const vc = Number(rel.versionCode) || 1;
            releaseMap.set(vc, { ...(releaseMap.get(vc) || {}), ...rel });
          }
        }
        if (finalApkObjectKey) {
          releaseMap.set(finalVersionCode, {
            id: `v-${finalVersionCode}-${cleanId}-${Date.now()}`,
            appId: cleanId,
            versionName: finalVersion,
            versionCode: finalVersionCode,
            releaseDate: finalLastUpdated,
            apkDownloadUrl: finalApkUrl,
            apkStoragePath: finalApkStoragePath,
            apkObjectKey: finalApkObjectKey,
            apkSize: finalApkSize,
            fileSizeBytes: finalFileSizeBytes,
            sha256: appData.apkSha256 || existing?.apkSha256 || "",
            whatsNew: appData.changelog || "• Official release update."
          });
        }

        const mergedReleases = Array.from(releaseMap.values()).sort(
          (a, b) => (Number(b.versionCode) || 0) - (Number(a.versionCode) || 0)
        );

        // Preserve status, published, and visibility during standard metadata updates
        let finalStatus = existing?.status || "published";
        let finalPublished = existing?.published !== undefined ? (Number(existing.published) === 1 || existing.published === true || existing.published === "1" ? 1 : 0) : 1;
        let finalVisibility = existing?.visibility === "published" ? "public" : (existing?.visibility || (finalPublished === 1 ? "public" : "private"));

        // Publication state is managed only by POST /api/apps/status.
        // A metadata edit or APK release upload must never unpublish an existing
        // listing because of a stale/missing `published` field in its payload.
        const isInitialCreation =
          !existing ||
          Boolean(
            isUnownedStub &&
            (!existing.description || existing.description === "") &&
            (!existing.shortDescription || existing.shortDescription === "")
          );

        if (isInitialCreation) {
          const canPublishLive = hasUserPermission(actorAuth.profile, "apps.publish");
          if (!canPublishLive) {
            finalStatus = "unpublished";
            finalPublished = 0;
            finalVisibility = "private";
          } else if (appData.status && typeof appData.status === "string" && ["published", "unpublished", "suspended"].includes(appData.status.toLowerCase())) {
            finalStatus = appData.status.toLowerCase();
            if (finalStatus === "published") {
              finalPublished = 1;
              finalVisibility = "public";
            } else if (finalStatus === "unpublished" || finalStatus === "suspended") {
              finalPublished = 0;
              finalVisibility = "private";
            }
          } else if (appData.published !== undefined && appData.published !== null) {
            const incPub = appData.published === 1 || appData.published === "1" || appData.published === true;
            finalPublished = incPub ? 1 : 0;
            if (!incPub && finalStatus === "published") {
              finalStatus = "unpublished";
              finalVisibility = "private";
            } else if (incPub && (finalStatus === "unpublished" || finalStatus === "suspended")) {
              finalStatus = "published";
              finalVisibility = "public";
            }
          }
        }

        const normalizeStringArrayJson = (incomingVal: any, fallbackVal: any): string => {
          if (Array.isArray(incomingVal)) return JSON.stringify(incomingVal);
          if (typeof incomingVal === "string" && incomingVal.trim().startsWith("[")) {
            try {
              const parsed = JSON.parse(incomingVal);
              if (Array.isArray(parsed)) return JSON.stringify(parsed);
            } catch {}
          }
          if (Array.isArray(fallbackVal)) return JSON.stringify(fallbackVal);
          return "[]";
        };

        // Execute D1 upsert + deleted_apps cleanup atomically (with self-healing column/table migration retry if needed)
        const runAppUpsert = async () => {
          const upsertStmt = env.DB.prepare(`
            INSERT INTO apps (
              id, name, slug, package_name, version, version_code, short_description, description,
              full_description, long_description, icon, icon_url, promo_banner, feature_graphic,
              screenshots, key_features, release_items, permissions_required, data_safety,
              developer, verified_developer, developer_email, contact_email, website_link,
              privacy_policy, terms_conditions, apk_object_key, apk_storage_path, apk_url,
              apk_file_size, file_size_bytes, apk_sha256, apk_mime_type, storage_type, apk_source,
              last_updated, updated_at, created_at, initial_release_date, downloads_count,
              average_rating, reviews_count, price, price_currency, is_free, is_featured,
              published, status, visibility, category, pricing, creator_id, uploaded_by, owner_id, min_android, target_android
            ) VALUES (
              ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            )
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              slug = excluded.slug,
              package_name = excluded.package_name,
              version = excluded.version,
              version_code = excluded.version_code,
              short_description = excluded.short_description,
              description = excluded.description,
              full_description = excluded.full_description,
              long_description = excluded.long_description,
              icon = excluded.icon,
              icon_url = excluded.icon_url,
              promo_banner = excluded.promo_banner,
              feature_graphic = excluded.feature_graphic,
              screenshots = excluded.screenshots,
              key_features = excluded.key_features,
              release_items = excluded.release_items,
              permissions_required = excluded.permissions_required,
              data_safety = excluded.data_safety,
              developer = excluded.developer,
              verified_developer = excluded.verified_developer,
              developer_email = excluded.developer_email,
              contact_email = excluded.contact_email,
              website_link = excluded.website_link,
              privacy_policy = excluded.privacy_policy,
              terms_conditions = excluded.terms_conditions,
              apk_object_key = excluded.apk_object_key,
              apk_storage_path = excluded.apk_storage_path,
              apk_url = excluded.apk_url,
              apk_file_size = excluded.apk_file_size,
              file_size_bytes = excluded.file_size_bytes,
              apk_sha256 = excluded.apk_sha256,
              apk_mime_type = excluded.apk_mime_type,
              storage_type = excluded.storage_type,
              apk_source = excluded.apk_source,
              last_updated = excluded.last_updated,
              updated_at = excluded.updated_at,
              initial_release_date = excluded.initial_release_date,
              downloads_count = excluded.downloads_count,
              average_rating = excluded.average_rating,
              reviews_count = excluded.reviews_count,
              price = excluded.price,
              price_currency = excluded.price_currency,
              is_free = excluded.is_free,
              is_featured = excluded.is_featured,
              published = excluded.published,
              status = excluded.status,
              visibility = excluded.visibility,
              category = excluded.category,
              pricing = excluded.pricing,
              creator_id = excluded.creator_id,
              uploaded_by = excluded.uploaded_by,
              owner_id = excluded.owner_id,
              min_android = excluded.min_android,
              target_android = excluded.target_android
          `).bind(
            cleanId,
            appData.name || existing?.name || cleanId,
            appData.slug || existing?.slug || cleanId,
            appData.packageName || appData.package_name || existing?.packageName || "",
            finalVersion,
            finalVersionCode,
            appData.shortDescription || appData.short_description || existing?.shortDescription || "",
            appData.description || existing?.description || "",
            appData.fullDescription || appData.description || existing?.fullDescription || "",
            appData.longDescription || appData.description || existing?.longDescription || "",
            appData.icon || appData.iconUrl || existing?.icon || "",
            appData.iconUrl || appData.icon || existing?.iconUrl || "",
            appData.promoBanner || appData.promo_banner || existing?.promoBanner || "",
            appData.featureGraphic || appData.feature_graphic || existing?.featureGraphic || "",
            normalizeStringArrayJson(appData.screenshots, existing?.screenshots),
            normalizeStringArrayJson(appData.keyFeatures, existing?.keyFeatures),
            JSON.stringify(mergedReleases),
            normalizeStringArrayJson(appData.permissionsRequired, existing?.permissionsRequired),
            normalizeStringArrayJson(appData.dataSafety, existing?.dataSafety),
            appData.developer || existing?.developer || "Tonygists Developer",
            appData.verifiedDeveloper ? 1 : (existing?.verifiedDeveloper ? 1 : 0),
            appData.developerEmail || appData.developer_email || existing?.developerEmail || "",
            appData.contactEmail || appData.contact_email || existing?.contactEmail || "",
            appData.websiteLink || appData.website_link || existing?.websiteLink || "",
            appData.privacyPolicy || appData.privacy_policy || existing?.privacyPolicy || "",
            appData.termsConditions || appData.terms_conditions || existing?.termsConditions || "",
            finalApkObjectKey,
            finalApkStoragePath,
            finalApkUrl,
            finalApkSize,
            finalFileSizeBytes,
            appData.apkSha256 || existing?.apkSha256 || "",
            appData.apkMimeType || "application/vnd.android.package-archive",
            appData.storageType || "r2",
            appData.apkSource || "r2",
            finalLastUpdated,
            finalUpdatedAt,
            existing?.createdAt || appData.createdAt || nowIso,
            existing?.initialReleaseDate || appData.initialReleaseDate || finalLastUpdated,
            Number(appData.downloadsCount ?? existing?.downloadsCount ?? 0),
            Number(appData.averageRating ?? existing?.averageRating ?? 5.0),
            Number(appData.reviewsCount ?? existing?.reviewsCount ?? 0),
            Number(appData.price ?? existing?.price ?? 0.0),
            appData.priceCurrency || existing?.priceCurrency || "USD",
            appData.isFree !== false ? 1 : 0,
            appData.isFeatured ? 1 : 0,
            finalPublished,
            finalStatus,
            finalVisibility,
            appData.category || existing?.category || "Utilities",
            appData.pricing || (appData.isFree === false ? "paid" : "free"),
            existing?.creatorId || appData.creatorId || actorAuth.uid || "",
            appData.uploadedBy || existing?.uploadedBy || actorAuth.email || actorAuth.uid || "",
            existing?.ownerId || appData.ownerId || actorAuth.uid || "",
            String(appData.minAndroid || appData.min_android || "").trim() || String(existing?.minAndroid || existing?.min_android || "").trim() || "Android 8.0 (Oreo)",
            String(appData.targetAndroid || appData.target_android || "").trim() || String(existing?.targetAndroid || existing?.target_android || "").trim() || "Android 14 (U)"
          );

          const clearDeletedStmt = env.DB.prepare("DELETE FROM deleted_apps WHERE id = ?").bind(cleanId);
          if (typeof (env.DB as any).batch === "function") {
            await (env.DB as any).batch([upsertStmt, clearDeletedStmt]);
          } else {
            await upsertStmt.run();
            await clearDeletedStmt.run().catch(() => {});
          }
        };

        const committedRow = {
          id: cleanId,
          name: appData.name || existing?.name || cleanId,
          slug: appData.slug || existing?.slug || cleanId,
          package_name: appData.packageName || appData.package_name || existing?.packageName || "",
          version: finalVersion,
          version_code: finalVersionCode,
          short_description: appData.shortDescription || appData.short_description || existing?.shortDescription || "",
          description: appData.description || existing?.description || "",
          full_description: appData.fullDescription || appData.description || existing?.fullDescription || "",
          long_description: appData.longDescription || appData.description || existing?.longDescription || "",
          icon: appData.icon || appData.iconUrl || existing?.icon || "",
          icon_url: appData.iconUrl || appData.icon || existing?.iconUrl || "",
          promo_banner: appData.promoBanner || appData.promo_banner || existing?.promoBanner || "",
          feature_graphic: appData.featureGraphic || appData.feature_graphic || existing?.featureGraphic || "",
          screenshots: normalizeStringArrayJson(appData.screenshots, existing?.screenshots),
          key_features: normalizeStringArrayJson(appData.keyFeatures, existing?.keyFeatures),
          release_items: JSON.stringify(mergedReleases),
          permissions_required: normalizeStringArrayJson(appData.permissionsRequired, existing?.permissionsRequired),
          data_safety: normalizeStringArrayJson(appData.dataSafety, existing?.dataSafety),
          developer: appData.developer || existing?.developer || "Tonygists Developer",
          verified_developer: appData.verifiedDeveloper ? 1 : (existing?.verifiedDeveloper ? 1 : 0),
          developer_email: appData.developerEmail || appData.developer_email || existing?.developerEmail || "",
          contact_email: appData.contactEmail || appData.contact_email || existing?.contactEmail || "",
          website_link: appData.websiteLink || appData.website_link || existing?.websiteLink || "",
          privacy_policy: appData.privacyPolicy || appData.privacy_policy || existing?.privacyPolicy || "",
          terms_conditions: appData.termsConditions || appData.terms_conditions || existing?.termsConditions || "",
          apk_object_key: finalApkObjectKey,
          apk_storage_path: finalApkStoragePath,
          apk_url: finalApkUrl,
          apk_file_size: finalApkSize,
          file_size_bytes: finalFileSizeBytes,
          apk_sha256: appData.apkSha256 || existing?.apkSha256 || "",
          apk_mime_type: appData.apkMimeType || "application/vnd.android.package-archive",
          storage_type: appData.storageType || "r2",
          apk_source: appData.apkSource || "r2",
          last_updated: finalLastUpdated,
          updated_at: finalUpdatedAt,
          created_at: existing?.createdAt || appData.createdAt || nowIso,
          initial_release_date: existing?.initialReleaseDate || appData.initialReleaseDate || finalLastUpdated,
          downloads_count: Number(appData.downloadsCount ?? existing?.downloadsCount ?? 0),
          average_rating: Number(appData.averageRating ?? existing?.averageRating ?? 5.0),
          reviews_count: Number(appData.reviewsCount ?? existing?.reviewsCount ?? 0),
          price: Number(appData.price ?? existing?.price ?? 0.0),
          price_currency: appData.priceCurrency || existing?.priceCurrency || "USD",
          is_free: appData.isFree !== false ? 1 : 0,
          is_featured: appData.isFeatured ? 1 : 0,
          published: finalPublished,
          status: finalStatus,
          visibility: finalVisibility,
          category: appData.category || existing?.category || "Utilities",
          pricing: appData.pricing || (appData.isFree === false ? "paid" : "free"),
          creator_id: existing?.creatorId || appData.creatorId || actorAuth.uid || "",
          uploaded_by: appData.uploadedBy || existing?.uploadedBy || actorAuth.email || actorAuth.uid || "",
          owner_id: existing?.ownerId || appData.ownerId || actorAuth.uid || "",
          min_android: String(appData.minAndroid || appData.min_android || "").trim() || String(existing?.minAndroid || existing?.min_android || "").trim() || "Android 8.0 (Oreo)",
          target_android: String(appData.targetAndroid || appData.target_android || "").trim() || String(existing?.targetAndroid || existing?.target_android || "").trim() || "Android 14 (U)",
        };

        // Compute surgical changed-column diff for updates (skips no-op saves completely!)
        const isExistingUpdate = Boolean(existingRow && existingRow.status !== "deleted");
        const diff = isExistingUpdate
          ? diffAppColumnsForUpdate(existingRow, committedRow)
          : { changedColumns: Object.keys(committedRow), values: Object.values(committedRow), isNoOp: false };

        if (isExistingUpdate && diff.isNoOp && !appData.forceUpdateLastUpdated) {
          const unchangedApp = formatAppRow(existingRow);
          const noOpPayload = {
            success: true,
            verifiedInD1: true,
            verifiedInR2: true,
            noOp: true,
            skippedWrite: true,
            changedFields: [],
            secondaryWarnings: [],
            idempotencyKey: effectiveIdempKey,
            message: "No changes detected; existing app record preserved without extra database writes.",
            app: unchangedApp,
            quotaMetrics: {
              d1Queries: publishQueries,
              rowsRead: publishRowsRead,
              rowsWritten: publishRowsWritten,
              ...getD1UsageSnapshot(),
            },
          };
          recordIdempotentPublishResult(effectiveIdempKey, noOpPayload, 200, idempTtlMs);
          return { status: 200, payload: noOpPayload };
        }

        // Build audit log statement so app write + deleted_apps cleanup + audit log execute ATOMICALLY in 1 D1 batch
        const auditId = `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const auditStmt = env.DB.prepare(`
          INSERT INTO publishing_audit_logs (
            id, action, app_id, package_name, app_name,
            previous_version, new_version, previous_version_code, new_version_code,
            actor_id, r2_apk_key, r2_apk_size, r2_upload_result,
            d1_database_result, metadata_backup_result, cache_invalidation_result,
            publication_status, created_at, error_details
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          auditId,
          isInitialCreation ? "create" : "update",
          cleanId,
          committedRow.package_name || "",
          committedRow.name || cleanId,
          existing?.version || "",
          committedRow.version || "",
          existing?.versionCode !== undefined ? Number(existing.versionCode) : null,
          Number(committedRow.version_code || 1),
          actorAuth.email || committedRow.uploaded_by || actorAuth.uid || "admin",
          committedRow.apk_object_key || "",
          Number(committedRow.file_size_bytes || 0),
          committedRow.apk_object_key ? "success" : "none",
          "success",
          "pending_r2",
          "success",
          committedRow.status || "published",
          nowIso,
          ""
        );

        const runAtomicPublishWrite = async () => {
          const stmts: any[] = [];
          if (isExistingUpdate && !diff.isNoOp) {
            const setClause = diff.changedColumns.map((c) => `${c} = ?`).join(", ");
            stmts.push(
              env.DB.prepare(`UPDATE apps SET ${setClause} WHERE id = ?`).bind(...diff.values, cleanId)
            );
          } else {
            stmts.push(
              env.DB.prepare(`
                INSERT INTO apps (
                  id, name, slug, package_name, version, version_code, short_description, description,
                  full_description, long_description, icon, icon_url, promo_banner, feature_graphic,
                  screenshots, key_features, release_items, permissions_required, data_safety,
                  developer, verified_developer, developer_email, contact_email, website_link,
                  privacy_policy, terms_conditions, apk_object_key, apk_storage_path, apk_url,
                  apk_file_size, file_size_bytes, apk_sha256, apk_mime_type, storage_type, apk_source,
                  last_updated, updated_at, created_at, initial_release_date, downloads_count,
                  average_rating, reviews_count, price, price_currency, is_free, is_featured,
                  published, status, visibility, category, pricing, creator_id, uploaded_by, owner_id, min_android, target_android
                ) VALUES (
                  ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                  ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
                )
                ON CONFLICT(id) DO UPDATE SET
                  name = excluded.name,
                  slug = excluded.slug,
                  package_name = excluded.package_name,
                  version = excluded.version,
                  version_code = excluded.version_code,
                  short_description = excluded.short_description,
                  description = excluded.description,
                  full_description = excluded.full_description,
                  long_description = excluded.long_description,
                  icon = excluded.icon,
                  icon_url = excluded.icon_url,
                  promo_banner = excluded.promo_banner,
                  feature_graphic = excluded.feature_graphic,
                  screenshots = excluded.screenshots,
                  key_features = excluded.key_features,
                  release_items = excluded.release_items,
                  permissions_required = excluded.permissions_required,
                  data_safety = excluded.data_safety,
                  developer = excluded.developer,
                  verified_developer = excluded.verified_developer,
                  developer_email = excluded.developer_email,
                  contact_email = excluded.contact_email,
                  website_link = excluded.website_link,
                  privacy_policy = excluded.privacy_policy,
                  terms_conditions = excluded.terms_conditions,
                  apk_object_key = excluded.apk_object_key,
                  apk_storage_path = excluded.apk_storage_path,
                  apk_url = excluded.apk_url,
                  apk_file_size = excluded.apk_file_size,
                  file_size_bytes = excluded.file_size_bytes,
                  apk_sha256 = excluded.apk_sha256,
                  apk_mime_type = excluded.apk_mime_type,
                  storage_type = excluded.storage_type,
                  apk_source = excluded.apk_source,
                  last_updated = excluded.last_updated,
                  updated_at = excluded.updated_at,
                  initial_release_date = excluded.initial_release_date,
                  downloads_count = excluded.downloads_count,
                  average_rating = excluded.average_rating,
                  reviews_count = excluded.reviews_count,
                  price = excluded.price,
                  price_currency = excluded.price_currency,
                  is_free = excluded.is_free,
                  is_featured = excluded.is_featured,
                  published = excluded.published,
                  status = excluded.status,
                  visibility = excluded.visibility,
                  category = excluded.category,
                  pricing = excluded.pricing,
                  creator_id = excluded.creator_id,
                  uploaded_by = excluded.uploaded_by,
                  owner_id = excluded.owner_id,
                  min_android = excluded.min_android,
                  target_android = excluded.target_android
              `).bind(
                committedRow.id, committedRow.name, committedRow.slug, committedRow.package_name,
                committedRow.version, committedRow.version_code, committedRow.short_description, committedRow.description,
                committedRow.full_description, committedRow.long_description, committedRow.icon, committedRow.icon_url,
                committedRow.promo_banner, committedRow.feature_graphic, committedRow.screenshots, committedRow.key_features,
                committedRow.release_items, committedRow.permissions_required, committedRow.data_safety, committedRow.developer,
                committedRow.verified_developer, committedRow.developer_email, committedRow.contact_email, committedRow.website_link,
                committedRow.privacy_policy, committedRow.terms_conditions, committedRow.apk_object_key, committedRow.apk_storage_path,
                committedRow.apk_url, committedRow.apk_file_size, committedRow.file_size_bytes, committedRow.apk_sha256,
                committedRow.apk_mime_type, committedRow.storage_type, committedRow.apk_source, committedRow.last_updated,
                committedRow.updated_at, committedRow.created_at, committedRow.initial_release_date, committedRow.downloads_count,
                committedRow.average_rating, committedRow.reviews_count, committedRow.price, committedRow.price_currency,
                committedRow.is_free, committedRow.is_featured, committedRow.published, committedRow.status,
                committedRow.visibility, committedRow.category, committedRow.pricing, committedRow.creator_id,
                committedRow.uploaded_by, committedRow.owner_id, committedRow.min_android, committedRow.target_android
              )
            );
            stmts.push(env.DB.prepare("DELETE FROM deleted_apps WHERE id = ?").bind(cleanId));
          }
          stmts.push(auditStmt);

          if (typeof (env.DB as any).batch === "function") {
            const results = await (env.DB as any).batch(stmts);
            if (Array.isArray(results)) {
              for (const r of results) trackMeta(r);
            } else {
              trackMeta({ meta: { rows_read: 0, rows_written: stmts.length } });
            }
          } else {
            for (const s of stmts) {
              const r = await s.run();
              trackMeta(r);
            }
          }
        };

        try {
          await runAtomicPublishWrite();
        } catch (dbErr: any) {
          const msg = dbErr?.message || String(dbErr);
          if (isD1QuotaError(dbErr)) {
            return preserveDraftAndRespondQuota(dbErr, actorAuth.email || actorAuth.uid);
          }
          if (/no such column|no such table/i.test(msg)) {
            await ensureWorkerDatabaseReady(env, true);
            try {
              await runAtomicPublishWrite();
            } catch (retryErr: any) {
              if (isD1QuotaError(retryErr)) {
                return preserveDraftAndRespondQuota(retryErr, actorAuth.email || actorAuth.uid);
              }
              console.error("[D1 Save Retry Error in worker.ts]", retryErr);
              return {
                status: 500,
                payload: {
                  success: false,
                  verifiedInD1: false,
                  message: `Cloudflare D1 write rejected after schema check: ${retryErr?.message || String(retryErr)}.`,
                  error: retryErr?.message || String(retryErr),
                },
              };
            }
          } else {
            console.error("[D1 Save Error in worker.ts]", dbErr);
            return {
              status: 500,
              payload: {
                success: false,
                verifiedInD1: false,
                message: `Cloudflare D1 write rejected: ${msg}.`,
                error: msg,
              },
            };
          }
        }

        const updatedApp = formatAppRow(committedRow);

        // Secondary operations in R2 (0 D1 reads/writes)
        const secondaryWarnings: string[] = [];
        let r2BackupOk = true;
        try {
          const bucket = getR2Bucket(env);
          const metaKey = `appstore/apps/${cleanId}/metadata.json`;
          await bucket.put(metaKey, JSON.stringify(updatedApp, null, 2), {
            httpMetadata: { contentType: "application/json" },
          });
          await updateWorkerR2Catalog(env, updatedApp);
        } catch (secErr: any) {
          r2BackupOk = false;
          secondaryWarnings.push(`R2 metadata/catalog sync warning: ${secErr?.message || String(secErr)}`);
        }

        // Invalidate list/ownership caches and immediately warm single-app cache (0 D1 reads on next view!)
        invalidateAppOwnershipCache(cleanId);
        invalidateWorkerSeoCache(request.url, [cleanId, updatedApp.slug, slugifyAppName(updatedApp.name)], ctx);
        const isPublicApp =
          !["deleted", "unpublished", "suspended", "draft"].includes(String(updatedApp.status || "").toLowerCase()) &&
          updatedApp.published !== false &&
          updatedApp.published !== 0 &&
          updatedApp.visibility !== "private" &&
          updatedApp.visibility !== "draft";
        if (isPublicApp) {
          const singleKey = buildPublicCacheKey(url.origin, `/api/apps/${encodeURIComponent(cleanId)}`);
          writeJsonToMultiLayerCache(singleKey, updatedApp, headers, 300, ctx);
        }

        const usageSnap = getD1UsageSnapshot();
        const successPayload = {
          success: true,
          verifiedInD1: true,
          verifiedInR2: r2BackupOk,
          noOp: false,
          skippedWrite: false,
          updateMode: isExistingUpdate ? "partial_diff_update" : "atomic_insert",
          changedFields: diff.changedColumns,
          idempotencyKey: effectiveIdempKey,
          secondaryWarnings,
          message: "App saved to Cloudflare D1 authoritative database.",
          app: updatedApp,
          quotaMetrics: {
            d1Queries: publishQueries,
            rowsRead: publishRowsRead,
            rowsWritten: publishRowsWritten,
            ...usageSnap,
          },
        };
        recordIdempotentPublishResult(effectiveIdempKey, successPayload, 200, idempTtlMs);
        return { status: 200, payload: successPayload };
        };

        const publishResult = await trackInflightPublish(effectiveIdempKey, executePublish());
        const usageAfter = getD1UsageSnapshot();
        return Response.json(publishResult.payload, {
          status: publishResult.status,
          headers: {
            ...headers,
            "Cache-Control": "no-store, no-cache, must-revalidate",
            ...(publishResult.status === 503 ? { "Retry-After": "300", "X-D1-Quota-Exhausted": "true" } : {}),
            ...(usageAfter.softWarningActive ? { "X-D1-Quota-Warning": "true" } : {}),
          },
        });
      }

      // 4B. UPDATE APP STATUS: POST /api/apps/status
      if (path === "/api/apps/status" && method === "POST") {
        const permAuth = await requireWorkerPermission(request, env, "apps.publish");
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const body: any = await request.json().catch(() => ({}));
        const appId = String(body.appId || body.id || "").trim().toLowerCase();
        const rawStatus = String(body.status || "").trim().toLowerCase();

        if (!appId) {
          return Response.json({ success: false, message: "Missing appId." }, { status: 400, headers });
        }

        if (!["published", "unpublished", "suspended"].includes(rawStatus)) {
          return Response.json({ 
            success: false, 
            message: `Invalid status: "${rawStatus}". Must be "published", "unpublished", or "suspended".` 
          }, { status: 400, headers });
        }

        const nowIso = new Date().toISOString();
        const serverFormattedDate = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
        
        let publishedVal = 0;
        let visibilityVal = "private";
        if (rawStatus === "published") {
          publishedVal = 1;
          visibilityVal = "public";
        }

        await env.DB.prepare(`
          UPDATE apps 
          SET status = ?,
              published = ?,
              visibility = ?,
              updated_at = ?,
              last_updated = ?
          WHERE id = ? OR LOWER(id) = ? OR slug = ?
        `).bind(rawStatus, publishedVal, visibilityVal, nowIso, serverFormattedDate, appId, appId, appId).run();

        // Update R2 metadata backup
        try {
          const bucket = getR2Bucket(env);
          const metaKey = `appstore/apps/${appId}/metadata.json`;
          const metaObj = await bucket.get(metaKey);
          if (metaObj) {
            const meta = (await metaObj.json().catch(() => ({}))) as any;
            meta.status = rawStatus;
            meta.published = publishedVal === 1;
            meta.visibility = visibilityVal;
            meta.updatedAt = nowIso;
            meta.lastUpdated = serverFormattedDate;
            await bucket.put(metaKey, JSON.stringify(meta, null, 2), {
              httpMetadata: { contentType: "application/json" }
            });
          }
        } catch (_) {}

        invalidateWorkerSeoCache(request.url, [appId], ctx);

        return Response.json({
          success: true,
          appId,
          status: rawStatus,
          published: publishedVal === 1,
          visibility: visibilityVal,
          message: `Application status updated to "${rawStatus}".`
        }, { headers });
      }

      // 5. DELETE APP: POST /api/apps/delete
      if (path === "/api/apps/delete" && method === "POST") {
        const permAuth = await requireWorkerPermission(request, env, "apps.delete");
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const body: any = await request.json().catch(() => ({}));
        const appId = String(body.appId || body.id || "").trim().toLowerCase();
        if (!appId) {
          return Response.json({ success: false, message: "Missing appId." }, { status: 400, headers });
        }

        const isPermanent = body.permanent === true;
        const now = new Date().toISOString();

        if (isPermanent) {
          const result = await performWorkerPermanentAppDelete(env as any, appId, {
            uid: permAuth.uid,
            email: permAuth.email,
          });
          invalidateAppOwnershipCache(appId);
          invalidateWorkerSeoCache(request.url, [appId], ctx);
          return Response.json(result, { status: result.status, headers });
        } else {
          await env.DB.prepare(`
            INSERT INTO deleted_apps (id, deleted_at, deleted_by)
            VALUES (?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET deleted_at = excluded.deleted_at
          `).bind(appId, now, permAuth.uid || body.deletedBy || "admin").run();

          await env.DB.prepare(
            "UPDATE apps SET status = 'deleted', published = 0, updated_at = ? WHERE id = ? OR LOWER(id) = ?"
          ).bind(now, appId, appId).run();

          invalidateAppOwnershipCache(appId);
          invalidateWorkerSeoCache(request.url, [appId], ctx);
          return Response.json({
            success: true,
            message: `App ${appId} marked as deleted in D1 database.`
          }, { headers });
        }
      }

      // 6. RESTORE DELETED APP: POST /api/admin/apps/restore
      if (path === "/api/admin/apps/restore" && method === "POST") {
        const permAuth = await requireWorkerPermission(request, env, ["apps.delete", "apps.publish"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const body: any = await request.json().catch(() => ({}));
        const appId = String(body.appId || body.id || "").trim().toLowerCase();
        if (!appId) {
          return Response.json({ success: false, message: "Missing appId." }, { status: 400, headers });
        }

        await env.DB.prepare("DELETE FROM deleted_apps WHERE id = ?").bind(appId).run();
        await env.DB.prepare(
          "UPDATE apps SET status = 'published', published = 1, updated_at = ? WHERE id = ?"
        ).bind(new Date().toISOString(), appId).run();

        invalidateWorkerSeoCache(request.url, [appId], ctx);
        return Response.json({
          success: true,
          message: `App ${appId} restored successfully.`
        }, { headers });
      }

      // 7. GET DELETED APPS: GET /api/admin/apps/deleted
      if (path === "/api/admin/apps/deleted" && method === "GET") {
        const permAuth = await requireWorkerPermission(request, env, ["apps.delete", "apps.publish", "apps.edit_all"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const { results } = await env.DB.prepare(
          "SELECT * FROM apps WHERE status = 'deleted' OR id IN (SELECT id FROM deleted_apps)"
        ).all();

        return Response.json({
          success: true,
          apps: (results || []).map(formatAppRow)
        }, { headers });
      }

      // 8. ZERO-EGRESS DIRECT APK DOWNLOAD: GET/HEAD /api/apps/:id/download
      if ((method === "GET" || method === "HEAD") && path.match(/^\/api\/apps\/[^\/]+\/download$/)) {
        const rawAppId = decodeURIComponent(path.split("/")[3]);
        const cleanId = rawAppId.trim().toLowerCase();
        const noStoreHeaders = {
          ...headers,
          "Cache-Control": "no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0",
          "Pragma": "no-cache",
          "Expires": "0",
        };
        const row: any = await env.DB.prepare(
          "SELECT * FROM apps WHERE id = ? OR LOWER(id) = ? OR slug = ? OR package_name = ? LIMIT 1"
        ).bind(rawAppId, cleanId, rawAppId, rawAppId).first();

        const inDeletedTable = row
          ? await env.DB.prepare("SELECT 1 FROM deleted_apps WHERE LOWER(id) = LOWER(?) LIMIT 1").bind(row.id).first().catch(() => null)
          : null;

        if (!row || row.status === "deleted" || inDeletedTable) {
          return new Response("Application not found or has been deleted.", { status: 404, headers: noStoreHeaders });
        }

        const isRestricted =
          row.status === "unpublished" ||
          row.status === "suspended" ||
          row.status === "draft" ||
          row.published === 0 ||
          row.published === "0" ||
          row.visibility === "private" ||
          row.visibility === "draft";

        if (isRestricted) {
          let allowed = false;
          if ((request.headers.get("authorization") || "").trim()) {
            const authRes = await verifyWorkerUser(request, env);
            if (authRes.ok) {
              allowed =
                hasUserPermission(authRes.profile, "apps.edit_all") ||
                hasUserPermission(authRes.profile, "apps.publish") ||
                (hasUserPermission(authRes.profile, "apps.edit_own") && isAppOwnedByUser(row, authRes.uid, authRes.email));
            }
          }
          if (!allowed) {
            return new Response("This application is currently unpublished or suspended and not available for download.", { status: 403, headers: noStoreHeaders });
          }
        }

        const requestedVersion = (url.searchParams.get("version") || "").trim();
        let resolvedKey = row.apk_object_key || row.apk_storage_path;
        let resolvedVersionName = row.version || "1.0";
        if (requestedVersion) {
          const releases = parseJsonField<any[]>(row.release_items, []);
          const matchedRel = releases.find(
            (r) =>
              String(r?.versionName || "") === requestedVersion ||
              String(r?.versionCode || "") === requestedVersion
          );
          if (!matchedRel) {
            return new Response("Requested application version was not found.", { status: 404, headers: noStoreHeaders });
          }
          resolvedKey = matchedRel.apkObjectKey || matchedRel.apkStoragePath || resolvedKey;
          resolvedVersionName = matchedRel.versionName || requestedVersion;
        }

        const objectKey = cleanR2Key(resolvedKey);
        if (!objectKey) {
          ctx.waitUntil(
            env.DB.prepare("UPDATE apps SET failed_downloads_count = COALESCE(failed_downloads_count, 0) + 1 WHERE id = ?").bind(row.id).run().catch(() => {})
          );
          return new Response("APK file binary has not been published to R2.", { status: 404, headers: noStoreHeaders });
        }

        // Verify binary actually exists in R2 before redirecting/counting
        const bucket = getR2Bucket(env);
        const headObj = await bucket.head(objectKey).catch(() => null);
        if (!headObj) {
          ctx.waitUntil(
            env.DB.prepare("UPDATE apps SET failed_downloads_count = COALESCE(failed_downloads_count, 0) + 1 WHERE id = ?").bind(row.id).run().catch(() => {})
          );
          return new Response(`APK file (${objectKey}) is no longer present in R2 storage.`, { status: 404, headers: noStoreHeaders });
        }

        const visitor = extractTrustedRequestMetadata({
          headers: request.headers,
          cf: (request as any).cf || null,
        });
        const sessionId = url.searchParams.get("sessionId") || `dl_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

        // Record verified R2 binary redirect/delivery start on GET requests (honestly marked 'started', not fake 'completed')
        if (method === "GET") {
          const isStreamCompleted = url.searchParams.get("stream") === "true";
          ctx.waitUntil((async () => {
            try {
              const adapter = createD1MonitoringAdapter(env.DB);
              const { deduplicated } = await recordDownloadActivity({
                db: adapter,
                env: env as any,
                app: {
                  id: row.id,
                  name: row.name || row.id,
                  category: row.category || "Unavailable",
                  packageName: row.package_name || "",
                  version: resolvedVersionName,
                },
                visitor,
                stage: isStreamCompleted ? "started" : "started",
                downloadType: "internal_r2",
                sessionId,
                fileSizeBytes: Number(headObj.size || 0),
                sendEmail: true,
              });
              if (!deduplicated) {
                await env.DB.prepare(`
                  UPDATE apps
                  SET downloads_count = COALESCE(downloads_count, 0) + 1,
                      download_requests_count = COALESCE(download_requests_count, 0) + 1
                  WHERE id = ?
                `).bind(row.id).run().catch(() => {});
                try {
                  const updatedDownloadsCount = Number(row.downloads_count || 0) + 1;
                  const metaKey = `appstore/apps/${row.id}/metadata.json`;
                  const existingMetaObj = await bucket.get(metaKey);
                  let meta: any = {};
                  if (existingMetaObj) {
                    meta = await existingMetaObj.json().catch(() => ({}));
                  }
                  meta.downloadsCount = updatedDownloadsCount;
                  meta.downloadRequestsCount = Number(row.download_requests_count || 0) + 1;
                  await bucket.put(metaKey, JSON.stringify(meta, null, 2), {
                    httpMetadata: { contentType: "application/json" }
                  });
                } catch (_) {}
              }
            } catch {}
          })());
        }

        const publicBase = env.R2_PUBLIC_URL || "https://download.tonygists.name.ng";
        const directUrl = `${publicBase.replace(/\/$/, "")}/${objectKey}`;

        // Secondary fallback: streaming through worker if explicitly requested
        if (url.searchParams.get("stream") === "true") {
          const object = await bucket.get(objectKey);
          if (!object) {
            return new Response(`APK file not found in R2 bucket (${objectKey}).`, { status: 404, headers: noStoreHeaders });
          }
          const dlHeaders = new Headers(noStoreHeaders);
          dlHeaders.set("Content-Type", "application/vnd.android.package-archive");
          const cleanName = (row.name || row.id).replace(/[^a-zA-Z0-9._-]/g, "_");
          dlHeaders.set("Content-Disposition", `attachment; filename="${cleanName}_v${resolvedVersionName}.apk"`);
          object.writeHttpMetadata(dlHeaders);
          dlHeaders.set("etag", object.httpEtag);
          return new Response(object.body, { headers: dlHeaders });
        }

        // Default & Authoritative: Zero-Egress Direct R2 CDN Delivery via HTTP 302 Redirect
        const redirectHeaders = new Headers(noStoreHeaders);
        redirectHeaders.set("Location", directUrl);
        redirectHeaders.set("Content-Type", "application/vnd.android.package-archive");
        return new Response(null, { status: 302, headers: redirectHeaders });
      }

      // 9. GET DOWNLOAD LINK: GET /api/apps/:id/download-link
      if (method === "GET" && path.match(/^\/api\/apps\/[^\/]+\/download-link$/)) {
        const rawAppId = decodeURIComponent(path.split("/")[3]);
        const cleanId = rawAppId.trim().toLowerCase();
        const noStoreHeaders = {
          ...headers,
          "Cache-Control": "no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0",
          "Pragma": "no-cache",
          "Expires": "0",
        };
        const row: any = await env.DB.prepare(
          "SELECT * FROM apps WHERE id = ? OR LOWER(id) = ? OR slug = ? OR package_name = ? LIMIT 1"
        ).bind(rawAppId, cleanId, rawAppId, rawAppId).first();

        const inDeletedTable = row
          ? await env.DB.prepare("SELECT 1 FROM deleted_apps WHERE LOWER(id) = LOWER(?) LIMIT 1").bind(row.id).first().catch(() => null)
          : null;

        if (!row || row.status === "deleted" || inDeletedTable) {
          return Response.json({ success: false, message: "App not found" }, { status: 404, headers: noStoreHeaders });
        }

        const isRestricted =
          row.status === "unpublished" ||
          row.status === "suspended" ||
          row.status === "draft" ||
          row.published === 0 ||
          row.published === "0" ||
          row.visibility === "private" ||
          row.visibility === "draft";

        if (isRestricted) {
          let allowed = false;
          if ((request.headers.get("authorization") || "").trim()) {
            const authRes = await verifyWorkerUser(request, env);
            if (authRes.ok) {
              allowed =
                hasUserPermission(authRes.profile, "apps.edit_all") ||
                hasUserPermission(authRes.profile, "apps.publish") ||
                (hasUserPermission(authRes.profile, "apps.edit_own") && isAppOwnedByUser(row, authRes.uid, authRes.email));
            }
          }
          if (!allowed) {
            return Response.json({ success: false, message: "This application is currently unpublished or suspended and not available for download." }, { status: 403, headers: noStoreHeaders });
          }
        }

        const requestedVersion = (url.searchParams.get("version") || "").trim();
        let resolvedKey = row.apk_object_key || row.apk_storage_path;
        if (requestedVersion) {
          const releases = parseJsonField<any[]>(row.release_items, []);
          const matchedRel = releases.find(
            (r) =>
              String(r?.versionName || "") === requestedVersion ||
              String(r?.versionCode || "") === requestedVersion
          );
          if (!matchedRel) {
            return Response.json({ success: false, message: "Requested version not found." }, { status: 404, headers: noStoreHeaders });
          }
          resolvedKey = matchedRel.apkObjectKey || matchedRel.apkStoragePath || resolvedKey;
        }

        const objectKey = cleanR2Key(resolvedKey);
        if (!objectKey) {
          return Response.json({ success: false, message: "No APK binary is published for this application." }, { status: 404, headers: noStoreHeaders });
        }

        const bucket = getR2Bucket(env);
        const headObj = await bucket.head(objectKey).catch(() => null);
        if (!headObj) {
          return Response.json({ success: false, message: `APK file (${objectKey}) does not exist in R2 storage.` }, { status: 404, headers: noStoreHeaders });
        }

        const publicBase = env.R2_PUBLIC_URL || "https://download.tonygists.name.ng";
        const downloadUrl = `${publicBase.replace(/\/$/, "")}/${objectKey}`;
        return Response.json({ success: true, downloadUrl, objectKey }, { headers: noStoreHeaders });
      }

      // 10. TRACK DOWNLOAD COUNT: POST /api/apps/:id/track-download
      if (method === "POST" && path.match(/^\/api\/apps\/[^\/]+\/track-download$/)) {
        const rawAppId = decodeURIComponent(path.split("/")[3]);
        const cleanId = rawAppId.trim().toLowerCase();
        const row: any = await env.DB.prepare(
          "SELECT * FROM apps WHERE id = ? OR LOWER(id) = ? OR slug = ? OR package_name = ? LIMIT 1"
        ).bind(rawAppId, cleanId, rawAppId, rawAppId).first();

        const inDeletedTable = row
          ? await env.DB.prepare("SELECT 1 FROM deleted_apps WHERE LOWER(id) = LOWER(?) LIMIT 1").bind(row.id).first().catch(() => null)
          : null;

        if (!row || row.status === "deleted" || inDeletedTable) {
          return Response.json({ success: false, message: "Application not found." }, { status: 404, headers });
        }

        let body: any = {};
        try {
          body = await request.json();
        } catch {}

        const visitor = extractTrustedRequestMetadata({
          headers: request.headers,
          cf: (request as any).cf || null,
          fallbackReferrer: body.referrer || "",
        });

        // Spam/abuse rate limiting per IP
        if (!checkSlidingRateLimit(`dl_track_${visitor.ipAddress}`, 40, 60_000)) {
          return Response.json(
            { success: false, message: "Too many download requests. Please wait a moment and try again." },
            { status: 429, headers }
          );
        }

        // Resolve optional signed-in user identity securely if Authorization header is supplied
        let authedUserId = "";
        let authedUserEmail = "";
        if ((request.headers.get("authorization") || "").trim()) {
          const authRes = await verifyWorkerUser(request, env).catch(() => null);
          if (authRes?.ok) {
            authedUserId = authRes.uid || "";
            authedUserEmail = authRes.email || "";
          }
        }

        const rawStage = String(body.eventStage || body.stage || body.status || "clicked").trim().toLowerCase();
        const isExternal = body.isExternal === true || body.downloadType === "external_link";
        const stage: DownloadEventStage =
          rawStage === "completed" && body.verifiedCompletion === true
            ? "completed"
            : rawStage === "failed"
            ? "failed"
            : rawStage === "started"
            ? "started"
            : rawStage === "link_opened" || isExternal
            ? "link_opened"
            : "clicked";

        const downloadType: "internal_r2" | "external_link" | "local" = isExternal
          ? "external_link"
          : "internal_r2";

        const sessionId = String(body.sessionId || "").trim() || `dl_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        const adapter = createD1MonitoringAdapter(env.DB);
        const recResult = await recordDownloadActivity({
          db: adapter,
          env: env as any,
          app: {
            id: row.id,
            name: row.name || row.id,
            category: row.category || "Unavailable",
            packageName: row.package_name || "",
            version: body.version || row.version || "1.0",
          },
          visitor,
          stage,
          downloadType,
          sessionId,
          userId: authedUserId,
          userEmail: authedUserEmail,
          errorMessage: body.errorMessage ? String(body.errorMessage).slice(0, 300) : undefined,
          sendEmail: true,
        });

        // Update app counters accurately: clicks increment download_requests_count; only verified completed increments completed
        if (!recResult.deduplicated) {
          if (stage === "failed") {
            await env.DB.prepare(
              "UPDATE apps SET failed_downloads_count = COALESCE(failed_downloads_count, 0) + 1 WHERE id = ?"
            ).bind(row.id).run().catch(() => {});
          } else {
            await env.DB.prepare(`
              UPDATE apps
              SET downloads_count = COALESCE(downloads_count, 0) + 1,
                  download_requests_count = COALESCE(download_requests_count, 0) + 1
              WHERE id = ?
            `).bind(row.id).run().catch(() => {});
          }
        }

        const updated: any = await env.DB.prepare("SELECT downloads_count, download_requests_count, failed_downloads_count FROM apps WHERE id = ?").bind(row.id).first();
        const finalDownloadsCount = updated ? Number(updated.downloads_count) : Number(row.downloads_count || 0);
        const finalRequestsCount = updated ? Number(updated.download_requests_count) : Number(row.download_requests_count || 0);

        const resHeaders = new Headers(headers);
        resHeaders.set("Cache-Control", "no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0");
        resHeaders.set("Pragma", "no-cache");
        resHeaders.set("Expires", "0");

        return Response.json({
          success: true,
          deduplicated: recResult.deduplicated,
          activityId: recResult.activity.id,
          appId: row.id,
          downloadsCount: finalDownloadsCount,
          downloadRequestsCount: finalRequestsCount,
          status: stage,
          eventStage: stage,
          emailStatus: recResult.emailResult?.status || recResult.activity.emailStatus,
        }, { headers: resHeaders });
      }

      // 10B. GET APP DOWNLOAD STATS: GET /api/apps/:id/download-stats
      if (method === "GET" && path.match(/^\/api\/apps\/[^\/]+\/download-stats$/)) {
        const rawAppId = decodeURIComponent(path.split("/")[3]);
        const cleanId = rawAppId.trim().toLowerCase();
        const row: any = await env.DB.prepare(
          "SELECT id, name, downloads_count, download_requests_count, failed_downloads_count FROM apps WHERE id = ? OR LOWER(id) = ? OR slug = ? OR package_name = ? LIMIT 1"
        ).bind(rawAppId, cleanId, rawAppId, rawAppId).first();

        if (!row) {
          return Response.json({ success: false, message: "App not found." }, { status: 404, headers });
        }

        const resHeaders = new Headers(headers);
        resHeaders.set("Cache-Control", "no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0");
        return Response.json({
          success: true,
          appId: row.id,
          name: row.name,
          downloadsCount: Number(row.downloads_count || 0),
          downloadRequestsCount: Number(row.download_requests_count || row.downloads_count || 0),
          completedDownloadsCount: Number(row.downloads_count || 0),
          failedDownloadsCount: Number(row.failed_downloads_count || 0)
        }, { headers: resHeaders });
      }

      // 10C. DOWNLOADS SUMMARY & TELEMETRY: GET /api/analytics/downloads/summary
      if (method === "GET" && path === "/api/analytics/downloads/summary") {
        const permAuth = await requireWorkerPermission(request, env, ["analytics.view_all", "analytics.view_own"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const range = resolveLagosDateRange(
          url.searchParams.get("timeRange") || "all",
          url.searchParams.get("startDate"),
          url.searchParams.get("endDate")
        );
        if (range.error) {
          return Response.json({ success: false, message: range.error }, { status: 400, headers });
        }

        const canViewAll = hasUserPermission(permAuth.profile, "analytics.view_all");
        const appsListAll: any = await env.DB.prepare(`
          SELECT id, name, package_name, version, downloads_count, download_requests_count, failed_downloads_count,
                 creator_id, owner_id, uploaded_by, developer_email, contact_email
          FROM apps
          WHERE status IS NULL OR status != 'deleted'
          ORDER BY downloads_count DESC
        `).all();
        const visibleApps = canViewAll
          ? (appsListAll?.results || [])
          : (appsListAll?.results || []).filter((a: any) => isAppOwnedByUser(a, permAuth.uid, permAuth.email));
        const visibleIds = visibleApps.map((a: any) => String(a.id));

        let rawDownloadRows: any[] = [];
        if (canViewAll) {
          rawDownloadRows = (await env.DB.prepare(`
            SELECT id, app_id, app_name, package_name, version, ip_address, country, status, created_at, completed_at
            FROM downloads
            WHERE created_at IS NOT NULL
            ORDER BY created_at DESC
            LIMIT 2000
          `).all()).results || [];
        } else if (visibleIds.length > 0) {
          const ph = visibleIds.map(() => "?").join(",");
          rawDownloadRows = (await env.DB.prepare(`
            SELECT id, app_id, app_name, package_name, version, ip_address, country, status, created_at, completed_at
            FROM downloads WHERE app_id IN (${ph}) AND created_at IS NOT NULL
            ORDER BY created_at DESC LIMIT 2000
          `).bind(...visibleIds).all()).results || [];
        }

        const periodDownloads = rawDownloadRows.filter((r: any) => {
          const ms = Date.parse(String(r.created_at || ""));
          return Number.isFinite(ms) && ms >= range.startMs && ms < range.endMs;
        });

        const byDayMap = new Map<string, number>();
        const byMonthMap = new Map<string, number>();
        const perAppPeriodMap = new Map<string, number>();

        for (const dl of periodDownloads) {
          const ms = Date.parse(String(dl.created_at || ""));
          const lagosDay = getLagosDateString(ms);
          const lagosMonth = lagosDay.slice(0, 7);
          byDayMap.set(lagosDay, (byDayMap.get(lagosDay) || 0) + 1);
          byMonthMap.set(lagosMonth, (byMonthMap.get(lagosMonth) || 0) + 1);
          const aid = String(dl.app_id || "").toLowerCase();
          perAppPeriodMap.set(aid, (perAppPeriodMap.get(aid) || 0) + 1);
        }

        const totalFailedAll = visibleApps.reduce((acc: number, a: any) => acc + Number(a.failed_downloads_count || 0), 0);
        const totalCompletedAll = visibleApps.reduce((acc: number, a: any) => acc + Number(a.downloads_count || 0), 0);
        const totalRequestsAll = visibleApps.reduce((acc: number, a: any) => acc + Number(a.download_requests_count || 0), 0);

        const totalCompleted = range.timeRange === "all"
          ? Math.max(totalCompletedAll, periodDownloads.length)
          : periodDownloads.length;
        const totalRequests = range.timeRange === "all"
          ? Math.max(totalRequestsAll, totalCompleted)
          : periodDownloads.length;
        const totalFailed = range.timeRange === "all" ? totalFailedAll : 0;

        const scopedApps = visibleApps.map((a: any) => ({
          ...a,
          downloads_count:
            range.timeRange === "all"
              ? Number(a.downloads_count || 0)
              : perAppPeriodMap.get(String(a.id).toLowerCase()) || 0,
        }));

        const dailyResults = Array.from(byDayMap.entries())
          .sort((a, b) => b[0].localeCompare(a[0]))
          .slice(0, 60)
          .map(([date, count]) => ({ date, count }));
        const monthlyResults = Array.from(byMonthMap.entries())
          .sort((a, b) => b[0].localeCompare(a[0]))
          .slice(0, 12)
          .map(([month, count]) => ({ month, count }));

        const resHeaders = new Headers(headers);
        resHeaders.set("Cache-Control", "no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0");

        return Response.json({
          success: true,
          scope: canViewAll ? "all" : "own",
          timeRange: range.timeRange,
          periodLabel: range.label,
          timezone: `${LAGOS_TIMEZONE} (WAT, UTC+1)`,
          totalCompleted,
          totalRequests,
          totalFailed,
          apps: scopedApps,
          recentDownloads: periodDownloads.slice(0, 100),
          byDay: dailyResults,
          byMonth: monthlyResults
        }, { headers: resHeaders });
      }

      // 11. REQUEST DIRECT R2 UPLOAD SESSION: POST /api/admin/r2/request-upload
      if (path === "/api/admin/r2/request-upload" && method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const { appId, fileType, fileName, versionCode, slotIndex, screenshotId, fileSize, mimeType } = body;
        if (!appId || !fileName) {
          return Response.json({ success: false, message: "Missing required appId or fileName." }, { status: 400, headers });
        }
        const permAuth = await requireWorkerPermission(request, env, ["apps.upload_apk", "apps.create", "apps.edit_own", "apps.edit_all"], { appId });
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }

        const cleanAppId = String(appId).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-");
        const cleanFileName = String(fileName).replace(/[^a-zA-Z0-9._-]/g, "_");
        const ext = cleanFileName.includes(".") ? cleanFileName.split(".").pop()!.toLowerCase() : (fileType === "apk" ? "apk" : "png");
        const cleanExt = ext.replace(/[^a-z0-9]/g, "") || (fileType === "apk" ? "apk" : "png");

        let objectKey = "";
        switch (fileType) {
          case "icon":
            objectKey = `apps/${cleanAppId}/icon.${cleanExt}`;
            break;
          case "screenshot": {
            const sId = slotIndex !== undefined ? slotIndex : (screenshotId || 1);
            objectKey = `apps/${cleanAppId}/screenshots/screenshot_${sId}.${cleanExt}`;
            break;
          }
          case "banner":
            objectKey = `apps/${cleanAppId}/banner.${cleanExt}`;
            break;
          case "feature":
            objectKey = `apps/${cleanAppId}/feature.${cleanExt}`;
            break;
          case "apk":
          default: {
            const vCode = String(versionCode || 1).replace(/[^a-zA-Z0-9._-]/g, "_");
            const uniqueSuffix = crypto.randomUUID().slice(0, 8);
            const baseName = (cleanFileName.endsWith(".apk") ? cleanFileName.slice(0, -4) : cleanFileName).replace(/[^a-zA-Z0-9._-]/g, "_") || "app";
            objectKey = `apps/${cleanAppId}/releases/${vCode}/${uniqueSuffix}/${baseName}.apk`;
            break;
          }
        }

        const publicBase = env.R2_PUBLIC_URL || "https://download.tonygists.name.ng";
        const publicUrl = `${publicBase.replace(/\/$/, "")}/${objectKey}`;
        const numericSize = Number(fileSize || 0);
        const MULTIPART_THRESHOLD = 25 * 1024 * 1024;
        const CHUNK_SIZE = 8 * 1024 * 1024;

        if (numericSize > MULTIPART_THRESHOLD) {
          const bucket = getR2Bucket(env);
          const resolvedMime = mimeType || (fileType === "apk" ? "application/vnd.android.package-archive" : "application/octet-stream");
          const mpu = await bucket.createMultipartUpload(objectKey, {
            httpMetadata: {
              contentType: resolvedMime,
              cacheControl: objectKey.toLowerCase().endsWith(".apk")
                ? "public, max-age=3600, must-revalidate"
                : "public, max-age=31536000, immutable"
            }
          });
          return Response.json({
            success: true,
            isMultipart: true,
            key: objectKey,
            uploadId: mpu.uploadId,
            chunkSize: CHUNK_SIZE,
            publicUrl,
            message: "Native Cloudflare R2 multipart upload initiated."
          }, { headers });
        }

        return Response.json({
          success: true,
          isMultipart: false,
          key: objectKey,
          url: `/api/admin/r2/upload?key=${encodeURIComponent(objectKey)}`,
          publicUrl,
          message: "Canonical R2 upload target generated successfully."
        }, { headers });
      }

      // 11B. DIRECT R2 BINARY STREAM UPLOAD: PUT/POST /api/admin/r2/upload
      if (path === "/api/admin/r2/upload" && (method === "PUT" || method === "POST")) {
        const targetKey = cleanR2Key(url.searchParams.get("key") || "");
        if (!targetKey) {
          return Response.json({ success: false, message: "Missing target key parameter." }, { status: 400, headers });
        }
        const keyAppId = extractAppIdFromR2Key(targetKey);
        const permAuth = await requireWorkerPermission(request, env, ["apps.upload_apk", "apps.create", "apps.edit_own", "apps.edit_all"], { appId: keyAppId });
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const rawContentType = request.headers.get("Content-Type") || "application/octet-stream";
        let resolvedMime = rawContentType;
        let bodyBytes: ArrayBuffer;

        if (rawContentType.toLowerCase().includes("multipart/form-data")) {
          const form = await request.formData();
          const fileEntry = form.get("file") || form.get("apk");
          if (!fileEntry || typeof fileEntry === "string") {
            return Response.json({ success: false, message: "Multipart upload contained no file field." }, { status: 400, headers });
          }
          bodyBytes = await fileEntry.arrayBuffer();
          resolvedMime = (fileEntry as File).type || (targetKey.endsWith(".apk") ? "application/vnd.android.package-archive" : "application/octet-stream");
        } else {
          bodyBytes = await request.arrayBuffer();
        }

        const bucket = getR2Bucket(env);
        await bucket.put(targetKey, bodyBytes, {
          httpMetadata: {
            contentType: resolvedMime,
            cacheControl: targetKey.toLowerCase().endsWith(".apk")
              ? "public, max-age=3600, must-revalidate"
              : "public, max-age=31536000, immutable"
          }
        });

        const publicBase = env.R2_PUBLIC_URL || "https://download.tonygists.name.ng";
        const publicUrl = `${publicBase.replace(/\/$/, "")}/${targetKey}`;

        return Response.json({
          success: true,
          key: targetKey,
          url: publicUrl,
          publicUrl,
          size: bodyBytes.byteLength,
          message: "File stored permanently in Cloudflare R2."
        }, { headers });
      }

      // 11C. NATIVE R2 MULTIPART ROUTES: part-url, part, complete, abort
      if (path === "/api/admin/r2/multipart/part-url" && method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const cleanKey = cleanR2Key(body.key || "");
        const permAuth = await requireWorkerPermission(request, env, ["apps.upload_apk", "apps.create", "apps.edit_own", "apps.edit_all"], { appId: extractAppIdFromR2Key(cleanKey) });
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const uploadId = String(body.uploadId || "");
        const partNumber = Number(body.partNumber || 1);
        if (!cleanKey || !uploadId || partNumber < 1) {
          return Response.json({ success: false, message: "Missing key, uploadId, or partNumber." }, { status: 400, headers });
        }
        return Response.json({
          success: true,
          partNumber,
          url: `/api/admin/r2/multipart/part?key=${encodeURIComponent(cleanKey)}&uploadId=${encodeURIComponent(uploadId)}&partNumber=${partNumber}`
        }, { headers });
      }

      if (path === "/api/admin/r2/multipart/part" && (method === "PUT" || method === "POST")) {
        const cleanKey = cleanR2Key(url.searchParams.get("key") || "");
        const permAuth = await requireWorkerPermission(request, env, ["apps.upload_apk", "apps.create", "apps.edit_own", "apps.edit_all"], { appId: extractAppIdFromR2Key(cleanKey) });
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const uploadId = url.searchParams.get("uploadId") || "";
        const partNumber = Number(url.searchParams.get("partNumber") || 0);
        if (!cleanKey || !uploadId || partNumber < 1) {
          return Response.json({ success: false, message: "Missing key, uploadId, or partNumber." }, { status: 400, headers });
        }
        const bucket = getR2Bucket(env);
        const mpu = bucket.resumeMultipartUpload(cleanKey, uploadId);
        const partBytes = await request.arrayBuffer();
        const uploadedPart = await mpu.uploadPart(partNumber, partBytes);
        return Response.json(
          { success: true, partNumber, etag: uploadedPart.etag },
          { headers: { ...headers, ETag: uploadedPart.etag } }
        );
      }

      if (path === "/api/admin/r2/multipart/abort" && method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const cleanKey = cleanR2Key(body.key || "");
        const permAuth = await requireWorkerPermission(request, env, ["apps.upload_apk", "apps.create", "apps.edit_own", "apps.edit_all"], { appId: extractAppIdFromR2Key(cleanKey) });
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const uploadId = String(body.uploadId || "");
        if (cleanKey && uploadId) {
          const bucket = getR2Bucket(env);
          await bucket.resumeMultipartUpload(cleanKey, uploadId).abort().catch(() => {});
        }
        return Response.json({ success: true }, { headers });
      }

      // Shared helper for finalizing an uploaded R2 object (used by verify-and-save & multipart/complete)
      const finalizeUploadedR2Asset = async (payload: {
        appId: string;
        key: string;
        fileType?: string;
        fileName?: string;
        versionName?: string;
        versionCode?: number;
        sha256?: string;
        slotIndex?: number;
        actorAuth?: { uid?: string; email?: string; profile?: any };
      }) => {
        const { appId: rawAppId, key, fileType, versionName, versionCode, sha256, slotIndex, actorAuth } = payload;
        const appId = String(rawAppId || "").trim().toLowerCase();
        const cleanKey = cleanR2Key(key);
        const bucket = getR2Bucket(env);
        const object = await bucket.head(cleanKey);
        if (!object) {
          return Response.json({
            success: false,
            message: `File verification failed in Cloudflare R2 bucket: object ${cleanKey} does not exist.`
          }, { status: 404, headers });
        }

        const size = object.size;
        const nowServerDate = new Date();
        const serverFormattedDate = nowServerDate.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
        const serverIso = nowServerDate.toISOString();
        const publicBase = env.R2_PUBLIC_URL || "https://download.tonygists.name.ng";
        const publicUrl = `${publicBase.replace(/\/$/, "")}/${cleanKey}`;
        const actualMime = object.httpMetadata?.contentType || (cleanKey.endsWith(".png") ? "image/png" : cleanKey.endsWith(".webp") ? "image/webp" : "image/jpeg");

        const actorUid = actorAuth?.uid || "";
        const actorEmail = actorAuth?.email || actorUid || "";
        const canPublishLive = actorAuth?.profile ? hasUserPermission(actorAuth.profile, "apps.publish") : false;
        const initialStatus = canPublishLive ? "published" : "unpublished";
        const initialPublished = canPublishLive ? 1 : 0;
        const initialVisibility = canPublishLive ? "public" : "private";

        const runStatements = async (stmts: any[]) => {
          if (typeof (env.DB as any).batch === "function" && stmts.length > 1) {
            await (env.DB as any).batch(stmts);
          } else {
            for (const stmt of stmts) {
              await stmt.run();
            }
          }
        };

        const commitAssetToD1 = async () => {
          let existingRow: any = await env.DB.prepare(
            `SELECT id, name, slug, package_name, version, version_code, release_items, apk_sha256,
                    min_android, target_android, screenshots, status, published, visibility
             FROM apps WHERE id = ? OR LOWER(id) = ? LIMIT 1`
          ).bind(appId, appId).first();
          const targetId = existingRow?.id || appId;

          if (fileType === "apk") {
            const vCode = Number(versionCode) > 0 ? Number(versionCode) : 1;
            const vName = versionName || "1.0.0";
            const formattedSize = formatBytes(size);
            const incomingSha = (sha256 || "").trim().toLowerCase();
            const currentSha = (existingRow?.apk_sha256 || "").trim().toLowerCase();
            const isIdenticalRetry = Boolean(incomingSha && currentSha && incomingSha === currentSha);
            const finalVCode = vCode;

            const existingReleases = parseJsonField<any[]>(existingRow?.release_items, []);
            const updatedReleases = [
              {
                id: `v-${finalVCode}-${targetId}-${Date.now()}`,
                appId: targetId,
                versionName: vName,
                versionCode: finalVCode,
                releaseDate: serverFormattedDate,
                apkDownloadUrl: `/api/apps/${targetId}/download`,
                apkStoragePath: cleanKey,
                apkObjectKey: cleanKey,
                apkSize: formattedSize,
                fileSizeBytes: size,
                sha256: sha256 || "",
                whatsNew: isIdenticalRetry
                  ? "• Verified release asset re-upload."
                  : "• Official verified store release."
              },
              ...existingReleases.filter((r: any) => Number(r.versionCode) !== finalVCode)
            ];

            const finalMinAndroid = String((payload as any).minAndroid || (payload as any).min_android || "").trim() || String(existingRow?.min_android || "").trim() || "Android 8.0 (Oreo)";
            const finalTargetAndroid = String((payload as any).targetAndroid || (payload as any).target_android || "").trim() || String(existingRow?.target_android || "").trim() || "Android 14 (U)";

            if (existingRow) {
              await env.DB.prepare(`
                UPDATE apps SET
                  apk_object_key = ?,
                  apk_storage_path = ?,
                  apk_file_size = ?,
                  file_size_bytes = ?,
                  version = ?,
                  version_code = ?,
                  apk_sha256 = ?,
                  release_items = ?,
                  last_updated = ?,
                  updated_at = ?,
                  min_android = ?,
                  target_android = ?
                WHERE id = ?
              `).bind(
                cleanKey, cleanKey, formattedSize, size, vName, finalVCode, sha256 || "",
                JSON.stringify(updatedReleases), serverFormattedDate, serverIso, finalMinAndroid, finalTargetAndroid, targetId
              ).run();
            } else {
              await env.DB.prepare(`
                INSERT INTO apps (
                  id, name, slug, package_name, version, version_code, short_description, description,
                  icon, icon_url, apk_object_key, apk_storage_path, apk_url, apk_file_size, file_size_bytes,
                  apk_sha256, release_items, last_updated, updated_at, created_at, status, published, visibility, category,
                  creator_id, uploaded_by, owner_id, min_android, target_android
                ) VALUES (
                  ?, ?, ?, ?, ?, ?, ?, ?,
                  ?, ?, ?, ?, ?, ?, ?,
                  ?, ?, ?, ?, ?, ?, ?, ?, 'Utilities',
                  ?, ?, ?, ?, ?
                )
                ON CONFLICT(id) DO UPDATE SET
                  apk_object_key = excluded.apk_object_key,
                  apk_storage_path = excluded.apk_storage_path,
                  apk_file_size = excluded.apk_file_size,
                  file_size_bytes = excluded.file_size_bytes,
                  version = excluded.version,
                  version_code = excluded.version_code,
                  apk_sha256 = excluded.apk_sha256,
                  release_items = excluded.release_items,
                  last_updated = excluded.last_updated,
                  updated_at = excluded.updated_at,
                  min_android = excluded.min_android,
                  target_android = excluded.target_android
              `).bind(
                targetId, targetId, targetId, "", vName, finalVCode, "", "",
                "", "", cleanKey, cleanKey, `/api/apps/${targetId}/download`, formattedSize, size,
                sha256 || "", JSON.stringify(updatedReleases), serverFormattedDate, serverIso, serverIso,
                initialStatus, initialPublished, initialVisibility,
                actorUid, actorEmail, actorUid, finalMinAndroid, finalTargetAndroid
              ).run();
            }
          } else if (fileType === "icon") {
            const stmts: any[] = [];
            if (!existingRow) {
              stmts.push(env.DB.prepare(`
                INSERT INTO apps (id, name, slug, created_at, updated_at, status, published, visibility, creator_id, uploaded_by, owner_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO NOTHING
              `).bind(targetId, targetId, targetId, serverIso, serverIso, initialStatus, initialPublished, initialVisibility, actorUid, actorEmail, actorUid));
            }

            const assetId = `${targetId}-icon`;
            stmts.push(env.DB.prepare(`
              INSERT INTO app_assets (id, app_id, asset_type, r2_bucket, r2_key, r2_url, sha256_hash, filename, mime_type, file_size, created_at, updated_at)
              VALUES (?, ?, 'icon', 'tonygists-apps', ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                r2_key = excluded.r2_key,
                r2_url = excluded.r2_url,
                sha256_hash = excluded.sha256_hash,
                file_size = excluded.file_size,
                updated_at = excluded.updated_at
            `).bind(assetId, targetId, cleanKey, publicUrl, sha256 || "", cleanKey.split("/").pop() || "icon.png", actualMime, size, serverIso, serverIso));

            stmts.push(env.DB.prepare(`
              UPDATE apps SET
                icon = ?,
                icon_url = ?,
                updated_at = ?
              WHERE id = ?
            `).bind(publicUrl, publicUrl, serverIso, targetId));

            await runStatements(stmts);
          } else if (fileType === "banner" || fileType === "feature") {
            const stmts: any[] = [];
            if (!existingRow) {
              stmts.push(env.DB.prepare(`
                INSERT INTO apps (id, name, slug, created_at, updated_at, status, published, visibility, creator_id, uploaded_by, owner_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO NOTHING
              `).bind(targetId, targetId, targetId, serverIso, serverIso, initialStatus, initialPublished, initialVisibility, actorUid, actorEmail, actorUid));
            }

            const assetId = `${targetId}-${fileType}`;
            stmts.push(env.DB.prepare(`
              INSERT INTO app_assets (id, app_id, asset_type, r2_bucket, r2_key, r2_url, sha256_hash, filename, mime_type, file_size, created_at, updated_at)
              VALUES (?, ?, ?, 'tonygists-apps', ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                r2_key = excluded.r2_key,
                r2_url = excluded.r2_url,
                sha256_hash = excluded.sha256_hash,
                file_size = excluded.file_size,
                updated_at = excluded.updated_at
            `).bind(assetId, targetId, fileType, cleanKey, publicUrl, sha256 || "", cleanKey.split("/").pop() || "banner.png", actualMime, size, serverIso, serverIso));

            stmts.push(
              fileType === "banner"
                ? env.DB.prepare(`UPDATE apps SET promo_banner = ?, feature_graphic = ?, updated_at = ? WHERE id = ?`).bind(publicUrl, publicUrl, serverIso, targetId)
                : env.DB.prepare(`UPDATE apps SET feature_graphic = ?, updated_at = ? WHERE id = ?`).bind(publicUrl, serverIso, targetId)
            );

            await runStatements(stmts);
          } else if (fileType === "screenshot") {
            const currentScreenshots = parseJsonField<string[]>(existingRow?.screenshots, []);
            const updatedScreenshots = [...currentScreenshots];
            const sIdx = slotIndex !== undefined ? Number(slotIndex) : -1;

            if (sIdx >= 0 && sIdx < updatedScreenshots.length) {
              updatedScreenshots[sIdx] = publicUrl;
            } else if (!updatedScreenshots.includes(publicUrl)) {
              updatedScreenshots.push(publicUrl);
            }

            const slotSuffix = sIdx >= 0 ? `-${sIdx + 1}` : `-${updatedScreenshots.length}`;
            const assetId = `${targetId}-screenshot${slotSuffix}`;
            const stmts: any[] = [];
            if (!existingRow) {
              stmts.push(env.DB.prepare(`
                INSERT INTO apps (id, name, slug, created_at, updated_at, status, published, visibility, creator_id, uploaded_by, owner_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO NOTHING
              `).bind(targetId, targetId, targetId, serverIso, serverIso, initialStatus, initialPublished, initialVisibility, actorUid, actorEmail, actorUid));
            }
            stmts.push(env.DB.prepare(`
              UPDATE apps SET screenshots = ?, updated_at = ? WHERE id = ?
            `).bind(JSON.stringify(updatedScreenshots), serverIso, targetId));
            stmts.push(env.DB.prepare(`
              INSERT INTO app_assets (id, app_id, asset_type, r2_bucket, r2_key, r2_url, sha256_hash, filename, mime_type, file_size, created_at, updated_at)
              VALUES (?, ?, 'screenshot', 'tonygists-apps', ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                r2_key = excluded.r2_key,
                r2_url = excluded.r2_url,
                sha256_hash = excluded.sha256_hash,
                file_size = excluded.file_size,
                updated_at = excluded.updated_at
            `).bind(assetId, targetId, cleanKey, publicUrl, sha256 || "", cleanKey.split("/").pop() || "screenshot.png", actualMime, size, serverIso, serverIso));

            await runStatements(stmts);
          }

          return { existingRow, targetId };
        };

        let existingRow: any = null;
        let targetId = appId;
        try {
          const res = await commitAssetToD1();
          existingRow = res.existingRow;
          targetId = res.targetId;
        } catch (dbErr: any) {
          if (isD1QuotaError(dbErr)) {
            recordD1QuotaError(dbErr);
            return createD1QuotaExceededResponse(headers, dbErr);
          }
          const msg = dbErr?.message || String(dbErr);
          if (/no such table|no such column/i.test(msg)) {
            await ensureWorkerDatabaseReady(env, true);
            const res = await commitAssetToD1();
            existingRow = res.existingRow;
            targetId = res.targetId;
          } else {
            return Response.json({
              success: false,
              message: `Failed to save updated app record to database: ${msg}`,
              error: msg,
            }, { status: 500, headers });
          }
        }

        const row: any = await env.DB.prepare("SELECT * FROM apps WHERE id = ? LIMIT 1").bind(targetId).first();
        if (!row) {
          return Response.json({
            success: false,
            message: `Failed to save updated app record to database: row '${targetId}' missing after commit to Cloudflare D1.`
          }, { status: 500, headers });
        }
        const updatedApp = formatAppRow(row);
        invalidateAppOwnershipCache(targetId);

        const secondaryWarnings: string[] = [];
        try {
          const metaKey = `appstore/apps/${targetId}/metadata.json`;
          await bucket.put(metaKey, JSON.stringify(updatedApp, null, 2), {
            httpMetadata: { contentType: "application/json" }
          });
          // Incremental patch avoids a full `SELECT * FROM apps` table scan per asset upload
          await updateWorkerR2Catalog(env, updatedApp);
        } catch (secErr: any) {
          secondaryWarnings.push(`R2 metadata/catalog sync warning: ${secErr?.message || String(secErr)}`);
        }

        try {
          await recordWorkerPublishingAuditLog(env, {
            action: fileType === "apk" ? "release" : "asset_update",
            appId: targetId,
            packageName: updatedApp?.packageName || "",
            appName: updatedApp?.name || targetId,
            previousVersion: existingRow?.version,
            newVersion: updatedApp?.version,
            previousVersionCode: existingRow?.version_code,
            newVersionCode: updatedApp?.versionCode,
            actorId: actorEmail || "admin",
            r2ApkKey: fileType === "apk" ? cleanKey : updatedApp?.apkObjectKey,
            r2ApkSize: fileType === "apk" ? size : updatedApp?.fileSizeBytes,
            r2UploadResult: "success",
            d1DatabaseResult: "success",
            metadataBackupResult: secondaryWarnings.length === 0 ? "success" : "warning",
            cacheInvalidationResult: "success",
            publicationStatus: updatedApp?.status || "published"
          });
        } catch (auditErr: any) {
          secondaryWarnings.push(`Publishing audit log warning: ${auditErr?.message || String(auditErr)}`);
        }

        invalidateWorkerSeoCache(request.url, [targetId, updatedApp?.slug, slugifyAppName(updatedApp?.name)], ctx);

        return Response.json({
          success: true,
          key: cleanKey,
          url: publicUrl,
          publicUrl,
          size,
          lastUpdated: serverFormattedDate,
          updatedAt: serverIso,
          versionTag: Date.now(),
          secondaryWarnings,
          app: updatedApp,
          message: "Object verified in Cloudflare R2 permanent storage and committed to D1."
        }, {
          headers: {
            ...headers,
            "Cache-Control": "no-store, no-cache, must-revalidate",
          }
        });
      };

      if (path === "/api/admin/r2/multipart/complete" && method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const cleanKey = cleanR2Key(body.key || "");
        const uploadId = String(body.uploadId || "");
        const rawParts: any[] = Array.isArray(body.parts) ? body.parts : [];
        if (!cleanKey || !uploadId || !body.appId) {
          return Response.json({ success: false, message: "Missing key, uploadId, or appId." }, { status: 400, headers });
        }
        const permAuth = await requireWorkerPermission(request, env, ["apps.upload_apk", "apps.create", "apps.edit_own", "apps.edit_all"], { appId: body.appId });
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const normalizedParts = rawParts.map((p: any) => ({
          partNumber: Number(p.PartNumber ?? p.partNumber),
          etag: String(p.ETag ?? p.etag ?? "").replace(/['"]/g, "")
        }));
        const bucket = getR2Bucket(env);
        const mpu = bucket.resumeMultipartUpload(cleanKey, uploadId);
        await mpu.complete(normalizedParts);

        return await finalizeUploadedR2Asset({
          appId: body.appId,
          key: cleanKey,
          fileType: body.fileType,
          fileName: body.fileName,
          versionName: body.versionName,
          versionCode: body.versionCode,
          sha256: body.sha256,
          slotIndex: body.slotIndex,
          actorAuth: permAuth
        });
      }

      // 12. VERIFY AND COMMIT R2 ASSET: POST /api/admin/r2/verify-and-save
      if (path === "/api/admin/r2/verify-and-save" && method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        if (!body.key || !body.appId) {
          return Response.json({ success: false, message: "Missing key or appId." }, { status: 400, headers });
        }
        const permAuth = await requireWorkerPermission(request, env, ["apps.upload_apk", "apps.create", "apps.edit_own", "apps.edit_all"], { appId: body.appId });
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        return await finalizeUploadedR2Asset({ ...body, actorAuth: permAuth });
      }

      // 12B. ATOMIC MEDIA UPLOAD WITH SHA-256 DEDUPLICATION: POST /api/admin/media/upload
      if (path === "/api/admin/media/upload" && method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const { appId, assetType, fileName, fileData, mimeType, sha256, slotIndex } = body;
        if (!appId || !assetType || !fileData) {
          return Response.json({ success: false, message: "Missing required appId, assetType, or fileData." }, { status: 400, headers });
        }
        const permAuth = await requireWorkerPermission(request, env, ["apps.upload_apk", "apps.create", "apps.edit_own", "apps.edit_all"], { appId });
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }

        const cleanAppId = String(appId).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-");
        const cleanType = String(assetType).trim().toLowerCase();

        // 1. Content Hash & Deduplication Check
        let computedSha256 = sha256 || "";
        const binaryString = atob(fileData.replace(/^data:[^;]+;base64,/, ""));
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }

        if (!computedSha256) {
          const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
          computedSha256 = Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, "0")).join("");
        }

        // Check if an identical asset already exists for this app
        const existingAsset: any = await env.DB.prepare(
          "SELECT * FROM app_assets WHERE app_id = ? AND asset_type = ? AND sha256_hash = ? LIMIT 1"
        ).bind(cleanAppId, cleanType, computedSha256).first().catch(() => null);

        if (existingAsset && existingAsset.r2_key) {
          return Response.json({
            success: true,
            deduplicated: true,
            key: existingAsset.r2_key,
            url: existingAsset.r2_url,
            sha256: computedSha256,
            message: "Identical image already stored permanently in R2. Existing canonical asset reused."
          }, { headers });
        }

        // 2. Canonical Object Key
        const cleanFileName = String(fileName || `${cleanType}.png`).replace(/[^a-zA-Z0-9._-]/g, "_");
        const ext = cleanFileName.includes(".") ? cleanFileName.split(".").pop()!.toLowerCase() : "png";
        const cleanExt = ext.replace(/[^a-z0-9]/g, "") || "png";

        let canonicalKey = "";
        switch (cleanType) {
          case "icon":
            canonicalKey = `apps/${cleanAppId}/icon.${cleanExt}`;
            break;
          case "banner":
            canonicalKey = `apps/${cleanAppId}/banner.${cleanExt}`;
            break;
          case "feature":
            canonicalKey = `apps/${cleanAppId}/feature.${cleanExt}`;
            break;
          case "screenshot": {
            const sId = slotIndex !== undefined ? slotIndex : 1;
            canonicalKey = `apps/${cleanAppId}/screenshots/screenshot_${sId}.${cleanExt}`;
            break;
          }
          default:
            canonicalKey = `apps/${cleanAppId}/${cleanType}.${cleanExt}`;
        }

        // 3. Upload to Cloudflare R2
        const bucket = getR2Bucket(env);
        const finalMime = mimeType || (cleanExt === "png" ? "image/png" : cleanExt === "webp" ? "image/webp" : "image/jpeg");
        await bucket.put(canonicalKey, bytes, {
          httpMetadata: {
            contentType: finalMime,
            cacheControl: "public, max-age=31536000, immutable"
          }
        });

        // 4. Verify R2 existence
        const verifyHead = await bucket.head(canonicalKey);
        if (!verifyHead) {
          return Response.json({ success: false, message: "R2 upload verification failed: object not found after put." }, { status: 500, headers });
        }

        const nowIso = new Date().toISOString();
        const publicBase = env.R2_PUBLIC_URL || "https://download.tonygists.name.ng";
        const publicUrl = `${publicBase.replace(/\/$/, "")}/${canonicalKey}`;

        // 5. Ensure parent app row exists before updating media fields
        const canPublishMediaStub = hasUserPermission(permAuth.profile, "apps.publish");
        await env.DB.prepare(`
          INSERT INTO apps (id, name, slug, created_at, updated_at, status, published, visibility, creator_id, uploaded_by, owner_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO NOTHING
        `).bind(
          cleanAppId,
          cleanAppId,
          cleanAppId,
          nowIso,
          nowIso,
          canPublishMediaStub ? "published" : "unpublished",
          canPublishMediaStub ? 1 : 0,
          canPublishMediaStub ? "public" : "private",
          permAuth.uid || "",
          permAuth.email || permAuth.uid || "",
          permAuth.uid || ""
        ).run().catch(() => {});

        // 6. Update app_assets & apps in D1
        const assetId = cleanType === "screenshot" ? `${cleanAppId}-screenshot-${slotIndex || 1}` : `${cleanAppId}-${cleanType}`;
        await env.DB.prepare(`
          INSERT INTO app_assets (id, app_id, asset_type, r2_bucket, r2_key, r2_url, sha256_hash, filename, mime_type, file_size, created_at, updated_at)
          VALUES (?, ?, ?, 'tonygists-apps', ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            r2_key = excluded.r2_key,
            r2_url = excluded.r2_url,
            sha256_hash = excluded.sha256_hash,
            file_size = excluded.file_size,
            updated_at = excluded.updated_at
        `).bind(assetId, cleanAppId, cleanType, canonicalKey, publicUrl, computedSha256, cleanFileName, finalMime, bytes.byteLength, nowIso, nowIso).run().catch(() => {});

        if (cleanType === "icon") {
          await env.DB.prepare("UPDATE apps SET icon = ?, icon_url = ?, updated_at = ? WHERE id = ?").bind(publicUrl, publicUrl, nowIso, cleanAppId).run();
        } else if (cleanType === "banner") {
          await env.DB.prepare("UPDATE apps SET promo_banner = ?, feature_graphic = ?, updated_at = ? WHERE id = ?").bind(publicUrl, publicUrl, nowIso, cleanAppId).run();
        } else if (cleanType === "feature") {
          await env.DB.prepare("UPDATE apps SET feature_graphic = ?, updated_at = ? WHERE id = ?").bind(publicUrl, nowIso, cleanAppId).run();
        } else if (cleanType === "screenshot") {
          const appRow: any = await env.DB.prepare("SELECT screenshots FROM apps WHERE id = ?").bind(cleanAppId).first().catch(() => null);
          const scList = parseJsonField<string[]>(appRow?.screenshots, []);
          const sIdx = slotIndex !== undefined ? Number(slotIndex) : -1;
          if (sIdx >= 0 && sIdx < scList.length) {
            scList[sIdx] = publicUrl;
          } else if (!scList.includes(publicUrl)) {
            scList.push(publicUrl);
          }
          await env.DB.prepare("UPDATE apps SET screenshots = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(scList), nowIso, cleanAppId).run();
        }

        const updatedRow: any = await env.DB.prepare("SELECT * FROM apps WHERE id = ?").bind(cleanAppId).first();
        const updatedApp = formatAppRow(updatedRow);

        return Response.json({
          success: true,
          deduplicated: false,
          key: canonicalKey,
          url: publicUrl,
          publicUrl,
          sha256: computedSha256,
          versionTag: Date.now(),
          app: updatedApp,
          message: "Media asset uploaded and permanently saved in Cloudflare R2."
        }, {
          headers: {
            ...headers,
            "Cache-Control": "no-store, no-cache, must-revalidate",
          }
        });
      }

      // 12C. PUBLISHING AUDIT LOGS: GET /api/admin/publishing/audit-logs
      if (path === "/api/admin/publishing/audit-logs" && method === "GET") {
        const permAuth = await requireWorkerPermission(request, env, "audit_logs.view");
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        try {
          const limit = Number(url.searchParams.get("limit")) || 50;
          const { results } = await env.DB.prepare(`
            SELECT * FROM publishing_audit_logs 
            ORDER BY created_at DESC 
            LIMIT ?
          `).bind(limit).all();

          return Response.json({
            success: true,
            logs: results || [],
            total: (results || []).length
          }, {
            headers: {
              ...headers,
              "Cache-Control": "no-store, no-cache, must-revalidate"
            }
          });
        } catch (err: any) {
          return Response.json({ success: false, message: err?.message || "Failed to fetch publishing audit logs." }, { status: 500, headers });
        }
      }

      // 12D. PUBLISHING DIAGNOSTICS: GET /api/admin/publishing/diagnostics
      if (path === "/api/admin/publishing/diagnostics" && method === "GET") {
        const permAuth = await requireWorkerPermission(request, env, ["ads.diagnostics", "settings.manage", "audit_logs.view"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        try {
          const d1Stats: any = await env.DB.prepare(`
            SELECT 
              count(*) as total_apps,
              sum(CASE WHEN (status = 'published' OR status IS NULL OR status = '') AND (published = 1 OR published = '1' OR published IS NULL) THEN 1 ELSE 0 END) as published_apps,
              sum(CASE WHEN status = 'unpublished' THEN 1 ELSE 0 END) as unpublished_apps,
              sum(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) as suspended_apps
            FROM apps
          `).first();

          const deletedRow: any = await env.DB.prepare("SELECT count(*) as cnt FROM deleted_apps").first().catch(() => ({ cnt: 0 }));
          const deletedAppsCount = Number(deletedRow?.cnt || 0);

          const recentUploadedRes = await env.DB.prepare("SELECT id, name, version, created_at FROM apps ORDER BY created_at DESC LIMIT 5").all().catch(() => ({ results: [] }));
          const recentUpdatedRes = await env.DB.prepare("SELECT id, name, version, updated_at FROM apps ORDER BY updated_at DESC LIMIT 5").all().catch(() => ({ results: [] }));

          const missingApkRes = await env.DB.prepare("SELECT id, name FROM apps WHERE (apk_object_key IS NULL OR apk_object_key = '') AND (status = 'published' OR status IS NULL)").all().catch(() => ({ results: [] }));
          const inconsistentRes = await env.DB.prepare("SELECT id, name FROM apps WHERE (published = 1 AND status = 'unpublished') OR (published = 0 AND status = 'published')").all().catch(() => ({ results: [] }));

          const bucket = getR2Bucket(env);
          let r2Status = "healthy";
          let r2CatalogFound = false;
          let r2CatalogAppsCount = 0;
          try {
            const catObj = await bucket.get("appstore/catalog.json");
            if (catObj) {
              r2CatalogFound = true;
              const catJson: any = await catObj.json().catch(() => null);
              if (catJson && Array.isArray(catJson.apps)) {
                r2CatalogAppsCount = catJson.apps.length;
              }
            }
          } catch (r2Err) {
            r2Status = "warning";
          }

          const auditCountRow: any = await env.DB.prepare("SELECT count(*) as total_audits FROM publishing_audit_logs").first().catch(() => ({ total_audits: 0 }));

          return Response.json({
            success: true,
            diagnostics: {
              database: {
                engine: "Cloudflare D1",
                databaseId: "cad68148-e8f4-414b-b8d8-4734bdd6def0",
                databaseName: "tonygists_db",
                tableName: "apps",
                status: "healthy",
                totalApps: Number(d1Stats?.total_apps || 0),
                publishedApps: Number(d1Stats?.published_apps || 0),
                unpublishedApps: Number(d1Stats?.unpublished_apps || 0),
                suspendedApps: Number(d1Stats?.suspended_apps || 0),
                deletedApps: deletedAppsCount
              },
              storage: {
                engine: "Cloudflare R2",
                bucket: "tonygists-apps",
                publicDomain: env.R2_PUBLIC_URL || "https://download.tonygists.name.ng",
                status: r2Status,
                catalogExists: r2CatalogFound,
                catalogAppsCount: r2CatalogAppsCount
              },
              anomalies: {
                missingR2ApkObjects: missingApkRes?.results || [],
                inconsistentPublicationFields: inconsistentRes?.results || []
              },
              recentActivity: {
                recentlyUploaded: recentUploadedRes?.results || [],
                recentlyUpdated: recentUpdatedRes?.results || []
              },
              auditLogs: {
                totalEvents: Number(auditCountRow?.total_audits || 0),
                status: "active"
              },
              syncHealth: {
                status: "synchronized",
                disappearanceProtection: "active"
              },
              timestamp: new Date().toISOString()
            }
          }, {
            headers: {
              ...headers,
              "Cache-Control": "no-store, no-cache, must-revalidate"
            }
          });
        } catch (diagErr: any) {
          return Response.json({ success: false, message: diagErr?.message || "Diagnostics failed." }, { status: 500, headers });
        }
      }

      // 13. DELETE ASSET FROM R2 & D1: POST /api/admin/apps/:appId/delete-r2-asset
      if (method === "POST" && (path.match(/^\/api\/admin\/apps\/[^\/]+\/delete-r2-asset$/) || path.match(/^\/api\/admin\/apps\/[^\/]+\/delete-apk$/))) {
        const appId = path.split("/")[4];
        const permAuth = await requireWorkerPermission(request, env, ["apps.edit_all", "apps.edit_own", "apps.upload_apk", "apps.delete"], { appId });
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const body: any = await request.json().catch(() => ({}));
        const assetType = String(body.assetType || (path.endsWith("delete-apk") ? "apk" : "")).toLowerCase();
        const rawInput = body.assetKey || body.assetUrl || "";

        let targetKey = cleanR2Key(rawInput);

        // Fetch current app record from D1
        const appRow: any = await env.DB.prepare("SELECT * FROM apps WHERE id = ?").bind(appId).first();
        if (!appRow) {
          return Response.json({ success: false, message: `App "${appId}" not found in D1.` }, { status: 404, headers });
        }

        if (!targetKey && (assetType === "apk" || !assetType)) {
          targetKey = cleanR2Key(appRow.apk_object_key || appRow.apk_storage_path);
        }

        let deletionVerified = true;
        if (targetKey) {
          const bucket = getR2Bucket(env);
          const delRes = await verifyAndDeleteR2Key(bucket, targetKey);
          deletionVerified = delRes.verifiedDeleted;
        }

        const nowIso = new Date().toISOString();

        if (assetType === "apk" || !assetType) {
          // Parse release items and prune references
          const existingReleases = parseJsonField<any[]>(appRow.release_items, []);
          const remainingReleases = existingReleases.filter((r: any) => {
            const relKey = cleanR2Key(r.apkObjectKey || r.apkStoragePath || r.apkDownloadUrl);
            return relKey !== targetKey;
          });

          // If another release is available, promote it; otherwise clear APK fields
          let nextVersion = appRow.version;
          let nextVersionCode = appRow.version_code;
          let nextApkKey = "";
          let nextApkPath = "";
          let nextApkUrl = "";
          let nextApkSize = "";
          let nextFileSizeBytes = 0;
          let nextSha256 = "";
          let nextLastUpdated = appRow.last_updated;

          if (remainingReleases.length > 0) {
            const topRel = remainingReleases[0];
            nextVersion = topRel.versionName || nextVersion;
            nextVersionCode = topRel.versionCode || nextVersionCode;
            nextApkKey = cleanR2Key(topRel.apkObjectKey || topRel.apkStoragePath);
            nextApkPath = nextApkKey;
            nextApkUrl = topRel.apkDownloadUrl || `/api/apps/${appId}/download`;
            nextApkSize = topRel.apkSize || "";
            nextFileSizeBytes = topRel.fileSizeBytes || 0;
            nextSha256 = topRel.sha256 || "";
            nextLastUpdated = topRel.releaseDate || nextLastUpdated;
          }

          await env.DB.prepare(`
            UPDATE apps SET
              apk_object_key = ?,
              apk_storage_path = ?,
              apk_url = ?,
              apk_file_size = ?,
              file_size_bytes = ?,
              apk_sha256 = ?,
              version = ?,
              version_code = ?,
              last_updated = ?,
              release_items = ?,
              storage_type = 'external',
              apk_source = 'external',
              updated_at = ?
            WHERE id = ?
          `).bind(
            nextApkKey, nextApkPath, nextApkUrl, nextApkSize, nextFileSizeBytes, nextSha256,
            nextVersion, nextVersionCode, nextLastUpdated, JSON.stringify(remainingReleases),
            nowIso, appId
          ).run();
        } else if (assetType === "icon") {
          await env.DB.prepare(`
            UPDATE apps SET icon = '', icon_url = '', updated_at = ? WHERE id = ?
          `).bind(nowIso, appId).run();
        } else if (assetType === "banner" || assetType === "promobanner") {
          await env.DB.prepare(`
            UPDATE apps SET promo_banner = '', updated_at = ? WHERE id = ?
          `).bind(nowIso, appId).run();
        } else if (assetType === "featuregraphic") {
          await env.DB.prepare(`
            UPDATE apps SET feature_graphic = '', updated_at = ? WHERE id = ?
          `).bind(nowIso, appId).run();
        } else if (assetType === "screenshot") {
          const screenshots = parseJsonField<string[]>(appRow.screenshots, []);
          const filtered = screenshots.filter(s => cleanR2Key(s) !== targetKey && s !== rawInput);
          await env.DB.prepare(`
            UPDATE apps SET screenshots = ?, updated_at = ? WHERE id = ?
          `).bind(JSON.stringify(filtered), nowIso, appId).run();
        }

        const updatedRow = await env.DB.prepare("SELECT * FROM apps WHERE id = ?").bind(appId).first();
        return Response.json({
          success: true,
          key: targetKey,
          verifiedDeleted: deletionVerified,
          message: `Asset "${targetKey || assetType}" deleted permanently from Cloudflare R2 and D1 authoritative records.`,
          app: formatAppRow(updatedRow)
        }, {
          headers: {
            ...headers,
            "Cache-Control": "no-store, no-cache, must-revalidate",
          }
        });
      }

      // 14. GET APK VERSIONS LIST: GET /api/apk-versions
      if (path === "/api/apk-versions" && method === "GET") {
        const permAuth = await requireWorkerPermission(request, env, ["apps.manage_versions", "apps.manage_releases", "apps.edit_all", "apps.edit_own"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const canSeeAll =
          hasUserPermission(permAuth.profile, "apps.edit_all") ||
          hasUserPermission(permAuth.profile, "apps.publish") ||
          hasUserPermission(permAuth.profile, "apps.delete");

        const { results } = await env.DB.prepare(
          "SELECT id, name, package_name, version, version_code, release_items, apk_object_key, apk_storage_path, apk_file_size, file_size_bytes, apk_sha256, last_updated, creator_id, owner_id, uploaded_by, developer_email, contact_email FROM apps WHERE status != 'deleted' OR status IS NULL"
        ).all();

        const allVersions: any[] = [];
        for (const app of (results || [])) {
          if (!canSeeAll && !isAppOwnedByUser(app, permAuth.uid, permAuth.email)) {
            continue;
          }
          const releases = parseJsonField<any[]>(app.release_items, []);
          if (releases.length > 0) {
            for (const r of releases) {
              allVersions.push({
                ...r,
                appId: app.id,
                appName: app.name,
                packageName: app.package_name,
                apkObjectKey: cleanR2Key(r.apkObjectKey || r.apkStoragePath || app.apk_object_key),
                apkStoragePath: cleanR2Key(r.apkStoragePath || r.apkObjectKey || app.apk_storage_path),
                apkSize: r.apkSize || app.apk_file_size,
                fileSizeBytes: r.fileSizeBytes || app.file_size_bytes,
                sha256: r.sha256 || app.apk_sha256,
              });
            }
          } else if (app.apk_object_key) {
            allVersions.push({
              id: `v-${app.version_code || 1}-${app.id}`,
              appId: app.id,
              appName: app.name,
              packageName: app.package_name,
              versionName: app.version || "1.0.0",
              versionCode: app.version_code || 1,
              releaseDate: app.last_updated || "Recent",
              apkDownloadUrl: `/api/apps/${app.id}/download`,
              apkStoragePath: cleanR2Key(String((app as any).apk_storage_path || (app as any).apk_object_key || "")),
              apkObjectKey: cleanR2Key(String((app as any).apk_object_key || (app as any).apk_storage_path || "")),
              apkSize: app.apk_file_size || "25 MB",
              fileSizeBytes: app.file_size_bytes || 0,
              sha256: app.apk_sha256 || "",
              whatsNew: "• Official production release."
            });
          }
        }

        return Response.json(allVersions, { headers });
      }

      // 15. DELETE APK VERSION: DELETE /api/apk-versions/:id
      if (method === "DELETE" && path.match(/^\/api\/apk-versions\/[^\/]+$/)) {
        const versionId = decodeURIComponent(path.split("/")[3]);

        // Find the app containing this release
        const { results } = await env.DB.prepare("SELECT * FROM apps").all();
        let targetApp: any = null;
        let targetRelease: any = null;

        for (const app of (results || [])) {
          const releases = parseJsonField<any[]>(app.release_items, []);
          const match = releases.find((r: any) => r.id === versionId || String(r.versionCode) === versionId);
          if (match) {
            targetApp = app;
            targetRelease = match;
            break;
          }
          const typedApp = app as any;
          if (versionId === `v-${typedApp.version_code}-${typedApp.id}` || (typedApp.apk_object_key && versionId.includes(String(typedApp.id)))) {
            targetApp = typedApp;
            targetRelease = { apkObjectKey: typedApp.apk_object_key };
            break;
          }
        }

        if (!targetApp) {
          return Response.json({ success: false, message: `Version "${versionId}" not found.` }, { status: 404, headers });
        }

        const permAuth = await requireWorkerPermission(request, env, ["apps.delete", "apps.manage_versions", "apps.edit_all"], { appId: targetApp.id });
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }

        const bucket = getR2Bucket(env);
        const r2Key = cleanR2Key(targetRelease?.apkObjectKey || targetRelease?.apkStoragePath || targetApp.apk_object_key);
        if (r2Key) {
          await verifyAndDeleteR2Key(bucket, r2Key);
        }

        // Update D1 release items
        const existingReleases = parseJsonField<any[]>(targetApp.release_items, []);
        const remaining = existingReleases.filter((r: any) => r.id !== versionId && String(r.versionCode) !== versionId);

        let nextVersion = targetApp.version;
        let nextVersionCode = targetApp.version_code;
        let nextApkKey = "";
        let nextApkPath = "";
        let nextApkUrl = "";
        let nextApkSize = "";
        let nextFileSizeBytes = 0;
        let nextSha256 = "";
        let nextLastUpdated = targetApp.last_updated;

        if (remaining.length > 0) {
          const topRel = remaining[0];
          nextVersion = topRel.versionName || nextVersion;
          nextVersionCode = topRel.versionCode || nextVersionCode;
          nextApkKey = cleanR2Key(topRel.apkObjectKey || topRel.apkStoragePath);
          nextApkPath = nextApkKey;
          nextApkUrl = topRel.apkDownloadUrl || `/api/apps/${targetApp.id}/download`;
          nextApkSize = topRel.apkSize || "";
          nextFileSizeBytes = topRel.fileSizeBytes || 0;
          nextSha256 = topRel.sha256 || "";
          nextLastUpdated = topRel.releaseDate || nextLastUpdated;
        }

        await env.DB.prepare(`
          UPDATE apps SET
            apk_object_key = ?,
            apk_storage_path = ?,
            apk_url = ?,
            apk_file_size = ?,
            file_size_bytes = ?,
            apk_sha256 = ?,
            version = ?,
            version_code = ?,
            last_updated = ?,
            release_items = ?,
            updated_at = ?
          WHERE id = ?
        `).bind(
          nextApkKey, nextApkPath, nextApkUrl, nextApkSize, nextFileSizeBytes, nextSha256,
          nextVersion, nextVersionCode, nextLastUpdated, JSON.stringify(remaining),
          new Date().toISOString(), targetApp.id
        ).run();

        return Response.json({
          success: true,
          message: `Release version "${versionId}" permanently removed from R2 and D1.`,
          key: r2Key
        }, { headers });
      }

      // 16. RESTORE APK VERSION: POST /api/apk-versions/restore
      if (path === "/api/apk-versions/restore" && method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const { versionId, appId } = body;
        if (!appId || !versionId) {
          return Response.json({ success: false, message: "Missing appId or versionId." }, { status: 400, headers });
        }
        const permAuth = await requireWorkerPermission(request, env, ["apps.manage_versions", "apps.manage_releases", "apps.edit_all"], { appId });
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }

        const appRow: any = await env.DB.prepare("SELECT * FROM apps WHERE id = ?").bind(appId).first();
        if (!appRow) {
          return Response.json({ success: false, message: `App "${appId}" not found.` }, { status: 404, headers });
        }

        const releases = parseJsonField<any[]>(appRow.release_items, []);
        const rel = releases.find((r: any) => r.id === versionId || String(r.versionCode) === String(versionId));
        if (!rel) {
          return Response.json({ success: false, message: `Version "${versionId}" not found in app release history.` }, { status: 404, headers });
        }

        const nowIso = new Date().toISOString();
        await env.DB.prepare(`
          UPDATE apps SET
            version = ?,
            version_code = ?,
            apk_object_key = ?,
            apk_storage_path = ?,
            apk_url = ?,
            apk_file_size = ?,
            file_size_bytes = ?,
            apk_sha256 = ?,
            last_updated = ?,
            updated_at = ?
          WHERE id = ?
        `).bind(
          rel.versionName || appRow.version,
          Number(rel.versionCode) || appRow.version_code,
          cleanR2Key(rel.apkObjectKey || rel.apkStoragePath),
          cleanR2Key(rel.apkStoragePath || rel.apkObjectKey),
          rel.apkDownloadUrl || `/api/apps/${appId}/download`,
          rel.apkSize || appRow.apk_file_size,
          Number(rel.fileSizeBytes || 0),
          rel.sha256 || "",
          rel.releaseDate || appRow.last_updated,
          nowIso,
          appId
        ).run();

        return Response.json({ success: true, message: `Version restored successfully.` }, { headers });
      }

      // 17. USERS LIST: GET /api/users
      if (path === "/api/users" && method === "GET") {
        const permAuth = await requireWorkerPermission(request, env, ["users.view", "users.edit", "users.manage_roles", "users.manage_permissions"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const { results } = await env.DB.prepare(
          "SELECT * FROM users WHERE id NOT IN (SELECT id FROM deleted_users) ORDER BY updated_at DESC, created_at DESC"
        ).all().catch(() => ({ results: [] }));

        const formatted = (results || []).map(formatUserProfileRow).filter(Boolean);
        return Response.json({ success: true, users: formatted }, { headers });
      }

      // 18. UPSERT USER: POST /api/users
      if (path === "/api/users" && method === "POST") {
        const callerAuth = await verifyWorkerUser(request, env);
        if (!callerAuth.ok && "status" in callerAuth) {
          return Response.json({ success: false, message: callerAuth.message }, { status: callerAuth.status, headers });
        }
        const body: any = await request.json().catch(() => ({}));
        const uid = String(body.uid || body.id || callerAuth.uid || "").trim();
        const email = String(body.email || callerAuth.email || "").trim().toLowerCase();
        if (!uid || !email) {
          return Response.json({ success: false, message: "Missing uid or email." }, { status: 400, headers });
        }

        const isSelf = callerAuth.uid === uid || (callerAuth.email && callerAuth.email === email);
        if (!isSelf && callerAuth.role !== "super_admin" && !hasUserPermission(callerAuth.profile, "users.edit") && !hasUserPermission(callerAuth.profile, "users.manage_roles")) {
          return Response.json({ success: false, message: "Forbidden: Missing required privilege (users.edit)." }, { status: 403, headers });
        }

        const existingRow: any = await env.DB.prepare(
          "SELECT * FROM users WHERE id = ? OR (email != '' AND LOWER(email) = LOWER(?)) LIMIT 1"
        ).bind(uid, email).first().catch(() => null);

        const defaultRole = isProtectedOwnerEmail(email) ? "super_admin" : "user";
        const authoritativeRole = existingRow
          ? normalizeUserRole(existingRow.role, existingRow.email || email)
          : defaultRole;
        const authoritativePerms = existingRow?.permissions
          ? existingRow.permissions
          : JSON.stringify(syncPermissionsToLegacy(getDefaultPermissionsForRole(authoritativeRole)).permissions);
        const authoritativePrivs = existingRow?.admin_privileges
          ? existingRow.admin_privileges
          : JSON.stringify(syncPermissionsToLegacy(getDefaultPermissionsForRole(authoritativeRole)).adminPrivileges);

        const now = new Date().toISOString();
        const targetId = existingRow?.id || uid;
        const displayName = String(body.displayName || body.display_name || existingRow?.display_name || email.split("@")[0] || "User").trim();
        const photoURL = String(body.photoURL || body.photo_url || existingRow?.photo_url || "");
        const wishlistJson = JSON.stringify(Array.isArray(body.wishlist) ? body.wishlist : (existingRow?.wishlist ? parseJsonField<string[]>(existingRow.wishlist, []) : []));
        const downloadsJson = JSON.stringify(Array.isArray(body.downloads) ? body.downloads : (existingRow?.downloads ? parseJsonField<string[]>(existingRow.downloads, []) : []));
        const purchasesJson = JSON.stringify(Array.isArray(body.purchases) ? body.purchases : (existingRow?.purchases ? parseJsonField<string[]>(existingRow.purchases, []) : []));
        const bio = body.bio !== undefined ? String(body.bio || "") : String(existingRow?.bio || "");
        const website = body.website !== undefined ? String(body.website || "") : String(existingRow?.website || "");
        const developerName = body.developerName !== undefined ? String(body.developerName || "") : String(existingRow?.developer_name || "");

        await env.DB.prepare(`
          INSERT INTO users (
            id, email, role, display_name, photo_url, permissions, admin_privileges,
            wishlist, downloads, purchases, bio, website, developer_name,
            account_status, email_verified, is_premium, last_active, created_at, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            display_name = excluded.display_name,
            photo_url = excluded.photo_url,
            wishlist = excluded.wishlist,
            downloads = excluded.downloads,
            purchases = excluded.purchases,
            bio = excluded.bio,
            website = excluded.website,
            developer_name = excluded.developer_name,
            last_active = excluded.last_active,
            updated_at = excluded.updated_at
        `).bind(
          targetId,
          email,
          authoritativeRole,
          displayName,
          photoURL,
          authoritativePerms,
          authoritativePrivs,
          wishlistJson,
          downloadsJson,
          purchasesJson,
          bio,
          website,
          developerName,
          authoritativeRole === "super_admin" ? 1 : (existingRow?.is_premium ? 1 : 0),
          now,
          existingRow?.created_at || now,
          now
        ).run();

        const savedRow: any = await env.DB.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").bind(targetId).first().catch(() => null);
        invalidateAuthUserCache(targetId, email);
        invalidateAuthUserCache(uid, email);
        const formatted = formatUserProfileRow(savedRow || { id: targetId, email, role: authoritativeRole, display_name: displayName, photo_url: photoURL });
        await syncUserToR2Worker(env, formatted).catch(() => {});
        await rebuildR2UsersIndexWorker(env).catch(() => {});

        return Response.json({ success: true, message: "User profile updated in D1.", user: formatted, profile: formatted }, { headers });
      }

      // 19. DELETE USER: DELETE /api/users/:uid
      if (method === "DELETE" && path.match(/^\/api\/users\/[^\/]+$/)) {
        const permAuth = await requireWorkerPermission(request, env, "users.manage_roles");
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const uid = decodeURIComponent(path.split("/")[3]);
        const targetRow: any = await env.DB.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").bind(uid).first().catch(() => null);
        if (targetRow) {
          const targetRole = normalizeUserRole(targetRow.role, targetRow.email);
          if (isProtectedOwnerEmail(targetRow.email) || (targetRole === "super_admin" && permAuth.role !== "super_admin")) {
            return Response.json({ success: false, message: "Forbidden: Protected super_admin account cannot be deleted." }, { status: 403, headers });
          }
          if (uid === permAuth.uid) {
            return Response.json({ success: false, message: "Forbidden: You cannot delete your own active account." }, { status: 403, headers });
          }
          await env.DB.prepare(
            "INSERT INTO deleted_users (id, email, deleted_at, deleted_by) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET deleted_at = excluded.deleted_at"
          ).bind(uid, String(targetRow.email || ""), new Date().toISOString(), permAuth.uid).run().catch(() => {});
        }
        await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(uid).run();
        invalidateAuthUserCache(uid, targetRow?.email);
        invalidateMfaUserCache(uid, targetRow?.email);
        await deleteUserFromR2Worker(env, uid).catch(() => {});
        await rebuildR2UsersIndexWorker(env).catch(() => {});
        return Response.json({ success: true, message: `User ${uid} deleted.` }, { headers });
      }

      // 19B. GET SINGLE USER: GET /api/users/:uid
      if (method === "GET" && path.match(/^\/api\/users\/[^\/]+$/)) {
        const callerAuth = await verifyWorkerUser(request, env);
        if (!callerAuth.ok && "status" in callerAuth) {
          return Response.json({ success: false, message: callerAuth.message }, { status: callerAuth.status, headers });
        }
        const uid = decodeURIComponent(path.split("/")[3]);
        const row: any = await env.DB.prepare(
          "SELECT * FROM users WHERE id = ? OR LOWER(email) = LOWER(?) LIMIT 1"
        ).bind(uid, uid).first().catch(() => null);

        if (!row) {
          return Response.json({ success: false, message: "User not found" }, { status: 404, headers });
        }

        const profile = formatUserProfileRow(row);
        const isSelf = callerAuth.uid === profile.uid || (callerAuth.email && callerAuth.email === profile.email);
        if (!isSelf && !hasUserPermission(callerAuth.profile, "users.view") && !hasUserPermission(callerAuth.profile, "users.manage_roles") && !hasUserPermission(callerAuth.profile, "users.edit")) {
          return Response.json({ success: false, message: "Forbidden: Missing required privilege (users.view)." }, { status: 403, headers });
        }

        return Response.json(profile, { headers });
      }

      // 19C. AUTH REGISTER: POST /api/auth/register & /api/auth/register-fallback
      if ((path === "/api/auth/register" || path === "/api/auth/register-fallback") && method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const email = String(body.email || "").trim().toLowerCase();
        const password = String(body.password || "").trim();
        const name = String(body.name || body.displayName || "").trim() || email.split("@")[0] || "User";

        if (!email || !password) {
          return Response.json({ success: false, message: "Email and password are required." }, { status: 400, headers });
        }
        if (password.length < 6) {
          return Response.json({ success: false, message: "Password must be at least 6 characters long." }, { status: 400, headers });
        }

        // Check existing user in D1
        const existing: any = await env.DB.prepare("SELECT * FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1").bind(email).first().catch(() => null);
        if (existing) {
          return Response.json({ success: false, message: "This email address is already registered. Please sign in." }, { status: 400, headers });
        }

        const customUid = "user_" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
        const pwdHash = await hashPassword(password);
        const now = new Date().toISOString();
        // Enforce standard "user" role on every registration (protected owner email only stays super_admin)
        const role = isProtectedOwnerEmail(email) ? "super_admin" : "user";
        const synced = syncPermissionsToLegacy(getDefaultPermissionsForRole(role));

        await env.DB.prepare(`
          INSERT INTO users (
            id, email, password_hash, role, display_name, photo_url,
            permissions, admin_privileges, account_status, email_verified,
            is_premium, last_active, created_at, updated_at
          )
          VALUES (?, ?, ?, ?, ?, '', ?, ?, 'active', 1, ?, ?, ?, ?)
        `).bind(
          customUid,
          email,
          pwdHash,
          role,
          name,
          JSON.stringify(synced.permissions),
          JSON.stringify(synced.adminPrivileges),
          role === "super_admin" ? 1 : 0,
          now,
          now,
          now
        ).run();

        const savedRow: any = await env.DB.prepare("SELECT * FROM users WHERE id = ? LIMIT 1").bind(customUid).first().catch(() => null);
        const profile = formatUserProfileRow(savedRow || {
          id: customUid,
          email,
          display_name: name,
          role,
          permissions: JSON.stringify(synced.permissions),
          admin_privileges: JSON.stringify(synced.adminPrivileges),
          created_at: now,
          updated_at: now,
        });

        await syncUserToR2Worker(env, profile).catch(() => {});
        await rebuildR2UsersIndexWorker(env).catch(() => {});

        return Response.json({
          success: true,
          message: "Registered successfully in Cloudflare D1.",
          profile
        }, { headers });
      }

      // 19D. AUTH LOGIN: POST /api/auth/login & /api/auth/login-fallback
      if ((path === "/api/auth/login" || path === "/api/auth/login-fallback") && method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const email = String(body.email || "").trim().toLowerCase();
        const password = String(body.password || "").trim();

        if (!email || !password) {
          return Response.json({ success: false, message: "Email and password are required." }, { status: 400, headers });
        }

        const userRow: any = await env.DB.prepare(
          "SELECT * FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1"
        ).bind(email).first().catch(() => null);

        if (!userRow) {
          return Response.json({ success: false, message: "No account found with this email address." }, { status: 404, headers });
        }

        if (userRow.password_hash) {
          const inputHash = await hashPassword(password);
          if (inputHash !== userRow.password_hash) {
            return Response.json({ success: false, message: "Invalid email or password. Please try again." }, { status: 401, headers });
          }
        } else {
          const newHash = await hashPassword(password);
          await env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(newHash, userRow.id).run().catch(() => {});
        }

        const profile = formatUserProfileRow(userRow);
        if (profile.role !== userRow.role) {
          await env.DB.prepare("UPDATE users SET role = ?, updated_at = ? WHERE id = ?").bind(profile.role, new Date().toISOString(), userRow.id).run().catch(() => {});
          invalidateAuthUserCache(userRow.id, profile.email);
        }

        const mfaAdapter = createWorkerMfaAdapter(env);
        const mfaRow = await mfaAdapter.getTwoFactorByUser(profile.uid, profile.email).catch(() => null);
        if (mfaRow?.enabled) {
          const challengeRes = await handleMfaApiRoute(mfaAdapter, {
            path: "/api/2fa/login/challenge",
            method: "POST",
            body: {},
            isHttps: url.protocol === "https:",
            headers: {
              origin: request.headers.get("Origin"),
              host: request.headers.get("Host") || url.host,
              mfaSessionHeader: request.headers.get("X-MFA-Session"),
              cookieHeader: request.headers.get("Cookie"),
            },
            caller: { uid: profile.uid, email: profile.email, role: profile.role },
          });
          if (challengeRes?.body?.requires2fa) {
            return Response.json({
              success: true,
              requires2fa: true,
              challengeToken: challengeRes.body.challengeToken,
              expiresAt: challengeRes.body.expiresAt,
              recoveryCodesRemaining: challengeRes.body.recoveryCodesRemaining,
              message: "Two-factor authentication verification required.",
              profile: {
                uid: profile.uid,
                email: profile.email,
                displayName: profile.displayName,
              },
            }, { headers });
          }
        }

        return Response.json({
          success: true,
          requires2fa: false,
          message: "Logged in successfully via Cloudflare D1.",
          profile
        }, { headers });
      }

      // 19E. AUTH CURRENT USER: GET /api/auth/me
      if (path === "/api/auth/me" && method === "GET") {
        const authRes = await verifyWorkerUser(request, env, { allowPendingMfa: true });
        if (!authRes.ok) {
          return Response.json({ success: false, user: null }, { headers });
        }

        const mfaAdapter = createWorkerMfaAdapter(env);
        const mfaRow = await mfaAdapter.getTwoFactorByUser(authRes.uid, authRes.email).catch(() => null);
        const proof = await verifyMfaSessionProof(
          mfaAdapter,
          mfaRow,
          {
            mfaSessionHeader: request.headers.get("X-MFA-Session"),
            cookieHeader: request.headers.get("Cookie"),
          },
          {
            uid: authRes.uid,
            email: authRes.email,
            role: authRes.role,
            authTimeSec: authRes.authTimeSec,
            firebaseSecondFactor: authRes.firebaseSecondFactor,
          }
        );

        return Response.json({
          success: true,
          twoFactorEnabled: proof.required,
          mfaRequired: Boolean(proof.required && !proof.verified),
          user: proof.required && !proof.verified
            ? { uid: authRes.uid, email: authRes.email, displayName: authRes.profile?.displayName || "" }
            : authRes.profile
        }, { headers });
      }

      // 20. REVIEWS: GET /api/reviews
      if (path === "/api/reviews" && method === "GET") {
        const appId = url.searchParams.get("appId");
        const reviewsCacheKey = buildPublicCacheKey(url.origin, "/api/reviews", { appId });
        const cached = await readFromMultiLayerCache(reviewsCacheKey, headers, 180);
        if (cached) return cached;

        let sql = "SELECT * FROM reviews";
        const params: any[] = [];
        if (appId) {
          sql += " WHERE app_id = ?";
          params.push(appId);
        }
        sql += " ORDER BY created_at DESC LIMIT 50";

        const stmt = params.length > 0 ? env.DB.prepare(sql).bind(...params) : env.DB.prepare(sql);
        const { results } = await stmt.all();

        return writeJsonToMultiLayerCache(reviewsCacheKey, results || [], headers, 180, ctx);
      }

      // 21. POST REVIEW: POST /api/reviews
      if (path === "/api/reviews" && method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const { appId, userId, userName, rating, comment } = body;
        if (!appId || !comment) {
          return Response.json({ success: false, message: "Missing review fields." }, { status: 400, headers });
        }

        const id = `rev_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const now = new Date().toISOString();
        await env.DB.prepare(`
          INSERT INTO reviews (id, app_id, user_id, user_name, rating, comment, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(id, appId, userId || "anon", userName || "User", Number(rating || 5), comment, now).run();

        // Update reviews count on app
        await env.DB.prepare(`
          UPDATE apps SET reviews_count = (SELECT COUNT(*) FROM reviews WHERE app_id = ?) WHERE id = ?
        `).bind(appId, appId).run();

        invalidateMultiLayerCache(url.origin, ["/api/reviews", "/api/apps"], [`${url.origin}/api/apps/${encodeURIComponent(String(appId))}`], ctx);

        return Response.json({ success: true, id }, { headers });
      }

      // 22. NOTIFICATIONS: GET /api/notifications & /api/db/notifications
      if ((path === "/api/notifications" || path === "/api/db/notifications") && method === "GET") {
        const filterType = (url.searchParams.get("type") || "").trim().toLowerCase();
        const filterApp = (url.searchParams.get("appId") || url.searchParams.get("target_app") || "").trim().toLowerCase();
        const notifsCacheKey = buildPublicCacheKey(url.origin, path, {
          type: filterType || null,
          appId: filterApp || null,
        });
        const cached = await readFromMultiLayerCache(notifsCacheKey, headers, 120);
        if (cached) return cached;

        const { results } = await env.DB.prepare(
          "SELECT * FROM notifications ORDER BY created_at DESC LIMIT 50"
        ).all().catch(() => ({ results: [] }));

        let notifs = (results || []).map((n: any) => {
          const targetApp = String(n.target_app || n.appId || "").trim();
          const normalizedType = n.type || (targetApp ? "app_specific" : "general");
          const readBy = parseJsonField<string[]>(n.read_by, []);
          const archivedBy = parseJsonField<string[]>(n.archived_by, []);
          const deletedBy = parseJsonField<string[]>(n.deleted_by, []);
          return {
            id: n.id,
            title: n.title || "Store Alert",
            message: n.message || n.body || "",
            body: n.body || n.message || "",
            type: normalizedType,
            appId: targetApp || undefined,
            targetApp: targetApp || "",
            target_app: targetApp || "",
            targetUser: n.target_user || "",
            target_user: n.target_user || "",
            readBy,
            read_by: readBy,
            isReadBy: readBy,
            archived_by: archivedBy,
            deleted_by: deletedBy,
            createdAt: n.created_at,
            created_at: n.created_at
          };
        });

        if (filterType === "general") {
          notifs = notifs.filter((n: any) => !n.target_app);
        } else if (filterType === "app_specific" || filterType === "app") {
          notifs = notifs.filter((n: any) => Boolean(n.target_app));
        }
        if (filterApp) {
          notifs = notifs.filter((n: any) => String(n.target_app || "").toLowerCase() === filterApp);
        }

        return writeJsonToMultiLayerCache(notifsCacheKey, { success: true, data: notifs, notifications: notifs }, headers, 120, ctx);
      }

      // 22B. NOTIFICATION NETWORK STATUS: GET /api/notifications/status
      if (path === "/api/notifications/status" && method === "GET") {
        const countNotifs: any = await env.DB.prepare("SELECT COUNT(*) as cnt FROM notifications").first().catch(() => ({ cnt: 0 }));
        const countTokens: any = await env.DB.prepare("SELECT COUNT(*) as cnt FROM fcm_tokens").first().catch(() => ({ cnt: 0 }));
        const broadcastsCount = Number(countNotifs?.cnt || 0);
        const registeredTokens = Number(countTokens?.cnt || 0);
        const vapidKey = String((env as any).VITE_FIREBASE_VAPID_KEY || (env as any).FIREBASE_VAPID_KEY || "").trim();
        return Response.json({
          success: true,
          d1Ready: true,
          broadcastsCount,
          notificationsCount: broadcastsCount,
          registeredDevicesCount: registeredTokens,
          registeredTokens,
          fcmConfigured: Boolean(env.FIREBASE_SERVICE_ACCOUNT_JSON),
          vapidKey: vapidKey || undefined,
        }, { headers: { ...headers, "Cache-Control": "no-store" } });
      }

      // 22C. REGISTER FCM PUSH TOKEN: POST /api/notifications/register-token
      if (path === "/api/notifications/register-token" && method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const token = String(body.token || "").trim();
        if (!token) {
          return Response.json({ success: false, message: "Missing FCM token." }, { status: 400, headers });
        }
        const now = new Date().toISOString();
        await env.DB.prepare(`
          INSERT INTO fcm_tokens (token, user_id, platform, user_agent, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(token) DO UPDATE SET
            user_id = COALESCE(NULLIF(excluded.user_id, ''), fcm_tokens.user_id),
            platform = excluded.platform,
            user_agent = excluded.user_agent,
            updated_at = excluded.updated_at
        `).bind(
          token,
          String(body.userId || ""),
          String(body.platform || "web"),
          String(request.headers.get("user-agent") || "").slice(0, 250),
          now,
          now
        ).run();
        return Response.json({ success: true, message: "Push token registered." }, { headers });
      }

      // 22D. MARK NOTIFICATION READ: POST /api/notifications/read
      if (path === "/api/notifications/read" && method === "POST") {
        const body: any = await request.json().catch(() => ({}));
        const readerId = String(body.readerId || body.userId || "").trim();
        const notificationId = String(body.notificationId || body.id || "").trim();
        const markAll = body.all === true;
        if (!readerId) {
          return Response.json({ success: false, message: "Missing readerId." }, { status: 400, headers });
        }

        if (markAll) {
          const { results } = await env.DB.prepare("SELECT id, read_by FROM notifications").all().catch(() => ({ results: [] }));
          for (const row of results || []) {
            const readList = parseJsonField<string[]>((row as any).read_by, []);
            if (!readList.includes(readerId)) {
              readList.push(readerId);
              await env.DB.prepare("UPDATE notifications SET read_by = ? WHERE id = ?")
                .bind(JSON.stringify(readList), (row as any).id)
                .run();
            }
          }
          return Response.json({ success: true, updatedAll: true }, { headers: { ...headers, "Cache-Control": "no-store" } });
        }

        if (!notificationId) {
          return Response.json({ success: false, message: "Missing notificationId." }, { status: 400, headers });
        }

        const existingRow: any = await env.DB.prepare("SELECT read_by FROM notifications WHERE id = ?").bind(notificationId).first().catch(() => null);
        if (existingRow) {
          const readList = parseJsonField<string[]>(existingRow.read_by, []);
          if (!readList.includes(readerId)) {
            readList.push(readerId);
            await env.DB.prepare("UPDATE notifications SET read_by = ? WHERE id = ?")
              .bind(JSON.stringify(readList), notificationId)
              .run();
          }
        }
        return Response.json({ success: true, id: notificationId }, { headers: { ...headers, "Cache-Control": "no-store" } });
      }

      // 23. POST NOTIFICATION: POST /api/db/notifications/:id & POST /api/notifications
      if (method === "POST" && (path.startsWith("/api/db/notifications/") || path === "/api/notifications")) {
        const permAuth = await requireWorkerPermission(request, env, ["push_notifications.manage", "announcements.manage"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const body: any = await request.json().catch(() => ({}));
        const rawId = path.startsWith("/api/db/notifications/") ? decodeURIComponent(path.split("/")[4] || "") : String(body.id || "");
        const id = rawId.trim() || `notif_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
        const title = String(body.title || "").trim();
        const message = String(body.message || body.body || "").trim();

        if (!title || !message) {
          return Response.json({
            success: false,
            message: "Notification title and message content are required."
          }, { status: 400, headers });
        }

        const targetApp = String(body.appId || body.targetApp || body.target_app || "").trim();
        const targetUser = String(body.targetUser || body.target_user || "").trim();
        const type = String(body.type || (targetApp ? "app_specific" : "general")).trim();
        const now = String(body.createdAt || body.created_at || new Date().toISOString());
        const readBy = JSON.stringify(Array.isArray(body.isReadBy) ? body.isReadBy : (Array.isArray(body.read_by) ? body.read_by : []));

        const upsertNotif = async () => {
          await env.DB.prepare(`
            INSERT INTO notifications (id, title, message, body, type, target_app, target_user, read_by, archived_by, deleted_by, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', ?)
            ON CONFLICT(id) DO UPDATE SET
              title = excluded.title,
              message = excluded.message,
              body = excluded.body,
              type = excluded.type,
              target_app = excluded.target_app,
              target_user = excluded.target_user
          `).bind(id, title, message, message, type, targetApp, targetUser, readBy, now).run();
        };

        try {
          await upsertNotif();
        } catch (dbErr: any) {
          const msg = dbErr?.message || String(dbErr);
          if (/no such column|no such table/i.test(msg)) {
            await ensureWorkerDatabaseReady(env, true);
            await upsertNotif();
          } else {
            return Response.json({
              success: false,
              message: `Failed to save broadcast notification to Cloudflare D1: ${msg}`
            }, { status: 500, headers });
          }
        }

        const savedRow: any = await env.DB.prepare("SELECT * FROM notifications WHERE id = ?").bind(id).first().catch(() => null);
        if (!savedRow) {
          return Response.json({
            success: false,
            message: "Notification save could not be verified in Cloudflare D1."
          }, { status: 500, headers });
        }

        const fcmResult = await dispatchFcmBroadcast(env, {
          id,
          title,
          body: message,
          appId: targetApp,
          type
        });

        const formattedNotif = {
          id: savedRow.id,
          title: savedRow.title,
          message: savedRow.message || savedRow.body,
          body: savedRow.body || savedRow.message,
          type: savedRow.type || type,
          appId: savedRow.target_app || undefined,
          targetApp: savedRow.target_app || "",
          target_app: savedRow.target_app || "",
          targetUser: savedRow.target_user || "",
          readBy: parseJsonField<string[]>(savedRow.read_by, []),
          isReadBy: parseJsonField<string[]>(savedRow.read_by, []),
          createdAt: savedRow.created_at,
          created_at: savedRow.created_at
        };

        invalidateMultiLayerCache(url.origin, ["/api/notifications", "/api/db/notifications"], [], ctx);
        return Response.json({
          success: true,
          id: savedRow.id,
          notification: formattedNotif,
          data: formattedNotif,
          fcm: fcmResult
        }, { headers: { ...headers, "Cache-Control": "no-store" } });
      }

      // 23B. DELETE NOTIFICATION: DELETE /api/notifications/:id & /api/db/notifications/:id
      if (method === "DELETE" && (path.match(/^\/api\/notifications\/[^\/]+$/) || path.match(/^\/api\/db\/notifications\/[^\/]+$/))) {
        const permAuth = await requireWorkerPermission(request, env, ["push_notifications.manage", "announcements.manage"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const id = decodeURIComponent(path.split("/").pop() || "");
        await env.DB.prepare("DELETE FROM notifications WHERE id = ?").bind(id).run();
        invalidateMultiLayerCache(url.origin, ["/api/notifications", "/api/db/notifications"], [], ctx);
        return Response.json({ success: true, id }, { headers: { ...headers, "Cache-Control": "no-store" } });
      }

      // 24. SALES: GET /api/db/sales
      if (path === "/api/db/sales" && method === "GET") {
        const permAuth = await requireWorkerPermission(request, env, ["analytics.view_all", "analytics.view_own", "settings.manage", "users.view"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const { results } = await env.DB.prepare(
          "SELECT * FROM sales ORDER BY created_at DESC LIMIT 50"
        ).all().catch(() => ({ results: [] }));

        return Response.json({ success: true, data: results || [] }, { headers });
      }

      // 25. HTML BLOCKS: GET /api/html-blocks & /api/db/html_blocks
      if ((path === "/api/html-blocks" || path === "/api/db/html_blocks") && method === "GET") {
        let canViewAllBlocks = false;
        if ((request.headers.get("authorization") || "").trim()) {
          const authRes = await verifyWorkerUser(request, env);
          if (authRes.ok) {
            canViewAllBlocks =
              hasUserPermission(authRes.profile, "ads.view") ||
              hasUserPermission(authRes.profile, "ads.manage");
          }
        }
        const onlyPublished = url.searchParams.get("published") === "true" || !canViewAllBlocks;
        const onlyActive = url.searchParams.get("status") === "active" || !canViewAllBlocks;
        const placement = url.searchParams.get("placement");

        const isPublicAdsReq = !canViewAllBlocks;
        const adsCacheKey = buildPublicCacheKey(url.origin, path, {
          placement,
          published: url.searchParams.get("published"),
          status: url.searchParams.get("status"),
        });
        if (isPublicAdsReq) {
          const cached = await readFromMultiLayerCache(adsCacheKey, headers, 300);
          if (cached) return cached;
        }

        let sql = "SELECT * FROM html_blocks";
        const where: string[] = [];
        const params: any[] = [];

        if (onlyPublished) {
          where.push("(published = 1 OR published = '1' OR published = 'true' OR LOWER(COALESCE(visibility, '')) = 'published')");
        }
        if (onlyActive) {
          where.push("(status IS NULL OR TRIM(status) = '' OR LOWER(status) = 'active')");
        }

        if (where.length > 0) {
          sql += " WHERE " + where.join(" AND ");
        }
        sql += " ORDER BY updated_at DESC, created_at DESC";

        let blocks: any[] = [];
        try {
          const stmt = params.length > 0 ? env.DB.prepare(sql).bind(...params) : env.DB.prepare(sql);
          const { results } = await stmt.all();
          blocks = (results || []).map(formatHtmlBlockRow);
        } catch (dbErr) {
          if (isD1QuotaError(dbErr)) recordD1QuotaError(dbErr);
          console.warn("[Worker HTML Blocks D1 read error]", dbErr);
        }

        // Secondary R2 fallback if D1 returned 0 results (now works for both public storefront and admins!)
        if (blocks.length === 0) {
          try {
            const bucket = getR2Bucket(env);
            const listed = await bucket.list({ prefix: "app-store/html-blocks/" });
            for (const item of (listed.objects || [])) {
              const obj = await bucket.get(item.key);
              if (obj) {
                const text = await obj.text();
                const parsed = JSON.parse(text);
                const formatted = formatHtmlBlockRow(parsed);
                if (!formatted) continue;
                if (onlyPublished && !formatted.published) continue;
                if (onlyActive && formatted.status !== "active") continue;
                blocks.push(formatted);
              }
            }
          } catch (_) {}
        }

        // Filter placement via canonical mapping so BOTH legacy (`homepage`, `header`, `custom_page`) and new slots match
        if (placement) {
          const targetCanonical = normalizeAdPlacement(placement);
          blocks = blocks.filter(
            (b) =>
              normalizeAdPlacement(b.placement || b.placement_location || b.placementLocation) === targetCanonical ||
              String(b.placement || "").toLowerCase() === placement.toLowerCase()
          );
        }

        // For non-admin visitors, strictly filter out paused, draft, scheduled, or expired ads
        if (!canViewAllBlocks) {
          blocks = blocks.filter((b) => isAdActiveForVisitor(b).eligible);
          return writeJsonToMultiLayerCache(
            adsCacheKey,
            { success: true, data: blocks, blocks },
            headers,
            300,
            ctx
          );
        }

        const resHeaders = {
          ...headers,
          "Cache-Control": "no-cache, no-store, must-revalidate",
          "Pragma": "no-cache",
        };

        return Response.json({
          success: true,
          data: blocks,
          blocks: blocks
        }, { headers: resHeaders });
      }

      // 25B. HTML BLOCKS DIAGNOSTICS: GET /api/html-blocks/diagnostics
      if (path === "/api/html-blocks/diagnostics" && method === "GET") {
        const permAuth = await requireWorkerPermission(request, env, ["ads.diagnostics", "ads.manage", "ads.view"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const { results } = await env.DB.prepare("SELECT * FROM html_blocks ORDER BY updated_at DESC").all().catch(() => ({ results: [] }));
        const blocks = (results || []).map(formatHtmlBlockRow);
        const bucket = env.APPS_BUCKET || env.BUCKET;
        const diagnostics = await Promise.all(
          blocks.map(async (b: any) => {
            let r2Exists = false;
            let r2SizeBytes = 0;
            if (bucket) {
              const head = await bucket.head(`app-store/html-blocks/${b.id}.json`).catch(() => null);
              if (head) {
                r2Exists = true;
                r2SizeBytes = head.size || 0;
              }
            }
            const code = String(b.html_code || b.htmlContent || "");
            const isAdsterra = /invoke\.js|highperformanceformat\.com|atOptions/i.test(code);
            const isAdSense = /adsbygoogle|ca-pub-/i.test(code);
            const hasScript = /<script\b/i.test(code);
            return {
              id: b.id,
              title: b.title || b.name,
              placement: b.placement,
              status: b.status,
              published: Boolean(b.published),
              provider: isAdsterra ? "Adsterra Network" : isAdSense ? "Google AdSense" : hasScript ? "Custom JavaScript" : "Static HTML",
              r2Exists,
              r2SizeBytes,
              updatedAt: b.updated_at || b.updatedAt,
            };
          })
        );
        return Response.json({ success: true, total: diagnostics.length, diagnostics }, { headers });
      }

      // 26. SINGLE HTML BLOCK: GET /api/html-blocks/:id & /api/db/html_blocks/:id
      if (method === "GET" && (path.match(/^\/api\/html-blocks\/[^\/]+$/) || path.match(/^\/api\/db\/html_blocks\/[^\/]+$/))) {
        const id = decodeURIComponent(path.split("/").pop()!);
        let row: any = await env.DB.prepare(
          "SELECT * FROM html_blocks WHERE id = ? LIMIT 1"
        ).bind(id).first().catch(() => null);

        if (!row) {
          // Check R2
          try {
            const bucket = getR2Bucket(env);
            const r2Key = `app-store/html-blocks/${id}.json`;
            const obj = await bucket.get(r2Key);
            if (obj) {
              const text = await obj.text();
              row = JSON.parse(text);
            }
          } catch (_) {}
        }

        if (!row) {
          return Response.json({ success: false, message: "HTML block not found." }, { status: 404, headers });
        }

        const formatted = formatHtmlBlockRow(row);
        if (!formatted.published || formatted.status !== "active") {
          const permAuth = await requireWorkerPermission(request, env, ["ads.view", "ads.manage"]);
          if (!permAuth.ok && "status" in permAuth) {
            return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
          }
        }
        return Response.json({ success: true, data: formatted, block: formatted }, { headers });
      }

      // 27. UPSERT HTML BLOCK: POST /api/html-blocks & /api/db/html_blocks & /api/db/html_blocks/:id
      if (method === "POST" && (path === "/api/html-blocks" || path === "/api/db/html_blocks" || path.startsWith("/api/db/html_blocks/"))) {
        const permAuth = await requireWorkerPermission(request, env, "ads.manage");
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        let body: any = {};
        try {
          body = await request.json();
        } catch (jsonErr: any) {
          return Response.json({ success: false, message: "Invalid JSON request body." }, { status: 400, headers });
        }

        const idParam = path.startsWith("/api/db/html_blocks/") ? decodeURIComponent(path.split("/")[4]) : "";
        const id = (idParam || body.id || `html_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`).trim();

        const title = String(body.title || body.name || "").trim();
        const htmlCode = String(
          body.html_code !== undefined ? body.html_code : (body.htmlContent !== undefined ? body.htmlContent : (body.html_content || body.code || ""))
        );
        const placement = String(body.placement || body.placement_location || body.placementLocation || "below_welcome").trim();
        const status = body.status === "inactive" || body.status === "paused" ? body.status : "active";
        const published = body.published === true || body.published === 1 || body.visibility === "published";
        const visibility = published ? "published" : "draft";
        const deviceTarget = normalizeAdDeviceTarget(body.device_target || body.deviceTarget);
        const startDate = body.start_date || body.startDate ? String(body.start_date || body.startDate).trim() : null;
        const expiryDate = body.expiry_date || body.expiryDate ? String(body.expiry_date || body.expiryDate).trim() : null;
        const customPageId = body.custom_page_id || body.customPageId || null;
        const createdBy = permAuth.uid || body.created_by || body.createdBy || "admin";
        const nowIso = new Date().toISOString();
        const r2Key = `app-store/html-blocks/${id}.json`;

        if (!title) {
          return Response.json({ success: false, message: "Advertisement Name is required." }, { status: 400, headers });
        }
        const validation = validateAdHtmlCode(htmlCode);
        if (!validation.ok) {
          return Response.json({ success: false, message: validation.error || "Invalid HTML code." }, { status: 400, headers });
        }

        const existingRow: any = await env.DB.prepare("SELECT * FROM html_blocks WHERE id = ?").bind(id).first().catch(() => null);
        const createdAt = existingRow?.created_at || body.created_at || body.createdAt || nowIso;
        const currentVersion = Number(existingRow?.version || body.version || 0);
        const newVersion = currentVersion + 1;
        const publishedAt = published ? (existingRow?.published_at || body.published_at || nowIso) : null;
        const impressionsCount = Number(existingRow?.impressions_count || 0);
        const clicksCount = Number(existingRow?.clicks_count || 0);

        const incomingAuditLogs = parseJsonField<any[]>(body.audit_logs || body.auditLogs, []);
        const existingAuditLogs = parseJsonField<any[]>(existingRow?.audit_logs, []);
        const mergedAuditLogs = [
          ...existingAuditLogs,
          ...incomingAuditLogs.filter(l => !existingAuditLogs.some(e => e.timestamp === l.timestamp && e.action === l.action)),
          {
            timestamp: nowIso,
            performed_by: permAuth.email || createdBy,
            action: existingRow ? "updated" : "created"
          }
        ];

        const bucket = getR2Bucket(env);
        const canonicalR2Record = {
          id,
          title,
          name: title,
          html_code: htmlCode,
          htmlContent: htmlCode,
          placement,
          placementLocation: placement,
          customPageId,
          custom_page_id: customPageId,
          status,
          published,
          visibility,
          device_target: deviceTarget,
          deviceTarget,
          start_date: startDate,
          startDate,
          expiry_date: expiryDate,
          expiryDate,
          impressions_count: impressionsCount,
          clicks_count: clicksCount,
          createdBy,
          created_by: createdBy,
          createdAt,
          created_at: createdAt,
          updatedAt: nowIso,
          updated_at: nowIso,
          publishedAt,
          published_at: publishedAt,
          version: newVersion,
          auditLogs: mergedAuditLogs,
          audit_logs: mergedAuditLogs,
          r2Key,
          r2_key: r2Key
        };

        try {
          await bucket.put(r2Key, JSON.stringify(canonicalR2Record, null, 2), {
            httpMetadata: {
              contentType: "application/json",
              cacheControl: "no-cache, no-store, must-revalidate"
            }
          });

          const verifiedHead = await bucket.head(r2Key);
          if (!verifiedHead) {
            throw new Error(`Cloudflare R2 verification failed for key: ${r2Key}`);
          }
        } catch (r2Err: any) {
          console.error("[Worker R2 Save Error for HTML Block]", r2Err);
          return Response.json({
            success: false,
            message: `Failed to persist HTML block to Cloudflare R2: ${r2Err?.message || r2Err}`
          }, { status: 500, headers });
        }

        try {
          await env.DB.prepare(`
            INSERT INTO html_blocks (
              id, title, name, html_code, html_content, placement, placement_location,
              custom_page_id, status, published, visibility, device_target, start_date, expiry_date,
              impressions_count, clicks_count, created_by, created_at,
              updated_at, published_at, version, audit_logs, r2_key
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              title = excluded.title,
              name = excluded.name,
              html_code = excluded.html_code,
              html_content = excluded.html_content,
              placement = excluded.placement,
              placement_location = excluded.placement_location,
              custom_page_id = excluded.custom_page_id,
              status = excluded.status,
              published = excluded.published,
              visibility = excluded.visibility,
              device_target = excluded.device_target,
              start_date = excluded.start_date,
              expiry_date = excluded.expiry_date,
              updated_at = excluded.updated_at,
              published_at = excluded.published_at,
              version = excluded.version,
              audit_logs = excluded.audit_logs,
              r2_key = excluded.r2_key
          `).bind(
            id,
            title,
            title,
            htmlCode,
            htmlCode,
            placement,
            placement,
            customPageId,
            status,
            published ? 1 : 0,
            visibility,
            deviceTarget,
            startDate,
            expiryDate,
            impressionsCount,
            clicksCount,
            createdBy,
            createdAt,
            nowIso,
            publishedAt,
            newVersion,
            JSON.stringify(mergedAuditLogs),
            r2Key
          ).run();
        } catch (dbErr: any) {
          console.error("[Worker D1 Save Error for HTML Block]", dbErr);
          return Response.json({
            success: false,
            message: `Failed to persist HTML block to Cloudflare D1: ${dbErr?.message || dbErr}`
          }, { status: 500, headers });
        }

        const savedRow: any = await env.DB.prepare("SELECT * FROM html_blocks WHERE id = ?").bind(id).first();
        const formatted = formatHtmlBlockRow(savedRow || canonicalR2Record);
        invalidateMultiLayerCache(url.origin, ["/api/html-blocks", "/api/db/html_blocks"], [], ctx);

        return Response.json({
          success: true,
          message: `HTML Block "${title}" saved and verified in Cloudflare R2 and D1.`,
          r2Key,
          data: formatted,
          block: formatted
        }, {
          headers: {
            ...headers,
            "Cache-Control": "no-store, no-cache, must-revalidate"
          }
        });
      }

      // 28. DELETE HTML BLOCK: DELETE /api/html-blocks/:id & /api/db/html_blocks/:id
      if (method === "DELETE" && (path.match(/^\/api\/html-blocks\/[^\/]+$/) || path.match(/^\/api\/db\/html_blocks\/[^\/]+$/))) {
        const permAuth = await requireWorkerPermission(request, env, "ads.manage");
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const id = decodeURIComponent(path.split("/").pop()!);
        const r2Key = `app-store/html-blocks/${id}.json`;

        await env.DB.prepare("DELETE FROM html_blocks WHERE id = ?").bind(id).run().catch(() => {});

        try {
          const bucket = getR2Bucket(env);
          await bucket.delete(r2Key).catch(() => {});
        } catch (_) {}

        invalidateMultiLayerCache(url.origin, ["/api/html-blocks", "/api/db/html_blocks"], [], ctx);

        return Response.json({
          success: true,
          message: `HTML block "${id}" deleted permanently from Cloudflare D1 and R2.`
        }, { headers });
      }

      // 28B. HTML AD IMPRESSION/CLICK TRACKING: POST /api/html-blocks/:id/event
      if (method === "POST" && path.match(/^\/api\/html-blocks\/[^\/]+\/event$/)) {
        const adId = decodeURIComponent(path.split("/")[3]);
        const visitor = extractTrustedRequestMetadata({
          headers: request.headers,
          cf: (request as any).cf || null,
        });
        if (!checkSlidingRateLimit(`ad_ev_${visitor.ipAddress}_${adId}`, 60, 60_000)) {
          return Response.json({ success: false, message: "Rate limit exceeded." }, { status: 429, headers });
        }
        const body: any = await request.json().catch(() => ({}));
        const eventType = body.eventType === "click" ? "click" : "impression";
        const adapter = createD1MonitoringAdapter(env.DB);
        const result = await recordHtmlAdEvent({
          db: adapter,
          adId,
          eventType,
          visitor,
          visitorId: body.visitorId || "",
        });
        return Response.json({ success: true, ...result }, { headers });
      }

      // 29. ADMIN DOWNLOAD MONITORING & EMAIL NOTIFICATION ENDPOINTS
      if (method === "GET" && path === "/api/admin/downloads/monitoring") {
        const permAuth = await requireWorkerPermission(request, env, ["analytics.view_all", "analytics.view_own"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const adapter = createD1MonitoringAdapter(env.DB);
        const offsetParam = url.searchParams.get("offset");
        const data = await queryDownloadMonitoringData(adapter, {
          search: url.searchParams.get("search") || "",
          appId: url.searchParams.get("appId") || "all",
          country: url.searchParams.get("country") || "all",
          device: url.searchParams.get("deviceType") || url.searchParams.get("device") || "all",
          status: url.searchParams.get("stage") || url.searchParams.get("status") || "all",
          dateFrom: url.searchParams.get("dateFrom") || "",
          dateTo: url.searchParams.get("dateTo") || "",
          suspiciousOnly: url.searchParams.get("suspiciousOnly") === "true",
          page: Number(url.searchParams.get("page") || 1),
          offset: offsetParam !== null && offsetParam !== "" ? Number(offsetParam) : undefined,
          limit: Number(url.searchParams.get("limit") || 30),
        });
        return Response.json(data, { headers: { ...headers, "Cache-Control": "no-store" } });
      }

      if (method === "GET" && path === "/api/admin/downloads/export") {
        const permAuth = await requireWorkerPermission(request, env, ["analytics.view_all"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const adapter = createD1MonitoringAdapter(env.DB);
        const settings = await getDownloadNotificationSettings(adapter, env as any);
        const format = (url.searchParams.get("format") || "csv").toLowerCase();
        const csv = await exportDownloadActivitiesCsv(
          adapter,
          {
            search: url.searchParams.get("search") || "",
            appId: url.searchParams.get("appId") || "all",
            country: url.searchParams.get("country") || "all",
            device: url.searchParams.get("deviceType") || url.searchParams.get("device") || "all",
            status: url.searchParams.get("stage") || url.searchParams.get("status") || "all",
            dateFrom: url.searchParams.get("dateFrom") || "",
            dateTo: url.searchParams.get("dateTo") || "",
            suspiciousOnly: url.searchParams.get("suspiciousOnly") === "true",
          },
          { maskIp: settings.maskIpInExports, excelBom: format === "excel" || format === "xlsx" }
        );
        const filename = `tonygists-download-monitoring-${new Date().toISOString().slice(0, 10)}.csv`;
        return new Response(csv, {
          status: 200,
          headers: {
            ...headers,
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${filename}"`,
            "Cache-Control": "no-store",
          },
        });
      }

      if (method === "GET" && path === "/api/admin/downloads/notifications") {
        const permAuth = await requireWorkerPermission(request, env, ["analytics.view_all", "settings.manage"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const adapter = createD1MonitoringAdapter(env.DB);
        const rows = await adapter.all(
          "SELECT * FROM download_email_notifications ORDER BY created_at DESC LIMIT 100"
        ).catch(() => []);
        return Response.json(
          { success: true, notifications: rows.map(mapNotificationLogRow) },
          { headers: { ...headers, "Cache-Control": "no-store" } }
        );
      }

      if (method === "POST" && path.match(/^\/api\/admin\/downloads\/notifications\/[^\/]+\/retry$/)) {
        const permAuth = await requireWorkerPermission(request, env, ["settings.manage"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const notifId = decodeURIComponent(path.split("/")[5]);
        const adapter = createD1MonitoringAdapter(env.DB);
        const notif = await adapter.first("SELECT * FROM download_email_notifications WHERE id = ? LIMIT 1", [notifId]);
        if (!notif) {
          return Response.json({ success: false, message: "Notification record not found." }, { status: 404, headers });
        }
        const dlRow = await adapter.first("SELECT * FROM downloads WHERE id = ? LIMIT 1", [notif.activity_id]);
        if (!dlRow) {
          return Response.json({ success: false, message: "Associated download activity not found." }, { status: 404, headers });
        }
        const result = await dispatchDownloadAlertEmail({
          db: adapter,
          env: env as any,
          activity: mapDownloadRowToActivity(dlRow),
          recipientEmail: notif.recipient_email,
          forceRetryNotificationId: notifId,
        });
        return Response.json(
          {
            success: result.status === "sent",
            message: result.errorMessage || (result.status === "sent" ? "Email alert sent." : "Email alert delivery failed."),
            ...result,
          },
          { headers }
        );
      }

      if (method === "GET" && path === "/api/admin/downloads/settings") {
        const permAuth = await requireWorkerPermission(request, env, ["analytics.view_all", "settings.manage"]);
        if (!permAuth.ok && "status" in permAuth) {
          return Response.json({ success: false, message: permAuth.message }, { status: permAuth.status, headers });
        }
        const adapter = createD1MonitoringAdapter(env.DB);
        const settings = await getDownloadNotificationSettings(adapter, env as any);
        return Response.json({ success: true, settings }, { headers: { ...headers, "Cache-Control": "no-store" } });
      }

      if (method === "PUT" && path === "/api/admin/downloads/settings") {
        const authRes = await verifyWorkerUser(request, env);
        if (!authRes.ok) {
          const msg = "message" in authRes ? authRes.message : "Authentication required.";
          return Response.json({ success: false, message: msg }, { status: 401, headers });
        }
        if (authRes.role !== "super_admin" && !isProtectedOwnerEmail(authRes.email)) {
          return Response.json({ success: false, message: "Only the Super Administrator can change download email notification settings." }, { status: 403, headers });
        }
        const body: any = await request.json().catch(() => ({}));
        const adapter = createD1MonitoringAdapter(env.DB);
        const saved = await saveDownloadNotificationSettings(adapter, body, authRes.email || authRes.uid);
        return Response.json({ success: true, settings: saved }, { headers });
      }

      if (method === "POST" && path === "/api/admin/downloads/retention-purge") {
        const authRes = await verifyWorkerUser(request, env);
        if (!authRes.ok) {
          const msg = "message" in authRes ? authRes.message : "Authentication required.";
          return Response.json({ success: false, message: msg }, { status: 401, headers });
        }
        if (authRes.role !== "super_admin" && !isProtectedOwnerEmail(authRes.email)) {
          return Response.json({ success: false, message: "Only the Super Administrator can purge download records." }, { status: 403, headers });
        }
        const body: any = await request.json().catch(() => ({}));
        const adapter = createD1MonitoringAdapter(env.DB);
        const settings = await getDownloadNotificationSettings(adapter, env as any);
        const days = Math.min(365, Math.max(7, Math.round(Number(body.retentionDays || settings.retentionDays || 90))));
        const cutoffIso = new Date(Date.now() - days * 86_400_000).toISOString();
        const countRow = await adapter.first("SELECT COUNT(*) as cnt FROM downloads WHERE created_at < ?", [cutoffIso]).catch(() => ({ cnt: 0 }));
        const notifCountRow = await adapter.first("SELECT COUNT(*) as cnt FROM download_email_notifications WHERE created_at < ?", [cutoffIso]).catch(() => ({ cnt: 0 }));
        await adapter.run("DELETE FROM downloads WHERE created_at < ?", [cutoffIso]);
        await adapter.run("DELETE FROM download_email_notifications WHERE created_at < ?", [cutoffIso]).catch(() => {});
        const deletedActivities = Number(countRow?.cnt || 0);
        const deletedNotifications = Number(notifCountRow?.cnt || 0);
        return Response.json(
          { success: true, purgedCount: deletedActivities, deletedActivities, deletedNotifications, retentionDays: days },
          { headers }
        );
      }

      // Extended Worker routes (reviews, analytics, R2 status/test/recovery, generic /api/db/*, APK extraction)
      const extendedRes = await handleExtendedWorkerRoutes(request, env, url, path, method, headers, formatAppRow);
      if (extendedRes) {
        return extendedRes;
      }

      // Fallback 404
      return Response.json({ success: false, message: `Endpoint not found: ${method} ${path}` }, { status: 404, headers });

    } catch (err: any) {
      if (isD1QuotaError(err)) {
        recordD1QuotaError(err);
        return createD1QuotaExceededResponse(headers, err);
      }
      console.error("[Cloudflare Worker Error]", err);
      return Response.json({
        success: false,
        error: err?.message || String(err)
      }, { status: 500, headers });
    }
  },

  async queue(batch: any, env: Env): Promise<void> {
    if (!batch?.messages || !Array.isArray(batch.messages)) return;
    await ensureWorkerDatabaseReady(env);
    const adapter = createWorkerAutoReviewAdapter(env);
    for (const msg of batch.messages) {
      const jobId = String(msg?.body?.jobId || "").trim();
      if (!jobId) {
        msg?.ack?.();
        continue;
      }
      try {
        await processBulkReviewJob(adapter, jobId);
        msg?.ack?.();
      } catch (err) {
        console.error("[REVIEW_QUEUE] Failed processing job:", jobId, err);
        if (typeof msg?.retry === "function") msg.retry();
      }
    }
  },
};
