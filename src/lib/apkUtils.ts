/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Developed by Tonygists
 */

import { AppDetails } from "../types";
import { safeTrim } from "./safeTrim";

export { safeTrim };

export const GOOGLE_DRIVE_APK_FOLDER_ID = "1KwJ8zwguyJWHgEZrLIAF_j3t49-f2s6y";

/**
 * Checks if the given string represents a Google Drive folder rather than an individual APK file.
 */
export function isGoogleDriveFolder(input?: string | null): boolean {
  const trimmed = safeTrim(input);
  if (!trimmed) return false;
  
  if (trimmed === GOOGLE_DRIVE_APK_FOLDER_ID) return true;
  if (trimmed.includes("/folders/")) return true;
  if (trimmed.includes("drive.google.com/drive/u/") && !trimmed.includes("/file/d/")) return true;
  return false;
}

/**
 * Robust Google Drive File ID parser.
 * Accepts any Google Drive URL format or a raw File ID.
 * Returns the extracted File ID, or empty string if invalid or if a folder URL is passed.
 */
export function extractGoogleDriveFileId(input?: string | null): string {
  const trimmed = safeTrim(input);
  if (!trimmed) return "";

  // Reject folder URLs or known folder IDs
  if (isGoogleDriveFolder(trimmed)) {
    return "";
  }

  // Format 1: /file/d/FILE_ID (supports /view, ?usp=sharing, etc.)
  const fileDMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]{20,})/);
  if (fileDMatch && fileDMatch[1]) {
    return fileDMatch[1];
  }

  // Format 2: id=FILE_ID or &id=FILE_ID (supports /open?id=..., /uc?id=..., /download?id=...)
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{20,})/);
  if (idParamMatch && idParamMatch[1]) {
    return idParamMatch[1];
  }

  // Format 3: Raw file ID (alphanumeric with underscores/hyphens, length >= 20)
  if (/^[a-zA-Z0-9_-]{20,70}$/.test(trimmed) && !trimmed.startsWith("http")) {
    return trimmed;
  }

  return "";
}

/**
 * Validates if the input is a valid Google Drive APK URL or raw File ID.
 */
export function isValidGoogleDriveApkInput(input?: string | null): boolean {
  const trimmed = safeTrim(input);
  if (!trimmed) return false;
  if (isGoogleDriveFolder(trimmed)) return false;
  return Boolean(extractGoogleDriveFileId(trimmed));
}

/**
 * Constructs a direct-download Google Drive URL for an APK using its file ID.
 */
export function constructGoogleDriveDirectUrl(fileId?: string | null): string {
  const cleanId = extractGoogleDriveFileId(fileId) || safeTrim(fileId);
  if (!cleanId) return "";
  return `https://drive.usercontent.google.com/download?id=${cleanId}&export=download`;
}

/**
 * Constructs a direct usercontent download URL for Google Drive APK files.
 */
export function constructGoogleDriveUserContentUrl(fileId?: string | null): string {
  const cleanId = extractGoogleDriveFileId(fileId) || safeTrim(fileId);
  if (!cleanId) return "";
  return `https://drive.usercontent.google.com/download?id=${cleanId}&export=download`;
}

/**
 * Formats Google Drive sharing links into direct-download links
 * and validates external HTTP/HTTPS URLs.
 */
export function getFormattedExternalApkUrl(url?: string | null): string {
  const trimmed = safeTrim(url);
  if (!trimmed) return "";

  // Reject unsafe schemes for security
  if (/^(javascript|data|blob|file):/i.test(trimmed)) {
    return "";
  }

  // Check if input is a raw Google Drive File ID
  if (/^[a-zA-Z0-9_-]{20,70}$/.test(trimmed) && !trimmed.startsWith("http")) {
    return `https://drive.usercontent.google.com/download?id=${trimmed}&export=download`;
  }

  // Handle Google Drive links
  const extractedId = extractGoogleDriveFileId(trimmed);
  if (extractedId) {
    return `https://drive.usercontent.google.com/download?id=${extractedId}&export=download`;
  }

  // Preserve non-Google-Drive valid HTTP/HTTPS URLs
  if (/^https?:\/\//i.test(trimmed)) {
    // Normalize Dropbox URLs to dl=1 for direct downloadable file access
    if (trimmed.includes("dropbox.com")) {
      try {
        const u = new URL(trimmed);
        u.searchParams.set("dl", "1");
        return u.toString();
      } catch (_) {}
    }
    return trimmed;
  }

  return "";
}

/**
 * Formats Google Drive sharing/viewer URLs into direct image-viewing URLs.
 * Consumes 0 server bandwidth, direct client-to-Google CDN handoff.
 */
