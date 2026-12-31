/**
 * Cloudflare D1 Quota Protection, Multi-Layer Edge/Memory Caching,
 * Rate Limiting, and Query Optimization Utilities.
 * Zero external dependencies — compatible with Cloudflare Workers & Node.js.
 */

const DEFAULT_QUOTA_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes before probing D1 again

let quotaCooldownUntilMs = 0;
let lastQuotaErrorMessage = "";

/**
 * Detects Cloudflare D1 daily quota / rate-limit errors reliably.
 */
export function isD1QuotaError(err: unknown): boolean {
  const msg = String((err as any)?.message ?? err ?? "").toLowerCase();
  if (!msg) return false;
  return (
    msg.includes("exceeded d1's free tier daily row read limit") ||
    msg.includes("exceeded d1's free tier daily row write limit") ||
    msg.includes("daily row read limit") ||
    msg.includes("daily row write limit") ||
    (msg.includes("d1_error") && (msg.includes("exceeded") || msg.includes("limit") || msg.includes("quota"))) ||
    msg.includes("rows read limit") ||
    msg.includes("rows written limit")
  );
}

/**
 * Records a D1 quota exhaustion event and activates the short-circuit cooldown
 * so repeated requests stop hammering D1 until sufficient quota is available.
 */
export function recordD1QuotaError(err: unknown, cooldownMs: number = DEFAULT_QUOTA_COOLDOWN_MS): void {
  quotaCooldownUntilMs = Date.now() + cooldownMs;
  lastQuotaErrorMessage = String((err as any)?.message ?? err ?? "D1 daily quota exceeded.");
}

export function isD1QuotaCooldownActive(): boolean {
  return Date.now() < quotaCooldownUntilMs;
}

export function getD1QuotaErrorInfo(): { active: boolean; retryAfterSec: number; message: string } {
  const remainingMs = quotaCooldownUntilMs - Date.now();
  return {
    active: remainingMs > 0,
    retryAfterSec: Math.max(0, Math.ceil(remainingMs / 1000)),
    message: lastQuotaErrorMessage,
  };
}

export function resetD1QuotaCooldown(): void {
  quotaCooldownUntilMs = 0;
  lastQuotaErrorMessage = "";
}

/**
 * Standardized HTTP 503 response when Cloudflare D1 daily quota is exhausted.
 */
export function createD1QuotaExceededResponse(
  baseHeaders: Record<string, string>,
  err?: unknown
): Response {
  const raw = String((err as any)?.message ?? lastQuotaErrorMessage ?? "").trim();
  const isWriteLimit = /row write limit|rows written/i.test(raw);
  const limitKind = isWriteLimit ? "daily row write limit" : "daily row read limit";
  const info = getD1QuotaErrorInfo();
  const retryAfterSec = info.retryAfterSec > 0 ? info.retryAfterSec : 300;
  return Response.json(
    {
      success: false,
      code: "D1_QUOTA_EXHAUSTED",
      quotaExhausted: true,
      message: `Cloudflare D1 ${limitKind} has been reached. Please wait for the daily quota to reset before retrying write operations. Cached public content continues to be served where available.`,
      retryAfterSeconds: retryAfterSec,
    },
    {
      status: 503,
      headers: {
        ...baseHeaders,
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "Retry-After": String(retryAfterSec),
        "X-D1-Quota-Exhausted": "true",
      },
    }
  );
}

/**
 * Lightweight isolate-level memory cache with bounded size (LRU-ish eviction).
 */
interface MemoryCacheEntry {
  expiresAt: number;
  status: number;
  bodyText: string;
  contentType: string;
  etag?: string;
}

const MAX_MEMORY_CACHE_ENTRIES = 200;
const memoryCache = new Map<string, MemoryCacheEntry>();

function pruneMemoryCacheIfNeeded(): void {
  if (memoryCache.size < MAX_MEMORY_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of memoryCache) {
    if (v.expiresAt <= now) {
      memoryCache.delete(k);
    }
  }
  if (memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
}

export function buildPublicCacheKey(origin: string, pathname: string, params?: Record<string, string | null | undefined>): string {
  const sp = new URLSearchParams();
  if (params) {
    const sortedKeys = Object.keys(params).sort();
    for (const key of sortedKeys) {
      const val = params[key];
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        sp.set(key, String(val).trim().toLowerCase());
      }
    }
  }
  const qs = sp.toString();
  return `${origin}${pathname}${qs ? `?${qs}` : ""}`;
}

