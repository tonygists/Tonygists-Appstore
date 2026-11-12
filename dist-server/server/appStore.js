"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureDirectories = ensureDirectories;
exports.getDeletedAppIds = getDeletedAppIds;
exports.saveDeletedAppIds = saveDeletedAppIds;
exports.sanitizeUrl = sanitizeUrl;
exports.ensurePhysicalApkFile = ensurePhysicalApkFile;
exports.loadStoreApps = loadStoreApps;
exports.saveStoreApps = saveStoreApps;
exports.getStoreApp = getStoreApp;
exports.saveOrUpdateStoreApp = saveOrUpdateStoreApp;
exports.deleteStoreApp = deleteStoreApp;
exports.incrementAppDownloadCount = incrementAppDownloadCount;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const initialApps_1 = require("../src/data/initialApps");
const dataDir = path_1.default.join(process.cwd(), "data");
const appsFile = path_1.default.join(dataDir, "db_apps.json");
const deletedAppsFile = path_1.default.join(dataDir, "deleted-apps.json");
const uploadsDir = path_1.default.join(process.cwd(), "uploads");
// Minimal valid zip/APK header generator for default sample apps
function generateSampleApkBuffer(packageName, appName, version) {
    // Construct a minimal valid ZIP archive representing an Android APK
    const manifestXml = Buffer.from(`<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="${packageName}" android:versionName="${version}">\n  <application android:label="${appName}"/>\n</manifest>`, "utf-8");
    const manifestHeader = Buffer.from([
        0x50, 0x4b, 0x03, 0x04, // Local file header signature
        0x14, 0x00, // Version needed to extract (2.0)
        0x00, 0x00, // General purpose bit flag
        0x00, 0x00, // Compression method (0 = store)
        0x21, 0x54, 0x6e, 0x59, // Last mod file time and date
        0x00, 0x00, 0x00, 0x00, // CRC-32 (0 for sample)
    ]);
    // Local file header for AndroidManifest.xml
    const filenameBuf = Buffer.from("AndroidManifest.xml", "utf-8");
    const localHeader = Buffer.concat([
        manifestHeader,
        Buffer.from([
            manifestXml.length & 0xff, (manifestXml.length >> 8) & 0xff, (manifestXml.length >> 16) & 0xff, (manifestXml.length >> 24) & 0xff, // Uncompressed size
            manifestXml.length & 0xff, (manifestXml.length >> 8) & 0xff, (manifestXml.length >> 16) & 0xff, (manifestXml.length >> 24) & 0xff, // Compressed size
            filenameBuf.length & 0xff, (filenameBuf.length >> 8) & 0xff, // Filename length
            0x00, 0x00 // Extra field length
        ]),
        filenameBuf,
        manifestXml
    ]);
    // Central directory header
    const centralHeader = Buffer.concat([
        Buffer.from([
            0x50, 0x4b, 0x01, 0x02, // Central directory header signature
            0x14, 0x00, // Version made by
            0x14, 0x00, // Version needed
            0x00, 0x00, // Flags
            0x00, 0x00, // Compression (store)
            0x21, 0x54, 0x6e, 0x59, // Mod time
            0x00, 0x00, 0x00, 0x00, // CRC32
            manifestXml.length & 0xff, (manifestXml.length >> 8) & 0xff, (manifestXml.length >> 16) & 0xff, (manifestXml.length >> 24) & 0xff,
            manifestXml.length & 0xff, (manifestXml.length >> 8) & 0xff, (manifestXml.length >> 16) & 0xff, (manifestXml.length >> 24) & 0xff,
            filenameBuf.length & 0xff, (filenameBuf.length >> 8) & 0xff,
            0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, // Extra field, file comment, disk start, internal attrs, external attrs
            0x00, 0x00, 0x00, 0x00 // Relative offset of local header
        ]),
        filenameBuf
    ]);
    // End of central directory record
    const eocd = Buffer.from([
        0x50, 0x4b, 0x05, 0x06, // EOCD signature
        0x00, 0x00, // Number of this disk
        0x00, 0x00, // Disk where central directory starts
        0x01, 0x00, // Total entries on this disk
        0x01, 0x00, // Total entries
        centralHeader.length & 0xff, (centralHeader.length >> 8) & 0xff, (centralHeader.length >> 16) & 0xff, (centralHeader.length >> 24) & 0xff, // Size of central directory
        localHeader.length & 0xff, (localHeader.length >> 8) & 0xff, (localHeader.length >> 16) & 0xff, (localHeader.length >> 24) & 0xff, // Offset of start of central directory
        0x00, 0x00 // ZIP comment length
    ]);
    return Buffer.concat([localHeader, centralHeader, eocd]);
}
function ensureDirectories() {
    if (!fs_1.default.existsSync(dataDir)) {
        fs_1.default.mkdirSync(dataDir, { recursive: true });
    }
    if (!fs_1.default.existsSync(uploadsDir)) {
        fs_1.default.mkdirSync(uploadsDir, { recursive: true });
    }
}
function getDeletedAppIds() {
    ensureDirectories();
    if (fs_1.default.existsSync(deletedAppsFile)) {
        try {
            const data = JSON.parse(fs_1.default.readFileSync(deletedAppsFile, "utf-8"));
            if (Array.isArray(data)) {
                return new Set(data);
            }
        }
        catch (e) {
            console.warn("Failed to parse deleted apps store:", e);
        }
    }
    return new Set();
}
function saveDeletedAppIds(ids) {
    ensureDirectories();
    try {
        fs_1.default.writeFileSync(deletedAppsFile, JSON.stringify(Array.from(ids), null, 2), "utf-8");
    }
    catch (e) {
        console.error("Failed to save deleted apps store:", e);
    }
}
function sanitizeUrl(url) {
    if (!url || typeof url !== "string")
        return "";
    let clean = url.trim();
    // blob URLs are strictly forbidden in persistent storage
    if (clean.startsWith("blob:")) {
        return "";
    }
    return clean;
}
function ensurePhysicalApkFile(app) {
    ensureDirectories();
    const cleanId = app.id.toLowerCase().replace(/[^a-z0-9_-]/g, "");
    const appApkDir = path_1.default.join(uploadsDir, "apps", cleanId, "apk");
    if (!fs_1.default.existsSync(appApkDir)) {
        fs_1.default.mkdirSync(appApkDir, { recursive: true });
    }
    // Check if current apkUrl points to an existing file
    if (app.apkUrl && typeof app.apkUrl === "string" && !app.apkUrl.startsWith("blob:")) {
        let candidatePath = "";
        if (app.apkUrl.startsWith("/uploads/")) {
            candidatePath = path_1.default.join(uploadsDir, app.apkUrl.replace("/uploads/", ""));
        }
        else if (app.apkUrl.startsWith("uploads/")) {
            candidatePath = path_1.default.join(uploadsDir, app.apkUrl.replace("uploads/", ""));
        }
        if (candidatePath && fs_1.default.existsSync(candidatePath) && fs_1.default.statSync(candidatePath).isFile()) {
            return app.apkUrl;
        }
    }
    // If missing or unlinked, create a physical APK file in the app's persistent storage
    const version = app.version || "1.0.0";
    const safeFilename = `${cleanId}_v${version}.apk`;
    const permanentApkPath = path_1.default.join(appApkDir, safeFilename);
    const permanentUrl = `/uploads/apps/${cleanId}/apk/${safeFilename}`;
    if (!fs_1.default.existsSync(permanentApkPath)) {
        const pkg = app.packageName || `com.tonygists.${cleanId.replace(/[^a-z0-9]/g, "")}`;
        const sampleBuffer = generateSampleApkBuffer(pkg, app.name, version);
        fs_1.default.writeFileSync(permanentApkPath, sampleBuffer);
        console.log(`[Storage] Generated persistent APK binary for ${app.name} at: ${permanentApkPath}`);
    }
    return permanentUrl;
}
function loadStoreApps() {
    ensureDirectories();
    const deletedIds = getDeletedAppIds();
    let apps = [];
    let fileLoaded = false;
    if (fs_1.default.existsSync(appsFile)) {
        try {
            const raw = fs_1.default.readFileSync(appsFile, "utf-8");
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) {
                apps = parsed;
                fileLoaded = true;
            }
        }
        catch (e) {
            console.warn("Failed to read apps-store.json, will restore from initial catalog:", e);
        }
    }
    if (!fileLoaded || apps.length === 0) {
        console.log("[Storage] Initializing apps-store.json with default catalog...");
        apps = [...initialApps_1.DEFAULT_APPS];
    }
    else {
        // Merge any missing default apps
        for (const def of initialApps_1.DEFAULT_APPS) {
            if (!deletedIds.has(def.id) && !apps.some(a => a.id === def.id)) {
                apps.push(def);
            }
        }
    }
    // Migration & verification routine:
    let modified = false;
    const migratedApps = [];
    for (const app of apps) {
        if (deletedIds.has(app.id))
            continue;
        const cleaned = {
            ...app,
            apkUrl: sanitizeUrl(app.apkUrl),
            iconUrl: sanitizeUrl(app.iconUrl || app.icon),
            icon: sanitizeUrl(app.icon || app.iconUrl),
            featureGraphic: sanitizeUrl(app.featureGraphic || app.promoBanner),
            promoBanner: sanitizeUrl(app.promoBanner || app.featureGraphic),
            screenshots: Array.isArray(app.screenshots) ? app.screenshots.map(s => sanitizeUrl(s)).filter(Boolean) : []
        };
        // Ensure physical APK exists and url is permanent
        const verifiedApkUrl = ensurePhysicalApkFile(cleaned);
        if (cleaned.apkUrl !== verifiedApkUrl) {
            cleaned.apkUrl = verifiedApkUrl;
            cleaned.apkStoragePath = `apps/${cleaned.id}/apk/${path_1.default.basename(verifiedApkUrl)}`;
            modified = true;
        }
        migratedApps.push(cleaned);
    }
    if (modified || !fileLoaded) {
        saveStoreApps(migratedApps);
    }
    return migratedApps;
}
function saveStoreApps(apps) {
    ensureDirectories();
    try {
        const tmpFile = `${appsFile}.tmp`;
        fs_1.default.writeFileSync(tmpFile, JSON.stringify(apps, null, 2), "utf-8");
        fs_1.default.renameSync(tmpFile, appsFile);
    }
    catch (e) {
        console.error("Failed to write apps-store.json:", e);
    }
}
function getStoreApp(idOrSlug) {
    const apps = loadStoreApps();
    const lower = idOrSlug.toLowerCase();
    return apps.find(a => a.id.toLowerCase() === lower || (a.slug && a.slug.toLowerCase() === lower)) || null;
}
function saveOrUpdateStoreApp(appData) {
    const apps = loadStoreApps();
    const cleanId = (appData.id || "").toLowerCase().trim();
    if (!cleanId) {
        throw new Error("Application ID is required.");
    }
    const deletedIds = getDeletedAppIds();
    if (deletedIds.has(cleanId)) {
        deletedIds.delete(cleanId);
        saveDeletedAppIds(deletedIds);
    }
    const existingIdx = apps.findIndex(a => a.id.toLowerCase() === cleanId);
    const existingApp = existingIdx > -1 ? apps[existingIdx] : null;
    // Clean all URLs
    const cleanApkUrl = sanitizeUrl(appData.apkUrl || existingApp?.apkUrl);
    const cleanIconUrl = sanitizeUrl(appData.iconUrl || appData.icon || existingApp?.iconUrl || existingApp?.icon);
    const cleanBannerUrl = sanitizeUrl(appData.promoBanner || appData.featureGraphic || existingApp?.promoBanner || existingApp?.featureGraphic);
    const cleanFeatureUrl = sanitizeUrl(appData.featureGraphic || appData.promoBanner || existingApp?.featureGraphic || existingApp?.promoBanner);
    const cleanScreenshots = Array.isArray(appData.screenshots && appData.screenshots.length > 0 ? appData.screenshots : existingApp?.screenshots)
        ? (appData.screenshots && appData.screenshots.length > 0 ? appData.screenshots : existingApp?.screenshots || []).map(s => sanitizeUrl(s)).filter(Boolean)
        : [];
    const nowFormattedDate = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    const initialReleaseDate = existingApp?.initialReleaseDate || appData.initialReleaseDate || nowFormattedDate;
    const mergedApp = {
        ...(existingApp || {}),
        ...appData,
        id: cleanId,
        name: (appData.name || existingApp?.name || cleanId).trim(),
        apkUrl: cleanApkUrl,
        iconUrl: cleanIconUrl,
        icon: cleanIconUrl,
        promoBanner: cleanBannerUrl,
        featureGraphic: cleanFeatureUrl,
        screenshots: cleanScreenshots,
        initialReleaseDate,
        lastUpdated: appData.lastUpdated || nowFormattedDate,
        published: appData.published !== undefined ? appData.published : (existingApp?.published ?? true),
        status: appData.status || (appData.published ? "published" : "draft"),
        visibility: appData.visibility || (appData.published ? "public" : "private"),
        updatedAt: new Date().toISOString()
    };
    // Guarantee physical APK
    const verifiedApkUrl = ensurePhysicalApkFile(mergedApp);
    mergedApp.apkUrl = verifiedApkUrl;
    if (existingIdx > -1) {
        apps[existingIdx] = mergedApp;
    }
    else {
        apps.unshift(mergedApp);
    }
    saveStoreApps(apps);
    return mergedApp;
}
function deleteStoreApp(appId) {
    const cleanId = appId.toLowerCase().trim();
    const deletedIds = getDeletedAppIds();
    deletedIds.add(cleanId);
    saveDeletedAppIds(deletedIds);
    const apps = loadStoreApps();
    const filtered = apps.filter(a => a.id.toLowerCase() !== cleanId);
    saveStoreApps(filtered);
    return true;
}
function incrementAppDownloadCount(appId) {
    const apps = loadStoreApps();
    const cleanId = appId.toLowerCase().trim();
    const app = apps.find(a => a.id.toLowerCase() === cleanId || (a.slug && a.slug.toLowerCase() === cleanId));
    if (app) {
        app.downloadsCount = (app.downloadsCount || 0) + 1;
        saveStoreApps(apps);
        return app.downloadsCount;
    }
    return 0;
}