export function getFormattedImageUrl(url?: string | null): string {
  const trimmed = safeTrim(url);
  if (!trimmed) return "";

  // Format Cloudflare R2 custom domain
  const cleanTrimmed = trimmed.replace(/^https?:\/\//i, "");
  if (cleanTrimmed.startsWith("download.tonygists.name.ng/")) {
    return `https://${cleanTrimmed}`;
  }

  if (trimmed.startsWith("apps/") || trimmed.startsWith("icons/") || trimmed.startsWith("screenshots/") || trimmed.startsWith("banner/") || trimmed.startsWith("feature/")) {
    return `https://download.tonygists.name.ng/${trimmed.replace(/^\/+/, "")}`;
  }

  if (trimmed.startsWith("uploads/")) {
    return `/${trimmed}`;
  }

  // Base64, relative uploads, or already direct routes
  if (trimmed.startsWith("data:") || trimmed.startsWith("/")) {
    return trimmed;
  }

  // Handle Google Drive links
  // Pattern 1: /file/d/FILE_ID
  const fileDMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileDMatch && fileDMatch[1]) {
    return `https://drive.google.com/thumbnail?id=${fileDMatch[1]}&sz=w1200`;
  }

  // Pattern 2: drive.google.com with id= query param
  if (trimmed.includes("drive.google.com") || trimmed.includes("drive.usercontent.google.com")) {
    const idMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (idMatch && idMatch[1]) {
      return `https://drive.google.com/thumbnail?id=${idMatch[1]}&sz=w1200`;
    }
  }

  return trimmed;
}

/**
 * Determines whether an application uses an external APK source (e.g. Google Drive)
 * vs an internal server-uploaded binary.
 */