function getEdgeCacheStorage(): Cache | null {
  try {
    if (typeof caches !== "undefined" && (caches as any).default) {
      return (caches as any).default as Cache;
    }
  } catch {}
  return null;
}

/**
 * Reads from isolate memory cache first, then Cloudflare Cache API (`caches.default`).
 */
export async function readFromMultiLayerCache(
  cacheKey: string,
  responseHeaders: Record<string, string>,
  ttlSeconds: number,
  options?: { clientCacheControl?: string; ifNoneMatch?: string }
): Promise<Response | null> {
  const now = Date.now();
  const explicitCc = options?.clientCacheControl;
  const ifNoneMatch = options?.ifNoneMatch;
  const mem = memoryCache.get(cacheKey);
  if (mem && mem.expiresAt > now) {
    const outHeaders: Record<string, string> = {
      ...responseHeaders,
      "Content-Type": mem.contentType,
      "Cache-Control": explicitCc || `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}, stale-while-revalidate=${ttlSeconds * 2}`,
      "X-Cache": "HIT-MEMORY",
      ...(mem.etag ? { ETag: mem.etag } : {}),
    };
    if (ifNoneMatch && mem.etag && ifNoneMatch.trim() === mem.etag.trim()) {
      return new Response(null, { status: 304, headers: outHeaders });
    }
    return new Response(mem.bodyText, { status: mem.status, headers: outHeaders });
  }
  if (mem && mem.expiresAt <= now) {
    memoryCache.delete(cacheKey);
  }

  const edgeCache = getEdgeCacheStorage();
  if (edgeCache) {
    try {
      const cached = await edgeCache.match(new Request(cacheKey, { method: "GET" }));
      if (cached) {
        const bodyText = await cached.text();
        const contentType = cached.headers.get("Content-Type") || "application/json; charset=utf-8";
        const etag = cached.headers.get("ETag") || undefined;
        pruneMemoryCacheIfNeeded();
        memoryCache.set(cacheKey, {
          expiresAt: now + Math.min(ttlSeconds * 1000, 120_000),
          status: cached.status,
          bodyText,
          contentType,
          etag,
        });
        const outHeaders: Record<string, string> = {
          ...responseHeaders,
          "Content-Type": contentType,
          "Cache-Control": explicitCc || `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}, stale-while-revalidate=${ttlSeconds * 2}`,
          "X-Cache": "HIT-EDGE",
          ...(etag ? { ETag: etag } : {}),
        };
        if (ifNoneMatch && etag && ifNoneMatch.trim() === etag.trim()) {
          return new Response(null, { status: 304, headers: outHeaders });
        }
        return new Response(bodyText, { status: cached.status, headers: outHeaders });
      }
    } catch {}
  }

  return null;
}

/**
 * Writes a JSON response to BOTH isolate memory cache and Cloudflare Cache API (`caches.default`).
 */
export function writeJsonToMultiLayerCache(
  cacheKey: string,
  payload: unknown,
  responseHeaders: Record<string, string>,
  ttlSeconds: number,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void },
  status = 200,
  options?: { clientCacheControl?: string }
): Response {
  const bodyText = JSON.stringify(payload);
  const contentType = "application/json; charset=utf-8";
  const serverCacheControl = `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}, stale-while-revalidate=${ttlSeconds * 2}`;
  const clientCacheControl = options?.clientCacheControl || serverCacheControl;
  const etag = responseHeaders.ETag || responseHeaders.etag || undefined;

  pruneMemoryCacheIfNeeded();
  memoryCache.set(cacheKey, {
    expiresAt: Date.now() + Math.min(ttlSeconds * 1000, 120_000),
    status,
    bodyText,
    contentType,
    etag,
  });

  const edgeCache = getEdgeCacheStorage();
  if (edgeCache) {
    const cacheableRes = new Response(bodyText, {
      status,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": serverCacheControl,
        ...(etag ? { ETag: etag } : {}),
      },
    });
    const putPromise = edgeCache
      .put(new Request(cacheKey, { method: "GET" }), cacheableRes)
      .catch(() => {});
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(putPromise);
    }
  }

  return new Response(bodyText, {
    status,
    headers: {
      ...responseHeaders,
      "Content-Type": contentType,
      "Cache-Control": clientCacheControl,
      "X-Cache": "MISS",
    },
  });
}

