/**
 * Shared Cloudflare R2 Object Key Collection, Shared-Reference Safety, & Orphan APK Classification Utilities.
 * Pure TypeScript (compatible with Cloudflare Workers & Node.js).
 */

export function cleanR2ObjectKey(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  let trimmed = raw.trim();
  if (!trimmed) return "";

  // Ignore inline data URIs or non-R2 external hosts (e.g. Google Play / Drive / Dicebear)
  if (trimmed.startsWith("data:") || trimmed.startsWith("blob:")) return "";
  if (/^https?:\/\//i.test(trimmed)) {
    const isOurR2 =
      /download\.tonygists\.name\.ng/i.test(trimmed) ||
      /r2\.dev/i.test(trimmed) ||
      /tonygists-apps/i.test(trimmed) ||
      /cloudflarestorage\.com/i.test(trimmed);
    if (!isOurR2) return "";
  }

  trimmed = trimmed
    .replace(/^https?:\/\/[^\/]+\//i, "")
    .replace(/^\/?api\/apps\/[^\/]+\/download\/?/i, "")
    .replace(/^tonygists-apps\//i, "")
    .replace(/^\/+/, "")
    .split("?")[0]
    .split("#")[0];

  if (!trimmed || trimmed.includes("..")) return "";
  return trimmed;
}

export function isSafeAppPrefix(prefix: string): boolean {
  const clean = cleanR2ObjectKey(prefix);
  if (!clean) return false;
  const blocked = new Set(["apps/", "apps", "appstore/", "appstore", "appstore/apps/", "appstore/apps", "users/", "users", "uploads/", "uploads"]);
  if (blocked.has(clean.toLowerCase())) return false;
  const segments = clean.split("/").filter(Boolean);
  return segments.length >= 2 && segments[segments.length - 1].length >= 2;
}

function parseJsonSafe<T>(val: any, fallback: T): T {
  if (val === null || val === undefined || val === "") return fallback;
  if (typeof val === "object") return val as T;
  try {
    return JSON.parse(String(val)) as T;
  } catch {
    return fallback;
  }
}

/**
 * Extracts every R2 object key referenced directly in an app record, its release history,
 * app_backups rows, and app_assets rows.
 */
export function collectAppOwnedR2Keys(
  appRow: any,
  backupsRows: any[] = [],
  assetRows: any[] = []
): string[] {
  const keys = new Set<string>();
  const addKey = (candidate?: string | null) => {
    const cleaned = cleanR2ObjectKey(candidate);
    if (cleaned) keys.add(cleaned);
  };

  if (appRow && typeof appRow === "object") {
    addKey(appRow.apk_object_key ?? appRow.apkObjectKey);
    addKey(appRow.apk_storage_path ?? appRow.apkStoragePath);
    addKey(appRow.apk_url ?? appRow.apkUrl);
    addKey(appRow.icon);
    addKey(appRow.icon_url ?? appRow.iconUrl);
    addKey(appRow.promo_banner ?? appRow.promoBanner);
    addKey(appRow.feature_graphic ?? appRow.featureGraphic);

    const screenshots = parseJsonSafe<string[]>(appRow.screenshots, []);
    if (Array.isArray(screenshots)) {
      for (const sc of screenshots) addKey(sc);
    }

    const releaseItems = parseJsonSafe<any[]>(appRow.release_items ?? appRow.releaseItems, []);
    if (Array.isArray(releaseItems)) {
      for (const rel of releaseItems) {
        if (!rel || typeof rel !== "object") continue;
        addKey(rel.apkObjectKey ?? rel.apk_object_key);
        addKey(rel.apkStoragePath ?? rel.apk_storage_path);
        addKey(rel.apkDownloadUrl ?? rel.apk_download_url);
      }
    }

    const canonicalId = String(appRow.id || "").trim();
    if (canonicalId) {
      addKey(`appstore/apps/${canonicalId}/metadata.json`);
      addKey(`appstore/apps/${canonicalId.toLowerCase()}/metadata.json`);
    }
  }

  for (const b of backupsRows || []) {
    if (!b) continue;
    addKey(b.apk_object_key ?? b.apkObjectKey);
    if (b.metadata) {
      const parsedMeta = parseJsonSafe<any>(b.metadata, null);
      if (parsedMeta) {
        addKey(parsedMeta.apkObjectKey ?? parsedMeta.apk_object_key);
        addKey(parsedMeta.apkStoragePath ?? parsedMeta.apk_storage_path);
      }
    }
  }

  for (const a of assetRows || []) {
    if (!a) continue;
    addKey(a.r2_key ?? a.r2Key);
    addKey(a.r2_url ?? a.r2Url);
  }

  return Array.from(keys);
}

/**
 * Returns prefixes to scan in R2 for an application being permanently deleted.
 */
export function buildAppR2Prefixes(rawId: string, appRow?: any): string[] {
  const candidates = new Set<string>();
  const addId = (idVal?: string | null) => {
    const raw = String(idVal || "").trim();
    if (!raw || raw.length < 2 || raw.includes("..") || ["apps", "all", "tonygists", "public"].includes(raw.toLowerCase())) {
      return;
    }
    candidates.add(raw);
    candidates.add(raw.toLowerCase());
  };

  addId(rawId);
  if (appRow) {
    addId(appRow.id);
    addId(appRow.slug);
  }

  const prefixes = new Set<string>();
  for (const id of candidates) {
    const p1 = `apps/${id}/`;
    const p2 = `appstore/apps/${id}/`;
    if (isSafeAppPrefix(p1)) prefixes.add(p1);
    if (isSafeAppPrefix(p2)) prefixes.add(p2);
  }
  return Array.from(prefixes);
}

/**
 * Builds a Set of all R2 keys referenced by active/other apps, backups, and assets
 * so shared keys are NEVER accidentally deleted.
 */
export function buildProtectedR2KeySet(
  otherApps: any[],
  otherBackups: any[],
  otherAssets: any[]
): Set<string> {
  const protectedKeys = new Set<string>();
  for (const app of otherApps || []) {
    for (const k of collectAppOwnedR2Keys(app)) {
      protectedKeys.add(k);
    }
  }
  for (const b of otherBackups || []) {
    const k = cleanR2ObjectKey(b?.apk_object_key ?? b?.apkObjectKey);
    if (k) protectedKeys.add(k);
  }
  for (const a of otherAssets || []) {
    const k = cleanR2ObjectKey(a?.r2_key ?? a?.r2Key ?? a?.r2_url ?? a?.r2Url);
    if (k) protectedKeys.add(k);
  }
  return protectedKeys;
}

export type OrphanClassification =
  | "active_current"
  | "active_version"
  | "backup_version"
  | "soft_deleted_app"
  | "confirmed_orphan"
  | "ambiguous";

export interface ClassifiedR2ApkObject {
  key: string;
  size: number;
  sizeFormatted: string;
  uploadedAt: string | null;
  classification: OrphanClassification;
  safeToDelete: boolean;
  linkedAppId: string | null;
  linkedAppName: string | null;
  reason: string;
}

function formatBytesCompact(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function extractAppFolderIdFromKey(key: string): string | null {
  const clean = cleanR2ObjectKey(key);
  if (clean.startsWith("apps/")) {
    const parts = clean.split("/");
    return parts.length >= 3 && parts[1] ? parts[1] : null;
  }
  if (clean.startsWith("appstore/apps/")) {
    const parts = clean.split("/");
    return parts.length >= 4 && parts[2] ? parts[2] : null;
  }
  return null;
}

/**
 * Classifies an R2 .apk object against D1 apps, release_items, deleted_apps, app_backups, and app_assets.
 * Ambiguous objects (e.g. unparsed paths or unlinked uploads outside standard app folders) are NEVER marked safeToDelete.
 */
export function classifyR2ApkObject(params: {
  key: string;
  size: number;
  uploadedAt?: string | Date | null;
  apps: any[];
  deletedAppIds: Set<string>;
  backups: any[];
  assets: any[];
}): ClassifiedR2ApkObject {
  const key = cleanR2ObjectKey(params.key);
  const uploadedIso = params.uploadedAt ? new Date(params.uploadedAt).toISOString() : null;
  const sizeFormatted = formatBytesCompact(params.size || 0);

  const appById = new Map<string, any>();
  const currentKeyToApp = new Map<string, any>();
  const versionKeyToApp = new Map<string, any>();
  const backupKeyToBackup = new Map<string, any>();
  const assetKeyToAppId = new Map<string, string>();

  for (const app of params.apps || []) {
    if (!app) continue;
    const idLower = String(app.id || "").trim().toLowerCase();
    if (idLower) appById.set(idLower, app);
    if (app.slug) appById.set(String(app.slug).trim().toLowerCase(), app);

    const k1 = cleanR2ObjectKey(app.apk_object_key ?? app.apkObjectKey);
    const k2 = cleanR2ObjectKey(app.apk_storage_path ?? app.apkStoragePath);
    if (k1) currentKeyToApp.set(k1, app);
    if (k2) currentKeyToApp.set(k2, app);

    const releases = parseJsonSafe<any[]>(app.release_items ?? app.releaseItems, []);
    if (Array.isArray(releases)) {
      for (const rel of releases) {
        const rk = cleanR2ObjectKey(rel?.apkObjectKey ?? rel?.apk_object_key ?? rel?.apkStoragePath ?? rel?.apk_storage_path);
        if (rk) versionKeyToApp.set(rk, app);
      }
    }
  }

  for (const b of params.backups || []) {
    const bk = cleanR2ObjectKey(b?.apk_object_key ?? b?.apkObjectKey);
    if (bk) backupKeyToBackup.set(bk, b);
  }

  for (const a of params.assets || []) {
    const ak = cleanR2ObjectKey(a?.r2_key ?? a?.r2Key);
    if (ak && a?.app_id) assetKeyToAppId.set(ak, String(a.app_id).trim().toLowerCase());
  }

  // 1. Direct match as active or soft-deleted app's current APK
  const currentApp = currentKeyToApp.get(key);
  if (currentApp) {
    const idLower = String(currentApp.id || "").toLowerCase();
    const isSoftDeleted =
      String(currentApp.status || "").toLowerCase() === "deleted" ||
      params.deletedAppIds.has(idLower);

    if (isSoftDeleted) {
      return {
        key,
        size: params.size,
        sizeFormatted,
        uploadedAt: uploadedIso,
        classification: "soft_deleted_app",
        safeToDelete: false,
        linkedAppId: currentApp.id,
        linkedAppName: currentApp.name || currentApp.id,
        reason: "Belongs to an app currently in Recycle Bin (recoverable until permanently deleted).",
      };
    }

    return {
      key,
      size: params.size,
      sizeFormatted,
      uploadedAt: uploadedIso,
      classification: "active_current",
      safeToDelete: false,
      linkedAppId: currentApp.id,
      linkedAppName: currentApp.name || currentApp.id,
      reason: "Active primary APK for live application.",
    };
  }

  // 2. Direct match in release_items version history
  const versionApp = versionKeyToApp.get(key);
  if (versionApp) {
    const idLower = String(versionApp.id || "").toLowerCase();
    const isSoftDeleted =
      String(versionApp.status || "").toLowerCase() === "deleted" ||
      params.deletedAppIds.has(idLower);

    return {
      key,
      size: params.size,
      sizeFormatted,
      uploadedAt: uploadedIso,
      classification: isSoftDeleted ? "soft_deleted_app" : "active_version",
      safeToDelete: false,
      linkedAppId: versionApp.id,
      linkedAppName: versionApp.name || versionApp.id,
      reason: isSoftDeleted
        ? "Version history APK for app in Recycle Bin."
        : "Published release version in app release history.",
    };
  }

  // 3. Direct match in app_backups or app_assets
  const backupRow = backupKeyToBackup.get(key);
  if (backupRow) {
    const bAppId = String(backupRow.app_id || "").toLowerCase();
    const linked = appById.get(bAppId);
    return {
      key,
      size: params.size,
      sizeFormatted,
      uploadedAt: uploadedIso,
      classification: "backup_version",
      safeToDelete: false,
      linkedAppId: backupRow.app_id,
      linkedAppName: linked?.name || backupRow.app_id,
      reason: `Preserved rollback backup snapshot (v${backupRow.version || "?"}).`,
    };
  }

  const assetAppId = assetKeyToAppId.get(key);
  if (assetAppId && appById.has(assetAppId)) {
    const linked = appById.get(assetAppId);
    return {
      key,
      size: params.size,
      sizeFormatted,
      uploadedAt: uploadedIso,
      classification: "active_version",
      safeToDelete: false,
      linkedAppId: linked.id,
      linkedAppName: linked.name || linked.id,
      reason: "Tracked in app_assets table for existing app.",
    };
  }

  // 4. Inspect R2 folder structure: apps/{folderId}/... or appstore/apps/{folderId}/...
  const folderId = extractAppFolderIdFromKey(key);
  if (!folderId) {
    return {
      key,
      size: params.size,
      sizeFormatted,
      uploadedAt: uploadedIso,
      classification: "ambiguous",
      safeToDelete: false,
      linkedAppId: null,
      linkedAppName: null,
      reason: "Unrecognized R2 path outside app folders — manual inspection required before deletion.",
    };
  }

  const folderIdLower = folderId.toLowerCase();
  if (params.deletedAppIds.has(folderIdLower)) {
    const softRow = appById.get(folderIdLower);
    return {
      key,
      size: params.size,
      sizeFormatted,
      uploadedAt: uploadedIso,
      classification: "soft_deleted_app",
      safeToDelete: false,
      linkedAppId: softRow?.id || folderId,
      linkedAppName: softRow?.name || folderId,
      reason: "Stored under soft-deleted app folder (still in Recycle Bin).",
    };
  }

  if (appById.has(folderIdLower)) {
    const ownerApp = appById.get(folderIdLower);
    // The app exists, yet this APK key is NOT current APK, NOT in release_items, NOT in app_backups, NOT in app_assets.
    return {
      key,
      size: params.size,
      sizeFormatted,
      uploadedAt: uploadedIso,
      classification: "confirmed_orphan",
      safeToDelete: true,
      linkedAppId: ownerApp.id,
      linkedAppName: ownerApp.name || ownerApp.id,
      reason: `Superseded or abandoned APK under "${ownerApp.name || ownerApp.id}" (unreferenced in current APK, releases, or backups).`,
    };
  }

  // Folder ID does not exist in active apps OR deleted_apps -> safe confirmed orphan leftover
  return {
    key,
    size: params.size,
    sizeFormatted,
    uploadedAt: uploadedIso,
    classification: "confirmed_orphan",
    safeToDelete: true,
    linkedAppId: folderId,
    linkedAppName: null,
    reason: `Orphaned APK for deleted/non-existent app "${folderId}" (not present in D1 apps or Recycle Bin).`,
  };
}