export function isExternalApk(app?: Partial<AppDetails> | null): boolean {
  if (!app) return false;
  if ((app as any).apkSource === "external") return true;
  const url = safeTrim(app.apkUrl);
  if (url) {
    if (
      (url.startsWith("http://") || url.startsWith("https://")) &&
      !url.includes("/api/apps/") &&
      !url.includes("/uploads/")
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Computes appropriate filename for APK download.
 */
export function getApkFileName(app?: Partial<AppDetails> | null): string {
  if (!app) return "application.apk";
  const safeName = safeTrim((app as any).apkFileName);
  if (safeName) {
    return safeName.endsWith(".apk") ? safeName : `${safeName}.apk`;
  }
  const rawAppName = safeTrim(app.name);
  const cleanName = rawAppName ? rawAppName.replace(/[^a-zA-Z0-9_-]+/g, "_") : safeTrim(app.id) || "app";
  return `${cleanName}_v${safeTrim(app.version) || "1.0"}.apk`;
}

/**
 * Triggers direct browser navigation/download to an external APK URL.
 * Does NOT proxy, fetch, route, or copy through Tonygists App Store backend or Firebase.
 */
export function triggerDirectApkDownload(url: string, fileName?: string): boolean {
  const formattedUrl = getFormattedExternalApkUrl(url);
  if (!formattedUrl) {
    console.warn("APK download link is not available or invalid. Please check the external APK URL in the admin panel or Google Drive sharing permissions.");
    return false;
  }

  const link = document.createElement("a");
  link.href = formattedUrl;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  if (fileName) {
    link.download = fileName;
  }
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  return true;
}

/**
 * Detects whether a package name is a Chrome/Chromium generated WebAPK package name.
 * Generated WebAPK packages typically start with "org.chromium.webapk." (e.g. org.chromium.webapk.afeee7f4bf4bcfbd3_v2).
 */
export function isWebApkPackage(packageName?: string | null): boolean {
  if (!packageName || typeof packageName !== "string") return false;
  const clean = packageName.trim().toLowerCase();
  return clean.startsWith("org.chromium.webapk.") || clean.includes("webapk");
}

/**
 * Generates a unique collision-safe application ID for WebAPK packages.
 * For example, given "SME Accounting", produces "sme-accounting" or "sme-accounting-x7y8z" if existing.
 */
export function generateWebApkAppId(appName?: string | null, existingIds: string[] | Set<string> = new Set()): string {
  const existingSet = existingIds instanceof Set ? existingIds : new Set(existingIds);
  const base = (appName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const prefix = base || "app";
  if (!existingSet.has(prefix)) {
    return prefix;
  }
  const randomSuffix = Math.random().toString(36).substring(2, 8);
  return `${prefix}-${randomSuffix}`;
}

/**
 * Validates package name uniqueness for APK uploads according to rules:
 * 1. Native APKs (e.g. com.example.app): must have unique package name across all other apps.
 * 2. WebAPKs (e.g. org.chromium.webapk.*): should NOT be rejected for matching another WebAPK package,
 *    because Chrome assigns the same or similar generated wrapper package names.
 *    Instead, uniqueness is enforced by unique application ID and APK file hash.
 */
export function validatePackageUniqueness(
  packageName: string,
  appId: string,
  allApps: Array<{ id: string; name?: string; packageName?: string }>
): { valid: boolean; duplicateApp?: { id: string; name?: string; packageName?: string }; isUpdate?: boolean; error?: string; isWebApk: boolean } {
  const cleanPkg = (packageName || "").trim().toLowerCase();
  const cleanId = (appId || "").trim().toLowerCase();
  const isWebApk = isWebApkPackage(cleanPkg);

  if (!cleanPkg) {
    return { valid: true, isWebApk: false };
  }

  if (isWebApk) {
    // WebAPKs share generated package wrappers like org.chromium.webapk.afeee7f4bf4bcfbd3_v2.
    // They are valid and do not collide at the package name level.
    return { valid: true, isWebApk: true };
  }

  // Native Android APK: check for existing matching package
  const matching = allApps.find(a => 
    a.packageName &&
    !isWebApkPackage(a.packageName) &&
    a.packageName.trim().toLowerCase() === cleanPkg
  );

  if (matching) {
    // If the package matches an existing app, this is an update to that app!
    const isSameApp = matching.id.toLowerCase() === cleanId || 
                      matching.id.toLowerCase().replace(/_/g, "-") === cleanId.replace(/_/g, "-") ||
                      cleanId.includes(matching.id.toLowerCase()) ||
                      matching.id.toLowerCase().includes(cleanId);
    return {
      valid: true,
      duplicateApp: matching,
      isUpdate: true,
      isWebApk: false
    };
  }

  return { valid: true, isWebApk: false };
}

/**
 * Safely formats byte counts into human-readable units (B, KB, MB, GB, TB).
 * Robust against null, undefined, NaN, empty strings, numbers, strings, and zero/negative values.
 */
export function formatBytes(bytes?: number | string | null, decimals: number = 1): string {
  if (bytes === undefined || bytes === null || bytes === "") {
    return "0 B";
  }
  const num = typeof bytes === "string" ? parseFloat(bytes) : Number(bytes);
  if (isNaN(num) || !isFinite(num) || num <= 0) {
    return "0 B";
  }

  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(num) / Math.log(k));
  if (i <= 0) {
    return `${Math.round(num)} B`;
  }
  const unitIndex = Math.min(i, sizes.length - 1);
  const val = num / Math.pow(k, unitIndex);
  const formatted = val % 1 === 0 ? val.toString() : val.toFixed(dm);
  return `${formatted} ${sizes[unitIndex]}`;
}

/**
 * Parses version name and integer version code from APK filenames.
 * Handles patterns such as:
 * - Tonygists_Radio_P_tonygists.radio_V_v2.1.apk -> versionName: "2.1.0", versionCode: 201
 * - Facebook_Lite_v340.0.0.8.apk -> versionName: "340.0.0.8", versionCode: 3400000
 * - Telegram_v10.2.1.apk -> versionName: "10.2.1", versionCode: 100201
 * - App_v2.apk -> versionName: "2.0.0", versionCode: 2
 */
export function parseVersionFromName(filename: string): { versionName?: string; versionCode?: number } {
  if (!filename || typeof filename !== "string") return {};

  const cleanName = filename.replace(/\.apk$/i, "").trim();

  // Regex patterns ordered from specific to general
  const versionPatterns = [
    /[vV][_-]?[vV]?[_-]?(\d+(?:[\._]\d+)+)/, // matches V_v2.1, v2.1, V-v2.1, v2_1
    /[vV][_-]?[vV]?[_-]?(\d+)/,               // matches V_v2, v2, V2
    /version[_-]?(\d+(?:[\._]\d+)*)/i,       // matches version2.1, version_2
    /[\._-][vV]?(\d+[\._]\d+(?:[\._]\d+)*)/i, // matches _2.1, .2.1, -2.1.0
    /[\._-][vV](\d+)/i                       // matches _v2, -v2
  ];

  for (const pattern of versionPatterns) {
    const match = cleanName.match(pattern);
    if (match && match[1]) {
      let rawVer = match[1].replace(/_/g, ".");
      const parts = rawVer.split(".").map(p => parseInt(p, 10) || 0);
      let vCode = 1;
      if (parts.length === 1) {
        vCode = parts[0];
        rawVer = `${parts[0]}.0.0`;
      } else if (parts.length === 2) {
        vCode = parts[0] * 100 + parts[1];
        rawVer = `${parts[0]}.${parts[1]}.0`;
      } else if (parts.length >= 3) {
        vCode = parts[0] * 10000 + parts[1] * 100 + parts[2];
      }
      return { versionName: rawVer, versionCode: vCode };
    }
  }

  return {};
}