/**
 * Purges memory cache entries matching a URL prefix AND deletes matching keys from Cloudflare Cache API.
 */
export function invalidateMultiLayerCache(
  origin: string,
  pathPrefixes: string[],
  exactUrls: string[] = [],
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): void {
  const normalizedPrefixes = pathPrefixes.map((p) => `${origin}${p}`);
  const keysToDelete = new Set<string>(exactUrls);

  for (const key of Array.from(memoryCache.keys())) {
    if (
      keysToDelete.has(key) ||
      normalizedPrefixes.some((prefix) => key.startsWith(prefix))
    ) {
      keysToDelete.add(key);
      memoryCache.delete(key);
    }
  }
  for (const p of normalizedPrefixes) {
    keysToDelete.add(p);
  }

  const edgeCache = getEdgeCacheStorage();
  if (edgeCache && keysToDelete.size > 0) {
    const purgePromise = Promise.all(
      Array.from(keysToDelete).map((u) =>
        edgeCache.delete(new Request(u, { method: "GET" })).catch(() => false)
      )
    );
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(purgePromise);
    }
  }
}

/**
 * Simple bot / crawler User-Agent detector to avoid wasting D1 writes on analytics pings.
 */
export function isLikelyBotUserAgent(ua?: string | null): boolean {
  const s = String(ua || "").toLowerCase();
  if (!s) return false;
  return /bot|crawler|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegrambot|twitterbot|discordbot|pinterest|ahrefs|semrush|mj12bot|dotbot|yandex|baidu|duckduckbot|googlebot|applebot|headlesschrome|lighthouse|pagespeed|curl\/|wget\/|python-requests|go-http-client|uptime|pingdom|statuscake|monitor/i.test(
    s
  );
}

/**
 * In-memory isolate throttle (e.g., deduplicating analytics visitor_ping bursts per IP/visitor).
 */
const throttleMap = new Map<string, number>();

export function shouldThrottleKey(key: string, windowMs: number): boolean {
  const now = Date.now();
  const prev = throttleMap.get(key) || 0;
  if (now - prev < windowMs) {
    return true;
  }
  if (throttleMap.size > 2000) {
    for (const [k, ts] of throttleMap) {
      if (now - ts >= windowMs) throttleMap.delete(k);
    }
  }
  throttleMap.set(key, now);
  return false;
}

/**
 * Compares selected fields between an existing record and incoming payload
 * to skip redundant no-op database UPDATE writes.
 */
export function hasMeaningfulFieldChanges(
  existing: Record<string, any> | null | undefined,
  next: Record<string, any>,
  fields: string[]
): boolean {
  if (!existing) return true;
  for (const field of fields) {
    const a = existing[field] ?? "";
    const b = next[field] ?? "";
    if (String(a) !== String(b)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// PERMANENT APP PUBLISHING PROTECTION:
// Quota monitoring, pre-publish validation, idempotency, in-flight locks,
// changed-column SQL diffing, and Cloudflare R2 draft preservation on quota hit.
// ---------------------------------------------------------------------------

const FREE_TIER_DAILY_READ_SOFT_LIMIT = 4_000_000; // 80% of 5M daily reads
const FREE_TIER_DAILY_WRITE_SOFT_LIMIT = 80_000;   // 80% of 100k daily writes

let usageDayKey = new Date().toISOString().slice(0, 10);
let dailyEstimatedRowsRead = 0;
let dailyEstimatedRowsWritten = 0;
let dailyQueriesTracked = 0;
let lastUsageUpdatedAt = "";

function rotateUsageDayIfNeeded(): void {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== usageDayKey) {
    usageDayKey = today;
    dailyEstimatedRowsRead = 0;
    dailyEstimatedRowsWritten = 0;
    dailyQueriesTracked = 0;
  }
}

export function recordD1Usage(rowsRead: number, rowsWritten: number, queries = 1): void {
  rotateUsageDayIfNeeded();
  dailyEstimatedRowsRead += Math.max(0, Number(rowsRead) || 0);
  dailyEstimatedRowsWritten += Math.max(0, Number(rowsWritten) || 0);
  dailyQueriesTracked += Math.max(0, Number(queries) || 0);
  lastUsageUpdatedAt = new Date().toISOString();
}

export function getD1UsageSnapshot() {
  rotateUsageDayIfNeeded();
  const softWarningActive =
    dailyEstimatedRowsRead >= FREE_TIER_DAILY_READ_SOFT_LIMIT ||
    dailyEstimatedRowsWritten >= FREE_TIER_DAILY_WRITE_SOFT_LIMIT;
  return {
    dayUtc: usageDayKey,
    dailyEstimatedRowsRead,
    dailyEstimatedRowsWritten,
    dailyQueriesTracked,
    softWarningActive,
    quotaCooldownActive: isD1QuotaCooldownActive(),
    lastUsageUpdatedAt,
  };
}

export function resetD1UsageTracker(): void {
  usageDayKey = new Date().toISOString().slice(0, 10);
  dailyEstimatedRowsRead = 0;
  dailyEstimatedRowsWritten = 0;
  dailyQueriesTracked = 0;
  lastUsageUpdatedAt = "";
}

/**
 * Validates an incoming app publish/edit payload BEFORE touching Cloudflare D1
 * so malformed or unsafe payloads consume 0 database reads or writes.
 */
export function validateAppPublishPayload(appData: any): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!appData || typeof appData !== "object" || Array.isArray(appData)) {
    return { valid: false, errors: ["Invalid app payload: expected a JSON object."] };
  }

  const rawId = String(appData.id || appData.appId || "").trim();
  const rawPkg = String(appData.packageName || appData.package_name || "").trim();

  if (!rawId && !rawPkg) {
    errors.push("Missing app identifier: provide an app id or packageName.");
  }

  if (rawId) {
    const lowerId = rawId.toLowerCase();
    if (lowerId.length > 128) {
      errors.push("App id must be 128 characters or fewer.");
    } else if (!/^[a-z0-9._-]+$/.test(lowerId)) {
      errors.push("App id may only contain lowercase letters, numbers, hyphens, underscores, and dots.");
    }
  }

  if (rawPkg) {
    if (rawPkg.length > 160) {
      errors.push("Package name must be 160 characters or fewer.");
    } else if (/\s|<|>/.test(rawPkg)) {
      errors.push("Package name contains invalid characters.");
    }
  }

  if (appData.name !== undefined && appData.name !== null) {
    const name = String(appData.name).trim();
    if (name.length > 120) {
      errors.push("App name must be 120 characters or fewer.");
    }
  }

  if (appData.version !== undefined && appData.version !== null && String(appData.version).length > 40) {
    errors.push("Version label must be 40 characters or fewer.");
  }

  if (appData.versionCode !== undefined && appData.versionCode !== null && appData.versionCode !== "") {
    const vc = Number(appData.versionCode);
    if (!Number.isFinite(vc) || vc < 0 || vc > 2_147_483_647) {
      errors.push("versionCode must be a valid non-negative integer.");
    }
  }

  if (appData.price !== undefined && appData.price !== null && appData.price !== "") {
    const price = Number(appData.price);
    if (!Number.isFinite(price) || price < 0) {
      errors.push("App price must be a non-negative number.");
    }
  }

  const urlFields = ["websiteLink", "website_link", "privacyPolicy", "privacy_policy", "termsConditions", "terms_conditions", "iconUrl", "apkUrl"];
  for (const field of urlFields) {
    const val = appData[field];
    if (typeof val === "string" && val.trim()) {
      if (/^\s*(javascript|vbscript|data:text\/html):/i.test(val)) {
        errors.push(`Field "${field}" contains an unsafe URL scheme.`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Deterministic lightweight hash for double-click / retry idempotency keys (no Node crypto required).
 */
export function buildPublishFingerprint(appData: Record<string, any>, actorId: string): string {
  const basis = JSON.stringify({
    actor: String(actorId || "").toLowerCase(),
    id: String(appData.id || appData.appId || "").toLowerCase(),
    pkg: String(appData.packageName || appData.package_name || "").toLowerCase(),
    name: String(appData.name || ""),
    version: String(appData.version || ""),
    versionCode: Number(appData.versionCode || 0),
    shortDescription: String(appData.shortDescription || appData.short_description || ""),
    description: String(appData.description || ""),
    apkObjectKey: String(appData.apkObjectKey || appData.apkStoragePath || ""),
    category: String(appData.category || ""),
    price: Number(appData.price || 0),
    isFree: appData.isFree !== false,
    screenshots: Array.isArray(appData.screenshots) ? appData.screenshots : [],
    keyFeatures: Array.isArray(appData.keyFeatures) ? appData.keyFeatures : [],
    icon: String(appData.icon || appData.iconUrl || ""),
  });
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < basis.length; i++) {
    const c = basis.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `fp_${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`;
}

interface IdempotentPublishEntry {
  expiresAt: number;
  payload: any;
  status: number;
}

const MAX_IDEMPOTENCY_ENTRIES = 150;
const idempotentPublishCache = new Map<string, IdempotentPublishEntry>();
const inflightPublishPromises = new Map<string, Promise<{ status: number; payload: any }>>();

export function getIdempotentPublishResult(key: string): IdempotentPublishEntry | null {
  if (!key) return null;
  const entry = idempotentPublishCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    idempotentPublishCache.delete(key);
    return null;
  }
  return entry;
}

export function recordIdempotentPublishResult(key: string, payload: any, status = 200, ttlMs = 10 * 60_000): void {
  if (!key) return;
  if (idempotentPublishCache.size >= MAX_IDEMPOTENCY_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of idempotentPublishCache) {
      if (v.expiresAt <= now) idempotentPublishCache.delete(k);
    }
    if (idempotentPublishCache.size >= MAX_IDEMPOTENCY_ENTRIES) {
      const oldest = idempotentPublishCache.keys().next().value;
      if (oldest) idempotentPublishCache.delete(oldest);
    }
  }
  idempotentPublishCache.set(key, {
    expiresAt: Date.now() + ttlMs,
    payload,
    status,
  });
}

export function clearIdempotentPublishKey(key?: string): void {
  if (!key) {
    idempotentPublishCache.clear();
    return;
  }
  idempotentPublishCache.delete(key);
}

export function getInflightPublish(key: string): Promise<{ status: number; payload: any }> | null {
  if (!key) return null;
  return inflightPublishPromises.get(key) || null;
}

export function trackInflightPublish(
  key: string,
  promise: Promise<{ status: number; payload: any }>
): Promise<{ status: number; payload: any }> {
  if (!key) return promise;
  inflightPublishPromises.set(key, promise);
  return promise.finally(() => {
    inflightPublishPromises.delete(key);
  });
}

function normalizeReleaseItemsForDiff(raw: any): string {
  try {
    const arr = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(arr)) return "[]";
    const normalized = arr.map((item: any) => {
      if (!item || typeof item !== "object") return item;
      const { id: _ignoredId, ...rest } = item;
      return rest;
    });
    return JSON.stringify(normalized);
  } catch {
    return String(raw ?? "");
  }
}

function normalizeSqlValueForDiff(col: string, val: any): string {
  if (val === undefined || val === null) return "";
  if (col === "release_items") {
    return normalizeReleaseItemsForDiff(val);
  }
  if (col === "published" || col === "verified_developer" || col === "is_free" || col === "is_featured") {
    if (val === true || val === 1 || val === "1" || val === "true") return "1";
    if (val === false || val === 0 || val === "0" || val === "false") return "0";
  }
  if (typeof val === "number") {
    return Number.isFinite(val) ? String(val) : "0";
  }
  return String(val);
}

/**
 * Computes the minimal list of changed DB columns between `existingRow` and `nextRow`
 * so updates never rewrite unchanged columns and identical saves are skipped entirely.
 */
export function diffAppColumnsForUpdate(
  existingRow: Record<string, any> | null | undefined,
  nextRow: Record<string, any>,
  excludeColumns: string[] = ["id", "created_at", "updated_at", "last_updated"]
): { changedColumns: string[]; values: any[]; isNoOp: boolean } {
  if (!existingRow) {
    const cols = Object.keys(nextRow);
    return { changedColumns: cols, values: cols.map((c) => nextRow[c]), isNoOp: false };
  }
  const excluded = new Set(excludeColumns);
  const changedColumns: string[] = [];
  const values: any[] = [];
  for (const col of Object.keys(nextRow)) {
    if (excluded.has(col)) continue;
    const prevNorm = normalizeSqlValueForDiff(col, existingRow[col]);
    const nextNorm = normalizeSqlValueForDiff(col, nextRow[col]);
    if (prevNorm !== nextNorm) {
      changedColumns.push(col);
      values.push(nextRow[col]);
    }
  }
  // Explicitly preserve forced `last_updated` timestamp updates even if other fields match
  if (
    changedColumns.length > 0 &&
    nextRow.updated_at !== undefined &&
    !changedColumns.includes("updated_at")
  ) {
    changedColumns.push("updated_at");
    values.push(nextRow.updated_at);
  }
  if (
    changedColumns.length > 0 &&
    nextRow.last_updated !== undefined &&
    normalizeSqlValueForDiff("last_updated", existingRow.last_updated) !==
      normalizeSqlValueForDiff("last_updated", nextRow.last_updated) &&
    !changedColumns.includes("last_updated")
  ) {
    changedColumns.push("last_updated");
    values.push(nextRow.last_updated);
  }
  return { changedColumns, values, isNoOp: changedColumns.length === 0 };
}

export const PENDING_PUBLISH_R2_PREFIX = "appstore/pending-publishes/";

export interface PendingPublishDraft {
  pendingPublishId: string;
  appId: string;
  appName: string;
  packageName: string;
  version: string;
  actorId: string;
  reason: string;
  idempotencyKey?: string;
  savedAt: string;
  status: "pending_quota_recovery";
  appData: Record<string, any>;
}

/**
 * Safely saves an unpublished app draft to Cloudflare R2 when D1 quota is exhausted.
 * Uses ZERO D1 reads or writes.
 */
export async function savePendingPublishToR2(
  bucket: { put: (key: string, value: string, opts?: any) => Promise<any> } | null | undefined,
  appData: Record<string, any>,
  meta: { actorId?: string; reason?: string; idempotencyKey?: string }
): Promise<PendingPublishDraft | null> {
  if (!bucket || typeof bucket.put !== "function") return null;
  const appId = String(appData.id || appData.appId || appData.packageName || "draft")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "-")
    .slice(0, 64) || "draft";
  const pendingPublishId = `pending_${appId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const draft: PendingPublishDraft = {
    pendingPublishId,
    appId,
    appName: String(appData.name || appId),
    packageName: String(appData.packageName || appData.package_name || ""),
    version: String(appData.version || "1.0.0"),
    actorId: String(meta.actorId || "admin"),
    reason: String(meta.reason || "Cloudflare D1 daily quota reached"),
    idempotencyKey: meta.idempotencyKey || undefined,
    savedAt: new Date().toISOString(),
    status: "pending_quota_recovery",
    appData,
  };
  await bucket.put(`${PENDING_PUBLISH_R2_PREFIX}${pendingPublishId}.json`, JSON.stringify(draft, null, 2), {
    httpMetadata: {
      contentType: "application/json",
      cacheControl: "no-store",
    },
  });
  return draft;
}

export async function listPendingPublishesInR2(
  bucket: {
    list: (opts?: { prefix?: string; limit?: number }) => Promise<{ objects?: Array<{ key: string }> }>;
    get: (key: string) => Promise<{ json: () => Promise<any> } | null>;
  } | null | undefined
): Promise<PendingPublishDraft[]> {
  if (!bucket || typeof bucket.list !== "function") return [];
  const listed = await bucket.list({ prefix: PENDING_PUBLISH_R2_PREFIX, limit: 100 });
  const drafts: PendingPublishDraft[] = [];
  for (const objInfo of listed.objects || []) {
    try {
      const obj = await bucket.get(objInfo.key);
      if (obj) {
        const parsed = await obj.json();
        if (parsed && parsed.pendingPublishId) {
          drafts.push(parsed as PendingPublishDraft);
        }
      }
    } catch {}
  }
  drafts.sort((a, b) => String(b.savedAt || "").localeCompare(String(a.savedAt || "")));
  return drafts;
}

export async function getPendingPublishFromR2(
  bucket: { get: (key: string) => Promise<{ json: () => Promise<any> } | null> } | null | undefined,
  pendingPublishId: string
): Promise<PendingPublishDraft | null> {
  if (!bucket || !pendingPublishId) return null;
  const cleanId = pendingPublishId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!cleanId) return null;
  const obj = await bucket.get(`${PENDING_PUBLISH_R2_PREFIX}${cleanId}.json`);
  if (!obj) return null;
  return (await obj.json()) as PendingPublishDraft;
}

export async function deletePendingPublishFromR2(
  bucket: { delete: (key: string) => Promise<any> } | null | undefined,
  pendingPublishId: string
): Promise<void> {
  if (!bucket || !pendingPublishId) return;
  const cleanId = pendingPublishId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!cleanId) return;
  await bucket.delete(`${PENDING_PUBLISH_R2_PREFIX}${cleanId}.json`).catch(() => {});
}

// ---------------------------------------------------------------------------
// AUTH, MFA, KV & OWNERSHIP ISOLATE CACHES (with strict mutation invalidation)
// ---------------------------------------------------------------------------

interface TimedValueEntry<T> {
  expiresAt: number;
  value: T;
}

const MAX_AUTH_CACHE_ENTRIES = 300;
const authUserCache = new Map<string, TimedValueEntry<any | null>>();
const mfaUserCache = new Map<string, TimedValueEntry<any | null>>();
const kvValueCache = new Map<string, TimedValueEntry<string | null>>();
const appOwnershipCache = new Map<string, TimedValueEntry<{ exists: boolean; owned: boolean }>>();

function pruneTimedMap<T>(map: Map<string, TimedValueEntry<T>>, limit = MAX_AUTH_CACHE_ENTRIES): void {
  if (map.size < limit) return;
  const now = Date.now();
  for (const [k, v] of map) {
    if (v.expiresAt <= now) map.delete(k);
  }
  while (map.size >= limit) {
    const oldest = map.keys().next().value;
    if (!oldest) break;
    map.delete(oldest);
  }
}

function buildIdentityKeys(uid?: string | null, email?: string | null): string[] {
  const keys: string[] = [];
  const u = String(uid || "").trim();
  const e = String(email || "").trim().toLowerCase();
  if (u) keys.push(`uid:${u}`);
  if (e) keys.push(`email:${e}`);
  return keys;
}

export function getCachedAuthUserRow(uid?: string | null, email?: string | null): { hit: boolean; row: any | null } {
  const now = Date.now();
  for (const key of buildIdentityKeys(uid, email)) {
    const entry = authUserCache.get(key);
    if (entry && entry.expiresAt > now) {
      return { hit: true, row: entry.value };
    }
    if (entry && entry.expiresAt <= now) {
      authUserCache.delete(key);
    }
  }
  return { hit: false, row: null };
}

export function setCachedAuthUserRow(
  uid?: string | null,
  email?: string | null,
  row: any | null = null,
  ttlMs = 60_000
): void {
  const keys = buildIdentityKeys(uid, email);
  if (row?.id) keys.push(`uid:${String(row.id).trim()}`);
  if (row?.email) keys.push(`email:${String(row.email).trim().toLowerCase()}`);
  const uniqueKeys = Array.from(new Set(keys));
  if (uniqueKeys.length === 0) return;
  pruneTimedMap(authUserCache);
  const expiresAt = Date.now() + ttlMs;
  for (const k of uniqueKeys) {
    authUserCache.set(k, { expiresAt, value: row });
  }
}

export function invalidateAuthUserCache(uid?: string | null, email?: string | null): void {
  const keys = buildIdentityKeys(uid, email);
  if (keys.length === 0) {
    authUserCache.clear();
    return;
  }
  for (const k of keys) {
    authUserCache.delete(k);
  }
}

export function getCachedMfaRow(uid?: string | null, email?: string | null): { hit: boolean; row: any | null } {
  const now = Date.now();
  for (const key of buildIdentityKeys(uid, email)) {
    const entry = mfaUserCache.get(key);
    if (entry && entry.expiresAt > now) {
      return { hit: true, row: entry.value };
    }
    if (entry && entry.expiresAt <= now) {
      mfaUserCache.delete(key);
    }
  }
  return { hit: false, row: null };
}

export function setCachedMfaRow(
  uid?: string | null,
  email?: string | null,
  row: any | null = null,
  ttlMs = 60_000
): void {
  const keys = buildIdentityKeys(uid, email);
  if (row?.user_id) keys.push(`uid:${String(row.user_id).trim()}`);
  if (row?.email) keys.push(`email:${String(row.email).trim().toLowerCase()}`);
  const uniqueKeys = Array.from(new Set(keys));
  if (uniqueKeys.length === 0) return;
  pruneTimedMap(mfaUserCache);
  const expiresAt = Date.now() + ttlMs;
  for (const k of uniqueKeys) {
    mfaUserCache.set(k, { expiresAt, value: row });
  }
}

export function invalidateMfaUserCache(uid?: string | null, email?: string | null): void {
  const keys = buildIdentityKeys(uid, email);
  if (keys.length === 0) {
    mfaUserCache.clear();
    return;
  }
  for (const k of keys) {
    mfaUserCache.delete(k);
  }
}

export function getCachedKvValue(collection: string, id: string): { hit: boolean; value: string | null } {
  const key = `${collection}:${id}`;
  const entry = kvValueCache.get(key);
  if (entry && entry.expiresAt > Date.now()) {
    return { hit: true, value: entry.value };
  }
  if (entry) kvValueCache.delete(key);
  return { hit: false, value: null };
}

export function setCachedKvValue(collection: string, id: string, value: string | null, ttlMs = 300_000): void {
  pruneTimedMap(kvValueCache);
  kvValueCache.set(`${collection}:${id}`, {
    expiresAt: Date.now() + ttlMs,
    value,
  });
}

export function invalidateKvValueCache(collection: string, id?: string): void {
  if (id) {
    kvValueCache.delete(`${collection}:${id}`);
    return;
  }
  for (const k of Array.from(kvValueCache.keys())) {
    if (k.startsWith(`${collection}:`)) kvValueCache.delete(k);
  }
}

export function getCachedAppOwnership(
  uid: string,
  email: string,
  appId: string
): { exists: boolean; owned: boolean } | null {
  const cleanApp = String(appId || "").trim().toLowerCase();
  if (!cleanApp) return null;
  const key = `${String(uid || "").trim()}|${String(email || "").trim().toLowerCase()}|${cleanApp}`;
  const entry = appOwnershipCache.get(key);
  if (entry && entry.expiresAt > Date.now()) {
    return entry.value;
  }
  if (entry) appOwnershipCache.delete(key);
  return null;
}

export function setCachedAppOwnership(
  uid: string,
  email: string,
  appId: string,
  result: { exists: boolean; owned: boolean },
  ttlMs = 45_000
): void {
  const cleanApp = String(appId || "").trim().toLowerCase();
  if (!cleanApp) return;
  pruneTimedMap(appOwnershipCache);
  const key = `${String(uid || "").trim()}|${String(email || "").trim().toLowerCase()}|${cleanApp}`;
  appOwnershipCache.set(key, {
    expiresAt: Date.now() + ttlMs,
    value: result,
  });
}

export function invalidateAppOwnershipCache(appId?: string | null): void {
  const cleanApp = String(appId || "").trim().toLowerCase();
  if (!cleanApp) {
    appOwnershipCache.clear();
    return;
  }
  const suffix = `|${cleanApp}`;
  for (const k of Array.from(appOwnershipCache.keys())) {
    if (k.endsWith(suffix)) appOwnershipCache.delete(k);
  }
}

export function clearAllWorkerAuthCaches(): void {
  authUserCache.clear();
  mfaUserCache.clear();
  kvValueCache.clear();
  appOwnershipCache.clear();
}

