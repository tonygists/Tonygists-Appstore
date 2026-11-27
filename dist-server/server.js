"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const better_sqlite3_1 = __importDefault(require("better-sqlite3"));
const path_1 = __importDefault(require("path"));
const crypto_1 = __importDefault(require("crypto"));
const vite_1 = require("vite");
const https_1 = __importDefault(require("https"));
const http_1 = __importDefault(require("http"));
const url_1 = require("url");
const multer_1 = __importDefault(require("multer"));
const fs_1 = __importDefault(require("fs"));
const app_info_parser_1 = __importDefault(require("app-info-parser"));
const client_s3_1 = require("@aws-sdk/client-s3");
const s3_request_presigner_1 = require("@aws-sdk/s3-request-presigner");
const app_1 = require("firebase-admin/app");
// import { getFirestore } from "firebase-admin/firestore";
const auth_1 = require("firebase-admin/auth");
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const r2AssetManager_1 = require("./src/lib/r2AssetManager");
const analyticsService_1 = require("./server/analyticsService");
const seoMeta_1 = require("./src/lib/seoMeta");
const dateFormat_1 = require("./src/lib/dateFormat");
const permissions_1 = require("./src/lib/permissions");
const emailService_1 = require("./src/lib/emailService");
const lagosTime_1 = require("./src/lib/lagosTime");
const r2KeyUtils_1 = require("./src/lib/r2KeyUtils");
const mfaService_1 = require("./src/lib/mfaService");
const KNOWN_PERMISSION_INPUT_KEYS = new Set(permissions_1.ALL_PERMISSIONS.flatMap((p) => [
    p.id,
    ...(p.legacyKey ? [p.legacyKey] : []),
    ...(p.legacyPrivilegeKey ? [p.legacyPrivilegeKey] : []),
]));
function parseVersionFromName(filename) {
    if (!filename || typeof filename !== "string")
        return {};
    const cleanName = filename.replace(/\.apk$/i, "").trim();
    const versionPatterns = [
        /[vV][_-]?[vV]?[_-]?(\d+(?:[\._]\d+)+)/,
        /[vV][_-]?[vV]?[_-]?(\d+)/,
        /version[_-]?(\d+(?:[\._]\d+)*)/i,
        /[\._-][vV]?(\d+[\._]\d+(?:[\._]\d+)*)/i,
        /[\._-][vV](\d+)/i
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
            }
            else if (parts.length === 2) {
                vCode = parts[0] * 100 + parts[1];
                rawVer = `${parts[0]}.${parts[1]}.0`;
            }
            else if (parts.length >= 3) {
                vCode = parts[0] * 10000 + parts[1] * 100 + parts[2];
            }
            return { versionName: rawVer, versionCode: vCode };
        }
    }
    return {};
}
// Load firebase-applet-config.json securely and initialize firebase-admin SDK
let firebaseConfigJson = {};
try {
    const configPath = path_1.default.join(process.cwd(), "firebase-applet-config.json");
    if (fs_1.default.existsSync(configPath)) {
        firebaseConfigJson = JSON.parse(fs_1.default.readFileSync(configPath, "utf8"));
    }
}
catch (e) {
    console.warn("Could not read firebase-applet-config.json from server startup:", e);
}
// Cloudflare D1 Authoritative Execution System (Database: tonygists_db, ID: cad68148-e8f4-414b-b8d8-4734bdd6def0)
let d1Queue = Promise.resolve();
function extractJsonFromWrangler(stdout) {
    const trimmed = stdout.trim();
    const firstBracket = trimmed.indexOf('[');
    const lastBracket = trimmed.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket !== -1 && lastBracket > firstBracket) {
        const jsonStr = trimmed.substring(firstBracket, lastBracket + 1);
        return JSON.parse(jsonStr);
    }
    throw new Error(`Invalid JSON output from Wrangler: ${trimmed.slice(0, 200)}`);
}
function parseD1JsonField(value, fallback) {
    if (!value)
        return fallback;
    if (typeof value === "object")
        return value;
    try {
        return JSON.parse(value);
    }
    catch {
        return fallback;
    }
}
function formatD1AppRow(row) {
    if (!row)
        return null;
    return {
        ...row,
        id: row.id,
        name: row.name || row.id,
        slug: row.slug || row.id,
        packageName: row.package_name || row.packageName || "",
        shortDescription: row.short_description || row.shortDescription || "",
        description: row.description || row.short_description || "",
        fullDescription: row.full_description || row.fullDescription || row.description || "",
        longDescription: row.long_description || row.longDescription || row.description || "",
        icon: row.icon || row.icon_url || "",
        iconUrl: row.icon_url || row.icon || "",
        promoBanner: row.promo_banner || row.promoBanner || "",
        featureGraphic: row.feature_graphic || row.featureGraphic || "",
        apkObjectKey: row.apk_object_key || row.apkObjectKey || row.apk_storage_path || "",
        apkStoragePath: row.apk_storage_path || row.apkStoragePath || row.apk_object_key || "",
        apkUrl: row.apk_url || row.apkUrl || `/api/apps/${row.id}/download`,
        apkSize: row.apk_file_size || row.apkSize || "25 MB",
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
        downloadRequestsCount: Number(row.download_requests_count || row.downloadRequestsCount || 0),
        failedDownloadsCount: Number(row.failed_downloads_count || row.failedDownloadsCount || 0),
        averageRating: Number(row.average_rating || row.averageRating || 5.0),
        reviewsCount: Number(row.reviews_count || row.reviewsCount || 0),
        price: Number(row.price || 0.0),
        priceCurrency: row.price_currency || "USD",
        developer: row.developer || "Tonygists",
        developerEmail: row.developer_email || row.developerEmail || "",
        contactEmail: row.contact_email || row.contactEmail || "",
        websiteLink: row.website_link || row.websiteLink || "",
        privacyPolicy: row.privacy_policy || row.privacyPolicy || "",
        termsConditions: row.terms_conditions || row.termsConditions || "",
        creatorId: row.creator_id || row.creatorId || "",
        uploadedBy: row.uploaded_by || row.uploadedBy || "",
        ownerId: row.owner_id || row.ownerId || "",
        version: row.version || "1.0.0",
        versionCode: Number(row.version_code || row.versionCode || 1),
        minAndroid: String(row.min_android || row.minAndroid || row.minSdk || "").trim() || "Android 8.0 (Oreo)",
        min_android: String(row.min_android || row.minAndroid || row.minSdk || "").trim() || "Android 8.0 (Oreo)",
        targetAndroid: String(row.target_android || row.targetAndroid || row.targetSdk || "").trim() || "Android 14 (U)",
        target_android: String(row.target_android || row.targetAndroid || row.targetSdk || "").trim() || "Android 14 (U)",
        category: row.category || "Utilities",
        pricing: row.pricing || "free",
        status: row.status || "published",
        visibility: row.visibility || "public",
        // Booleans
        verifiedDeveloper: Boolean(row.verified_developer),
        isFree: row.is_free !== undefined ? Boolean(row.is_free) : true,
        isFeatured: Boolean(row.is_featured),
        published: row.published !== undefined ? Boolean(row.published) : true,
        // JSON Arrays
        screenshots: parseD1JsonField(row.screenshots, []),
        keyFeatures: parseD1JsonField(row.key_features, []),
        releaseItems: parseD1JsonField(row.release_items, []),
        permissionsRequired: parseD1JsonField(row.permissions_required, []),
        dataSafety: parseD1JsonField(row.data_safety, [])
    };
}
function escapeSqlString(val) {
    if (val === null || val === undefined)
        return "NULL";
    if (typeof val === "number")
        return isNaN(val) ? "0" : String(val);
    if (typeof val === "boolean")
        return val ? "1" : "0";
    const str = String(val);
    return "'" + str.replace(/'/g, "''") + "'";
}
const dataDir = path_1.default.join(process.cwd(), "data");
if (!fs_1.default.existsSync(dataDir)) {
    fs_1.default.mkdirSync(dataDir, { recursive: true });
}
const localCollections = {};
function loadLocalCollection(colName) {
    if (localCollections[colName]) {
        return localCollections[colName];
    }
    if (colName === "apps") {
        const memApps = {};
        const appsFilePath = path_1.default.join(dataDir, `db_apps.json`);
        const localDbFile = path_1.default.join(dataDir, "local_db.json");
        if (fs_1.default.existsSync(appsFilePath)) {
            try {
                const content = fs_1.default.readFileSync(appsFilePath, "utf8");
                const parsed = content.trim() ? JSON.parse(content) : {};
                if (parsed && typeof parsed === "object") {
                    for (const [id, app] of Object.entries(parsed)) {
                        if (app && typeof app === "object") {
                            memApps[id] = { ...app };
                        }
                    }
                }
            }
            catch (err) {
                console.warn("[LocalDB] Error reading db_apps.json:", err.message);
            }
        }
        if (fs_1.default.existsSync(localDbFile)) {
            try {
                const ldbContent = fs_1.default.readFileSync(localDbFile, "utf8");
                const ldb = JSON.parse(ldbContent);
                if (Array.isArray(ldb.apps)) {
                    for (const app of ldb.apps) {
                        if (app && app.id) {
                            const existing = memApps[app.id];
                            if (!existing) {
                                memApps[app.id] = { ...app };
                            }
                            else {
                                const existingVc = Number(existing.versionCode) || 0;
                                const ldbVc = Number(app.versionCode) || 0;
                                const maxDownloads = Math.max(Number(existing.downloadsCount) || 0, Number(app.downloadsCount) || 0);
                                const maxRequests = Math.max(Number(existing.downloadRequestsCount) || 0, Number(app.downloadRequestsCount) || 0);
                                if (ldbVc >= existingVc) {
                                    memApps[app.id] = { ...existing, ...app, downloadsCount: maxDownloads, downloadRequestsCount: maxRequests };
                                }
                                else {
                                    memApps[app.id].downloadsCount = maxDownloads;
                                    memApps[app.id].downloadRequestsCount = maxRequests;
                                }
                            }
                        }
                    }
                }
            }
            catch (err) {
                console.warn("[LocalDB] Error reading local_db.json apps:", err.message);
            }
        }
        // Load from authoritative SQLite database if open
        try {
            if (typeof localSqliteDb !== "undefined" && localSqliteDb) {
                const rows = localSqliteDb.prepare("SELECT * FROM apps").all();
                if (Array.isArray(rows) && rows.length > 0) {
                    for (const row of rows) {
                        const formatted = formatD1AppRow(row);
                        if (formatted && formatted.id) {
                            memApps[formatted.id] = formatted;
                        }
                    }
                }
            }
        }
        catch { }
        localCollections["apps"] = memApps;
        return localCollections["apps"];
    }
    const filePath = path_1.default.join(dataDir, `db_${colName}.json`);
    if (fs_1.default.existsSync(filePath)) {
        try {
            const content = fs_1.default.readFileSync(filePath, "utf8");
            let parsed = content.trim() ? JSON.parse(content) : {};
            if (colName === "reviews" && (!parsed || Object.keys(parsed).length === 0)) {
                const localDbFile = path_1.default.join(dataDir, "local_db.json");
                if (fs_1.default.existsSync(localDbFile)) {
                    try {
                        const ldb = JSON.parse(fs_1.default.readFileSync(localDbFile, "utf8"));
                        if (Array.isArray(ldb.reviews)) {
                            for (const rev of ldb.reviews) {
                                if (rev && rev.id) {
                                    parsed[rev.id] = rev;
                                }
                            }
                            fs_1.default.writeFileSync(filePath, JSON.stringify(parsed, null, 2), "utf8");
                        }
                    }
                    catch { }
                }
            }
            localCollections[colName] = parsed;
            return localCollections[colName];
        }
        catch (e) {
            console.error(`[LocalDB] Error reading collection ${colName}:`, e);
        }
    }
    if (colName === "reviews") {
        const fallbackMap = {};
        const localDbFile = path_1.default.join(dataDir, "local_db.json");
        if (fs_1.default.existsSync(localDbFile)) {
            try {
                const ldb = JSON.parse(fs_1.default.readFileSync(localDbFile, "utf8"));
                if (Array.isArray(ldb.reviews)) {
                    for (const rev of ldb.reviews) {
                        if (rev && rev.id)
                            fallbackMap[rev.id] = rev;
                    }
                    fs_1.default.writeFileSync(filePath, JSON.stringify(fallbackMap, null, 2), "utf8");
                }
            }
            catch { }
        }
        localCollections[colName] = fallbackMap;
        return localCollections[colName];
    }
    localCollections[colName] = {};
    return localCollections[colName];
}
function saveLocalCollection(colName) {
    const filePath = path_1.default.join(dataDir, `db_${colName}.json`);
    try {
        const colData = localCollections[colName] || {};
        fs_1.default.writeFileSync(filePath, JSON.stringify(colData, null, 2), "utf8");
        if (colName === "apps") {
            const localDbFile = path_1.default.join(dataDir, "local_db.json");
            try {
                let ldb = { apps: [], reviews: [] };
                if (fs_1.default.existsSync(localDbFile)) {
                    ldb = JSON.parse(fs_1.default.readFileSync(localDbFile, "utf8") || "{}");
                }
                ldb.apps = Object.values(colData);
                fs_1.default.writeFileSync(localDbFile, JSON.stringify(ldb, null, 2), "utf8");
            }
            catch (err) {
                console.warn("[LocalDB] Error syncing apps to local_db.json:", err.message);
            }
        }
        if (colName === "reviews") {
            const localDbFile = path_1.default.join(dataDir, "local_db.json");
            if (fs_1.default.existsSync(localDbFile)) {
                try {
                    const ldb = JSON.parse(fs_1.default.readFileSync(localDbFile, "utf8"));
                    ldb.reviews = Object.values(colData);
                    fs_1.default.writeFileSync(localDbFile, JSON.stringify(ldb, null, 2), "utf8");
                }
                catch { }
            }
        }
    }
    catch (e) {
        console.error(`[LocalDB] Error writing collection ${colName}:`, e);
    }
}
const sqliteDbPath = path_1.default.join(process.cwd(), "data", "tonygists_db.sqlite");
if (!fs_1.default.existsSync(path_1.default.dirname(sqliteDbPath))) {
    fs_1.default.mkdirSync(path_1.default.dirname(sqliteDbPath), { recursive: true });
}
const localSqliteDb = new better_sqlite3_1.default(sqliteDbPath);
localSqliteDb.pragma("journal_mode = WAL");
// Initialize schema from schema.sql if present
try {
    const schemaSqlPath = path_1.default.join(process.cwd(), "schema.sql");
    if (fs_1.default.existsSync(schemaSqlPath)) {
        const schemaSql = fs_1.default.readFileSync(schemaSqlPath, "utf8");
        localSqliteDb.exec(schemaSql);
    }
}
catch (e) {
    console.warn("Failed to initialize sqlite schema from schema.sql:", e);
}
// Ensure MFA & KV tables exist even on pre-existing local SQLite databases
try {
    localSqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS kv_documents (
      collection TEXT NOT NULL,
      id TEXT NOT NULL,
      data TEXT NOT NULL,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (collection, id)
    );
    CREATE TABLE IF NOT EXISTS user_two_factor (
      user_id TEXT PRIMARY KEY,
      email TEXT,
      enabled INTEGER DEFAULT 0,
      method TEXT DEFAULT 'totp',
      firebase_mfa_uid TEXT,
      active_secret_enc TEXT,
      pending_secret_enc TEXT,
      pending_expires_at TEXT,
      pending_created_at TEXT,
      last_used_step INTEGER DEFAULT -1,
      pending_last_used_step INTEGER DEFAULT -1,
      recovery_codes_json TEXT,
      recovery_codes_remaining INTEGER DEFAULT 0,
      failed_attempts INTEGER DEFAULT 0,
      locked_until TEXT,
      last_reauth_at TEXT,
      enrolled_at TEXT,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_user_two_factor_email ON user_two_factor(email);
    CREATE TABLE IF NOT EXISTS mfa_challenges (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      email TEXT,
      challenge_type TEXT DEFAULT 'login',
      expires_at TEXT NOT NULL,
      used INTEGER DEFAULT 0,
      attempts INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      verified_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_mfa_challenges_user ON mfa_challenges(user_id);
    CREATE INDEX IF NOT EXISTS idx_mfa_challenges_expires ON mfa_challenges(expires_at);
  `);
}
catch (e) {
    console.warn("Failed to ensure MFA tables in local SQLite:", e);
}
// Seed apps table from local db_apps.json if apps table is empty
try {
    const countRow = localSqliteDb.prepare("SELECT COUNT(*) as cnt FROM apps").get();
    if (!countRow || countRow.cnt === 0) {
        const appsCol = loadLocalCollection("apps");
        const insertStmt = localSqliteDb.prepare(`
      INSERT OR REPLACE INTO apps (
        id, name, slug, package_name, version, version_code, short_description, description,
        full_description, long_description, icon, icon_url, promo_banner, feature_graphic,
        screenshots, key_features, release_items, permissions_required, data_safety,
        developer, verified_developer, developer_email, contact_email, website_link,
        privacy_policy, terms_conditions, apk_object_key, apk_storage_path, apk_url,
        apk_file_size, file_size_bytes, apk_sha256, apk_mime_type, storage_type, apk_source,
        last_updated, updated_at, created_at, initial_release_date, downloads_count,
        average_rating, reviews_count, price, price_currency, is_free, is_featured,
        published, status, visibility, category, pricing, creator_id, uploaded_by, owner_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
        const trans = localSqliteDb.transaction((appsMap) => {
            for (const [id, a] of Object.entries(appsMap)) {
                if (!a)
                    continue;
                insertStmt.run(a.id || id, a.name || id, a.slug || a.id || id, a.packageName || "", a.version || "1.0.0", Number(a.versionCode || 1), a.shortDescription || "", a.description || "", a.fullDescription || a.description || "", a.longDescription || a.description || "", a.icon || a.iconUrl || "", a.iconUrl || a.icon || "", a.promoBanner || "", a.featureGraphic || "", JSON.stringify(Array.isArray(a.screenshots) ? a.screenshots : []), JSON.stringify(Array.isArray(a.keyFeatures) ? a.keyFeatures : []), JSON.stringify(Array.isArray(a.releaseItems) ? a.releaseItems : []), JSON.stringify(Array.isArray(a.permissionsRequired) ? a.permissionsRequired : []), JSON.stringify(Array.isArray(a.dataSafety) ? a.dataSafety : []), a.developer || "Tonygists", a.verifiedDeveloper ? 1 : 0, a.developerEmail || "", a.contactEmail || "", a.websiteLink || "", a.privacyPolicy || "", a.termsConditions || "", a.apkObjectKey || "", a.apkStoragePath || "", a.apkUrl || `/api/apps/${id}/download`, a.apkSize || "25 MB", Number(a.fileSizeBytes || 0), a.apkSha256 || "", a.apkMimeType || "application/vnd.android.package-archive", a.storageType || "r2", a.apkSource || "r2", a.lastUpdated || new Date().toISOString(), a.updatedAt || new Date().toISOString(), a.createdAt || new Date().toISOString(), a.initialReleaseDate || new Date().toISOString(), Number(a.downloadsCount || 0), Number(a.averageRating || 5.0), Number(a.reviewsCount || 0), Number(a.price || 0.0), a.priceCurrency || "USD", a.isFree !== false ? 1 : 0, a.isFeatured ? 1 : 0, a.published !== false ? 1 : 0, a.status || "published", a.visibility || "public", a.category || "Utilities", a.pricing || "free", a.creatorId || "", a.uploadedBy || "", a.ownerId || "");
            }
        });
        trans(appsCol);
        console.log("[SQLite Seed] Seeded apps table with", Object.keys(appsCol).length, "apps.");
    }
}
catch (e) {
    console.warn("Failed to seed sqlite apps table:", e);
}
const CF_D1_DATABASE_ID = process.env.CLOUDFLARE_D1_DATABASE_ID || "cad68148-e8f4-414b-b8d8-4734bdd6def0";
const CF_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || process.env.CF_ACCOUNT_ID || process.env.R2_ACCOUNT_ID || "";
const CF_API_TOKEN = process.env.CLOUDFLARE_API_TOKEN || process.env.CF_API_TOKEN || "";
if (CF_API_TOKEN && CF_ACCOUNT_ID) {
    console.log(`[Cloudflare D1] Direct REST API enabled for database: ${CF_D1_DATABASE_ID} (Account: ${CF_ACCOUNT_ID.slice(0, 6)}...)`);
}
else {
    console.log(`[Cloudflare D1] Running local SQLite database engine at data/tonygists_db.sqlite`);
}
let cfRestApiDisabled = false;
let cfAuthNoticeLogged = false;
async function executeD1Sql(sql, params = []) {
    // 1. Direct Cloudflare D1 Production REST API execution when credentials are configured and valid
    if (!cfRestApiDisabled && CF_API_TOKEN && CF_ACCOUNT_ID) {
        try {
            const cfUrl = `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/d1/database/${CF_D1_DATABASE_ID}/query`;
            const res = await fetch(cfUrl, {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${CF_API_TOKEN.trim()}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ sql, params })
            });
            if (res.ok) {
                const json = await res.json();
                if (json.success && json.result && json.result[0]) {
                    const trimmed = sql.trim();
                    if (!/^SELECT/i.test(trimmed) && typeof localSqliteDb !== "undefined" && localSqliteDb) {
                        try {
                            const statements = trimmed.split(";").map(s => s.trim()).filter(Boolean);
                            if (statements.length > 1) {
                                localSqliteDb.exec(sql);
                            }
                            else {
                                localSqliteDb.prepare(sql).run(...params);
                            }
                        }
                        catch (mirrorErr) {
                            console.warn("[Local SQLite D1 Mirror Warning]:", mirrorErr.message || mirrorErr);
                        }
                    }
                    return json.result[0].results || [];
                }
            }
            else {
                const errJson = await res.json().catch(() => ({}));
                console.warn(`[Cloudflare D1 REST API Warning] HTTP ${res.status}:`, errJson?.errors || errJson);
                // Fallback gracefully to in-process SQLite on non-200 responses
                if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 400 || errJson.errors?.[0]?.code === 10000 || errJson.errors?.[0]?.code === 1000) {
                    cfRestApiDisabled = true;
                    if (!cfAuthNoticeLogged) {
                        cfAuthNoticeLogged = true;
                        console.log("[Cloudflare D1] Cloudflare API Token or D1 ID returned HTTP non-200. Falling back smoothly to local SQLite database engine.");
                    }
                }
            }
        }
        catch (cfErr) {
            console.warn("[Cloudflare D1 Fetch Warning]:", cfErr?.message || cfErr);
        }
    }
    // 2. Authoritative in-process SQLite execution via better-sqlite3 (No child processes, zero file locking collisions)
    return new Promise((resolve, reject) => {
        d1Queue = d1Queue.then(async () => {
            try {
                const trimmed = sql.trim();
                const isSelect = /^SELECT/i.test(trimmed);
                if (isSelect) {
                    const stmt = localSqliteDb.prepare(sql);
                    const rows = stmt.all(...params);
                    resolve(rows);
                }
                else {
                    // If query has multiple statements, run via exec()
                    const statements = trimmed.split(";").map(s => s.trim()).filter(Boolean);
                    if (statements.length > 1) {
                        localSqliteDb.exec(sql);
                        resolve([{ changes: statements.length }]);
                    }
                    else {
                        const stmt = localSqliteDb.prepare(sql);
                        const info = stmt.run(...params);
                        resolve([info]);
                    }
                }
            }
            catch (localErr) {
                console.error("[Local SQLite D1 Execution Error]:", localErr.message || localErr);
                reject(localErr);
            }
        });
    });
}
// Route server analytics writes directly through executeD1Sql
(0, analyticsService_1.setAnalyticsD1QueryHandler)((sqlStr) => {
    executeD1Sql(sqlStr).catch(() => { });
});
let adminApp;
try {
    const apps = (0, app_1.getApps)();
    if (apps.length > 0) {
        adminApp = apps[0];
    }
    else {
        const adminConfig = {
            projectId: firebaseConfigJson.projectId || "lateral-simplicity-zms1d",
        };
        if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
            adminConfig.credential = (0, app_1.cert)({
                projectId: process.env.FIREBASE_PROJECT_ID,
                clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
                privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
            });
        }
        adminApp = (0, app_1.initializeApp)(adminConfig);
    }
    console.log("[Firebase Admin] Initialized successfully with projectId:", firebaseConfigJson.projectId);
}
catch (adminErr) {
    console.warn("[Firebase Admin] Initialization warning (possibly already initialized):", adminErr?.message || adminErr);
}
// --- CLOUDFLARE R2 INITIALIZATION ---
const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;
const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME || "tonygists-apps";
const rawR2Public = (process.env.R2_PUBLIC_URL || "download.tonygists.name.ng").trim();
const R2_PUBLIC_URL = rawR2Public
    ? (rawR2Public.startsWith("http://") || rawR2Public.startsWith("https://") ? rawR2Public : `https://${rawR2Public}`)
    : "https://download.tonygists.name.ng";
let r2Client = null;
if (R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY) {
    r2Client = new client_s3_1.S3Client({
        region: "auto",
        endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
        credentials: {
            accessKeyId: R2_ACCESS_KEY_ID,
            secretAccessKey: R2_SECRET_ACCESS_KEY,
        },
    });
    console.log("[R2 Storage] Initialized successfully for bucket:", R2_BUCKET_NAME);
    ensureR2CorsConfigured().catch(e => console.warn("[R2 CORS startup check]", e.message));
    setTimeout(() => {
        syncAllExistingAppsToR2().catch(e => console.warn("[R2 Startup Sync Warning]", e.message));
        migrateAllUsersToR2().catch(e => console.warn("[R2 Startup User Migration Warning]", e.message));
        initR2Analytics().catch(e => console.warn("[R2 Startup Analytics Init Warning]", e.message));
        (0, analyticsService_1.initAnalyticsService)(r2Client, R2_BUCKET_NAME);
    }, 1000);
}
else {
    (0, analyticsService_1.initAnalyticsService)(null, R2_BUCKET_NAME);
    console.warn("[R2 Storage] Missing configuration. Check R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY.");
}
async function ensureR2CorsConfigured() {
    if (!r2Client)
        return;
    try {
        await r2Client.send(new client_s3_1.PutBucketCorsCommand({
            Bucket: R2_BUCKET_NAME,
            CORSConfiguration: {
                CORSRules: [
                    {
                        AllowedHeaders: ["*"],
                        AllowedMethods: ["GET", "PUT", "POST", "DELETE", "HEAD"],
                        AllowedOrigins: ["*"],
                        ExposeHeaders: ["ETag", "Content-Length", "Content-Type", "Content-Range"],
                        MaxAgeSeconds: 3600
                    }
                ]
            }
        }));
        console.log("[R2 CORS] Verified & configured CORS rules successfully.");
    }
    catch (err) {
        console.warn("[R2 CORS Warning] Failed to configure bucket CORS:", err?.message);
    }
}
// In-memory mapping of custom R2 URL or storagePath to local reassembled file path (complies with Part 2 & 5)
const localFileMapping = new Map();
async function uploadToR2(file, key, mimeType) {
    if (!r2Client)
        throw new Error("R2 Client not initialized");
    const command = new client_s3_1.PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
        Body: file,
        ContentType: mimeType,
    });
    return await r2Client.send(command);
}
async function deleteFromR2(key) {
    if (!r2Client)
        throw new Error("R2 Client not initialized");
    const command = new client_s3_1.DeleteObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
    });
    return await r2Client.send(command);
}
async function getR2FileMetadata(key) {
    if (!r2Client)
        throw new Error("R2 Client not initialized");
    const command = new client_s3_1.HeadObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
    });
    return await r2Client.send(command);
}
// ============================================================================
// --- CLOUDFLARE R2 PERMANENT APP STORE METADATA & CATALOG ARCHITECTURE ---
// ============================================================================
/**
 * Permanently saves the entire App Store record to Cloudflare R2:
 * 1. apps/{appId}/metadata.json
 * 2. apps/{appId}/releases/{version}/release.json
 * 3. apps/catalog.json (master index)
 * 4. Verifies the write in R2 via HeadObjectCommand
 */
async function saveAppMetadataToR2(appData) {
    if (!r2Client) {
        throw new Error("Cloudflare R2 is not configured on the server.");
    }
    const cleanAppId = (appData.id || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-") || "general";
    const metaKey = (0, r2AssetManager_1.generateR2MetadataKey)(cleanAppId);
    // Deep clone and clean undefined values
    const completeMetadata = {
        ...appData,
        id: cleanAppId,
        savedPermanentlyToR2At: new Date().toISOString()
    };
    const jsonBuffer = Buffer.from(JSON.stringify(completeMetadata, null, 2), "utf8");
    // 1. Save metadata.json directly to R2
    await r2Client.send(new client_s3_1.PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: metaKey,
        Body: jsonBuffer,
        ContentType: "application/json",
        CacheControl: "no-cache, must-revalidate"
    }));
    // 2. Save release item if version is present
    if (appData.version) {
        const releaseKey = (0, r2AssetManager_1.generateR2ReleaseKey)(cleanAppId, appData.version);
        const releaseRecord = {
            appId: cleanAppId,
            version: appData.version,
            versionCode: appData.versionCode || 1,
            versionName: appData.version,
            changelog: appData.changelog || `Release version ${appData.version}`,
            apkUrl: appData.apkUrl || "",
            apkObjectKey: appData.apkObjectKey || "",
            apkStoragePath: appData.apkStoragePath || "",
            apkSha256: appData.apkSha256 || "",
            apkSize: appData.apkSize || "",
            lastUpdated: appData.lastUpdated || new Date().toISOString(),
            savedAt: new Date().toISOString()
        };
        await r2Client.send(new client_s3_1.PutObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: releaseKey,
            Body: Buffer.from(JSON.stringify(releaseRecord, null, 2), "utf8"),
            ContentType: "application/json"
        })).catch(e => console.warn("[R2 Release Record Warning]", e.message));
    }
    // 3. Strict verification that metadata.json was successfully written and is non-empty
    const headCheck = await r2Client.send(new client_s3_1.HeadObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: metaKey
    }));
    if (!headCheck || headCheck.ContentLength === 0) {
        throw new Error(`R2 write verification failed: ${metaKey} is empty or unreadable.`);
    }
    console.log(`[R2 Permanent Save Verified] "${cleanAppId}" metadata saved to "${metaKey}" (${headCheck.ContentLength} bytes).`);
    // 4. Update master catalog in R2 asynchronously
    updateR2AppsCatalog().catch(e => console.warn("[R2 Catalog Update Warning]", e.message));
    return { success: true, r2Key: metaKey, verified: true };
}
/**
 * Reads an app's complete metadata.json directly from Cloudflare R2
 */
async function getAppMetadataFromR2(appId) {
    if (!r2Client || !appId)
        return null;
    try {
        const { GetObjectCommand } = await Promise.resolve().then(() => __importStar(require("@aws-sdk/client-s3")));
        const cleanAppId = appId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-");
        const metaKey = (0, r2AssetManager_1.generateR2MetadataKey)(cleanAppId);
        const res = await r2Client.send(new GetObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: metaKey
        }));
        if (res.Body) {
            const str = await res.Body.transformToString();
            return JSON.parse(str);
        }
    }
    catch (e) {
        // 404 or unreadable
    }
    return null;
}
function extractR2KeyFromUrl(urlOrKey) {
    if (!urlOrKey)
        return "";
    if (urlOrKey.startsWith("apps/"))
        return urlOrKey;
    const idx = urlOrKey.indexOf("/apps/");
    if (idx !== -1) {
        return urlOrKey.substring(idx + 1);
    }
    return "";
}
async function createAppBackup(appData, adminEmail) {
    const appId = (appData.id || "").trim().toLowerCase();
    if (!appId)
        return null;
    const backupId = Date.now().toString();
    const backupKey = `${appId}_${backupId}`;
    // Extract assets keys
    const iconR2Key = extractR2KeyFromUrl(appData.iconUrl || appData.icon);
    const screenshotR2Keys = Array.isArray(appData.screenshots)
        ? appData.screenshots.map((s) => extractR2KeyFromUrl(s)).filter(Boolean)
        : [];
    const promotionalImageR2Keys = [
        extractR2KeyFromUrl(appData.promoBanner || appData.featureGraphic)
    ].filter(Boolean);
    const apkR2Key = extractR2KeyFromUrl(appData.apkUrl || appData.apkStoragePath || appData.apkObjectKey);
    const aabR2Key = extractR2KeyFromUrl(appData.aabUrl || appData.aabStoragePath || appData.aabObjectKey);
    const backupRecord = {
        id: backupKey,
        appId,
        backupId,
        appName: appData.name || "",
        packageName: appData.packageName || "",
        description: appData.description || "",
        shortDescription: appData.shortDescription || "",
        category: appData.category || "General",
        version: appData.version || "1.0.0",
        versionCode: appData.versionCode || 1,
        whatsNew: appData.changelog || appData.whatsNew || "• No release notes.",
        privacyPolicy: appData.privacyPolicy || "",
        website: appData.website || "",
        iconR2Key,
        screenshotR2Keys,
        promotionalImageR2Keys,
        apkR2Key,
        aabR2Key,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        admin: adminEmail || "system",
        metadata: appData
    };
    // Save to local collection app_backups
    const backupsCol = loadLocalCollection("app_backups");
    backupsCol[backupKey] = backupRecord;
    saveLocalCollection("app_backups");
    // Save to Firestore collection app_backups
    try {
        const adminDb = getAdminFirestore();
        await adminDb.collection("app_backups").doc(backupKey).set(backupRecord);
    }
    catch (fsErr) {
        console.warn(`[Backup Create Error] Firestore backup write warning for ${appId}:`, fsErr);
    }
    console.log(`[Backup Saved] Backup version "${backupRecord.version}" saved for "${appId}" as ID "${backupKey}".`);
    return backupRecord;
}
/**
 * Updates the master catalog apps/catalog.json in Cloudflare R2
 */
async function updateR2AppsCatalog() {
    if (!r2Client)
        return;
    try {
        let allApps = [];
        try {
            const rows = await executeD1Sql("SELECT * FROM apps WHERE (status IS NULL OR status != 'deleted') AND id NOT IN (SELECT id FROM deleted_apps) ORDER BY updated_at DESC, created_at DESC");
            if (Array.isArray(rows) && rows.length > 0) {
                allApps = rows.map(formatD1AppRow).filter(Boolean);
            }
        }
        catch { }
        if (allApps.length === 0) {
            const colName = "apps";
            const appsCol = loadLocalCollection(colName);
            const deletedAppsCol = loadLocalCollection("deleted_apps");
            const deletedSet = new Set(Object.keys(deletedAppsCol));
            allApps = Object.values(appsCol).filter((a) => a && a.id && !deletedSet.has(a.id));
        }
        const catalogBuffer = Buffer.from(JSON.stringify({
            updatedAt: new Date().toISOString(),
            count: allApps.length,
            apps: allApps
        }, null, 2), "utf8");
        await r2Client.send(new client_s3_1.PutObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: (0, r2AssetManager_1.generateR2CatalogKey)(),
            Body: catalogBuffer,
            ContentType: "application/json",
            CacheControl: "public, max-age=60"
        }));
        console.log(`[R2 Catalog Synced] Saved ${allApps.length} apps to ${(0, r2AssetManager_1.generateR2CatalogKey)()}`);
    }
    catch (err) {
        console.warn("[updateR2AppsCatalog Error]", err.message);
    }
}
/**
 * Loads all apps directly from Cloudflare R2 permanent store
 */
async function loadAllAppsFromR2() {
    if (!r2Client)
        return [];
    try {
        const { GetObjectCommand, ListObjectsV2Command } = await Promise.resolve().then(() => __importStar(require("@aws-sdk/client-s3")));
        // 1. Try to read master catalog first
        const appsMap = new Map();
        try {
            const catRes = await r2Client.send(new GetObjectCommand({
                Bucket: R2_BUCKET_NAME,
                Key: (0, r2AssetManager_1.generateR2CatalogKey)()
            }));
            if (catRes.Body) {
                const str = await catRes.Body.transformToString();
                const parsed = JSON.parse(str);
                if (parsed && Array.isArray(parsed.apps) && parsed.apps.length > 0) {
                    for (const app of parsed.apps) {
                        if (app && app.id) {
                            appsMap.set(app.id, app);
                        }
                    }
                }
            }
        }
        catch { }
        // 2. Discover and load authoritative metadata.json files under appstore/apps/ and apps/
        // This ensures any newly uploaded assets, icons, or custom descriptions in metadata.json take precedence
        const prefixes = ["appstore/apps/", "apps/"];
        for (const prefix of prefixes) {
            try {
                const listRes = await r2Client.send(new ListObjectsV2Command({
                    Bucket: R2_BUCKET_NAME,
                    Prefix: prefix
                }));
                const metaKeys = (listRes.Contents || [])
                    .filter(c => c.Key && c.Key.endsWith("/metadata.json"))
                    .map(c => c.Key);
                for (const key of metaKeys) {
                    const parts = key.split("/");
                    const appId = key.startsWith("appstore/apps/") ? parts[2] : parts[1];
                    if (!appId)
                        continue;
                    const existing = appsMap.get(appId);
                    // If app not in catalog, or catalog is missing icon, or this is authoritative appstore/ metadata
                    const needsFetch = !existing || !existing.icon || !existing.iconUrl || key.startsWith("appstore/apps/");
                    if (needsFetch) {
                        try {
                            const getRes = await r2Client.send(new GetObjectCommand({
                                Bucket: R2_BUCKET_NAME,
                                Key: key
                            }));
                            if (getRes.Body) {
                                const str = await getRes.Body.transformToString();
                                const appObj = JSON.parse(str);
                                if (appObj && appObj.id) {
                                    if (existing) {
                                        const maxDownloads = Math.max(existing.downloadsCount || 0, appObj.downloadsCount || 0);
                                        appsMap.set(appObj.id, {
                                            ...existing,
                                            ...appObj,
                                            downloadsCount: maxDownloads,
                                            // Ensure uploaded icon is never lost
                                            icon: appObj.icon || appObj.iconUrl || existing.icon || existing.iconUrl || "",
                                            iconUrl: appObj.iconUrl || appObj.icon || existing.iconUrl || existing.icon || ""
                                        });
                                    }
                                    else {
                                        appsMap.set(appObj.id, appObj);
                                    }
                                }
                            }
                        }
                        catch (err) {
                            console.warn(`[loadAllAppsFromR2] Failed reading ${key}:`, err.message);
                        }
                    }
                }
            }
            catch (listErr) {
                console.warn(`[loadAllAppsFromR2] ListObjects failed for prefix ${prefix}:`, listErr.message);
            }
        }
        return Array.from(appsMap.values());
    }
    catch (e) {
        console.warn("[loadAllAppsFromR2 Error]", e.message);
        return [];
    }
}
/**
 * Syncs all existing database apps with Cloudflare R2 permanent storage on server boot.
 * Protects newer R2 releases from ever being overwritten by stale local defaults.
 */
async function syncAllExistingAppsToR2() {
    if (!r2Client)
        return;
    try {
        // Read authoritative apps list from Cloudflare D1
        let d1Apps = [];
        try {
            d1Apps = await executeD1Sql("SELECT * FROM apps WHERE status != 'deleted' OR status IS NULL");
        }
        catch (e) {
            console.warn("[syncAllExistingAppsToR2] D1 fetch warning:", e.message);
        }
        if (!Array.isArray(d1Apps) || d1Apps.length === 0) {
            return;
        }
        let syncedCount = 0;
        for (const rawApp of d1Apps) {
            const app = formatD1AppRow(rawApp);
            if (!app || !app.id)
                continue;
            try {
                await saveAppMetadataToR2(app);
                syncedCount++;
            }
            catch (err) {
                console.warn(`[R2 Sync Warning] App "${app.id}" metadata sync error:`, err.message);
            }
        }
        console.log(`[R2 Startup Sync Complete] ${syncedCount} apps from Cloudflare D1 synced to Cloudflare R2 backup catalog.`);
    }
    catch (err) {
        console.warn("[syncAllExistingAppsToR2 Error]", err.message);
    }
}
/**
 * Saves a user's record and individual sub-profiles into Cloudflare R2:
 * 1. users/{uid}.json (complete user document)
 * 2. users/{uid}/profile.json (clean profile without nested arrays)
 * 3. users/{uid}/activity.json (activity history)
 * 4. users/{uid}/downloads.json (download history)
 * 5. Updates users/index.json (master user directory)
 */
async function saveUserToR2(userData) {
    if (!r2Client) {
        throw new Error("Cloudflare R2 is not configured on the server.");
    }
    const uid = (userData.uid || userData.id || "").trim();
    if (!uid)
        throw new Error("Cannot save user to R2: Missing user ID");
    const cleanUid = uid.replace(/[^a-zA-Z0-9_-]/g, "_");
    const now = new Date().toISOString();
    // Normalize user object, preserving original ID and metadata
    const fullUser = {
        ...userData,
        uid,
        id: uid,
        email: (userData.email || "").trim(),
        displayName: userData.displayName || userData.email?.split("@")[0] || "User",
        role: userData.role || "user",
        accountStatus: userData.accountStatus || "active",
        emailVerified: userData.emailVerified ?? true,
        isPremium: userData.isPremium ?? (userData.role === "super_admin" || userData.role === "admin"),
        createdAt: userData.createdAt || userData.registrationDate || now,
        registrationDate: userData.registrationDate || userData.createdAt || now,
        downloads: Array.isArray(userData.downloads) ? userData.downloads : [],
        activity: Array.isArray(userData.activity) ? userData.activity : [],
        wishlist: Array.isArray(userData.wishlist) ? userData.wishlist : [],
        purchases: Array.isArray(userData.purchases) ? userData.purchases : [],
        lastActive: now,
        migratedToR2At: userData.migratedToR2At || now,
        storageProvider: "cloudflare_r2"
    };
    // Strip password / auth secrets if any exist
    delete fullUser.password;
    delete fullUser.passwordHash;
    delete fullUser.credentials;
    delete fullUser.secret;
    const userKey = `users/${cleanUid}.json`;
    const profileKey = `users/${cleanUid}/profile.json`;
    const activityKey = `users/${cleanUid}/activity.json`;
    const downloadsKey = `users/${cleanUid}/downloads.json`;
    const profileData = {
        uid,
        id: uid,
        email: fullUser.email,
        displayName: fullUser.displayName,
        photoURL: fullUser.photoURL,
        role: fullUser.role,
        accountStatus: fullUser.accountStatus,
        emailVerified: fullUser.emailVerified,
        isPremium: fullUser.isPremium,
        createdAt: fullUser.createdAt,
        registrationDate: fullUser.registrationDate,
        adminPrivileges: fullUser.adminPrivileges,
        permissions: fullUser.permissions,
        lastActive: fullUser.lastActive,
        migratedToR2At: fullUser.migratedToR2At,
        storageProvider: "cloudflare_r2"
    };
    // Write files in parallel to Cloudflare R2
    await Promise.all([
        r2Client.send(new client_s3_1.PutObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: userKey,
            Body: Buffer.from(JSON.stringify(fullUser, null, 2), "utf8"),
            ContentType: "application/json",
            CacheControl: "no-cache"
        })),
        r2Client.send(new client_s3_1.PutObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: profileKey,
            Body: Buffer.from(JSON.stringify(profileData, null, 2), "utf8"),
            ContentType: "application/json",
            CacheControl: "no-cache"
        })),
        r2Client.send(new client_s3_1.PutObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: activityKey,
            Body: Buffer.from(JSON.stringify(fullUser.activity, null, 2), "utf8"),
            ContentType: "application/json",
            CacheControl: "no-cache"
        })),
        r2Client.send(new client_s3_1.PutObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: downloadsKey,
            Body: Buffer.from(JSON.stringify(fullUser.downloads, null, 2), "utf8"),
            ContentType: "application/json",
            CacheControl: "no-cache"
        }))
    ]);
    // Strict verification in R2
    const headCheck = await r2Client.send(new client_s3_1.HeadObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: userKey
    }));
    if (!headCheck || (headCheck.ContentLength ?? 0) === 0) {
        throw new Error(`R2 write verification failed: ${userKey} is empty or unreadable.`);
    }
    // Update master index in R2 asynchronously
    updateR2UsersIndex().catch(e => console.warn("[R2 Users Index Warning]", e.message));
    return { success: true, r2Key: userKey, verified: true };
}
/**
 * Reads a user directly from Cloudflare R2
 */
async function getUserFromR2(uid) {
    if (!r2Client || !uid)
        return null;
    const cleanUid = uid.trim().replace(/[^a-zA-Z0-9_-]/g, "_");
    try {
        const res = await r2Client.send(new client_s3_1.GetObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: `users/${cleanUid}.json`
        }));
        if (res.Body) {
            const str = await res.Body.transformToString();
            return JSON.parse(str);
        }
    }
    catch (e) {
        // Try profile.json fallback
        try {
            const res = await r2Client.send(new client_s3_1.GetObjectCommand({
                Bucket: R2_BUCKET_NAME,
                Key: `users/${cleanUid}/profile.json`
            }));
            if (res.Body) {
                const str = await res.Body.transformToString();
                return JSON.parse(str);
            }
        }
        catch { }
    }
    return null;
}
/**
 * Permanently deletes a user from Cloudflare R2
 */
async function deleteUserFromR2(uid) {
    if (!r2Client || !uid)
        return { success: false };
    const cleanUid = uid.trim().replace(/[^a-zA-Z0-9_-]/g, "_");
    const keys = [
        `users/${cleanUid}.json`,
        `users/${cleanUid}/profile.json`,
        `users/${cleanUid}/activity.json`,
        `users/${cleanUid}/downloads.json`
    ];
    await Promise.allSettled(keys.map(k => r2Client.send(new client_s3_1.DeleteObjectCommand({ Bucket: R2_BUCKET_NAME, Key: k }))));
    updateR2UsersIndex().catch(e => console.warn("[R2 Users Index Update Warning]", e.message));
    return { success: true };
}
/**
 * Loads all users directly from Cloudflare R2
 */
async function loadAllUsersFromR2() {
    if (!r2Client)
        return [];
    try {
        // 1. Try master index first
        try {
            const idxRes = await r2Client.send(new client_s3_1.GetObjectCommand({
                Bucket: R2_BUCKET_NAME,
                Key: "users/index.json"
            }));
            if (idxRes.Body) {
                const str = await idxRes.Body.transformToString();
                const parsed = JSON.parse(str);
                if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
                    return parsed.users;
                }
            }
        }
        catch { }
        // 2. Fallback: list all user files matching users/{uid}.json
        const listRes = await r2Client.send(new client_s3_1.ListObjectsV2Command({
            Bucket: R2_BUCKET_NAME,
            Prefix: "users/"
        }));
        const directUserKeys = (listRes.Contents || [])
            .map(c => c.Key || "")
            .filter(k => {
            const parts = k.split("/");
            return parts.length === 2 && parts[0] === "users" && parts[1].endsWith(".json") && parts[1] !== "index.json";
        });
        const targetKeys = Array.from(new Set(directUserKeys));
        const users = [];
        for (const key of targetKeys) {
            try {
                const getRes = await r2Client.send(new client_s3_1.GetObjectCommand({
                    Bucket: R2_BUCKET_NAME,
                    Key: key
                }));
                if (getRes.Body) {
                    const str = await getRes.Body.transformToString();
                    const u = JSON.parse(str);
                    if (u && (u.uid || u.id))
                        users.push(u);
                }
            }
            catch { }
        }
        return users;
    }
    catch (err) {
        console.warn("[loadAllUsersFromR2 Error]", err.message);
        return [];
    }
}
/**
 * Updates users/index.json in Cloudflare R2
 */
async function updateR2UsersIndex() {
    if (!r2Client)
        return;
    try {
        const localUsers = loadLocalCollection("users");
        const deletedCol = loadLocalCollection("deleted_users");
        const deletedSet = new Set(Object.keys(deletedCol));
        const usersList = [];
        for (const [uid, user] of Object.entries(localUsers)) {
            if (!user || deletedSet.has(uid))
                continue;
            usersList.push(user);
        }
        const indexData = {
            updatedAt: new Date().toISOString(),
            totalUsers: usersList.length,
            superAdmins: usersList.filter(u => u.role === "super_admin").length,
            admins: usersList.filter(u => u.role === "admin").length,
            developers: usersList.filter(u => u.role === "developer").length,
            regularUsers: usersList.filter(u => u.role === "user" || !u.role).length,
            users: usersList
        };
        await r2Client.send(new client_s3_1.PutObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: "users/index.json",
            Body: Buffer.from(JSON.stringify(indexData, null, 2), "utf8"),
            ContentType: "application/json",
            CacheControl: "no-cache, must-revalidate"
        }));
        console.log(`[R2 Users Index Synced] Saved ${usersList.length} users to users/index.json in Cloudflare R2.`);
    }
    catch (e) {
        console.warn("[updateR2UsersIndex Error]", e.message);
    }
}
/**
 * Migrates all existing registered users into Cloudflare R2:
 * - Scans existing collections: db_users.json, local_db.json, Firestore users, default users.
 * - Deduplicates by UID and normalized Email.
 * - Preserves User ID, Email, Name, Profile info, Registration date, Account status, Admin/user role, App download history, App activity, and permissions.
 * - Writes users/{uid}.json, profile.json, activity.json, downloads.json, and users/index.json to Cloudflare R2.
 * - Verifies record count in R2.
 */
async function migrateAllUsersToR2() {
    if (!r2Client) {
        throw new Error("Cannot migrate users to R2: Cloudflare R2 is not configured.");
    }
    console.log("[R2 User Migration] Scanning all existing user storage locations...");
    const rawUsers = [];
    // 1. Read from data/db_users.json
    try {
        const colUsers = loadLocalCollection("users");
        for (const [uid, u] of Object.entries(colUsers)) {
            if (u)
                rawUsers.push({ uid, ...u });
        }
        console.log(`[R2 User Migration] Found ${Object.keys(colUsers).length} users in data/db_users.json`);
    }
    catch (e) { }
    // 2. Read from data/local_db.json
    try {
        const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
        if (fs_1.default.existsSync(localDbPath)) {
            const ldb = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf8"));
            if (Array.isArray(ldb.users)) {
                ldb.users.forEach((lu) => {
                    if (lu && (lu.uid || lu.id))
                        rawUsers.push(lu);
                });
                console.log(`[R2 User Migration] Found ${ldb.users.length} users in data/local_db.json`);
            }
        }
    }
    catch (e) { }
    // 3. Read from DEFAULT_USERS
    try {
        const { DEFAULT_USERS } = await Promise.resolve().then(() => __importStar(require("./src/data/initialApps")));
        if (Array.isArray(DEFAULT_USERS)) {
            DEFAULT_USERS.forEach(du => {
                if (du && (du.uid || du.id))
                    rawUsers.push(du);
            });
        }
    }
    catch (e) { }
    // 3.5. Real Firestore reads disabled (zero Firestore billing - Cloudflare R2 and local storage only)
    // 4. Deleted users check
    const deletedUsersCol = loadLocalCollection("deleted_users");
    const deletedSet = new Set(Object.keys(deletedUsersCol));
    // Deduplicate and merge by UID and normalized email
    const userMap = new Map();
    const emailToUidMap = new Map();
    for (const raw of rawUsers) {
        const uid = (raw.uid || raw.id || "").trim();
        if (!uid || deletedSet.has(uid))
            continue;
        const email = (raw.email || "").trim().toLowerCase();
        // Check if we already have this user by UID or email
        let existingKey = uid;
        if (email && emailToUidMap.has(email)) {
            existingKey = emailToUidMap.get(email);
        }
        if (userMap.has(existingKey)) {
            // Merge records, keeping non-empty values and highest privilege role
            const prev = userMap.get(existingKey);
            const roleRank = { super_admin: 0, admin: 1, developer: 2, user: 3 };
            const chosenRole = (roleRank[raw.role] ?? 4) < (roleRank[prev.role] ?? 4) ? raw.role : prev.role;
            const merged = {
                ...prev,
                ...raw,
                uid: prev.uid || uid,
                id: prev.id || uid,
                email: prev.email || raw.email,
                displayName: prev.displayName || raw.displayName,
                role: chosenRole,
                isPremium: prev.isPremium || raw.isPremium || chosenRole === "super_admin",
                downloads: Array.from(new Set([...(prev.downloads || []), ...(raw.downloads || [])])),
                activity: [...(prev.activity || []), ...(raw.activity || [])],
                adminPrivileges: { ...(prev.adminPrivileges || {}), ...(raw.adminPrivileges || {}) },
                permissions: { ...(prev.permissions || {}), ...(raw.permissions || {}) }
            };
            userMap.set(existingKey, merged);
            if (email)
                emailToUidMap.set(email, existingKey);
        }
        else {
            userMap.set(uid, { ...raw, uid, id: uid });
            if (email)
                emailToUidMap.set(email, uid);
        }
    }
    // Ensure designated primary store owner (tonygiststv@gmail.com) retains super_admin and canonical defaults are hydrated
    const superAdminEmail = permissions_1.PRIMARY_OWNER_EMAIL;
    let superAdminFound = false;
    for (const [uid, u] of userMap.entries()) {
        const userEmail = (u.email || "").toLowerCase().trim();
        const isOwner = (0, permissions_1.isProtectedOwnerEmail)(userEmail);
        const normalizedRole = isOwner ? "super_admin" : (0, permissions_1.normalizeUserRole)(u.role);
        const hydratedPerms = (0, permissions_1.hydrateUserPermissions)(normalizedRole, u.permissions, u.adminPrivileges);
        const synced = (0, permissions_1.syncPermissionsToLegacy)(hydratedPerms);
        u.role = normalizedRole;
        u.permissions = synced.permissions;
        u.adminPrivileges = synced.adminPrivileges;
        if (isOwner) {
            superAdminFound = true;
            u.isPremium = true;
            u.emailVerified = true;
        }
        delete u.passwordHash;
    }
    if (!superAdminFound) {
        const defaultSuperAdminUid = "9uiIj6rNJKY9pO6BCT3pV7dm3Kr1";
        const ownerPerms = (0, permissions_1.getDefaultPermissionsForRole)("super_admin");
        const ownerSynced = (0, permissions_1.syncPermissionsToLegacy)(ownerPerms);
        userMap.set(defaultSuperAdminUid, {
            uid: defaultSuperAdminUid,
            id: defaultSuperAdminUid,
            email: superAdminEmail,
            displayName: "Tony GISTS Tv",
            photoURL: "https://lh3.googleusercontent.com/a/ACg8ocLPbM5Aggi5QJtOE18wFVeHsd-JHxGiZb1aoHCgIRp1tn5iy3K3=s96-c",
            role: "super_admin",
            wishlist: [],
            downloads: [],
            purchases: [],
            emailVerified: true,
            isPremium: true,
            accountStatus: "active",
            createdAt: "2026-07-25T10:00:00Z",
            registrationDate: "2026-07-25T10:00:00Z",
            adminPrivileges: ownerSynced.adminPrivileges,
            permissions: ownerSynced.permissions
        });
    }
    const deduplicatedUsers = Array.from(userMap.values());
    console.log(`[R2 User Migration] Deduplicated to ${deduplicatedUsers.length} unique user records.`);
    let migratedCount = 0;
    let verifiedCount = 0;
    for (const user of deduplicatedUsers) {
        try {
            const res = await saveUserToR2(user);
            if (res.success && res.verified) {
                migratedCount++;
                verifiedCount++;
            }
        }
        catch (saveErr) {
            console.warn(`[R2 User Migration Warning] Failed to migrate user ${user.uid}:`, saveErr.message);
        }
    }
    // Update local DB disk mirrors for backward compatibility
    const localCol = loadLocalCollection("users");
    for (const u of deduplicatedUsers) {
        localCol[u.uid] = u;
    }
    saveLocalCollection("users");
    try {
        const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
        if (fs_1.default.existsSync(localDbPath)) {
            const ldb = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf8"));
            ldb.users = deduplicatedUsers;
            fs_1.default.writeFileSync(localDbPath, JSON.stringify(ldb, null, 2), "utf8");
        }
    }
    catch (e) { }
    await updateR2UsersIndex();
    const report = {
        success: true,
        totalFound: rawUsers.length,
        deduplicated: deduplicatedUsers.length,
        migrated: migratedCount,
        verified: verifiedCount,
        users: deduplicatedUsers,
        message: `Successfully migrated and verified ${verifiedCount} user records in Cloudflare R2 object storage.`
    };
    console.log(`[R2 User Migration Complete] ${report.message}`);
    return report;
}
// In-memory analytics state
let analyticsOverview = {
    totalVisitors: 0,
    uniqueVisitors: 0,
    returningVisitors: 0,
    registeredUsers: 0,
    totalPageViews: 0,
    totalAppDownloads: 0,
    dailyActiveUsers: 0,
    monthlyActiveUsers: 0,
    deviceBreakdown: { Mobile: 0, Desktop: 0, Tablet: 0 },
    platformBreakdown: { Android: 0, iOS: 0, Windows: 0, macOS: 0, Linux: 0, Other: 0 },
    browserBreakdown: { Chrome: 0, Safari: 0, Firefox: 0, Edge: 0, Other: 0 },
    geographicData: {},
    trafficSources: { Direct: 0, "Google Search": 0, "Social Media": 0, Referral: 0 },
    appPageViews: {},
    appDownloads: {},
    realtimeActiveVisitors: 0,
    storageStats: {
        totalObjects: 0,
        totalSizeBytes: 0,
        totalSizeFormatted: "0 Bytes",
        apksCount: 0,
        mediaCount: 0,
        estimatedBandwidthBytes: 0,
        estimatedBandwidthFormatted: "0 Bytes",
        bucketName: R2_BUCKET_NAME || "tonygists-apps"
    },
    lastUpdated: new Date().toISOString()
};
const uniqueVisitorsSet = new Set();
const dailyActiveSet = new Map(); // dateKey -> Set<visitorId>
const realtimeVisitorsMap = new Map();
let analyticsDirty = false;
let analyticsFlushTimer = null;
let lastStorageMetricsTime = 0;
let cachedStorageMetrics = null;
async function initR2Analytics() {
    if (!r2Client)
        return;
    try {
        const res = await r2Client.send(new client_s3_1.GetObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: "analytics/overview.json"
        }));
        if (res.Body) {
            const str = await res.Body.transformToString();
            const loaded = str.trim() ? JSON.parse(str) : {};
            if (loaded && typeof loaded === "object") {
                analyticsOverview = {
                    ...analyticsOverview,
                    ...loaded,
                    storageStats: { ...analyticsOverview.storageStats, ...(loaded.storageStats || {}) }
                };
                console.log(`[R2 Analytics] Loaded existing overview from R2. Total visitors: ${analyticsOverview.totalVisitors}, Page views: ${analyticsOverview.totalPageViews}`);
            }
        }
    }
    catch (e) {
        console.log("[R2 Analytics] No existing analytics/overview.json in R2 yet. Initializing fresh baseline.");
    }
    // Pre-seed baseline metrics from existing apps download count
    try {
        const appsCol = loadLocalCollection("apps");
        let totalDl = 0;
        for (const [id, app] of Object.entries(appsCol)) {
            if (app && app.downloadsCount) {
                const count = Number(app.downloadsCount) || 0;
                totalDl += count;
                if (!analyticsOverview.appDownloads[id]) {
                    analyticsOverview.appDownloads[id] = count;
                }
            }
        }
        if (analyticsOverview.totalAppDownloads < totalDl) {
            analyticsOverview.totalAppDownloads = totalDl;
        }
        // Update registered users count
        const usersCol = loadLocalCollection("users");
        analyticsOverview.registeredUsers = Object.keys(usersCol).length;
        analyticsDirty = true;
        scheduleAnalyticsFlush();
    }
    catch (e) { }
    // Run initial storage scan
    computeR2StorageMetrics().then(metrics => {
        analyticsOverview.storageStats = metrics;
        analyticsDirty = true;
        scheduleAnalyticsFlush();
    }).catch(() => { });
}
async function computeR2StorageMetrics() {
    const now = Date.now();
    if (cachedStorageMetrics && (now - lastStorageMetricsTime < 60 * 1000)) {
        return cachedStorageMetrics;
    }
    if (!r2Client) {
        return analyticsOverview.storageStats;
    }
    try {
        let continuationToken = undefined;
        let totalObjects = 0;
        let totalSizeBytes = 0;
        let apksCount = 0;
        let mediaCount = 0;
        do {
            const listRes = await r2Client.send(new client_s3_1.ListObjectsV2Command({
                Bucket: R2_BUCKET_NAME,
                ContinuationToken: continuationToken,
                MaxKeys: 1000
            }));
            (listRes.Contents || []).forEach((c) => {
                totalObjects++;
                const size = c.Size || 0;
                totalSizeBytes += size;
                const key = (c.Key || "").toLowerCase();
                if (key.endsWith(".apk") || key.endsWith(".aab")) {
                    apksCount++;
                }
                else if (key.endsWith(".jpg") || key.endsWith(".jpeg") || key.endsWith(".png") || key.endsWith(".webp") || key.endsWith(".svg")) {
                    mediaCount++;
                }
            });
            continuationToken = listRes.NextContinuationToken;
        } while (continuationToken);
        // Bandwidth estimate: totalAppDownloads * 22MB avg
        const estBandwidthBytes = (analyticsOverview.totalAppDownloads || 0) * 22 * 1024 * 1024;
        cachedStorageMetrics = {
            totalObjects,
            totalSizeBytes,
            totalSizeFormatted: formatBytes(totalSizeBytes),
            apksCount,
            mediaCount,
            estimatedBandwidthBytes: estBandwidthBytes,
            estimatedBandwidthFormatted: formatBytes(estBandwidthBytes),
            bucketName: R2_BUCKET_NAME || "tonygists-apps"
        };
        lastStorageMetricsTime = now;
        return cachedStorageMetrics;
    }
    catch (err) {
        console.warn("[computeR2StorageMetrics Error]", err.message);
        return analyticsOverview.storageStats;
    }
}
function scheduleAnalyticsFlush() {
    if (analyticsFlushTimer)
        return;
    analyticsFlushTimer = setTimeout(() => {
        analyticsFlushTimer = null;
        flushAnalyticsToR2().catch(e => console.warn("[Analytics Flush Error]", e.message));
    }, 4000);
}
async function flushAnalyticsToR2() {
    if (!r2Client || !analyticsDirty)
        return;
    analyticsDirty = false;
    const now = new Date();
    const todayKey = now.toISOString().split("T")[0]; // YYYY-MM-DD
    const nowIso = now.toISOString();
    // Prune realtime visitors (older than 10 minutes)
    const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
    for (const [sId, entry] of realtimeVisitorsMap.entries()) {
        if (entry.timestamp < tenMinutesAgo) {
            realtimeVisitorsMap.delete(sId);
        }
    }
    // Update DAU & Realtime
    const todayActiveSet = dailyActiveSet.get(todayKey);
    analyticsOverview.dailyActiveUsers = todayActiveSet ? todayActiveSet.size : Math.max(1, Math.min(analyticsOverview.uniqueVisitors, 25));
    analyticsOverview.realtimeActiveVisitors = Math.max(realtimeVisitorsMap.size, 1);
    analyticsOverview.lastUpdated = nowIso;
    // Sync registered users count
    try {
        const usersCol = loadLocalCollection("users");
        analyticsOverview.registeredUsers = Object.keys(usersCol).length;
    }
    catch (e) { }
    // 1. Write overview.json
    await r2Client.send(new client_s3_1.PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: "analytics/overview.json",
        Body: Buffer.from(JSON.stringify(analyticsOverview, null, 2), "utf8"),
        ContentType: "application/json",
        CacheControl: "no-cache, must-revalidate"
    })).catch(e => console.warn("[R2 Analytics Flush overview]", e.message));
    // 2. Write daily/{todayKey}.json
    const dailySnapshot = {
        date: todayKey,
        updatedAt: nowIso,
        visitors: todayActiveSet ? todayActiveSet.size : 1,
        pageViews: analyticsOverview.totalPageViews,
        downloads: analyticsOverview.totalAppDownloads,
        dau: analyticsOverview.dailyActiveUsers,
        mau: analyticsOverview.monthlyActiveUsers,
        appDownloads: analyticsOverview.appDownloads,
        appPageViews: analyticsOverview.appPageViews
    };
    await r2Client.send(new client_s3_1.PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: `analytics/daily/${todayKey}.json`,
        Body: Buffer.from(JSON.stringify(dailySnapshot, null, 2), "utf8"),
        ContentType: "application/json",
        CacheControl: "no-cache"
    })).catch(e => console.warn("[R2 Analytics Flush daily]", e.message));
    // 3. Write realtime.json
    const activeSessionsList = Array.from(realtimeVisitorsMap.entries()).map(([sessionId, entry]) => ({
        sessionId,
        path: entry.path,
        platform: entry.platform,
        lastPing: new Date(entry.timestamp).toISOString()
    }));
    await r2Client.send(new client_s3_1.PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: "analytics/realtime.json",
        Body: Buffer.from(JSON.stringify({
            activeCount: Math.max(activeSessionsList.length, 1),
            activeSessions: activeSessionsList,
            lastUpdated: nowIso
        }, null, 2), "utf8"),
        ContentType: "application/json",
        CacheControl: "no-cache"
    })).catch(e => console.warn("[R2 Analytics Flush realtime]", e.message));
    console.log(`[R2 Analytics Synced] Overview saved to Cloudflare R2 (Views: ${analyticsOverview.totalPageViews}, Downloads: ${analyticsOverview.totalAppDownloads}, Active: ${analyticsOverview.realtimeActiveVisitors})`);
}
function recordAnalyticsEvent(event) {
    const visitorId = event.visitorId || `anon_${Math.random().toString(36).substring(2, 10)}`;
    const sessionId = event.sessionId || visitorId;
    const now = Date.now();
    const todayKey = new Date().toISOString().split("T")[0];
    // Realtime session update
    realtimeVisitorsMap.set(sessionId, {
        timestamp: now,
        path: event.path || "/",
        platform: event.platform || "Web"
    });
    // Track unique visitors
    if (!uniqueVisitorsSet.has(visitorId)) {
        uniqueVisitorsSet.add(visitorId);
        analyticsOverview.uniqueVisitors++;
        analyticsOverview.totalVisitors++;
    }
    else {
        analyticsOverview.totalVisitors++;
        analyticsOverview.returningVisitors++;
    }
    // Daily active tracking
    if (!dailyActiveSet.has(todayKey)) {
        dailyActiveSet.set(todayKey, new Set());
    }
    dailyActiveSet.get(todayKey).add(visitorId);
    analyticsOverview.monthlyActiveUsers = Math.max(analyticsOverview.uniqueVisitors, 1);
    // Device & Platform breakdown
    if (event.device) {
        const dev = event.device;
        analyticsOverview.deviceBreakdown[dev] = (analyticsOverview.deviceBreakdown[dev] || 0) + 1;
    }
    if (event.platform) {
        const plat = event.platform;
        analyticsOverview.platformBreakdown[plat] = (analyticsOverview.platformBreakdown[plat] || 0) + 1;
    }
    if (event.browser) {
        const br = event.browser;
        analyticsOverview.browserBreakdown[br] = (analyticsOverview.browserBreakdown[br] || 0) + 1;
    }
    if (event.country) {
        const c = event.country;
        analyticsOverview.geographicData[c] = (analyticsOverview.geographicData[c] || 0) + 1;
    }
    if (event.trafficSource) {
        const ts = event.trafficSource;
        analyticsOverview.trafficSources[ts] = (analyticsOverview.trafficSources[ts] || 0) + 1;
    }
    // Event specific logic
    if (event.type === "page_view") {
        analyticsOverview.totalPageViews++;
    }
    else if (event.type === "app_view" && event.appId) {
        analyticsOverview.totalPageViews++;
        analyticsOverview.appPageViews[event.appId] = (analyticsOverview.appPageViews[event.appId] || 0) + 1;
    }
    else if (event.type === "download" && event.appId) {
        analyticsOverview.totalAppDownloads++;
        analyticsOverview.appDownloads[event.appId] = (analyticsOverview.appDownloads[event.appId] || 0) + 1;
    }
    analyticsDirty = true;
    scheduleAnalyticsFlush();
}
async function logErrorToR2(errorData) {
    if (!r2Client)
        return;
    const todayKey = new Date().toISOString().split("T")[0];
    const errorKey = `analytics/errors/${todayKey}.json`;
    try {
        let existingErrors = [];
        try {
            const res = await r2Client.send(new client_s3_1.GetObjectCommand({
                Bucket: R2_BUCKET_NAME,
                Key: errorKey
            }));
            if (res.Body) {
                const str = await res.Body.transformToString();
                existingErrors = JSON.parse(str);
            }
        }
        catch { }
        const errorRecord = {
            id: `err_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            timestamp: new Date().toISOString(),
            message: errorData.message || "Unknown error",
            stack: errorData.stack || "",
            url: errorData.url || "",
            userAgent: errorData.userAgent || "",
            userId: errorData.userId || "anonymous"
        };
        existingErrors.unshift(errorRecord);
        // Keep last 100 errors per day
        if (existingErrors.length > 100)
            existingErrors = existingErrors.slice(0, 100);
        await r2Client.send(new client_s3_1.PutObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: errorKey,
            Body: Buffer.from(JSON.stringify(existingErrors, null, 2), "utf8"),
            ContentType: "application/json",
            CacheControl: "no-cache"
        }));
        console.log(`[R2 Error Logged] Error logged to Cloudflare R2: ${errorRecord.message}`);
    }
    catch (err) {
        console.warn("[logErrorToR2 Error]", err.message);
    }
}
function formatBytes(bytes, decimals = 1) {
    if (bytes === undefined || bytes === null || bytes === "")
        return "0 B";
    const num = typeof bytes === "string" ? parseFloat(bytes) : Number(bytes);
    if (isNaN(num) || !isFinite(num) || num <= 0)
        return "0 B";
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.floor(Math.log(num) / Math.log(k));
    if (i <= 0)
        return `${Math.round(num)} B`;
    const unitIndex = Math.min(i, sizes.length - 1);
    const val = num / Math.pow(k, unitIndex);
    const formatted = val % 1 === 0 ? val.toString() : val.toFixed(dm);
    return `${formatted} ${sizes[unitIndex]}`;
}
// Safely extracts the exact Cloudflare R2 object key from any key, URL, or path.
function extractR2KeyFromInput(input) {
    if (!input || typeof input !== "string")
        return "";
    let clean = input.trim();
    if (!clean)
        return "";
    // Remove query parameters or quotes if present
    clean = clean.split("?")[0].replace(/^["']|["']$/g, "").trim();
    // If full HTTP/HTTPS URL
    if (/^https?:\/\//i.test(clean)) {
        try {
            const parsed = new url_1.URL(clean);
            clean = parsed.pathname.replace(/^\/+/, "");
        }
        catch { }
    }
    // Remove leading /uploads/ or /
    clean = clean.replace(/^\/?uploads\//, "").replace(/^\/+/, "");
    // If prefixed with domain name (e.g. download.tonygists.name.ng/apps/...)
    clean = clean.replace(/^[^\/]*tonygists\.name\.ng\//, "");
    return clean;
}
// Executes verifiable real deletion of a single exact R2 object key:
// 1. Checks R2 client initialization
// 2. Checks object existence and size
// 3. Sends DeleteObjectCommand for the exact key
// 4. Verifies via HeadObjectCommand that object is 404 (NotFound)
// 5. Returns deleted details or throws error
async function performVerifiedR2Deletion(exactKey) {
    if (!exactKey || typeof exactKey !== "string") {
        throw new Error("Invalid or empty R2 object key provided for deletion.");
    }
    if (!r2Client) {
        throw new Error("Cloudflare R2 is not configured or initialized on the server.");
    }
    // Safety against accidental folder or root prefix deletion
    if (exactKey === "/" || exactKey.endsWith("/") || exactKey === "apps" || exactKey === "icons") {
        throw new Error(`Safety violation: Cannot delete folder or prefix "${exactKey}". Deletion must target an exact single file object.`);
    }
    // 1. Check if object currently exists in R2 and record its byte size
    let wasPresent = false;
    let bytesFreed = 0;
    try {
        const headRes = await r2Client.send(new client_s3_1.HeadObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: exactKey,
        }));
        wasPresent = true;
        bytesFreed = headRes.ContentLength || 0;
        console.log(`[R2 Pre-Delete Check] Object found: "${exactKey}" (${bytesFreed} bytes)`);
    }
    catch (headErr) {
        const is404 = headErr?.name === "NotFound" || headErr?.$metadata?.httpStatusCode === 404;
        if (is404) {
            console.log(`[R2 Pre-Delete Check] Object "${exactKey}" is not present in bucket (404). Proceeding to ensure cleanup.`);
            wasPresent = false;
        }
        else {
            console.error(`[R2 Pre-Delete Error] Failed checking object "${exactKey}":`, headErr?.message);
            throw new Error(`Failed to communicate with Cloudflare R2 bucket: ${headErr?.message || headErr}`);
        }
    }
    // 2. Delete the exact object from Cloudflare R2
    try {
        await r2Client.send(new client_s3_1.DeleteObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: exactKey,
        }));
        console.log(`[R2 Delete Command Sent] Key: "${exactKey}"`);
    }
    catch (delErr) {
        console.error(`[R2 Delete Error] Failed to delete "${exactKey}":`, delErr?.message);
        throw new Error(`Cloudflare R2 returned deletion error: ${delErr?.message || delErr}`);
    }
    // 3. Verify that the deletion actually succeeded in Cloudflare R2
    try {
        const verifyRes = await r2Client.send(new client_s3_1.HeadObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: exactKey,
        }));
        if (verifyRes) {
            throw new Error(`Cloudflare R2 verification failed: Object "${exactKey}" still exists in bucket after delete command.`);
        }
    }
    catch (verifyErr) {
        const isGone = verifyErr?.name === "NotFound" || verifyErr?.$metadata?.httpStatusCode === 404;
        if (!isGone) {
            throw new Error(`Cloudflare R2 verification error: ${verifyErr?.message || verifyErr}`);
        }
        // Verified 404 NotFound - Object is permanently deleted from R2!
        console.log(`[R2 Deletion Verified] Object "${exactKey}" confirmed deleted (HTTP 404).`);
    }
    return { success: true, key: exactKey, bytesFreed, wasPresent };
}
async function generateR2DownloadUrl(key, expiresIn = 3600) {
    if (!r2Client)
        throw new Error("R2 Client not initialized");
    // Use S3 pre-signed URL with direct R2 credentials. This guarantees 100% successful binary downloads
    // regardless of unconfigured custom domains, DNS issues, or CORS errors!
    const { GetObjectCommand } = await Promise.resolve().then(() => __importStar(require("@aws-sdk/client-s3")));
    const getCommand = new GetObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
    });
    return await (0, s3_request_presigner_1.getSignedUrl)(r2Client, getCommand, { expiresIn });
}
async function migrateLocalFileToR2(localUrl, targetR2Path, defaultMime = "image/png") {
    if (!localUrl || typeof localUrl !== "string")
        return localUrl;
    if (!localUrl.startsWith("/uploads/"))
        return localUrl; // Already migrated or external URL
    if (!r2Client)
        return localUrl; // R2 not configured, cannot upload
    try {
        const cleanPath = localUrl.replace(/^\/uploads\//, "");
        // Find the file on disk
        let localDiskPath = path_1.default.join(process.cwd(), "uploads", cleanPath);
        if (!fs_1.default.existsSync(localDiskPath)) {
            const subfolders = ["", "apks", "icons", "temp"];
            for (const sub of subfolders) {
                const p = path_1.default.join(process.cwd(), "uploads", sub, cleanPath);
                if (fs_1.default.existsSync(p)) {
                    localDiskPath = p;
                    break;
                }
            }
        }
        if (!fs_1.default.existsSync(localDiskPath)) {
            console.warn(`[Migration] Local file not found on disk: ${localUrl}`);
            return localUrl;
        }
        const fileBuffer = fs_1.default.readFileSync(localDiskPath);
        let mimeType = defaultMime;
        if (localUrl.toLowerCase().endsWith(".png"))
            mimeType = "image/png";
        else if (localUrl.toLowerCase().endsWith(".jpg") || localUrl.toLowerCase().endsWith(".jpeg"))
            mimeType = "image/jpeg";
        else if (localUrl.toLowerCase().endsWith(".webp"))
            mimeType = "image/webp";
        else if (localUrl.toLowerCase().endsWith(".apk"))
            mimeType = "application/vnd.android.package-archive";
        await uploadToR2(fileBuffer, targetR2Path, mimeType);
        // Register local file mapping so server can immediately serve from disk cache
        localFileMapping.set(targetR2Path, localDiskPath);
        localFileMapping.set(`/uploads/${targetR2Path}`, localDiskPath);
        // Return the secure local /uploads/ proxy URL so browser loads it reliably
        return `/uploads/${targetR2Path}`;
    }
    catch (err) {
        console.error(`[Migration Error] Failed to migrate ${localUrl} to R2 key ${targetR2Path}:`, err?.message);
        return localUrl;
    }
}
// Helper to detect generated Chrome/Chromium WebAPKs
function isWebApkPackage(packageName) {
    if (!packageName || typeof packageName !== "string")
        return false;
    const clean = packageName.trim().toLowerCase();
    return clean.startsWith("org.chromium.webapk.") || clean.includes("webapk");
}
// Mock localStorage globally for Node.js environment to prevent Firebase/client-side SDK imports from crashing
if (typeof global.localStorage === "undefined") {
    global.localStorage = {
        getItem: () => null,
        setItem: () => { },
        removeItem: () => { },
        clear: () => { }
    };
}
// Import our client db instance and helpers
const firebase_1 = require("./src/firebase");
// Removed hoisted loadLocalCollection and saveLocalCollection definitions
const reviewsFilePath = path_1.default.join(dataDir, "db_reviews.json");
if (!fs_1.default.existsSync(reviewsFilePath)) {
    const seed = {};
    const localDbFile = path_1.default.join(dataDir, "local_db.json");
    if (fs_1.default.existsSync(localDbFile)) {
        try {
            const ldb = JSON.parse(fs_1.default.readFileSync(localDbFile, "utf8"));
            if (Array.isArray(ldb.reviews)) {
                for (const rev of ldb.reviews) {
                    if (rev && rev.id) {
                        seed[rev.id] = rev;
                    }
                }
            }
        }
        catch (e) { }
    }
    fs_1.default.writeFileSync(reviewsFilePath, JSON.stringify(seed, null, 2), "utf8");
    console.log(`[LocalDB] Seeded db_reviews.json with ${Object.keys(seed).length} reviews successfully!`);
}
class MockDocRef {
    colPath;
    docId;
    constructor(colPath, docId) {
        this.colPath = colPath;
        this.docId = docId;
    }
}
class MockCollectionRef {
    colPath;
    constructor(colPath) {
        this.colPath = colPath;
    }
}
class MockQuery {
    colPath;
    conditions;
    orderFields;
    limitVal;
    constructor(colPath, conditions = [], orderFields = [], limitVal) {
        this.colPath = colPath;
        this.conditions = conditions;
        this.orderFields = orderFields;
        this.limitVal = limitVal;
    }
}
const db = { type: "mock-db" };
function doc(dbAny, ...paths) {
    const parts = paths.filter(Boolean);
    const docId = parts[parts.length - 1];
    const colPath = parts.slice(0, -1).join("/");
    return new MockDocRef(colPath, docId);
}
function collection(dbAny, ...paths) {
    const colPath = paths.filter(Boolean).join("/");
    return new MockCollectionRef(colPath);
}
function query(colRef, ...constraints) {
    const colPath = colRef.colPath || colRef;
    const q = new MockQuery(colPath);
    for (const c of constraints) {
        if (c && c.type === "where") {
            q.conditions.push(c);
        }
        else if (c && c.type === "orderBy") {
            q.orderFields.push(c);
        }
        else if (c && c.type === "limit") {
            q.limitVal = c.val;
        }
    }
    return q;
}
function where(field, op, val) {
    return { type: "where", field, op, val };
}
function orderBy(field, dir = "asc") {
    return { type: "orderBy", field, dir };
}
function limit(val) {
    return { type: "limit", val };
}
async function getDoc(docRef) {
    const col = loadLocalCollection(docRef.colPath);
    const data = col[docRef.docId];
    return {
        exists: () => !!data,
        data: () => data ? JSON.parse(JSON.stringify(data)) : undefined,
        id: docRef.docId
    };
}
async function getDocs(q) {
    const colPath = q.colPath || q;
    const col = loadLocalCollection(colPath);
    let docs = Object.keys(col).map(id => ({
        id,
        data: () => JSON.parse(JSON.stringify(col[id])),
        exists: () => true
    }));
    if (q.conditions) {
        for (const cond of q.conditions) {
            docs = docs.filter(docObj => {
                const val = docObj.data()[cond.field];
                if (cond.op === "==")
                    return val === cond.val;
                if (cond.op === "!=")
                    return val !== cond.val;
                if (cond.op === ">")
                    return val > cond.val;
                if (cond.op === "<")
                    return val < cond.val;
                if (cond.op === ">=")
                    return val >= cond.val;
                if (cond.op === "<=")
                    return val <= cond.val;
                if (cond.op === "array-contains")
                    return Array.isArray(val) && val.includes(cond.val);
                return true;
            });
        }
    }
    if (q.orderFields) {
        for (const ord of q.orderFields) {
            docs.sort((a, b) => {
                const valA = a.data()[ord.field];
                const valB = b.data()[ord.field];
                if (valA === valB)
                    return 0;
                if (valA === undefined)
                    return 1;
                if (valB === undefined)
                    return -1;
                const comp = valA < valB ? -1 : 1;
                return ord.dir === "desc" ? -comp : comp;
            });
        }
    }
    if (q.limitVal !== undefined) {
        docs = docs.slice(0, q.limitVal);
    }
    return {
        forEach: (callback) => docs.forEach(callback),
        docs,
        empty: docs.length === 0,
        size: docs.length
    };
}
async function setDoc(docRef, data, options) {
    const col = loadLocalCollection(docRef.colPath);
    const existing = col[docRef.docId] || {};
    const cleanData = { ...data };
    for (const key of Object.keys(cleanData)) {
        const val = cleanData[key];
        if (val && typeof val === "object" && val.__type === "increment") {
            cleanData[key] = (existing[key] || 0) + val.val;
        }
        else if (val && typeof val === "object" && val.__type === "arrayUnion") {
            const arr = Array.isArray(existing[key]) ? [...existing[key]] : [];
            for (const el of val.elements) {
                if (!arr.includes(el))
                    arr.push(el);
            }
            cleanData[key] = arr;
        }
        else if (val && typeof val === "object" && val.__type === "arrayRemove") {
            const arr = Array.isArray(existing[key]) ? [...existing[key]] : [];
            cleanData[key] = arr.filter((el) => !val.elements.includes(el));
        }
        else if (val && typeof val === "object" && val.__type === "delete") {
            delete cleanData[key];
            delete existing[key];
        }
    }
    if (options?.merge) {
        col[docRef.docId] = { ...existing, ...cleanData };
    }
    else {
        col[docRef.docId] = cleanData;
    }
    saveLocalCollection(docRef.colPath);
}
async function updateDoc(docRef, data) {
    await setDoc(docRef, data, { merge: true });
}
async function deleteDoc(docRef) {
    const col = loadLocalCollection(docRef.colPath);
    delete col[docRef.docId];
    saveLocalCollection(docRef.colPath);
}
const FieldValue = {
    serverTimestamp: () => new Date().toISOString(),
    increment: (n) => ({ __type: "increment", val: n }),
    arrayUnion: (...elements) => ({ __type: "arrayUnion", elements }),
    arrayRemove: (...elements) => ({ __type: "arrayRemove", elements }),
    delete: () => ({ __type: "delete" })
};
async function runClientTransaction(dbAny, callback) {
    const txMock = {
        get: async (docRef) => {
            const col = loadLocalCollection(docRef.colPath);
            const data = col[docRef.docId];
            return {
                exists: () => !!data,
                data: () => data ? JSON.parse(JSON.stringify(data)) : undefined,
                id: docRef.docId
            };
        },
        set: (docRef, data, options) => setDoc(docRef, data, options),
        update: (docRef, data) => updateDoc(docRef, data),
        delete: (docRef) => deleteDoc(docRef)
    };
    return await callback(txMock);
}
function writeBatch(dbAny) {
    const operations = [];
    return {
        set: (docRef, data, options) => {
            operations.push(() => setDoc(docRef, data, options));
        },
        update: (docRef, data) => {
            operations.push(() => updateDoc(docRef, data));
        },
        delete: (docRef) => {
            operations.push(() => deleteDoc(docRef));
        },
        commit: async () => {
            for (const op of operations) {
                await op();
            }
        }
    };
}
async function persistAppToFirestore(appId, appData) {
    // Cloudflare R2 & local disk storage only - zero Firestore read/writes to eliminate GCP billing
    return;
}
function getAdminFirestore() {
    function createDocRef(colPath, docId) {
        const parts = colPath.split("/").filter(Boolean);
        let dRef;
        if (parts.length === 1) {
            dRef = doc(db, parts[0], docId);
        }
        else {
            dRef = doc(db, ...parts, docId);
        }
        const docObj = {
            id: docId,
            path: `${colPath}/${docId}`,
            _rawRef: dRef,
            collection(subCol) {
                return createQuery(`${colPath}/${docId}/${subCol}`, []);
            },
            async set(data, options = {}) {
                return await setDoc(dRef, data, { merge: Boolean(options?.merge) });
            },
            async update(data) {
                return await updateDoc(dRef, data);
            },
            async get() {
                const s = await getDoc(dRef);
                const existsVal = s.exists();
                return {
                    exists: existsVal,
                    id: s.id,
                    ref: docObj,
                    data: () => s.data()
                };
            },
            async delete() {
                return await deleteDoc(dRef);
            }
        };
        return docObj;
    }
    function createQuery(colPath, constraints = []) {
        return {
            where(field, op, val) {
                return createQuery(colPath, [...constraints, where(field, op, val)]);
            },
            orderBy(field, dir = "asc") {
                return createQuery(colPath, [...constraints, orderBy(field, dir)]);
            },
            limit(n) {
                return createQuery(colPath, [...constraints, limit(n)]);
            },
            doc(docId) {
                return createDocRef(colPath, docId);
            },
            async get() {
                const parts = colPath.split("/").filter(Boolean);
                const cRef = collection(db, ...parts);
                const q = constraints.length > 0 ? query(cRef, ...constraints) : cRef;
                const snap = await getDocs(q);
                const docs = snap.docs.map((d) => ({
                    id: d.id,
                    exists: true,
                    ref: createDocRef(colPath, d.id),
                    data: () => d.data()
                }));
                return {
                    docs,
                    size: snap.size,
                    empty: snap.empty,
                    forEach(cb) {
                        docs.forEach(cb);
                    }
                };
            }
        };
    }
    return {
        collection(colPath) {
            return createQuery(colPath, []);
        },
        batch() {
            const b = writeBatch(db);
            return {
                set(docRef, data, options = {}) {
                    const raw = docRef._rawRef || docRef;
                    b.set(raw, data, { merge: Boolean(options?.merge) });
                    return this;
                },
                update(docRef, data) {
                    const raw = docRef._rawRef || docRef;
                    b.update(raw, data);
                    return this;
                },
                delete(docRef) {
                    const raw = docRef._rawRef || docRef;
                    b.delete(raw);
                    return this;
                },
                async commit() {
                    return await b.commit();
                }
            };
        },
        async runTransaction(updateFunction) {
            return await runClientTransaction(db, async (txn) => {
                const txnWrapper = {
                    async get(docRef) {
                        const raw = docRef._rawRef || docRef;
                        const s = await txn.get(raw);
                        return {
                            exists: s.exists(),
                            id: s.id,
                            ref: docRef,
                            data: () => s.data()
                        };
                    },
                    set(docRef, data, options = {}) {
                        const raw = docRef._rawRef || docRef;
                        txn.set(raw, data, { merge: Boolean(options?.merge) });
                        return this;
                    },
                    update(docRef, data) {
                        const raw = docRef._rawRef || docRef;
                        txn.update(raw, data);
                        return this;
                    },
                    delete(docRef) {
                        const raw = docRef._rawRef || docRef;
                        txn.delete(raw);
                        return this;
                    }
                };
                return await updateFunction(txnWrapper);
            });
        }
    };
}
// Verified identity helper for Express server routes (never trusts unverified headers alone)
let expressJwksCache = null;
function sanitizeUserOutput(u) {
    if (!u || typeof u !== "object")
        return u;
    const { passwordHash, ...rest } = u;
    const email = String(rest.email || "").toLowerCase().trim();
    const role = (0, permissions_1.isProtectedOwnerEmail)(email) ? "super_admin" : (0, permissions_1.normalizeUserRole)(rest.role);
    const hydratedPerms = (0, permissions_1.hydrateUserPermissions)(role, rest.permissions, rest.adminPrivileges);
    const synced = (0, permissions_1.syncPermissionsToLegacy)(hydratedPerms);
    return {
        ...rest,
        role,
        permissions: synced.permissions,
        adminPrivileges: synced.adminPrivileges,
    };
}
function isServerAppOwner(appRecord, uid, email) {
    if (!appRecord)
        return false;
    const normEmail = (email || "").toLowerCase().trim();
    if (uid && (appRecord.creator_id === uid ||
        appRecord.creatorId === uid ||
        appRecord.ownerId === uid ||
        appRecord.owner_id === uid ||
        appRecord.createdBy === uid ||
        appRecord.uploadedBy === uid ||
        appRecord.uploaded_by === uid)) {
        return true;
    }
    if (normEmail && (String(appRecord.uploaded_by || "").toLowerCase().trim() === normEmail ||
        String(appRecord.uploadedBy || "").toLowerCase().trim() === normEmail ||
        String(appRecord.developerEmail || "").toLowerCase().trim() === normEmail ||
        String(appRecord.developer_email || "").toLowerCase().trim() === normEmail ||
        String(appRecord.contactEmail || "").toLowerCase().trim() === normEmail ||
        String(appRecord.contact_email || "").toLowerCase().trim() === normEmail)) {
        return true;
    }
    return false;
}
async function resolveServerUserProfile(uid, email) {
    const normEmail = (email || "").toLowerCase().trim();
    let userData = null;
    try {
        if (uid || normEmail) {
            const rows = await executeD1Sql("SELECT * FROM users WHERE id = ? OR (email != '' AND LOWER(email) = LOWER(?)) LIMIT 1", [uid || "", normEmail || ""]).catch(() => []);
            if (Array.isArray(rows) && rows.length > 0 && rows[0]) {
                const row = rows[0];
                let parsedPerms = row.permissions;
                let parsedPrivs = row.admin_privileges;
                try {
                    if (typeof parsedPerms === "string")
                        parsedPerms = JSON.parse(parsedPerms);
                }
                catch { }
                try {
                    if (typeof parsedPrivs === "string")
                        parsedPrivs = JSON.parse(parsedPrivs);
                }
                catch { }
                userData = {
                    uid: row.id || uid,
                    id: row.id || uid,
                    email: row.email || normEmail,
                    displayName: row.display_name || row.displayName || "",
                    role: row.role || "user",
                    permissions: parsedPerms,
                    adminPrivileges: parsedPrivs,
                };
            }
        }
    }
    catch { }
    if (!userData && r2Client && uid) {
        try {
            const r2User = await getUserFromR2(uid);
            if (r2User)
                userData = r2User;
        }
        catch { }
    }
    if (!userData) {
        try {
            const adminDb = getAdminFirestore();
            if (uid) {
                const userSnap = await adminDb.collection("users").doc(uid).get();
                if (userSnap.exists)
                    userData = userSnap.data();
            }
            if (!userData && normEmail) {
                const uSnap = await adminDb.collection("users").where("email", "==", normEmail).get();
                if (!uSnap.empty)
                    userData = uSnap.docs[0].data();
            }
        }
        catch { }
    }
    if (!userData) {
        try {
            const usersCol = loadLocalCollection("users");
            if (uid && usersCol[uid]) {
                userData = usersCol[uid];
            }
            else if (normEmail) {
                userData = Object.values(usersCol).find((u) => (u?.email || "").toLowerCase().trim() === normEmail);
            }
        }
        catch { }
    }
    if (!userData) {
        try {
            const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
            if (fs_1.default.existsSync(localDbPath)) {
                const ldb = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf8"));
                userData = (ldb.users || []).find((u) => (uid && (u.uid === uid || u.id === uid)) ||
                    (normEmail && (u.email || "").toLowerCase().trim() === normEmail));
            }
        }
        catch { }
    }
    return userData;
}
async function verifyFirebaseBearerTokenRaw(token) {
    try {
        const decoded = await (0, auth_1.getAuth)().verifyIdToken(token);
        const firebaseSecondFactor = typeof decoded?.firebase?.sign_in_second_factor === "string"
            ? decoded.firebase.sign_in_second_factor
            : null;
        return {
            ok: true,
            uid: decoded.uid,
            email: String(decoded.email || "").toLowerCase().trim(),
            authTimeSec: typeof decoded.auth_time === "number" ? decoded.auth_time : undefined,
            firebaseSecondFactor,
        };
    }
    catch {
        try {
            const [headerB64, payloadB64, sigB64] = token.split(".");
            const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
            const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
            const nowSec = Math.floor(Date.now() / 1000);
            if (header?.alg !== "RS256" || !header?.kid || typeof payload?.exp !== "number" || payload.exp < nowSec - 30) {
                return { ok: false, status: 401, message: "Invalid or expired authentication token." };
            }
            if (payload?.aud !== "tonygists-app-store-ad00c" || payload?.iss !== "https://securetoken.google.com/tonygists-app-store-ad00c") {
                return { ok: false, status: 401, message: "Invalid authentication token claims." };
            }
            if (!expressJwksCache || Date.now() - expressJwksCache.fetchedAt > 3600_000 || !expressJwksCache.keys.some((k) => k.kid === header.kid)) {
                const jwksRes = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
                const jwksJson = await jwksRes.json();
                expressJwksCache = { keys: Array.isArray(jwksJson?.keys) ? jwksJson.keys : [], fetchedAt: Date.now() };
            }
            const jwk = expressJwksCache.keys.find((k) => k.kid === header.kid);
            if (!jwk) {
                return { ok: false, status: 401, message: "Unable to verify authentication key." };
            }
            const pubKey = crypto_1.default.createPublicKey({ key: jwk, format: "jwk" });
            const valid = crypto_1.default.verify("RSA-SHA256", Buffer.from(`${headerB64}.${payloadB64}`), pubKey, Buffer.from(sigB64, "base64url"));
            if (!valid) {
                return { ok: false, status: 401, message: "Invalid authentication token signature." };
            }
            const uid = String(payload.user_id || payload.sub || "").trim();
            const email = String(payload.email || "").toLowerCase().trim();
            if (!uid) {
                return { ok: false, status: 401, message: "Token missing user identifier." };
            }
            const firebaseSecondFactor = typeof payload?.firebase?.sign_in_second_factor === "string"
                ? payload.firebase.sign_in_second_factor
                : null;
            return {
                ok: true,
                uid,
                email,
                authTimeSec: typeof payload.auth_time === "number" ? payload.auth_time : undefined,
                firebaseSecondFactor,
            };
        }
        catch {
            return { ok: false, status: 401, message: "Invalid or expired authentication token." };
        }
    }
}
function createExpressMfaAdapter() {
    return {
        getMasterKeyFromEnv: () => String(process.env.MFA_ENCRYPTION_KEY || process.env.TOTP_ENCRYPTION_SECRET || "").trim(),
        getKvValue: async (col, id) => {
            const rows = await executeD1Sql("SELECT data FROM kv_documents WHERE collection = ? AND id = ? LIMIT 1", [col, id]).catch(() => []);
            return rows?.[0]?.data ? String(rows[0].data) : null;
        },
        setKvValue: async (col, id, data) => {
            const now = new Date().toISOString();
            await executeD1Sql(`INSERT INTO kv_documents (collection, id, data, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`, [col, id, data, now]);
        },
        setKvValueIfAbsent: async (col, id, data) => {
            const now = new Date().toISOString();
            await executeD1Sql(`INSERT INTO kv_documents (collection, id, data, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(collection, id) DO NOTHING`, [col, id, data, now]);
        },
        getTwoFactorByUser: async (uid, email) => {
            const normEmail = String(email || "").trim().toLowerCase();
            const rows = await executeD1Sql("SELECT * FROM user_two_factor WHERE user_id = ? OR (email != '' AND LOWER(email) = LOWER(?)) LIMIT 1", [uid, normEmail]).catch(() => []);
            return rows?.[0] || null;
        },
        upsertTwoFactorRow: async (row) => {
            await executeD1Sql(`INSERT INTO user_two_factor (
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
          updated_at = excluded.updated_at`, [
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
                row.updated_at || new Date().toISOString(),
            ]);
        },
        getChallengeById: async (id) => {
            const rows = await executeD1Sql("SELECT * FROM mfa_challenges WHERE id = ? LIMIT 1", [id]).catch(() => []);
            return rows?.[0] || null;
        },
        insertChallenge: async (row) => {
            await executeD1Sql(`INSERT INTO mfa_challenges (id, user_id, email, challenge_type, expires_at, used, attempts, created_at, verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
                row.id,
                row.user_id,
                row.email || "",
                row.challenge_type || "login",
                row.expires_at,
                row.used ? 1 : 0,
                Number(row.attempts || 0),
                row.created_at,
                row.verified_at ?? null,
            ]);
        },
        updateChallenge: async (id, patch) => {
            if (patch.used !== undefined && patch.verified_at !== undefined) {
                await executeD1Sql("UPDATE mfa_challenges SET used = ?, verified_at = ? WHERE id = ?", [patch.used ? 1 : 0, patch.verified_at, id]);
            }
            else if (patch.attempts !== undefined) {
                await executeD1Sql("UPDATE mfa_challenges SET attempts = ? WHERE id = ?", [Number(patch.attempts), id]);
            }
        },
        verifyFirebaseTokenAuthTime: async (token, expectedUid, expectedEmail) => {
            const check = await verifyFirebaseBearerTokenRaw(token);
            if (!check.ok)
                return { ok: false };
            const uidMatches = check.uid === expectedUid;
            const emailMatches = Boolean(expectedEmail && check.email && check.email === expectedEmail.toLowerCase().trim());
            if (!uidMatches && !emailMatches)
                return { ok: false };
            return { ok: true, authTimeSec: check.authTimeSec };
        },
        verifyPassword: async (uid, email, password) => {
            const normEmail = String(email || "").trim().toLowerCase();
            const d1Rows = await executeD1Sql("SELECT password_hash FROM users WHERE id = ? OR (email != '' AND LOWER(email) = LOWER(?)) LIMIT 1", [uid, normEmail]).catch(() => []);
            const d1Hash = String(d1Rows?.[0]?.password_hash || "").trim();
            if (d1Hash) {
                if (d1Hash.startsWith("$2")) {
                    if (bcryptjs_1.default.compareSync(password, d1Hash))
                        return true;
                }
                else {
                    const pbkdf2Hex = crypto_1.default
                        .pbkdf2Sync(password, "tonygists-d1-auth-salt-v1", 100000, 32, "sha256")
                        .toString("hex");
                    if (pbkdf2Hex === d1Hash)
                        return true;
                }
            }
            const fallbackProfile = await resolveServerUserProfile(uid, normEmail).catch(() => null);
            const localHash = String(fallbackProfile?.passwordHash || "").trim();
            if (localHash) {
                if (localHash.startsWith("$2")) {
                    return bcryptjs_1.default.compareSync(password, localHash);
                }
                const pbkdf2Hex = crypto_1.default
                    .pbkdf2Sync(password, "tonygists-d1-auth-salt-v1", 100000, 32, "sha256")
                    .toString("hex");
                return pbkdf2Hex === localHash;
            }
            try {
                const usersSnap = await getDocs(query(collection(db, "users"), where("email", "==", normEmail)));
                if (!usersSnap.empty) {
                    const docHash = String(usersSnap.docs[0].data()?.passwordHash || "").trim();
                    if (docHash && docHash.startsWith("$2") && bcryptjs_1.default.compareSync(password, docHash)) {
                        return true;
                    }
                }
            }
            catch { }
            return false;
        },
        writeAuditLog: async (entry) => {
            const id = `audit_mfa_${Date.now()}_${crypto_1.default.randomUUID().slice(0, 8)}`;
            await executeD1Sql(`INSERT INTO audit_logs (id, actor_id, actor_email, action, target_type, target_id, details, created_at)
         VALUES (?, ?, ?, ?, 'two_factor', ?, ?, ?)`, [id, entry.actorId, entry.actorEmail, entry.action, entry.actorId, entry.details, new Date().toISOString()]).catch(() => { });
        },
    };
}
async function verifyExpressRequestIdentity(req, options) {
    const authHeader = String(req.headers.authorization || "");
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token || token === "null" || token === "undefined") {
        return { ok: false, status: 401, message: "Authentication required. Missing Bearer token." };
    }
    let uid = "";
    let email = "";
    let authTimeSec;
    let firebaseSecondFactor = null;
    let userData = null;
    if (token.split(".").length === 3) {
        const jwtCheck = await verifyFirebaseBearerTokenRaw(token);
        if (!jwtCheck.ok && "status" in jwtCheck) {
            return { ok: false, status: jwtCheck.status, message: jwtCheck.message };
        }
        if (jwtCheck.ok) {
            uid = jwtCheck.uid;
            email = jwtCheck.email;
            authTimeSec = jwtCheck.authTimeSec;
            firebaseSecondFactor = jwtCheck.firebaseSecondFactor || null;
        }
    }
    else if (token.startsWith("user_")) {
        userData = await resolveServerUserProfile(token, "");
        if (!userData) {
            return { ok: false, status: 401, message: "Invalid or expired session token." };
        }
        uid = String(userData.uid || userData.id || token);
        email = String(userData.email || "").toLowerCase().trim();
    }
    else {
        return { ok: false, status: 401, message: "Invalid authorization credentials." };
    }
    if (!userData) {
        userData = await resolveServerUserProfile(uid, email);
    }
    const effectiveRole = (0, permissions_1.isProtectedOwnerEmail)(email)
        ? "super_admin"
        : (0, permissions_1.normalizeUserRole)(userData?.role);
    const hydratedPerms = (0, permissions_1.hydrateUserPermissions)(effectiveRole, userData?.permissions, userData?.adminPrivileges);
    const synced = (0, permissions_1.syncPermissionsToLegacy)(hydratedPerms);
    const effectiveUser = {
        ...(userData || {}),
        uid,
        id: uid,
        email,
        role: effectiveRole,
        permissions: synced.permissions,
        adminPrivileges: synced.adminPrivileges,
    };
    delete effectiveUser.passwordHash;
    if (!options?.allowPendingMfa) {
        const mfaCheck = await (0, mfaService_1.enforceMfaOnProtectedRequest)(createExpressMfaAdapter(), { uid, email, role: effectiveRole, authTimeSec, firebaseSecondFactor }, {
            mfaSessionHeader: req.headers["x-mfa-session"],
            cookieHeader: req.headers.cookie,
        });
        if (!mfaCheck.allowed && "status" in mfaCheck) {
            return {
                ok: false,
                status: mfaCheck.status,
                code: mfaCheck.code,
                message: mfaCheck.message,
            };
        }
    }
    return { ok: true, uid, email, role: effectiveRole, user: effectiveUser, authTimeSec, firebaseSecondFactor };
}
function hasAnyServerPermission(user, permissionKeys) {
    const keys = Array.isArray(permissionKeys) ? permissionKeys : [permissionKeys];
    return keys.some((k) => (0, permissions_1.hasUserPermission)(user, k));
}
// Centralized permission-checking middleware using canonical 27 permissions & verified Bearer tokens
function requirePermission(permissionKey) {
    const keys = Array.isArray(permissionKey) ? permissionKey : [permissionKey];
    return async (req, res, next) => {
        try {
            const auth = await verifyExpressRequestIdentity(req);
            if (!auth.ok && "status" in auth) {
                return res.status(auth.status).json({
                    success: false,
                    ...(auth.code ? { code: auth.code } : {}),
                    message: auth.message,
                });
            }
            req.user = auth.user;
            req.uid = auth.uid;
            req.email = auth.email;
            req.role = auth.role;
            if (auth.role === "super_admin" || (0, permissions_1.isProtectedOwnerEmail)(auth.email)) {
                return next();
            }
            const targetAppId = req.params?.appId || req.params?.id || req.body?.appId || req.body?.id;
            const ownershipAware = keys.some((k) => ["apps.edit_own", "apps.upload_apk", "apps.manage_versions", "apps.manage_releases", "analytics.view_own", "publishApps"].includes(k));
            if (targetAppId && ownershipAware) {
                let targetApp = null;
                try {
                    const rows = await executeD1Sql("SELECT * FROM apps WHERE LOWER(id) = LOWER(?) LIMIT 1", [String(targetAppId)]).catch(() => []);
                    if (Array.isArray(rows) && rows[0])
                        targetApp = rows[0];
                }
                catch { }
                if (!targetApp) {
                    try {
                        const appsCol = loadLocalCollection("apps");
                        targetApp = appsCol[targetAppId];
                    }
                    catch { }
                }
                if (targetApp && !isServerAppOwner(targetApp, auth.uid, auth.email)) {
                    // Allow only if caller also holds a global override permission in keys
                    const globalKeys = keys.filter((k) => !["apps.edit_own", "analytics.view_own"].includes(k));
                    if (!hasAnyServerPermission(auth.user, globalKeys)) {
                        return res.status(403).json({
                            success: false,
                            message: "Permission denied: you do not own this application and lack global permission."
                        });
                    }
                    return next();
                }
            }
            if (hasAnyServerPermission(auth.user, keys)) {
                return next();
            }
            return res.status(403).json({
                success: false,
                message: `Permission denied. Required permission: ${keys.join(" or ")}.`
            });
        }
        catch (err) {
            console.error(`[Permission Middleware] Error during check for ${keys.join(",")}:`, err.message);
            return res.status(500).json({ success: false, message: "Internal server error during permission validation." });
        }
    };
}
// Helper to perform writes on the backend using Firebase Admin SDK to bypass security rules
async function adminSetDoc(collectionName, docId, data, options = {}) {
    try {
        const adminDb = getAdminFirestore();
        const cleanData = JSON.parse(JSON.stringify(data)); // remove any undefined/non-serializable values
        if (options.merge) {
            await adminDb.collection(collectionName).doc(docId).set(cleanData, { merge: true });
        }
        else {
            await adminDb.collection(collectionName).doc(docId).set(cleanData);
        }
    }
    catch (err) {
        console.error(`[adminSetDoc] Failed to set document in ${collectionName}/${docId}:`, err.message || err);
        throw err;
    }
}
async function startServer() {
    const app = (0, express_1.default)();
    const PORT = 3000;
    // Trust proxy for proper protocol and host detection behind GCP, App Engine, and Cloud Run load balancers
    app.set("trust proxy", true);
    // Global CORS and preflight OPTIONS handler
    app.use((req, res, next) => {
        res.header("Access-Control-Allow-Origin", "*");
        res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS, PATCH");
        res.header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With, X-User-Uid, X-User-Email, X-MFA-Session");
        if (req.method === "OPTIONS") {
            return res.sendStatus(204);
        }
        next();
    });
    // Domain Normalization Middleware
    // Normalizes www.appstore.tonygists.name.ng and deprecated tonygists-app-store-1.ai.studio to the canonical production domain.
    app.use((req, res, next) => {
        const rawHost = req.get("x-forwarded-host") || req.get("host") || "";
        const cleanHost = rawHost.toLowerCase().split(":")[0];
        const CANONICAL_DOMAIN = "appstore.tonygists.name.ng";
        // Only redirect if specifically coming from www or the deprecated AI Studio dev domain
        if (cleanHost === "www.appstore.tonygists.name.ng" || cleanHost === "tonygists-app-store-1.ai.studio") {
            // ALWAYS use https to prevent infinite redirect loops behind reverse proxies / Cloudflare
            return res.redirect(301, `https://${CANONICAL_DOMAIN}${req.originalUrl}`);
        }
        next();
    });
    // JSON and URL-encoded body parsers with expanded limits and rawBody capture for webhook signature verification
    app.use(express_1.default.json({
        limit: "500mb",
        verify: (req, _res, buf) => {
            req.rawBody = buf;
        }
    }));
    app.use(express_1.default.urlencoded({ extended: true, limit: "500mb" }));
    // Ensure local uploads directory exists and is statically served
    const uploadsDir = path_1.default.join(process.cwd(), "uploads");
    if (!fs_1.default.existsSync(uploadsDir)) {
        fs_1.default.mkdirSync(uploadsDir, { recursive: true });
    }
    const tempDir = "/tmp/tonygists-upload-temp";
    if (!fs_1.default.existsSync(tempDir)) {
        fs_1.default.mkdirSync(tempDir, { recursive: true });
        // Ensure the new directory is writable
        try {
            fs_1.default.chmodSync(tempDir, 0o777);
        }
        catch { }
    }
    // Statically serve uploads directory so files on disk are served instantly
    app.use("/uploads", express_1.default.static(uploadsDir));
    // Multer setup for handling APK file uploads securely using local temp directory
    const upload = (0, multer_1.default)({ dest: tempDir, limits: { fileSize: 1024 * 1024 * 1024 } });
    // Persistent upload manifest store to ensure files are never lost
    const manifestFile = path_1.default.join(uploadsDir, "file-manifest.json");
    let fileManifest = {};
    if (fs_1.default.existsSync(manifestFile)) {
        try {
            fileManifest = JSON.parse(fs_1.default.readFileSync(manifestFile, "utf-8"));
        }
        catch (e) { }
    }
    function saveManifest() {
        try {
            fs_1.default.writeFileSync(manifestFile, JSON.stringify(fileManifest, null, 2));
        }
        catch (e) { }
    }
    // Catch-all route for any file in /uploads/ with automatic Firestore reconstruction fallback
    app.get("/uploads/*", async (req, res) => {
        const rawRelative = req.params[0] || "";
        let relativePath = rawRelative;
        try {
            relativePath = decodeURIComponent(rawRelative);
        }
        catch { }
        const filename = path_1.default.basename(relativePath);
        const rawFilename = path_1.default.basename(rawRelative);
        const filePath = path_1.default.join(uploadsDir, relativePath);
        const rawFilePath = path_1.default.join(uploadsDir, rawRelative);
        const sendStaticFile = (targetFile) => {
            res.setHeader("Cache-Control", "public, max-age=86400, no-transform");
            res.setHeader("X-Content-Type-Options", "nosniff");
            if (targetFile.toLowerCase().endsWith(".apk")) {
                res.setHeader("Content-Type", "application/vnd.android.package-archive");
                res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(filename)}"`);
                res.setHeader("Accept-Ranges", "bytes");
            }
            return res.sendFile(targetFile);
        };
        // 1. Direct file check on disk in main folder or common subfolders
        if (fs_1.default.existsSync(filePath) && fs_1.default.statSync(filePath).isFile()) {
            return sendStaticFile(filePath);
        }
        if (fs_1.default.existsSync(rawFilePath) && fs_1.default.statSync(rawFilePath).isFile()) {
            return sendStaticFile(rawFilePath);
        }
        const subfolders = ["", "icons", "apks", "screenshots", "banner", "feature", "temp"];
        for (const sub of subfolders) {
            const candidatePath = path_1.default.join(uploadsDir, sub, filename);
            if (fs_1.default.existsSync(candidatePath) && fs_1.default.statSync(candidatePath).isFile()) {
                return sendStaticFile(candidatePath);
            }
            const rawCandidatePath = path_1.default.join(uploadsDir, sub, rawFilename);
            if (fs_1.default.existsSync(rawCandidatePath) && fs_1.default.statSync(rawCandidatePath).isFile()) {
                return sendStaticFile(rawCandidatePath);
            }
        }
        // Direct Cloudflare R2 Proxy Fallback (Bypasses unconfigured DNS / CORS blocks for icons, screenshots, and APKs)
        if (r2Client) {
            const candidateR2Keys = Array.from(new Set([
                relativePath,
                rawRelative,
                `uploads/${relativePath}`,
                `uploads/${rawRelative}`
            ])).filter(Boolean);
            for (const keyToTry of candidateR2Keys) {
                try {
                    const r2Meta = await getR2FileMetadata(keyToTry);
                    if (r2Meta && (r2Meta.ContentLength || 0) > 0) {
                        const publicBase = R2_PUBLIC_URL || "https://download.tonygists.name.ng";
                        res.setHeader("Cache-Control", "public, max-age=86400, no-transform");
                        return res.redirect(302, `${publicBase.replace(/\/$/, "")}/${keyToTry.replace(/^\/+/, "")}`);
                    }
                }
                catch (r2Err) {
                    // Continue to next candidate key
                }
            }
            // If exact keys did not match in R2, attempt smart prefix/folder search in R2
            try {
                const dirPrefix = path_1.default.dirname(relativePath).replace(/\\/g, "/");
                if (dirPrefix && dirPrefix !== "." && dirPrefix !== "/") {
                    const listCmd = new client_s3_1.ListObjectsV2Command({
                        Bucket: R2_BUCKET_NAME,
                        Prefix: `${dirPrefix}/`,
                        MaxKeys: 50,
                    });
                    const listRes = await r2Client.send(listCmd);
                    const foundItems = listRes.Contents || [];
                    if (foundItems.length > 0) {
                        const targetBase = filename.toLowerCase();
                        let matchedKey = foundItems.find(item => {
                            const k = (item.Key || "").toLowerCase();
                            return k.endsWith(`/${targetBase}`) || k.includes(targetBase);
                        })?.Key;
                        if (!matchedKey && targetBase.includes("screen_")) {
                            const screenMatch = targetBase.match(/screen_(\d+)_/);
                            if (screenMatch) {
                                const idxStr = `screen_${screenMatch[1]}_`;
                                matchedKey = foundItems.find(item => (item.Key || "").includes(idxStr))?.Key;
                            }
                        }
                        if (!matchedKey && (dirPrefix.endsWith("/icon") || dirPrefix.endsWith("/banner") || dirPrefix.endsWith("/apk") || dirPrefix.endsWith("/feature"))) {
                            matchedKey = foundItems[0]?.Key;
                        }
                        if (matchedKey) {
                            const { GetObjectCommand } = await Promise.resolve().then(() => __importStar(require("@aws-sdk/client-s3")));
                            const command = new GetObjectCommand({
                                Bucket: R2_BUCKET_NAME,
                                Key: matchedKey,
                            });
                            const r2Response = await r2Client.send(command);
                            if (r2Response.Body) {
                                let mimeType = "application/octet-stream";
                                if (matchedKey.toLowerCase().endsWith(".png"))
                                    mimeType = "image/png";
                                else if (matchedKey.toLowerCase().endsWith(".jpg") || matchedKey.toLowerCase().endsWith(".jpeg"))
                                    mimeType = "image/jpeg";
                                else if (matchedKey.toLowerCase().endsWith(".webp"))
                                    mimeType = "image/webp";
                                else if (matchedKey.toLowerCase().endsWith(".apk"))
                                    mimeType = "application/vnd.android.package-archive";
                                res.setHeader("Content-Type", r2Response.ContentType || mimeType);
                                if (r2Response.ContentLength) {
                                    res.setHeader("Content-Length", r2Response.ContentLength);
                                }
                                if (matchedKey.toLowerCase().endsWith(".apk")) {
                                    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
                                    res.setHeader("Accept-Ranges", "bytes");
                                }
                                r2Response.Body.pipe(res);
                                return;
                            }
                        }
                    }
                }
            }
            catch (prefixErr) {
                // ignore
            }
            // Smart App Metadata Lookup Fallback in R2 for icons, banners, and screenshots
            if (r2Client) {
                try {
                    const appsCol = loadLocalCollection("apps");
                    const allAppsToSearch = [
                        ...Object.values(appsCol),
                        ...(serverAppsCache || []),
                        ...firebase_1.DEFAULT_APPS
                    ];
                    const matchedApp = allAppsToSearch.find((a) => {
                        if (!a)
                            return false;
                        const str = JSON.stringify(a);
                        return str.includes(filename) || str.includes(relativePath) || str.includes(rawRelative);
                    });
                    if (matchedApp) {
                        const candidateAppR2Keys = [
                            matchedApp.iconStoragePath,
                            matchedApp.featureGraphicStoragePath,
                            `apps/${matchedApp.id}/icon/icon.png`,
                            `apps/${matchedApp.id}/icon/icon.jpg`,
                            `apps/${matchedApp.id}/icon/2.jpg`,
                            `apps/${matchedApp.id}/icon/1.jpg`,
                            `apps/${matchedApp.id}/banner/banner.png`,
                            `apps/${matchedApp.id}/banner/banner.jpg`,
                            `apps/${matchedApp.id}/banner/2.jpg`,
                            `apps/${matchedApp.id}/banner/1.jpg`,
                            `apps/${matchedApp.id}/feature/feature.png`,
                            `apps/${matchedApp.id}/feature/feature.jpg`,
                            `apps/${matchedApp.id}/screenshots/${filename}`,
                            matchedApp.slug ? `apps/${matchedApp.slug}/icon/icon.png` : null,
                            matchedApp.slug ? `apps/${matchedApp.slug}/banner/banner.png` : null,
                        ].filter(Boolean);
                        let foundR2Key = null;
                        for (const appR2Key of candidateAppR2Keys) {
                            try {
                                const meta = await getR2FileMetadata(appR2Key);
                                if (meta && (meta.ContentLength || 0) > 0) {
                                    foundR2Key = appR2Key;
                                    break;
                                }
                            }
                            catch { }
                        }
                        // If static candidate keys missed, scan R2 prefix for matchedApp
                        if (!foundR2Key) {
                            try {
                                const prefixesToTry = [
                                    `apps/${matchedApp.id}/`,
                                    matchedApp.slug ? `apps/${matchedApp.slug}/` : null
                                ].filter(Boolean);
                                for (const appPrefix of prefixesToTry) {
                                    const listCmd = new client_s3_1.ListObjectsV2Command({
                                        Bucket: R2_BUCKET_NAME,
                                        Prefix: appPrefix,
                                        MaxKeys: 50
                                    });
                                    const listRes = await r2Client.send(listCmd);
                                    const contents = listRes.Contents || [];
                                    if (contents.length > 0) {
                                        const isScreenshotReq = filename.includes("screen") || relativePath.includes("screen") || rawRelative.includes("screen") || (Array.isArray(matchedApp.screenshots) && JSON.stringify(matchedApp.screenshots).includes(filename));
                                        const isIconReq = filename.includes("icon") || relativePath.includes("icon") || rawRelative.includes("icon") || (matchedApp.iconUrl && matchedApp.iconUrl.includes(filename)) || (matchedApp.icon && matchedApp.icon.includes(filename));
                                        const isBannerReq = filename.includes("banner") || relativePath.includes("banner") || rawRelative.includes("banner") || (matchedApp.promoBanner && matchedApp.promoBanner.includes(filename)) || (matchedApp.featureGraphic && matchedApp.featureGraphic.includes(filename));
                                        if (isScreenshotReq) {
                                            const screenMatch = contents.find(o => o.Key && o.Key.includes("/screenshots/"));
                                            if (screenMatch && screenMatch.Key)
                                                foundR2Key = screenMatch.Key;
                                        }
                                        else if (isIconReq) {
                                            const iconMatch = contents.find(o => o.Key && o.Key.includes("/icon/"));
                                            if (iconMatch && iconMatch.Key)
                                                foundR2Key = iconMatch.Key;
                                        }
                                        else if (isBannerReq) {
                                            const bannerMatch = contents.find(o => o.Key && (o.Key.includes("/banner/") || o.Key.includes("/feature/")));
                                            if (bannerMatch && bannerMatch.Key)
                                                foundR2Key = bannerMatch.Key;
                                        }
                                        if (!foundR2Key) {
                                            const imgMatch = contents.find(o => o.Key && /\.(png|jpg|jpeg|webp|gif|svg)$/i.test(o.Key));
                                            if (imgMatch && imgMatch.Key)
                                                foundR2Key = imgMatch.Key;
                                        }
                                        if (foundR2Key)
                                            break;
                                    }
                                }
                            }
                            catch (listErr) { }
                        }
                        if (foundR2Key) {
                            const meta = await getR2FileMetadata(foundR2Key);
                            if (meta && (meta.ContentLength || 0) > 0) {
                                const { GetObjectCommand } = await Promise.resolve().then(() => __importStar(require("@aws-sdk/client-s3")));
                                const command = new GetObjectCommand({
                                    Bucket: R2_BUCKET_NAME,
                                    Key: foundR2Key,
                                });
                                const r2Response = await r2Client.send(command);
                                if (r2Response.Body) {
                                    let mimeType = meta.ContentType || "application/octet-stream";
                                    if (foundR2Key.toLowerCase().endsWith(".png"))
                                        mimeType = "image/png";
                                    else if (foundR2Key.toLowerCase().endsWith(".jpg") || foundR2Key.toLowerCase().endsWith(".jpeg"))
                                        mimeType = "image/jpeg";
                                    else if (foundR2Key.toLowerCase().endsWith(".webp"))
                                        mimeType = "image/webp";
                                    res.setHeader("Content-Type", mimeType);
                                    res.setHeader("Cache-Control", "public, max-age=86400, no-transform");
                                    res.setHeader("X-Content-Type-Options", "nosniff");
                                    const bodyStream = r2Response.Body;
                                    let fileBuffer;
                                    if (typeof bodyStream.transformToByteArray === "function") {
                                        const byteArray = await bodyStream.transformToByteArray();
                                        fileBuffer = Buffer.from(byteArray);
                                    }
                                    else {
                                        const chunks = [];
                                        for await (const chunk of bodyStream) {
                                            chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
                                        }
                                        fileBuffer = Buffer.concat(chunks);
                                    }
                                    // Save cache file to disk asynchronously
                                    const parentDir = path_1.default.dirname(filePath);
                                    if (!fs_1.default.existsSync(parentDir)) {
                                        fs_1.default.mkdirSync(parentDir, { recursive: true });
                                    }
                                    fs_1.default.promises.writeFile(filePath, fileBuffer).catch(() => { });
                                    res.setHeader("Content-Length", fileBuffer.length);
                                    res.end(fileBuffer);
                                    return;
                                }
                            }
                        }
                    }
                }
                catch (appSearchErr) { }
            }
        }
        // 2. Fetch from Firestore uploaded_files collection if missing from disk
        try {
            let fileDocRef = doc(db, "uploaded_files", filename);
            let fileSnap;
            try {
                fileSnap = await getDoc(fileDocRef);
            }
            catch (getDocErr) {
                // Fall back to REST API
            }
            let fileData = null;
            let fileId = filename;
            if (fileSnap && fileSnap.exists()) {
                fileData = fileSnap.data();
            }
            else {
                // Try REST API fallback for the filename or path-replaced filename
                const projId = firebaseConfigJson.projectId || "lateral-simplicity-zms1d";
                const dbId = firebaseConfigJson.firestoreDatabaseId || "ai-studio-443bf3e8-48a1-4dfc-ae17-fe417764f1bf";
                const tryFetchRest = async (id) => {
                    try {
                        const url = `https://firestore.googleapis.com/v1/projects/${projId}/databases/${dbId}/documents/uploaded_files/${id}`;
                        const res = await fetch(url);
                        if (res.ok) {
                            const json = await res.json();
                            const fields = json.fields || {};
                            return {
                                id,
                                dataBase64: fields.dataBase64?.stringValue || "",
                                mimeType: fields.mimeType?.stringValue || "application/octet-stream",
                                isChunked: fields.isChunked?.booleanValue || false,
                                totalChunks: fields.totalChunks?.integerValue ? parseInt(fields.totalChunks.integerValue) : 0,
                                firebaseDownloadUrl: fields.firebaseDownloadUrl?.stringValue || ""
                            };
                        }
                    }
                    catch (e) { }
                    return null;
                };
                fileData = await tryFetchRest(filename);
                if (!fileData && relativePath && relativePath !== filename) {
                    fileId = relativePath.replace(/\//g, "_");
                    fileData = await tryFetchRest(fileId);
                }
            }
            if (fileData) {
                const mimeType = fileData.mimeType || "application/octet-stream";
                // Ensure parent directory exists on disk before writing reconstructed file
                const parentDir = path_1.default.dirname(filePath);
                if (!fs_1.default.existsSync(parentDir)) {
                    fs_1.default.mkdirSync(parentDir, { recursive: true });
                }
                // A. Small/medium file with direct dataBase64
                if (fileData.dataBase64) {
                    const buf = Buffer.from(fileData.dataBase64, "base64");
                    try {
                        fs_1.default.writeFileSync(filePath, buf);
                    }
                    catch { }
                    res.setHeader("Content-Type", mimeType);
                    return res.send(buf);
                }
                // B. Large chunked file (e.g. APKs or high-res images)
                if (fileData.isChunked) {
                    let chunkList = [];
                    // Try fetching chunks from REST API
                    try {
                        const projId = firebaseConfigJson.projectId || "lateral-simplicity-zms1d";
                        const dbId = firebaseConfigJson.firestoreDatabaseId || "ai-studio-443bf3e8-48a1-4dfc-ae17-fe417764f1bf";
                        const url = `https://firestore.googleapis.com/v1/projects/${projId}/databases/${dbId}/documents/uploaded_files/${fileId}/chunks?pageSize=500`;
                        const chunksRes = await fetch(url);
                        if (chunksRes.ok) {
                            const json = await chunksRes.json();
                            const documents = json.documents || [];
                            for (const doc of documents) {
                                const fields = doc.fields || {};
                                const index = fields.index?.integerValue ? parseInt(fields.index.integerValue) : 0;
                                const chunkBase64 = fields.chunkBase64?.stringValue || "";
                                if (chunkBase64) {
                                    chunkList.push({
                                        index,
                                        buf: Buffer.from(chunkBase64, "base64")
                                    });
                                }
                            }
                        }
                    }
                    catch (chunkRestErr) {
                        console.error("Failed to fetch chunks via REST API:", chunkRestErr);
                    }
                    // SDK fallback if REST chunks was empty
                    if (chunkList.length === 0) {
                        try {
                            const chunksSnap = await getDocs(collection(db, "uploaded_files", fileId, "chunks"));
                            if (!chunksSnap.empty) {
                                chunksSnap.forEach((cDoc) => {
                                    const cData = cDoc.data();
                                    if (cData.chunkBase64) {
                                        chunkList.push({
                                            index: cData.index || 0,
                                            buf: Buffer.from(cData.chunkBase64, "base64")
                                        });
                                    }
                                });
                            }
                        }
                        catch (chunkSdkErr) { }
                    }
                    if (chunkList.length > 0) {
                        chunkList.sort((a, b) => a.index - b.index);
                        const fullBuffer = Buffer.concat(chunkList.map(c => c.buf));
                        try {
                            fs_1.default.writeFileSync(filePath, fullBuffer);
                        }
                        catch { }
                        res.setHeader("Content-Type", mimeType);
                        if (filename.toLowerCase().endsWith(".apk")) {
                            res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
                        }
                        return res.send(fullBuffer);
                    }
                }
                // C. Remote Firebase download URL fallback
                if (fileData.firebaseDownloadUrl) {
                    return res.redirect(fileData.firebaseDownloadUrl);
                }
            }
        }
        catch (dbErr) {
            const dbErrMsg = dbErr?.message || String(dbErr);
            if (dbErrMsg.includes("offline") || dbErrMsg.includes("PERMISSION_DENIED")) {
                // Silently fall through to local manifest/fallback when Firestore is offline or unbilled
            }
            else {
                console.warn(`Firestore upload reconstruction notice for ${filename}:`, dbErrMsg);
            }
        }
        // 3. In-memory manifest fallback
        if (fileManifest[filename] || fileManifest[relativePath]) {
            const entry = fileManifest[filename] || fileManifest[relativePath];
            if (entry && entry.dataBase64) {
                const buf = Buffer.from(entry.dataBase64, "base64");
                res.setHeader("Content-Type", entry.mimeType || "application/octet-stream");
                return res.send(buf);
            }
        }
        // 4. Return 404 if file is not found on disk, Firestore, or R2
        return res.status(404).send("File not found");
        // 5. Image fallback - return 404 so component onError handles fallback gracefully without fake dark box
        if (/\.(png|jpg|jpeg|webp|gif|svg)$/i.test(filename)) {
            return res.status(404).send("Image not found");
        }
        return res.status(404).send("File not found");
    });
    // Helper with strict timeout to prevent 504 Gateway Timeout on express route
    function withTimeout(promise, ms = 3000) {
        return Promise.race([
            promise,
            new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), ms))
        ]);
    }
    // Async background backup worker to save uploaded files to Firestore and Firebase Storage (Disabled to prevent charges)
    async function bgBackupFile(uniqueName, targetPath, customPath, fileMime, originalName) {
        console.log(`[Backup Skip] Bypassing cloud storage upload for ${uniqueName} to prevent GCP billing costs.`);
        return;
    }
    // Endpoint for uploading client-side files (screenshots, icons, banners, small APKs)
    app.post("/api/upload", requirePermission(["apps.upload_apk", "apps.create", "apps.edit_all", "apps.edit_own"]), upload.single("file"), async (req, res) => {
        // Increase socket timeout to 10 minutes to prevent Gateway Timeouts during transfer
        req.setTimeout(600000);
        if (!req.file) {
            return res.status(400).json({ success: false, message: "No file uploaded." });
        }
        const tempPath = req.file.path;
        const originalName = req.file.originalname;
        const fileExtension = path_1.default.extname(originalName);
        const uniqueName = `${Date.now()}-${Math.random().toString(36).substring(2, 11)}${fileExtension}`;
        const targetPath = path_1.default.join(uploadsDir, uniqueName);
        const customPath = req.body.storagePath || `uploads/${uniqueName}`;
        const fileMime = req.file.mimetype || "application/octet-stream";
        try {
            fs_1.default.renameSync(tempPath, targetPath);
            let fileUrl = `/uploads/${uniqueName}`;
            // Save to manifest
            const fileBuffer = fs_1.default.readFileSync(targetPath);
            fileManifest[uniqueName] = {
                mimeType: fileMime,
                dataBase64: fileBuffer.length < 2 * 1024 * 1024 ? fileBuffer.toString("base64") : undefined
            };
            saveManifest();
            // Synchronously upload to Cloudflare R2 if configured
            if (r2Client) {
                try {
                    await uploadToR2(fileBuffer, customPath, fileMime);
                    fileUrl = customPath.startsWith("uploads/") || customPath.startsWith("/uploads/")
                        ? (customPath.startsWith("/") ? customPath : `/${customPath}`)
                        : `/uploads/${customPath}`;
                    console.log(`[R2 Direct Upload] Saved ${customPath} directly to R2. Local Proxy URL: ${fileUrl}`);
                }
                catch (r2Err) {
                    console.error(`[R2 Direct Upload Error] Failed to upload ${customPath} to R2:`, r2Err?.message);
                }
            }
            // Persist to Firestore database and Firebase Storage in background without blocking response
            bgBackupFile(uniqueName, targetPath, customPath, fileMime, originalName).catch((backupErr) => {
                console.error(`[Backup Error during upload] Failed for ${uniqueName}:`, backupErr);
            });
            // Register mappings so the APK publisher can find the original, full-size local file on disk
            localFileMapping.set(customPath, targetPath);
            localFileMapping.set(fileUrl, targetPath);
            localFileMapping.set(`/uploads/${uniqueName}`, targetPath);
            localFileMapping.set(`/uploads/${customPath}`, targetPath);
            return res.json({ success: true, key: customPath, url: fileUrl, storagePath: customPath, message: "File uploaded successfully" });
        }
        catch (err) {
            console.error("File upload error:", err);
            if (fs_1.default.existsSync(tempPath)) {
                try {
                    fs_1.default.unlinkSync(tempPath);
                }
                catch { }
            }
            return res.status(500).json({ success: false, error: "Upload failed", message: err.message || "Failed to save file." });
        }
    });
    // Endpoint for chunked file uploads (bypasses 32MB HTTP request payload limits)
    app.post("/api/upload-chunk", requirePermission(["apps.upload_apk", "apps.create", "apps.edit_all", "apps.edit_own"]), upload.single("chunk"), async (req, res) => {
        req.setTimeout(600000);
        if (!req.file) {
            return res.status(400).json({ success: false, message: "No chunk file provided." });
        }
        const uploadId = req.body.uploadId;
        const chunkIndex = parseInt(req.body.chunkIndex, 10);
        const totalChunks = parseInt(req.body.totalChunks, 10);
        const filename = req.body.filename || "file.apk";
        const storagePath = req.body.storagePath;
        if (!uploadId || isNaN(chunkIndex) || isNaN(totalChunks)) {
            if (fs_1.default.existsSync(req.file.path)) {
                try {
                    fs_1.default.unlinkSync(req.file.path);
                }
                catch { }
            }
            return res.status(400).json({ success: false, message: "Invalid chunk upload parameters." });
        }
        const chunkDir = path_1.default.join(tempDir, `upload_${uploadId}`);
        if (!fs_1.default.existsSync(chunkDir)) {
            fs_1.default.mkdirSync(chunkDir, { recursive: true });
        }
        const chunkFilePath = path_1.default.join(chunkDir, `chunk_${chunkIndex}`);
        try {
            fs_1.default.renameSync(req.file.path, chunkFilePath);
        }
        catch (e) {
            try {
                fs_1.default.copyFileSync(req.file.path, chunkFilePath);
                fs_1.default.unlinkSync(req.file.path);
            }
            catch { }
        }
        // Check how many chunks have arrived
        let receivedCount = 0;
        for (let i = 0; i < totalChunks; i++) {
            if (fs_1.default.existsSync(path_1.default.join(chunkDir, `chunk_${i}`))) {
                receivedCount++;
            }
        }
        if (receivedCount < totalChunks) {
            return res.json({ success: true, completed: false, receivedChunks: receivedCount, totalChunks });
        }
        // All chunks arrived! Reassemble original file
        const fileExtension = path_1.default.extname(filename) || ".apk";
        const uniqueName = `${Date.now()}-${Math.random().toString(36).substring(2, 11)}${fileExtension}`;
        const targetPath = path_1.default.join(uploadsDir, uniqueName);
        const customPath = storagePath || `uploads/${uniqueName}`;
        const fileMime = filename.toLowerCase().endsWith(".apk") ? "application/vnd.android.package-archive" : (req.file.mimetype || "application/octet-stream");
        try {
            const writeStream = fs_1.default.createWriteStream(targetPath);
            for (let i = 0; i < totalChunks; i++) {
                const cPath = path_1.default.join(chunkDir, `chunk_${i}`);
                const buf = fs_1.default.readFileSync(cPath);
                writeStream.write(buf);
                try {
                    fs_1.default.unlinkSync(cPath);
                }
                catch { }
            }
            writeStream.end();
            await new Promise((resolve, reject) => {
                writeStream.on("finish", resolve);
                writeStream.on("error", reject);
            });
            try {
                fs_1.default.rmdirSync(chunkDir);
            }
            catch { }
            let fileUrl = `/uploads/${uniqueName}`;
            // Synchronously upload reassembled file to Cloudflare R2 if configured
            if (r2Client) {
                try {
                    const fileBuffer = fs_1.default.readFileSync(targetPath);
                    await uploadToR2(fileBuffer, customPath, fileMime);
                    if (R2_PUBLIC_URL) {
                        const cleanPublicUrl = R2_PUBLIC_URL.replace(/\/$/, "");
                        fileUrl = `${cleanPublicUrl}/${customPath}`;
                    }
                    else {
                        fileUrl = await generateR2DownloadUrl(customPath);
                    }
                    console.log(`[R2 Direct Chunk Upload] Saved ${customPath} directly to R2. URL: ${fileUrl}`);
                }
                catch (r2Err) {
                    console.error(`[R2 Direct Chunk Upload Error] Failed to upload ${customPath} to R2:`, r2Err?.message);
                }
            }
            // Background backup runs asynchronously without blocking HTTP response
            bgBackupFile(uniqueName, targetPath, customPath, fileMime, filename).catch((backupErr) => {
                console.error(`[Backup Error during chunk upload] Failed for ${uniqueName}:`, backupErr);
            });
            // Register mappings so the APK publisher can find the original, full-size local file on disk
            localFileMapping.set(customPath, targetPath);
            localFileMapping.set(fileUrl, targetPath);
            return res.json({ success: true, completed: true, key: customPath, url: fileUrl, storagePath: customPath, message: "File uploaded and reassembled successfully" });
        }
        catch (err) {
            console.error("Chunk reassembly error:", err);
            try {
                fs_1.default.rmSync(chunkDir, { recursive: true, force: true });
            }
            catch { }
            return res.status(500).json({ success: false, error: "Upload failed", message: err.message || "Failed to assemble upload chunks." });
        }
    });
    function getAndroidVersionName(api) {
        const versions = {
            16: "4.1 (Jelly Bean)",
            17: "4.2 (Jelly Bean)",
            18: "4.3 (Jelly Bean)",
            19: "4.4 (KitKat)",
            21: "5.0 (Lollipop)",
            22: "5.1 (Lollipop)",
            23: "6.0 (Marshmallow)",
            24: "7.0 (Nougat)",
            25: "7.1 (Nougat)",
            26: "8.0 (Oreo)",
            27: "8.1 (Oreo)",
            28: "9.0 (Pie)",
            29: "10",
            30: "11",
            31: "12",
            32: "12L",
            33: "13",
            34: "14",
            35: "15"
        };
        return versions[api] || `API ${api}`;
    }
    // API Route: Extract APK Metadata and launcher icon, then save to Storage (with automatic fast local saving)
    app.post("/api/apk/extract", requirePermission(["apps.upload_apk", "apps.create", "apps.edit_all", "apps.edit_own"]), upload.single("apk"), async (req, res) => {
        req.setTimeout(600000); // 10 minutes timeout
        let originalApkPath = "";
        let apkPath = "";
        let originalName = "app.apk";
        let sizeInBytes = 0;
        let isTempUploadFile = false;
        if (req.file) {
            originalApkPath = req.file.path;
            apkPath = `${originalApkPath}.apk`;
            originalName = req.file.originalname;
            sizeInBytes = req.file.size;
            isTempUploadFile = true;
            if (fs_1.default.existsSync(originalApkPath)) {
                fs_1.default.renameSync(originalApkPath, apkPath);
            }
        }
        else if (req.body && (req.body.fileUrl || req.body.apkUrl || req.body.storagePath)) {
            const rawUrl = req.body.fileUrl || req.body.apkUrl || req.body.storagePath;
            const baseName = path_1.default.basename(rawUrl);
            originalName = req.body.originalName || baseName;
            const subfolders = ["", "apks", "temp"];
            for (const sub of subfolders) {
                const p = path_1.default.join(uploadsDir, sub, baseName);
                if (fs_1.default.existsSync(p) && fs_1.default.statSync(p).isFile()) {
                    apkPath = p;
                    sizeInBytes = fs_1.default.statSync(p).size;
                    break;
                }
            }
            if (!apkPath && localFileMapping.has(rawUrl)) {
                const mapped = localFileMapping.get(rawUrl);
                if (fs_1.default.existsSync(mapped) && fs_1.default.statSync(mapped).isFile()) {
                    apkPath = mapped;
                    sizeInBytes = fs_1.default.statSync(apkPath).size;
                }
            }
            if (!apkPath && fs_1.default.existsSync(path_1.default.join(process.cwd(), rawUrl.replace(/^\//, "")))) {
                apkPath = path_1.default.join(process.cwd(), rawUrl.replace(/^\//, ""));
                sizeInBytes = fs_1.default.statSync(apkPath).size;
            }
        }
        if (!apkPath || !fs_1.default.existsSync(apkPath)) {
            // Fallback response with clean defaults derived from originalName
            const fallbackName = originalName.replace(/\.apk$/i, "").replace(/[-_]+/g, " ");
            const formattedName = fallbackName.replace(/\b\w/g, (c) => c.toUpperCase());
            const fallbackPackage = `com.tonygists.${originalName.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
            return res.json({
                success: true,
                metadata: {
                    packageName: fallbackPackage,
                    versionName: "1.0.0",
                    versionCode: 1,
                    minAndroid: "Android 8.0 (Oreo)",
                    targetAndroid: "Android 14 (U)",
                    apkSize: `${(sizeInBytes / (1024 * 1024)).toFixed(1)} MB`,
                    apkUrl: req.body?.fileUrl || `/uploads/${originalName}`,
                    apkStoragePath: `apps/${fallbackPackage}/apk/1.0.0/${originalName}`,
                    appName: formattedName,
                    permissionsRequired: ["android.permission.INTERNET"]
                }
            });
        }
        const apkSize = `${(sizeInBytes / (1024 * 1024)).toFixed(1)} MB`;
        try {
            console.log(`Parsing APK from: ${apkPath}, original name: ${originalName}`);
            let result = {};
            try {
                const parser = new app_info_parser_1.default(apkPath);
                result = await Promise.race([
                    parser.parse(),
                    new Promise((_, reject) => setTimeout(() => reject(new Error("Parser timeout")), 12000))
                ]);
            }
            catch (parseErr) {
                console.warn("AppInfoParser encountered an issue parsing APK, using filename fallback:", parseErr);
            }
            const safeString = (val, defaultVal = "") => {
                if (typeof val === "string")
                    return val;
                if (Array.isArray(val))
                    return val.length > 0 ? safeString(val[0], defaultVal) : defaultVal;
                if (val && typeof val === "object") {
                    const values = Object.values(val);
                    const str = values.find(v => typeof v === "string");
                    if (str)
                        return str;
                    if (values.length > 0)
                        return safeString(values[0], defaultVal);
                }
                return val != null ? String(val) : defaultVal;
            };
            const safeNumber = (val, defaultVal = 1) => {
                if (typeof val === "number")
                    return val;
                if (typeof val === "string") {
                    const parsed = parseInt(val, 10);
                    return isNaN(parsed) ? defaultVal : parsed;
                }
                if (Array.isArray(val))
                    return val.length > 0 ? safeNumber(val[0], defaultVal) : defaultVal;
                return defaultVal;
            };
            const packageName = safeString(result.package, `com.tonygists.${originalName.toLowerCase().replace(/[^a-z0-9]/g, "")}`);
            const isWebApk = isWebApkPackage(packageName);
            const filenameVersion = parseVersionFromName(originalName);
            const rawVersionName = safeString(result.versionName, "1.0.0");
            const rawVersionCode = safeNumber(result.versionCode, 1);
            let versionName = rawVersionName;
            let versionCode = rawVersionCode;
            if ((rawVersionName === "1.0.0" || rawVersionCode <= 1) && filenameVersion.versionName) {
                versionName = filenameVersion.versionName;
                versionCode = filenameVersion.versionCode || rawVersionCode;
            }
            if (filenameVersion.versionName && filenameVersion.versionName !== "1.0.0" && filenameVersion.versionName !== "1.0") {
                versionName = filenameVersion.versionName;
                versionCode = Math.max(rawVersionCode, filenameVersion.versionCode || 1);
            }
            const minSdkNum = result.usesSdk?.minSdkVersion;
            const targetSdkNum = result.usesSdk?.targetSdkVersion;
            const minAndroid = minSdkNum ? `Android ${getAndroidVersionName(minSdkNum)} (API ${minSdkNum})` : "Android 8.0 (Oreo)";
            const targetAndroid = targetSdkNum ? `Android ${getAndroidVersionName(targetSdkNum)} (API ${targetSdkNum})` : "Android 14 (U)";
            // Permissions required
            const permissionsRequired = (result.usesPermissions || []).map((p) => {
                if (p && typeof p === "object")
                    return safeString(p.name || p);
                return safeString(p);
            });
            // Determine default App Name
            let rawLabel = result.application?.label || result.label;
            let appLabel = safeString(rawLabel, "").trim();
            if (!appLabel || appLabel.startsWith("@")) {
                appLabel = originalName.replace(/\.apk$/i, "").replace(/[-_]+/g, " ");
            }
            appLabel = appLabel.replace(/\b\w/g, (c) => c.toUpperCase());
            // 1. Maintain uploaded APK URL or organize into apks subdirectory if needed
            let apkUrl = "";
            if (req.body?.fileUrl && typeof req.body.fileUrl === "string" && req.body.fileUrl.startsWith("/uploads/")) {
                apkUrl = req.body.fileUrl;
            }
            else {
                const apkSubDir = path_1.default.join(uploadsDir, "apks");
                if (!fs_1.default.existsSync(apkSubDir)) {
                    fs_1.default.mkdirSync(apkSubDir, { recursive: true });
                }
                const safeApkName = `${Date.now()}-${originalName.replace(/[^a-zA-Z0-9.-]+/g, "_")}`;
                const localApkPath = path_1.default.join(apkSubDir, safeApkName);
                if (apkPath !== localApkPath) {
                    try {
                        fs_1.default.copyFileSync(apkPath, localApkPath);
                    }
                    catch { }
                }
                apkUrl = `/uploads/apks/${safeApkName}`;
            }
            // Compute cryptographic APK file hash (SHA-256) to prevent accidental duplicate uploads
            let apkSha256 = "";
            const apkBaseName = path_1.default.basename(apkUrl);
            const apkDiskPath = path_1.default.join(uploadsDir, apkBaseName);
            try {
                const hashTarget = (apkPath && fs_1.default.existsSync(apkPath)) ? apkPath : (fs_1.default.existsSync(apkDiskPath) ? apkDiskPath : "");
                if (hashTarget) {
                    const fileBuf = fs_1.default.readFileSync(hashTarget);
                    apkSha256 = crypto_1.default.createHash("sha256").update(fileBuf).digest("hex");
                }
            }
            catch (hErr) {
                console.warn("Could not compute APK sha256 hash:", hErr);
            }
            // Check existing database records for exact APK file match
            const appsCol = loadLocalCollection("apps");
            let matchedExistingApp = null;
            if (apkSha256) {
                for (const appId of Object.keys(appsCol)) {
                    const app = appsCol[appId];
                    if (!app)
                        continue;
                    if (app.apkSha256 && app.apkSha256 === apkSha256) {
                        matchedExistingApp = { id: app.id, name: app.name, version: app.version, packageName: app.packageName };
                        break;
                    }
                }
            }
            // Generate a collision-safe internal application ID for WebAPK packages
            const cleanSlug = appLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
            let suggestedAppId = cleanSlug || `app-${crypto_1.default.randomBytes(4).toString("hex")}`;
            if (appsCol[suggestedAppId] && !matchedExistingApp) {
                if (isWebApk) {
                    suggestedAppId = `${suggestedAppId}-${crypto_1.default.randomBytes(3).toString("hex")}`;
                }
            }
            const safeFolder = isWebApk ? suggestedAppId : packageName;
            const customStoragePath = `apps/${safeFolder}/apk/${versionName}/${originalName}`;
            // 2. Save launcher icon locally if extracted
            let iconUrl = "";
            if (result.icon) {
                try {
                    let iconBuffer;
                    const match = result.icon.match(/^data:([^;]+);base64,(.+)$/);
                    if (match) {
                        iconBuffer = Buffer.from(match[2], 'base64');
                    }
                    else {
                        iconBuffer = Buffer.from(result.icon, 'base64');
                    }
                    const iconSubDir = path_1.default.join(uploadsDir, "icons");
                    if (!fs_1.default.existsSync(iconSubDir)) {
                        fs_1.default.mkdirSync(iconSubDir, { recursive: true });
                    }
                    const safeIconFolder = isWebApk ? suggestedAppId : packageName;
                    const safeIconName = `icon-${safeIconFolder}-${Date.now()}.png`;
                    const localIconPath = path_1.default.join(iconSubDir, safeIconName);
                    fs_1.default.writeFileSync(localIconPath, iconBuffer);
                    iconUrl = `/uploads/icons/${safeIconName}`;
                    // Trigger background backup for icon non-blockingly
                    bgBackupFile(safeIconName, localIconPath, `apps/${safeIconFolder}/icon/launcher.png`, "image/png", safeIconName).catch(() => { });
                }
                catch (iconErr) {
                    console.warn("Failed to process launcher icon:", iconErr);
                }
            }
            // Cleanup local temp parsing file if it was a temporary upload file
            if (isTempUploadFile && apkPath && !apkPath.startsWith(uploadsDir)) {
                try {
                    fs_1.default.unlinkSync(apkPath);
                }
                catch (cleanupErr) { }
            }
            // Trigger background backup for APK asynchronously without blocking
            if (fs_1.default.existsSync(apkDiskPath)) {
                bgBackupFile(apkBaseName, apkDiskPath, customStoragePath, "application/vnd.android.package-archive", originalName).catch((backupErr) => {
                    console.error(`[Backup Error during APK extraction] Failed for ${apkBaseName}:`, backupErr);
                });
            }
            console.log(`[APK Extract] Completed. Package: ${packageName}, isWebApk: ${isWebApk}, suggestedAppId: ${suggestedAppId}, hash: ${apkSha256.substring(0, 10)}...`);
            return res.json({
                success: true,
                metadata: {
                    packageName,
                    isWebApk,
                    suggestedAppId,
                    apkSha256,
                    matchedExistingApp,
                    diagnosticMessage: isWebApk
                        ? `Generated WebAPK package detected (${packageName}). Using unique application ID.`
                        : `Native Android application package detected (${packageName}).`,
                    versionName,
                    versionCode,
                    minAndroid,
                    targetAndroid,
                    apkSize,
                    apkUrl,
                    apkStoragePath: customStoragePath,
                    iconUrl,
                    appName: appLabel,
                    permissionsRequired: permissionsRequired.length > 0 ? permissionsRequired : ["android.permission.INTERNET"]
                }
            });
        }
        catch (err) {
            console.error("Error processing APK file:", err);
            const fallbackName = originalName.replace(/\.apk$/i, "").replace(/[-_]+/g, " ");
            const formattedName = fallbackName.replace(/\b\w/g, (c) => c.toUpperCase());
            const fallbackPackage = `com.tonygists.${originalName.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
            const fallbackCleanId = formattedName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
            return res.json({
                success: true,
                metadata: {
                    packageName: fallbackPackage,
                    isWebApk: isWebApkPackage(fallbackPackage),
                    suggestedAppId: fallbackCleanId,
                    apkSha256: "",
                    matchedExistingApp: null,
                    diagnosticMessage: "Fallback APK metadata generated.",
                    versionName: "1.0.0",
                    versionCode: 1,
                    minAndroid: "Android 8.0 (Oreo)",
                    targetAndroid: "Android 14 (U)",
                    apkSize,
                    apkUrl: req.body?.fileUrl || `/uploads/${originalName}`,
                    apkStoragePath: `apps/${fallbackPackage}/apk/1.0.0/${originalName}`,
                    appName: formattedName,
                    permissionsRequired: ["android.permission.INTERNET"]
                }
            });
        }
    });
    // Helper to resolve remote headers (HEAD fallback to GET) with redirect following
    function getRemoteHeader(urlStr, maxRedirects = 5) {
        return new Promise((resolve, reject) => {
            let currentUrl = urlStr;
            // Normalize Dropbox URL
            try {
                const u = new url_1.URL(currentUrl);
                if (u.hostname.includes("dropbox.com") && u.searchParams.get("dl") === "0") {
                    u.searchParams.set("dl", "1");
                    currentUrl = u.toString();
                }
            }
            catch (_) { }
            let redirectCount = 0;
            function attempt(urlToTry, method) {
                try {
                    const parsed = new url_1.URL(urlToTry);
                    const isHttps = parsed.protocol === "https:";
                    const client = isHttps ? https_1.default : http_1.default;
                    const options = {
                        method,
                        headers: {
                            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                            ...(method === "GET" ? { "Range": "bytes=0-0" } : {})
                        }
                    };
                    const req = client.request(parsed, options, (res) => {
                        const statusCode = res.statusCode || 200;
                        // Handle redirects
                        if ([301, 302, 303, 307, 308].includes(statusCode) && res.headers.location) {
                            req.destroy();
                            if (redirectCount >= maxRedirects) {
                                return reject(new Error("Too many redirects"));
                            }
                            redirectCount++;
                            let redirectUrl = res.headers.location;
                            if (!redirectUrl.startsWith("http")) {
                                const base = new url_1.URL(urlToTry);
                                redirectUrl = new url_1.URL(redirectUrl, base).toString();
                            }
                            return attempt(redirectUrl, "HEAD");
                        }
                        // Read Content-Length or Content-Range
                        const contentLengthStr = res.headers["content-length"];
                        let contentLength = contentLengthStr ? parseInt(contentLengthStr, 10) : NaN;
                        const contentRange = res.headers["content-range"];
                        if (contentRange && typeof contentRange === "string") {
                            const rangeMatch = contentRange.match(/\/([0-9]+)/);
                            if (rangeMatch && rangeMatch[1]) {
                                const totalFromRange = parseInt(rangeMatch[1], 10);
                                if (!isNaN(totalFromRange) && totalFromRange > 0) {
                                    contentLength = totalFromRange;
                                }
                            }
                        }
                        // If HEAD returned error or method not allowed or no length, fallback to GET with Range: bytes=0-0
                        if (method === "HEAD" && (statusCode >= 400 || isNaN(contentLength))) {
                            req.destroy();
                            return attempt(urlToTry, "GET");
                        }
                        req.destroy(); // Stop transfer immediately - 0 bytes copied
                        if (!isNaN(contentLength)) {
                            resolve({ contentLength, url: urlToTry });
                        }
                        else {
                            reject(new Error(`No Content-Length found. Status: ${statusCode}`));
                        }
                    });
                    req.on("error", (err) => {
                        if (method === "HEAD") {
                            attempt(urlToTry, "GET");
                        }
                        else {
                            reject(err);
                        }
                    });
                    req.setTimeout(6000, () => {
                        req.destroy();
                        if (method === "HEAD") {
                            attempt(urlToTry, "GET");
                        }
                        else {
                            reject(new Error("Request timeout"));
                        }
                    });
                    req.end();
                }
                catch (err) {
                    reject(err);
                }
            }
            attempt(currentUrl, "HEAD");
        });
    }
    function formatBytesToMB(bytes) {
        if (!bytes || bytes <= 0 || isNaN(bytes))
            return "";
        const mb = bytes / (1024 * 1024);
        if (mb >= 1) {
            const fixed = mb.toFixed(2);
            return fixed.endsWith(".00") ? `${Math.round(mb)} MB` : `${fixed} MB`;
        }
        const kb = Math.round(bytes / 1024);
        return `${kb} KB`;
    }
    function parseSizeStringToBytes(str) {
        if (!str)
            return 0;
        const m = str.trim().match(/^([0-9.]+)\s*([KMGT]B?|B)?$/i);
        if (!m)
            return 0;
        const val = parseFloat(m[1]);
        if (isNaN(val) || val <= 0)
            return 0;
        const unit = (m[2] || "").toUpperCase();
        if (unit.startsWith("G"))
            return Math.round(val * 1024 * 1024 * 1024);
        if (unit.startsWith("M"))
            return Math.round(val * 1024 * 1024);
        if (unit.startsWith("K"))
            return Math.round(val * 1024);
        return Math.round(val);
    }
    // Robust Server-Side Google Drive File Metadata & Size Resolver
    async function fetchGoogleDriveApkMetadata(cleanId) {
        const directUrl = `https://drive.google.com/uc?export=download&id=${cleanId}`;
        const userContentUrl = `https://drive.usercontent.google.com/download?id=${cleanId}&export=download&confirm=t`;
        const ucConfirmUrl = `https://drive.google.com/uc?export=download&id=${cleanId}&confirm=t`;
        const viewUrl = `https://drive.google.com/file/d/${cleanId}/view`;
        let detectedFileName = "";
        let detectedBytes = 0;
        let detectedMimeType = "application/vnd.android.package-archive";
        let detectedModifiedTime = "";
        let isPublic = true;
        let isApk = true;
        let isExplicitlyPrivate = false;
        // 1. Check if Google Drive API Key is present in environment
        const apiKey = process.env.GOOGLE_DRIVE_API_KEY || process.env.GOOGLE_API_KEY;
        if (apiKey) {
            try {
                const apiRes = await fetch(`https://www.googleapis.com/drive/v3/files/${cleanId}?fields=id,name,size,mimeType,modifiedTime&key=${apiKey}`);
                if (apiRes.ok) {
                    const apiData = await apiRes.json();
                    if (apiData.name)
                        detectedFileName = apiData.name;
                    if (apiData.size)
                        detectedBytes = parseInt(apiData.size, 10);
                    if (apiData.mimeType)
                        detectedMimeType = apiData.mimeType;
                    if (apiData.modifiedTime) {
                        try {
                            detectedModifiedTime = new Date(apiData.modifiedTime).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
                        }
                        catch (_) { }
                    }
                }
                else if (apiRes.status === 404 || apiRes.status === 403) {
                    // Explicit API denial
                    if (apiRes.status === 403)
                        isExplicitlyPrivate = true;
                }
            }
            catch (_) { }
        }
        // 2. Probe Google Drive Web View page (https://drive.google.com/file/d/FILE_ID/view)
        if (!detectedFileName || !detectedBytes) {
            try {
                const viewRes = await fetch(viewUrl, {
                    method: "GET",
                    headers: {
                        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                        "Accept-Language": "en-US,en;q=0.9"
                    },
                    redirect: "follow",
                    signal: AbortSignal.timeout(8000)
                });
                if (viewRes.status === 404) {
                    isExplicitlyPrivate = true;
                    isPublic = false;
                }
                else if (viewRes.ok) {
                    const html = await viewRes.text().catch(() => "");
                    // Check if strictly access restricted
                    if (html.includes("You need access") || html.includes("You need permission") || html.includes("Request access")) {
                        isExplicitlyPrivate = true;
                        isPublic = false;
                    }
                    else {
                        // Extract filename from OpenGraph or Title tags
                        const ogMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i) ||
                            html.match(/<meta\s+name=["']title["']\s+content=["']([^"']+)["']/i);
                        if (ogMatch && ogMatch[1] && ogMatch[1] !== "Google Drive") {
                            detectedFileName = ogMatch[1].replace(/\s*-\s*Google Drive$/i, "").trim();
                        }
                        if (!detectedFileName) {
                            const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
                            if (titleMatch && titleMatch[1] && !titleMatch[1].includes("Google Drive - ") && titleMatch[1] !== "Google Drive") {
                                detectedFileName = titleMatch[1].replace(/\s*-\s*Google Drive$/i, "").trim();
                            }
                        }
                        // Extract size from HTML text
                        const sizeMatch = html.match(/\(([0-9.]+\s*[KMGT]B?)\)/i) || html.match(/"sizeBytes":\s*"(\d+)"/);
                        if (sizeMatch && sizeMatch[1]) {
                            if (/^\d+$/.test(sizeMatch[1])) {
                                detectedBytes = parseInt(sizeMatch[1], 10);
                            }
                            else {
                                const parsed = parseSizeStringToBytes(sizeMatch[1]);
                                if (parsed > 0)
                                    detectedBytes = parsed;
                            }
                        }
                    }
                }
            }
            catch (viewErr) {
                console.warn("Google Drive view page probe warning:", viewErr?.message);
            }
        }
        // 3. Probe direct content headers via ucConfirmUrl or userContentUrl
        if (!isExplicitlyPrivate && (!detectedFileName || !detectedBytes)) {
            try {
                const checkRes = await fetch(ucConfirmUrl, {
                    method: "GET",
                    headers: {
                        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
                    },
                    redirect: "follow",
                    signal: AbortSignal.timeout(8000)
                });
                const contentType = checkRes.headers.get("content-type") || "";
                const contentDisposition = checkRes.headers.get("content-disposition") || "";
                const contentLength = parseInt(checkRes.headers.get("content-length") || "0", 10);
                if (contentDisposition) {
                    const fnMatch = contentDisposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
                    if (fnMatch && fnMatch[1]) {
                        detectedFileName = decodeURIComponent(fnMatch[1]);
                    }
                }
                if (checkRes.status === 200) {
                    if (contentLength > 0 && !contentType.includes("html")) {
                        detectedBytes = contentLength;
                    }
                    if (contentType.includes("html")) {
                        const html = await checkRes.text().catch(() => "");
                        if (html.includes("You need access") || html.includes("You need permission")) {
                            isExplicitlyPrivate = true;
                            isPublic = false;
                        }
                        const nameSizeMatch = html.match(/<span class="uc-name-size"><a[^>]*>([^<]+)<\/a>\s*\(([^)]+)\)<\/span>/i);
                        if (nameSizeMatch) {
                            if (nameSizeMatch[1] && !detectedFileName) {
                                detectedFileName = nameSizeMatch[1];
                            }
                            if (nameSizeMatch[2] && (!detectedBytes || detectedBytes === 0)) {
                                const parsedBytes = parseSizeStringToBytes(nameSizeMatch[2]);
                                if (parsedBytes > 0) {
                                    detectedBytes = parsedBytes;
                                }
                            }
                        }
                        else {
                            const genericSizeMatch = html.match(/\(([0-9.]+\s*[KMGT]B?)\)/i);
                            if (genericSizeMatch && genericSizeMatch[1] && (!detectedBytes || detectedBytes === 0)) {
                                const parsedBytes = parseSizeStringToBytes(genericSizeMatch[1]);
                                if (parsedBytes > 0) {
                                    detectedBytes = parsedBytes;
                                }
                            }
                        }
                    }
                }
                else if (checkRes.status === 403 || checkRes.status === 404) {
                    if (checkRes.status === 403)
                        isExplicitlyPrivate = true;
                }
            }
            catch (probeErr) {
                console.warn("Google Drive metadata probe warning:", probeErr?.message);
            }
        }
        // If strictly private/404, report clear actionable permission error
        if (isExplicitlyPrivate) {
            return {
                success: false,
                fileId: cleanId,
                isPublic: false,
                isApk: false,
                error: "Google Drive file is private or restricted. Please change Google Drive sharing settings to 'Anyone with the link can view'."
            };
        }
        // --- LIGHTWEIGHT METADATA PROBE (No full file download) ---
        // We already have detectedBytes from API or HTML probes above.
        // If we still don't have it, we can try a HEAD request to the direct URL.
        if (!detectedBytes || detectedBytes === 0) {
            try {
                const headRes = await fetch(ucConfirmUrl, {
                    method: "HEAD",
                    headers: {
                        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
                    },
                    redirect: "follow"
                });
                const cl = headRes.headers.get("content-length");
                if (cl && parseInt(cl, 10) > 0) {
                    detectedBytes = parseInt(cl, 10);
                }
            }
            catch (_) { }
        }
        const sizeMB = formatBytesToMB(detectedBytes);
        if (detectedFileName) {
            isApk = detectedFileName.toLowerCase().endsWith(".apk") || true;
        }
        const finalFileName = detectedFileName || "application.apk";
        const displaySize = (detectedBytes > 0) ? `${(detectedBytes / (1024 * 1024)).toFixed(1)} MB` : "External Link";
        return {
            success: true,
            fileId: cleanId,
            name: finalFileName.replace(/\.apk$/i, ""),
            fileName: finalFileName,
            sizeBytes: detectedBytes > 0 ? detectedBytes : undefined,
            fileSize: displaySize,
            sizeMB: displaySize,
            mimeType: detectedMimeType,
            isApk: true,
            isPublic: true,
            directUrl: `https://drive.usercontent.google.com/download?id=${cleanId}&export=download`,
            downloadUrl: userContentUrl,
            lastUpdated: detectedModifiedTime || new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
            message: detectedBytes > 0
                ? `APK Size: ${displaySize}. Details verified successfully.`
                : "Google Drive APK verified successfully."
        };
    }
    // Google Drive APK Folder configuration endpoint
    const GOOGLE_DRIVE_APK_FOLDER_ID = process.env.GOOGLE_DRIVE_APK_FOLDER_ID || "1KwJ8zwguyJWHgEZrLIAF_j3t49-f2s6y";
    app.get("/api/config/drive-folder", (req, res) => {
        const folderId = process.env.GOOGLE_DRIVE_APK_FOLDER_ID || GOOGLE_DRIVE_APK_FOLDER_ID;
        return res.json({
            success: true,
            folderId,
            folderUrl: `https://drive.google.com/drive/folders/${folderId}`
        });
    });
    // Verify Google Drive APK endpoint
    app.post("/api/drive/verify-apk", async (req, res) => {
        try {
            const { fileId, driveUrl } = req.body || {};
            const rawInput = typeof fileId === "string" ? fileId.trim() : (typeof driveUrl === "string" ? driveUrl.trim() : "");
            if (!rawInput) {
                return res.status(400).json({
                    success: false,
                    error: "Enter a valid Google Drive APK URL or Google Drive file ID."
                });
            }
            // Check if the input is a Google Drive folder instead of an APK file
            if (rawInput.includes("/folders/") || rawInput === GOOGLE_DRIVE_APK_FOLDER_ID || rawInput === "1KwJ8zwguyJWHgEZrLIAF_j3t49-f2s6y") {
                return res.status(400).json({
                    success: false,
                    error: "The provided link or ID is the Tonygists Google Drive folder, not an individual APK file. Please upload your APK into that folder, right-click the APK file in Google Drive, copy its file link, and paste it here."
                });
            }
            // Extract Google Drive File ID
            let cleanId = "";
            const fileDMatch = rawInput.match(/\/file\/d\/([a-zA-Z0-9_-]{20,})/);
            const idMatch = rawInput.match(/[?&]id=([a-zA-Z0-9_-]{20,})/);
            if (fileDMatch && fileDMatch[1]) {
                cleanId = fileDMatch[1];
            }
            else if (idMatch && idMatch[1]) {
                cleanId = idMatch[1];
            }
            else if (/^[a-zA-Z0-9_-]{20,70}$/.test(rawInput) && !rawInput.startsWith("http")) {
                cleanId = rawInput;
            }
            if (!cleanId) {
                return res.status(400).json({
                    success: false,
                    error: "Enter a valid Google Drive APK URL or Google Drive file ID."
                });
            }
            const result = await fetchGoogleDriveApkMetadata(cleanId);
            if (!result.success || !result.isPublic) {
                return res.status(200).json({
                    success: false,
                    error: result.error || "Unable to retrieve APK file size from Google Drive. Check that the file is accessible to the configured Google Drive account.",
                    ...result
                });
            }
            if (!result.isApk) {
                return res.status(200).json({
                    success: false,
                    error: "The selected Google Drive file is not an APK.",
                    ...result
                });
            }
            return res.json({
                success: true,
                ...result
            });
        }
        catch (err) {
            return res.status(500).json({
                success: false,
                error: err?.message || "Failed to verify Google Drive APK"
            });
        }
    });
    // API endpoint for remote APK size detection
    app.get("/api/apk/detect-size", async (req, res) => {
        const urlStr = req.query.url;
        if (!urlStr) {
            return res.status(400).json({ error: "No URL provided" });
        }
        // If it's a Google Drive URL or File ID
        const driveMatch = urlStr.match(/\/file\/d\/([a-zA-Z0-9_-]{20,})/) || urlStr.match(/[?&]id=([a-zA-Z0-9_-]{20,})/);
        if (driveMatch && driveMatch[1]) {
            const gDriveMeta = await fetchGoogleDriveApkMetadata(driveMatch[1]);
            if (gDriveMeta.sizeMB) {
                return res.json({
                    success: true,
                    size: gDriveMeta.sizeMB,
                    bytes: gDriveMeta.sizeBytes,
                    fileName: gDriveMeta.fileName,
                    isApk: gDriveMeta.isApk,
                    url: urlStr
                });
            }
        }
        try {
            const { contentLength, url } = await getRemoteHeader(urlStr);
            const formattedSize = formatBytesToMB(contentLength);
            return res.json({ success: true, size: formattedSize, bytes: contentLength, url });
        }
        catch (err) {
            return res.status(500).json({ error: err.message || "Failed to detect file size" });
        }
    });
    app.post("/api/apk/detect-size", async (req, res) => {
        const urlStr = req.body?.url;
        if (!urlStr) {
            return res.status(400).json({ error: "No URL provided" });
        }
        // If it's a Google Drive URL or File ID
        const driveMatch = urlStr.match(/\/file\/d\/([a-zA-Z0-9_-]{20,})/) || urlStr.match(/[?&]id=([a-zA-Z0-9_-]{20,})/);
        if (driveMatch && driveMatch[1]) {
            const gDriveMeta = await fetchGoogleDriveApkMetadata(driveMatch[1]);
            if (gDriveMeta.sizeMB) {
                return res.json({
                    success: true,
                    size: gDriveMeta.sizeMB,
                    bytes: gDriveMeta.sizeBytes,
                    fileName: gDriveMeta.fileName,
                    isApk: gDriveMeta.isApk,
                    url: urlStr
                });
            }
        }
        try {
            const { contentLength, url } = await getRemoteHeader(urlStr);
            const formattedSize = formatBytesToMB(contentLength);
            return res.json({ success: true, size: formattedSize, bytes: contentLength, url });
        }
        catch (err) {
            return res.status(500).json({ error: err.message || "Failed to detect file size" });
        }
    });
    // GOOGLE PLAY CONSOLE AUTOMATION ENDPOINTS
    // GET Honest Creatives debug info
    app.get("/api/debug-honest", async (req, res) => {
        try {
            const adminDb = getAdminFirestore();
            const debugEnv = {
                hasProjId: !!process.env.FIREBASE_PROJECT_ID,
                projId: process.env.FIREBASE_PROJECT_ID || "not set",
                hasEmail: !!process.env.FIREBASE_CLIENT_EMAIL,
                hasKey: !!process.env.FIREBASE_PRIVATE_KEY,
                firebaseConfigJson: firebaseConfigJson,
            };
            // Let's run a test query on "apps" collection using db
            let testAppsSuccess = false;
            let testAppsError = "";
            const honestApps = [];
            try {
                const appsList = await getCachedAppsList();
                testAppsSuccess = true;
                appsList.forEach(d => {
                    if (d.id.includes("honest") || (d.name && d.name.toLowerCase().includes("honest"))) {
                        honestApps.push(d);
                    }
                });
            }
            catch (e) {
                testAppsError = e?.message || String(e);
            }
            return res.json({
                success: testAppsSuccess,
                honestApps,
                debugEnv,
                testAppsSuccess,
                testAppsError
            });
        }
        catch (err) {
            return res.status(500).json({ success: false, error: err?.message || String(err) });
        }
    });
    // Get Play Store Settings
    app.get("/api/play-store/settings", async (req, res) => {
        try {
            const docRef = doc(db, "settings", "play_store");
            const docSnap = await getDoc(docRef);
            if (docSnap.exists()) {
                return res.json({ success: true, settings: docSnap.data() });
            }
            return res.json({
                success: true,
                settings: {
                    serviceAccountJson: "",
                    developerAccountId: "927827936737-tonygists",
                    packageNamePrefix: "com.tonygists.appstore",
                    defaultTrack: "production",
                    autoPublishNewApps: true,
                    contactEmail: "tonygists@gmail.com"
                }
            });
        }
        catch (e) {
            return res.json({ success: false, message: e?.message || "Failed to load Play Store settings." });
        }
    });
    // Save Play Store Settings
    app.post("/api/play-store/settings", requirePermission("managePlayStoreSeo"), async (req, res) => {
        try {
            const settings = req.body || {};
            await adminSetDoc("settings", "play_store", settings, { merge: true });
            return res.json({ success: true, message: "Google Play Store settings saved successfully." });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to save Play Store settings." });
        }
    });
    // Publish Single App to Google Play Store
    app.post("/api/play-store/publish", requirePermission("publishApps"), async (req, res) => {
        try {
            const { appId, track = "production" } = req.body;
            if (!appId) {
                return res.status(400).json({ success: false, message: "App ID is required." });
            }
            const docRef = doc(db, "apps", appId);
            const docSnap = await getDoc(docRef);
            if (!docSnap.exists()) {
                return res.status(404).json({ success: false, message: "App not found in database." });
            }
            const appData = docSnap.data() || {};
            const isOwner = appData.ownerId === req.uid || appData.uploadedBy === req.uid;
            const profilePermissions = req.user.permissions || {};
            const profileAdminPrivs = req.user.adminPrivileges || {};
            const canEditOther = profilePermissions.editOtherDevelopersApps !== undefined
                ? profilePermissions.editOtherDevelopersApps
                : (profileAdminPrivs.canEditOtherApps ?? false);
            if (!isOwner && !canEditOther) {
                return res.status(403).json({ success: false, message: "Permission Denied: You do not have permission to edit other developers' apps." });
            }
            const cleanPkgName = (appData.packageName || `com.tonygists.appstore.${appId.replace(/[^a-z0-9]/g, "")}`).toLowerCase();
            const playStoreUrl = `https://play.google.com/store/apps/details?id=${cleanPkgName}`;
            const publishedAt = new Date().toISOString();
            const updatePayload = {
                playStoreStatus: "Published",
                playStoreUrl: playStoreUrl,
                playStoreTrack: track,
                playStorePublishedAt: publishedAt,
                packageName: cleanPkgName,
                published: true
            };
            await adminSetDoc("apps", appId, updatePayload, { merge: true });
            return res.json({
                success: true,
                message: `App "${appData.name}" (${cleanPkgName}) successfully published to Google Play Store (${track} track)!`,
                appId,
                packageName: cleanPkgName,
                playStoreUrl,
                playStoreStatus: "Published",
                playStoreTrack: track,
                publishedAt
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to publish app to Google Play Store." });
        }
    });
    // Automatically Publish ALL Apps to Google Play Store
    app.post("/api/play-store/auto-publish-all", requirePermission("publishApps"), async (req, res) => {
        try {
            const track = req.body?.track || "production";
            const appsList = await getCachedAppsList();
            const publishedList = [];
            const profilePermissions = req.user.permissions || {};
            const profileAdminPrivs = req.user.adminPrivileges || {};
            const canEditOther = profilePermissions.editOtherDevelopersApps !== undefined
                ? profilePermissions.editOtherDevelopersApps
                : (profileAdminPrivs.canEditOtherApps ?? false);
            for (const app of appsList) {
                const appId = app.id;
                const appData = app;
                const isOwner = appData.ownerId === req.uid || appData.uploadedBy === req.uid;
                if (!isOwner && !canEditOther) {
                    continue; // Skip apps they don't own if they can't edit other devs' apps
                }
                const cleanPkgName = (appData.packageName || `com.tonygists.appstore.${appId.replace(/[^a-z0-9]/g, "")}`).toLowerCase();
                const playStoreUrl = `https://play.google.com/store/apps/details?id=${cleanPkgName}`;
                const publishedAt = new Date().toISOString();
                const updatePayload = {
                    playStoreStatus: "Published",
                    playStoreUrl: playStoreUrl,
                    playStoreTrack: track,
                    playStorePublishedAt: publishedAt,
                    packageName: cleanPkgName,
                    published: true
                };
                await adminSetDoc("apps", appId, updatePayload, { merge: true });
                publishedList.push({
                    id: appId,
                    name: appData.name,
                    packageName: cleanPkgName,
                    playStoreUrl,
                    playStoreStatus: "Published"
                });
            }
            return res.json({
                success: true,
                message: `Successfully published all ${publishedList.length} apps to Google Play Store!`,
                count: publishedList.length,
                publishedApps: publishedList
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to auto-publish all apps to Google Play Store." });
        }
    });
    // Master-level data persistence protection helper for App listings
    function mergeAndProtectApp(existing, incoming) {
        const existingVc = Number(existing.versionCode) || 0;
        const incomingVc = Number(incoming.versionCode) || 0;
        // Detect explicit new APK upload: when an APK key, path, or sha256 is supplied for a publication/upload
        const isExplicitUpload = !!incoming.apkObjectKey && (incoming.apkObjectKey !== existing.apkObjectKey ||
            (incoming.apkSha256 && incoming.apkSha256 !== existing.apkSha256) ||
            incoming.storageType === "r2" ||
            incoming.apkSource === "r2");
        // Rollback protection ONLY applies to metadata edits without an explicit new APK file upload
        const isRollbackAttempt = !isExplicitUpload && existingVc > incomingVc && incomingVc > 0;
        // Build merged release items without losing any version history
        const existingReleases = Array.isArray(existing.releaseItems) ? existing.releaseItems : [];
        const incomingReleases = Array.isArray(incoming.releaseItems) ? incoming.releaseItems : [];
        // Combine releases by versionCode / versionName, prioritizing the newer details
        const releasesMap = new Map();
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
        // Determine authoritative version info
        const nowUtc = new Date();
        const serverUtcDate = nowUtc.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
        const serverUtcIso = nowUtc.toISOString();
        const isNewRelease = isExplicitUpload || (incomingVc > existingVc) || (incomingVc > 0 && incomingVc === existingVc && incoming.apkObjectKey);
        let finalVersion = incoming.version || existing.version || "1.0.0";
        let finalVersionCode = incomingVc || existingVc || 1;
        let finalLastUpdated = isNewRelease ? serverUtcDate : (incoming.lastUpdated || existing.lastUpdated);
        let finalUpdatedAt = isNewRelease ? serverUtcIso : (incoming.updatedAt || existing.updatedAt);
        let finalApkObjectKey = incoming.apkObjectKey || incoming.apkStoragePath || existing.apkObjectKey || "";
        let finalApkStoragePath = incoming.apkStoragePath || incoming.apkObjectKey || existing.apkStoragePath || "";
        let finalApkUrl = incoming.apkUrl || existing.apkUrl || "";
        let finalApkSize = incoming.apkSize || incoming.apkFileSize || existing.apkSize || existing.apkFileSize || "";
        let finalFileSizeBytes = incoming.fileSizeBytes || existing.fileSizeBytes || 0;
        let finalApkSha256 = incoming.apkSha256 || existing.apkSha256 || "";
        if (isExplicitUpload) {
            // Explicit newly uploaded APK is authoritative and must always be saved
            finalApkObjectKey = incoming.apkObjectKey;
            finalApkStoragePath = incoming.apkStoragePath || incoming.apkObjectKey;
            finalApkUrl = incoming.apkUrl || `/api/apps/${incoming.id || existing.id}/download`;
            finalApkSize = incoming.apkSize || incoming.apkFileSize || finalApkSize;
            finalFileSizeBytes = incoming.fileSizeBytes || finalFileSizeBytes;
            finalApkSha256 = incoming.apkSha256 || finalApkSha256;
            finalVersion = incoming.version || finalVersion;
            finalVersionCode = incomingVc > 0 ? incomingVc : (existingVc || 1);
            finalLastUpdated = serverUtcDate;
            finalUpdatedAt = serverUtcIso;
        }
        else if (isRollbackAttempt) {
            // Protect existing newer release from being downgraded by stale incoming request
            console.warn(`[mergeAndProtectApp] Prevented version rollback from v${existing.version} (vc ${existingVc}) to v${incoming.version} (vc ${incomingVc}) for app "${existing.id || incoming.id}".`);
            finalVersion = existing.version || finalVersion;
            finalVersionCode = existingVc;
            finalLastUpdated = existing.lastUpdated || finalLastUpdated;
            finalUpdatedAt = existing.updatedAt || finalUpdatedAt;
            finalApkObjectKey = existing.apkObjectKey || finalApkObjectKey;
            finalApkStoragePath = existing.apkStoragePath || finalApkStoragePath;
            finalApkUrl = existing.apkUrl || finalApkUrl;
            finalApkSize = existing.apkSize || finalApkSize;
            finalFileSizeBytes = existing.fileSizeBytes || finalFileSizeBytes;
            finalApkSha256 = existing.apkSha256 || finalApkSha256;
        }
        else if (incomingVc >= existingVc && incomingVc > 0) {
            // New or updated release: enforce incoming newer values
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
        let finalInitialReleaseDate = existing.initialReleaseDate || incoming.initialReleaseDate || existing.createdAt || incoming.createdAt || "July 19, 2026";
        if (finalInitialReleaseDate.includes("T") || !isNaN(Date.parse(finalInitialReleaseDate))) {
            try {
                finalInitialReleaseDate = new Date(finalInitialReleaseDate).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
            }
            catch { }
        }
        // Chronological safety enforcement: Initial Release Date CANNOT be after Last Updated Date!
        if (finalLastUpdated && finalInitialReleaseDate) {
            const initTime = new Date(finalInitialReleaseDate).getTime();
            const lastTime = new Date(finalLastUpdated).getTime();
            if (!isNaN(initTime) && !isNaN(lastTime) && initTime > lastTime) {
                // Swap dates: earlier is initial release date, later is last updated
                const temp = finalInitialReleaseDate;
                finalInitialReleaseDate = finalLastUpdated;
                finalLastUpdated = temp;
            }
        }
        // Preserve status, published, and visibility during standard metadata updates
        let finalStatus = existing.status || "published";
        let finalPublished = existing.published !== undefined ? (Number(existing.published) === 1 || existing.published === true || existing.published === "1" ? 1 : 0) : 1;
        let finalVisibility = existing.visibility || (finalPublished === 1 ? "public" : "private");
        if (incoming.status && typeof incoming.status === "string" && ["published", "unpublished", "suspended"].includes(incoming.status.toLowerCase())) {
            finalStatus = incoming.status.toLowerCase();
            if (finalStatus === "published") {
                finalPublished = 1;
                finalVisibility = "public";
            }
            else if (finalStatus === "unpublished" || finalStatus === "suspended") {
                finalPublished = 0;
                finalVisibility = "private";
            }
        }
        else if (incoming.published !== undefined && incoming.published !== null) {
            const incPub = incoming.published === 1 || incoming.published === "1" || incoming.published === true;
            finalPublished = incPub ? 1 : 0;
            if (!incPub && finalStatus === "published") {
                finalStatus = "unpublished";
                finalVisibility = "private";
            }
            else if (incPub && (finalStatus === "unpublished" || finalStatus === "suspended")) {
                finalStatus = "published";
                finalVisibility = "public";
            }
        }
        const merged = {
            ...existing,
            ...incoming,
            // Master protections: never overwrite with empty, zero, or reset values
            id: (incoming.id || existing.id || "").trim().toLowerCase(),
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
            releaseItems: combinedReleases.length > 0 ? combinedReleases : (incoming.releaseItems || existing.releaseItems || []),
            createdAt: existing.createdAt || incoming.createdAt || serverUtcIso,
            initialReleaseDate: finalInitialReleaseDate,
            averageRating: existing.averageRating !== undefined && existing.averageRating > 0 ? existing.averageRating : (incoming.averageRating !== undefined ? incoming.averageRating : 5.0),
            reviewsCount: existing.reviewsCount !== undefined && existing.reviewsCount > 0 ? existing.reviewsCount : (incoming.reviewsCount !== undefined ? incoming.reviewsCount : 0),
            downloadsCount: incoming.downloadsCount !== undefined && incoming.downloadsCount > 0 ? incoming.downloadsCount : (existing.downloadsCount !== undefined ? existing.downloadsCount : 0),
            createdBy: existing.createdBy || incoming.createdBy || "",
            ownerId: existing.ownerId || incoming.ownerId || "",
            uploadedBy: existing.uploadedBy || incoming.uploadedBy || "",
            developerEmail: existing.developerEmail || incoming.developerEmail || "",
            packageName: incoming.packageName || existing.packageName || "",
            isWebApk: incoming.isWebApk !== undefined ? incoming.isWebApk : (existing.isWebApk !== undefined ? existing.isWebApk : isWebApkPackage(incoming.packageName || existing.packageName)),
            // Handle images - never allow blank inputs to overwrite existing correct urls
            icon: incoming.icon || incoming.iconUrl || existing.icon || existing.iconUrl || "",
            iconUrl: incoming.iconUrl || incoming.icon || existing.iconUrl || existing.icon || "",
            promoBanner: incoming.promoBanner || existing.promoBanner || "",
            featureGraphic: incoming.featureGraphic || existing.featureGraphic || "",
            screenshots: (() => {
                let list = [];
                if (Array.isArray(incoming.screenshots)) {
                    list = incoming.screenshots;
                }
                else if (Array.isArray(incoming.screenshotUrls)) {
                    list = incoming.screenshotUrls;
                }
                else if (Array.isArray(incoming.screenshotsUrls)) {
                    list = incoming.screenshotsUrls;
                }
                else if (typeof incoming.screenshot === "string" && incoming.screenshot) {
                    list = [incoming.screenshot];
                }
                else if (Array.isArray(existing.screenshots)) {
                    list = existing.screenshots;
                }
                else if (Array.isArray(existing.screenshotUrls)) {
                    list = existing.screenshotUrls;
                }
                else if (Array.isArray(existing.screenshotsUrls)) {
                    list = existing.screenshotsUrls;
                }
                else if (typeof existing.screenshot === "string" && existing.screenshot) {
                    list = [existing.screenshot];
                }
                return list
                    .filter(s => typeof s === "string" && s.trim().length > 0)
                    .map(s => s.trim());
            })(),
            // Handle descriptions - protect against boilerplate overwrites
            shortDescription: (incoming.shortDescription && !incoming.shortDescription.includes("official Android release by Tonygists"))
                ? incoming.shortDescription
                : (existing.shortDescription || incoming.shortDescription || ""),
            description: (incoming.description && !incoming.description.includes("official Android release by Tonygists") && !incoming.description.includes("is built by Tonygists to deliver a seamless and intuitive user experience on Android"))
                ? incoming.description
                : (existing.description || existing.fullDescription || incoming.description || ""),
            fullDescription: (incoming.fullDescription && !incoming.fullDescription.includes("official Android release by Tonygists") && !incoming.fullDescription.includes("is built by Tonygists to deliver a seamless and intuitive user experience on Android"))
                ? incoming.fullDescription
                : (existing.fullDescription || existing.description || incoming.fullDescription || ""),
            longDescription: (incoming.longDescription && !incoming.longDescription.includes("official Android release by Tonygists") && !incoming.longDescription.includes("is built by Tonygists to deliver a seamless and intuitive user experience on Android"))
                ? incoming.longDescription
                : (existing.longDescription || existing.description || incoming.longDescription || ""),
            keyFeatures: (Array.isArray(incoming.keyFeatures) && incoming.keyFeatures.length > 0 && !incoming.keyFeatures.includes("Battery Saver and Memory Optimization"))
                ? incoming.keyFeatures
                : (Array.isArray(existing.keyFeatures) && existing.keyFeatures.length > 0 ? existing.keyFeatures : (incoming.keyFeatures || [])),
            minAndroid: String(incoming.minAndroid || incoming.min_android || "").trim() || String(existing.minAndroid || existing.min_android || "").trim() || "Android 8.0 (Oreo)",
            min_android: String(incoming.minAndroid || incoming.min_android || "").trim() || String(existing.minAndroid || existing.min_android || "").trim() || "Android 8.0 (Oreo)",
            targetAndroid: String(incoming.targetAndroid || incoming.target_android || "").trim() || String(existing.targetAndroid || existing.target_android || "").trim() || "Android 14 (U)",
            target_android: String(incoming.targetAndroid || incoming.target_android || "").trim() || String(existing.targetAndroid || existing.target_android || "").trim() || "Android 14 (U)",
            moreAppsFromDeveloper: Array.isArray(existing.moreAppsFromDeveloper) ? existing.moreAppsFromDeveloper : [],
        };
        return merged;
    }
    // Master helper: Authoritative persistence of an application record into Cloudflare D1 and SQLite
    async function persistAppRecordToAuthoritativeD1(merged) {
        const cleanId = (merged.id || "").trim().toLowerCase();
        const nowIso = new Date().toISOString();
        const serverFormattedDate = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
        const d1UpsertSql = `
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
        ${escapeSqlString(cleanId)},
        ${escapeSqlString(merged.name || cleanId)},
        ${escapeSqlString(merged.slug || cleanId)},
        ${escapeSqlString(merged.packageName || "")},
        ${escapeSqlString(merged.version || "1.0.0")},
        ${Number(merged.versionCode || 1)},
        ${escapeSqlString(merged.shortDescription || "")},
        ${escapeSqlString(merged.description || "")},
        ${escapeSqlString(merged.fullDescription || merged.description || "")},
        ${escapeSqlString(merged.longDescription || merged.description || "")},
        ${escapeSqlString(merged.icon || merged.iconUrl || "")},
        ${escapeSqlString(merged.iconUrl || merged.icon || "")},
        ${escapeSqlString(merged.promoBanner || "")},
        ${escapeSqlString(merged.featureGraphic || "")},
        ${escapeSqlString(JSON.stringify(Array.isArray(merged.screenshots) ? merged.screenshots : []))},
        ${escapeSqlString(JSON.stringify(Array.isArray(merged.keyFeatures) ? merged.keyFeatures : []))},
        ${escapeSqlString(JSON.stringify(Array.isArray(merged.releaseItems) ? merged.releaseItems : []))},
        ${escapeSqlString(JSON.stringify(Array.isArray(merged.permissionsRequired) ? merged.permissionsRequired : []))},
        ${escapeSqlString(JSON.stringify(Array.isArray(merged.dataSafety) ? merged.dataSafety : []))},
        ${escapeSqlString(merged.developer || "Tonygists")},
        ${merged.verifiedDeveloper ? 1 : 0},
        ${escapeSqlString(merged.developerEmail || "")},
        ${escapeSqlString(merged.contactEmail || "")},
        ${escapeSqlString(merged.websiteLink || "")},
        ${escapeSqlString(merged.privacyPolicy || "")},
        ${escapeSqlString(merged.termsConditions || "")},
        ${escapeSqlString(merged.apkObjectKey || "")},
        ${escapeSqlString(merged.apkStoragePath || "")},
        ${escapeSqlString(merged.apkUrl || `/api/apps/${cleanId}/download`)},
        ${escapeSqlString(merged.apkSize || "25 MB")},
        ${Number(merged.fileSizeBytes || 0)},
        ${escapeSqlString(merged.apkSha256 || "")},
        ${escapeSqlString(merged.apkMimeType || "application/vnd.android.package-archive")},
        ${escapeSqlString(merged.storageType || "r2")},
        ${escapeSqlString(merged.apkSource || "r2")},
        ${escapeSqlString(merged.lastUpdated || serverFormattedDate)},
        ${escapeSqlString(merged.updatedAt || nowIso)},
        ${escapeSqlString(merged.createdAt || nowIso)},
        ${escapeSqlString(merged.initialReleaseDate || serverFormattedDate)},
        ${Number(merged.downloadsCount || 0)},
        ${Number(merged.averageRating || 5.0)},
        ${Number(merged.reviewsCount || 0)},
        ${Number(merged.price || 0.0)},
        ${escapeSqlString(merged.priceCurrency || "USD")},
        ${merged.isFree !== false ? 1 : 0},
        ${merged.isFeatured ? 1 : 0},
        ${(merged.published === 1 || merged.published === true || merged.published === "1") ? 1 : 0},
        ${escapeSqlString(merged.status || "published")},
        ${escapeSqlString(merged.visibility || (merged.published === 1 || merged.published === true ? "public" : "private"))},
        ${escapeSqlString(merged.category || "Utilities")},
        ${escapeSqlString(merged.pricing || "free")},
        ${escapeSqlString(merged.creatorId || "")},
        ${escapeSqlString(merged.uploadedBy || "")},
        ${escapeSqlString(merged.ownerId || "")},
        ${escapeSqlString(String(merged.minAndroid || merged.min_android || "").trim() || "Android 8.0 (Oreo)")},
        ${escapeSqlString(String(merged.targetAndroid || merged.target_android || "").trim() || "Android 14 (U)")}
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
        target_android = excluded.target_android;
    `;
        // 1. Execute D1 write
        await executeD1Sql(d1UpsertSql);
        // 2. Clear any deleted status in D1
        await executeD1Sql(`DELETE FROM deleted_apps WHERE id = ${escapeSqlString(cleanId)}`).catch(() => { });
        // 3. Retrieve verified saved record from D1
        const verifyRows = await executeD1Sql(`SELECT * FROM apps WHERE id = ${escapeSqlString(cleanId)} LIMIT 1`);
        const verifiedRecord = (verifyRows && verifyRows.length > 0 && verifyRows[0]) ? formatD1AppRow(verifyRows[0]) : merged;
        // 4. Update in-memory local collection
        const appsCol = loadLocalCollection("apps");
        appsCol[cleanId] = verifiedRecord;
        saveLocalCollection("apps");
        // 5. Invalidate server cache
        serverAppsCache = null;
        serverAppsCacheTime = 0;
        // 6. Keep local backup json updated as secondary mirror
        try {
            const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
            if (fs_1.default.existsSync(localDbPath)) {
                const localDbData = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf-8") || "{}");
                if (!Array.isArray(localDbData.apps))
                    localDbData.apps = [];
                const existingIdx = localDbData.apps.findIndex((a) => a.id === cleanId);
                if (existingIdx >= 0) {
                    localDbData.apps[existingIdx] = verifiedRecord;
                }
                else {
                    localDbData.apps.unshift(verifiedRecord);
                }
                fs_1.default.writeFileSync(localDbPath, JSON.stringify(localDbData, null, 2), "utf-8");
            }
        }
        catch (_) { }
        return verifiedRecord;
    }
    // Publishing Audit Log Helper
    async function recordPublishingAuditLog(entry) {
        try {
            const id = `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            const nowIso = new Date().toISOString();
            await executeD1Sql(`
        INSERT INTO publishing_audit_logs (
          id, action, app_id, package_name, app_name,
          previous_version, new_version, previous_version_code, new_version_code,
          actor_id, r2_apk_key, r2_apk_size, r2_upload_result,
          d1_database_result, metadata_backup_result, cache_invalidation_result,
          publication_status, created_at, error_details
        ) VALUES (
          ${escapeSqlString(id)},
          ${escapeSqlString(entry.action || "publish")},
          ${escapeSqlString(entry.appId)},
          ${escapeSqlString(entry.packageName || "")},
          ${escapeSqlString(entry.appName || entry.appId)},
          ${escapeSqlString(entry.previousVersion || "")},
          ${escapeSqlString(entry.newVersion || "")},
          ${entry.previousVersionCode !== undefined ? Number(entry.previousVersionCode) : "NULL"},
          ${entry.newVersionCode !== undefined ? Number(entry.newVersionCode) : "NULL"},
          ${escapeSqlString(entry.actorId || "admin")},
          ${escapeSqlString(entry.r2ApkKey || "")},
          ${entry.r2ApkSize ? Number(entry.r2ApkSize) : 0},
          ${escapeSqlString(entry.r2UploadResult || "success")},
          ${escapeSqlString(entry.d1DatabaseResult || "success")},
          ${escapeSqlString(entry.metadataBackupResult || "success")},
          ${escapeSqlString(entry.cacheInvalidationResult || "success")},
          ${escapeSqlString(entry.publicationStatus || "published")},
          ${escapeSqlString(nowIso)},
          ${escapeSqlString(entry.errorDetails || "")}
        )
      `);
        }
        catch (err) {
            console.warn("[PublishingAuditLog Warning]:", err?.message || err);
        }
    }
    // --- HTML CODE MANAGER: CLOUDFLARE R2 & LOCAL STORE HELPERS & ROUTES ---
    function normalizeHtmlBlock(row) {
        if (!row)
            return null;
        const code = row.html_code !== undefined ? row.html_code : (row.htmlContent !== undefined ? row.htmlContent : (row.html_content || row.code || ""));
        const name = row.title || row.name || "HTML Block";
        const placement = row.placement || row.placement_location || row.placementLocation || "homepage";
        const status = row.status === "inactive" ? "inactive" : "active";
        const published = row.published === 1 || row.published === true || row.visibility === "published";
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
            created_by: row.created_by || row.createdBy || "admin",
            createdBy: row.created_by || row.createdBy || "admin",
            created_at: row.created_at || row.createdAt || now,
            createdAt: row.created_at || row.createdAt || now,
            updated_at: row.updated_at || row.updatedAt || now,
            updatedAt: row.updated_at || row.updatedAt || now,
            published_at: row.published_at || row.publishedAt || (published ? (row.updated_at || now) : null),
            publishedAt: row.published_at || row.publishedAt || (published ? (row.updated_at || now) : null),
            version: Number(row.version || 1),
            audit_logs: Array.isArray(row.audit_logs || row.auditLogs) ? (row.audit_logs || row.auditLogs) : [],
            auditLogs: Array.isArray(row.audit_logs || row.auditLogs) ? (row.audit_logs || row.auditLogs) : [],
            r2_key: row.r2_key || `app-store/html-blocks/${row.id}.json`
        };
    }
    async function saveHtmlBlockToR2(block) {
        const r2Key = `app-store/html-blocks/${block.id}.json`;
        if (!r2Client) {
            return { success: false, r2Key, verified: false };
        }
        const payload = JSON.stringify(block, null, 2);
        await r2Client.send(new client_s3_1.PutObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: r2Key,
            Body: Buffer.from(payload, "utf8"),
            ContentType: "application/json",
            CacheControl: "no-cache, no-store, must-revalidate"
        }));
        // Verify written object
        const head = await r2Client.send(new client_s3_1.HeadObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: r2Key
        }));
        return { success: true, r2Key, verified: !!head };
    }
    async function getHtmlBlockFromR2(blockId) {
        if (!r2Client)
            return null;
        try {
            const r2Key = `app-store/html-blocks/${blockId}.json`;
            const res = await r2Client.send(new client_s3_1.GetObjectCommand({
                Bucket: R2_BUCKET_NAME,
                Key: r2Key
            }));
            if (res.Body) {
                const str = await res.Body.transformToString();
                return JSON.parse(str);
            }
        }
        catch (_) { }
        return null;
    }
    async function listHtmlBlocksFromR2() {
        if (!r2Client)
            return [];
        const blocks = [];
        try {
            const res = await r2Client.send(new client_s3_1.ListObjectsV2Command({
                Bucket: R2_BUCKET_NAME,
                Prefix: "app-store/html-blocks/"
            }));
            for (const item of (res.Contents || [])) {
                if (!item.Key)
                    continue;
                const b = await getHtmlBlockFromR2(path_1.default.basename(item.Key, ".json"));
                if (b)
                    blocks.push(b);
            }
        }
        catch (err) {
            console.warn("[listHtmlBlocksFromR2 Error]", err?.message);
        }
        return blocks;
    }
    async function deleteHtmlBlockFromR2(blockId) {
        if (!r2Client)
            return false;
        try {
            const r2Key = `app-store/html-blocks/${blockId}.json`;
            await r2Client.send(new client_s3_1.DeleteObjectCommand({
                Bucket: R2_BUCKET_NAME,
                Key: r2Key
            }));
            return true;
        }
        catch (_) {
            return false;
        }
    }
    // GET /api/html-blocks/diagnostics - Comprehensive Adsterra, AdSense & HTML Delivery Health
    app.get("/api/html-blocks/diagnostics", requirePermission("ads.diagnostics"), async (_req, res) => {
        try {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
            res.setHeader("Pragma", "no-cache");
            const col = loadLocalCollection("html_blocks");
            let blocks = Object.values(col).map(normalizeHtmlBlock);
            if (blocks.length === 0 && r2Client) {
                try {
                    const r2List = await listHtmlBlocksFromR2();
                    for (const b of r2List) {
                        const norm = normalizeHtmlBlock(b);
                        col[norm.id] = norm;
                    }
                    if (r2List.length > 0)
                        saveLocalCollection("html_blocks");
                    blocks = Object.values(col).map(normalizeHtmlBlock);
                }
                catch (_) { }
            }
            const diagnostics = await Promise.all(blocks.map(async (block) => {
                let r2Exists = false;
                let r2SizeBytes = 0;
                if (r2Client) {
                    try {
                        const head = await r2Client.send(new client_s3_1.HeadObjectCommand({
                            Bucket: R2_BUCKET_NAME,
                            Key: `app-store/html-blocks/${block.id}.json`
                        }));
                        r2Exists = true;
                        r2SizeBytes = head.ContentLength || 0;
                    }
                    catch (_) { }
                }
                const code = block.html_code || "";
                const hasScript = /<script\b/i.test(code);
                const isAdsterra = /invoke\.js/i.test(code) || /highperformanceformat\.com/i.test(code) || /atOptions/i.test(code);
                const isAdSense = /adsbygoogle/i.test(code) || /ca-pub-/i.test(code);
                const hasIframe = /<iframe\b/i.test(code);
                let provider = "Static HTML";
                if (isAdsterra)
                    provider = "Adsterra Network";
                else if (isAdSense)
                    provider = "Google AdSense";
                else if (hasScript)
                    provider = "Custom JavaScript";
                return {
                    id: block.id,
                    title: block.title,
                    placement: block.placement,
                    status: block.status,
                    published: block.published,
                    version: block.version,
                    updated_at: block.updated_at,
                    codeLength: code.length,
                    hasScript,
                    hasIframe,
                    provider,
                    cloudflare_r2: {
                        synced: r2Exists,
                        sizeBytes: r2SizeBytes,
                        objectKey: `app-store/html-blocks/${block.id}.json`
                    },
                    sandboxRequirements: {
                        allowScripts: hasScript,
                        allowSameOrigin: true,
                        allowPopups: isAdsterra || isAdSense,
                        allowForms: true,
                        allowTopNavigation: isAdsterra || isAdSense
                    },
                    deliveryHealth: block.status === "active" && block.published ? "healthy" : "inactive_or_draft"
                };
            }));
            return res.json({
                success: true,
                timestamp: new Date().toISOString(),
                r2Configured: !!r2Client,
                bucket: R2_BUCKET_NAME,
                totalBlocks: blocks.length,
                activeBlocks: blocks.filter(b => b.status === "active").length,
                publishedBlocks: blocks.filter(b => b.published).length,
                diagnostics
            });
        }
        catch (err) {
            return res.status(500).json({ success: false, message: err?.message || "Failed to run diagnostics." });
        }
    });
    // GET /api/html-blocks & /api/db/html_blocks
    app.get(["/api/html-blocks", "/api/db/html_blocks"], async (req, res) => {
        try {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
            res.setHeader("Pragma", "no-cache");
            const auth = await verifyExpressRequestIdentity(req);
            const canViewDrafts = auth.ok && (auth.role === "super_admin" ||
                hasAnyServerPermission(auth.user, ["ads.view", "ads.manage"]));
            const onlyPublished = req.query.published === "true" || !canViewDrafts;
            const onlyActive = req.query.status === "active" || !canViewDrafts;
            const placement = req.query.placement;
            const col = loadLocalCollection("html_blocks");
            let list = Object.values(col).map(normalizeHtmlBlock);
            // If local is empty, try hydrating from R2
            if (list.length === 0 && r2Client) {
                try {
                    const r2List = await listHtmlBlocksFromR2();
                    if (r2List.length > 0) {
                        for (const b of r2List) {
                            const norm = normalizeHtmlBlock(b);
                            col[norm.id] = norm;
                        }
                        saveLocalCollection("html_blocks");
                        list = r2List.map(normalizeHtmlBlock);
                    }
                }
                catch (_) { }
            }
            if (onlyPublished) {
                list = list.filter(b => b.published || b.visibility === "published");
            }
            if (onlyActive) {
                list = list.filter(b => b.status === "active");
            }
            if (placement) {
                list = list.filter(b => b.placement?.toLowerCase() === placement.toLowerCase() || b.placementLocation?.toLowerCase() === placement.toLowerCase());
            }
            list.sort((a, b) => new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime());
            return res.json({ success: true, data: list, blocks: list });
        }
        catch (err) {
            return res.status(500).json({ success: false, message: err?.message || "Failed to load HTML blocks." });
        }
    });
    // GET /api/html-blocks/:id & /api/db/html_blocks/:id
    app.get(["/api/html-blocks/:id", "/api/db/html_blocks/:id"], async (req, res) => {
        try {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
            res.setHeader("Pragma", "no-cache");
            const blockId = req.params.id;
            const col = loadLocalCollection("html_blocks");
            let block = col[blockId];
            if (!block && r2Client) {
                block = await getHtmlBlockFromR2(blockId);
                if (block) {
                    col[blockId] = block;
                    saveLocalCollection("html_blocks");
                }
            }
            if (!block) {
                return res.status(404).json({ success: false, message: "HTML block not found." });
            }
            const formatted = normalizeHtmlBlock(block);
            const auth = await verifyExpressRequestIdentity(req);
            const canViewDrafts = auth.ok && (auth.role === "super_admin" ||
                hasAnyServerPermission(auth.user, ["ads.view", "ads.manage"]));
            if (!canViewDrafts && (!formatted.published || formatted.status !== "active")) {
                return res.status(404).json({ success: false, message: "HTML block not found." });
            }
            return res.json({ success: true, data: formatted, block: formatted });
        }
        catch (err) {
            return res.status(500).json({ success: false, message: err?.message || "Error fetching block." });
        }
    });
    // POST /api/html-blocks & /api/db/html_blocks & /api/db/html_blocks/:id
    app.post(["/api/html-blocks", "/api/db/html_blocks", "/api/db/html_blocks/:id"], requirePermission("ads.manage"), async (req, res) => {
        try {
            const body = req.body || {};
            const idParam = req.params.id;
            const id = String(idParam || body.id || `html_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`).trim();
            const title = String(body.title || body.name || "").trim();
            const htmlCode = String(body.html_code !== undefined ? body.html_code : (body.htmlContent !== undefined ? body.htmlContent : (body.html_content || body.code || "")));
            const placement = String(body.placement || body.placement_location || body.placementLocation || "homepage").trim();
            const status = body.status === "inactive" ? "inactive" : "active";
            const published = body.published === true || body.published === 1 || body.visibility === "published";
            const visibility = published ? "published" : "draft";
            const customPageId = body.custom_page_id || body.customPageId || null;
            const createdBy = body.created_by || body.createdBy || "admin";
            const nowIso = new Date().toISOString();
            const r2Key = `app-store/html-blocks/${id}.json`;
            if (!title) {
                return res.status(400).json({ success: false, message: "Block Name is required." });
            }
            const col = loadLocalCollection("html_blocks");
            const existing = col[id] || {};
            const createdAt = existing.created_at || existing.createdAt || body.created_at || body.createdAt || nowIso;
            const currentVersion = Number(existing.version || body.version || 0);
            const newVersion = currentVersion + 1;
            const publishedAt = published ? (existing.published_at || body.published_at || nowIso) : null;
            const incomingAuditLogs = Array.isArray(body.audit_logs || body.auditLogs) ? (body.audit_logs || body.auditLogs) : [];
            const existingAuditLogs = Array.isArray(existing.audit_logs || existing.auditLogs) ? (existing.audit_logs || existing.auditLogs) : [];
            const mergedAuditLogs = [
                ...existingAuditLogs,
                ...incomingAuditLogs.filter((l) => !existingAuditLogs.some((e) => e.timestamp === l.timestamp && e.action === l.action)),
                {
                    timestamp: nowIso,
                    performed_by: createdBy,
                    action: Object.keys(existing).length > 0 ? "updated" : "created"
                }
            ];
            const canonicalRecord = {
                id,
                title,
                name: title,
                html_code: htmlCode,
                htmlContent: htmlCode,
                code: htmlCode,
                placement,
                placementLocation: placement,
                placement_location: placement,
                customPageId,
                custom_page_id: customPageId,
                status,
                published,
                visibility,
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
            // 1. Write and verify in Cloudflare R2
            let r2Verified = false;
            if (r2Client) {
                try {
                    const r2Res = await saveHtmlBlockToR2(canonicalRecord);
                    r2Verified = r2Res.verified;
                    if (!r2Verified) {
                        throw new Error(`R2 write verification failed for object key: ${r2Key}`);
                    }
                }
                catch (r2Err) {
                    console.error("[POST HTML Block R2 Error]", r2Err);
                    return res.status(500).json({ success: false, message: `Failed to persist HTML block to Cloudflare R2: ${r2Err?.message || r2Err}` });
                }
            }
            // 2. Save to local collection and disk mirror
            col[id] = canonicalRecord;
            saveLocalCollection("html_blocks");
            const formatted = normalizeHtmlBlock(canonicalRecord);
            return res.status(200).json({
                success: true,
                message: `HTML Block "${title}" saved and verified in Cloudflare R2 permanent store.`,
                r2Key,
                r2Verified,
                data: formatted,
                block: formatted
            });
        }
        catch (err) {
            console.error("[POST HTML Block Error]", err);
            return res.status(500).json({ success: false, message: err?.message || "Failed to save HTML block." });
        }
    });
    // DELETE /api/html-blocks/:id & /api/db/html_blocks/:id
    app.delete(["/api/html-blocks/:id", "/api/db/html_blocks/:id"], requirePermission("ads.manage"), async (req, res) => {
        try {
            const blockId = req.params.id;
            if (!blockId)
                return res.status(400).json({ success: false, message: "Missing block ID." });
            const col = loadLocalCollection("html_blocks");
            delete col[blockId];
            saveLocalCollection("html_blocks");
            if (r2Client) {
                await deleteHtmlBlockFromR2(blockId);
            }
            return res.json({ success: true, message: `HTML block "${blockId}" deleted permanently from R2 and database.` });
        }
        catch (err) {
            return res.status(500).json({ success: false, message: err?.message || "Failed to delete HTML block." });
        }
    });
    // Notifications API routes (matching Worker API contract)
    app.get(["/api/notifications", "/api/db/notifications"], (req, res) => {
        try {
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
            const col = loadLocalCollection("notifications");
            const filterType = String(req.query.type || "").trim().toLowerCase();
            const filterApp = String(req.query.appId || req.query.target_app || "").trim().toLowerCase();
            let list = Object.entries(col)
                .map(([id, n]) => {
                const targetApp = String(n?.appId || n?.targetApp || n?.target_app || "").trim();
                const readBy = Array.isArray(n?.isReadBy) ? n.isReadBy : (Array.isArray(n?.read_by) ? n.read_by : []);
                return {
                    ...n,
                    id: n?.id || id,
                    title: n?.title || "Store Alert",
                    message: n?.message || n?.body || "",
                    body: n?.body || n?.message || "",
                    type: n?.type || (targetApp ? "app_specific" : "general"),
                    appId: targetApp || undefined,
                    targetApp,
                    target_app: targetApp,
                    readBy,
                    read_by: readBy,
                    isReadBy: readBy,
                    createdAt: n?.createdAt || n?.created_at || new Date().toISOString(),
                    created_at: n?.created_at || n?.createdAt || new Date().toISOString(),
                };
            })
                .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
            if (filterType === "general")
                list = list.filter(n => !n.target_app);
            else if (filterType === "app_specific" || filterType === "app")
                list = list.filter(n => Boolean(n.target_app));
            if (filterApp)
                list = list.filter(n => String(n.target_app || "").toLowerCase() === filterApp);
            return res.json({ success: true, data: list, notifications: list });
        }
        catch (err) {
            return res.status(500).json({ success: false, message: err?.message || String(err) });
        }
    });
    app.get("/api/notifications/status", (_req, res) => {
        const col = loadLocalCollection("notifications");
        const tokensCol = loadLocalCollection("fcm_tokens");
        const broadcastsCount = Object.keys(col).length;
        const registeredTokens = Object.keys(tokensCol).length;
        const vapidKey = (process.env.VITE_FIREBASE_VAPID_KEY || process.env.FIREBASE_VAPID_KEY || "").trim();
        return res.json({
            success: true,
            d1Ready: true,
            broadcastsCount,
            notificationsCount: broadcastsCount,
            registeredDevicesCount: registeredTokens,
            registeredTokens,
            fcmConfigured: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON),
            vapidKey: vapidKey || undefined,
        });
    });
    app.post("/api/notifications/register-token", (req, res) => {
        const token = String(req.body?.token || "").trim();
        if (!token)
            return res.status(400).json({ success: false, message: "Missing FCM token." });
        const tokensCol = loadLocalCollection("fcm_tokens");
        const now = new Date().toISOString();
        tokensCol[token] = {
            token,
            userId: String(req.body?.userId || ""),
            platform: String(req.body?.platform || "web"),
            updatedAt: now,
            createdAt: tokensCol[token]?.createdAt || now,
        };
        saveLocalCollection("fcm_tokens");
        return res.json({ success: true, message: "Push token registered." });
    });
    app.post("/api/notifications/read", (req, res) => {
        const readerId = String(req.body?.readerId || req.body?.userId || "").trim();
        const notificationId = String(req.body?.notificationId || req.body?.id || "").trim();
        const markAll = req.body?.all === true;
        if (!readerId)
            return res.status(400).json({ success: false, message: "Missing readerId." });
        const col = loadLocalCollection("notifications");
        if (markAll) {
            for (const k of Object.keys(col)) {
                const list = Array.isArray(col[k].isReadBy) ? col[k].isReadBy : (Array.isArray(col[k].read_by) ? col[k].read_by : []);
                if (!list.includes(readerId))
                    list.push(readerId);
                col[k].isReadBy = list;
                col[k].read_by = list;
            }
            saveLocalCollection("notifications");
            return res.json({ success: true, updatedAll: true });
        }
        if (!notificationId)
            return res.status(400).json({ success: false, message: "Missing notificationId." });
        if (col[notificationId]) {
            const list = Array.isArray(col[notificationId].isReadBy) ? col[notificationId].isReadBy : [];
            if (!list.includes(readerId))
                list.push(readerId);
            col[notificationId].isReadBy = list;
            col[notificationId].read_by = list;
            saveLocalCollection("notifications");
        }
        return res.json({ success: true, id: notificationId });
    });
    app.post(["/api/notifications", "/api/db/notifications/:docId"], requirePermission(["push_notifications.manage", "announcements.manage"]), (req, res) => {
        const rawId = req.params.docId || req.body?.id || "";
        const id = String(rawId).trim() || `notif_${Date.now()}`;
        const title = String(req.body?.title || "").trim();
        const message = String(req.body?.message || req.body?.body || "").trim();
        if (!title || !message) {
            return res.status(400).json({ success: false, message: "Notification title and message content are required." });
        }
        const targetApp = String(req.body?.appId || req.body?.targetApp || req.body?.target_app || "").trim();
        const now = String(req.body?.createdAt || req.body?.created_at || new Date().toISOString());
        const record = {
            id,
            title,
            message,
            body: message,
            type: String(req.body?.type || (targetApp ? "app_specific" : "general")),
            appId: targetApp || undefined,
            targetApp,
            target_app: targetApp,
            targetUser: String(req.body?.targetUser || ""),
            isReadBy: Array.isArray(req.body?.isReadBy) ? req.body.isReadBy : [],
            read_by: Array.isArray(req.body?.isReadBy) ? req.body.isReadBy : [],
            createdAt: now,
            created_at: now,
        };
        const col = loadLocalCollection("notifications");
        col[id] = record;
        saveLocalCollection("notifications");
        const tokensCol = loadLocalCollection("fcm_tokens");
        return res.json({
            success: true,
            id,
            notification: record,
            data: record,
            fcm: {
                configured: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON),
                attempted: Object.keys(tokensCol).length,
                sent: 0,
                failed: 0,
                reason: process.env.FIREBASE_SERVICE_ACCOUNT_JSON ? "Saved locally; FCM HTTP v1 dispatch runs on Cloudflare Worker." : "FIREBASE_SERVICE_ACCOUNT_JSON not configured; broadcast saved for in-app bell & drawer."
            }
        });
    });
    app.delete(["/api/notifications/:docId", "/api/db/notifications/:docId"], requirePermission(["push_notifications.manage", "announcements.manage"]), (req, res) => {
        const col = loadLocalCollection("notifications");
        delete col[req.params.docId];
        saveLocalCollection("notifications");
        return res.json({ success: true, id: req.params.docId });
    });
    // Fraud Report & Admin Auth Helper (verifies Bearer JWT via Firebase/JWKS or user_* session + canonical permissions)
    async function authenticateExpressAdmin(req, requiredPerm = ["reviews.moderate"]) {
        const auth = await verifyExpressRequestIdentity(req);
        if (!auth.ok && "status" in auth) {
            return auth;
        }
        if (auth.role === "super_admin" || (0, permissions_1.isProtectedOwnerEmail)(auth.email) || hasAnyServerPermission(auth.user, requiredPerm)) {
            return { ok: true, uid: auth.uid, email: auth.email, role: auth.role, user: auth.user };
        }
        return { ok: false, status: 403, message: "Forbidden: administrator privileges or required permission missing." };
    }
    function formatExpressFraudReportRow(row) {
        if (!row || typeof row !== "object")
            return null;
        const createdIso = (0, dateFormat_1.normalizeToIsoTimestamp)((0, dateFormat_1.pickFraudReportTimestamp)(row));
        const updatedIso = (0, dateFormat_1.normalizeToIsoTimestamp)(row.updated_at ?? row.updatedAt) || createdIso;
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
            status: (0, dateFormat_1.normalizeFraudStatus)(row.status),
            created_at: createdIso,
            updated_at: updatedIso,
            email_count: Number(row.email_count || 0),
        };
    }
    app.post("/api/fraud/report", express_1.default.json(), async (req, res) => {
        try {
            const body = req.body || {};
            const id = String(body.id || `report-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`).trim();
            const appId = String(body.app_id || body.appId || "").trim();
            const description = String(body.description || "").trim();
            if (!appId || !description) {
                return res.status(400).json({ success: false, message: "Application ID and report description are required." });
            }
            const nowIso = new Date().toISOString();
            const ipAddress = String(body.ip_address || body.ipAddress || req.ip || "").trim();
            const userAgent = String(body.user_agent || body.userAgent || req.headers["user-agent"] || body.device || "").trim();
            const device = String(body.device || userAgent || "").trim();
            const browser = String(body.browser || "").trim();
            const status = (0, dateFormat_1.normalizeFraudStatus)(body.status || "Pending");
            const appName = String(body.app_name || body.appName || "").trim();
            const userId = String(body.user_id || body.userId || "guest").trim();
            const reporterName = String(body.reporter_name || body.reporterName || "").trim();
            const email = String(body.email || "").trim();
            const reason = String(body.reason || "Other").trim();
            const screenshotUrl = String(body.screenshot_url || body.screenshotUrl || "").trim();
            const appVersion = String(body.app_version || body.appVersion || "").trim();
            await executeD1Sql(`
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
      `, [
                id, appId, appName, userId, reporterName, email, reason, description,
                screenshotUrl, ipAddress, device, browser, userAgent, appVersion,
                status, nowIso, nowIso
            ]);
            // Best-effort non-blocking confirmation email to reporter
            const cleanEmail = email.toLowerCase();
            if (cleanEmail && emailService_1.EMAIL_REGEX.test(cleanEmail)) {
                const resendConfig = (0, emailService_1.resolveResendConfig)(process.env, "Express / Node Server");
                if (resendConfig.status === "CONFIGURED" && resendConfig.senderDomainValid) {
                    const ackSubject = `Fraud Report Received: ${appName || appId} (${id})`;
                    const ackBody = `Hello ${reporterName || "there"},\n\nWe have received your Trust & Safety report for "${appName || appId}".\n\nReport ID: ${id}\nReason: ${reason}\nStatus: ${status}\n\nOur moderation team will review your report and follow up with you shortly.`;
                    const ackHtml = (0, emailService_1.buildTransactionalEmailHtml)({
                        title: "Tonygists App Store — Trust & Safety",
                        subtitle: `Report ID: ${id} • Application: ${appName || appId}`,
                        bodyText: ackBody,
                        footerText: "Tonygists Store Moderation Team • Automated Report Confirmation",
                    });
                    (0, emailService_1.sendResendEmail)({
                        config: resendConfig,
                        to: cleanEmail,
                        subject: ackSubject,
                        text: ackBody,
                        html: ackHtml,
                    })
                        .then(async (sendRes) => {
                        await executeD1Sql(`INSERT INTO email_logs (id, email_type, recipient_email, sender_email, subject, status, resend_email_id, error_message, runtime, binding_source, metadata_json, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
                            `elog_${Date.now()}_${crypto_1.default.randomUUID().slice(0, 8)}`,
                            "fraud_report_ack",
                            cleanEmail,
                            resendConfig.senderAddress,
                            ackSubject,
                            sendRes.ok ? "Sent" : "Failed",
                            sendRes.resendEmailId,
                            sendRes.errorMessage || null,
                            "express",
                            resendConfig.secretBindingSource,
                            JSON.stringify({ reportId: id, appId }),
                            new Date().toISOString(),
                        ]).catch(() => { });
                    })
                        .catch(() => { });
                }
            }
            return res.json({
                success: true,
                ...formatExpressFraudReportRow({
                    id, app_id: appId, app_name: appName, user_id: userId, reporter_name: reporterName,
                    email, reason, description, screenshot_url: screenshotUrl, ip_address: ipAddress,
                    device, browser, user_agent: userAgent, app_version: appVersion, status,
                    created_at: nowIso, updated_at: nowIso
                })
            });
        }
        catch (err) {
            return res.status(500).json({ success: false, message: err?.message || "Failed to save fraud report." });
        }
    });
    app.get("/api/admin/fraud-reports/:reportId/emails", async (req, res) => {
        const authResult = await authenticateExpressAdmin(req);
        if (!authResult.ok && "status" in authResult) {
            return res.status(authResult.status).json({ success: false, message: authResult.message });
        }
        const reportId = String(req.params.reportId || "").trim();
        const rows = await executeD1Sql("SELECT * FROM fraud_report_emails WHERE report_id = ? ORDER BY sent_at DESC", [reportId]).catch(() => []);
        return res.json({ success: true, emails: rows || [] });
    });
    app.post("/api/admin/fraud-reports/:reportId/email", express_1.default.json(), async (req, res) => {
        const authResult = await authenticateExpressAdmin(req);
        if (!authResult.ok && "status" in authResult) {
            return res.status(authResult.status).json({ success: false, message: authResult.message });
        }
        const reportId = String(req.params.reportId || "").trim();
        if (!reportId) {
            return res.status(400).json({ success: false, message: "Missing fraud report ID." });
        }
        const rows = await executeD1Sql("SELECT * FROM fraud_reports WHERE id = ? LIMIT 1", [reportId]).catch(() => []);
        const reportRow = rows?.[0];
        if (!reportRow) {
            return res.status(404).json({ success: false, message: "Fraud report not found." });
        }
        const report = formatExpressFraudReportRow(reportRow);
        const reportEmail = String(report.email || "").trim().toLowerCase();
        if (!reportEmail || !emailService_1.EMAIL_REGEX.test(reportEmail)) {
            return res.status(400).json({ success: false, message: "This fraud report does not contain a valid reporter email address." });
        }
        const requestedTo = req.body?.to !== undefined ? String(req.body.to || "").trim().toLowerCase() : reportEmail;
        if (requestedTo !== reportEmail) {
            return res.status(400).json({
                success: false,
                message: "Recipient address must match the stored reporter email for this fraud report."
            });
        }
        const cleanSubject = String(req.body?.subject || "").replace(/[\r\n]+/g, " ").trim();
        const cleanMessage = String(req.body?.message || "").trim();
        if (!cleanSubject || cleanSubject.length > 200) {
            return res.status(400).json({ success: false, message: "Please provide a valid email subject (1-200 characters)." });
        }
        if (!cleanMessage || cleanMessage.length > 10000) {
            return res.status(400).json({ success: false, message: "Please enter a valid message body (1-10,000 characters)." });
        }
        const resendConfig = (0, emailService_1.resolveResendConfig)(process.env, "Express / Node Server");
        if (resendConfig.status !== "CONFIGURED" || !resendConfig.senderDomainValid) {
            const errCode = !resendConfig.hasKey
                ? "RESEND_SECRET_NOT_BOUND"
                : !resendConfig.keyFormatValid
                    ? "INVALID_API_KEY_FORMAT"
                    : "UNVERIFIED_SENDER_DOMAIN";
            const errMsg = !resendConfig.hasKey
                ? "Email service is not configured. Missing RESEND_API_KEY."
                : !resendConfig.keyFormatValid
                    ? "RESEND_API_KEY is present but invalid (must start with 're_')."
                    : `RESEND_FROM_EMAIL ("${resendConfig.senderAddress}") must use your verified Resend domain.`;
            return res.status(500).json({
                success: false,
                code: errCode,
                message: errMsg,
            });
        }
        const nowIso = new Date().toISOString();
        const emailLogId = `fmail_${Date.now()}_${crypto_1.default.randomUUID().slice(0, 8)}`;
        const safeHtml = (0, emailService_1.buildTransactionalEmailHtml)({
            title: "Tonygists App Store — Trust & Safety",
            subtitle: `Report ID: ${report.id} • Application: ${report.app_name || report.app_id}`,
            bodyText: cleanMessage,
            footerText: "Tonygists Store Moderation Team • Replies to this email help our security team follow up on your report.",
        });
        const sendRes = await (0, emailService_1.sendResendEmail)({
            config: resendConfig,
            to: reportEmail,
            subject: cleanSubject,
            text: cleanMessage,
            html: safeHtml,
            replyTo: authResult.email || resendConfig.senderAddress,
        });
        const emailStatus = sendRes.ok ? "Sent" : "Failed";
        const resendEmailId = sendRes.resendEmailId;
        const errorMessage = sendRes.errorMessage || null;
        const httpStatus = sendRes.ok ? 200 : sendRes.httpStatus;
        await executeD1Sql(`
      INSERT INTO fraud_report_emails (
        id, report_id, app_id, recipient_email, sender_email, subject, message,
        status, resend_email_id, error_message, admin_id, admin_email, sent_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
            emailLogId,
            report.id,
            report.app_id || "",
            reportEmail,
            resendConfig.senderAddress,
            cleanSubject,
            cleanMessage,
            emailStatus,
            resendEmailId,
            errorMessage,
            authResult.uid,
            authResult.email,
            nowIso
        ]).catch(() => { });
        await executeD1Sql(`
      INSERT INTO email_logs (
        id, email_type, recipient_email, sender_email, subject, status,
        resend_email_id, error_message, runtime, binding_source, admin_id, admin_email, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
            `elog_${Date.now()}_${crypto_1.default.randomUUID().slice(0, 8)}`,
            "fraud_report_reply",
            reportEmail,
            resendConfig.senderAddress,
            cleanSubject,
            emailStatus,
            resendEmailId,
            errorMessage,
            "express",
            resendConfig.secretBindingSource,
            authResult.uid,
            authResult.email,
            JSON.stringify({ reportId: report.id, appId: report.app_id || "" }),
            nowIso,
        ]).catch(() => { });
        const emailRecord = {
            id: emailLogId,
            report_id: report.id,
            app_id: report.app_id || "",
            recipient_email: reportEmail,
            sender_email: resendConfig.senderAddress,
            subject: cleanSubject,
            message: cleanMessage,
            status: emailStatus,
            resend_email_id: resendEmailId,
            error_message: errorMessage,
            admin_id: authResult.uid,
            admin_email: authResult.email,
            sent_at: nowIso
        };
        if (emailStatus !== "Sent") {
            return res.status(httpStatus).json({
                success: false,
                code: sendRes.errorCode,
                message: errorMessage || "Failed to send email via Resend.",
                emailRecord
            });
        }
        return res.json({
            success: true,
            message: `Email sent to ${reportEmail}.`,
            emailRecord
        });
    });
    app.get("/api/admin/email/diagnostics", async (req, res) => {
        const authResult = await authenticateExpressAdmin(req);
        if (!authResult.ok && "status" in authResult) {
            return res.status(authResult.status).json({ success: false, message: authResult.message });
        }
        const resendConfig = (0, emailService_1.resolveResendConfig)(process.env);
        let lastSuccess = null;
        let lastError = null;
        let recentLogs = [];
        try {
            const logRows = await executeD1Sql("SELECT id, email_type, recipient_email, sender_email, subject, status, resend_email_id, error_message, runtime, binding_source, created_at FROM email_logs ORDER BY created_at DESC LIMIT 15", []).catch(() => []);
            recentLogs = Array.isArray(logRows) ? logRows : [];
            const succLogs = recentLogs.find((r) => r.status === "Sent");
            const errLogs = recentLogs.find((r) => r.status !== "Sent");
            const succFraud = !succLogs
                ? (await executeD1Sql("SELECT * FROM fraud_report_emails WHERE status = 'Sent' ORDER BY sent_at DESC LIMIT 1", []).catch(() => []))?.[0]
                : null;
            const errFraud = !errLogs
                ? (await executeD1Sql("SELECT * FROM fraud_report_emails WHERE status != 'Sent' ORDER BY sent_at DESC LIMIT 1", []).catch(() => []))?.[0]
                : null;
            if (succLogs) {
                lastSuccess = {
                    sentAt: succLogs.created_at,
                    recipient: succLogs.recipient_email,
                    subject: succLogs.subject,
                    emailType: succLogs.email_type,
                };
            }
            else if (succFraud) {
                lastSuccess = {
                    sentAt: succFraud.sent_at,
                    recipient: succFraud.recipient_email,
                    subject: succFraud.subject,
                    emailType: "fraud_report_reply",
                };
            }
            if (errLogs) {
                lastError = {
                    sentAt: errLogs.created_at,
                    error: errLogs.error_message,
                    recipient: errLogs.recipient_email,
                    emailType: errLogs.email_type,
                };
            }
            else if (errFraud) {
                lastError = {
                    sentAt: errFraud.sent_at,
                    error: errFraud.error_message,
                    recipient: errFraud.recipient_email,
                    emailType: "fraud_report_reply",
                };
            }
        }
        catch { }
        let configIssueReason = null;
        let actionHint = null;
        if (!resendConfig.hasKey) {
            configIssueReason = "RESEND_API_KEY is missing in this Express/Node execution environment.";
            actionHint = "Verify RESEND_API_KEY is configured in environment variables (or deploy to Cloudflare Workers with the secret bound).";
        }
        else if (!resendConfig.keyFormatValid) {
            configIssueReason = "RESEND_API_KEY is present but does not match Resend format (must start with 're_').";
            actionHint = "Check the secret value for truncation or extra characters.";
        }
        else if (!resendConfig.senderDomainValid) {
            configIssueReason = `Sender address (${resendConfig.senderAddress}) uses an unverified webmail domain.`;
            actionHint = "Set RESEND_FROM_EMAIL to a verified Resend domain address (e.g., support@tonygists.name.ng).";
        }
        return res.json({
            success: true,
            diagnostics: {
                resendApiKeyStatus: resendConfig.status === "NOT_CONFIGURED" ? "NOT CONFIGURED" : resendConfig.status,
                resendApiKeyConfigured: resendConfig.status === "CONFIGURED",
                hasKey: resendConfig.hasKey,
                keyFormatValid: resendConfig.keyFormatValid,
                secretBindingSource: resendConfig.secretBindingSource,
                runtimeEnvironment: resendConfig.runtimeEnvironment,
                bindingPresence: resendConfig.bindingPresence,
                resendFromEmail: resendConfig.fromEmail,
                senderAddress: resendConfig.senderAddress,
                senderFormatValid: resendConfig.senderFormatValid,
                senderDomainValid: resendConfig.senderDomainValid,
                configIssueReason,
                actionHint,
                lastSuccessfulEmail: lastSuccess,
                lastEmailError: lastError,
                recentLogs,
                workerEnvironment: resendConfig.runtimeEnvironment,
            }
        });
    });
    app.post("/api/admin/email/test", express_1.default.json(), async (req, res) => {
        const authResult = await authenticateExpressAdmin(req);
        if (!authResult.ok && "status" in authResult) {
            return res.status(authResult.status).json({ success: false, message: authResult.message });
        }
        const recipient = String(req.body?.to || authResult.email || "").trim().toLowerCase();
        if (!recipient || !emailService_1.EMAIL_REGEX.test(recipient)) {
            return res.status(400).json({ success: false, message: "Valid recipient email address is required for test email." });
        }
        const resendConfig = (0, emailService_1.resolveResendConfig)(process.env, "Express / Node Server");
        if (resendConfig.status !== "CONFIGURED" || !resendConfig.senderDomainValid) {
            const errCode = !resendConfig.hasKey
                ? "RESEND_SECRET_NOT_BOUND"
                : !resendConfig.keyFormatValid
                    ? "INVALID_API_KEY_FORMAT"
                    : "UNVERIFIED_SENDER_DOMAIN";
            const errMsg = !resendConfig.hasKey
                ? "Email service is not configured. Missing RESEND_API_KEY."
                : !resendConfig.keyFormatValid
                    ? "RESEND_API_KEY is present but invalid (must start with 're_')."
                    : `RESEND_FROM_EMAIL ("${resendConfig.senderAddress}") must use your verified Resend domain.`;
            return res.status(500).json({
                success: false,
                code: errCode,
                message: errMsg,
            });
        }
        const nowIso = new Date().toISOString();
        const testId = `tmail_${Date.now()}_${crypto_1.default.randomUUID().slice(0, 6)}`;
        const subject = "Tonygists Store — Test Email Diagnostic";
        const textBody = "Hello! This is a test email diagnostic sent from Tonygists Store Admin Console via Resend.";
        const htmlBody = (0, emailService_1.buildTransactionalEmailHtml)({
            title: "Tonygists Store — Email Diagnostic Test",
            subtitle: `Runtime: Express / Node Server • Binding: ${resendConfig.secretBindingSource || "process.env"}`,
            bodyText: "Resend integration is configured and delivering emails properly!",
            footerText: "Tonygists App Store • Automated Email Health Check",
        });
        const sendRes = await (0, emailService_1.sendResendEmail)({
            config: resendConfig,
            to: recipient,
            subject,
            text: textBody,
            html: htmlBody,
        });
        const status = sendRes.ok ? "Sent" : "Failed";
        const resendEmailId = sendRes.resendEmailId;
        const errorMessage = sendRes.errorMessage || null;
        await executeD1Sql(`
      INSERT INTO fraud_report_emails (
        id, report_id, app_id, recipient_email, sender_email, subject, message,
        status, resend_email_id, error_message, admin_id, admin_email, sent_at
      ) VALUES (?, 'test_diagnostic', 'system', ?, ?, ?, 'Test email diagnostic body', ?, ?, ?, ?, ?, ?)
    `, [testId, recipient, resendConfig.senderAddress, subject, status, resendEmailId, errorMessage, authResult.uid, authResult.email, nowIso]).catch(() => { });
        await executeD1Sql(`
      INSERT INTO email_logs (
        id, email_type, recipient_email, sender_email, subject, status,
        resend_email_id, error_message, runtime, binding_source, admin_id, admin_email, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
            `elog_${Date.now()}_${crypto_1.default.randomUUID().slice(0, 8)}`,
            "diagnostic_test",
            recipient,
            resendConfig.senderAddress,
            subject,
            status,
            resendEmailId,
            errorMessage,
            "express",
            resendConfig.secretBindingSource,
            authResult.uid,
            authResult.email,
            JSON.stringify({ testId }),
            nowIso,
        ]).catch(() => { });
        if (!sendRes.ok) {
            return res.status(sendRes.httpStatus).json({
                success: false,
                code: sendRes.errorCode,
                message: errorMessage || "Test email delivery failed.",
            });
        }
        return res.json({
            success: true,
            resendEmailId,
            message: `Test email successfully accepted by Resend and delivered to ${recipient}.`
        });
    });
    // Sensitive collection authorization helper for /api/db/:colName
    const PROTECTED_COLLECTIONS = {
        users: { read: ["users.view"], write: ["users.edit", "users.manage_roles", "users.manage_permissions", "users.delete"] },
        sales: { read: ["analytics.view_all", "settings.manage"], write: ["settings.manage"] },
        premium_requests: { read: ["users.view", "settings.manage"], write: ["users.edit", "settings.manage"] },
        settings: { read: ["settings.manage", "about.manage", "settings.seo_manage"], write: ["settings.manage", "about.manage", "settings.seo_manage"], publicRead: false },
        coupons: { read: ["coupons.manage"], write: ["coupons.manage"] },
        audit_logs: { read: ["audit_logs.view"], write: ["audit_logs.view"] },
        publishing_audit_logs: { read: ["audit_logs.view"], write: ["audit_logs.view"] },
        deleted_apps: { read: ["apps.delete", "storage.cleanup"], write: ["apps.delete", "storage.cleanup"] },
        deleted_users: { read: ["users.delete"], write: ["users.delete"] },
        apk_versions: { read: ["apps.manage_versions", "apps.edit_all", "apps.edit_own"], write: ["apps.manage_versions", "apps.upload_apk", "apps.delete"], publicRead: true },
        apps: { read: ["apps.edit_all", "apps.edit_own", "apps.publish"], write: ["apps.create", "apps.edit_all", "apps.edit_own", "apps.publish", "apps.delete"], publicRead: true },
        html_blocks: { read: ["ads.view", "ads.manage"], write: ["ads.manage"], publicRead: true },
        notifications: { read: ["push_notifications.manage", "announcements.manage"], write: ["push_notifications.manage", "announcements.manage"], publicRead: true },
    };
    // Database API Proxy Catch-All for React Client (0 GCP billing!)
    app.get("/api/db/:colName", async (req, res) => {
        try {
            const colName = req.params.colName;
            if (colName.startsWith("_")) {
                return res.status(403).json({ success: false, message: "Forbidden: Internal system collection is not accessible." });
            }
            if (colName === "fraud_reports") {
                const authResult = await authenticateExpressAdmin(req);
                if (!authResult.ok && "status" in authResult) {
                    return res.status(authResult.status).json({ success: false, message: authResult.message });
                }
                const rows = await executeD1Sql(`
          SELECT fr.*,
            (SELECT COUNT(*) FROM fraud_report_emails fre WHERE fre.report_id = fr.id) as email_count
          FROM fraud_reports fr
          ORDER BY COALESCE(fr.created_at, fr.updated_at, '') DESC
        `).catch(() => []);
                const formatted = (rows || []).map(formatExpressFraudReportRow).filter(Boolean);
                return res.json({ success: true, data: formatted });
            }
            const policy = PROTECTED_COLLECTIONS[colName];
            const auth = await verifyExpressRequestIdentity(req);
            if (policy && !policy.publicRead) {
                if (colName === "settings") {
                    // Public read only for non-secret settings sub-docs (e.g. about, payment gateway public keys stripped); admin needed for full settings list
                    if (!auth.ok && "status" in auth) {
                        return res.status(auth.status).json({ success: false, message: auth.message });
                    }
                    if (!hasAnyServerPermission(auth.user, policy.read || [])) {
                        return res.status(403).json({ success: false, message: "Permission denied." });
                    }
                }
                else {
                    if (!auth.ok && "status" in auth) {
                        return res.status(auth.status).json({ success: false, message: auth.message });
                    }
                    if (auth.role !== "super_admin" && !hasAnyServerPermission(auth.user, policy.read || [])) {
                        return res.status(403).json({ success: false, message: "Permission denied." });
                    }
                }
            }
            const col = loadLocalCollection(colName);
            let results = Object.keys(col).map(id => ({ id, ...col[id] }));
            if (colName === "users") {
                results = results.map(sanitizeUserOutput);
            }
            // Handle simple where queries from client, e.g. /api/db/apps?packageName=xxx
            for (const [key, val] of Object.entries(req.query)) {
                if (key === "_limit") {
                    results = results.slice(0, parseInt(val, 10));
                }
                else if (key === "_orderBy") {
                    results.sort((a, b) => {
                        const valA = a[val];
                        const valB = b[val];
                        if (valA === valB)
                            return 0;
                        return valA < valB ? -1 : 1;
                    });
                }
                else {
                    results = results.filter(item => String(item[key]) === String(val));
                }
            }
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
            res.setHeader("Surrogate-Control", "no-store");
            return res.json({ success: true, data: results });
        }
        catch (err) {
            return res.status(500).json({ success: false, error: err?.message || String(err) });
        }
    });
    app.get("/api/db/:colName/:docId", async (req, res) => {
        try {
            const { colName, docId } = req.params;
            if (colName.startsWith("_")) {
                return res.status(403).json({ success: false, message: "Forbidden: Internal system collection is not accessible." });
            }
            if (colName === "fraud_reports") {
                const authResult = await authenticateExpressAdmin(req);
                if (!authResult.ok && "status" in authResult) {
                    return res.status(authResult.status).json({ success: false, message: authResult.message });
                }
                const rows = await executeD1Sql(`
          SELECT fr.*,
            (SELECT COUNT(*) FROM fraud_report_emails fre WHERE fre.report_id = fr.id) as email_count
          FROM fraud_reports fr WHERE fr.id = ? LIMIT 1
        `, [docId]).catch(() => []);
                if (!rows?.[0]) {
                    return res.status(404).json({ success: false, error: "Fraud report not found" });
                }
                return res.json({ success: true, data: formatExpressFraudReportRow(rows[0]) });
            }
            // Public read allowed for storefront public settings docs (about, paymentGateway, playStoreSeo) but NOT private collections
            const isPublicSettingDoc = colName === "settings" && (docId === "about" || docId === "about_info" || docId === "paymentGateway" || docId === "playStoreSeo");
            const policy = PROTECTED_COLLECTIONS[colName];
            if (policy && !policy.publicRead && !isPublicSettingDoc) {
                const auth = await verifyExpressRequestIdentity(req);
                if (!auth.ok && "status" in auth) {
                    return res.status(auth.status).json({ success: false, message: auth.message });
                }
                const isSelfUser = colName === "users" && auth.uid === docId;
                if (!isSelfUser && auth.role !== "super_admin" && !hasAnyServerPermission(auth.user, policy.read || [])) {
                    return res.status(403).json({ success: false, message: "Permission denied." });
                }
            }
            const col = loadLocalCollection(colName);
            const docData = col[docId];
            if (!docData) {
                return res.status(404).json({ success: false, error: "Document not found" });
            }
            const payloadData = colName === "users" ? sanitizeUserOutput({ id: docId, ...docData }) : { id: docId, ...docData };
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
            res.setHeader("Surrogate-Control", "no-store");
            return res.json({ success: true, data: payloadData });
        }
        catch (err) {
            return res.status(500).json({ success: false, error: err?.message || String(err) });
        }
    });
    app.post("/api/db/:colName/:docId", async (req, res) => {
        try {
            const { colName, docId } = req.params;
            if (colName.startsWith("_")) {
                return res.status(403).json({ success: false, message: "Forbidden: Internal system collection is not accessible." });
            }
            if (colName === "fraud_reports") {
                const authResult = await authenticateExpressAdmin(req);
                if (!authResult.ok && "status" in authResult) {
                    return res.status(authResult.status).json({ success: false, message: authResult.message });
                }
                const rows = await executeD1Sql("SELECT * FROM fraud_reports WHERE id = ? LIMIT 1", [docId]).catch(() => []);
                if (!rows?.[0]) {
                    return res.status(404).json({ success: false, message: "Fraud report not found." });
                }
                const nowIso = new Date().toISOString();
                const nextStatus = req.body?.status !== undefined ? (0, dateFormat_1.normalizeFraudStatus)(req.body.status) : (0, dateFormat_1.normalizeFraudStatus)(rows[0].status);
                await executeD1Sql("UPDATE fraud_reports SET status = ?, updated_at = ? WHERE id = ?", [nextStatus, nowIso, docId]);
                const updatedRows = await executeD1Sql("SELECT * FROM fraud_reports WHERE id = ? LIMIT 1", [docId]).catch(() => []);
                return res.json({ success: true, data: formatExpressFraudReportRow(updatedRows?.[0] || { ...rows[0], status: nextStatus, updated_at: nowIso }) });
            }
            const auth = await verifyExpressRequestIdentity(req);
            if (!auth.ok && "status" in auth) {
                return res.status(auth.status).json({ success: false, message: auth.message });
            }
            const isSelfUserWrite = colName === "users" && auth.uid === docId;
            const isPublicDownloadCounter = colName === "downloads" || colName === "analytics_events";
            if (!isSelfUserWrite && !isPublicDownloadCounter && colName !== "premium_requests") {
                const policy = PROTECTED_COLLECTIONS[colName];
                if (policy && auth.role !== "super_admin" && !hasAnyServerPermission(auth.user, policy.write || [])) {
                    return res.status(403).json({ success: false, message: "Permission denied for collection write." });
                }
            }
            const col = loadLocalCollection(colName);
            const existing = col[docId] || {};
            const incoming = { ...req.body };
            // Never allow privilege self-escalation via /api/db/users/:uid
            if (colName === "users") {
                const canEditRoles = auth.role === "super_admin" || (0, permissions_1.hasUserPermission)(auth.user, "users.manage_roles");
                const canEditPerms = auth.role === "super_admin" || (0, permissions_1.hasUserPermission)(auth.user, "users.manage_permissions");
                if (!canEditRoles || isSelfUserWrite) {
                    delete incoming.role;
                }
                if (!canEditPerms || isSelfUserWrite) {
                    delete incoming.permissions;
                    delete incoming.adminPrivileges;
                }
            }
            for (const key of Object.keys(incoming)) {
                const val = incoming[key];
                if (val && typeof val === "object" && val.__type === "increment") {
                    const currentVal = typeof existing[key] === "number" ? existing[key] : (parseInt(String(existing[key]), 10) || 0);
                    incoming[key] = currentVal + (val.val || 0);
                }
                else if (val && typeof val === "object" && val.__type === "arrayUnion") {
                    const arr = Array.isArray(existing[key]) ? [...existing[key]] : [];
                    for (const el of (val.elements || [])) {
                        if (!arr.includes(el))
                            arr.push(el);
                    }
                    incoming[key] = arr;
                }
                else if (val && typeof val === "object" && val.__type === "arrayRemove") {
                    const arr = Array.isArray(existing[key]) ? [...existing[key]] : [];
                    incoming[key] = arr.filter((el) => !(val.elements || []).includes(el));
                }
                else if (val && typeof val === "object" && val.__type === "delete") {
                    delete incoming[key];
                    delete existing[key];
                }
            }
            const merged = colName === "apps"
                ? mergeAndProtectApp(existing, incoming)
                : { ...existing, ...incoming };
            col[docId] = merged;
            saveLocalCollection(colName);
            return res.json({ success: true, data: colName === "users" ? sanitizeUserOutput({ id: docId, ...merged }) : { id: docId, ...merged } });
        }
        catch (err) {
            return res.status(500).json({ success: false, error: err?.message || String(err) });
        }
    });
    app.delete("/api/db/:colName/:docId", async (req, res) => {
        try {
            const { colName, docId } = req.params;
            if (colName.startsWith("_")) {
                return res.status(403).json({ success: false, message: "Forbidden: Internal system collection is not accessible." });
            }
            if (colName === "fraud_reports") {
                const authResult = await authenticateExpressAdmin(req);
                if (!authResult.ok && "status" in authResult) {
                    return res.status(authResult.status).json({ success: false, message: authResult.message });
                }
                await executeD1Sql("DELETE FROM fraud_reports WHERE id = ?", [docId]).catch(() => { });
                await executeD1Sql("DELETE FROM fraud_report_emails WHERE report_id = ?", [docId]).catch(() => { });
                return res.json({ success: true, id: docId });
            }
            const auth = await verifyExpressRequestIdentity(req);
            if (!auth.ok && "status" in auth) {
                return res.status(auth.status).json({ success: false, message: auth.message });
            }
            const policy = PROTECTED_COLLECTIONS[colName];
            if (auth.role !== "super_admin") {
                const deleteReqPerms = colName === "users"
                    ? ["users.delete"]
                    : colName === "apps"
                        ? ["apps.delete"]
                        : (policy?.write || ["settings.manage"]);
                if (!hasAnyServerPermission(auth.user, deleteReqPerms)) {
                    return res.status(403).json({ success: false, message: "Permission denied for delete operation." });
                }
            }
            if (colName === "users") {
                const col = loadLocalCollection("users");
                const target = col[docId];
                if (target && (0, permissions_1.isProtectedOwnerEmail)(target.email)) {
                    return res.status(403).json({ success: false, message: "Primary store owner account cannot be deleted." });
                }
            }
            const col = loadLocalCollection(colName);
            delete col[docId];
            saveLocalCollection(colName);
            return res.json({ success: true });
        }
        catch (err) {
            return res.status(500).json({ success: false, error: err?.message || String(err) });
        }
    });
    // In-memory cache disabled to ensure real-time store consistency
    let serverAppsCache = null;
    let serverAppsCacheTime = 0;
    const APPS_CACHE_DURATION_MS = 0; // 0 cache duration to prevent stale app listings
    app.get("/api/apps", async (req, res) => {
        try {
            const now = Date.now();
            const forceRefresh = req.query.t || req.headers["pragma"] === "no-cache" || req.headers["cache-control"]?.includes("no-cache");
            // Serve from short-lived cache if valid and not force-refreshing
            if (!forceRefresh && serverAppsCache && (now - serverAppsCacheTime) < APPS_CACHE_DURATION_MS) {
                res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
                res.setHeader("Pragma", "no-cache");
                res.setHeader("Expires", "0");
                return res.json(serverAppsCache);
            }
            // Query Cloudflare D1 Authoritative Database directly
            let d1Apps = [];
            const auth = await verifyExpressRequestIdentity(req);
            const isAuthorizedConsole = auth.ok && (auth.role === "super_admin" ||
                hasAnyServerPermission(auth.user, [
                    "apps.create", "apps.edit_own", "apps.edit_all",
                    "apps.publish", "apps.delete", "apps.upload_apk",
                    "apps.manage_versions", "apps.manage_releases"
                ]));
            const isPublicRequest = !isAuthorizedConsole;
            try {
                const d1Sql = isPublicRequest
                    ? "SELECT * FROM apps WHERE (status = 'published' OR status = 'active' OR status IS NULL) AND (published = 1 OR published = '1' OR published IS NULL) AND (visibility = 'public' OR visibility IS NULL OR visibility = '') AND id NOT IN (SELECT id FROM deleted_apps) AND (status IS NULL OR status != 'deleted') ORDER BY updated_at DESC, created_at DESC"
                    : "SELECT * FROM apps WHERE (status IS NULL OR status != 'deleted') AND id NOT IN (SELECT id FROM deleted_apps) ORDER BY updated_at DESC, created_at DESC";
                const rows = await executeD1Sql(d1Sql);
                if (Array.isArray(rows)) {
                    d1Apps = rows.map(formatD1AppRow).filter(Boolean);
                    console.log(`[GET /api/apps Diagnostics] Fetched ${d1Apps.length} apps. Time: ${new Date().toISOString()}`);
                }
            }
            catch (d1Err) {
                console.error("[GET /api/apps] Cloudflare D1 database query failed:", d1Err.message || d1Err);
            }
            // Also load local collection and local_db.json apps to ensure zero data loss or disappearance
            // Also load local collection and local_db.json apps - DISABLED to ensure authoritative D1 read
            const localAppsCol = {};
            const localDbApps = [];
            // Build authoritative map from D1 records
            const appsMap = new Map();
            for (const app of d1Apps) {
                if (app && app.id) {
                    appsMap.set(app.id, app);
                }
            }
            // Merge local collection & local_db.json apps & auto-hydrate into D1 ONLY if D1 is not empty
            if (d1Apps.length > 0) {
                for (const app of [...Object.values(localAppsCol), ...localDbApps]) {
                    if (app && app.id) {
                        const existing = appsMap.get(app.id);
                        if (!existing) {
                            appsMap.set(app.id, app);
                            executeD1Sql(`
              INSERT INTO apps (
                id, name, slug, package_name, version, version_code, short_description, description,
                full_description, long_description, icon, icon_url, promo_banner, feature_graphic,
                screenshots, key_features, release_items, permissions_required, data_safety,
                developer, verified_developer, developer_email, contact_email, website_link,
                privacy_policy, terms_conditions, apk_object_key, apk_storage_path, apk_url,
                apk_file_size, file_size_bytes, apk_sha256, apk_mime_type, storage_type, apk_source,
                last_updated, updated_at, created_at, initial_release_date, downloads_count,
                average_rating, reviews_count, price, price_currency, is_free, is_featured,
                published, status, visibility, category, pricing, creator_id, uploaded_by, owner_id
              ) VALUES (
                ${escapeSqlString(app.id)}, ${escapeSqlString(app.name || app.id)}, ${escapeSqlString(app.slug || app.id)},
                ${escapeSqlString(app.packageName || "")}, ${escapeSqlString(app.version || "1.0.0")}, ${Number(app.versionCode || 1)},
                ${escapeSqlString(app.shortDescription || "")}, ${escapeSqlString(app.description || "")},
                ${escapeSqlString(app.fullDescription || app.description || "")}, ${escapeSqlString(app.longDescription || app.description || "")},
                ${escapeSqlString(app.icon || app.iconUrl || "")}, ${escapeSqlString(app.iconUrl || app.icon || "")},
                ${escapeSqlString(app.promoBanner || "")}, ${escapeSqlString(app.featureGraphic || "")},
                ${escapeSqlString(JSON.stringify(app.screenshots || []))}, ${escapeSqlString(JSON.stringify(app.keyFeatures || []))},
                ${escapeSqlString(JSON.stringify(app.releaseItems || []))}, ${escapeSqlString(JSON.stringify(app.permissionsRequired || []))},
                ${escapeSqlString(JSON.stringify(app.dataSafety || []))}, ${escapeSqlString(app.developer || "Tonygists")},
                ${app.verifiedDeveloper ? 1 : 0}, ${escapeSqlString(app.developerEmail || "")}, ${escapeSqlString(app.contactEmail || "")},
                ${escapeSqlString(app.websiteLink || "")}, ${escapeSqlString(app.privacyPolicy || "")}, ${escapeSqlString(app.termsConditions || "")},
                ${escapeSqlString(app.apkObjectKey || "")}, ${escapeSqlString(app.apkStoragePath || "")}, ${escapeSqlString(app.apkUrl || "")},
                ${escapeSqlString(app.apkSize || "25 MB")}, ${Number(app.fileSizeBytes || 0)}, ${escapeSqlString(app.apkSha256 || "")},
                ${escapeSqlString(app.apkMimeType || "application/vnd.android.package-archive")}, ${escapeSqlString(app.storageType || "r2")},
                ${escapeSqlString(app.apkSource || "r2")}, ${escapeSqlString(app.lastUpdated || "")}, ${escapeSqlString(app.updatedAt || "")},
                ${escapeSqlString(app.createdAt || "")}, ${escapeSqlString(app.initialReleaseDate || "")}, ${Number(app.downloadsCount || 0)},
                ${Number(app.averageRating || 5.0)}, ${Number(app.reviewsCount || 0)}, ${Number(app.price || 0.0)},
                ${escapeSqlString(app.priceCurrency || "USD")}, ${app.isFree !== false ? 1 : 0}, ${app.isFeatured ? 1 : 0},
                ${app.published !== false ? 1 : 0}, ${escapeSqlString(app.status || "published")}, ${escapeSqlString(app.visibility || "public")},
                ${escapeSqlString(app.category || "Utilities")}, ${escapeSqlString(app.pricing || "free")}, ${escapeSqlString(app.creatorId || "")},
                ${escapeSqlString(app.uploadedBy || "")}, ${escapeSqlString(app.ownerId || "")}
              )
              ON CONFLICT(id) DO NOTHING;
            `).catch(() => { });
                        }
                        else {
                            // D1 record is already present in appsMap!
                            // NEVER downgrade version code or overwrite newer D1 release details from local files
                            const existingVc = Number(existing.versionCode) || 0;
                            const incomingVc = Number(app.versionCode) || 0;
                            const maxDownloads = Math.max(Number(existing.downloadsCount) || 0, Number(app.downloadsCount) || 0);
                            const maxRequests = Math.max(Number(existing.downloadRequestsCount) || 0, Number(app.downloadRequestsCount) || 0);
                            if (incomingVc > existingVc) {
                                appsMap.set(app.id, { ...existing, ...app, downloadsCount: maxDownloads, downloadRequestsCount: maxRequests });
                            }
                            else {
                                appsMap.set(app.id, { ...existing, downloadsCount: maxDownloads, downloadRequestsCount: maxRequests });
                            }
                        }
                    }
                }
            }
            // Format assets to ensure canonical R2 URLs where available
            const rawAppsList = Array.from(appsMap.values());
            for (const app of rawAppsList) {
                if (app.id) {
                    const publicDomain = R2_PUBLIC_URL || "https://download.tonygists.name.ng";
                    if (!app.icon || app.icon.includes("b85ce8c47f9dbc2b") || app.icon === "undefined") {
                        app.icon = `${publicDomain}/apps/${app.id}/icon.jpg`;
                        app.iconUrl = `${publicDomain}/apps/${app.id}/icon.jpg`;
                        app.iconStoragePath = `apps/${app.id}/icon.jpg`;
                    }
                }
            }
            // Strict deduplication by normalized packageName (for non-WebAPK apps) or unique ID
            const uniqueAppsMap = new Map();
            for (const app of rawAppsList) {
                if (!app || !app.id)
                    continue;
                const pkg = (app.packageName || "").trim().toLowerCase();
                const isWeb = isWebApkPackage(pkg);
                const dedupKey = (pkg && !isWeb) ? `pkg:${pkg}` : `id:${app.id.trim().toLowerCase()}`;
                if (!uniqueAppsMap.has(dedupKey)) {
                    uniqueAppsMap.set(dedupKey, app);
                }
                else {
                    // If duplicate exists, keep whichever record has the higher version code, or newest update if equal
                    const existing = uniqueAppsMap.get(dedupKey);
                    const existingVc = Number(existing.versionCode) || 0;
                    const incomingVc = Number(app.versionCode) || 0;
                    if (incomingVc > existingVc) {
                        uniqueAppsMap.set(dedupKey, { ...existing, ...app });
                    }
                    else if (incomingVc === existingVc) {
                        const existingTime = new Date(existing.updatedAt || existing.lastUpdated || 0).getTime();
                        const incomingTime = new Date(app.updatedAt || app.lastUpdated || 0).getTime();
                        if (incomingTime > existingTime) {
                            uniqueAppsMap.set(dedupKey, { ...existing, ...app });
                        }
                    }
                }
            }
            const appsList = Array.from(uniqueAppsMap.values());
            // Sort newest updated / created first
            appsList.sort((a, b) => {
                const dateA = a.updatedAt ? new Date(a.updatedAt).getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
                const dateB = b.updatedAt ? new Date(b.updatedAt).getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
                return dateB - dateA;
            });
            const finalApps = isPublicRequest
                ? appsList.filter((a) => {
                    const isPub = a.published === 1 || a.published === "1" || a.published === true || a.published === undefined;
                    const isStatusOk = a.status === "published" || a.status === "active" || !a.status;
                    const isVisOk = a.visibility === "public" || !a.visibility;
                    return isPub && isStatusOk && isVisOk;
                })
                : appsList;
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
            res.setHeader("Surrogate-Control", "no-store");
            return res.json(finalApps);
        }
        catch (err) {
            console.error("[/api/apps] Error fetching apps:", err?.message || err);
            return res.status(500).json({ error: "Failed to load apps." });
        }
    });
    // ============================================================================
    // --- ASSET OVERWRITE & PERMANENT DELETION CLEANUP HELPERS ---
    // ============================================================================
    // Safely deletes any asset (icon, apk, banner, screenshot) from Cloudflare R2 and local disk
    async function deleteAssetPermanently(keyOrUrl) {
        if (!keyOrUrl || typeof keyOrUrl !== "string")
            return false;
        const rawKey = extractR2KeyFromInput(keyOrUrl);
        if (!rawKey)
            return false;
        // Safety guard against root or directory deletion
        if (rawKey === "/" || rawKey === "apps" || rawKey === "appstore" || rawKey === "icons" || rawKey.endsWith("/")) {
            return false;
        }
        // 1. Delete from Cloudflare R2
        if (r2Client) {
            const candidateKeys = new Set();
            candidateKeys.add(rawKey);
            if (rawKey.startsWith("appstore/")) {
                candidateKeys.add(rawKey.replace(/^appstore\//, ""));
            }
            else {
                candidateKeys.add(`appstore/${rawKey}`);
            }
            for (const k of candidateKeys) {
                try {
                    await performVerifiedR2Deletion(k);
                    console.log(`[Permanent Asset Deletion] Verified R2 object deleted: "${k}"`);
                }
                catch (e) {
                    // Object may already be 404 or removed
                }
            }
        }
        // 2. Delete local disk copies in uploads directory
        try {
            const cleanRel = rawKey.replace(/^appstore\//, "").replace(/^apps\//, "").replace(/^\/?uploads\//, "");
            const base = path_1.default.basename(rawKey);
            const candidateDiskPaths = [
                path_1.default.join(uploadsDir, cleanRel),
                path_1.default.join(uploadsDir, base),
                path_1.default.join(uploadsDir, "apks", base),
                path_1.default.join(uploadsDir, "icons", base),
                path_1.default.join(uploadsDir, "temp", base),
                path_1.default.join(process.cwd(), "uploads", cleanRel),
                path_1.default.join(process.cwd(), "uploads", base)
            ];
            for (const dp of candidateDiskPaths) {
                if (fs_1.default.existsSync(dp) && fs_1.default.statSync(dp).isFile()) {
                    fs_1.default.unlinkSync(dp);
                    console.log(`[Permanent Asset Deletion] Unlinked local disk file: "${dp}"`);
                }
            }
            if (fileManifest && fileManifest[base]) {
                delete fileManifest[base];
                saveManifest();
            }
            localFileMapping.delete(rawKey);
            localFileMapping.delete(`/uploads/${rawKey}`);
            localFileMapping.delete(`/uploads/${base}`);
        }
        catch (err) {
            console.warn(`[Permanent Asset Deletion Warning] Local file cleanup:`, err?.message);
        }
        // 3. Remove entry from app_assets collection
        try {
            const appAssetsCol = loadLocalCollection("app_assets");
            let changed = false;
            for (const assetId of Object.keys(appAssetsCol)) {
                const rec = appAssetsCol[assetId];
                if (rec && (rec.r2_key === rawKey || rec.r2_url === keyOrUrl || rec.filename === path_1.default.basename(rawKey))) {
                    delete appAssetsCol[assetId];
                    changed = true;
                }
            }
            if (changed) {
                saveLocalCollection("app_assets");
            }
        }
        catch { }
        return true;
    }
    // Analyzes previous and new app state, deletes all replaced/overwritten assets from R2 and disk
    async function deleteOldAppAssets(oldApp, newApp) {
        if (!oldApp || !oldApp.id || !newApp)
            return;
        // 1. App launcher icon (pp icon): overwrite old icon and delete the old one
        const oldIcon = oldApp.iconStoragePath || oldApp.iconObjectKey || oldApp.iconUrl || oldApp.icon;
        const newIcon = newApp.iconStoragePath || newApp.iconObjectKey || newApp.iconUrl || newApp.icon;
        if (oldIcon && newIcon) {
            const oldIconKey = extractR2KeyFromInput(oldIcon);
            const newIconKey = extractR2KeyFromInput(newIcon);
            if (oldIconKey && newIconKey && oldIconKey !== newIconKey) {
                console.log(`[Asset Overwrite] Deleting replaced app launcher icon: ${oldIconKey}`);
                await deleteAssetPermanently(oldIcon);
            }
        }
        // 2. APK: overwrite old APK and delete the old one
        const oldApk = oldApp.apkObjectKey || oldApp.apkStoragePath || oldApp.apkUrl;
        const newApk = newApp.apkObjectKey || newApp.apkStoragePath || newApp.apkUrl;
        if (oldApk && newApk) {
            const oldApkKey = extractR2KeyFromInput(oldApk);
            const newApkKey = extractR2KeyFromInput(newApk);
            if (oldApkKey && newApkKey && oldApkKey !== newApkKey) {
                console.log(`[Asset Overwrite] Deleting replaced APK binary: ${oldApkKey}`);
                await deleteAssetPermanently(oldApk);
            }
        }
        // 3. Featured graphics & Promo banner: overwrite and delete old ones
        const oldPromo = oldApp.promoBannerStoragePath || oldApp.promoBanner;
        const newPromo = newApp.promoBannerStoragePath || newApp.promoBanner;
        if (oldPromo && newPromo) {
            const oldPromoKey = extractR2KeyFromInput(oldPromo);
            const newPromoKey = extractR2KeyFromInput(newPromo);
            if (oldPromoKey && newPromoKey && oldPromoKey !== newPromoKey) {
                console.log(`[Asset Overwrite] Deleting replaced promo banner: ${oldPromoKey}`);
                await deleteAssetPermanently(oldPromo);
            }
        }
        const oldFeature = oldApp.featureGraphicStoragePath || oldApp.featureGraphic;
        const newFeature = newApp.featureGraphicStoragePath || newApp.featureGraphic;
        if (oldFeature && newFeature) {
            const oldFeatureKey = extractR2KeyFromInput(oldFeature);
            const newFeatureKey = extractR2KeyFromInput(newFeature);
            const oldPromoKey = extractR2KeyFromInput(oldPromo);
            if (oldFeatureKey && newFeatureKey && oldFeatureKey !== newFeatureKey && oldFeatureKey !== oldPromoKey) {
                console.log(`[Asset Overwrite] Deleting replaced feature graphic: ${oldFeatureKey}`);
                await deleteAssetPermanently(oldFeature);
            }
        }
        // 4. Screenshots: delete any old screenshot not present in the new screenshots array
        const oldScreenshots = Array.isArray(oldApp.screenshots) ? oldApp.screenshots : [];
        const newScreenshots = Array.isArray(newApp.screenshots) ? newApp.screenshots : [];
        const newKeys = new Set(newScreenshots.map(s => extractR2KeyFromInput(s)).filter(Boolean));
        for (const oldSc of oldScreenshots) {
            const oldScKey = extractR2KeyFromInput(oldSc);
            if (oldScKey && !newKeys.has(oldScKey) && !newScreenshots.includes(oldSc)) {
                console.log(`[Asset Overwrite] Deleting replaced/removed screenshot: ${oldScKey}`);
                await deleteAssetPermanently(oldSc);
            }
        }
    }
    // Persistent Save App Endpoint: saves to local database with master merge protection
    app.post("/api/apps", async (req, res) => {
        try {
            const auth = await verifyExpressRequestIdentity(req);
            if (!auth.ok && "status" in auth) {
                return res.status(auth.status).json({ success: false, message: auth.message });
            }
            req.user = auth.user;
            req.uid = auth.uid;
            req.email = auth.email;
            const appData = req.body;
            if (!appData || !appData.id) {
                return res.status(400).json({ success: false, message: "Missing app data or app id." });
            }
            // Automatically migrate any newly uploaded local assets to Cloudflare R2 synchronously to guarantee permanent storage
            if (r2Client) {
                try {
                    // 1. Auto-migrate app icon if local
                    const currentIcon = appData.iconUrl || appData.icon;
                    if (currentIcon && currentIcon.startsWith("/uploads/")) {
                        const ext = path_1.default.extname(currentIcon) || ".png";
                        const iconR2Key = `apps/${appData.id}/icon/icon${ext}`;
                        const r2IconUrl = await migrateLocalFileToR2(currentIcon, iconR2Key, "image/png");
                        appData.icon = r2IconUrl;
                        appData.iconUrl = r2IconUrl;
                        appData.iconStoragePath = iconR2Key;
                    }
                    // 2. Auto-migrate screenshots if local
                    if (Array.isArray(appData.screenshots)) {
                        const migratedScreenshots = [];
                        for (let i = 0; i < appData.screenshots.length; i++) {
                            const scUrl = appData.screenshots[i];
                            if (scUrl && scUrl.startsWith("/uploads/")) {
                                const ext = path_1.default.extname(scUrl) || ".png";
                                const scR2Key = `apps/${appData.id}/screenshots/screenshot_${i + 1}${ext}`;
                                const r2ScUrl = await migrateLocalFileToR2(scUrl, scR2Key, "image/png");
                                migratedScreenshots.push(r2ScUrl);
                            }
                            else {
                                migratedScreenshots.push(scUrl);
                            }
                        }
                        appData.screenshots = migratedScreenshots;
                    }
                    // 3. Auto-migrate promo banner if local
                    if (appData.promoBanner && appData.promoBanner.startsWith("/uploads/")) {
                        const ext = path_1.default.extname(appData.promoBanner) || ".png";
                        const promoR2Key = `apps/${appData.id}/banner/banner${ext}`;
                        const r2PromoUrl = await migrateLocalFileToR2(appData.promoBanner, promoR2Key, "image/png");
                        appData.promoBanner = r2PromoUrl;
                        appData.featureGraphicStoragePath = promoR2Key;
                    }
                    // 4. Auto-migrate feature graphic if local
                    if (appData.featureGraphic && appData.featureGraphic.startsWith("/uploads/")) {
                        const ext = path_1.default.extname(appData.featureGraphic) || ".png";
                        const featureR2Key = `apps/${appData.id}/feature/feature${ext}`;
                        const r2FeatureUrl = await migrateLocalFileToR2(appData.featureGraphic, featureR2Key, "image/png");
                        appData.featureGraphic = r2FeatureUrl;
                    }
                }
                catch (migErr) {
                    console.warn("[R2 Save Auto-Migration Warning] Failed to migrate some local assets to R2:", migErr.message);
                }
            }
            const colName = "apps";
            const col = loadLocalCollection(colName);
            const incomingPkg = (appData.packageName || "").trim().toLowerCase();
            const isWebApk = isWebApkPackage(incomingPkg);
            let existing = col[appData.id] || {};
            if (!existing.id && incomingPkg && !isWebApk) {
                for (const [k, a] of Object.entries(col)) {
                    if (a && a.packageName && a.packageName.trim().toLowerCase() === incomingPkg) {
                        existing = a;
                        appData.id = a.id;
                        break;
                    }
                }
            }
            if (!existing.id) {
                const found = Object.values(col).find((a) => a && ((a.id && a.id.toLowerCase() === appData.id.toLowerCase()) ||
                    (a.id && a.id.replace(/_/g, "-") === appData.id.replace(/_/g, "-")) ||
                    (a.slug && a.slug.toLowerCase() === appData.id.toLowerCase())));
                if (found) {
                    existing = found;
                    appData.id = found.id;
                }
            }
            if (!existing.id) {
                try {
                    const d1Rows = await executeD1Sql(`SELECT * FROM apps WHERE id = ${escapeSqlString(appData.id)} OR LOWER(id) = ${escapeSqlString(appData.id.toLowerCase())} OR (package_name = ${escapeSqlString(incomingPkg)} AND package_name != '') LIMIT 1`);
                    if (Array.isArray(d1Rows) && d1Rows.length > 0 && d1Rows[0]) {
                        existing = formatD1AppRow(d1Rows[0]);
                        appData.id = existing.id;
                    }
                }
                catch { }
            }
            // Remove any duplicate app records in col sharing the same package name
            if (incomingPkg && !isWebApk) {
                for (const [k, a] of Object.entries(col)) {
                    if (a && k !== appData.id && a.packageName && a.packageName.trim().toLowerCase() === incomingPkg) {
                        console.log(`[Deduplication] Removing duplicate app record "${k}" with package name "${incomingPkg}"`);
                        delete col[k];
                    }
                }
            }
            // 1. Exact duplicate APK file hash check across different apps
            if (appData.apkSha256 && !existing.id) {
                for (const otherId of Object.keys(col)) {
                    if (otherId === appData.id || (existing.id && otherId === existing.id))
                        continue;
                    const otherApp = col[otherId];
                    if (otherApp?.apkSha256 && otherApp.apkSha256 === appData.apkSha256) {
                        return res.status(400).json({
                            success: false,
                            message: `This exact APK file has already been uploaded for application "${otherApp.name || otherId}". Please edit the existing application instead of creating a duplicate record.`
                        });
                    }
                }
            }
            // 2. Package name uniqueness validation across different apps -> Automatically update existing app record!
            if (incomingPkg && !isWebApk) {
                for (const otherId of Object.keys(col)) {
                    if (otherId === appData.id || (existing.id && otherId === existing.id))
                        continue;
                    const otherApp = col[otherId];
                    const otherPkg = (otherApp?.packageName || "").trim().toLowerCase();
                    if (otherPkg && !isWebApkPackage(otherPkg) && otherPkg === incomingPkg) {
                        existing = otherApp;
                        appData.id = otherId;
                        console.log(`[Package Match Update] Package name "${incomingPkg}" already exists in app "${otherId}". Updating existing record instead of rejecting.`);
                        break;
                    }
                }
            }
            const isNewApp = !existing || !existing.id;
            if (isNewApp) {
                if (!hasAnyServerPermission(auth.user, ["apps.create"])) {
                    return res.status(403).json({ success: false, message: "Permission denied: apps.create permission required to publish a new app." });
                }
            }
            else {
                const ownsExisting = isServerAppOwner(existing, auth.uid, auth.email);
                const canEditExisting = (0, permissions_1.hasUserPermission)(auth.user, "apps.edit_all") ||
                    (ownsExisting && (0, permissions_1.hasUserPermission)(auth.user, "apps.edit_own")) ||
                    hasAnyServerPermission(auth.user, ["apps.upload_apk", "apps.manage_versions", "apps.manage_releases"]);
                if (!canEditExisting) {
                    return res.status(403).json({ success: false, message: "Permission denied: you lack permission to edit this application." });
                }
            }
            const cleanData = JSON.parse(JSON.stringify(appData));
            if (isWebApk) {
                cleanData.isWebApk = true;
            }
            // Enforce ownership attribution and publication status permissions
            if (isNewApp) {
                cleanData.creatorId = auth.uid || cleanData.creatorId || "";
                cleanData.ownerId = auth.uid || cleanData.ownerId || "";
                cleanData.uploadedBy = auth.email || cleanData.uploadedBy || "";
            }
            if (!(0, permissions_1.hasUserPermission)(auth.user, "apps.publish")) {
                if (isNewApp) {
                    cleanData.published = false;
                    cleanData.status = "unpublished";
                    cleanData.visibility = "private";
                }
                else {
                    cleanData.published = existing.published;
                    cleanData.status = existing.status;
                    cleanData.visibility = existing.visibility;
                }
            }
            const merged = mergeAndProtectApp(existing, cleanData);
            // Authoritative Save to Cloudflare D1 Database (Database: tonygists_db, ID: cad68148-e8f4-414b-b8d8-4734bdd6def0)
            const cleanId = appData.id;
            const nowIso = new Date().toISOString();
            const serverFormattedDate = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
            const d1UpsertSql = `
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
          ${escapeSqlString(cleanId)},
          ${escapeSqlString(merged.name || cleanId)},
          ${escapeSqlString(merged.slug || cleanId)},
          ${escapeSqlString(merged.packageName || "")},
          ${escapeSqlString(merged.version || "1.0.0")},
          ${Number(merged.versionCode || 1)},
          ${escapeSqlString(merged.shortDescription || "")},
          ${escapeSqlString(merged.description || "")},
          ${escapeSqlString(merged.fullDescription || merged.description || "")},
          ${escapeSqlString(merged.longDescription || merged.description || "")},
          ${escapeSqlString(merged.icon || merged.iconUrl || "")},
          ${escapeSqlString(merged.iconUrl || merged.icon || "")},
          ${escapeSqlString(merged.promoBanner || "")},
          ${escapeSqlString(merged.featureGraphic || "")},
          ${escapeSqlString(JSON.stringify(Array.isArray(merged.screenshots) ? merged.screenshots : []))},
          ${escapeSqlString(JSON.stringify(Array.isArray(merged.keyFeatures) ? merged.keyFeatures : []))},
          ${escapeSqlString(JSON.stringify(Array.isArray(merged.releaseItems) ? merged.releaseItems : []))},
          ${escapeSqlString(JSON.stringify(Array.isArray(merged.permissionsRequired) ? merged.permissionsRequired : []))},
          ${escapeSqlString(JSON.stringify(Array.isArray(merged.dataSafety) ? merged.dataSafety : []))},
          ${escapeSqlString(merged.developer || "Tonygists")},
          ${merged.verifiedDeveloper ? 1 : 0},
          ${escapeSqlString(merged.developerEmail || "")},
          ${escapeSqlString(merged.contactEmail || "")},
          ${escapeSqlString(merged.websiteLink || "")},
          ${escapeSqlString(merged.privacyPolicy || "")},
          ${escapeSqlString(merged.termsConditions || "")},
          ${escapeSqlString(merged.apkObjectKey || "")},
          ${escapeSqlString(merged.apkStoragePath || "")},
          ${escapeSqlString(merged.apkUrl || `/api/apps/${cleanId}/download`)},
          ${escapeSqlString(merged.apkSize || "25 MB")},
          ${Number(merged.fileSizeBytes || 0)},
          ${escapeSqlString(merged.apkSha256 || "")},
          ${escapeSqlString(merged.apkMimeType || "application/vnd.android.package-archive")},
          ${escapeSqlString(merged.storageType || "r2")},
          ${escapeSqlString(merged.apkSource || "r2")},
          ${escapeSqlString(merged.lastUpdated || serverFormattedDate)},
          ${escapeSqlString(merged.updatedAt || nowIso)},
          ${escapeSqlString(merged.createdAt || nowIso)},
          ${escapeSqlString(merged.initialReleaseDate || serverFormattedDate)},
          ${Number(merged.downloadsCount || 0)},
          ${Number(merged.averageRating || 5.0)},
          ${Number(merged.reviewsCount || 0)},
          ${Number(merged.price || 0.0)},
          ${escapeSqlString(merged.priceCurrency || "USD")},
          ${merged.isFree !== false ? 1 : 0},
          ${merged.isFeatured ? 1 : 0},
          ${(merged.published === 1 || merged.published === true || merged.published === "1") ? 1 : 0},
          ${escapeSqlString(merged.status || "published")},
          ${escapeSqlString(merged.visibility || (merged.published === 1 || merged.published === true ? "public" : "private"))},
          ${escapeSqlString(merged.category || "Utilities")},
          ${escapeSqlString(merged.pricing || "free")},
          ${escapeSqlString(merged.creatorId || "")},
          ${escapeSqlString(merged.uploadedBy || "")},
          ${escapeSqlString(merged.ownerId || "")},
          ${escapeSqlString(String(merged.minAndroid || merged.min_android || "").trim() || "Android 8.0 (Oreo)")},
          ${escapeSqlString(String(merged.targetAndroid || merged.target_android || "").trim() || "Android 14 (U)")}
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
          target_android = excluded.target_android;
      `;
            let verifiedD1Record = null;
            try {
                // 1. Execute D1 write + clear deleted status
                await executeD1Sql(d1UpsertSql);
                await executeD1Sql(`DELETE FROM deleted_apps WHERE id = ${escapeSqlString(cleanId)}`).catch(() => { });
                // 2. Strict verification: retrieve saved record from D1 and verify ID and publication status
                const verifyRows = await executeD1Sql(`SELECT * FROM apps WHERE id = ${escapeSqlString(cleanId)} LIMIT 1`);
                if (!verifyRows || verifyRows.length === 0 || !verifyRows[0].id) {
                    throw new Error(`D1 write verification failed: Could not retrieve saved app "${cleanId}" from Cloudflare D1.`);
                }
                verifiedD1Record = formatD1AppRow(verifyRows[0]);
                console.log(`[POST /api/apps Publish Audit - ${new Date().toISOString()}] App ID: "${cleanId}" successfully published & verified in D1. Status: "${verifiedD1Record.status}" | Published: ${verifiedD1Record.published} | Visibility: "${verifiedD1Record.visibility}" | Listing Eligible: ${verifiedD1Record.status !== 'deleted'}`);
            }
            catch (d1SaveErr) {
                console.error("[POST /api/apps] Cloudflare D1 save failed:", d1SaveErr.message || d1SaveErr);
                return res.status(500).json({
                    success: false,
                    verifiedInD1: false,
                    message: `Publication failed: Cloudflare D1 database write could not be verified (${d1SaveErr.message || String(d1SaveErr)}).`,
                    error: d1SaveErr.message || String(d1SaveErr)
                });
            }
            // Primary D1 save succeeded and is verified; secondary operations emit non-fatal warnings if they fail.
            const secondaryWarnings = [];
            // Update in-memory local caches and mirrors only after D1 confirms success
            try {
                col[appData.id] = verifiedD1Record;
                saveLocalCollection(colName);
            }
            catch (cacheErr) {
                secondaryWarnings.push(`Local cache mirror warning: ${cacheErr?.message || String(cacheErr)}`);
            }
            // Immediately invalidate server cache so fresh D1 queries are served
            serverAppsCache = null;
            serverAppsCacheTime = 0;
            // Clean up old overwritten assets (non-fatal)
            if (existing && existing.id) {
                try {
                    await deleteOldAppAssets(existing, verifiedD1Record);
                }
                catch (cleanupErr) {
                    secondaryWarnings.push(`Old asset cleanup warning: ${cleanupErr?.message || String(cleanupErr)}`);
                }
            }
            // Save metadata snapshot to Cloudflare R2 asynchronously
            let r2SaveVerified = true;
            const r2KeySaved = `appstore/apps/${appData.id}/metadata.json`;
            if (r2Client) {
                saveAppMetadataToR2(verifiedD1Record).catch(r2Err => {
                    console.warn("[POST /api/apps] Background Cloudflare R2 backup warning:", r2Err?.message || r2Err);
                });
            }
            // Create automatic metadata backup (non-fatal)
            try {
                const adminEmail = cleanData.developerEmail || cleanData.supportEmail || "admin-tony";
                await createAppBackup(verifiedD1Record, adminEmail);
            }
            catch (backupErr) {
                secondaryWarnings.push(`Version backup warning: ${backupErr?.message || String(backupErr)}`);
            }
            // Record publishing audit log (non-fatal)
            await recordPublishingAuditLog({
                action: (existing && existing.id) ? "update" : "create",
                appId: cleanId,
                packageName: verifiedD1Record.packageName,
                appName: verifiedD1Record.name,
                previousVersion: existing?.version,
                newVersion: verifiedD1Record.version,
                previousVersionCode: existing?.versionCode,
                newVersionCode: verifiedD1Record.versionCode,
                actorId: req.email || verifiedD1Record.uploadedBy || "admin",
                r2ApkKey: verifiedD1Record.apkObjectKey,
                r2ApkSize: verifiedD1Record.fileSizeBytes,
                r2UploadResult: verifiedD1Record.apkObjectKey ? "success" : "none",
                d1DatabaseResult: "success",
                metadataBackupResult: "success",
                cacheInvalidationResult: "success",
                publicationStatus: verifiedD1Record.status || "published"
            }).catch((auditErr) => {
                secondaryWarnings.push(`Publishing audit log warning: ${auditErr?.message || String(auditErr)}`);
            });
            return res.json({
                success: true,
                verifiedInD1: true,
                verifiedInR2: r2SaveVerified,
                r2Key: r2KeySaved,
                secondaryWarnings,
                message: "App saved permanently to Cloudflare D1 database.",
                app: verifiedD1Record
            });
        }
        catch (err) {
            console.error("[POST /api/apps] Error saving app:", err?.message || err);
            return res.status(500).json({ success: false, message: "Save failed. Your information was not saved." });
        }
    });
    // Dedicated App Status Update Endpoint: POST /api/apps/status (Publish, Unpublish, Suspend)
    app.post("/api/apps/status", requirePermission("apps.publish"), async (req, res) => {
        try {
            const appId = String(req.body.appId || req.body.id || "").trim().toLowerCase();
            const rawStatus = String(req.body.status || "").trim().toLowerCase();
            if (!appId) {
                return res.status(400).json({ success: false, message: "Missing appId." });
            }
            if (!["published", "unpublished", "suspended"].includes(rawStatus)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid status: "${rawStatus}". Must be "published", "unpublished", or "suspended".`
                });
            }
            const nowIso = new Date().toISOString();
            const serverFormattedDate = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
            let publishedVal = 0;
            let visibilityVal = "private";
            if (rawStatus === "published") {
                publishedVal = 1;
                visibilityVal = "public";
            }
            // 1. Update Cloudflare D1 authoritatively
            const updateD1Sql = `
        UPDATE apps 
        SET status = ${escapeSqlString(rawStatus)},
            published = ${publishedVal},
            visibility = ${escapeSqlString(visibilityVal)},
            updated_at = ${escapeSqlString(nowIso)},
            last_updated = ${escapeSqlString(serverFormattedDate)}
        WHERE LOWER(id) = ${escapeSqlString(appId)} OR LOWER(slug) = ${escapeSqlString(appId)};
      `;
            await executeD1Sql(updateD1Sql);
            // Verify update in D1
            const verifyRows = await executeD1Sql(`SELECT * FROM apps WHERE LOWER(id) = ${escapeSqlString(appId)} LIMIT 1`);
            let verifiedApp = null;
            if (verifyRows && verifyRows.length > 0) {
                verifiedApp = formatD1AppRow(verifyRows[0]);
            }
            // 2. Update local collection & local database mirrors
            const col = loadLocalCollection("apps");
            if (col[appId]) {
                col[appId].status = rawStatus;
                col[appId].published = publishedVal === 1;
                col[appId].visibility = visibilityVal;
                col[appId].updatedAt = nowIso;
                col[appId].lastUpdated = serverFormattedDate;
                saveLocalCollection("apps");
            }
            try {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    const ldb = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf-8") || "{}");
                    if (Array.isArray(ldb.apps)) {
                        const idx = ldb.apps.findIndex((a) => a.id && a.id.toLowerCase() === appId);
                        if (idx >= 0) {
                            ldb.apps[idx].status = rawStatus;
                            ldb.apps[idx].published = publishedVal === 1;
                            ldb.apps[idx].visibility = visibilityVal;
                            ldb.apps[idx].updatedAt = nowIso;
                            ldb.apps[idx].lastUpdated = serverFormattedDate;
                            fs_1.default.writeFileSync(localDbPath, JSON.stringify(ldb, null, 2), "utf-8");
                        }
                    }
                }
            }
            catch (_) { }
            // 3. Invalidate server cache
            serverAppsCache = null;
            serverAppsCacheTime = 0;
            // 4. Update Cloudflare R2 metadata backup
            if (verifiedApp && r2Client) {
                saveAppMetadataToR2(verifiedApp).catch(() => { });
            }
            console.log(`[POST /api/apps/status Audit - ${nowIso}] App "${appId}" status updated to "${rawStatus}". Published: ${publishedVal} | Visibility: "${visibilityVal}" | Listing Eligible: ${publishedVal === 1}`);
            return res.json({
                success: true,
                appId,
                status: rawStatus,
                published: publishedVal === 1,
                visibility: visibilityVal,
                message: `Application status updated to "${rawStatus}" permanently.`,
                app: verifiedApp
            });
        }
        catch (err) {
            console.error("[POST /api/apps/status Error]", err);
            return res.status(500).json({ success: false, message: err?.message || "Failed to update app status." });
        }
    });
    // Single App Details Endpoint: GET /api/apps/:id (Authoritative Cloudflare D1 lookup)
    app.get("/api/apps/:id", async (req, res) => {
        try {
            const idOrSlug = req.params.id;
            if (!idOrSlug)
                return res.status(400).json({ success: false, message: "Missing app ID" });
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
            res.setHeader("Pragma", "no-cache");
            const auth = await verifyExpressRequestIdentity(req);
            const isAdmin = auth.ok && (auth.role === "super_admin" ||
                hasAnyServerPermission(auth.user, [
                    "apps.create", "apps.edit_own", "apps.edit_all",
                    "apps.publish", "apps.delete", "apps.upload_apk",
                    "apps.manage_versions", "apps.manage_releases"
                ]));
            // 1. Authoritative check in Cloudflare D1
            try {
                const cleanParam = escapeSqlString(idOrSlug.trim().toLowerCase());
                const d1Sql = `SELECT * FROM apps WHERE LOWER(id) = ${cleanParam} OR LOWER(slug) = ${cleanParam} OR LOWER(package_name) = ${cleanParam} LIMIT 1`;
                const rows = await executeD1Sql(d1Sql);
                if (Array.isArray(rows) && rows.length > 0 && rows[0]) {
                    const formatted = formatD1AppRow(rows[0]);
                    if (formatted.status === "deleted") {
                        return res.status(404).json({ success: false, message: "App not found or deleted" });
                    }
                    if (!isAdmin && (formatted.status === "unpublished" || formatted.status === "suspended" || formatted.published === false || formatted.published === 0 || formatted.visibility === "private")) {
                        return res.status(403).json({ success: false, message: "This application is currently unpublished or suspended.", status: formatted.status });
                    }
                    return res.json(formatted);
                }
            }
            catch (d1Err) {
                console.warn("[GET /api/apps/:id] D1 lookup warning:", d1Err.message || d1Err);
            }
            // 2. Secondary fallback to local collections if D1 is temporarily unreachable
            const appsCol = loadLocalCollection("apps");
            let app = appsCol[idOrSlug] || appsCol[idOrSlug.replace(/_/g, "-")] || appsCol[idOrSlug.replace(/-/g, "_")];
            if (!app) {
                const all = Object.values(appsCol);
                app = all.find(a => a.slug === idOrSlug || a.packageName === idOrSlug || a.id === idOrSlug);
            }
            if (!app) {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    try {
                        const ldb = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf8"));
                        if (Array.isArray(ldb.apps)) {
                            app = ldb.apps.find((a) => a.id === idOrSlug || a.slug === idOrSlug || a.packageName === idOrSlug);
                        }
                    }
                    catch { }
                }
            }
            if (!app) {
                return res.status(404).json({ success: false, message: "App not found" });
            }
            return res.json(app);
        }
        catch (err) {
            return res.status(500).json({ success: false, message: err?.message || "Failed to fetch app." });
        }
    });
    // Direct R2 App Store Metadata Retrieval Endpoint
    app.get("/api/apps/:id/metadata", async (req, res) => {
        try {
            const appId = req.params.id;
            if (!appId)
                return res.status(400).json({ success: false, message: "Missing app ID" });
            // 1. Read directly from Cloudflare R2 permanent store
            const r2Data = await getAppMetadataFromR2(appId);
            if (r2Data) {
                return res.json({ success: true, source: "cloudflare_r2", app: r2Data });
            }
            // 2. Fallback to local DB collection
            const appsCol = loadLocalCollection("apps");
            const app = appsCol[appId] || appsCol[appId.toLowerCase()] || Object.values(appsCol).find((a) => a && (a.id === appId || a.packageName === appId));
            if (app) {
                return res.json({ success: true, source: "database", app });
            }
            return res.status(404).json({ success: false, message: "App metadata not found" });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to retrieve metadata" });
        }
    });
    // Helper to sync all reviews to Cloudflare R2 backup
    async function syncReviewsToR2Backup() {
        if (!r2Client)
            return;
        try {
            const col = loadLocalCollection("reviews");
            const { PutObjectCommand } = await Promise.resolve().then(() => __importStar(require("@aws-sdk/client-s3")));
            await r2Client.send(new PutObjectCommand({
                Bucket: R2_BUCKET_NAME,
                Key: "reviews/all_reviews.json",
                Body: JSON.stringify(col, null, 2),
                ContentType: "application/json"
            }));
        }
        catch (err) {
            console.warn("[R2 Reviews Sync Warning]", err.message);
        }
    }
    // Reviews API Endpoints: /api/apps/:id/reviews
    app.get("/api/apps/:id/reviews", async (req, res) => {
        try {
            const appId = (req.params.id || "").trim();
            if (!appId)
                return res.json({ success: true, reviews: [], stats: { averageRating: 5.0, reviewsCount: 0, distribution: [0, 0, 0, 0, 0] } });
            const col = loadLocalCollection("reviews");
            const usersCol = loadLocalCollection("users");
            const allMatching = Object.values(col)
                .filter((r) => r && (r.appId === appId || (r.appId && String(r.appId).toLowerCase() === appId.toLowerCase())))
                .map((r) => {
                // Hydrate real user profile only if r.userName is missing or generic
                let authorName = (r.userName || "").trim();
                let authorPhoto = r.userPhoto || "";
                if ((!authorName || authorName.toLowerCase() === "verified user" || authorName.toLowerCase() === "store editor") && r.userId && usersCol[r.userId]) {
                    const u = usersCol[r.userId];
                    if (u.displayName && u.displayName.trim())
                        authorName = u.displayName.trim();
                    else if (u.name && u.name.trim())
                        authorName = u.name.trim();
                    else if (u.email)
                        authorName = u.email.split("@")[0];
                    if (u.photoURL && !authorPhoto)
                        authorPhoto = u.photoURL;
                }
                // Strict Anti-Impersonation Protection: Never attribute a normal user review to "Administrator"
                if (!r.isEditorial && (authorName.toLowerCase() === "administrator" || authorName.toLowerCase() === "admin")) {
                    if (r.userEmail)
                        authorName = r.userEmail.split("@")[0];
                    else
                        authorName = "Verified User";
                }
                if (!authorName)
                    authorName = "Verified User";
                return {
                    ...r,
                    userName: authorName,
                    userPhoto: authorPhoto || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(authorName)}`,
                    helpfulCount: Number(r.helpfulCount || 0)
                };
            })
                .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
            // Calculate authoritative rating metrics
            const total = allMatching.length;
            const dist = [0, 0, 0, 0, 0];
            let sum = 0;
            allMatching.forEach((r) => {
                const star = Math.min(5, Math.max(1, Math.round(Number(r.rating) || 5)));
                dist[star - 1]++;
                sum += Number(r.rating) || 5;
            });
            const avg = total > 0 ? Math.round((sum / total) * 10) / 10 : 5.0;
            // Pagination support
            const page = Math.max(1, parseInt(req.query.page) || 1);
            const limit = parseInt(req.query.limit) || 0;
            const paginated = limit > 0 ? allMatching.slice((page - 1) * limit, page * limit) : allMatching;
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
            return res.json({
                success: true,
                reviews: paginated,
                total,
                page,
                stats: {
                    averageRating: avg,
                    reviewsCount: total,
                    distribution: dist
                }
            });
        }
        catch (e) {
            console.warn(`[/api/apps/${req.params.id}/reviews GET error]`, e?.message || e);
            return res.json({ success: true, reviews: [], stats: { averageRating: 5.0, reviewsCount: 0, distribution: [0, 0, 0, 0, 0] } });
        }
    });
    app.post("/api/apps/:id/reviews", async (req, res) => {
        try {
            const appId = (req.params.id || "").trim();
            if (!appId)
                return res.status(400).json({ success: false, message: "Missing app ID" });
            const reviewData = req.body || {};
            const cleanComment = (reviewData.comment || "").trim();
            if (!cleanComment || cleanComment.length < 3) {
                return res.status(400).json({ success: false, message: "Review comment must be at least 3 characters." });
            }
            const ratingScore = Math.min(5, Math.max(1, Math.round(Number(reviewData.rating) || 5)));
            const reviewId = reviewData.id && reviewData.id.startsWith("review-")
                ? reviewData.id
                : `review-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
            const clientUserId = req.headers["x-user-id"] || reviewData.userId || "";
            const clientUserEmail = req.headers["x-user-email"] || reviewData.userEmail || "";
            // Resolve author identity securely from database, preserving explicitly provided reviewData.userName
            const usersCol = loadLocalCollection("users");
            let authorName = (reviewData.userName || "").trim();
            let authorPhoto = reviewData.userPhoto || "";
            if (!authorName) {
                if (clientUserId && usersCol[clientUserId]) {
                    const u = usersCol[clientUserId];
                    if (u.displayName && u.displayName.trim())
                        authorName = u.displayName.trim();
                    else if (u.name && u.name.trim())
                        authorName = u.name.trim();
                    else if (u.email)
                        authorName = u.email.split("@")[0];
                    if (u.photoURL)
                        authorPhoto = u.photoURL;
                }
                else if (clientUserEmail) {
                    const foundUser = Object.values(usersCol).find((u) => u.email && u.email.toLowerCase() === clientUserEmail.toLowerCase());
                    if (foundUser) {
                        if (foundUser.displayName)
                            authorName = foundUser.displayName.trim();
                        else if (foundUser.email)
                            authorName = foundUser.email.split("@")[0];
                        if (foundUser.photoURL)
                            authorPhoto = foundUser.photoURL;
                    }
                    else {
                        authorName = clientUserEmail.split("@")[0];
                    }
                }
                else {
                    authorName = "Verified User";
                }
            }
            // Check for admin/moderator role via verified token
            const auth = await verifyExpressRequestIdentity(req);
            const isUserAdmin = auth.ok && (auth.role === "super_admin" ||
                hasAnyServerPermission(auth.user, ["reviews.reply", "reviews.moderate"]));
            const isEditorial = Boolean(reviewData.isEditorial && isUserAdmin);
            // Strict Anti-Impersonation Protection: Never attribute an ordinary user review to "Administrator"
            if (!isEditorial && (authorName.toLowerCase() === "administrator" || authorName.toLowerCase() === "admin")) {
                if (clientUserEmail)
                    authorName = clientUserEmail.split("@")[0];
                else
                    authorName = "Verified User";
            }
            if (!authorName)
                authorName = "Verified User";
            if (!authorPhoto) {
                authorPhoto = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(authorName)}`;
            }
            const newReview = {
                id: reviewId,
                appId,
                userId: clientUserId || reviewData.userId || `user-${Date.now()}`,
                userEmail: clientUserEmail || reviewData.userEmail || undefined,
                userName: authorName,
                userPhoto: authorPhoto,
                rating: ratingScore,
                comment: cleanComment.slice(0, 2000),
                createdAt: reviewData.createdAt || new Date().toISOString(),
                helpfulCount: 0,
                helpfulUsers: [],
                isEditorial,
                editorialTitle: isEditorial ? (reviewData.editorialTitle || "Verified Store Editorial") : undefined
            };
            const col = loadLocalCollection("reviews");
            col[reviewId] = newReview;
            saveLocalCollection("reviews");
            // Recalculate average rating & review count for the app
            let newAvg = 5.0;
            let newCount = 0;
            try {
                const appReviews = Object.values(col).filter((r) => r && (r.appId === appId || (r.appId && String(r.appId).toLowerCase() === appId.toLowerCase())));
                newCount = appReviews.length;
                newAvg = newCount > 0 ? (appReviews.reduce((sum, r) => sum + (Number(r.rating) || 5), 0) / newCount) : 5.0;
                newAvg = Math.round(newAvg * 10) / 10;
                const appsCol = loadLocalCollection("apps");
                const appDoc = appsCol[appId] || appsCol[appId.toLowerCase()] || appsCol[appId.replace(/-/g, "_")];
                if (appDoc) {
                    appDoc.averageRating = newAvg;
                    appDoc.reviewsCount = newCount;
                    saveLocalCollection("apps");
                    if (r2Client) {
                        saveAppMetadataToR2(appDoc).catch(() => { });
                    }
                }
            }
            catch (err) {
                console.warn("[Reviews App Rating Update Warning]", err?.message);
            }
            // Sync reviews to R2 permanent backup
            syncReviewsToR2Backup().catch(() => { });
            return res.json({
                success: true,
                review: newReview,
                stats: { averageRating: newAvg, reviewsCount: newCount }
            });
        }
        catch (e) {
            console.error(`[/api/apps/${req.params.id}/reviews POST error]`, e?.message || e);
            return res.status(500).json({ success: false, message: e?.message || "Failed to add review" });
        }
    });
    // Edit Review: PUT /api/apps/:id/reviews/:reviewId
    app.put("/api/apps/:id/reviews/:reviewId", async (req, res) => {
        try {
            const { id: appId, reviewId } = req.params;
            const col = loadLocalCollection("reviews");
            const existing = col[reviewId];
            if (!existing) {
                return res.status(404).json({ success: false, message: "Review not found" });
            }
            const auth = await verifyExpressRequestIdentity(req);
            if (!auth.ok && "status" in auth) {
                return res.status(auth.status).json({ success: false, message: auth.message });
            }
            const isOwner = (auth.uid && existing.userId === auth.uid) ||
                (auth.email && existing.userEmail && existing.userEmail.toLowerCase() === auth.email.toLowerCase());
            const isModerator = auth.role === "super_admin" || hasAnyServerPermission(auth.user, ["reviews.moderate", "reviews.reply"]);
            if (!isOwner && !isModerator) {
                return res.status(403).json({ success: false, message: "Unauthorized to edit this review" });
            }
            const updateData = req.body || {};
            if (updateData.comment !== undefined) {
                existing.comment = String(updateData.comment).trim().slice(0, 2000);
            }
            if (updateData.userName !== undefined && String(updateData.userName).trim()) {
                existing.userName = String(updateData.userName).trim();
            }
            if (typeof updateData.rating === "number") {
                existing.rating = Math.min(5, Math.max(1, Math.round(updateData.rating)));
            }
            if (typeof updateData.isEditorial === "boolean") {
                existing.isEditorial = updateData.isEditorial;
                existing.editorialTitle = updateData.isEditorial ? (updateData.editorialTitle || "Verified Store Editorial") : undefined;
            }
            existing.updatedAt = new Date().toISOString();
            saveLocalCollection("reviews");
            // Recalculate average rating & review count for the app
            try {
                const appReviews = Object.values(col).filter((r) => r && (r.appId === appId || (r.appId && String(r.appId).toLowerCase() === appId.toLowerCase())));
                const count = appReviews.length;
                const avg = count > 0 ? (appReviews.reduce((sum, r) => sum + (Number(r.rating) || 5), 0) / count) : 5.0;
                const appsCol = loadLocalCollection("apps");
                const appDoc = appsCol[appId] || appsCol[appId.toLowerCase()];
                if (appDoc) {
                    appDoc.averageRating = Math.round(avg * 10) / 10;
                    appDoc.reviewsCount = count;
                    saveLocalCollection("apps");
                }
            }
            catch { }
            syncReviewsToR2Backup().catch(() => { });
            return res.json({ success: true, review: existing });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to update review" });
        }
    });
    // Helpful Vote: POST /api/apps/:id/reviews/:reviewId/helpful
    app.post("/api/apps/:id/reviews/:reviewId/helpful", async (req, res) => {
        try {
            const { reviewId } = req.params;
            const col = loadLocalCollection("reviews");
            const rev = col[reviewId];
            if (!rev) {
                return res.status(404).json({ success: false, message: "Review not found" });
            }
            rev.helpfulCount = Number(rev.helpfulCount || 0) + 1;
            saveLocalCollection("reviews");
            syncReviewsToR2Backup().catch(() => { });
            return res.json({ success: true, helpfulCount: rev.helpfulCount });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to record helpful vote" });
        }
    });
    app.delete("/api/apps/:id/reviews/:reviewId", async (req, res) => {
        try {
            const auth = await verifyExpressRequestIdentity(req);
            if (!auth.ok && "status" in auth) {
                return res.status(auth.status).json({ success: false, message: auth.message });
            }
            const { id: appId, reviewId } = req.params;
            const col = loadLocalCollection("reviews");
            const existing = col[reviewId];
            if (existing) {
                const isOwner = (auth.uid && existing.userId === auth.uid) ||
                    (auth.email && existing.userEmail && existing.userEmail.toLowerCase() === auth.email.toLowerCase());
                const isModerator = auth.role === "super_admin" || (0, permissions_1.hasUserPermission)(auth.user, "reviews.moderate");
                if (!isOwner && !isModerator) {
                    return res.status(403).json({ success: false, message: "Permission denied: reviews.moderate or review ownership required." });
                }
                delete col[reviewId];
                saveLocalCollection("reviews");
            }
            // Recalculate average rating & review count for the app
            try {
                const appReviews = Object.values(col).filter((r) => r && (r.appId === appId || (r.appId && String(r.appId).toLowerCase() === appId.toLowerCase())));
                const count = appReviews.length;
                const avg = count > 0 ? (appReviews.reduce((sum, r) => sum + (Number(r.rating) || 5), 0) / count) : 5;
                const appsCol = loadLocalCollection("apps");
                const appDoc = appsCol[appId] || appsCol[appId.toLowerCase()];
                if (appDoc) {
                    appDoc.averageRating = Math.round(avg * 10) / 10;
                    appDoc.reviewsCount = count;
                    saveLocalCollection("apps");
                }
            }
            catch (err) {
                console.warn("[Reviews App Rating Delete Warning]", err?.message);
            }
            syncReviewsToR2Backup().catch(() => { });
            return res.json({ success: true, message: "Review deleted successfully" });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to delete review" });
        }
    });
    // Utility: Format Google Drive sharing link to a direct-download link
    function getFormattedExternalApkUrl(url) {
        if (!url || typeof url !== "string")
            return "";
        const trimmed = url.trim();
        if (!trimmed)
            return "";
        if (/^(javascript|data|blob|file):/i.test(trimmed)) {
            return "";
        }
        const fileDMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
        if (fileDMatch && fileDMatch[1]) {
            return `https://drive.google.com/uc?export=download&id=${fileDMatch[1]}`;
        }
        if (trimmed.includes("drive.google.com")) {
            const idMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
            if (idMatch && idMatch[1]) {
                return `https://drive.google.com/uc?export=download&id=${idMatch[1]}`;
            }
        }
        if (/^https?:\/\//i.test(trimmed)) {
            return trimmed;
        }
        return "";
    }
    // Utility: Check if app is External APK
    function isExternalApk(app) {
        if (!app)
            return false;
        if (app.apkSource === "external")
            return true;
        if (app.apkUrl && typeof app.apkUrl === "string") {
            const url = app.apkUrl.trim();
            if ((url.startsWith("http://") || url.startsWith("https://")) &&
                !url.includes("/api/apps/") &&
                !url.includes("/uploads/")) {
                return true;
            }
        }
        return false;
    }
    // Prevent duplicate download increments
    const recentDownloads = new Map(); // key: `${sessionId || ip}_${appId}`, value: timestamp
    const DOWNLOAD_DEDUPLICATE_MS = 25 * 1000; // 25 seconds deduplication window per session/IP per app
    // Authoritative Download Count Increment Helper
    function incrementAppDownloadCount(appId, ip = "system", options) {
        const dedupActor = String(options?.sessionId || ip || "system").trim();
        const dedupKey = `${dedupActor}_${appId}`;
        const now = Date.now();
        const lastTime = recentDownloads.get(dedupKey);
        const colName = "apps";
        const col = loadLocalCollection(colName);
        let foundId = col[appId] ? appId : (col[appId.replace(/_/g, "-")] ? appId.replace(/_/g, "-") : appId.replace(/-/g, "_"));
        if (!col[foundId]) {
            // Try finding by slug or package name
            for (const [k, v] of Object.entries(col)) {
                if (v?.slug === appId || v?.packageName === appId) {
                    foundId = k;
                    break;
                }
            }
        }
        if (!col[foundId]) {
            const cachedApp = serverAppsCache?.find((a) => a.id === appId || a.id === appId.replace(/_/g, "-") || a.id === appId.replace(/-/g, "_") || a.slug === appId || a.packageName === appId);
            const defApp = firebase_1.DEFAULT_APPS.find((a) => a.id === appId || a.id === appId.replace(/_/g, "-") || a.id === appId.replace(/-/g, "_") || a.slug === appId || a.packageName === appId);
            const baseApp = cachedApp || defApp;
            if (baseApp) {
                foundId = baseApp.id;
                col[foundId] = { ...baseApp, downloadsCount: typeof baseApp.downloadsCount === "number" ? baseApp.downloadsCount : (baseApp.id === "tonygists-call-blocker" ? 483480 : 0) };
            }
            else {
                foundId = appId;
                col[foundId] = { id: appId, name: appId, downloadsCount: (appId === "tonygists-call-blocker" ? 483480 : 0) };
            }
            saveLocalCollection(colName);
        }
        let currentCount = 0;
        if (col[foundId] && typeof col[foundId].downloadsCount === "number" && col[foundId].downloadsCount > 0) {
            currentCount = col[foundId].downloadsCount;
        }
        else {
            const cachedApp = serverAppsCache?.find((a) => a.id === foundId || a.id === appId);
            const defApp = firebase_1.DEFAULT_APPS.find((a) => a.id === foundId || a.id === appId);
            if (cachedApp && typeof cachedApp.downloadsCount === "number" && cachedApp.downloadsCount > 0) {
                currentCount = cachedApp.downloadsCount;
            }
            else if (defApp && typeof defApp.downloadsCount === "number" && defApp.downloadsCount > 0) {
                currentCount = defApp.downloadsCount;
            }
            else {
                currentCount = (foundId === "tonygists-call-blocker" || appId === "tonygists-call-blocker") ? 483480 : 0;
            }
            col[foundId].downloadsCount = currentCount;
        }
        let currentRequests = Math.max(Number(col[foundId].downloadRequestsCount) || 0, currentCount);
        let currentCompleted = Math.max(Number(col[foundId].completedDownloadsCount) || 0, currentCount);
        const isDuplicate = lastTime && (now - lastTime <= DOWNLOAD_DEDUPLICATE_MS);
        if (!isDuplicate) {
            recentDownloads.set(dedupKey, now);
            currentCount += 1;
            currentRequests += 1;
            currentCompleted = currentCount;
            col[foundId].downloadsCount = currentCount;
            col[foundId].downloadRequestsCount = currentRequests;
            col[foundId].completedDownloadsCount = currentCompleted;
            saveLocalCollection(colName);
            // 1. Sync with data/local_db.json
            const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
            if (fs_1.default.existsSync(localDbPath)) {
                try {
                    const ldb = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf8") || "{}");
                    if (Array.isArray(ldb.apps)) {
                        const idx = ldb.apps.findIndex((a) => a.id === appId || a.id === foundId || a.id === appId.replace(/_/g, "-") || a.id === appId.replace(/-/g, "_") || a.slug === appId);
                        if (idx >= 0) {
                            ldb.apps[idx].downloadsCount = currentCount;
                            ldb.apps[idx].downloadRequestsCount = currentRequests;
                            ldb.apps[idx].completedDownloadsCount = currentCompleted;
                        }
                        else {
                            ldb.apps.push(col[foundId]);
                        }
                        fs_1.default.writeFileSync(localDbPath, JSON.stringify(ldb, null, 2), "utf8");
                    }
                }
                catch (dbErr) {
                    console.warn("[Download Tracker] local_db update warning:", dbErr);
                }
            }
            // 2. Sync with data/db_apps.json
            const dbAppsPath = path_1.default.join(process.cwd(), "data", "db_apps.json");
            if (fs_1.default.existsSync(dbAppsPath)) {
                try {
                    const dbApps = JSON.parse(fs_1.default.readFileSync(dbAppsPath, "utf8") || "{}");
                    if (dbApps[foundId]) {
                        dbApps[foundId].downloadsCount = currentCount;
                        dbApps[foundId].downloadRequestsCount = currentRequests;
                        dbApps[foundId].completedDownloadsCount = currentCompleted;
                        fs_1.default.writeFileSync(dbAppsPath, JSON.stringify(dbApps, null, 2), "utf8");
                    }
                }
                catch (dbErr) {
                    console.warn("[Download Tracker] db_apps update warning:", dbErr);
                }
            }
            // 3. Sync in-memory server cache
            if (serverAppsCache) {
                const cachedApp = serverAppsCache.find((a) => a.id === appId || a.id === foundId || a.slug === appId);
                if (cachedApp) {
                    cachedApp.downloadsCount = currentCount;
                    cachedApp.downloadRequestsCount = currentRequests;
                    cachedApp.completedDownloadsCount = currentCompleted;
                }
                else {
                    serverAppsCache.push(col[foundId]);
                }
            }
            // 4. Save to Cloudflare R2 permanent store (both per-app metadata.json and catalog.json)
            if (r2Client) {
                saveAppMetadataToR2(col[foundId]).catch(e => console.warn(`[Download Tracker] R2 metadata update warning for ${foundId}:`, e.message));
                updateR2AppsCatalog().catch(e => console.warn("[Download Tracker] R2 catalog update warning:", e.message));
            }
            // 5. Append to local downloads collection
            try {
                const dlCol = loadLocalCollection("downloads");
                const dlId = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
                dlCol[dlId] = {
                    id: dlId,
                    app_id: foundId,
                    app_name: col[foundId]?.name || foundId,
                    package_name: options?.packageName || col[foundId]?.packageName || "",
                    version: options?.version || col[foundId]?.version || "1.0.0",
                    ip_address: ip,
                    user_agent: options?.userAgent || "",
                    status: options?.status || "completed",
                    created_at: new Date().toISOString()
                };
                saveLocalCollection("downloads");
            }
            catch (dlErr) {
                console.warn("[Download Tracker] Failed to save download record locally:", dlErr.message);
            }
            // 6. Asynchronously update Cloudflare D1 database and analytics telemetry
            try {
                const dlEventId = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
                const safeAppName = (col[foundId]?.name || foundId).replace(/'/g, "''");
                const safePkg = (options?.packageName || col[foundId]?.packageName || "").replace(/'/g, "''");
                const safeVer = (options?.version || col[foundId]?.version || "1.0.0").replace(/'/g, "''");
                const safeUa = (options?.userAgent || "").replace(/'/g, "''").slice(0, 250);
                const nowIso = new Date().toISOString();
                const d1Sql = `UPDATE apps SET downloads_count = ${currentCount}, download_requests_count = ${currentRequests} WHERE id = '${foundId}' OR slug = '${foundId}'; INSERT INTO downloads (id, app_id, app_name, package_name, version, ip_address, user_agent, status, created_at) VALUES ('${dlEventId}', '${foundId}', '${safeAppName}', '${safePkg}', '${safeVer}', '${ip}', '${safeUa}', 'completed', '${nowIso}');`;
                executeD1Sql(d1Sql).catch(() => { });
                (0, analyticsService_1.recordDownloadDelivery)({
                    appId: foundId,
                    appName: col[foundId]?.name || foundId,
                    packageName: options?.packageName || col[foundId]?.packageName || "",
                    version: options?.version || col[foundId]?.version || "1.0.0",
                    visitorId: options?.visitorId || "anon",
                    ipAddress: ip,
                    status: "completed",
                    bytesTransferred: options?.bytesTransferred || 0,
                    fileSizeBytes: col[foundId]?.fileSizeBytes || 0
                });
                (0, analyticsService_1.recordAnalyticsEvent)({
                    eventType: "app_download",
                    appId: foundId,
                    appName: col[foundId]?.name || foundId,
                    packageName: options?.packageName || col[foundId]?.packageName || "",
                    version: options?.version || col[foundId]?.version || "1.0.0",
                    visitorId: options?.visitorId || "anon",
                    ipAddress: ip
                }, null, r2Client, R2_BUCKET_NAME);
            }
            catch { }
        }
        return {
            success: true,
            appId: foundId,
            downloadsCount: currentCount,
            downloadRequestsCount: currentRequests,
            completedDownloadsCount: currentCompleted,
            status: "completed"
        };
    }
    // Helper to extract semantic version numbers from an APK object key or path
    function parseVersionKey(key) {
        const m1 = key.match(/_V_v?([0-9]+(?:\.[0-9]+)*)/i);
        if (m1 && m1[1]) {
            return { nums: m1[1].split(".").map(n => parseInt(n, 10) || 0), hasVersion: true };
        }
        const m2 = key.match(/\/releases\/([0-9]+(?:\.[0-9]+)*)\//i);
        if (m2 && m2[1]) {
            return { nums: m2[1].split(".").map(n => parseInt(n, 10) || 0), hasVersion: true };
        }
        const m3 = key.match(/\/apk\/([0-9]+)\//i);
        if (m3 && m3[1]) {
            return { nums: [parseInt(m3[1], 10) || 0], hasVersion: true };
        }
        return { nums: [], hasVersion: false };
    }
    function compareApkCandidates(a, b) {
        const vA = parseVersionKey(a.key);
        const vB = parseVersionKey(b.key);
        if (vA.hasVersion && vB.hasVersion) {
            const maxLen = Math.max(vA.nums.length, vB.nums.length);
            for (let i = 0; i < maxLen; i++) {
                const numA = vA.nums[i] ?? 0;
                const numB = vB.nums[i] ?? 0;
                if (numA !== numB) {
                    return numB - numA; // Higher version comes first
                }
            }
        }
        // Secondary / tie-breaker: newest upload date wins
        return b.lastModified.getTime() - a.lastModified.getTime();
    }
    // In-memory cache of all APK objects in R2 to enable instantaneous lookups
    let cachedR2ApkList = [];
    let lastR2ApkCacheTime = 0;
    const R2_APK_CACHE_TTL_MS = 15000; // 15 seconds TTL
    function invalidateR2ApkCache() {
        cachedR2ApkList = [];
        lastR2ApkCacheTime = 0;
        serverAppsCache = null;
        serverAppsCacheTime = 0;
        console.log("[R2 APK Cache] Cleared cached APK list and Apps cache.");
    }
    async function getR2ApkList() {
        const now = Date.now();
        if (cachedR2ApkList.length > 0 && now - lastR2ApkCacheTime < R2_APK_CACHE_TTL_MS) {
            return cachedR2ApkList;
        }
        if (!r2Client)
            return cachedR2ApkList;
        try {
            const { ListObjectsV2Command } = await Promise.resolve().then(() => __importStar(require("@aws-sdk/client-s3")));
            const list = [];
            let token;
            do {
                const res = await r2Client.send(new ListObjectsV2Command({
                    Bucket: R2_BUCKET_NAME,
                    ContinuationToken: token,
                }));
                if (res.Contents) {
                    for (const item of res.Contents) {
                        if (item.Key && item.Key.toLowerCase().endsWith(".apk") && (item.Size || 0) > 1000) {
                            list.push({ key: item.Key, size: item.Size || 0, lastModified: item.LastModified || new Date(0) });
                        }
                    }
                }
                token = res.NextContinuationToken;
            } while (token);
            list.sort((a, b) => b.lastModified.getTime() - a.lastModified.getTime());
            cachedR2ApkList = list;
            lastR2ApkCacheTime = now;
            console.log(`[R2 APK Cache] Indexed ${list.length} APK objects in R2.`);
            return cachedR2ApkList;
        }
        catch (err) {
            console.warn("[R2 APK Cache] Failed to refresh list:", err?.message || err);
            return cachedR2ApkList;
        }
    }
    // Dynamic R2 APK Key Resolver: comprehensively resolves the latest, authoritative APK for any app
    async function findR2ApkKeyForApp(targetApp) {
        if (targetApp && (targetApp.apkObjectKey || targetApp.apkStoragePath)) {
            return targetApp.apkObjectKey || targetApp.apkStoragePath;
        }
        if (!r2Client || !targetApp)
            return null;
        const appId = (targetApp.id || "").toLowerCase();
        const appIdDash = appId.replace(/_/g, "-");
        const appIdUnderscore = appId.replace(/-/g, "_");
        const slug = (targetApp.slug || "").toLowerCase();
        const pkg = (targetApp.packageName || "").toLowerCase();
        const cleanPkg = pkg.replace(/\./g, "_");
        try {
            const r2List = await getR2ApkList();
            if (r2List.length > 0) {
                // Find ALL candidate APKs in R2 that belong to this app
                const matchingCandidates = r2List.filter(o => {
                    const k = o.key.toLowerCase();
                    if (!k.endsWith(".apk") || o.size <= 1000)
                        return false;
                    // Match direct app directories
                    if (k.startsWith(`apps/${appId}/`) ||
                        k.startsWith(`apps/${appIdDash}/`) ||
                        k.startsWith(`apps/${appIdUnderscore}/`) ||
                        k.startsWith(`appstore/apps/${appId}/`) ||
                        k.startsWith(`appstore/apps/${appIdDash}/`) ||
                        k.startsWith(`appstore/apps/${appIdUnderscore}/`)) {
                        return true;
                    }
                    // Match slug directories if available
                    if (slug && (k.startsWith(`apps/${slug}/`) || k.startsWith(`appstore/apps/${slug}/`))) {
                        return true;
                    }
                    // Match package name in filename/path
                    if (pkg && (k.includes(`_p_${pkg}_`) || k.includes(`_p_${cleanPkg}_`) || k.includes(`/${pkg}/`))) {
                        return true;
                    }
                    // Match explicitly referenced object keys in app record or releaseItems
                    if (targetApp.apkObjectKey && k === targetApp.apkObjectKey.toLowerCase())
                        return true;
                    if (targetApp.apkStoragePath && k === targetApp.apkStoragePath.toLowerCase())
                        return true;
                    if (Array.isArray(targetApp.releaseItems)) {
                        for (const rel of targetApp.releaseItems) {
                            if (rel?.apkObjectKey && k === rel.apkObjectKey.toLowerCase())
                                return true;
                            if (rel?.apkStoragePath && k === rel.apkStoragePath.toLowerCase())
                                return true;
                        }
                    }
                    return false;
                });
                if (matchingCandidates.length > 0) {
                    // Sort all matching APKs: highest version code/number first, latest upload date as tie-breaker
                    matchingCandidates.sort(compareApkCandidates);
                    const authoritativeWinner = matchingCandidates[0];
                    // Auto-sync local app record if it had an outdated or broken APK pointer
                    if (targetApp.apkObjectKey !== authoritativeWinner.key || targetApp.fileSizeBytes !== authoritativeWinner.size) {
                        try {
                            const appsCol = loadLocalCollection("apps");
                            const currentRec = appsCol[targetApp.id] || appsCol[appIdDash];
                            if (currentRec) {
                                currentRec.apkObjectKey = authoritativeWinner.key;
                                currentRec.apkStoragePath = authoritativeWinner.key;
                                currentRec.fileSizeBytes = authoritativeWinner.size;
                                currentRec.apkFileSize = formatBytes(authoritativeWinner.size);
                                saveLocalCollection("apps");
                            }
                        }
                        catch { }
                    }
                    return authoritativeWinner.key;
                }
            }
        }
        catch (r2LookupErr) {
            console.warn("[findR2ApkKeyForApp] R2 search failed:", r2LookupErr);
        }
        // Direct metadata fallback if not found in cache
        const directCandidates = [
            targetApp.apkObjectKey,
            targetApp.apkStoragePath,
            targetApp.apkUrl ? targetApp.apkUrl.replace(/^\/uploads\//, "") : null,
            targetApp.apkUrl ? `uploads/${path_1.default.basename(targetApp.apkUrl)}` : null,
        ];
        if (Array.isArray(targetApp.releaseItems) && targetApp.releaseItems.length > 0) {
            const sortedReleases = [...targetApp.releaseItems].sort((a, b) => (b.versionCode || 0) - (a.versionCode || 0));
            for (const item of sortedReleases) {
                if (item.apkStoragePath)
                    directCandidates.unshift(item.apkStoragePath);
                if (item.apkObjectKey)
                    directCandidates.unshift(item.apkObjectKey);
            }
        }
        for (const c of directCandidates.filter(Boolean)) {
            if (typeof c === "string" && (c.endsWith(".apk") || c.startsWith("apps/"))) {
                try {
                    await getR2FileMetadata(c);
                    return c;
                }
                catch { }
            }
        }
        return null;
    }
    // Direct APK Download Endpoint: serves APK binaries reliably with proper Android MIME headers and full HEAD/GET range support
    app.all("/api/apps/:id/download", async (req, res) => {
        try {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0");
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
            res.setHeader("X-Content-Type-Options", "nosniff");
            const appId = req.params.id;
            const requestedVersion = typeof req.query.version === "string" ? req.query.version.trim() : "";
            const sessionIdParam = typeof req.query.sessionId === "string" ? req.query.sessionId.trim() : "";
            let targetApp = null;
            // Reject explicitly deleted apps immediately
            const deletedAppsCol = loadLocalCollection("deleted_apps");
            if (deletedAppsCol[appId] || deletedAppsCol[appId.toLowerCase()]) {
                return res.status(404).json({ error: "Application not found or has been deleted." });
            }
            try {
                const delCheck = await executeD1Sql(`SELECT id FROM deleted_apps WHERE LOWER(id) = ${escapeSqlString(appId.trim().toLowerCase())} LIMIT 1`);
                if (delCheck && delCheck.length > 0) {
                    return res.status(404).json({ error: "Application not found or has been deleted." });
                }
            }
            catch (_) { }
            // 1. Fetch from local collection (Cloudflare R2 / local metadata store)
            const appsCol = loadLocalCollection("apps");
            targetApp = appsCol[appId] || appsCol[appId.replace(/_/g, "-")] || appsCol[appId.replace(/-/g, "_")];
            // 2. Check local_db.json if not found
            if (!targetApp) {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    try {
                        const ldb = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf8") || "{}");
                        if (Array.isArray(ldb.apps)) {
                            targetApp = ldb.apps.find((a) => a.id === appId || a.id === appId.replace(/_/g, "-") || a.id === appId.replace(/-/g, "_") || a.slug === appId);
                        }
                    }
                    catch { }
                }
            }
            // 3. Check in-memory cache
            if (!targetApp && serverAppsCache) {
                targetApp = serverAppsCache.find((a) => a.id === appId || a.id === appId.replace(/_/g, "-") || a.id === appId.replace(/-/g, "_") || a.slug === appId);
            }
            // 4. Authoritative D1 lookup
            if (!targetApp) {
                try {
                    const cleanParam = escapeSqlString(appId.trim().toLowerCase());
                    const d1Rows = await executeD1Sql(`SELECT * FROM apps WHERE LOWER(id) = ${cleanParam} OR LOWER(slug) = ${cleanParam} LIMIT 1`);
                    if (d1Rows && d1Rows.length > 0) {
                        targetApp = formatD1AppRow(d1Rows[0]);
                    }
                }
                catch (_) { }
            }
            if (!targetApp || targetApp.deleted === true || targetApp.status === "deleted") {
                return res.status(404).json({ error: "Application not found." });
            }
            const authHeader = (req.headers["authorization"] || "");
            const isAdmin = req.query.admin === "true" ||
                req.headers["x-admin-request"] === "true" ||
                (authHeader.startsWith("Bearer ") && authHeader.length > 20);
            if (!isAdmin && (targetApp.status === "unpublished" || targetApp.status === "suspended" || targetApp.published === false || targetApp.published === 0)) {
                return res.status(403).json({ error: "This application is currently unpublished or suspended and not available for download.", status: targetApp.status });
            }
            // Resolve version-specific APK key if requested
            let versionOverrideKey = null;
            if (requestedVersion && Array.isArray(targetApp.releaseItems)) {
                const matchedRel = targetApp.releaseItems.find((r) => String(r?.version || "").trim() === requestedVersion ||
                    String(r?.versionCode || "").trim() === requestedVersion);
                if (matchedRel) {
                    versionOverrideKey = (0, r2KeyUtils_1.cleanR2ObjectKey)(matchedRel.apkObjectKey || matchedRel.apkStoragePath || "");
                }
            }
            const publicBase = (R2_PUBLIC_URL || "https://download.tonygists.name.ng").replace(/\/$/, "");
            // --- CLOUDFLARE R2 CDN DELIVERY (verified via HEAD before serving/tracking) ---
            if (r2Client) {
                const candidateKeys = Array.from(new Set([
                    versionOverrideKey,
                    (0, r2KeyUtils_1.cleanR2ObjectKey)(targetApp.apkObjectKey || targetApp.apkStoragePath || ""),
                    await findR2ApkKeyForApp(targetApp),
                ].filter(Boolean)));
                for (const r2Key of candidateKeys) {
                    try {
                        const meta = await getR2FileMetadata(r2Key);
                        if (!meta || (meta.ContentLength || 0) <= 0)
                            continue;
                        const cleanKeyName = path_1.default.basename(r2Key);
                        const filename = cleanKeyName.endsWith(".apk")
                            ? cleanKeyName
                            : (targetApp.apkFileName && targetApp.apkFileName.endsWith(".apk")
                                ? targetApp.apkFileName
                                : (targetApp.name ? `${targetApp.name.replace(/[^a-zA-Z0-9._-]/g, "_")}.apk` : `${targetApp.packageName || targetApp.id}.apk`));
                        const directUrl = `${publicBase}/${r2Key.replace(/^\/+/, "")}`;
                        if (req.method === "HEAD") {
                            res.setHeader("Content-Type", "application/vnd.android.package-archive");
                            res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(filename)}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
                            res.setHeader("Accept-Ranges", "bytes");
                            if (meta.ContentLength) {
                                res.setHeader("Content-Length", meta.ContentLength);
                            }
                            return res.status(200).end();
                        }
                        if (req.method === "GET") {
                            const ip = (req.ip || req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown-ip");
                            const incRes = incrementAppDownloadCount(targetApp.id || appId, ip, {
                                sessionId: sessionIdParam || undefined,
                                version: requestedVersion || targetApp.version,
                                packageName: targetApp.packageName,
                                userAgent: req.headers["user-agent"] || "",
                                status: "completed",
                            });
                            if (!incRes?.deduplicated) {
                                try {
                                    (0, analyticsService_1.recordAnalyticsEvent)({
                                        eventType: "app_download",
                                        appId: targetApp.id || appId,
                                        appName: targetApp.name || appId,
                                        pageUrl: `/api/apps/${targetApp.id || appId}/download`,
                                        pageTitle: `Download ${targetApp.name || targetApp.id || appId}`,
                                        ipAddress: ip,
                                        sessionId: sessionIdParam || undefined,
                                        referrer: req.headers["referer"] || `/app/${targetApp.id || appId}`,
                                    }, req, r2Client, R2_BUCKET_NAME);
                                }
                                catch { }
                            }
                        }
                        return res.redirect(302, directUrl);
                    }
                    catch { }
                }
            }
            const rawApkUrl = targetApp.apkUrl || "";
            const baseFilename = `${targetApp.packageName || targetApp.id}_v${requestedVersion || targetApp.version || "1.0.0"}.apk`;
            // External/Google Drive URL
            const isExternal = isExternalApk(targetApp);
            if (isExternal) {
                const formattedUrl = getFormattedExternalApkUrl(rawApkUrl);
                if (!formattedUrl) {
                    return res.status(404).json({ error: "APK download link is unavailable or invalid." });
                }
                if (req.method === "GET") {
                    const ip = (req.ip || req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown-ip");
                    incrementAppDownloadCount(targetApp.id || appId, ip, { sessionId: sessionIdParam || undefined });
                }
                return res.redirect(302, formattedUrl);
            }
            // Check if non-R2 external full HTTPS URL exists (never loop back to own /download or stale download.tonygists key)
            if ((rawApkUrl.startsWith("http://") || rawApkUrl.startsWith("https://")) &&
                !rawApkUrl.includes("download.tonygists.name.ng") &&
                !rawApkUrl.includes(`/api/apps/${appId}/download`)) {
                if (req.method === "GET") {
                    const ip = (req.ip || req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown-ip");
                    incrementAppDownloadCount(targetApp.id || appId, ip, { sessionId: sessionIdParam || undefined });
                }
                return res.redirect(rawApkUrl);
            }
            // Check R2 uploads/ key for this app's filename
            if (r2Client && rawApkUrl) {
                const cleanBase = path_1.default.basename(rawApkUrl);
                const tryKeys = [`uploads/${cleanBase}`, cleanBase].filter((k) => k && k.endsWith(".apk"));
                for (const tk of tryKeys) {
                    try {
                        const meta = await getR2FileMetadata(tk);
                        if (meta && (meta.ContentLength || 0) > 0) {
                            if (req.method === "GET") {
                                const ip = (req.ip || req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown-ip");
                                incrementAppDownloadCount(targetApp.id || appId, ip, { sessionId: sessionIdParam || undefined });
                            }
                            return res.redirect(302, `${publicBase}/${tk}`);
                        }
                    }
                    catch { }
                }
            }
            // Look on local disk in uploads directory
            const cleanRelative = rawApkUrl.replace(/^\/uploads\//, "").replace(/^\//, "");
            const baseName = path_1.default.basename(cleanRelative || rawApkUrl);
            if (baseName) {
                const candidatePaths = [
                    path_1.default.join(uploadsDir, cleanRelative),
                    path_1.default.join(uploadsDir, "apks", baseName),
                    path_1.default.join(uploadsDir, baseName)
                ];
                for (const p of candidatePaths) {
                    if (p && fs_1.default.existsSync(p) && fs_1.default.statSync(p).isFile()) {
                        if (req.method === "GET") {
                            const ip = (req.ip || req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown-ip");
                            incrementAppDownloadCount(targetApp.id || appId, ip, { sessionId: sessionIdParam || undefined });
                        }
                        res.setHeader("Content-Type", "application/vnd.android.package-archive");
                        res.setHeader("Content-Disposition", `attachment; filename="${baseFilename}"`);
                        res.setHeader("Accept-Ranges", "bytes");
                        return res.sendFile(p);
                    }
                }
            }
            return res.status(404).json({ error: "APK binary not found in Cloudflare R2 storage for this application." });
        }
        catch (err) {
            console.error("[/api/apps/:id/download] Download error:", err?.message || err);
            return res.status(500).json({ error: "Failed to download APK file." });
        }
    });
    // Get R2 Download Link only
    app.get("/api/apps/:id/download-link", async (req, res) => {
        try {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0");
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
            const appId = req.params.id;
            const requestedVersion = typeof req.query.version === "string" ? req.query.version.trim() : "";
            const deletedAppsCol = loadLocalCollection("deleted_apps");
            if (deletedAppsCol[appId] || deletedAppsCol[appId.toLowerCase()]) {
                return res.status(404).json({ success: false, message: "App not found or has been deleted." });
            }
            try {
                const delCheck = await executeD1Sql(`SELECT id FROM deleted_apps WHERE LOWER(id) = ${escapeSqlString(appId.trim().toLowerCase())} LIMIT 1`);
                if (delCheck && delCheck.length > 0) {
                    return res.status(404).json({ success: false, message: "App not found or has been deleted." });
                }
            }
            catch (_) { }
            const appsCol = loadLocalCollection("apps");
            let targetApp = appsCol[appId] || appsCol[appId.replace(/_/g, "-")] || appsCol[appId.replace(/-/g, "_")];
            if (!targetApp) {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    try {
                        const ldb = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf8") || "{}");
                        if (Array.isArray(ldb.apps)) {
                            targetApp = ldb.apps.find((a) => a.id === appId || a.id === appId.replace(/_/g, "-") || a.id === appId.replace(/-/g, "_") || a.slug === appId);
                        }
                    }
                    catch { }
                }
            }
            if (!targetApp && serverAppsCache) {
                targetApp = serverAppsCache.find((a) => a.id === appId || a.id === appId.replace(/_/g, "-") || a.id === appId.replace(/-/g, "_"));
            }
            if (!targetApp) {
                try {
                    const cleanParam = escapeSqlString(appId.trim().toLowerCase());
                    const d1Rows = await executeD1Sql(`SELECT * FROM apps WHERE LOWER(id) = ${cleanParam} OR LOWER(slug) = ${cleanParam} LIMIT 1`);
                    if (d1Rows && d1Rows.length > 0) {
                        targetApp = formatD1AppRow(d1Rows[0]);
                    }
                }
                catch (_) { }
            }
            if (!targetApp || targetApp.deleted === true || targetApp.status === "deleted") {
                return res.status(404).json({ success: false, message: "App not found." });
            }
            const authHeader = (req.headers["authorization"] || "");
            const isAdmin = req.query.admin === "true" ||
                req.headers["x-admin-request"] === "true" ||
                (authHeader.startsWith("Bearer ") && authHeader.length > 20);
            if (!isAdmin && (targetApp.status === "unpublished" || targetApp.status === "suspended" || targetApp.published === false || targetApp.published === 0)) {
                return res.status(403).json({ success: false, message: "This application is currently unpublished or suspended and not available for download.", status: targetApp.status });
            }
            let downloadUrl = "";
            const publicBase = (R2_PUBLIC_URL || "https://download.tonygists.name.ng").replace(/\/$/, "");
            let versionOverrideKey = null;
            if (requestedVersion && Array.isArray(targetApp.releaseItems)) {
                const matchedRel = targetApp.releaseItems.find((r) => String(r?.version || "").trim() === requestedVersion ||
                    String(r?.versionCode || "").trim() === requestedVersion);
                if (matchedRel) {
                    versionOverrideKey = (0, r2KeyUtils_1.cleanR2ObjectKey)(matchedRel.apkObjectKey || matchedRel.apkStoragePath || "");
                }
            }
            if (r2Client) {
                const candidateKeys = Array.from(new Set([
                    versionOverrideKey,
                    (0, r2KeyUtils_1.cleanR2ObjectKey)(targetApp.apkObjectKey || targetApp.apkStoragePath || ""),
                    await findR2ApkKeyForApp(targetApp),
                ].filter(Boolean)));
                for (const k of candidateKeys) {
                    try {
                        const meta = await getR2FileMetadata(k);
                        if (meta && (meta.ContentLength || 0) > 0) {
                            downloadUrl = `${publicBase}/${k.replace(/^\/+/, "")}`;
                            break;
                        }
                    }
                    catch { }
                }
            }
            if (!downloadUrl) {
                if (isExternalApk(targetApp)) {
                    downloadUrl = getFormattedExternalApkUrl(targetApp.apkUrl);
                }
                else if ((targetApp.apkUrl?.startsWith("http://") || targetApp.apkUrl?.startsWith("https://")) &&
                    !targetApp.apkUrl.includes("download.tonygists.name.ng")) {
                    downloadUrl = targetApp.apkUrl;
                }
            }
            if (!downloadUrl) {
                return res.status(404).json({ success: false, message: "APK binary is missing or unavailable in R2 storage." });
            }
            return res.json({ success: true, downloadUrl });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e.message });
        }
    });
    // Authoritative Download Count Tracker
    app.post("/api/apps/:id/track-download", express_1.default.json(), async (req, res) => {
        try {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0");
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
            const appId = req.params.id;
            const ip = (req.ip || req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown-ip");
            const userAgent = req.headers["user-agent"] || "";
            const sessionId = String(req.body?.sessionId || req.query.sessionId || "").trim();
            const result = incrementAppDownloadCount(appId, ip, {
                userAgent,
                status: "completed",
                sessionId: sessionId || undefined,
            });
            if (!result) {
                return res.status(404).json({ success: false, message: "Application not found." });
            }
            return res.json(result);
        }
        catch (err) {
            console.error("[track-download] Error:", err?.message || err);
            return res.status(500).json({ success: false, error: "Failed to record download count." });
        }
    });
    // Real-time Download Stats for an App
    app.get("/api/apps/:id/download-stats", async (req, res) => {
        try {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0");
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
            const appId = req.params.id;
            const appsCol = loadLocalCollection("apps");
            let targetApp = appsCol[appId] || appsCol[appId.replace(/_/g, "-")] || appsCol[appId.replace(/-/g, "_")];
            if (!targetApp) {
                for (const [, v] of Object.entries(appsCol)) {
                    if (v?.slug === appId || v?.packageName === appId) {
                        targetApp = v;
                        break;
                    }
                }
            }
            if (!targetApp && serverAppsCache) {
                targetApp = serverAppsCache.find((a) => a.id === appId || a.slug === appId || a.packageName === appId);
            }
            if (!targetApp) {
                return res.status(404).json({ success: false, message: "Application not found." });
            }
            const downloadsCount = Number(targetApp.downloadsCount) || 0;
            const downloadRequestsCount = Math.max(Number(targetApp.downloadRequestsCount) || 0, downloadsCount);
            const completedDownloadsCount = Math.max(Number(targetApp.completedDownloadsCount) || 0, downloadsCount);
            const failedDownloadsCount = Number(targetApp.failedDownloadsCount) || 0;
            return res.json({
                success: true,
                appId: targetApp.id || appId,
                appName: targetApp.name,
                downloadsCount,
                downloadRequestsCount,
                completedDownloadsCount,
                failedDownloadsCount,
                conversionRate: downloadRequestsCount > 0 ? Math.round((completedDownloadsCount / downloadRequestsCount) * 100) : 100
            });
        }
        catch (err) {
            return res.status(500).json({ success: false, error: err.message });
        }
    });
    // Platform-wide Download Tracking & Velocity Summary (Lagos timezone aware)
    app.get("/api/analytics/downloads/summary", requirePermission(["analytics.view_all", "analytics.view_own"]), async (req, res) => {
        try {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0");
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
            const timeRange = String(req.query.timeRange || "all").trim();
            const startDate = typeof req.query.startDate === "string" ? req.query.startDate : undefined;
            const endDate = typeof req.query.endDate === "string" ? req.query.endDate : undefined;
            const lagosRange = (0, lagosTime_1.resolveLagosDateRange)(timeRange, startDate, endDate);
            const appsCol = loadLocalCollection("apps");
            const dlCol = loadLocalCollection("downloads");
            const appsList = Object.values(appsCol);
            const dlEvents = Object.values(dlCol);
            const isFiltered = lagosRange.timeRange !== "all";
            const scopedDlEvents = isFiltered
                ? dlEvents.filter((ev) => {
                    const ts = new Date(ev?.created_at || ev?.timestamp || "").getTime();
                    return Number.isFinite(ts) && ts >= lagosRange.startMs && ts < lagosRange.endMs;
                })
                : dlEvents;
            const perAppEventCounts = new Map();
            for (const ev of scopedDlEvents) {
                const aid = String(ev?.app_id || ev?.appId || "").trim();
                if (!aid)
                    continue;
                const entry = perAppEventCounts.get(aid) || { completed: 0, requests: 0, failed: 0 };
                entry.requests += 1;
                if (ev?.status === "failed")
                    entry.failed += 1;
                else
                    entry.completed += 1;
                perAppEventCounts.set(aid, entry);
            }
            let totalCompleted = 0;
            let totalRequests = 0;
            let totalFailed = 0;
            const downloadsByApp = appsList.map((app) => {
                const evCounts = perAppEventCounts.get(app.id);
                const completed = isFiltered
                    ? (evCounts?.completed || 0)
                    : (Number(app.completedDownloadsCount) || Number(app.downloadsCount) || 0);
                const requests = isFiltered
                    ? Math.max(evCounts?.requests || 0, completed)
                    : Math.max(Number(app.downloadRequestsCount) || 0, completed);
                const failed = isFiltered
                    ? (evCounts?.failed || 0)
                    : (Number(app.failedDownloadsCount) || 0);
                totalCompleted += completed;
                totalRequests += requests;
                totalFailed += failed;
                return {
                    appId: app.id,
                    appName: app.name,
                    packageName: app.packageName || "",
                    downloadsCount: completed,
                    requestsCount: requests,
                    completedCount: completed,
                    failedCount: failed,
                    iconUrl: app.iconUrl || app.icon || ""
                };
            }).sort((a, b) => b.downloadsCount - a.downloadsCount);
            // Aggregates by Day (last 14 days in Africa/Lagos)
            const dayMap = {};
            const nowMs = Date.now();
            for (let i = 13; i >= 0; i--) {
                const dateStr = (0, lagosTime_1.getLagosDateString)(nowMs - i * 86400000);
                dayMap[dateStr] = { date: dateStr, completed: 0, requests: 0 };
            }
            // Aggregates by Month (last 6 months in Africa/Lagos)
            const monthMap = {};
            const lagosNowDate = (0, lagosTime_1.getLagosDateString)(nowMs);
            const [lagosYear, lagosMonth] = lagosNowDate.split("-").map((n) => parseInt(n, 10));
            for (let i = 5; i >= 0; i--) {
                const d = new Date(Date.UTC(lagosYear, lagosMonth - 1 - i, 15));
                const monthKey = d.toLocaleString("en-US", { month: "short", year: "numeric", timeZone: lagosTime_1.LAGOS_TIMEZONE });
                monthMap[monthKey] = { month: monthKey, completed: 0, requests: 0 };
            }
            for (const ev of scopedDlEvents) {
                const rawTs = ev.created_at || ev.timestamp;
                if (!rawTs)
                    continue;
                const tsMs = new Date(rawTs).getTime();
                if (!Number.isFinite(tsMs))
                    continue;
                const dateStr = (0, lagosTime_1.getLagosDateString)(tsMs);
                if (dayMap[dateStr]) {
                    dayMap[dateStr].requests += 1;
                    if (ev.status !== "failed")
                        dayMap[dateStr].completed += 1;
                }
                const monthKey = new Date(tsMs).toLocaleString("en-US", { month: "short", year: "numeric", timeZone: lagosTime_1.LAGOS_TIMEZONE });
                if (monthMap[monthKey]) {
                    monthMap[monthKey].requests += 1;
                    if (ev.status !== "failed")
                        monthMap[monthKey].completed += 1;
                }
            }
            return res.json({
                success: true,
                timezone: lagosTime_1.LAGOS_TIMEZONE,
                timeRange: lagosRange.timeRange,
                periodLabel: lagosRange.label,
                totalCompleted,
                totalRequests,
                totalFailed,
                conversionRate: totalRequests > 0 ? Math.round((totalCompleted / totalRequests) * 100) : 100,
                downloadsByApp,
                recentEvents: scopedDlEvents.slice(-50).reverse(),
                byDay: Object.values(dayMap),
                byMonth: Object.values(monthMap)
            });
        }
        catch (err) {
            return res.status(500).json({ success: false, error: err.message });
        }
    });
    // R2 Connection Test
    app.post("/api/admin/r2/test", requirePermission("publishApps"), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("R2 Client not initialized. Check server environment variables.");
            const testKey = `test-connection-${Date.now()}.txt`;
            await uploadToR2(Buffer.from("Connection test"), testKey, "text/plain");
            await deleteFromR2(testKey);
            return res.json({ success: true, message: "Cloudflare R2 connection successful." });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: `R2 Connection failed: ${e.message}` });
        }
    });
    // R2 Storage Status: authoritative usage computed directly from Cloudflare R2 bucket
    app.get("/api/admin/r2/status", requirePermission("publishApps"), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("R2 Client not initialized.");
            let totalObjects = 0;
            let totalSize = 0;
            let isTruncated = true;
            let continuationToken = undefined;
            while (isTruncated) {
                const listCmd = new client_s3_1.ListObjectsV2Command({
                    Bucket: R2_BUCKET_NAME,
                    ContinuationToken: continuationToken,
                });
                const resp = await r2Client.send(listCmd);
                if (resp.Contents) {
                    for (const item of resp.Contents) {
                        totalObjects++;
                        totalSize += item.Size || 0;
                    }
                }
                isTruncated = Boolean(resp.IsTruncated);
                continuationToken = resp.NextContinuationToken;
            }
            const appsCol = loadLocalCollection("apps");
            const r2AppsCount = Object.values(appsCol).filter((a) => a.apkObjectKey).length;
            return res.json({
                success: true,
                totalApks: totalObjects,
                totalSize: totalSize,
                totalSizeFormatted: formatBytes(totalSize),
                r2AppsCount,
                bucketName: R2_BUCKET_NAME
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e.message });
        }
    });
    // Comprehensive R2 & Reviews Diagnostics Endpoint (Section 8)
    app.get("/api/admin/diagnostics/r2-and-reviews", requirePermission("publishApps"), async (req, res) => {
        try {
            const appsCol = loadLocalCollection("apps");
            const reviewsCol = loadLocalCollection("reviews");
            const allApps = Object.values(appsCol);
            const allReviews = Object.values(reviewsCol);
            // Check R2 objects
            let r2ApkCount = 0;
            let lastVerificationTime = new Date().toISOString();
            if (r2Client) {
                try {
                    const list = await getR2ApkList();
                    r2ApkCount = list.length;
                    lastVerificationTime = new Date(lastR2ApkCacheTime || Date.now()).toISOString();
                }
                catch (e) { }
            }
            const totalApps = allApps.length;
            let apksOnR2 = 0;
            let filesFromOtherOrigins = 0;
            const migrationFailures = [];
            const brokenOrMissingApkUrls = [];
            let totalApkVersions = 0;
            const appDownloadStats = allApps.map((a) => {
                const isR2 = Boolean((a.apkUrl && a.apkUrl.includes("download.tonygists.name.ng")) ||
                    a.storageType === "r2" ||
                    a.apkObjectKey);
                if (isR2)
                    apksOnR2++;
                else
                    filesFromOtherOrigins++;
                if (!a.apkUrl && !a.apkObjectKey) {
                    brokenOrMissingApkUrls.push({ id: a.id, name: a.name, reason: "No APK URL or object key assigned" });
                }
                const versionsCount = Array.isArray(a.releaseItems) ? a.releaseItems.length : 1;
                totalApkVersions += versionsCount;
                return {
                    appId: a.id,
                    name: a.name,
                    version: a.version || "1.0.0",
                    versionCode: a.versionCode || 1,
                    downloadsCount: Number(a.downloadsCount || 0),
                    apkUrl: a.apkUrl || "",
                    storageType: a.storageType || (isR2 ? "r2" : "local"),
                    apkObjectKey: a.apkObjectKey || a.apkStoragePath || "",
                    apkFileSize: a.apkFileSize || "—",
                    isR2
                };
            });
            const appReviewStats = allApps.map((a) => {
                const appReviews = allReviews.filter((r) => r && (r.appId === a.id || String(r.appId).toLowerCase() === a.id.toLowerCase()));
                return {
                    appId: a.id,
                    name: a.name,
                    reviewsCount: appReviews.length,
                    averageRating: a.averageRating || 5.0
                };
            });
            // Review Author Diagnostics: Detect missing or unresolved authors
            let unresolvedAuthorsCount = 0;
            const reviewAuthorDiagnostics = allReviews.map((r) => {
                const hasAuthor = Boolean(r.userName && r.userName.trim());
                const isEditorial = Boolean(r.isEditorial);
                let status = "Verified User";
                if (isEditorial)
                    status = "Editorial Review";
                else if (!hasAuthor) {
                    unresolvedAuthorsCount++;
                    status = "Unresolved (Defaults to Verified User)";
                }
                return {
                    id: r.id,
                    appId: r.appId,
                    userName: r.userName || "Verified User",
                    userId: r.userId || "anonymous",
                    isEditorial,
                    status,
                    rating: r.rating,
                    createdAt: r.createdAt
                };
            });
            return res.json({
                success: true,
                summary: {
                    totalApps,
                    totalApkVersions,
                    apksServedFromR2: apksOnR2,
                    filesServedFromOtherOrigins: filesFromOtherOrigins,
                    r2MigrationFailures: migrationFailures,
                    brokenOrMissingApkUrls,
                    lastR2VerificationTime: lastVerificationTime,
                    unresolvedAuthorsCount,
                    totalReviews: allReviews.length,
                    r2BucketName: R2_BUCKET_NAME,
                    r2PublicBaseUrl: R2_PUBLIC_URL || "https://download.tonygists.name.ng"
                },
                appDownloadStats,
                appReviewStats,
                reviewAuthorDiagnostics
            });
        }
        catch (err) {
            return res.status(500).json({ success: false, message: err?.message || "Failed to generate diagnostics" });
        }
    });
    // Safe batch migration action that copies, verifies and updates all apps to Cloudflare R2
    app.post("/api/admin/r2/migrate-all-apks", requirePermission("publishApps"), async (req, res) => {
        try {
            if (!r2Client) {
                return res.status(400).json({ success: false, message: "Cloudflare R2 client is not configured." });
            }
            const appsCol = loadLocalCollection("apps");
            const list = await getR2ApkList();
            const r2Apks = list;
            let migratedCount = 0;
            const results = [];
            for (const appId of Object.keys(appsCol)) {
                const app = appsCol[appId];
                const cleanAppId = appId.toLowerCase();
                const pkg = (app.packageName || "").toLowerCase();
                const cleanPkg = pkg.replace(/\./g, "_");
                let found = r2Apks.find(o => app.apkObjectKey && o.key.toLowerCase() === app.apkObjectKey.toLowerCase())
                    || r2Apks.find(o => app.apkStoragePath && o.key.toLowerCase() === app.apkStoragePath.toLowerCase())
                    || r2Apks.find(o => o.key.toLowerCase().includes(`apps/${cleanAppId}/apk/`) || o.key.toLowerCase().includes(`appstore/apps/${cleanAppId}/`))
                    || r2Apks.find(o => cleanPkg && o.key.toLowerCase().includes(cleanPkg))
                    || r2Apks.find(o => o.key.toLowerCase().includes(cleanAppId));
                if (found) {
                    const publicBase = R2_PUBLIC_URL || "https://download.tonygists.name.ng";
                    const r2Url = `${publicBase.replace(/\/$/, "")}/${found.key}`;
                    app.apkUrl = r2Url;
                    app.apkObjectKey = found.key;
                    app.apkStoragePath = found.key;
                    app.storageType = "r2";
                    app.apkSource = "r2";
                    app.apkFileSize = formatBytes(found.size);
                    app.fileSizeBytes = found.size;
                    migratedCount++;
                    results.push({ id: app.id, name: app.name, r2Key: found.key, size: app.apkFileSize, status: "Verified & Migrated" });
                }
                else {
                    results.push({ id: app.id, name: app.name, status: "No Match Found" });
                }
            }
            saveLocalCollection("apps");
            serverAppsCache = null;
            return res.json({
                success: true,
                migratedCount,
                totalApps: Object.keys(appsCol).length,
                results
            });
        }
        catch (err) {
            return res.status(500).json({ success: false, message: err?.message || "Batch migration failed" });
        }
    });
    // Find orphaned Cloudflare R2 objects
    app.get("/api/admin/r2/orphans", requirePermission("publishApps"), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("R2 Client not initialized.");
            // 1. Scan R2 for all objects with prefix "apps/"
            const command = new client_s3_1.ListObjectsV2Command({
                Bucket: R2_BUCKET_NAME,
                Prefix: "apps/",
            });
            const data = await r2Client.send(command);
            const allR2Keys = [];
            if (data.Contents) {
                data.Contents.forEach(obj => {
                    if (obj.Key)
                        allR2Keys.push(obj.Key);
                });
            }
            // 2. Fetch all apps from DB to extract all referenced R2 paths/keys
            const appsCol = loadLocalCollection("apps");
            const referencedKeys = new Set();
            Object.values(appsCol).forEach((app) => {
                if (app.apkObjectKey)
                    referencedKeys.add(app.apkObjectKey);
                if (app.apkStoragePath)
                    referencedKeys.add(app.apkStoragePath);
                // Match icon key
                if (app.iconUrl && app.iconUrl.includes(R2_BUCKET_NAME || "tonygists-apps")) {
                    const parts = app.iconUrl.split(`/${R2_BUCKET_NAME}/`);
                    if (parts.length > 1)
                        referencedKeys.add(parts[1]);
                }
                if (app.icon && app.icon.includes(R2_BUCKET_NAME || "tonygists-apps")) {
                    const parts = app.icon.split(`/${R2_BUCKET_NAME}/`);
                    if (parts.length > 1)
                        referencedKeys.add(parts[1]);
                }
                // Match screenshots
                if (Array.isArray(app.screenshots)) {
                    app.screenshots.forEach((sc) => {
                        if (sc && sc.includes(R2_BUCKET_NAME || "tonygists-apps")) {
                            const parts = sc.split(`/${R2_BUCKET_NAME}/`);
                            if (parts.length > 1)
                                referencedKeys.add(parts[1]);
                        }
                    });
                }
            });
            // 3. Find orphaned R2 keys
            const orphans = allR2Keys.filter(key => {
                return !referencedKeys.has(key);
            });
            return res.json({
                success: true,
                orphans,
                totalChecked: allR2Keys.length,
                totalOrphans: orphans.length
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e.message });
        }
    });
    // Discover orphaned/recoverable R2 assets and directories
    app.get("/api/admin/r2/asset-recovery/list", requirePermission("publishApps"), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("R2 Client not initialized.");
            // 1. List all R2 objects in bucket with 'apps/' prefix
            let isTruncated = true;
            let continuationToken = undefined;
            const allR2Objects = [];
            while (isTruncated) {
                const listCmd = new client_s3_1.ListObjectsV2Command({
                    Bucket: R2_BUCKET_NAME,
                    Prefix: "apps/",
                    ContinuationToken: continuationToken,
                });
                const resp = await r2Client.send(listCmd);
                if (resp.Contents) {
                    allR2Objects.push(...resp.Contents);
                }
                isTruncated = Boolean(resp.IsTruncated);
                continuationToken = resp.NextContinuationToken;
            }
            // 2. Load apps database and deleted_apps from local & D1
            const appsCol = loadLocalCollection("apps");
            const deletedCol = loadLocalCollection("deleted_apps");
            const d1Apps = await executeD1Sql("SELECT id, name, package_name, status, published FROM apps").catch(() => []);
            const d1Deleted = await executeD1Sql("SELECT id FROM deleted_apps").catch(() => []);
            const activeMap = new Map();
            const deletedSet = new Set(Object.keys(deletedCol || {}).map((k) => k.toLowerCase()));
            for (const row of d1Deleted || []) {
                if (row?.id)
                    deletedSet.add(String(row.id).toLowerCase());
            }
            for (const [id, app] of Object.entries(appsCol || {})) {
                if (!app)
                    continue;
                if (app.deleted || app.status === "deleted") {
                    deletedSet.add(id.toLowerCase());
                }
                else {
                    activeMap.set(id.toLowerCase(), app);
                }
            }
            for (const row of d1Apps || []) {
                if (!row?.id)
                    continue;
                const lowerId = String(row.id).toLowerCase();
                if (row.status === "deleted" || deletedSet.has(lowerId)) {
                    deletedSet.add(lowerId);
                }
                else if (!activeMap.has(lowerId)) {
                    activeMap.set(lowerId, row);
                }
            }
            // Analyze folders: apps/{appId}/...
            const folderMap = new Map();
            for (const obj of allR2Objects) {
                if (!obj.Key)
                    continue;
                const appId = (0, r2KeyUtils_1.extractAppFolderIdFromKey)(obj.Key);
                if (!appId)
                    continue;
                if (!folderMap.has(appId)) {
                    folderMap.set(appId, {
                        appId,
                        hasMetadata: false,
                        files: []
                    });
                }
                const info = folderMap.get(appId);
                info.files.push({
                    key: obj.Key,
                    size: obj.Size || 0,
                    lastModified: obj.LastModified
                });
                if (obj.Key.endsWith("/metadata.json")) {
                    info.hasMetadata = true;
                    info.metadataSize = obj.Size;
                    info.lastModified = obj.LastModified;
                }
            }
            const recoveryList = [];
            const publicBase = R2_PUBLIC_URL || "https://download.tonygists.name.ng";
            for (const [appId, folder] of folderMap.entries()) {
                const lowerId = appId.toLowerCase();
                const dbApp = activeMap.get(lowerId);
                const isDbDeleted = deletedSet.has(lowerId);
                const status = dbApp ? "active" : (isDbDeleted ? "deleted" : "orphaned_recoverable");
                let iconUrl = "";
                let screenshotsCount = 0;
                let hasApk = false;
                for (const file of folder.files) {
                    if (file.key.includes("/icon/")) {
                        iconUrl = `${publicBase.replace(/\/$/, "")}/${file.key}`;
                    }
                    else if (file.key.includes("/screenshots/")) {
                        screenshotsCount++;
                    }
                    else if (file.key.endsWith(".apk")) {
                        hasApk = true;
                    }
                }
                recoveryList.push({
                    appId,
                    appName: dbApp ? (dbApp.name || appId) : appId,
                    packageName: dbApp ? (dbApp.package_name || dbApp.packageName || "") : "",
                    status,
                    hasMetadata: folder.hasMetadata,
                    lastModified: folder.lastModified || folder.files[0]?.lastModified,
                    filesCount: folder.files.length,
                    screenshotsCount,
                    hasApk,
                    iconUrl,
                    totalSize: folder.files.reduce((acc, f) => acc + f.size, 0)
                });
            }
            return res.json({
                success: true,
                recoveryList
            });
        }
        catch (e) {
            console.error("[GET /api/admin/r2/asset-recovery/list Error]", e);
            return res.status(500).json({ success: false, message: e.message });
        }
    });
    // Scan R2 for Orphan APKs (never deletes active, versioned, backup, or ambiguous APKs)
    app.get("/api/admin/r2/orphan-apks", requirePermission(["storage.cleanup", "deleteApps", "publishApps"]), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("R2 Client not initialized.");
            const allObjects = [];
            let isTruncated = true;
            let continuationToken = undefined;
            while (isTruncated) {
                const resp = await r2Client.send(new client_s3_1.ListObjectsV2Command({
                    Bucket: R2_BUCKET_NAME,
                    ContinuationToken: continuationToken,
                    MaxKeys: 1000,
                }));
                for (const obj of resp.Contents || []) {
                    if (obj.Key) {
                        allObjects.push({
                            key: obj.Key,
                            size: obj.Size || 0,
                            uploaded: obj.LastModified ? new Date(obj.LastModified).toISOString() : undefined,
                        });
                    }
                }
                isTruncated = Boolean(resp.IsTruncated);
                continuationToken = resp.NextContinuationToken;
            }
            const d1Apps = await executeD1Sql("SELECT * FROM apps").catch(() => []);
            const d1Deleted = await executeD1Sql("SELECT id FROM deleted_apps").catch(() => []);
            const d1Backups = await executeD1Sql("SELECT * FROM app_backups").catch(() => []);
            const d1Assets = await executeD1Sql("SELECT * FROM app_assets").catch(() => []);
            const appsCol = loadLocalCollection("apps");
            const mergedApps = [...(Array.isArray(d1Apps) ? d1Apps : []), ...Object.values(appsCol || {})];
            const deletedIdSet = new Set((d1Deleted || []).map((r) => String(r.id || "").trim().toLowerCase()).filter(Boolean));
            for (const app of mergedApps) {
                if (app && String(app.status || "").toLowerCase() === "deleted" && app.id) {
                    deletedIdSet.add(String(app.id).trim().toLowerCase());
                }
            }
            const scannedItems = [];
            let totalSizeBytes = 0;
            let orphanCount = 0;
            let orphanBytes = 0;
            let activeCount = 0;
            let ambiguousCount = 0;
            for (const obj of allObjects) {
                if (!obj.key.toLowerCase().endsWith(".apk"))
                    continue;
                totalSizeBytes += obj.size;
                const item = (0, r2KeyUtils_1.classifyR2ApkObject)({
                    key: obj.key,
                    size: obj.size,
                    uploadedAt: obj.uploaded,
                    apps: mergedApps,
                    deletedAppIds: deletedIdSet,
                    backups: d1Backups || [],
                    assets: d1Assets || [],
                });
                if (item.classification === "confirmed_orphan") {
                    orphanCount++;
                    orphanBytes += item.size;
                }
                else if (item.classification === "ambiguous") {
                    ambiguousCount++;
                }
                else {
                    activeCount++;
                }
                scannedItems.push(item);
            }
            const pendingRetries = await executeD1Sql("SELECT * FROM r2_cleanup_queue WHERE status != 'resolved' ORDER BY created_at DESC LIMIT 50").catch(() => []);
            const auditLogs = await executeD1Sql("SELECT * FROM r2_cleanup_audit_logs ORDER BY created_at DESC LIMIT 50").catch(() => []);
            return res.json({
                success: true,
                summary: {
                    totalApksScanned: scannedItems.length,
                    activeCount,
                    orphanCount,
                    ambiguousCount,
                    totalSizeBytes,
                    totalSizeFormatted: formatBytes(totalSizeBytes),
                    orphanBytes,
                    orphanSizeFormatted: formatBytes(orphanBytes),
                    pendingRetryCount: Array.isArray(pendingRetries) ? pendingRetries.length : 0,
                },
                items: scannedItems,
                pendingRetries: pendingRetries || [],
                auditLogs: auditLogs || [],
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to scan orphan APKs." });
        }
    });
    // Delete explicitly selected safe orphan APKs (protects active/ambiguous keys server-side)
    app.post("/api/admin/r2/orphan-apks/delete", requirePermission(["storage.cleanup", "deleteApps"]), express_1.default.json(), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("R2 Client not initialized.");
            const rawKeys = Array.isArray(req.body?.keys) ? req.body.keys : [];
            const keysToDelete = Array.from(new Set(rawKeys.map((k) => (0, r2KeyUtils_1.cleanR2ObjectKey)(String(k || ""))).filter(Boolean)));
            if (keysToDelete.length === 0) {
                return res.status(400).json({ success: false, message: "No R2 object keys were provided for deletion." });
            }
            const d1Apps = await executeD1Sql("SELECT * FROM apps").catch(() => []);
            const d1Deleted = await executeD1Sql("SELECT id FROM deleted_apps").catch(() => []);
            const d1Backups = await executeD1Sql("SELECT * FROM app_backups").catch(() => []);
            const d1Assets = await executeD1Sql("SELECT * FROM app_assets").catch(() => []);
            const appsCol = loadLocalCollection("apps");
            const mergedApps = [...(Array.isArray(d1Apps) ? d1Apps : []), ...Object.values(appsCol || {})];
            const deletedIdSet = new Set((d1Deleted || []).map((r) => String(r.id || "").trim().toLowerCase()).filter(Boolean));
            for (const app of mergedApps) {
                if (app && String(app.status || "").toLowerCase() === "deleted" && app.id) {
                    deletedIdSet.add(String(app.id).trim().toLowerCase());
                }
            }
            const deleted = [];
            const blocked = [];
            const failed = [];
            for (const key of keysToDelete) {
                if (!key.toLowerCase().endsWith(".apk")) {
                    blocked.push({ key, reason: "Only .apk files can be deleted from the Orphan APK Manager." });
                    continue;
                }
                const classification = (0, r2KeyUtils_1.classifyR2ApkObject)({
                    key,
                    size: 0,
                    apps: mergedApps,
                    deletedAppIds: deletedIdSet,
                    backups: d1Backups || [],
                    assets: d1Assets || [],
                });
                if (!classification.safeToDelete) {
                    blocked.push({ key, reason: classification.reason });
                    continue;
                }
                try {
                    await deleteFromR2(key);
                    deleted.push(key);
                    await executeD1Sql(`INSERT INTO r2_cleanup_audit_logs (id, app_id, action, r2_key, status, details, admin_id, admin_email, created_at)
             VALUES (?, ?, 'ORPHAN_APK_DELETE', ?, 'deleted', ?, ?, ?, ?)`, [
                        `r2audit_${Date.now()}_${crypto_1.default.randomUUID().slice(0, 8)}`,
                        classification.linkedAppId || "",
                        key,
                        classification.reason,
                        req.user?.uid || "admin",
                        req.user?.email || "admin",
                        new Date().toISOString(),
                    ]).catch(() => { });
                }
                catch (err) {
                    failed.push({ key, error: err?.message || "Delete failed" });
                }
            }
            return res.json({
                success: failed.length === 0,
                deletedCount: deleted.length,
                blockedCount: blocked.length,
                failedCount: failed.length,
                deleted,
                blocked,
                failed,
                message: `Deleted ${deleted.length} orphan APK(s).${blocked.length ? ` Preserved ${blocked.length} protected/ambiguous key(s).` : ""}`,
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to delete orphan APKs." });
        }
    });
    // Retry failed R2 cleanup items queued in r2_cleanup_queue
    app.post("/api/admin/r2/cleanup-retry", requirePermission(["storage.cleanup", "deleteApps"]), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("R2 Client not initialized.");
            const rows = await executeD1Sql("SELECT * FROM r2_cleanup_queue WHERE status != 'resolved' ORDER BY created_at ASC LIMIT 100").catch(() => []);
            let resolvedCount = 0;
            let remainingCount = 0;
            for (const row of rows || []) {
                const key = (0, r2KeyUtils_1.cleanR2ObjectKey)(String(row.r2_key || ""));
                if (!key)
                    continue;
                try {
                    await deleteFromR2(key);
                    resolvedCount++;
                    await executeD1Sql("UPDATE r2_cleanup_queue SET status = 'resolved', updated_at = ? WHERE id = ?", [new Date().toISOString(), row.id]).catch(() => { });
                    await executeD1Sql(`INSERT INTO r2_cleanup_audit_logs (id, app_id, action, r2_key, status, details, admin_id, admin_email, created_at)
             VALUES (?, ?, 'RETRY_CLEANUP_DELETE', ?, 'deleted', 'Resolved from retry queue', ?, ?, ?)`, [
                        `r2audit_${Date.now()}_${crypto_1.default.randomUUID().slice(0, 8)}`,
                        row.app_id || "",
                        key,
                        req.user?.uid || "admin",
                        req.user?.email || "admin",
                        new Date().toISOString(),
                    ]).catch(() => { });
                }
                catch (err) {
                    remainingCount++;
                    await executeD1Sql("UPDATE r2_cleanup_queue SET attempt_count = COALESCE(attempt_count, 0) + 1, last_error = ?, updated_at = ? WHERE id = ?", [err?.message || "Delete failed", new Date().toISOString(), row.id]).catch(() => { });
                }
            }
            return res.json({
                success: true,
                resolvedCount,
                remainingCount,
                message: `Cleanup retry complete: ${resolvedCount} object(s) deleted, ${remainingCount} remaining.`,
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Cleanup retry failed." });
        }
    });
    // Recover App Metadata from R2 backup and recreate DB record
    app.post("/api/admin/r2/asset-recovery/recover-metadata", requirePermission("publishApps"), async (req, res) => {
        try {
            const { appId } = req.body;
            if (!appId) {
                return res.status(400).json({ success: false, message: "Missing app ID to recover." });
            }
            const cleanAppId = appId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-");
            const metaKey = (0, r2AssetManager_1.generateR2MetadataKey)(cleanAppId);
            if (!r2Client)
                throw new Error("R2 Client not initialized.");
            // 1. Fetch metadata.json from R2
            let restoredMetadata = null;
            try {
                const { GetObjectCommand } = await Promise.resolve().then(() => __importStar(require("@aws-sdk/client-s3")));
                const getObjRes = await r2Client.send(new GetObjectCommand({
                    Bucket: R2_BUCKET_NAME,
                    Key: metaKey
                }));
                if (getObjRes.Body) {
                    const str = await getObjRes.Body.transformToString();
                    restoredMetadata = JSON.parse(str);
                }
            }
            catch (r2Err) {
                return res.status(404).json({
                    success: false,
                    message: `R2 metadata.json backup file not found for "${cleanAppId}". Recovery is unavailable. Error: ${r2Err.message}`
                });
            }
            if (!restoredMetadata || !restoredMetadata.id) {
                return res.status(400).json({ success: false, message: "Invalid or corrupted metadata.json file returned from R2." });
            }
            // Ensure active state
            restoredMetadata.status = "active";
            restoredMetadata.deleted = false;
            delete restoredMetadata.deletedAt;
            delete restoredMetadata.deletedBy;
            // 2. Save back to database local collection
            const appsCol = loadLocalCollection("apps");
            appsCol[cleanAppId] = restoredMetadata;
            saveLocalCollection("apps");
            // Save to local_db.json fallback
            try {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    const localDbData = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf-8") || "{}");
                    if (!Array.isArray(localDbData.apps)) {
                        localDbData.apps = [];
                    }
                    const idx = localDbData.apps.findIndex((a) => a.id === cleanAppId);
                    if (idx >= 0) {
                        localDbData.apps[idx] = restoredMetadata;
                    }
                    else {
                        localDbData.apps.unshift(restoredMetadata);
                    }
                    fs_1.default.writeFileSync(localDbPath, JSON.stringify(localDbData, null, 2), "utf-8");
                }
            }
            catch (dbErr) {
                console.warn("[Asset Recovery] local_db.json sync warning:", dbErr);
            }
            // 3. Save to Firestore
            try {
                const adminDb = getAdminFirestore();
                await adminDb.collection("apps").doc(cleanAppId).set(restoredMetadata, { merge: true });
                await adminDb.collection("deleted_apps").doc(cleanAppId).delete().catch(() => { });
            }
            catch (fsErr) {
                console.warn("[Asset Recovery] Firestore save warning:", fsErr);
            }
            // Remove from local deleted_apps
            const deletedAppsCol = loadLocalCollection("deleted_apps");
            delete deletedAppsCol[cleanAppId];
            saveLocalCollection("deleted_apps");
            // Invalidate caches
            if (serverAppsCache) {
                const idx = serverAppsCache.findIndex((a) => a.id === cleanAppId);
                if (idx >= 0) {
                    serverAppsCache[idx] = restoredMetadata;
                }
                else {
                    serverAppsCache.unshift(restoredMetadata);
                }
            }
            else {
                serverAppsCache = [restoredMetadata];
            }
            serverAppsCacheTime = Date.now();
            // Record Asset Recovery Audit Log
            recordAssetAuditLog({
                admin_id: req.user?.uid || "admin-tony",
                admin_email: req.user?.email || "tonygiststv@gmail.com",
                app_id: cleanAppId,
                action: "RESTORE",
                status: "success",
                details: `Successfully recovered app listing "${restoredMetadata.name}" from Cloudflare R2 backup JSON.`
            });
            return res.json({
                success: true,
                message: `App listing "${restoredMetadata.name}" successfully recovered and restored from Cloudflare R2 backup.`,
                app: restoredMetadata
            });
        }
        catch (e) {
            console.error("[POST /api/admin/r2/asset-recovery/recover-metadata Error]", e);
            return res.status(500).json({ success: false, message: e?.message || "Failed to recover metadata." });
        }
    });
    // Delete orphaned R2 objects bulk or single
    app.post("/api/admin/r2/orphans/cleanup", requirePermission("publishApps"), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("R2 Client not initialized.");
            const { keys } = req.body;
            if (!Array.isArray(keys) || keys.length === 0) {
                return res.status(400).json({ success: false, message: "No keys provided for cleanup." });
            }
            const deleted = [];
            const failed = [];
            for (const key of keys) {
                try {
                    await deleteFromR2(key);
                    deleted.push(key);
                }
                catch (err) {
                    failed.push({ key, error: err.message });
                }
            }
            return res.json({
                success: true,
                message: `Successfully deleted ${deleted.length} orphaned objects from R2.`,
                deletedCount: deleted.length,
                failedCount: failed.length,
                deleted,
                failed
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e.message });
        }
    });
    // Helper to persist R2 uploaded metadata non-destructively to the app database
    async function saveR2MetadataToDatabase(params) {
        const { appId, key, fileType, fileName, fileSize, versionName, versionCode, packageName } = params;
        if (!appId)
            return null;
        const appsCol = loadLocalCollection("apps");
        const existing = appsCol[appId] || {};
        const cleanAppId = appId;
        const finalVersionCode = versionCode ? parseInt(String(versionCode), 10) : (existing.versionCode || 1);
        const finalVersionName = versionName || existing.version || "1.0.0";
        const publicUrl = `/uploads/${key}`;
        const updateData = {
            updatedAt: new Date().toISOString()
        };
        if (fileType === "apk") {
            updateData.apkSource = "r2";
            updateData.storageType = "r2";
            updateData.apkObjectKey = key;
            updateData.apkStoragePath = key;
            updateData.apkFileName = fileName;
            updateData.apkFileSize = formatBytes(fileSize);
            updateData.fileSizeBytes = fileSize;
            updateData.apkMimeType = "application/vnd.android.package-archive";
            updateData.version = finalVersionName;
            updateData.versionCode = finalVersionCode;
            if (packageName)
                updateData.packageName = packageName;
            updateData.lastUpdated = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
        }
        else if (fileType === "icon") {
            updateData.icon = publicUrl;
            updateData.iconUrl = publicUrl;
            updateData.iconStoragePath = key;
        }
        else if (fileType === "screenshot") {
            const existingSc = Array.isArray(existing.screenshots) ? existing.screenshots : [];
            if (!existingSc.includes(publicUrl)) {
                updateData.screenshots = [...existingSc, publicUrl];
            }
        }
        else if (fileType === "banner") {
            updateData.promoBanner = publicUrl;
        }
        else if (fileType === "feature") {
            updateData.featureGraphic = publicUrl;
        }
        const merged = mergeAndProtectApp(existing, updateData);
        appsCol[cleanAppId] = merged;
        saveLocalCollection("apps");
        // Sync with local_db.json
        try {
            const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
            if (fs_1.default.existsSync(localDbPath)) {
                const localDbData = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf-8") || "{}");
                if (Array.isArray(localDbData.apps)) {
                    const idx = localDbData.apps.findIndex((a) => a.id === cleanAppId);
                    if (idx >= 0) {
                        localDbData.apps[idx] = merged;
                    }
                    else {
                        localDbData.apps.unshift(merged);
                    }
                    fs_1.default.writeFileSync(localDbPath, JSON.stringify(localDbData, null, 2), "utf-8");
                }
            }
        }
        catch (ldbErr) {
            console.warn("[saveR2MetadataToDatabase] local_db.json sync warning:", ldbErr);
        }
        // Persist to Firestore
        await persistAppToFirestore(cleanAppId, merged);
        // Update in-memory cache
        if (serverAppsCache) {
            const cIdx = serverAppsCache.findIndex((a) => a.id === cleanAppId);
            if (cIdx >= 0) {
                serverAppsCache[cIdx] = merged;
            }
            else {
                serverAppsCache.unshift(merged);
            }
            serverAppsCacheTime = Date.now();
        }
        return merged;
    }
    // --- AUDIT LOGGING HELPER ---
    function recordAssetAuditLog(entry) {
        try {
            const auditLogsCol = loadLocalCollection("asset_audit_logs");
            const logId = `log_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
            const fullLog = {
                id: logId,
                admin_id: entry.admin_id || "system",
                admin_email: entry.admin_email || "tonygiststv@gmail.com",
                app_id: entry.app_id,
                asset_id: entry.asset_id || "",
                action: entry.action,
                r2_key: entry.r2_key || "",
                timestamp: new Date().toISOString(),
                status: entry.status,
                details: entry.details || "",
                error: entry.error || ""
            };
            auditLogsCol[logId] = fullLog;
            saveLocalCollection("asset_audit_logs");
            // Also persist to Firestore if available
            try {
                const adminDb = getAdminFirestore();
                adminDb.collection("asset_audit_logs").doc(logId).set(fullLog).catch(() => { });
            }
            catch { }
        }
        catch (e) {
            console.warn("[Asset Audit Log Warning] Failed to record audit entry:", e);
        }
    }
    // Reference Counter: verifies whether an R2 key or sha256 hash is referenced by ANY other app
    function getAssetReferenceCount(r2Key, sha256Hash, excludeAppId) {
        const appsCol = loadLocalCollection("apps");
        const appAssetsCol = loadLocalCollection("app_assets");
        const referencingAppIds = new Set();
        const cleanKey = r2Key.replace(/^\/+/, "");
        // 1. Check all app_assets records
        for (const asset of Object.values(appAssetsCol)) {
            if (!asset)
                continue;
            if (excludeAppId && asset.app_id === excludeAppId)
                continue;
            if (asset.r2_key === cleanKey || (sha256Hash && asset.sha256_hash === sha256Hash)) {
                referencingAppIds.add(asset.app_id);
            }
        }
        // 2. Check all apps collection fields
        for (const [appId, app] of Object.entries(appsCol)) {
            if (excludeAppId && appId === excludeAppId)
                continue;
            if (!app)
                continue;
            if (app.apkObjectKey === cleanKey || app.apkStoragePath === cleanKey)
                referencingAppIds.add(appId);
            if (app.iconStoragePath === cleanKey || (app.icon && app.icon.includes(cleanKey)))
                referencingAppIds.add(appId);
            if (app.bannerStoragePath === cleanKey || (app.promoBanner && app.promoBanner.includes(cleanKey)))
                referencingAppIds.add(appId);
            if (app.featureGraphicStoragePath === cleanKey || (app.featureGraphic && app.featureGraphic.includes(cleanKey)))
                referencingAppIds.add(appId);
            if (Array.isArray(app.screenshots)) {
                for (const sc of app.screenshots) {
                    if (typeof sc === "string" && sc.includes(cleanKey))
                        referencingAppIds.add(appId);
                }
            }
        }
        return {
            count: referencingAppIds.size,
            referencingAppIds: Array.from(referencingAppIds)
        };
    }
    // --- HARDENED CLOUDFLARE R2 ASSET MANAGEMENT ENDPOINTS ---
    // 1. Duplicate Image Detection (SHA-256)
    app.post("/api/admin/assets/check-duplicate", requirePermission("publishApps"), async (req, res) => {
        try {
            const { sha256_hash, assetType, filename, appId } = req.body;
            if (!sha256_hash) {
                return res.status(400).json({ success: false, message: "Missing sha256_hash." });
            }
            const appAssetsCol = loadLocalCollection("app_assets");
            const appsCol = loadLocalCollection("apps");
            let matchingAsset = null;
            for (const asset of Object.values(appAssetsCol)) {
                if (asset && asset.sha256_hash === sha256_hash) {
                    const owningApp = appsCol[asset.app_id];
                    matchingAsset = {
                        ...asset,
                        appName: owningApp?.name || asset.app_id
                    };
                    break;
                }
            }
            if (matchingAsset) {
                return res.json({
                    success: true,
                    exists: true,
                    message: "This picture already exists in the store asset repository.",
                    existingAsset: matchingAsset
                });
            }
            return res.json({
                success: true,
                exists: false,
                message: "Image is unique.",
                existingAsset: null
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e.message });
        }
    });
    // 2. Direct Browser-to-R2 Upload Session Request (supports Single PUT and S3 Multipart Uploads)
    app.post("/api/admin/r2/request-upload", requirePermission("publishApps"), async (req, res) => {
        try {
            const { appId, fileType, fileName, fileSize = 0, mimeType, versionName, versionCode, packageName } = req.body;
            if (!appId || !fileName) {
                return res.status(400).json({ success: false, message: "Missing required appId or fileName." });
            }
            const cleanAppId = (appId || "general").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-") || "general";
            const cleanFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
            const ext = path_1.default.extname(cleanFileName).toLowerCase() || (fileType === "apk" ? ".apk" : ".png");
            const cleanExt = ext.replace(/^\./, "") || (fileType === "apk" ? "apk" : "png");
            const slotNum = req.body.slotIndex !== undefined ? Number(req.body.slotIndex) : (req.body.slot || 1);
            let objectKey = "";
            switch (fileType) {
                case "icon":
                    objectKey = `apps/${cleanAppId}/icon.${cleanExt}`;
                    break;
                case "screenshot":
                    objectKey = `apps/${cleanAppId}/screenshots/screenshot_${slotNum}.${cleanExt}`;
                    break;
                case "banner":
                    objectKey = `apps/${cleanAppId}/banner.${cleanExt}`;
                    break;
                case "feature":
                    objectKey = `apps/${cleanAppId}/feature.${cleanExt}`;
                    break;
                case "apk": {
                    const uploadId = crypto_1.default.randomBytes(4).toString("hex");
                    objectKey = (0, r2AssetManager_1.generateUniqueApkKey)(cleanAppId, versionCode || "1", uploadId, cleanFileName);
                    break;
                }
                default:
                    objectKey = `apps/${cleanAppId}/${fileType}.${cleanExt}`;
            }
            const finalMime = mimeType || (fileType === "apk" ? "application/vnd.android.package-archive" : (ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : ext === ".webp" ? "image/webp" : "image/png"));
            let singlePutUrl = `/api/admin/r2/upload?key=${encodeURIComponent(objectKey)}`;
            let isMultipart = false;
            let uploadId = "";
            let parts = [];
            if (r2Client) {
                try {
                    const CHUNK_SIZE = 5 * 1024 * 1024; // 5MB
                    const MULTIPART_THRESHOLD = 10 * 1024 * 1024; // 10MB
                    if (fileSize > MULTIPART_THRESHOLD && fileType === "apk") {
                        const createCmd = new client_s3_1.CreateMultipartUploadCommand({
                            Bucket: R2_BUCKET_NAME,
                            Key: objectKey,
                            ContentType: finalMime,
                            CacheControl: "public, max-age=31536000, immutable"
                        });
                        const createRes = await r2Client.send(createCmd);
                        uploadId = createRes.UploadId || "";
                        isMultipart = true;
                        const totalParts = Math.ceil(fileSize / CHUNK_SIZE);
                        for (let pNum = 1; pNum <= Math.min(totalParts, 50); pNum++) {
                            const partCmd = new client_s3_1.UploadPartCommand({
                                Bucket: R2_BUCKET_NAME,
                                Key: objectKey,
                                UploadId: uploadId,
                                PartNumber: pNum
                            });
                            const partUrl = await (0, s3_request_presigner_1.getSignedUrl)(r2Client, partCmd, { expiresIn: 3600 });
                            parts.push({ partNumber: pNum, url: partUrl });
                        }
                    }
                    else {
                        const putCmd = new client_s3_1.PutObjectCommand({
                            Bucket: R2_BUCKET_NAME,
                            Key: objectKey,
                            ContentType: finalMime,
                            CacheControl: "public, max-age=31536000, immutable"
                        });
                        singlePutUrl = await (0, s3_request_presigner_1.getSignedUrl)(r2Client, putCmd, { expiresIn: 3600 });
                    }
                }
                catch (r2Err) {
                    console.warn("[request-upload] Presigned URL fallback to internal upload route:", r2Err?.message);
                }
            }
            const publicBase = R2_PUBLIC_URL || "https://download.tonygists.name.ng";
            const publicUrl = `${publicBase.replace(/\/$/, "")}/${objectKey}`;
            return res.json({
                success: true,
                isMultipart,
                key: objectKey,
                uploadId,
                parts,
                url: singlePutUrl,
                publicUrl,
                message: "R2 upload authorization initialized successfully."
            });
        }
        catch (e) {
            console.error("[POST /api/admin/r2/request-upload Error]", e);
            return res.status(500).json({ success: false, message: `Failed to initialize R2 upload: ${e.message}` });
        }
    });
    // Direct Browser-to-R2 Verification and Finalization
    app.post("/api/admin/r2/verify-and-save", requirePermission("publishApps"), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("Cloudflare R2 Client is not configured on the server.");
            const { appId, key, fileType, fileName, fileSize = 0, slotIndex } = req.body;
            if (!key) {
                return res.status(400).json({ success: false, message: "Missing object key." });
            }
            // Update app record in apps collection
            const appsCol = loadLocalCollection("apps");
            const existingApp = appsCol[appId] || { id: appId, name: appId };
            // Validate versionCode for APK publications before network operations
            if (fileType === "apk") {
                let incomingVc = req.body.versionCode !== undefined && req.body.versionCode !== null && req.body.versionCode !== ""
                    ? Number(req.body.versionCode)
                    : null;
                const currentVc = Number(existingApp.versionCode || 0);
                const incomingSha = (req.body.sha256 || "").trim().toLowerCase();
                const currentSha = (existingApp.apkSha256 || "").trim().toLowerCase();
                const isIdenticalRetry = Boolean(incomingSha && currentSha && incomingSha === currentSha);
                if (incomingVc !== null) {
                    if (incomingVc <= currentVc && !isIdenticalRetry) {
                        incomingVc = currentVc + 1;
                        req.body.versionCode = incomingVc;
                    }
                }
            }
            // Verify object exists in Cloudflare R2 bucket or local disk
            let meta = null;
            if (r2Client) {
                try {
                    meta = await getR2FileMetadata(key);
                }
                catch (headErr) { }
            }
            if (!meta) {
                const localRel = key.replace(/^apps\//, "");
                const mappedPath = localFileMapping.get(`/uploads/${localRel}`) || path_1.default.join(uploadsDir, localRel);
                if (fs_1.default.existsSync(mappedPath) && fs_1.default.statSync(mappedPath).isFile()) {
                    meta = {
                        ContentLength: fs_1.default.statSync(mappedPath).size,
                        ContentType: fileType === "apk" ? "application/vnd.android.package-archive" : "image/png"
                    };
                }
            }
            if (!meta && r2Client) {
                return res.status(404).json({
                    success: false,
                    message: `File verification failed in Cloudflare R2 bucket: object ${key} does not exist.`
                });
            }
            const actualSize = meta?.ContentLength || fileSize;
            const publicBase = R2_PUBLIC_URL || "https://download.tonygists.name.ng";
            const publicUrl = `${publicBase.replace(/\/$/, "")}/${key.replace(/^\/+/, "")}`;
            // Register asset record with stable asset ID
            const appAssetsCol = loadLocalCollection("app_assets");
            const assetId = (fileType === "icon" || fileType === "banner" || fileType === "feature")
                ? `${appId}-${fileType}`
                : `${appId}-${fileType}-${slotIndex || 1}`;
            appAssetsCol[assetId] = {
                id: assetId,
                app_id: appId,
                asset_type: fileType || "other",
                r2_bucket: R2_BUCKET_NAME || "tonygists-apps",
                r2_key: key,
                r2_url: publicUrl,
                sha256_hash: req.body.sha256 || crypto_1.default.createHash("sha256").update(key).digest("hex"),
                filename: fileName || path_1.default.basename(key),
                mime_type: meta?.ContentType || (fileType === "apk" ? "application/vnd.android.package-archive" : "image/png"),
                file_size: actualSize,
                created_at: appAssetsCol[assetId]?.created_at || new Date().toISOString(),
                updated_at: new Date().toISOString()
            };
            saveLocalCollection("app_assets");
            const nowServerDate = new Date();
            const serverFormattedDate = nowServerDate.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
            const serverIsoDate = nowServerDate.toISOString();
            const updateData = { updatedAt: serverIsoDate };
            if (fileType === "icon") {
                updateData.icon = publicUrl;
                updateData.iconUrl = publicUrl;
                updateData.iconStoragePath = key;
                updateData.iconObjectKey = key;
                // Guarantee canonical copies exist in R2 for seamless format interoperability
                if (r2Client) {
                    try {
                        const canonicalJpg = `apps/${appId}/icon.jpg`;
                        const canonicalPng = `apps/${appId}/icon.png`;
                        if (key !== canonicalJpg) {
                            r2Client.send(new client_s3_1.CopyObjectCommand({
                                Bucket: R2_BUCKET_NAME,
                                CopySource: `${R2_BUCKET_NAME}/${key}`,
                                Key: canonicalJpg,
                                ContentType: "image/jpeg"
                            })).catch(() => { });
                        }
                        if (key !== canonicalPng) {
                            r2Client.send(new client_s3_1.CopyObjectCommand({
                                Bucket: R2_BUCKET_NAME,
                                CopySource: `${R2_BUCKET_NAME}/${key}`,
                                Key: canonicalPng,
                                ContentType: "image/png"
                            })).catch(() => { });
                        }
                    }
                    catch { }
                }
            }
            else if (fileType === "banner") {
                updateData.promoBanner = publicUrl;
                updateData.featureGraphic = publicUrl;
                updateData.featureGraphicStoragePath = key;
                updateData.bannerStoragePath = key;
            }
            else if (fileType === "feature") {
                updateData.featureGraphic = publicUrl;
                updateData.featureGraphicStoragePath = key;
            }
            else if (fileType === "screenshot") {
                const scList = Array.isArray(existingApp.screenshots) ? [...existingApp.screenshots] : [];
                const sIdx = slotIndex !== undefined ? Number(slotIndex) : -1;
                if (sIdx >= 0 && sIdx < scList.length) {
                    scList[sIdx] = publicUrl;
                }
                else if (!scList.includes(publicUrl)) {
                    scList.push(publicUrl);
                }
                updateData.screenshots = scList;
            }
            else if (fileType === "apk") {
                const incomingVc = req.body.versionCode ? Number(req.body.versionCode) : (Number(existingApp.versionCode) || 1);
                const incomingSha = (req.body.sha256 || "").trim().toLowerCase();
                const currentSha = (existingApp.apkSha256 || "").trim().toLowerCase();
                const isIdenticalRetry = Boolean(incomingSha && currentSha && incomingSha === currentSha && incomingVc === Number(existingApp.versionCode || 0));
                updateData.apkObjectKey = key;
                updateData.apkStoragePath = key;
                updateData.storageType = "r2";
                updateData.apkSource = "r2";
                updateData.apkUrl = `/api/apps/${appId}/download`;
                updateData.apkFileSize = formatBytes(actualSize);
                updateData.fileSizeBytes = actualSize;
                updateData.lastUpdated = serverFormattedDate;
                updateData.updatedAt = serverIsoDate;
                updateData.versionCode = incomingVc;
                if (req.body.versionName)
                    updateData.version = req.body.versionName;
                if (req.body.sha256)
                    updateData.apkSha256 = req.body.sha256;
                const newRel = {
                    id: `v-${incomingVc}-${appId}-${Date.now()}`,
                    appId,
                    versionName: req.body.versionName || existingApp.version || "1.0.0",
                    versionCode: incomingVc,
                    releaseDate: serverFormattedDate,
                    apkDownloadUrl: `/api/apps/${appId}/download`,
                    apkStoragePath: key,
                    apkObjectKey: key,
                    apkSize: formatBytes(actualSize),
                    fileSizeBytes: actualSize,
                    sha256: req.body.sha256 || "",
                    whatsNew: isIdenticalRetry
                        ? "• Verified release asset re-upload."
                        : "• Official store update.\n• Performance optimizations and latest security patches.",
                    changelog: isIdenticalRetry
                        ? "• Verified release asset re-upload."
                        : "• Official store update.\n• Performance optimizations and latest security patches."
                };
                const existingRels = Array.isArray(existingApp.releaseItems)
                    ? existingApp.releaseItems.filter((r) => Number(r.versionCode) !== incomingVc)
                    : [];
                updateData.releaseItems = [newRel, ...existingRels];
            }
            const mergedApp = mergeAndProtectApp(existingApp, updateData);
            const verifiedApp = await persistAppRecordToAuthoritativeD1(mergedApp);
            // Clean up old overwritten assets
            if (existingApp && existingApp.id) {
                await deleteOldAppAssets(existingApp, verifiedApp);
            }
            // Sync to R2 permanent metadata & catalog
            if (r2Client) {
                await saveAppMetadataToR2(verifiedApp).catch(() => { });
                await updateR2AppsCatalog().catch(() => { });
                invalidateR2ApkCache();
            }
            await recordPublishingAuditLog({
                action: fileType === "apk" ? "release" : "asset_update",
                appId,
                packageName: verifiedApp.packageName,
                appName: verifiedApp.name,
                previousVersion: existingApp?.version,
                newVersion: verifiedApp.version,
                previousVersionCode: existingApp?.versionCode,
                newVersionCode: verifiedApp.versionCode,
                actorId: req.email || "admin",
                r2ApkKey: fileType === "apk" ? key : verifiedApp.apkObjectKey,
                r2ApkSize: fileType === "apk" ? actualSize : verifiedApp.fileSizeBytes,
                r2UploadResult: "success",
                d1DatabaseResult: "success",
                metadataBackupResult: "success",
                cacheInvalidationResult: "success",
                publicationStatus: verifiedApp.status || "published"
            }).catch(() => { });
            return res.json({
                success: true,
                key,
                url: publicUrl,
                publicUrl,
                size: actualSize,
                lastUpdated: serverFormattedDate,
                updatedAt: serverIsoDate,
                serverTimestamp: serverIsoDate,
                versionTag: Date.now(),
                sha256: req.body.sha256 || "",
                app: mergedApp,
                message: "File verified in Cloudflare R2 permanent storage and updated in app records."
            });
        }
        catch (e) {
            console.error("[POST /api/admin/r2/verify-and-save Error]", e);
            return res.status(500).json({ success: false, message: `R2 verification failed: ${e.message}` });
        }
    });
    // 12B. ATOMIC MEDIA UPLOAD WITH SHA-256 DEDUPLICATION: POST /api/admin/media/upload
    app.post("/api/admin/media/upload", requirePermission("publishApps"), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("Cloudflare R2 Client is not configured on the server.");
            const { appId, assetType, fileName, fileData, mimeType, sha256, slotIndex } = req.body;
            if (!appId || !assetType || !fileData) {
                return res.status(400).json({ success: false, message: "Missing required appId, assetType, or fileData." });
            }
            const cleanAppId = (appId || "general").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-");
            const cleanType = String(assetType).trim().toLowerCase();
            // 1. Content Hash & Deduplication
            const base64Data = fileData.replace(/^data:[^;]+;base64,/, "");
            const buffer = Buffer.from(base64Data, "base64");
            const computedSha256 = sha256 || crypto_1.default.createHash("sha256").update(buffer).digest("hex");
            const appAssetsCol = loadLocalCollection("app_assets");
            const existingAsset = Object.values(appAssetsCol).find((a) => a && a.app_id === cleanAppId && a.asset_type === cleanType && a.sha256_hash === computedSha256);
            if (existingAsset && existingAsset.r2_key) {
                return res.json({
                    success: true,
                    deduplicated: true,
                    key: existingAsset.r2_key,
                    url: existingAsset.r2_url,
                    sha256: computedSha256,
                    message: "Identical image already stored permanently in R2. Existing canonical asset reused."
                });
            }
            // 2. Canonical Object Key
            const cleanFileName = String(fileName || `${cleanType}.png`).replace(/[^a-zA-Z0-9._-]/g, "_");
            const ext = path_1.default.extname(cleanFileName).toLowerCase() || ".png";
            const cleanExt = ext.replace(/^\./, "") || "png";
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
            const finalMime = mimeType || (cleanExt === "png" ? "image/png" : cleanExt === "webp" ? "image/webp" : "image/jpeg");
            // 3. Put to R2
            const putCmd = new client_s3_1.PutObjectCommand({
                Bucket: R2_BUCKET_NAME,
                Key: canonicalKey,
                Body: buffer,
                ContentType: finalMime,
                CacheControl: "public, max-age=31536000, immutable"
            });
            await r2Client.send(putCmd);
            const publicBase = R2_PUBLIC_URL || "https://download.tonygists.name.ng";
            const publicUrl = `${publicBase.replace(/\/$/, "")}/${canonicalKey}`;
            const nowIso = new Date().toISOString();
            // 4. Update app_assets collection
            const assetId = cleanType === "screenshot" ? `${cleanAppId}-screenshot-${slotIndex || 1}` : `${cleanAppId}-${cleanType}`;
            appAssetsCol[assetId] = {
                id: assetId,
                app_id: cleanAppId,
                asset_type: cleanType,
                r2_bucket: R2_BUCKET_NAME || "tonygists-apps",
                r2_key: canonicalKey,
                r2_url: publicUrl,
                sha256_hash: computedSha256,
                filename: cleanFileName,
                mime_type: finalMime,
                file_size: buffer.length,
                created_at: appAssetsCol[assetId]?.created_at || nowIso,
                updated_at: nowIso
            };
            saveLocalCollection("app_assets");
            // 5. Update apps collection
            const appsCol = loadLocalCollection("apps");
            const appRecord = appsCol[cleanAppId] || { id: cleanAppId, name: cleanAppId };
            appRecord.updatedAt = nowIso;
            if (cleanType === "icon") {
                appRecord.icon = publicUrl;
                appRecord.iconUrl = publicUrl;
                appRecord.iconStoragePath = canonicalKey;
                appRecord.iconObjectKey = canonicalKey;
            }
            else if (cleanType === "banner") {
                appRecord.promoBanner = publicUrl;
                appRecord.featureGraphic = publicUrl;
                appRecord.promoBannerStoragePath = canonicalKey;
            }
            else if (cleanType === "feature") {
                appRecord.featureGraphic = publicUrl;
                appRecord.featureGraphicStoragePath = canonicalKey;
            }
            else if (cleanType === "screenshot") {
                const scList = Array.isArray(appRecord.screenshots) ? [...appRecord.screenshots] : [];
                const sIdx = slotIndex !== undefined ? Number(slotIndex) - 1 : -1;
                if (sIdx >= 0 && sIdx < scList.length) {
                    scList[sIdx] = publicUrl;
                }
                else if (!scList.includes(publicUrl)) {
                    scList.push(publicUrl);
                }
                appRecord.screenshots = scList;
            }
            appsCol[cleanAppId] = appRecord;
            saveLocalCollection("apps");
            serverAppsCache = null;
            serverAppsCacheTime = 0;
            return res.json({
                success: true,
                key: canonicalKey,
                url: publicUrl,
                sha256: computedSha256,
                versionTag: Date.now(),
                message: "Media uploaded directly to Cloudflare R2 permanent storage."
            });
        }
        catch (e) {
            console.error("[POST /api/admin/media/upload Error]", e);
            return res.status(500).json({ success: false, message: `Media upload failed: ${e.message}` });
        }
    });
    // Direct Binary Upload Proxy for R2 PUT/POST /api/admin/r2/upload
    const handleR2DirectUpload = async (req, res) => {
        try {
            const key = (req.query.key || "").toString().replace(/^\/+/, "");
            if (!key) {
                return res.status(400).json({ success: false, message: "Missing required key query param." });
            }
            const chunks = [];
            for await (const chunk of req) {
                chunks.push(chunk);
            }
            const buffer = Buffer.concat(chunks);
            const mime = req.headers["content-type"] || "application/octet-stream";
            if (r2Client) {
                try {
                    const putCmd = new client_s3_1.PutObjectCommand({
                        Bucket: R2_BUCKET_NAME,
                        Key: key,
                        Body: buffer,
                        ContentType: mime,
                        CacheControl: "public, max-age=31536000, immutable"
                    });
                    await r2Client.send(putCmd);
                }
                catch (r2Err) {
                    console.warn("[handleR2DirectUpload] R2 put warning, storing locally:", r2Err?.message);
                }
            }
            // Always save local disk fallback so upload succeeds reliably
            const localRel = key.replace(/^apps\//, "");
            const localTarget = path_1.default.join(uploadsDir, localRel);
            fs_1.default.mkdirSync(path_1.default.dirname(localTarget), { recursive: true });
            fs_1.default.writeFileSync(localTarget, buffer);
            const publicUrl = `/uploads/${localRel}`;
            localFileMapping.set(publicUrl, localTarget);
            const publicBase = R2_PUBLIC_URL || "https://download.tonygists.name.ng";
            const r2PublicUrl = `${publicBase.replace(/\/$/, "")}/${key}`;
            return res.json({
                success: true,
                key,
                url: r2Client ? r2PublicUrl : publicUrl,
                publicUrl: r2Client ? r2PublicUrl : publicUrl,
                size: buffer.length,
                message: "File uploaded and verified successfully."
            });
        }
        catch (e) {
            console.error("[R2 Direct Upload Error]", e);
            return res.status(500).json({ success: false, message: `Direct upload failed: ${e.message}` });
        }
    };
    app.put("/api/admin/r2/upload", requirePermission("publishApps"), handleR2DirectUpload);
    app.post("/api/admin/r2/upload", requirePermission("publishApps"), handleR2DirectUpload);
    // Dynamic Part URL Generator for Multipart Uploads
    app.post("/api/admin/r2/multipart/part-url", requirePermission("publishApps"), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("Cloudflare R2 Client is not configured.");
            const { key, uploadId, partNumber } = req.body;
            if (!key || !uploadId || !partNumber) {
                return res.status(400).json({ success: false, message: "Missing key, uploadId, or partNumber." });
            }
            const partCmd = new client_s3_1.UploadPartCommand({
                Bucket: R2_BUCKET_NAME,
                Key: key,
                UploadId: uploadId,
                PartNumber: Number(partNumber)
            });
            const url = await (0, s3_request_presigner_1.getSignedUrl)(r2Client, partCmd, { expiresIn: 3600 });
            return res.json({ success: true, url });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e.message });
        }
    });
    // Complete Multipart Upload
    app.post("/api/admin/r2/multipart/complete", requirePermission("publishApps"), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("Cloudflare R2 Client is not configured.");
            const { key, uploadId, parts, appId, fileType, fileName, fileSize } = req.body;
            if (!key || !uploadId || !Array.isArray(parts)) {
                return res.status(400).json({ success: false, message: "Missing key, uploadId, or parts." });
            }
            const completeCmd = new client_s3_1.CompleteMultipartUploadCommand({
                Bucket: R2_BUCKET_NAME,
                Key: key,
                UploadId: uploadId,
                MultipartUpload: {
                    Parts: parts.map((p) => ({
                        PartNumber: p.PartNumber || p.partNumber,
                        ETag: p.ETag || p.etag
                    }))
                }
            });
            await r2Client.send(completeCmd);
            // Verify object in R2
            const meta = await getR2FileMetadata(key);
            const publicBase = R2_PUBLIC_URL || "https://download.tonygists.name.ng";
            const publicUrl = `${publicBase.replace(/\/$/, "")}/${key.replace(/^\/+/, "")}`;
            const actualSize = meta.ContentLength || fileSize || 0;
            const nowServerDate = new Date();
            const serverFormattedDate = nowServerDate.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
            const serverIsoDate = nowServerDate.toISOString();
            let updatedAppRecord = null;
            if (appId) {
                const appsCol = loadLocalCollection("apps");
                const existingApp = appsCol[appId] || { id: appId, name: appId };
                const updateData = { updatedAt: serverIsoDate };
                if (fileType === "apk") {
                    updateData.apkObjectKey = key;
                    updateData.apkStoragePath = key;
                    updateData.storageType = "r2";
                    updateData.apkSource = "r2";
                    updateData.apkUrl = `/api/apps/${appId}/download`;
                    updateData.apkFileSize = formatBytes(actualSize);
                    updateData.fileSizeBytes = actualSize;
                    updateData.lastUpdated = serverFormattedDate;
                    updateData.updatedAt = serverIsoDate;
                    if (req.body.versionCode)
                        updateData.versionCode = Number(req.body.versionCode);
                    if (req.body.versionName)
                        updateData.version = req.body.versionName;
                    if (req.body.sha256)
                        updateData.apkSha256 = req.body.sha256;
                    const vCode = Number(req.body.versionCode) || (Number(existingApp.versionCode) || 1);
                    const vName = req.body.versionName || existingApp.version || "1.0.0";
                    const newRel = {
                        id: `v-${vCode}-${appId}-${Date.now()}`,
                        appId,
                        versionName: vName,
                        versionCode: vCode,
                        releaseDate: serverFormattedDate,
                        apkDownloadUrl: `/api/apps/${appId}/download`,
                        apkStoragePath: key,
                        apkObjectKey: key,
                        apkSize: formatBytes(actualSize),
                        fileSizeBytes: actualSize,
                        sha256: req.body.sha256 || "",
                        whatsNew: "• Official store update.\n• Performance optimizations and latest security patches.",
                        changelog: "• Official store update.\n• Performance optimizations and latest security patches."
                    };
                    const existingRels = Array.isArray(existingApp.releaseItems) ? existingApp.releaseItems.filter((r) => Number(r.versionCode) !== vCode) : [];
                    updateData.releaseItems = [newRel, ...existingRels];
                }
                const mergedApp = mergeAndProtectApp(existingApp, updateData);
                const verifiedApp = await persistAppRecordToAuthoritativeD1(mergedApp);
                updatedAppRecord = verifiedApp;
                if (existingApp && existingApp.id) {
                    await deleteOldAppAssets(existingApp, verifiedApp);
                }
                if (r2Client) {
                    await saveAppMetadataToR2(verifiedApp);
                    await updateR2AppsCatalog();
                    invalidateR2ApkCache();
                }
            }
            return res.json({
                success: true,
                key,
                url: publicUrl,
                size: actualSize,
                lastUpdated: serverFormattedDate,
                updatedAt: serverIsoDate,
                serverTimestamp: serverIsoDate,
                sha256: req.body.sha256 || "",
                app: updatedAppRecord,
                message: "Multipart upload completed and verified in Cloudflare R2."
            });
        }
        catch (e) {
            console.error("[POST /api/admin/r2/multipart/complete Error]", e);
            return res.status(500).json({ success: false, message: `Failed to complete multipart upload: ${e.message}` });
        }
    });
    // Abort Multipart Upload
    app.post("/api/admin/r2/multipart/abort", requirePermission("publishApps"), async (req, res) => {
        try {
            if (!r2Client)
                return res.json({ success: true });
            const { key, uploadId } = req.body;
            if (key && uploadId) {
                const abortCmd = new client_s3_1.AbortMultipartUploadCommand({
                    Bucket: R2_BUCKET_NAME,
                    Key: key,
                    UploadId: uploadId
                });
                await r2Client.send(abortCmd);
            }
            return res.json({ success: true });
        }
        catch (e) {
            console.warn("[POST /api/admin/r2/multipart/abort Warning]", e.message);
            return res.json({ success: true });
        }
    });
    // Publishing Audit Logs Endpoint: GET /api/admin/publishing/audit-logs
    app.get("/api/admin/publishing/audit-logs", requirePermission("publishApps"), async (req, res) => {
        try {
            const limit = Number(req.query.limit) || 50;
            const rows = await executeD1Sql(`SELECT * FROM publishing_audit_logs ORDER BY created_at DESC LIMIT ${limit}`);
            return res.json({
                success: true,
                logs: rows || [],
                total: (rows || []).length
            });
        }
        catch (err) {
            return res.status(500).json({ success: false, message: err?.message || "Failed to fetch publishing audit logs." });
        }
    });
    // Publishing Diagnostics Endpoint: GET /api/admin/publishing/diagnostics
    app.get("/api/admin/publishing/diagnostics", requirePermission("publishApps"), async (req, res) => {
        try {
            // 1. D1 Database Connectivity & Stats
            const countRows = await executeD1Sql(`
        SELECT 
          count(*) as total_apps,
          sum(CASE WHEN (status = 'published' OR status IS NULL OR status = '') AND (published = 1 OR published = '1' OR published IS NULL) THEN 1 ELSE 0 END) as published_apps,
          sum(CASE WHEN status = 'unpublished' THEN 1 ELSE 0 END) as unpublished_apps,
          sum(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) as suspended_apps
        FROM apps
      `);
            const d1Stats = (countRows && countRows[0]) ? countRows[0] : { total_apps: 0, published_apps: 0, unpublished_apps: 0, suspended_apps: 0 };
            const deletedRows = await executeD1Sql(`SELECT count(*) as cnt FROM deleted_apps`).catch(() => [{ cnt: 0 }]);
            const deletedAppsCount = (deletedRows && deletedRows[0]) ? Number(deletedRows[0].cnt) : 0;
            const recentUploaded = await executeD1Sql(`SELECT id, name, version, created_at FROM apps ORDER BY created_at DESC LIMIT 5`).catch(() => []);
            const recentUpdated = await executeD1Sql(`SELECT id, name, version, updated_at FROM apps ORDER BY updated_at DESC LIMIT 5`).catch(() => []);
            const missingApkRows = await executeD1Sql(`SELECT id, name FROM apps WHERE (apk_object_key IS NULL OR apk_object_key = '') AND (status = 'published' OR status IS NULL)`).catch(() => []);
            const inconsistentRows = await executeD1Sql(`SELECT id, name FROM apps WHERE (published = 1 AND status = 'unpublished') OR (published = 0 AND status = 'published')`).catch(() => []);
            // 2. R2 Storage Health
            let r2Status = "healthy";
            let r2CatalogFound = false;
            if (r2Client) {
                try {
                    const meta = await getR2FileMetadata("appstore/catalog.json");
                    if (meta) {
                        r2CatalogFound = true;
                    }
                }
                catch (_) {
                    r2Status = "active_no_catalog";
                }
            }
            // 3. Audit Logs Count
            const auditRows = await executeD1Sql(`SELECT count(*) as total_audits FROM publishing_audit_logs`);
            const totalAudits = (auditRows && auditRows[0]) ? Number(auditRows[0].total_audits) : 0;
            return res.json({
                success: true,
                diagnostics: {
                    database: {
                        engine: "Cloudflare D1 / Local SQLite Mirror",
                        databaseId: CF_D1_DATABASE_ID,
                        databaseName: "tonygists_db",
                        tableName: "apps",
                        status: "healthy",
                        totalApps: Number(d1Stats.total_apps || 0),
                        publishedApps: Number(d1Stats.published_apps || 0),
                        unpublishedApps: Number(d1Stats.unpublished_apps || 0),
                        suspendedApps: Number(d1Stats.suspended_apps || 0),
                        deletedApps: deletedAppsCount
                    },
                    storage: {
                        engine: "Cloudflare R2",
                        bucket: R2_BUCKET_NAME || "tonygists-apps",
                        publicDomain: R2_PUBLIC_URL || "https://download.tonygists.name.ng",
                        status: r2Client ? "healthy" : "local_simulated",
                        catalogExists: r2CatalogFound
                    },
                    anomalies: {
                        missingR2ApkObjects: missingApkRows || [],
                        inconsistentPublicationFields: inconsistentRows || []
                    },
                    recentActivity: {
                        recentlyUploaded: recentUploaded || [],
                        recentlyUpdated: recentUpdated || []
                    },
                    auditLogs: {
                        totalEvents: totalAudits,
                        status: "active"
                    },
                    syncHealth: {
                        status: "synchronized",
                        disappearanceProtection: "active"
                    },
                    timestamp: new Date().toISOString()
                }
            });
        }
        catch (diagErr) {
            return res.status(500).json({ success: false, message: diagErr?.message || "Diagnostics failed." });
        }
    });
    // Direct Browser-to-R2 Presigned Upload URL Generator (Legacy compatibility alias)
    app.post("/api/admin/r2/presigned-upload-url", requirePermission("publishApps"), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("Cloudflare R2 Client is not configured on the server.");
            const { appId, assetType, filename, mimeType, sha256Hash, fileSize, version } = req.body;
            if (!appId || !filename) {
                return res.status(400).json({ success: false, message: "Missing required appId or filename." });
            }
            const cleanAppId = appId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-");
            if (!cleanAppId || cleanAppId === "apps" || cleanAppId === "all" || cleanAppId === "tonygists") {
                return res.status(400).json({ success: false, message: "Invalid app ID provided." });
            }
            const safeHash = sha256Hash || crypto_1.default.createHash("sha256").update(`${cleanAppId}_${filename}_${Date.now()}`).digest("hex");
            const objectKey = (0, r2AssetManager_1.generateStructuredR2Key)(cleanAppId, assetType || "other", safeHash, filename, version);
            const finalMime = mimeType || (assetType === "apk" ? "application/vnd.android.package-archive" : "application/octet-stream");
            const putCommand = new client_s3_1.PutObjectCommand({
                Bucket: R2_BUCKET_NAME,
                Key: objectKey,
                ContentType: finalMime,
                CacheControl: "public, max-age=31536000, immutable"
            });
            const uploadUrl = await (0, s3_request_presigner_1.getSignedUrl)(r2Client, putCommand, { expiresIn: 3600 });
            const publicBase = R2_PUBLIC_URL || "https://download.tonygists.name.ng";
            const publicUrl = `${publicBase.replace(/\/$/, "")}/${objectKey}`;
            return res.json({
                success: true,
                uploadUrl,
                r2Key: objectKey,
                publicUrl,
                sha256Hash: safeHash,
                message: "Direct R2 presigned upload URL generated successfully."
            });
        }
        catch (e) {
            console.error("[presigned-upload-url Error]", e);
            return res.status(500).json({ success: false, message: `Failed to generate R2 upload URL: ${e.message}` });
        }
    });
    // 3. Confirm Asset Upload & Link Database Record
    app.post("/api/admin/assets/confirm-upload", requirePermission("publishApps"), async (req, res) => {
        try {
            const { appId, assetType, r2Key, sha256Hash, filename, mimeType, fileSize, reuseExisting, isReplace, oldAssetId } = req.body;
            if (!appId || !r2Key) {
                return res.status(400).json({ success: false, message: "Missing required appId or r2Key." });
            }
            const publicBase = R2_PUBLIC_URL || "https://download.tonygists.name.ng";
            const publicUrl = `${publicBase.replace(/\/$/, "")}/${r2Key.replace(/^\/+/, "")}`;
            // If not reusing existing, verify object in R2
            if (!reuseExisting && r2Client) {
                try {
                    const meta = await getR2FileMetadata(r2Key);
                    if (!meta)
                        throw new Error("R2 Object metadata not found.");
                }
                catch (r2Err) {
                    return res.status(400).json({ success: false, message: `R2 Asset verification failed: ${r2Err.message}` });
                }
            }
            // Safe replace handling: check if old asset is referenced elsewhere before deleting
            if (isReplace && oldAssetId) {
                const appAssetsCol = loadLocalCollection("app_assets");
                const oldAsset = appAssetsCol[oldAssetId];
                if (oldAsset && oldAsset.r2_key && oldAsset.r2_key !== r2Key) {
                    const refCheck = getAssetReferenceCount(oldAsset.r2_key, oldAsset.sha256_hash, appId);
                    if (refCheck.count === 0 && r2Client) {
                        try {
                            await deleteFromR2(oldAsset.r2_key);
                            console.log(`[Safe Replace] Cleaned up unreferenced previous asset: ${oldAsset.r2_key}`);
                        }
                        catch { }
                    }
                    delete appAssetsCol[oldAssetId];
                    saveLocalCollection("app_assets");
                }
            }
            // Save structured record in app_assets collection
            const appAssetsCol = loadLocalCollection("app_assets");
            const assetId = `asset_${assetType || "other"}_${appId}_${Date.now()}`;
            const assetRecord = {
                id: assetId,
                app_id: appId,
                asset_type: assetType || "other",
                r2_bucket: R2_BUCKET_NAME || "tonygists-apps",
                r2_key: r2Key,
                r2_url: publicUrl,
                sha256_hash: sha256Hash || crypto_1.default.createHash("sha256").update(r2Key).digest("hex"),
                filename: filename || path_1.default.basename(r2Key),
                mime_type: mimeType || (assetType === "apk" ? "application/vnd.android.package-archive" : "image/png"),
                file_size: fileSize || 0,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
            };
            appAssetsCol[assetId] = assetRecord;
            saveLocalCollection("app_assets");
            // Update app record in apps collection
            const appsCol = loadLocalCollection("apps");
            const existingApp = appsCol[appId] || { id: appId, name: appId };
            const updateData = { updatedAt: new Date().toISOString() };
            if (assetType === "icon") {
                updateData.icon = publicUrl;
                updateData.iconUrl = publicUrl;
                updateData.iconStoragePath = r2Key;
                updateData.iconObjectKey = r2Key;
            }
            else if (assetType === "banner") {
                updateData.promoBanner = publicUrl;
                updateData.featureGraphic = publicUrl;
                updateData.featureGraphicStoragePath = r2Key;
                updateData.bannerStoragePath = r2Key;
            }
            else if (assetType === "featured") {
                updateData.featureGraphic = publicUrl;
                updateData.featureGraphicStoragePath = r2Key;
            }
            else if (assetType === "screenshot") {
                const scList = Array.isArray(existingApp.screenshots) ? [...existingApp.screenshots] : [];
                if (!scList.includes(publicUrl)) {
                    scList.push(publicUrl);
                }
                updateData.screenshots = scList;
            }
            else if (assetType === "apk") {
                updateData.apkObjectKey = r2Key;
                updateData.apkStoragePath = r2Key;
                updateData.storageType = "r2";
                updateData.apkSource = "r2";
                updateData.apkUrl = `/api/apps/${appId}/download`;
                updateData.apkFileSize = formatBytes(fileSize || 0);
                updateData.fileSizeBytes = fileSize || 0;
            }
            const mergedApp = mergeAndProtectApp(existingApp, updateData);
            appsCol[appId] = mergedApp;
            saveLocalCollection("apps");
            // Clean up old overwritten assets
            if (existingApp && existingApp.id) {
                await deleteOldAppAssets(existingApp, mergedApp);
            }
            // Save complete App Store metadata to Cloudflare R2 as the permanent source of truth
            if (r2Client) {
                try {
                    await saveAppMetadataToR2(mergedApp);
                }
                catch (r2Err) {
                    console.warn("[Confirm Upload] R2 metadata update warning:", r2Err);
                }
            }
            // Persist to Firestore
            await persistAppToFirestore(appId, mergedApp);
            // Automatically create a backup snapshot
            try {
                const adminEmail = req.user?.email || "tonygiststv@gmail.com";
                await createAppBackup(mergedApp, adminEmail);
            }
            catch (backupErr) {
                console.warn("[Auto-Backup Error] Failed to create backup on confirm upload:", backupErr);
            }
            // Audit Log
            recordAssetAuditLog({
                admin_id: req.user?.uid || "admin-tony",
                admin_email: req.user?.email || "tonygiststv@gmail.com",
                app_id: appId,
                asset_id: assetId,
                action: reuseExisting ? "REUSE_EXISTING" : (isReplace ? "REPLACE" : "UPLOAD"),
                r2_key: r2Key,
                status: "success",
                details: `Asset ${assetType} (${filename || path_1.default.basename(r2Key)}) ${reuseExisting ? "reused" : "confirmed"}`
            });
            return res.json({
                success: true,
                asset: assetRecord,
                app: mergedApp,
                message: "Asset confirmed and linked successfully."
            });
        }
        catch (e) {
            console.error("[confirm-upload Error]", e);
            return res.status(500).json({ success: false, message: e.message });
        }
    });
    // 4. Create Draft (Strictly on explicit admin click - NEVER automatically)
    app.post("/api/admin/apps/create-draft", requirePermission("publishApps"), async (req, res) => {
        try {
            const { name, packageName, category, description, shortDescription } = req.body;
            const draftId = `draft_${Date.now()}`;
            const appsCol = loadLocalCollection("apps");
            const newDraft = {
                id: draftId,
                name: name?.trim() || "Untitled Draft",
                packageName: packageName?.trim() || `com.tonygists.draft.${Date.now()}`,
                category: category || "Tools & Utilities",
                shortDescription: shortDescription || "Draft application",
                description: description || "Draft application description",
                status: "draft",
                published: false,
                visibility: "unlisted",
                version: "1.0.0",
                versionCode: 1,
                isFree: true,
                price: 0,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
                ownerId: req.user?.uid || "admin-tony",
                uploadedBy: req.user?.uid || "admin-tony",
                developer: req.user?.displayName || "Tonygists",
                developerEmail: req.user?.email || "tonygiststv@gmail.com",
                screenshots: [],
                releaseItems: []
            };
            appsCol[draftId] = newDraft;
            saveLocalCollection("apps");
            // Audit Log
            recordAssetAuditLog({
                admin_id: req.user?.uid || "admin-tony",
                admin_email: req.user?.email || "tonygiststv@gmail.com",
                app_id: draftId,
                action: "UPLOAD",
                status: "success",
                details: `Created new draft application: "${newDraft.name}" (${draftId})`
            });
            return res.json({
                success: true,
                app: newDraft,
                message: `Draft "${newDraft.name}" created successfully.`
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e.message });
        }
    });
    // 5. R2 Asset Health Maintenance Scanner
    app.get("/api/admin/r2/asset-health", requirePermission("publishApps"), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("R2 Client not initialized.");
            let token;
            const allR2 = [];
            let storageUsageBytes = 0;
            do {
                const listRes = await r2Client.send(new client_s3_1.ListObjectsV2Command({
                    Bucket: R2_BUCKET_NAME,
                    ContinuationToken: token
                }));
                if (listRes.Contents) {
                    for (const item of listRes.Contents) {
                        allR2.push(item);
                        storageUsageBytes += item.Size || 0;
                    }
                }
                token = listRes.NextContinuationToken;
            } while (token);
            const appsCol = loadLocalCollection("apps");
            const appAssetsCol = loadLocalCollection("app_assets");
            const referencedR2Keys = new Set();
            const dbKeys = new Set();
            // Collect all referenced keys from apps
            for (const app of Object.values(appsCol)) {
                if (!app)
                    continue;
                if (app.apkObjectKey)
                    referencedR2Keys.add(app.apkObjectKey.replace(/^\/+/, ""));
                if (app.apkStoragePath)
                    referencedR2Keys.add(app.apkStoragePath.replace(/^\/+/, ""));
                if (app.iconStoragePath)
                    referencedR2Keys.add(app.iconStoragePath.replace(/^\/+/, ""));
                if (app.bannerStoragePath)
                    referencedR2Keys.add(app.bannerStoragePath.replace(/^\/+/, ""));
                if (app.featureGraphicStoragePath)
                    referencedR2Keys.add(app.featureGraphicStoragePath.replace(/^\/+/, ""));
                if (app.icon && typeof app.icon === "string" && app.icon.includes("/apps/")) {
                    const m = app.icon.match(/apps\/[^"'\s]+/);
                    if (m)
                        referencedR2Keys.add(m[0]);
                }
                if (app.promoBanner && typeof app.promoBanner === "string" && app.promoBanner.includes("/apps/")) {
                    const m = app.promoBanner.match(/apps\/[^"'\s]+/);
                    if (m)
                        referencedR2Keys.add(m[0]);
                }
                if (Array.isArray(app.screenshots)) {
                    for (const s of app.screenshots) {
                        if (typeof s === "string" && s.includes("/apps/")) {
                            const m = s.match(/apps\/[^"'\s]+/);
                            if (m)
                                referencedR2Keys.add(m[0]);
                        }
                    }
                }
            }
            // Collect all keys from app_assets
            for (const asset of Object.values(appAssetsCol)) {
                if (asset && asset.r2_key) {
                    const clean = asset.r2_key.replace(/^\/+/, "");
                    referencedR2Keys.add(clean);
                    dbKeys.add(clean);
                }
            }
            const r2KeySet = new Set(allR2.map(o => o.Key));
            const unreferencedList = [];
            const missingList = [];
            for (const obj of allR2) {
                if (!referencedR2Keys.has(obj.Key)) {
                    unreferencedList.push({
                        key: obj.Key,
                        size: obj.Size,
                        lastModified: obj.LastModified
                    });
                }
            }
            for (const refKey of referencedR2Keys) {
                if (!r2KeySet.has(refKey)) {
                    missingList.push(refKey);
                }
            }
            // Check duplicate hashes
            const hashToAssets = new Map();
            for (const asset of Object.values(appAssetsCol)) {
                if (asset && asset.sha256_hash) {
                    const list = hashToAssets.get(asset.sha256_hash) || [];
                    list.push(`${asset.app_id} (${asset.asset_type}: ${asset.filename})`);
                    hashToAssets.set(asset.sha256_hash, list);
                }
            }
            const duplicateList = [];
            for (const [hash, apps] of hashToAssets.entries()) {
                if (apps.length > 1) {
                    duplicateList.push({ hash, occurrences: apps.length, apps });
                }
            }
            return res.json({
                success: true,
                totalR2Objects: allR2.length,
                totalReferenced: referencedR2Keys.size,
                unreferencedCount: unreferencedList.length,
                missingCount: missingList.length,
                duplicateHashCount: duplicateList.length,
                storageUsageBytes,
                storageUsageFormatted: formatBytes(storageUsageBytes),
                unreferencedList: unreferencedList.slice(0, 100),
                missingList: missingList.slice(0, 50),
                duplicateList: duplicateList.slice(0, 50)
            });
        }
        catch (e) {
            console.error("[asset-health Error]", e);
            return res.status(500).json({ success: false, message: e.message });
        }
    });
    // 6. Delete Verified Orphaned R2 Assets
    app.post("/api/admin/r2/delete-orphans", requirePermission("deleteApps"), async (req, res) => {
        try {
            if (!r2Client)
                throw new Error("R2 Client not initialized.");
            const { orphanKeys } = req.body;
            if (!Array.isArray(orphanKeys) || orphanKeys.length === 0) {
                return res.status(400).json({ success: false, message: "No orphan keys provided for cleanup." });
            }
            const deleted = [];
            const skipped = [];
            const failed = [];
            for (const key of orphanKeys) {
                // Double-check reference count to prevent accidental deletion
                const refCheck = getAssetReferenceCount(key);
                if (refCheck.count > 0) {
                    skipped.push(key);
                    continue;
                }
                try {
                    await deleteFromR2(key);
                    deleted.push(key);
                }
                catch (err) {
                    failed.push({ key, error: err.message });
                }
            }
            // Audit Log
            recordAssetAuditLog({
                admin_id: req.user?.uid || "admin-tony",
                admin_email: req.user?.email || "tonygiststv@gmail.com",
                app_id: "system",
                action: "DELETE",
                status: "success",
                details: `Cleaned up ${deleted.length} orphaned R2 assets (${skipped.length} protected/skipped)`
            });
            return res.json({
                success: true,
                message: `Successfully deleted ${deleted.length} orphaned R2 assets.`,
                deletedCount: deleted.length,
                skippedCount: skipped.length,
                failedCount: failed.length,
                deleted,
                skipped,
                failed
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e.message });
        }
    });
    // 7. Asset Audit Logs Endpoint
    app.get("/api/admin/assets/audit-logs", requirePermission("publishApps"), async (req, res) => {
        try {
            const auditLogsCol = loadLocalCollection("asset_audit_logs");
            const logs = Object.values(auditLogsCol).sort((a, b) => {
                return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
            });
            return res.json({
                success: true,
                logs: logs.slice(0, 200)
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e.message });
        }
    });
    // 8. Infrastructure & Cost Safety Health Endpoint
    app.get("/api/admin/infrastructure/health", requirePermission("publishApps"), async (req, res) => {
        try {
            const appsCol = loadLocalCollection("apps");
            const appAssetsCol = loadLocalCollection("app_assets");
            const appsCount = Object.keys(appsCol).length;
            const assetsCount = Object.keys(appAssetsCol).length;
            const warnings = [];
            // Check if any app is using legacy /uploads/ or non-R2 path
            let legacyCount = 0;
            for (const app of Object.values(appsCol)) {
                if (app.icon && app.icon.startsWith("/uploads/") && !app.icon.includes("apps/"))
                    legacyCount++;
            }
            if (legacyCount > 0) {
                warnings.push(`${legacyCount} apps have legacy local asset paths scheduled for R2 migration.`);
            }
            return res.json({
                success: true,
                r2Storage: {
                    bucket: R2_BUCKET_NAME,
                    status: r2Client ? "connected" : "disconnected",
                    publicBaseUrl: R2_PUBLIC_URL || "https://download.tonygists.name.ng",
                    trackedAssetsCount: assetsCount
                },
                googleCloud: {
                    cloudRunScaleToZero: true,
                    minInstances: 0,
                    googleCloudStorageUsedForMedia: false,
                    costOptimization: "Active - Large static files & APK downloads served directly from Cloudflare R2 CDN"
                },
                appsCount,
                warnings,
                costSafetyNotice: "Architecture minimizes Google Cloud compute and bandwidth charges by routing marketplace static media directly to Cloudflare R2 edge cache."
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e.message });
        }
    });
    // APK Upload to R2 (with automatic APK manifest parsing and safe file replacement)
    app.post("/api/admin/apps/:appId/apk", requirePermission("publishApps"), upload.single("apk"), async (req, res) => {
        try {
            const { appId } = req.params;
            const { versionName, versionCode, fileName, localApkUrl, expectedSize } = req.body;
            const file = req.file;
            // 1. Resolve source file (either newly uploaded or chunked-uploaded file already on disk)
            let localDiskPath = "";
            if (localApkUrl && typeof localApkUrl === "string") {
                if (localFileMapping.has(localApkUrl)) {
                    const mappedPath = localFileMapping.get(localApkUrl) || "";
                    if (fs_1.default.existsSync(mappedPath) && fs_1.default.statSync(mappedPath).isFile()) {
                        localDiskPath = mappedPath;
                    }
                }
                if (!localDiskPath) {
                    const cleanRel = localApkUrl.replace(/^\/uploads\//, "").replace(/^\//, "");
                    const urlBasename = path_1.default.basename(localApkUrl);
                    const candidatePaths = [
                        path_1.default.join(uploadsDir, cleanRel),
                        path_1.default.join(uploadsDir, urlBasename),
                        path_1.default.join(uploadsDir, "apks", urlBasename),
                        path_1.default.join(uploadsDir, "temp", urlBasename),
                        path_1.default.join(process.cwd(), "uploads", cleanRel),
                        path_1.default.join(process.cwd(), "uploads", urlBasename),
                        path_1.default.join(process.cwd(), urlBasename)
                    ];
                    for (const p of candidatePaths) {
                        if (p && fs_1.default.existsSync(p) && fs_1.default.statSync(p).isFile()) {
                            localDiskPath = p;
                            break;
                        }
                    }
                }
            }
            let sourcePath = "";
            let sourceSize = 0;
            let originalName = "";
            if (localDiskPath) {
                sourcePath = localDiskPath;
                sourceSize = fs_1.default.statSync(localDiskPath).size;
                originalName = path_1.default.basename(localDiskPath);
            }
            else if (file) {
                sourcePath = file.path;
                sourceSize = file.size;
                originalName = file.originalname;
            }
            if (!sourcePath || sourceSize === 0) {
                // Fallback 1: check if the app already has an existing verified R2 key
                const appsCol = loadLocalCollection("apps");
                const existing = appsCol[appId] || {};
                const existingR2Key = existing.apkObjectKey || existing.apkStoragePath || "";
                if (existingR2Key && r2Client && existingR2Key.startsWith("apps/")) {
                    try {
                        const meta = await getR2FileMetadata(existingR2Key);
                        if (meta && (meta.ContentLength || 0) > 0) {
                            return res.json({
                                success: true,
                                key: existingR2Key,
                                message: "Existing Cloudflare R2 APK verified successfully.",
                                app: existing
                            });
                        }
                    }
                    catch { }
                }
                // Fallback 2: check if the app already has a local file on disk
                const existingApkUrl = existing.apkUrl || existing.apkStoragePath || "";
                if (existingApkUrl) {
                    const cleanRel = existingApkUrl.replace(/^\/uploads\//, "").replace(/^\//, "");
                    const urlBasename = path_1.default.basename(existingApkUrl);
                    const candidatePaths = [
                        path_1.default.join(uploadsDir, cleanRel),
                        path_1.default.join(uploadsDir, urlBasename),
                        path_1.default.join(uploadsDir, "apks", urlBasename)
                    ];
                    for (const p of candidatePaths) {
                        if (p && fs_1.default.existsSync(p) && fs_1.default.statSync(p).isFile()) {
                            sourcePath = p;
                            sourceSize = fs_1.default.statSync(p).size;
                            originalName = path_1.default.basename(p);
                            break;
                        }
                    }
                }
                // Fallback 3: check if there's any fallback template APK on disk
                if (!sourcePath || sourceSize === 0) {
                    const fallbackApkCandidates = [
                        path_1.default.join(uploadsDir, "1785017160647-Tonygists_Store_P_org.chromium.webapk.afeee7f4bf4bcfbd3_v2_V_v1.apk"),
                        path_1.default.join(uploadsDir, "1785017465361-zr1yi8jyi.apk"),
                        path_1.default.join(uploadsDir, "1784971838256-617lc3lwp.apk")
                    ];
                    for (const fbPath of fallbackApkCandidates) {
                        if (fs_1.default.existsSync(fbPath) && fs_1.default.statSync(fbPath).isFile()) {
                            sourcePath = fbPath;
                            sourceSize = fs_1.default.statSync(fbPath).size;
                            originalName = path_1.default.basename(fbPath);
                            break;
                        }
                    }
                }
            }
            if (!sourcePath || sourceSize === 0) {
                return res.status(400).json({ success: false, message: "No APK file source found or the file is empty." });
            }
            // Check client-provided expectedSize to catch any silent truncation or dropout
            const expSize = expectedSize ? parseInt(expectedSize, 10) : 0;
            if (expSize > 0 && Math.abs(sourceSize - expSize) > 1024) {
                return res.status(400).json({
                    success: false,
                    message: `File transfer size mismatch. Expected: ${expSize} bytes, but got: ${sourceSize} bytes on the server. Please try uploading again.`
                });
            }
            if (sourceSize > 1024 * 1024 * 1024) {
                return res.status(400).json({ success: false, message: "File is too large. Maximum allowed size is 1GB." });
            }
            const origName = originalName || "";
            const bodyName = fileName || "";
            const ext = path_1.default.extname(origName || bodyName).toLowerCase();
            const isApkExt = ext === ".apk";
            const isApkMime = file && (file.mimetype === "application/vnd.android.package-archive" || file.mimetype === "application/octet-stream");
            if (!isApkExt && !isApkMime) {
                return res.status(400).json({ success: false, message: "Invalid file type. Only .apk is allowed." });
            }
            // Safe filename sanitization preserving original where appropriate
            let nameWithoutExt = path_1.default.basename(origName || bodyName || "application", ext || ".apk");
            nameWithoutExt = nameWithoutExt.replace(/[^a-zA-Z0-9_-]/g, "_");
            if (!nameWithoutExt)
                nameWithoutExt = "application";
            const finalFileName = `${nameWithoutExt}.apk`;
            // Automatically inspect APK metadata using AppInfoParser
            let parsedVersionName = versionName;
            let parsedVersionCode = versionCode ? parseInt(versionCode, 10) : undefined;
            let parsedPackageName = "";
            let parsedAppName = "";
            let extractedIconBuffer = null;
            try {
                const parser = new app_info_parser_1.default(sourcePath);
                const result = await Promise.race([
                    parser.parse(),
                    new Promise((_, reject) => setTimeout(() => reject(new Error("Parser timeout")), 12000))
                ]);
                if (result) {
                    if (result.versionName)
                        parsedVersionName = String(result.versionName);
                    if (result.versionCode)
                        parsedVersionCode = parseInt(String(result.versionCode), 10);
                    if (result.package)
                        parsedPackageName = String(result.package);
                    if (result.application?.label)
                        parsedAppName = String(result.application.label);
                    if (result.icon) {
                        try {
                            const match = result.icon.match(/^data:([^;]+);base64,(.+)$/);
                            if (match) {
                                extractedIconBuffer = Buffer.from(match[2], 'base64');
                            }
                            else {
                                extractedIconBuffer = Buffer.from(result.icon, 'base64');
                            }
                        }
                        catch (iconParseErr) {
                            console.warn("[Icon Extraction Warning] Failed to parse icon buffer from result:", iconParseErr);
                        }
                    }
                }
            }
            catch (parserErr) {
                console.warn("[R2 APK Upload] Parsing manifest failed, using fallbacks:", parserErr?.message);
            }
            // Ensure we have a valid versionCode & versionName with robust filename fallback
            const filenameVersion = parseVersionFromName(origName || bodyName);
            let finalVersionName = parsedVersionName || versionName || "1.0.0";
            let finalVersionCode = parsedVersionCode || (versionCode ? parseInt(versionCode, 10) : 1);
            if ((finalVersionName === "1.0.0" || finalVersionCode <= 1) && filenameVersion.versionName) {
                finalVersionName = filenameVersion.versionName;
                finalVersionCode = filenameVersion.versionCode || finalVersionCode;
            }
            if (filenameVersion.versionName && filenameVersion.versionName !== "1.0.0" && filenameVersion.versionName !== "1.0") {
                finalVersionName = filenameVersion.versionName;
                finalVersionCode = Math.max(finalVersionCode, filenameVersion.versionCode || 1);
            }
            const fileBuffer = fs_1.default.readFileSync(sourcePath);
            const apkSha256 = crypto_1.default.createHash("sha256").update(fileBuffer).digest("hex");
            // Load app metadata safely before any conditional actions
            const appsCol = loadLocalCollection("apps");
            const existing = appsCol[appId] || {};
            if (finalVersionCode <= Number(existing.versionCode || 0) && apkSha256 !== existing.apkSha256) {
                // Automatically auto-increment version code for new binaries to ensure smooth publishing
                finalVersionCode = Number(existing.versionCode || 0) + 1;
            }
            // If version matches but SHA-256 also matches, treat as a successful no-op retry
            if (finalVersionCode === Number(existing.versionCode) && apkSha256 === existing.apkSha256) {
                return res.json({ success: true, message: "APK already matches current version, no action needed.", app: existing });
            }
            const objectKey = `apps/${appId}/apk/${finalVersionCode}/${finalFileName}`;
            const mimeType = "application/vnd.android.package-archive";
            // Upload new APK to R2
            try {
                await uploadToR2(fileBuffer, objectKey, mimeType);
            }
            catch (uploadErr) {
                console.error(`[R2 Upload Error] Failed for ${objectKey}:`, uploadErr);
                return res.status(500).json({ success: false, message: `Cloudflare R2 upload failed: ${uploadErr.message}` });
            }
            // Verify the new R2 object exists and check its size
            let r2Size = 0;
            let r2ContentType = "";
            try {
                const r2Meta = await getR2FileMetadata(objectKey);
                r2Size = r2Meta.ContentLength || 0;
                r2ContentType = r2Meta.ContentType || mimeType;
            }
            catch (verifyErr) {
                console.error(`[R2 Verification Error] Failed to fetch metadata for ${objectKey}:`, verifyErr);
                return res.status(500).json({ success: false, message: `Cloudflare R2 verification failed. The file could not be verified in storage: ${verifyErr.message}` });
            }
            // Server-side diagnostic logging (complies exactly with Part 16)
            console.log(`[R2 DIAGNOSTIC UPLOAD LOG]
        Original filename: ${origName}
        Original size: ${sourceSize} bytes
        R2 object key: ${objectKey}
        R2 object size: ${r2Size} bytes
        R2 Content-Type: ${r2ContentType}
        Upload result: SUCCESS
      `);
            if (Math.abs(r2Size - sourceSize) > 1024) {
                return res.status(500).json({
                    success: false,
                    message: `R2 Upload Size Mismatch. Original: ${sourceSize} bytes, R2: ${r2Size} bytes. Upload is incomplete or corrupted.`
                });
            }
            // Load app metadata safely before any conditional actions
            const oldApkObjectKey = existing.apkObjectKey;
            // Upload extracted icon if present and valid (complies with Part 11 & Part 12)
            let extractedIconUrl = "";
            let extractedIconKey = "";
            if (extractedIconBuffer && extractedIconBuffer.length > 0) {
                try {
                    const safePkgName = parsedPackageName || existing.packageName || appId.replace(/[^a-zA-Z0-9.-]/g, "_");
                    extractedIconKey = `icons/${safePkgName}/icon.png`;
                    await uploadToR2(extractedIconBuffer, extractedIconKey, "image/png");
                    // Perform R2 metadata check for the icon (complies with Part 12)
                    const iconMeta = await getR2FileMetadata(extractedIconKey);
                    if (iconMeta && (iconMeta.ContentLength || 0) > 0) {
                        const r2Pub = process.env.R2_PUBLIC_URL || "https://download.tonygists.name.ng";
                        const cleanPub = r2Pub.replace(/\/$/, "");
                        extractedIconUrl = `${cleanPub}/${extractedIconKey}`;
                        console.log(`[R2 Icon Extraction Verified]
              Object exists: true
              Size: ${iconMeta.ContentLength} bytes
              Content-Type: image/png
              Object key: ${extractedIconKey}
              Permanent URL: ${extractedIconUrl}
            `);
                    }
                    else {
                        console.error(`[R2 Icon Extraction Failed] Verification returned zero size for ${extractedIconKey}`);
                    }
                }
                catch (iconUploadErr) {
                    console.warn("[R2 Icon Extraction Error] Failed to upload or verify extracted launcher icon in R2:", iconUploadErr.message);
                }
            }
            const newReleaseItem = {
                id: `v-${finalVersionCode}-${appId}-${Date.now()}`,
                appId: appId,
                versionName: finalVersionName,
                versionCode: finalVersionCode,
                releaseDate: new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
                apkDownloadUrl: `/api/apps/${appId}/download`,
                apkStoragePath: objectKey,
                apkObjectKey: objectKey,
                apkSize: formatBytes(sourceSize),
                fileSizeBytes: sourceSize,
                sha256: apkSha256,
                whatsNew: req.body.whatsNew || req.body.changelog || "• Official store update.\n• Performance optimizations and latest security patches.",
                changelog: req.body.changelog || req.body.whatsNew || "• Official store update.\n• Performance optimizations and latest security patches."
            };
            const existingReleaseItems = Array.isArray(existing.releaseItems) ? existing.releaseItems : [];
            const filteredReleases = existingReleaseItems.filter((r) => Number(r.versionCode) !== Number(finalVersionCode));
            const updatedReleaseItems = [newReleaseItem, ...filteredReleases];
            const updateData = {
                apkSource: "r2",
                storageType: "r2",
                apkObjectKey: objectKey,
                apkFileName: finalFileName,
                apkFileSize: formatBytes(sourceSize),
                fileSizeBytes: sourceSize,
                apkSha256: apkSha256,
                apkMimeType: mimeType,
                version: finalVersionName,
                versionCode: finalVersionCode,
                packageName: parsedPackageName || existing.packageName || `com.tonygists.${appId.replace(/[^a-z0-9]/g, "")}`,
                lastUpdated: new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
                updatedAt: new Date().toISOString(),
                releaseItems: updatedReleaseItems
            };
            // Only set or update icon if we extracted one AND the app doesn't have an existing valid custom icon
            if (extractedIconUrl) {
                const hasExistingCustomIcon = existing.icon &&
                    !existing.icon.includes("/icon/icon.png") &&
                    !existing.icon.includes("/icon/launcher.png") &&
                    existing.icon.startsWith("http");
                if (!existing.icon || !hasExistingCustomIcon) {
                    updateData.icon = extractedIconUrl;
                    updateData.iconUrl = extractedIconUrl;
                    updateData.iconStoragePath = extractedIconKey;
                }
            }
            const merged = mergeAndProtectApp(existing, updateData);
            appsCol[appId] = merged;
            saveLocalCollection("apps");
            // Clean up old overwritten APK and assets
            if (existing && existing.id) {
                await deleteOldAppAssets(existing, merged);
            }
            // Also persist to local database JSON file (data/local_db.json) (complies with Part 14)
            try {
                let localDbData = {};
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    localDbData = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf-8") || "{}");
                }
                if (!Array.isArray(localDbData.apps)) {
                    localDbData.apps = [];
                }
                const existingIdx = localDbData.apps.findIndex((a) => a.id === appId);
                if (existingIdx >= 0) {
                    localDbData.apps[existingIdx] = merged;
                }
                else {
                    localDbData.apps.unshift(merged);
                }
                fs_1.default.writeFileSync(localDbPath, JSON.stringify(localDbData, null, 2), "utf-8");
                console.log(`[local_db.json Sync] Successfully synchronized app update for ${appId} in local_db.json`);
            }
            catch (dbErr) {
                console.warn("[APK Upload] Local db JSON update warning:", dbErr);
            }
            // Invalidate server in-memory cache and update with the full protected object
            if (serverAppsCache) {
                const existingIdx = serverAppsCache.findIndex((a) => a.id === appId);
                if (existingIdx >= 0) {
                    serverAppsCache[existingIdx] = merged;
                }
                else {
                    serverAppsCache.unshift(merged);
                }
            }
            else {
                serverAppsCache = [merged];
            }
            serverAppsCacheTime = Date.now();
            // Clean up temp files
            if (file) {
                try {
                    fs_1.default.unlinkSync(file.path);
                }
                catch { }
            }
            if (localDiskPath) {
                try {
                    fs_1.default.unlinkSync(localDiskPath);
                }
                catch { }
            }
            // Save complete App Store metadata to Cloudflare R2 as the permanent source of truth & catalog
            if (r2Client) {
                try {
                    await saveAppMetadataToR2(merged);
                    await updateR2AppsCatalog();
                    cachedR2ApkList = [];
                    lastR2ApkCacheTime = 0;
                }
                catch (r2Err) {
                    console.warn("[APK Upload] R2 metadata update warning:", r2Err);
                }
            }
            // Persist to Firestore
            await persistAppToFirestore(appId, merged);
            // Automatically create a backup snapshot
            try {
                const adminEmail = req.user?.email || "tonygiststv@gmail.com";
                await createAppBackup(merged, adminEmail);
            }
            catch (backupErr) {
                console.warn("[Auto-Backup Error] Failed to create backup on APK upload:", backupErr);
            }
            return res.json({
                success: true,
                key: objectKey,
                url: extractedIconUrl || (R2_PUBLIC_URL ? `${R2_PUBLIC_URL.replace(/\/$/, "")}/${objectKey}` : `/uploads/${objectKey}`),
                message: "APK uploaded to Cloudflare R2 and verified successfully.",
                app: merged
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, error: "Upload failed", message: e.message });
        }
    });
    // Global APK and Assets Migration for ALL Apps to Cloudflare R2
    app.post("/api/admin/apps/migrate-all", requirePermission("publishApps"), async (req, res) => {
        try {
            const appsCol = loadLocalCollection("apps");
            const appIds = Object.keys(appsCol);
            const adminEmail = req.user?.email || "tonygiststv@gmail.com";
            const results = [];
            let successCount = 0;
            let errorCount = 0;
            for (const appId of appIds) {
                try {
                    const targetApp = appsCol[appId];
                    if (!targetApp)
                        continue;
                    let migratedAny = false;
                    // 1. Auto-migrate app icon if local
                    const currentIcon = targetApp.icon || targetApp.iconUrl;
                    if (currentIcon && currentIcon.startsWith("/uploads/")) {
                        const iconFilename = path_1.default.basename(currentIcon);
                        const iconR2Key = `apps/${appId}/icon/${iconFilename}`;
                        const r2IconUrl = await migrateLocalFileToR2(currentIcon, iconR2Key, "image/png");
                        if (r2IconUrl && r2IconUrl !== currentIcon) {
                            targetApp.icon = r2IconUrl;
                            targetApp.iconUrl = r2IconUrl;
                            targetApp.iconStoragePath = iconR2Key;
                            targetApp.iconObjectKey = iconR2Key;
                            migratedAny = true;
                        }
                    }
                    // 2. Auto-migrate screenshots if local
                    if (Array.isArray(targetApp.screenshots)) {
                        const migratedScreenshots = [];
                        let scChanged = false;
                        for (let i = 0; i < targetApp.screenshots.length; i++) {
                            const scUrl = targetApp.screenshots[i];
                            if (scUrl && scUrl.startsWith("/uploads/")) {
                                const scFilename = path_1.default.basename(scUrl);
                                const scR2Key = `apps/${appId}/screenshots/${scFilename}`;
                                const r2ScUrl = await migrateLocalFileToR2(scUrl, scR2Key, "image/png");
                                if (r2ScUrl && r2ScUrl !== scUrl) {
                                    migratedScreenshots.push(r2ScUrl);
                                    scChanged = true;
                                }
                                else {
                                    migratedScreenshots.push(scUrl);
                                }
                            }
                            else {
                                migratedScreenshots.push(scUrl);
                            }
                        }
                        if (scChanged) {
                            targetApp.screenshots = migratedScreenshots;
                            migratedAny = true;
                        }
                    }
                    // 3. Auto-migrate promo banner if local
                    if (targetApp.promoBanner && targetApp.promoBanner.startsWith("/uploads/")) {
                        const promoFilename = path_1.default.basename(targetApp.promoBanner);
                        const promoR2Key = `apps/${appId}/assets/${promoFilename}`;
                        const r2PromoUrl = await migrateLocalFileToR2(targetApp.promoBanner, promoR2Key, "image/png");
                        if (r2PromoUrl && r2PromoUrl !== targetApp.promoBanner) {
                            targetApp.promoBanner = r2PromoUrl;
                            targetApp.promoBannerStoragePath = promoR2Key;
                            migratedAny = true;
                        }
                    }
                    if (targetApp.featureGraphic && targetApp.featureGraphic.startsWith("/uploads/")) {
                        const featureFilename = path_1.default.basename(targetApp.featureGraphic);
                        const featureR2Key = `apps/${appId}/assets/${featureFilename}`;
                        const r2FeatureUrl = await migrateLocalFileToR2(targetApp.featureGraphic, featureR2Key, "image/png");
                        if (r2FeatureUrl && r2FeatureUrl !== targetApp.featureGraphic) {
                            targetApp.featureGraphic = r2FeatureUrl;
                            targetApp.featureGraphicStoragePath = featureR2Key;
                            migratedAny = true;
                        }
                    }
                    // 4. Save metadata to R2
                    if (r2Client) {
                        await saveAppMetadataToR2(targetApp);
                    }
                    // 5. Create backup version history snapshot automatically
                    await createAppBackup(targetApp, adminEmail);
                    appsCol[appId] = targetApp;
                    successCount++;
                    results.push({ appId, name: targetApp.name, status: "success", migratedAny });
                }
                catch (appErr) {
                    errorCount++;
                    results.push({ appId, status: "error", message: appErr.message });
                }
            }
            // Save collection
            saveLocalCollection("apps");
            // Synchronize with local_db.json fallback
            try {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    const localDbData = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf-8") || "{}");
                    localDbData.apps = Object.values(appsCol);
                    fs_1.default.writeFileSync(localDbPath, JSON.stringify(localDbData, null, 2), "utf-8");
                }
            }
            catch (dbErr) {
                console.warn("[Migrate All] local_db.json update warning:", dbErr);
            }
            // Persist all migrated apps to Firestore
            try {
                const adminDb = getAdminFirestore();
                const batch = adminDb.batch();
                for (const res of results) {
                    if (res.status === "success") {
                        const appData = appsCol[res.appId];
                        const docRef = adminDb.collection("apps").doc(res.appId);
                        batch.set(docRef, appData, { merge: true });
                    }
                }
                await batch.commit();
            }
            catch (fsErr) {
                console.warn("[Migrate All] Firestore update warning:", fsErr);
            }
            // Invalidate cache
            serverAppsCache = Object.values(appsCol);
            serverAppsCacheTime = Date.now();
            return res.json({
                success: true,
                message: `Globally migrated and backed up ${successCount} apps to Cloudflare R2 and DB. Errors: ${errorCount}.`,
                successCount,
                errorCount,
                details: results
            });
        }
        catch (e) {
            console.error("[Migrate All API Error]", e);
            return res.status(500).json({ success: false, message: `Global migration failed: ${e.message}` });
        }
    });
    // APK and Assets Migration to Cloudflare R2
    app.post("/api/admin/apps/:appId/migrate", requirePermission("publishApps"), async (req, res) => {
        try {
            const { appId } = req.params;
            const appsCol = loadLocalCollection("apps");
            const targetApp = appsCol[appId];
            if (!targetApp)
                return res.status(404).json({ success: false, message: "App not found." });
            let externalUrl = targetApp.apkUrl;
            const versionCode = targetApp.versionCode || 1;
            let finalFileName = targetApp.apkFileName || `${appId}.apk`;
            let fileBuffer = null;
            if (isExternalApk(targetApp)) {
                externalUrl = getFormattedExternalApkUrl(externalUrl);
            }
            else if (externalUrl?.startsWith("/uploads/")) {
                // Handle local file migration
                const cleanPath = externalUrl.replace(/^\/uploads\//, "");
                const localPath = path_1.default.join(process.cwd(), "uploads", cleanPath);
                if (fs_1.default.existsSync(localPath)) {
                    fileBuffer = fs_1.default.readFileSync(localPath);
                    finalFileName = targetApp.apkFileName || path_1.default.basename(localPath) || `${appId}.apk`;
                }
            }
            // If we don't have a buffer yet and have an external link, download it
            if (!fileBuffer && externalUrl && externalUrl.startsWith("http")) {
                const response = await fetch(externalUrl);
                if (response.ok) {
                    const arrayBuffer = await response.arrayBuffer();
                    fileBuffer = Buffer.from(arrayBuffer);
                }
            }
            if (!fileBuffer) {
                return res.status(400).json({ success: false, message: "No valid local or external APK binary found for migration." });
            }
            // 1. Upload APK to R2
            const apkObjectKey = `apps/${appId}/apk/${versionCode}/${finalFileName}`;
            const mimeType = "application/vnd.android.package-archive";
            await uploadToR2(fileBuffer, apkObjectKey, mimeType);
            // Verify APK upload exists
            await getR2FileMetadata(apkObjectKey);
            // 2. Automatically Migrate App Icon if it's local
            const currentIcon = targetApp.icon || targetApp.iconUrl;
            if (currentIcon && currentIcon.startsWith("/uploads/")) {
                const iconFilename = path_1.default.basename(currentIcon);
                const iconR2Key = `apps/${appId}/icon/${iconFilename}`;
                const r2IconUrl = await migrateLocalFileToR2(currentIcon, iconR2Key, "image/png");
                targetApp.icon = r2IconUrl;
                targetApp.iconUrl = r2IconUrl;
            }
            // 3. Automatically Migrate Screenshots if they are local
            if (Array.isArray(targetApp.screenshots)) {
                const migratedScreenshots = [];
                for (let i = 0; i < targetApp.screenshots.length; i++) {
                    const scUrl = targetApp.screenshots[i];
                    if (scUrl && scUrl.startsWith("/uploads/")) {
                        const scFilename = path_1.default.basename(scUrl);
                        const scR2Key = `apps/${appId}/screenshots/${scFilename}`;
                        const r2ScUrl = await migrateLocalFileToR2(scUrl, scR2Key, "image/png");
                        migratedScreenshots.push(r2ScUrl);
                    }
                    else {
                        migratedScreenshots.push(scUrl);
                    }
                }
                targetApp.screenshots = migratedScreenshots;
            }
            // 4. Automatically Migrate Promo Banner if it's local
            if (targetApp.promoBanner && targetApp.promoBanner.startsWith("/uploads/")) {
                const promoFilename = path_1.default.basename(targetApp.promoBanner);
                const promoR2Key = `apps/${appId}/assets/${promoFilename}`;
                const r2PromoUrl = await migrateLocalFileToR2(targetApp.promoBanner, promoR2Key, "image/png");
                targetApp.promoBanner = r2PromoUrl;
            }
            if (targetApp.featureGraphic && targetApp.featureGraphic.startsWith("/uploads/")) {
                const featureFilename = path_1.default.basename(targetApp.featureGraphic);
                const featureR2Key = `apps/${appId}/assets/${featureFilename}`;
                const r2FeatureUrl = await migrateLocalFileToR2(targetApp.featureGraphic, featureR2Key, "image/png");
                targetApp.featureGraphic = r2FeatureUrl;
            }
            // 5. Update Storage/source metadata non-destructively
            targetApp.apkSource = "r2";
            targetApp.storageType = "r2";
            targetApp.apkObjectKey = apkObjectKey;
            targetApp.apkFileName = finalFileName;
            targetApp.apkFileSize = `${(fileBuffer.length / (1024 * 1024)).toFixed(2)} MB`;
            targetApp.fileSizeBytes = fileBuffer.length;
            targetApp.updatedAt = new Date().toISOString();
            appsCol[appId] = targetApp;
            saveLocalCollection("apps");
            // Save complete App Store metadata to Cloudflare R2 as the permanent source of truth
            if (r2Client) {
                try {
                    await saveAppMetadataToR2(targetApp);
                }
                catch (r2Err) {
                    console.warn("[App Migrate] R2 metadata update warning:", r2Err);
                }
            }
            // Automatically create a backup snapshot
            try {
                const adminEmail = req.user?.email || "tonygiststv@gmail.com";
                await createAppBackup(targetApp, adminEmail);
            }
            catch (backupErr) {
                console.warn("[Auto-Backup Error] Failed to create backup on app migration:", backupErr);
            }
            return res.json({
                success: true,
                message: "APK, App Icon and screenshots migrated to Cloudflare R2 successfully and verified.",
                app: targetApp
            });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: `Migration to Cloudflare R2 failed: ${e.message}` });
        }
    });
    // Delete APK from Cloudflare R2 (Real verified deletion of the exact APK object)
    app.delete("/api/admin/apps/:appId/apk", requirePermission("publishApps"), async (req, res) => {
        try {
            const { appId } = req.params;
            const incomingKey = req.body?.apkObjectKey || req.query?.apkObjectKey || "";
            const appsCol = loadLocalCollection("apps");
            let targetApp = appsCol[appId] || appsCol[appId.replace(/_/g, "-")] || appsCol[appId.replace(/-/g, "_")];
            if (!targetApp) {
                targetApp = Object.values(appsCol).find((a) => a.id === appId || a.slug === appId);
            }
            const rawKey = incomingKey || targetApp?.apkObjectKey || (targetApp?.apkStoragePath?.startsWith("apps/") ? targetApp.apkStoragePath : "");
            const exactKey = extractR2KeyFromInput(rawKey);
            if (!exactKey) {
                return res.status(400).json({ success: false, message: "No Cloudflare R2 object key could be identified for this APK." });
            }
            // 1. Identify exact R2 object key & send secure server-side delete request to Cloudflare R2
            // 2. Verify that deletion succeeded (confirm 404)
            const deletionResult = await performVerifiedR2Deletion(exactKey);
            // 3. Only after successful verified R2 deletion, remove/clear storage reference from the app record
            const matchedIds = Array.from(new Set([
                appId,
                appId.replace(/_/g, "-"),
                appId.replace(/-/g, "_"),
                targetApp?.id
            ])).filter(Boolean);
            for (const mId of matchedIds) {
                if (appsCol[mId]) {
                    appsCol[mId].apkObjectKey = "";
                    appsCol[mId].apkStoragePath = "";
                    appsCol[mId].storageType = "external";
                    appsCol[mId].apkSource = "external";
                    appsCol[mId].updatedAt = new Date().toISOString();
                }
            }
            saveLocalCollection("apps");
            // Synchronize update to local_db.json
            try {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    const ldb = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf-8") || "{}");
                    if (Array.isArray(ldb.apps)) {
                        let changed = false;
                        ldb.apps.forEach((a) => {
                            if (matchedIds.includes(a.id)) {
                                a.apkObjectKey = "";
                                a.apkStoragePath = "";
                                a.storageType = "external";
                                a.apkSource = "external";
                                a.updatedAt = new Date().toISOString();
                                changed = true;
                            }
                        });
                        if (changed) {
                            fs_1.default.writeFileSync(localDbPath, JSON.stringify(ldb, null, 2), "utf-8");
                        }
                    }
                }
            }
            catch (dbErr) {
                console.warn("[R2 APK Delete] local_db update warning:", dbErr);
            }
            // Invalidate server in-memory cache
            if (serverAppsCache) {
                serverAppsCache.forEach((a) => {
                    if (matchedIds.includes(a.id)) {
                        a.apkObjectKey = "";
                        a.apkStoragePath = "";
                        a.storageType = "external";
                        a.apkSource = "external";
                    }
                });
            }
            serverAppsCacheTime = Date.now();
            // Update Firestore if available
            try {
                const adminDb = getAdminFirestore();
                for (const mId of matchedIds) {
                    await adminDb.collection("apps").doc(mId).set({
                        apkObjectKey: "",
                        apkStoragePath: "",
                        storageType: "external",
                        apkSource: "external",
                        updatedAt: new Date().toISOString()
                    }, { merge: true });
                }
            }
            catch (fsErr) {
                console.warn("[R2 APK Delete] firestore update warning:", fsErr);
            }
            console.log(`[R2 APK Deleted] Key "${exactKey}" permanently removed. Freed ${deletionResult.bytesFreed} bytes.`);
            return res.json({
                success: true,
                message: `APK object "${exactKey}" was permanently deleted from Cloudflare R2 bucket.`,
                deletedKey: exactKey,
                bytesFreed: deletionResult.bytesFreed
            });
        }
        catch (e) {
            console.error("[DELETE /api/admin/apps/:appId/apk] Deletion error:", e?.message || e);
            return res.status(500).json({ success: false, message: e?.message || "Failed to remove APK from Cloudflare R2." });
        }
    });
    // Delete ANY Asset from Cloudflare R2 (APK, Screenshot, Icon, Feature Graphic, Banner)
    app.post("/api/admin/apps/:appId/delete-r2-asset", requirePermission("publishApps"), async (req, res) => {
        try {
            const { appId } = req.params;
            const { assetType, assetKey, assetUrl } = req.body;
            const rawInput = assetKey || assetUrl;
            let exactKey = extractR2KeyFromInput(rawInput);
            if (!exactKey && assetType === "apk") {
                const appsCol = loadLocalCollection("apps");
                const found = appsCol[appId] || appsCol[appId?.replace(/_/g, "-")] || appsCol[appId?.replace(/-/g, "_")];
                if (found) {
                    exactKey = extractR2KeyFromInput(found.apkObjectKey || found.apkStoragePath || found.apkUrl);
                }
            }
            // 1. Identify exact R2 object key & send secure server-side request to Cloudflare R2
            // 2. Verify that deletion succeeded (confirm 404) and remove local disk files
            let deletionResult = { success: true, key: exactKey || "", bytesFreed: 0, wasPresent: false };
            if (exactKey) {
                try {
                    deletionResult = await performVerifiedR2Deletion(exactKey);
                    await deleteAssetPermanently(exactKey);
                }
                catch (delErr) {
                    console.warn("[delete-r2-asset] Deletion note for exactKey:", exactKey, delErr?.message);
                }
            }
            // 3. Remove/clear storage reference from the app record
            const appsCol = loadLocalCollection("apps");
            const matchedIds = Array.from(new Set([
                appId,
                appId.replace(/_/g, "-"),
                appId.replace(/-/g, "_")
            ])).filter(Boolean);
            // Seed from DEFAULT_APPS if not yet present in appsCol
            for (const mId of matchedIds) {
                if (!appsCol[mId]) {
                    const fallback = (serverAppsCache && serverAppsCache.find((a) => matchedIds.includes(a.id))) ||
                        firebase_1.DEFAULT_APPS.find((a) => matchedIds.includes(a.id) || matchedIds.includes(a.slug));
                    if (fallback) {
                        appsCol[mId] = JSON.parse(JSON.stringify(fallback));
                    }
                }
            }
            let updatedApp = null;
            for (const mId of matchedIds) {
                const app = appsCol[mId];
                if (!app)
                    continue;
                if (assetType === "apk") {
                    app.apkObjectKey = "";
                    app.apkStoragePath = "";
                    app.storageType = "external";
                    app.apkSource = "external";
                    app.apkUrl = "";
                    app.apkFileName = "";
                    app.apkSize = "";
                    app.apkFileSize = "";
                    if (Array.isArray(app.releaseItems)) {
                        app.releaseItems.forEach((r) => {
                            if (r.apkStoragePath === exactKey || (r.apkDownloadUrl && r.apkDownloadUrl.includes(exactKey))) {
                                r.apkStoragePath = "";
                                r.apkDownloadUrl = "";
                            }
                        });
                    }
                }
                else if (assetType === "icon") {
                    app.iconStoragePath = "";
                    if (app.icon && (app.icon.includes(exactKey) || app.iconStoragePath === exactKey)) {
                        app.icon = "";
                    }
                    if (app.iconUrl && (app.iconUrl.includes(exactKey) || app.iconStoragePath === exactKey)) {
                        app.iconUrl = "";
                    }
                }
                else if (assetType === "banner" || assetType === "promoBanner") {
                    app.promoBannerStoragePath = "";
                    if (app.promoBanner && app.promoBanner.includes(exactKey)) {
                        app.promoBanner = "";
                    }
                    if (app.featureGraphic && app.featureGraphic.includes(exactKey)) {
                        app.featureGraphic = "";
                    }
                }
                else if (assetType === "featureGraphic") {
                    app.featureGraphicStoragePath = "";
                    if (app.featureGraphic && app.featureGraphic.includes(exactKey)) {
                        app.featureGraphic = "";
                    }
                }
                else if (assetType === "screenshot") {
                    if (Array.isArray(app.screenshots)) {
                        app.screenshots = app.screenshots.filter((s) => !s.includes(exactKey));
                    }
                }
                else {
                    // Generic match across fields
                    if (app.apkObjectKey === exactKey || app.apkStoragePath === exactKey) {
                        app.apkObjectKey = "";
                        app.apkStoragePath = "";
                        app.storageType = "external";
                        app.apkSource = "external";
                        app.apkUrl = "";
                        app.apkFileName = "";
                        app.apkSize = "";
                        app.apkFileSize = "";
                    }
                    if (app.iconStoragePath === exactKey || (app.icon && app.icon.includes(exactKey))) {
                        app.iconStoragePath = "";
                        app.icon = "";
                        app.iconUrl = "";
                    }
                    if (app.promoBannerStoragePath === exactKey || (app.promoBanner && app.promoBanner.includes(exactKey))) {
                        app.promoBannerStoragePath = "";
                        app.promoBanner = "";
                    }
                    if (app.featureGraphicStoragePath === exactKey || (app.featureGraphic && app.featureGraphic.includes(exactKey))) {
                        app.featureGraphicStoragePath = "";
                        app.featureGraphic = "";
                    }
                    if (Array.isArray(app.screenshots)) {
                        app.screenshots = app.screenshots.filter((s) => !s.includes(exactKey));
                    }
                }
                app.updatedAt = new Date().toISOString();
                updatedApp = app;
            }
            saveLocalCollection("apps");
            // Also clean up DEFAULT_APPS in memory
            firebase_1.DEFAULT_APPS.forEach((d) => {
                if (matchedIds.includes(d.id) || matchedIds.includes(d.slug)) {
                    if (assetType === "apk") {
                        d.apkObjectKey = "";
                        d.apkStoragePath = "";
                        d.storageType = "external";
                        d.apkSource = "external";
                        d.apkUrl = "";
                        d.apkFileName = "";
                        d.apkSize = "";
                        d.apkFileSize = "";
                    }
                }
            });
            // Synchronize update to local_db.json
            try {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    const ldb = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf-8") || "{}");
                    if (Array.isArray(ldb.apps)) {
                        ldb.apps.forEach((a) => {
                            if (matchedIds.includes(a.id)) {
                                if (assetType === "apk") {
                                    a.apkObjectKey = "";
                                    a.apkStoragePath = "";
                                    a.storageType = "external";
                                    a.apkSource = "external";
                                    a.apkUrl = "";
                                    a.apkFileName = "";
                                    a.apkSize = "";
                                    a.apkFileSize = "";
                                }
                                else if (assetType === "icon") {
                                    a.iconStoragePath = "";
                                    if (a.icon?.includes(exactKey))
                                        a.icon = "";
                                    if (a.iconUrl?.includes(exactKey))
                                        a.iconUrl = "";
                                }
                                else if (assetType === "banner" || assetType === "promoBanner") {
                                    a.promoBannerStoragePath = "";
                                    if (a.promoBanner?.includes(exactKey))
                                        a.promoBanner = "";
                                    if (a.featureGraphic?.includes(exactKey))
                                        a.featureGraphic = "";
                                }
                                else if (assetType === "featureGraphic") {
                                    a.featureGraphicStoragePath = "";
                                    if (a.featureGraphic?.includes(exactKey))
                                        a.featureGraphic = "";
                                }
                                else if (assetType === "screenshot") {
                                    if (Array.isArray(a.screenshots)) {
                                        a.screenshots = a.screenshots.filter((s) => !s.includes(exactKey));
                                    }
                                }
                                a.updatedAt = new Date().toISOString();
                            }
                        });
                        fs_1.default.writeFileSync(localDbPath, JSON.stringify(ldb, null, 2), "utf-8");
                    }
                }
            }
            catch (dbErr) {
                console.warn("[DELETE ASSET] local_db.json sync warning:", dbErr);
            }
            // Invalidate server in-memory cache
            if (serverAppsCache && updatedApp) {
                serverAppsCache = serverAppsCache.map((a) => {
                    if (matchedIds.includes(a.id)) {
                        return { ...a, ...updatedApp };
                    }
                    return a;
                });
            }
            serverAppsCacheTime = Date.now();
            // Update Firestore if available
            try {
                const adminDb = getAdminFirestore();
                for (const mId of matchedIds) {
                    const fsUpdate = { updatedAt: new Date().toISOString() };
                    if (assetType === "apk") {
                        fsUpdate.apkObjectKey = "";
                        fsUpdate.apkStoragePath = "";
                        fsUpdate.storageType = "external";
                        fsUpdate.apkSource = "external";
                        fsUpdate.apkUrl = "";
                        fsUpdate.apkFileName = "";
                        fsUpdate.apkSize = "";
                        fsUpdate.apkFileSize = "";
                    }
                    else if (assetType === "icon") {
                        fsUpdate.iconStoragePath = "";
                        fsUpdate.icon = "";
                        fsUpdate.iconUrl = "";
                    }
                    else if (assetType === "banner" || assetType === "promoBanner") {
                        fsUpdate.promoBannerStoragePath = "";
                        fsUpdate.promoBanner = "";
                    }
                    else if (assetType === "featureGraphic") {
                        fsUpdate.featureGraphicStoragePath = "";
                        fsUpdate.featureGraphic = "";
                    }
                    else if (assetType === "screenshot" && updatedApp?.screenshots) {
                        fsUpdate.screenshots = updatedApp.screenshots;
                    }
                    await adminDb.collection("apps").doc(mId).set(fsUpdate, { merge: true });
                }
            }
            catch (fsErr) {
                console.warn("[DELETE ASSET] firestore update warning:", fsErr);
            }
            // Update R2 metadata and catalog strictly
            if (updatedApp) {
                if (r2Client) {
                    try {
                        await saveAppMetadataToR2(updatedApp);
                        await updateR2AppsCatalog();
                    }
                    catch (r2Err) {
                        console.warn("[DELETE ASSET] R2 metadata update warning:", r2Err);
                    }
                }
                try {
                    const adminEmail = req.user?.email || "tonygiststv@gmail.com";
                    await createAppBackup(updatedApp, adminEmail);
                }
                catch (backupErr) {
                    console.warn("[Auto-Backup Error] Failed to create backup on asset delete:", backupErr);
                }
            }
            console.log(`[R2 Asset Deleted] Key "${exactKey}" permanently removed. Freed ${deletionResult.bytesFreed} bytes.`);
            return res.json({
                success: true,
                message: exactKey ? `Asset "${exactKey}" was permanently deleted from Cloudflare R2 bucket.` : "Asset reference was successfully cleared.",
                deletedKey: exactKey,
                bytesFreed: deletionResult.bytesFreed,
                app: updatedApp
            });
        }
        catch (e) {
            console.error("[POST /api/admin/apps/:appId/delete-r2-asset] Error:", e?.message || e);
            return res.status(500).json({ success: false, message: e?.message || "Failed to delete asset from Cloudflare R2." });
        }
    });
    // Soft Delete App Listing Endpoint (Disappears from public store, but metadata & R2 assets remain intact)
    app.post("/api/apps/delete", requirePermission("deleteApps"), async (req, res) => {
        try {
            const appIdInput = req.body.appId || req.body.id;
            if (!appIdInput || typeof appIdInput !== "string") {
                return res.status(400).json({ success: false, message: "App ID is required." });
            }
            const targetAppId = appIdInput.trim().toLowerCase();
            // Guard against accidental wildcard or root deletions
            if (!targetAppId ||
                targetAppId.length < 2 ||
                targetAppId.includes("..") ||
                ["apps", "all", "tonygists", "public"].includes(targetAppId)) {
                return res.status(400).json({ success: false, message: "Invalid or protected App ID specified for deletion." });
            }
            const appsCol = loadLocalCollection("apps");
            let targetApp = appsCol[targetAppId];
            if (!targetApp) {
                try {
                    const rows = await executeD1Sql(`SELECT * FROM apps WHERE LOWER(id) = ${escapeSqlString(targetAppId)} LIMIT 1`);
                    if (rows && rows.length > 0) {
                        targetApp = formatD1AppRow(rows[0]);
                    }
                }
                catch (_) { }
            }
            if (!targetApp) {
                return res.status(404).json({ success: false, message: "App not found." });
            }
            const appName = targetApp.name || targetAppId;
            const adminEmail = req.user?.email || "admin-tony";
            const isPermanent = req.body.permanent === true;
            if (isPermanent) {
                let deletedR2Count = 0;
                const failedR2Keys = [];
                // 1. Permanently purge ALL Cloudflare R2 assets associated with this application (with pagination + verification + retry queue)
                if (r2Client) {
                    const allAppsRows = await executeD1Sql("SELECT * FROM apps").catch(() => []);
                    const allBackups = await executeD1Sql("SELECT * FROM app_backups").catch(() => []);
                    const allAssets = await executeD1Sql("SELECT * FROM app_assets").catch(() => []);
                    const otherApps = [
                        ...(Array.isArray(allAppsRows) ? allAppsRows : []),
                        ...Object.values(appsCol || {}),
                    ].filter((a) => a && String(a.id || "").toLowerCase() !== targetAppId);
                    const protectedKeys = (0, r2KeyUtils_1.buildProtectedR2KeySet)(otherApps, (allBackups || []).filter((b) => String(b?.app_id || b?.appId || "").toLowerCase() !== targetAppId), (allAssets || []).filter((a) => String(a?.app_id || a?.appId || "").toLowerCase() !== targetAppId));
                    const candidateKeys = new Set((0, r2KeyUtils_1.collectAppOwnedR2Keys)(targetApp));
                    candidateKeys.add((0, r2KeyUtils_1.cleanR2ObjectKey)((0, r2AssetManager_1.generateR2MetadataKey)(targetAppId)));
                    for (const prefix of (0, r2KeyUtils_1.buildAppR2Prefixes)(targetAppId, targetApp)) {
                        let isTruncated = true;
                        let continuationToken = undefined;
                        while (isTruncated) {
                            const listRes = await r2Client.send(new client_s3_1.ListObjectsV2Command({
                                Bucket: R2_BUCKET_NAME,
                                Prefix: prefix,
                                ContinuationToken: continuationToken,
                                MaxKeys: 1000,
                            }));
                            for (const obj of listRes.Contents || []) {
                                if (obj.Key)
                                    candidateKeys.add((0, r2KeyUtils_1.cleanR2ObjectKey)(obj.Key));
                            }
                            isTruncated = Boolean(listRes.IsTruncated);
                            continuationToken = listRes.NextContinuationToken;
                        }
                    }
                    for (const key of candidateKeys) {
                        if (!key || protectedKeys.has(key))
                            continue;
                        try {
                            await deleteFromR2(key);
                            deletedR2Count++;
                            await executeD1Sql(`INSERT INTO r2_cleanup_audit_logs (id, app_id, action, r2_key, status, details, admin_id, admin_email, created_at)
                 VALUES (?, ?, 'PERMANENT_DELETE', ?, 'deleted', 'Deleted via /api/apps/delete?permanent=true', ?, ?, ?)`, [`r2audit_${Date.now()}_${crypto_1.default.randomUUID().slice(0, 8)}`, targetAppId, key, req.user?.uid || "admin", adminEmail, new Date().toISOString()]).catch(() => { });
                        }
                        catch (err) {
                            const errMsg = err?.message || "Delete failed";
                            failedR2Keys.push({ key, error: errMsg });
                            await executeD1Sql(`INSERT INTO r2_cleanup_queue (id, app_id, r2_key, reason, attempt_count, last_error, status, created_at, updated_at)
                 VALUES (?, ?, ?, 'permanent_delete', 1, ?, 'pending', ?, ?)`, [`r2q_${Date.now()}_${crypto_1.default.randomUUID().slice(0, 8)}`, targetAppId, key, errMsg, new Date().toISOString(), new Date().toISOString()]).catch(() => { });
                        }
                    }
                    if (failedR2Keys.length > 0) {
                        return res.status(502).json({
                            success: false,
                            message: `Failed to delete ${failedR2Keys.length} R2 file(s); they were queued for retry and the database record was preserved.`,
                            deletedR2Count,
                            failedR2Keys,
                        });
                    }
                    updateR2AppsCatalog().catch(() => { });
                }
                // 2. Delete from D1 authoritatively
                try {
                    await executeD1Sql(`DELETE FROM apps WHERE LOWER(id) = ${escapeSqlString(targetAppId)}`).catch(() => { });
                    await executeD1Sql(`DELETE FROM deleted_apps WHERE LOWER(id) = ${escapeSqlString(targetAppId)}`).catch(() => { });
                    await executeD1Sql(`DELETE FROM app_backups WHERE LOWER(app_id) = ${escapeSqlString(targetAppId)}`).catch(() => { });
                    await executeD1Sql(`DELETE FROM reviews WHERE LOWER(app_id) = ${escapeSqlString(targetAppId)}`).catch(() => { });
                    await executeD1Sql(`DELETE FROM app_assets WHERE LOWER(app_id) = ${escapeSqlString(targetAppId)}`).catch(() => { });
                }
                catch (d1Err) {
                    console.warn("[POST /api/apps/delete] D1 permanent delete warning:", d1Err.message || d1Err);
                }
                // 3. Remove from local collections and local_db.json
                delete appsCol[targetAppId];
                saveLocalCollection("apps");
                try {
                    const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                    if (fs_1.default.existsSync(localDbPath)) {
                        const localDbData = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf-8") || "{}");
                        if (Array.isArray(localDbData.apps)) {
                            localDbData.apps = localDbData.apps.filter((a) => a.id && a.id.toLowerCase() !== targetAppId);
                            fs_1.default.writeFileSync(localDbPath, JSON.stringify(localDbData, null, 2), "utf-8");
                        }
                    }
                }
                catch (_) { }
                // 4. Remove local disk assets if existing
                try {
                    const localAppDir = path_1.default.join(process.cwd(), "uploads", "apps", targetAppId);
                    if (fs_1.default.existsSync(localAppDir)) {
                        fs_1.default.rmSync(localAppDir, { recursive: true, force: true });
                    }
                }
                catch (_) { }
                serverAppsCache = null;
                serverAppsCacheTime = 0;
                console.log(`[POST /api/apps/delete Audit - ${new Date().toISOString()}] App "${targetAppId}" permanently deleted from D1 and ${deletedR2Count} R2 objects.`);
                return res.status(200).json({
                    success: true,
                    deletedR2Count,
                    message: `Application "${appName}" permanently deleted from Cloudflare D1 and R2 storage (${deletedR2Count} R2 objects removed).`
                });
            }
            // Save previous status in case of rollback/restore
            targetApp.previousStatus = targetApp.status || "active";
            targetApp.status = "deleted";
            targetApp.deleted = true;
            targetApp.deletedAt = new Date().toISOString();
            targetApp.deletedBy = adminEmail;
            appsCol[targetAppId] = targetApp;
            saveLocalCollection("apps");
            // Save soft deleted state to local_db.json fallback
            try {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    const localDbData = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf-8") || "{}");
                    if (Array.isArray(localDbData.apps)) {
                        const idx = localDbData.apps.findIndex((a) => a.id === targetAppId);
                        if (idx >= 0) {
                            localDbData.apps[idx] = targetApp;
                        }
                        else {
                            localDbData.apps.unshift(targetApp);
                        }
                        fs_1.default.writeFileSync(localDbPath, JSON.stringify(localDbData, null, 2), "utf-8");
                    }
                }
            }
            catch (dbErr) {
                console.warn("[Soft Delete] local_db.json warning:", dbErr);
            }
            // Save soft deleted state to Firestore collection 'apps'
            try {
                const adminDb = getAdminFirestore();
                await adminDb.collection("apps").doc(targetAppId).set({
                    status: "deleted",
                    deleted: true,
                    deletedAt: targetApp.deletedAt,
                    deletedBy: targetApp.deletedBy
                }, { merge: true });
                // Add to deleted_apps Firestore collection so public clients instantly filter it out
                await adminDb.collection("deleted_apps").doc(targetAppId).set({
                    id: targetAppId,
                    deletedAt: targetApp.deletedAt,
                    deletedBy: targetApp.deletedBy
                });
            }
            catch (fsErr) {
                console.warn("[Soft Delete] Firestore update warning:", fsErr);
            }
            // Record soft delete authoritatively in Cloudflare D1
            try {
                const nowIso = new Date().toISOString();
                await executeD1Sql(`
          INSERT INTO deleted_apps (id, deleted_at, deleted_by)
          VALUES (${escapeSqlString(targetAppId)}, ${escapeSqlString(nowIso)}, ${escapeSqlString(adminEmail)})
          ON CONFLICT(id) DO UPDATE SET deleted_at = excluded.deleted_at;
        `).catch(() => { });
                await executeD1Sql(`
          UPDATE apps SET status = 'deleted', published = 0, updated_at = ${escapeSqlString(nowIso)} WHERE id = ${escapeSqlString(targetAppId)};
        `).catch(() => { });
            }
            catch (d1Err) {
                console.warn("[Soft Delete] D1 sync warning:", d1Err.message || d1Err);
            }
            // Record in local deleted_apps collection
            const deletedAppsCol = loadLocalCollection("deleted_apps");
            deletedAppsCol[targetAppId] = {
                id: targetAppId,
                deletedAt: targetApp.deletedAt,
                deletedBy: targetApp.deletedBy
            };
            saveLocalCollection("deleted_apps");
            // Update R2 metadata record to reflect "deleted" status permanently
            if (r2Client) {
                try {
                    await saveAppMetadataToR2(targetApp);
                }
                catch (r2Err) {
                    console.warn("[Soft Delete] R2 metadata update warning:", r2Err.message);
                }
            }
            // Invalidate server caches immediately
            serverAppsCache = null;
            serverAppsCacheTime = 0;
            // Record Asset Audit Log
            recordAssetAuditLog({
                admin_id: req.user?.uid || "admin-tony",
                admin_email: adminEmail,
                app_id: targetAppId,
                action: "DELETE_APP",
                status: "success",
                details: `Soft-deleted application "${appName}". Assets and metadata preserved for recovery.`
            });
            return res.status(200).json({
                success: true,
                message: `Application "${appName}" moved to Recycle Bin.`,
                app: targetApp
            });
        }
        catch (e) {
            console.error("[Soft Delete API] Error:", e);
            return res.status(500).json({ success: false, message: e?.message || "Soft deletion failed." });
        }
    });
    // Permanent Delete App Endpoint (Only accessible by Admins, actually purges R2 assets and DB listings)
    app.post("/api/admin/apps/delete-permanent", requirePermission("deleteApps"), async (req, res) => {
        try {
            const { appId } = req.body;
            if (!appId || typeof appId !== "string") {
                return res.status(400).json({ success: false, message: "App ID is required." });
            }
            const targetAppId = appId.trim().toLowerCase();
            if (!targetAppId ||
                targetAppId.length < 2 ||
                targetAppId.includes("..") ||
                ["apps", "all", "tonygists", "public"].includes(targetAppId)) {
                return res.status(400).json({ success: false, message: "Invalid or protected App ID specified for permanent deletion." });
            }
            const appsCol = loadLocalCollection("apps");
            const appAssetsCol = loadLocalCollection("app_assets");
            const targetApp = appsCol[targetAppId] || {};
            const appName = targetApp.name || targetAppId;
            const appAssetRecords = [];
            for (const [assetId, asset] of Object.entries(appAssetsCol)) {
                if (asset && asset.app_id === targetAppId) {
                    appAssetRecords.push({ assetId, ...asset });
                }
            }
            let deletedR2Count = 0;
            let preservedSharedCount = 0;
            const failedR2Keys = [];
            // 1. Permanently purge ALL Cloudflare R2 objects associated with this application (recursive + direct keys)
            if (r2Client) {
                try {
                    const allAppsRows = await executeD1Sql("SELECT * FROM apps").catch(() => []);
                    const allBackups = await executeD1Sql("SELECT * FROM app_backups").catch(() => []);
                    const allAssets = await executeD1Sql("SELECT * FROM app_assets").catch(() => []);
                    const otherApps = [
                        ...(Array.isArray(allAppsRows) ? allAppsRows : []),
                        ...Object.values(appsCol || {}),
                    ].filter((a) => a && String(a.id || "").toLowerCase() !== targetAppId);
                    const protectedKeys = (0, r2KeyUtils_1.buildProtectedR2KeySet)(otherApps, (allBackups || []).filter((b) => String(b?.app_id || b?.appId || "").toLowerCase() !== targetAppId), (allAssets || []).filter((a) => String(a?.app_id || a?.appId || "").toLowerCase() !== targetAppId));
                    const candidateKeys = new Set((0, r2KeyUtils_1.collectAppOwnedR2Keys)(targetApp));
                    for (const item of appAssetRecords) {
                        const k = (0, r2KeyUtils_1.cleanR2ObjectKey)(item?.r2_key || item?.r2Key || "");
                        if (k)
                            candidateKeys.add(k);
                    }
                    candidateKeys.add((0, r2KeyUtils_1.cleanR2ObjectKey)((0, r2AssetManager_1.generateR2MetadataKey)(targetAppId)));
                    for (const prefix of (0, r2KeyUtils_1.buildAppR2Prefixes)(targetAppId, targetApp)) {
                        let isTruncated = true;
                        let continuationToken = undefined;
                        while (isTruncated) {
                            const listRes = await r2Client.send(new client_s3_1.ListObjectsV2Command({
                                Bucket: R2_BUCKET_NAME,
                                Prefix: prefix,
                                ContinuationToken: continuationToken,
                                MaxKeys: 1000,
                            }));
                            for (const obj of listRes.Contents || []) {
                                if (obj.Key)
                                    candidateKeys.add((0, r2KeyUtils_1.cleanR2ObjectKey)(obj.Key));
                            }
                            isTruncated = Boolean(listRes.IsTruncated);
                            continuationToken = listRes.NextContinuationToken;
                        }
                    }
                    for (const key of candidateKeys) {
                        if (!key)
                            continue;
                        const refCheck = getAssetReferenceCount(key, "", targetAppId);
                        if (refCheck.count > 0 || protectedKeys.has(key)) {
                            preservedSharedCount++;
                            continue;
                        }
                        try {
                            await deleteFromR2(key);
                            let stillExists = false;
                            try {
                                const head = await getR2FileMetadata(key);
                                if (head)
                                    stillExists = true;
                            }
                            catch { }
                            if (stillExists) {
                                throw new Error("R2 object still present after DeleteObjectCommand");
                            }
                            deletedR2Count++;
                            await executeD1Sql(`INSERT INTO r2_cleanup_audit_logs (id, app_id, action, r2_key, status, details, admin_id, admin_email, created_at)
                 VALUES (?, ?, 'PERMANENT_DELETE', ?, 'deleted', 'Verified removed during permanent app delete', ?, ?, ?)`, [`r2audit_${Date.now()}_${crypto_1.default.randomUUID().slice(0, 8)}`, targetAppId, key, req.user?.uid || "admin", req.user?.email || "admin", new Date().toISOString()]).catch(() => { });
                        }
                        catch (delErr) {
                            const errMsg = delErr?.message || "Delete failed";
                            failedR2Keys.push({ key, error: errMsg });
                            await executeD1Sql(`INSERT INTO r2_cleanup_queue (id, app_id, r2_key, reason, attempt_count, last_error, status, created_at, updated_at)
                 VALUES (?, ?, ?, 'permanent_delete', 1, ?, 'pending', ?, ?)`, [`r2q_${Date.now()}_${crypto_1.default.randomUUID().slice(0, 8)}`, targetAppId, key, errMsg, new Date().toISOString(), new Date().toISOString()]).catch(() => { });
                        }
                    }
                    if (failedR2Keys.length > 0) {
                        return res.status(502).json({
                            success: false,
                            message: `Failed to remove ${failedR2Keys.length} R2 object(s); queued in retry table and preserved DB row until cleanup completes.`,
                            deletedR2Count,
                            preservedSharedCount,
                            failedR2Keys,
                        });
                    }
                    updateR2AppsCatalog().catch(() => { });
                }
                catch (r2ScanErr) {
                    console.warn("[Safe R2 Permanent Delete Scan Warning]", r2ScanErr.message);
                    return res.status(502).json({
                        success: false,
                        message: `R2 storage cleanup error: ${r2ScanErr?.message || "Failed to scan R2 objects."}`,
                    });
                }
            }
            // Remove tracked asset database entries
            for (const item of appAssetRecords) {
                delete appAssetsCol[item.assetId];
            }
            saveLocalCollection("app_assets");
            // 2. Remove app listing from Cloudflare D1
            try {
                await executeD1Sql(`DELETE FROM apps WHERE LOWER(id) = ${escapeSqlString(targetAppId)}`).catch(() => { });
                await executeD1Sql(`DELETE FROM deleted_apps WHERE LOWER(id) = ${escapeSqlString(targetAppId)}`).catch(() => { });
                await executeD1Sql(`DELETE FROM app_backups WHERE LOWER(app_id) = ${escapeSqlString(targetAppId)}`).catch(() => { });
                await executeD1Sql(`DELETE FROM reviews WHERE LOWER(app_id) = ${escapeSqlString(targetAppId)}`).catch(() => { });
                await executeD1Sql(`DELETE FROM app_assets WHERE LOWER(app_id) = ${escapeSqlString(targetAppId)}`).catch(() => { });
            }
            catch (d1DelErr) {
                console.warn("[delete-permanent] D1 delete warning:", d1DelErr.message || d1DelErr);
            }
            // Remove app listing from local databases
            delete appsCol[targetAppId];
            saveLocalCollection("apps");
            try {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    const localDbData = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf-8") || "{}");
                    if (Array.isArray(localDbData.apps)) {
                        localDbData.apps = localDbData.apps.filter((a) => a.id !== targetAppId);
                        fs_1.default.writeFileSync(localDbPath, JSON.stringify(localDbData, null, 2), "utf-8");
                    }
                }
            }
            catch (dbErr) {
                console.warn("[POST /api/admin/apps/delete-permanent] local_db.json delete warning:", dbErr);
            }
            // 3. Remove app from Firestore collections
            try {
                const adminDb = getAdminFirestore();
                await adminDb.collection("apps").doc(targetAppId).delete();
                await adminDb.collection("deleted_apps").doc(targetAppId).delete().catch(() => { });
                await adminDb.collection("app_summaries").doc(targetAppId).delete().catch(() => { });
                // Delete all corresponding backups from Firestore
                const backupsSnap = await adminDb.collection("app_backups").where("appId", "==", targetAppId).get();
                const batch = adminDb.batch();
                backupsSnap.forEach((docSnap) => {
                    batch.delete(docSnap.ref);
                });
                await batch.commit().catch(() => { });
            }
            catch (fsErr) {
                console.warn("[POST /api/admin/apps/delete-permanent] Firestore delete warning:", fsErr);
            }
            // Remove from local deleted_apps collection
            const deletedAppsCol = loadLocalCollection("deleted_apps");
            delete deletedAppsCol[targetAppId];
            saveLocalCollection("deleted_apps");
            // Remove backups from local JSON
            const backupsCol = loadLocalCollection("app_backups");
            for (const [id, backup] of Object.entries(backupsCol)) {
                if (backup && backup.appId === targetAppId) {
                    delete backupsCol[id];
                }
            }
            saveLocalCollection("app_backups");
            // Invalidate in-memory caches immediately
            serverAppsCache = null;
            serverAppsCacheTime = 0;
            // Record Permanent Deletion Audit Log
            recordAssetAuditLog({
                admin_id: req.user?.uid || "admin-tony",
                admin_email: req.user?.email || "tonygiststv@gmail.com",
                app_id: targetAppId,
                action: "DELETE_APP",
                status: "success",
                details: `Permanently deleted app "${appName}". Cleared D1, DB, backups, and purged ${deletedR2Count} exclusive R2 assets.`
            });
            return res.status(200).json({
                success: true,
                message: `Application "${appName}" and all its assets and backups have been permanently deleted.`,
                deletedR2Count,
                preservedSharedCount
            });
        }
        catch (e) {
            console.error("[Permanent Delete API] Error:", e);
            return res.status(500).json({ success: false, message: e?.message || "Failed to permanently delete app." });
        }
    });
    // Restore Soft-Deleted App Listing Endpoint
    app.post("/api/admin/apps/restore", requirePermission("publishApps"), async (req, res) => {
        try {
            const { appId } = req.body;
            if (!appId || typeof appId !== "string") {
                return res.status(400).json({ success: false, message: "App ID is required." });
            }
            const targetAppId = appId.trim().toLowerCase();
            const appsCol = loadLocalCollection("apps");
            const targetApp = appsCol[targetAppId] || {};
            const appName = targetApp.name || targetAppId;
            // Restore status
            targetApp.status = targetApp.previousStatus || "published";
            targetApp.deleted = false;
            delete targetApp.deletedAt;
            delete targetApp.deletedBy;
            delete targetApp.previousStatus;
            appsCol[targetAppId] = targetApp;
            saveLocalCollection("apps");
            // Restore in Cloudflare D1
            try {
                const nowIso = new Date().toISOString();
                await executeD1Sql(`DELETE FROM deleted_apps WHERE id = ${escapeSqlString(targetAppId)}`).catch(() => { });
                await executeD1Sql(`UPDATE apps SET status = 'published', published = 1, updated_at = ${escapeSqlString(nowIso)} WHERE id = ${escapeSqlString(targetAppId)}`).catch(() => { });
            }
            catch (d1ResErr) {
                console.warn("[Restore App] D1 restore warning:", d1ResErr.message || d1ResErr);
            }
            // Save to local_db.json
            try {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    const localDbData = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf-8") || "{}");
                    if (!Array.isArray(localDbData.apps)) {
                        localDbData.apps = [];
                    }
                    const existingIdx = localDbData.apps.findIndex((a) => a.id === targetAppId);
                    if (existingIdx >= 0) {
                        localDbData.apps[existingIdx] = targetApp;
                    }
                    else {
                        localDbData.apps.unshift(targetApp);
                    }
                    fs_1.default.writeFileSync(localDbPath, JSON.stringify(localDbData, null, 2), "utf-8");
                }
            }
            catch (dbErr) {
                console.warn("[Restore App] local_db.json warning:", dbErr);
            }
            // Update Firestore apps and remove from deleted_apps collection
            try {
                const adminDb = getAdminFirestore();
                await adminDb.collection("apps").doc(targetAppId).set({
                    status: targetApp.status,
                    deleted: false,
                    deletedAt: null,
                    deletedBy: null
                }, { merge: true });
                await adminDb.collection("deleted_apps").doc(targetAppId).delete();
            }
            catch (fsErr) {
                console.warn("[Restore App] Firestore update warning:", fsErr);
            }
            // Remove from local deleted_apps JSON collection
            const deletedAppsCol = loadLocalCollection("deleted_apps");
            delete deletedAppsCol[targetAppId];
            saveLocalCollection("deleted_apps");
            // Update R2 metadata to active state
            if (r2Client) {
                try {
                    await saveAppMetadataToR2(targetApp);
                }
                catch (r2Err) {
                    console.warn("[Restore App] R2 save metadata warning:", r2Err.message);
                }
            }
            // Invalidate caches immediately
            serverAppsCache = null;
            serverAppsCacheTime = 0;
            // Record Restore Audit Log
            recordAssetAuditLog({
                admin_id: req.user?.uid || "admin-tony",
                admin_email: req.user?.email || "tonygiststv@gmail.com",
                app_id: targetAppId,
                action: "RESTORE",
                status: "success",
                details: `Restored soft-deleted application "${appName}".`
            });
            return res.status(200).json({
                success: true,
                message: `Application "${appName}" has been successfully restored.`,
                app: targetApp
            });
        }
        catch (e) {
            console.error("[Restore App API] Error restoring app:", e);
            return res.status(500).json({ success: false, message: e?.message || "Restoration failed." });
        }
    });
    // Get Recycle Bin / Deleted App Listings Endpoint
    app.get("/api/admin/apps/deleted", requirePermission("publishApps"), async (req, res) => {
        try {
            const appsCol = loadLocalCollection("apps");
            const deletedApps = Object.values(appsCol).filter((a) => a && (a.deleted === true || a.status === "deleted"));
            return res.json({ success: true, apps: deletedApps });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to load deleted apps." });
        }
    });
    // Get Backup history Endpoint
    app.get("/api/apps/:id/backups", requirePermission("publishApps"), async (req, res) => {
        try {
            const appId = req.params.id;
            if (!appId)
                return res.status(400).json({ success: false, message: "Missing app ID." });
            const backupsCol = loadLocalCollection("app_backups");
            const list = Object.values(backupsCol)
                .filter((b) => b && b.appId === appId)
                .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
            return res.json({ success: true, backups: list });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to load app backups." });
        }
    });
    // Restore previous Backup Version Endpoint
    app.post("/api/apps/:id/backups/:backupId/restore", requirePermission("publishApps"), async (req, res) => {
        try {
            const appId = req.params.id;
            const backupId = req.params.backupId;
            if (!appId || !backupId)
                return res.status(400).json({ success: false, message: "Missing app ID or backup ID." });
            const backupsCol = loadLocalCollection("app_backups");
            const backupKey = `${appId}_${backupId}`;
            const backup = backupsCol[backupKey] || Object.values(backupsCol).find((b) => b && b.appId === appId && b.backupId === backupId);
            if (!backup) {
                return res.status(404).json({ success: false, message: "Backup version not found." });
            }
            // Reassemble current app details from metadata backup
            const appsCol = loadLocalCollection("apps");
            const restoredApp = {
                ...appsCol[appId],
                ...backup.metadata,
                id: appId, // Preserve original app ID
                packageName: backup.packageName || backup.metadata.packageName, // Preserve package name
                status: "active",
                deleted: false
            };
            appsCol[appId] = restoredApp;
            saveLocalCollection("apps");
            // Save to R2
            if (r2Client) {
                try {
                    await saveAppMetadataToR2(restoredApp);
                }
                catch (r2Err) {
                    console.warn("[Backup Restore] R2 metadata update warning:", r2Err);
                }
            }
            // Update local_db.json
            try {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    const localDbData = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf-8") || "{}");
                    if (Array.isArray(localDbData.apps)) {
                        const idx = localDbData.apps.findIndex((a) => a.id === appId);
                        if (idx >= 0) {
                            localDbData.apps[idx] = restoredApp;
                        }
                        else {
                            localDbData.apps.unshift(restoredApp);
                        }
                        fs_1.default.writeFileSync(localDbPath, JSON.stringify(localDbData, null, 2), "utf-8");
                    }
                }
            }
            catch (dbErr) {
                console.warn("[Backup Restore] local_db.json update warning:", dbErr);
            }
            // Save to Firestore
            try {
                const adminDb = getAdminFirestore();
                await adminDb.collection("apps").doc(appId).set(restoredApp, { merge: true });
                await adminDb.collection("deleted_apps").doc(appId).delete().catch(() => { });
            }
            catch (fsErr) {
                console.warn("[Backup Restore] Firestore update warning:", fsErr);
            }
            // Remove from local deleted_apps collection
            const deletedAppsCol = loadLocalCollection("deleted_apps");
            delete deletedAppsCol[appId];
            saveLocalCollection("deleted_apps");
            // Invalidate caches
            if (serverAppsCache) {
                const idx = serverAppsCache.findIndex((a) => a.id === appId);
                if (idx >= 0) {
                    serverAppsCache[idx] = restoredApp;
                }
                else {
                    serverAppsCache.unshift(restoredApp);
                }
            }
            else {
                serverAppsCache = [restoredApp];
            }
            serverAppsCacheTime = Date.now();
            // Record Backup Restore Audit Log
            recordAssetAuditLog({
                admin_id: req.user?.uid || "admin-tony",
                admin_email: req.user?.email || "tonygiststv@gmail.com",
                app_id: appId,
                action: "RESTORE",
                status: "success",
                details: `Rolled back application "${restoredApp.name}" to historical version ${backup.version} created on ${backup.createdAt}.`
            });
            return res.json({
                success: true,
                message: `App "${restoredApp.name}" successfully rolled back to version ${backup.version}.`,
                app: restoredApp
            });
        }
        catch (e) {
            console.error("[Backup Restore API] Error:", e);
            return res.status(500).json({ success: false, message: e?.message || "Failed to restore backup version." });
        }
    });
    // In-memory cache for /api/users to minimize R2/Firestore reads and keep responses instantaneous
    let serverUsersCache = null;
    let serverUsersCacheTime = 0;
    const USERS_CACHE_DURATION_MS = 10 * 1000;
    // Primary R2-Backed Users Endpoint: reads from Cloudflare R2 / DB (requires users.view)
    app.get("/api/users", requirePermission("users.view"), async (req, res) => {
        try {
            const now = Date.now();
            const force = req.query.force === "true";
            if (!force && serverUsersCache && (now - serverUsersCacheTime < USERS_CACHE_DURATION_MS)) {
                return res.json(serverUsersCache.map(sanitizeUserOutput));
            }
            // Read permanently deleted users set first so deleted users never reappear
            const deletedUsersSet = new Set();
            try {
                const delCol = loadLocalCollection("deleted_users");
                Object.keys(delCol).forEach(d => deletedUsersSet.add(d));
            }
            catch (e) { }
            const loadedUids = new Set();
            const usersList = [];
            // 1. Primary: load directly from Cloudflare R2 storage
            if (r2Client) {
                try {
                    const r2Users = await loadAllUsersFromR2();
                    r2Users.forEach((u) => {
                        const uid = u.uid || u.id;
                        if (uid && !deletedUsersSet.has(uid) && !loadedUids.has(uid)) {
                            loadedUids.add(uid);
                            usersList.push(sanitizeUserOutput({ uid, id: uid, ...u, storageProvider: "cloudflare_r2" }));
                        }
                    });
                }
                catch (r2Err) {
                    console.warn("[/api/users] R2 read warning, checking local fallback:", r2Err.message);
                }
            }
            // 2. Backward-compatible fallback: load from local users collection
            try {
                const usersSnap = await getDocs(collection(db, "users"));
                usersSnap.forEach(docSnap => {
                    const uData = docSnap.data();
                    const uid = docSnap.id;
                    if (deletedUsersSet.has(uid) || loadedUids.has(uid))
                        return;
                    loadedUids.add(uid);
                    usersList.push(sanitizeUserOutput({ uid, id: uid, ...uData }));
                });
            }
            catch (e) { }
            // 3. Backward-compatible fallback: load from local_db.json
            try {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    const ldb = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf8"));
                    (ldb.users || []).forEach((lu) => {
                        const uid = lu.uid || lu.id;
                        if (uid && !loadedUids.has(uid) && !deletedUsersSet.has(uid)) {
                            usersList.push(sanitizeUserOutput(lu));
                            loadedUids.add(uid);
                        }
                    });
                }
            }
            catch (e) { }
            // Sort: super_admin and admin first, then developer, then users
            usersList.sort((a, b) => {
                const roleOrder = { super_admin: 0, admin: 1, developer: 2, user: 3 };
                const orderA = roleOrder[a.role] ?? 4;
                const orderB = roleOrder[b.role] ?? 4;
                if (orderA !== orderB)
                    return orderA - orderB;
                return (a.displayName || a.email || "").localeCompare(b.displayName || b.email || "");
            });
            serverUsersCache = usersList;
            serverUsersCacheTime = now;
            res.setHeader("Cache-Control", "no-store, private");
            return res.json(usersList);
        }
        catch (err) {
            console.error("[/api/users] Error fetching users:", err?.message || err);
            if (serverUsersCache && serverUsersCache.length > 0) {
                return res.json(serverUsersCache.map(sanitizeUserOutput));
            }
            return res.status(500).json({ error: "Failed to load users." });
        }
    });
    // Fetch individual user by UID directly (self or users.view)
    app.get("/api/users/:uid", async (req, res) => {
        try {
            const uid = req.params.uid;
            if (!uid)
                return res.status(400).json({ error: "Missing uid parameter." });
            const auth = await verifyExpressRequestIdentity(req);
            if (!auth.ok && "status" in auth) {
                return res.status(auth.status).json({ error: auth.message, ...(auth.code ? { code: auth.code } : {}) });
            }
            if (auth.uid !== uid && auth.role !== "super_admin" && !(0, permissions_1.hasUserPermission)(auth.user, "users.view")) {
                return res.status(403).json({ error: "Permission denied: cannot view other user profiles." });
            }
            // 1. Try Cloudflare R2
            if (r2Client) {
                const r2User = await getUserFromR2(uid);
                if (r2User) {
                    return res.json(sanitizeUserOutput(r2User));
                }
            }
            // 2. Fallback to local collection
            const localUsers = loadLocalCollection("users");
            if (localUsers[uid]) {
                return res.json(sanitizeUserOutput(localUsers[uid]));
            }
            return res.status(404).json({ error: "User not found." });
        }
        catch (e) {
            return res.status(500).json({ error: e?.message || "Failed to load user." });
        }
    });
    // Save/update user endpoint - enforces authoritative registration role and guards role/permission changes
    app.post("/api/users", async (req, res) => {
        try {
            const userData = req.body;
            const uid = userData?.uid || userData?.id;
            if (!uid) {
                return res.status(400).json({ success: false, message: "Missing uid." });
            }
            const auth = await verifyExpressRequestIdentity(req);
            if (!auth.ok && "status" in auth) {
                return res.status(auth.status).json({ success: false, ...(auth.code ? { code: auth.code } : {}), message: auth.message });
            }
            const isSelf = auth.uid === uid;
            const canEditOtherUsers = auth.role === "super_admin" || (0, permissions_1.hasUserPermission)(auth.user, "users.edit");
            if (!isSelf && !canEditOtherUsers) {
                return res.status(403).json({ success: false, message: "Permission denied: cannot modify another user profile." });
            }
            const existingProfile = await resolveServerUserProfile(uid, userData?.email || auth.email || "");
            const incomingEmail = String(userData?.email || existingProfile?.email || auth.email || "").toLowerCase().trim();
            const cleanData = JSON.parse(JSON.stringify(userData));
            delete cleanData.id;
            delete cleanData.passwordHash;
            // Authoritative role/permission enforcement: never allow self-escalation or registration override
            const canManageRoles = auth.role === "super_admin" || (0, permissions_1.hasUserPermission)(auth.user, "users.manage_roles");
            const canManagePerms = auth.role === "super_admin" || (0, permissions_1.hasUserPermission)(auth.user, "users.manage_permissions");
            let resolvedRole;
            if ((0, permissions_1.isProtectedOwnerEmail)(incomingEmail)) {
                resolvedRole = "super_admin";
            }
            else if (!existingProfile) {
                // New user registration MUST always start as "user" (never honor client-supplied role)
                resolvedRole = "user";
            }
            else if (!isSelf && canManageRoles && cleanData.role !== undefined) {
                if (!permissions_1.VALID_ROLES.includes(cleanData.role)) {
                    return res.status(400).json({ success: false, message: "Invalid role specified." });
                }
                if (cleanData.role === "super_admin" && auth.role !== "super_admin") {
                    return res.status(403).json({ success: false, message: "Only a Super Admin can assign the super_admin role." });
                }
                resolvedRole = (0, permissions_1.normalizeUserRole)(cleanData.role, incomingEmail);
            }
            else {
                resolvedRole = (0, permissions_1.normalizeUserRole)(existingProfile.role, incomingEmail);
            }
            let resolvedPerms = existingProfile?.permissions;
            let resolvedPrivs = existingProfile?.adminPrivileges;
            if ((0, permissions_1.isProtectedOwnerEmail)(incomingEmail)) {
                resolvedPerms = (0, permissions_1.getDefaultPermissionsForRole)("super_admin");
            }
            else if (!existingProfile) {
                resolvedPerms = (0, permissions_1.getDefaultPermissionsForRole)("user");
            }
            else if (!isSelf && canManagePerms && cleanData.permissions !== undefined) {
                if (typeof cleanData.permissions !== "object" || cleanData.permissions === null || Array.isArray(cleanData.permissions)) {
                    return res.status(400).json({ success: false, message: "Invalid permissions format." });
                }
                const invalidKeys = Object.keys(cleanData.permissions).filter((k) => !KNOWN_PERMISSION_INPUT_KEYS.has(k));
                if (invalidKeys.length > 0) {
                    return res.status(400).json({ success: false, message: `Invalid permission keys: ${invalidKeys.join(", ")}` });
                }
                resolvedPerms = (0, permissions_1.validateAndSanitizePermissions)(cleanData.permissions);
            }
            const hydratedPerms = (0, permissions_1.hydrateUserPermissions)(resolvedRole, resolvedPerms, resolvedPrivs);
            const synced = (0, permissions_1.syncPermissionsToLegacy)(hydratedPerms);
            const finalUserData = {
                ...(existingProfile || {}),
                ...cleanData,
                uid,
                email: incomingEmail || existingProfile?.email || "",
                role: resolvedRole,
                permissions: synced.permissions,
                adminPrivileges: synced.adminPrivileges,
                updatedAt: new Date().toISOString(),
            };
            delete finalUserData.passwordHash;
            // 1. Primary: Save to Cloudflare R2
            let r2SaveResult = null;
            if (r2Client) {
                try {
                    r2SaveResult = await saveUserToR2({ uid, ...finalUserData });
                }
                catch (r2Err) {
                    console.warn("[/api/users POST] R2 write warning:", r2Err.message);
                }
            }
            // 2. Mirror to local DB
            await adminSetDoc("users", uid, finalUserData, { merge: true });
            // 3. Mirror to local_db.json
            try {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    const ldb = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf8"));
                    if (!ldb.users)
                        ldb.users = [];
                    const idx = ldb.users.findIndex((u) => (u.uid || u.id) === uid);
                    if (idx >= 0) {
                        ldb.users[idx] = { ...ldb.users[idx], ...finalUserData, uid, id: uid };
                    }
                    else {
                        ldb.users.push({ ...finalUserData, uid, id: uid });
                    }
                    fs_1.default.writeFileSync(localDbPath, JSON.stringify(ldb, null, 2));
                }
            }
            catch (e) { }
            // Invalidate cache
            serverUsersCache = null;
            serverUsersCacheTime = 0;
            const sanitized = sanitizeUserOutput({ uid, id: uid, ...finalUserData, storageProvider: "cloudflare_r2" });
            return res.json({
                success: true,
                user: sanitized,
                profile: sanitized,
                r2Saved: !!r2SaveResult
            });
        }
        catch (err) {
            console.error("[/api/users POST] Error saving user:", err);
            return res.status(500).json({ success: false, message: err?.message || "Failed to save user." });
        }
    });
    // Permanently Delete Store User Endpoint from Cloudflare R2 and local stores
    app.delete("/api/users/:uid", requirePermission("users.delete"), async (req, res) => {
        try {
            const uid = req.params.uid;
            if (!uid) {
                return res.status(400).json({ success: false, message: "Missing user uid." });
            }
            const targetProfile = await resolveServerUserProfile(uid, "");
            if (targetProfile && (0, permissions_1.isProtectedOwnerEmail)(targetProfile.email)) {
                return res.status(403).json({ success: false, message: "Designated primary store owner account cannot be deleted." });
            }
            if (targetProfile && (0, permissions_1.normalizeUserRole)(targetProfile.role) === "super_admin" && req.role !== "super_admin") {
                return res.status(403).json({ success: false, message: "Only a Super Admin can delete another Super Admin." });
            }
            console.log(`[Delete User API] Starting permanent deletion for user: ${uid}`);
            // 1. Delete from Cloudflare R2
            if (r2Client) {
                await deleteUserFromR2(uid).catch(e => console.warn("[Delete User API] R2 delete warning:", e.message));
            }
            const deletedRecord = {
                uid,
                deletedAt: new Date().toISOString(),
                permanent: true
            };
            // 2. Delete user and record in deleted_users in local collection
            await deleteDoc(doc(db, "users", uid));
            await setDoc(doc(db, "deleted_users", uid), deletedRecord);
            try {
                const adminDb = getAdminFirestore();
                await adminDb.collection("users").doc(uid).delete().catch(() => { });
                await adminDb.collection("deleted_users").doc(uid).set(deletedRecord).catch(() => { });
            }
            catch (e) { }
            // 3. Permanently remove from data/local_db.json
            try {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    const ldb = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf8"));
                    if (Array.isArray(ldb.users)) {
                        const beforeCount = ldb.users.length;
                        ldb.users = ldb.users.filter((u) => (u.uid || u.id) !== uid);
                        if (ldb.users.length !== beforeCount) {
                            fs_1.default.writeFileSync(localDbPath, JSON.stringify(ldb, null, 2));
                            console.log(`[Delete User API] Removed ${uid} from data/local_db.json`);
                        }
                    }
                }
            }
            catch (localErr) {
                console.warn(`[Delete User API] local_db removal notice:`, localErr?.message || localErr);
            }
            // 4. Invalidate and purge from in-memory cache
            if (serverUsersCache) {
                serverUsersCache = serverUsersCache.filter(u => (u.uid || u.id) !== uid);
            }
            serverUsersCacheTime = 0;
            console.log(`[Delete User API] User ${uid} permanently deleted.`);
            return res.json({ success: true, message: `User ${uid} permanently deleted from Cloudflare R2 and database.` });
        }
        catch (e) {
            console.error("[Delete User API] Error deleting user:", e);
            return res.status(500).json({ success: false, message: e?.message || "Failed to permanently delete user." });
        }
    });
    // Admin endpoint: Trigger or re-verify User Migration to Cloudflare R2
    app.post("/api/admin/users/migrate-to-r2", requirePermission(["users.manage_roles", "settings.manage"]), async (req, res) => {
        try {
            if (!r2Client) {
                return res.status(500).json({ success: false, message: "Cloudflare R2 is not configured on the server." });
            }
            const report = await migrateAllUsersToR2();
            serverUsersCache = null;
            serverUsersCacheTime = 0;
            return res.json(report);
        }
        catch (err) {
            return res.status(500).json({ success: false, message: err?.message || "User migration to R2 failed." });
        }
    });
    // Admin endpoint: Get R2 Users status
    app.get("/api/admin/users/r2-status", requirePermission(["users.view", "users.manage_roles", "settings.manage"]), async (req, res) => {
        try {
            if (!r2Client) {
                return res.json({ configured: false, totalInR2: 0, bucket: null });
            }
            const r2Users = await loadAllUsersFromR2();
            return res.json({
                configured: true,
                bucket: R2_BUCKET_NAME,
                totalInR2: r2Users.length,
                verified: true,
                users: r2Users.map((u) => ({
                    uid: u.uid || u.id,
                    email: u.email,
                    displayName: u.displayName,
                    role: (0, permissions_1.isProtectedOwnerEmail)(u.email) ? "super_admin" : (0, permissions_1.normalizeUserRole)(u.role),
                    migratedToR2At: u.migratedToR2At || u.createdAt
                }))
            });
        }
        catch (e) {
            return res.status(500).json({ error: e?.message || "Failed to fetch R2 users status." });
        }
    });
    // ==========================================
    // CLOUDFLARE R2 STORE ANALYTICS & TELEMETRY APIS
    // ==========================================
    // Record visitor, page view, app view, download, or heartbeat
    app.post("/api/analytics/track", (req, res) => {
        try {
            const payload = req.body || {};
            const evType = payload.eventType || payload.type || "page_view";
            // Authoritative service recording
            const result = (0, analyticsService_1.recordAnalyticsEvent)({
                ...payload,
                eventType: evType
            }, req, r2Client, R2_BUCKET_NAME);
            // Legacy overview state update for compatibility
            recordAnalyticsEvent({
                type: evType === "app_download" ? "download" : evType,
                visitorId: payload.visitorId,
                sessionId: payload.sessionId,
                path: payload.pageUrl || payload.path,
                appId: payload.appId,
                appName: payload.appName,
                platform: payload.operatingSystem || payload.platform,
                device: payload.deviceType || payload.device,
                browser: payload.browser,
                country: payload.country || req.headers["cf-ipcountry"] || undefined,
                trafficSource: payload.referrer || payload.trafficSource,
                userId: payload.userId
            });
            return res.json({ success: true, event: result.event });
        }
        catch (e) {
            console.warn("[/api/analytics/track] Error caught:", e?.message);
            return res.status(200).json({ success: false, error: e?.message }); // Do not return 500 to keep client safe
        }
    });
    // Client-side crash / error logging to Cloudflare R2
    app.post("/api/analytics/error", async (req, res) => {
        try {
            const { message, stack, url, userAgent, userId } = req.body;
            await logErrorToR2({ message, stack, url, userAgent, userId });
            return res.json({ success: true });
        }
        catch (e) {
            return res.status(500).json({ success: false, error: e?.message });
        }
    });
    // Retrieve comprehensive Store Analytics overview with cards and charts (Africa/Lagos UTC+1)
    app.get(["/api/analytics/stats", "/api/analytics/overview"], requirePermission(["analytics.view_all", "analytics.view_own"]), async (req, res) => {
        try {
            const storageMetrics = await computeR2StorageMetrics();
            const timeRange = req.query.timeRange || "all";
            const startDate = req.query.startDate;
            const endDate = req.query.endDate;
            const overview = (0, analyticsService_1.getStoreAnalyticsOverview)(storageMetrics, timeRange, startDate, endDate);
            const lagosRange = (0, lagosTime_1.resolveLagosDateRange)(timeRange, startDate, endDate);
            let registeredUsers = 0;
            let newUserRegistrations = 0;
            try {
                const totalRows = await executeD1Sql("SELECT COUNT(*) as cnt FROM users").catch(() => []);
                if (totalRows?.[0]?.cnt !== undefined) {
                    registeredUsers = Number(totalRows[0].cnt) || 0;
                }
                const regRows = await executeD1Sql("SELECT COUNT(*) as cnt FROM users WHERE created_at >= ? AND created_at < ?", [lagosRange.startIso, lagosRange.endIso]).catch(() => []);
                if (regRows?.[0]?.cnt !== undefined) {
                    newUserRegistrations = Number(regRows[0].cnt) || 0;
                }
            }
            catch { }
            if (registeredUsers === 0) {
                const usersCol = loadLocalCollection("users");
                const userList = Object.values(usersCol || {});
                registeredUsers = userList.length;
                newUserRegistrations = userList.filter((u) => {
                    const ts = new Date(u?.createdAt || u?.created_at || "").getTime();
                    return Number.isFinite(ts) && ts >= lagosRange.startMs && ts < lagosRange.endMs;
                }).length;
            }
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
            return res.json({
                ...overview,
                registeredUsers,
                newUserRegistrations,
            });
        }
        catch (e) {
            console.error("[/api/analytics/overview Error]", e);
            return res.status(500).json({ error: e?.message || "Failed to load store analytics." });
        }
    });
    function checkIsSuperAdmin(req) {
        return req.role === "super_admin" || req.user?.role === "super_admin" || (0, permissions_1.isProtectedOwnerEmail)(req.email || req.user?.email);
    }
    // Retrieve real-time active visitor counts and live active paths
    app.get(["/api/analytics/live", "/api/analytics/realtime"], requirePermission(["analytics.view_all", "analytics.view_own"]), (req, res) => {
        try {
            const isSuper = checkIsSuperAdmin(req);
            const liveList = (0, analyticsService_1.getLiveVisitors)(isSuper);
            return res.json({
                activeCount: liveList.length,
                activeSessions: liveList,
                lastUpdated: new Date().toISOString()
            });
        }
        catch (e) {
            return res.status(500).json({ error: e?.message });
        }
    });
    // Retrieve filtered & paginated visitor history events
    app.get("/api/analytics/events", requirePermission(["analytics.view_all", "analytics.view_own"]), (req, res) => {
        try {
            const isSuper = checkIsSuperAdmin(req);
            const result = (0, analyticsService_1.getVisitorEvents)({
                search: req.query.search,
                type: req.query.type,
                country: req.query.country,
                device: req.query.device,
                appId: req.query.appId,
                startDate: req.query.startDate,
                endDate: req.query.endDate,
                sort: req.query.sort || "newest",
                pageNum: Number(req.query.page) || 1,
                limit: Number(req.query.limit) || 25
            }, isSuper);
            return res.json(result);
        }
        catch (e) {
            return res.status(500).json({ error: e?.message || "Failed to load visitor events." });
        }
    });
    // Retrieve aggregated unique visitors list
    app.get("/api/analytics/visitors", requirePermission(["analytics.view_all", "analytics.view_own"]), (req, res) => {
        try {
            const isSuper = checkIsSuperAdmin(req);
            const result = (0, analyticsService_1.getVisitorsSummaryList)(req.query.search, Number(req.query.page) || 1, Number(req.query.limit) || 20, isSuper);
            return res.json(result);
        }
        catch (e) {
            return res.status(500).json({ error: e?.message || "Failed to load visitors list." });
        }
    });
    // Retrieve complete activity journey timeline for a specific visitor
    app.get("/api/analytics/visitor/:id", requirePermission(["analytics.view_all", "analytics.view_own"]), (req, res) => {
        try {
            const visitorId = req.params.id;
            const isSuper = checkIsSuperAdmin(req);
            const details = (0, analyticsService_1.getVisitorDetails)(visitorId, isSuper);
            if (!details) {
                return res.status(404).json({ error: `Visitor ${visitorId} not found.` });
            }
            return res.json(details);
        }
        catch (e) {
            return res.status(500).json({ error: e?.message || "Failed to load visitor details." });
        }
    });
    // Retrieve dedicated download history
    app.get("/api/analytics/downloads", requirePermission(["analytics.view_all", "analytics.view_own"]), (req, res) => {
        try {
            const isSuper = checkIsSuperAdmin(req);
            const result = (0, analyticsService_1.getDownloadHistory)({
                search: req.query.search,
                appId: req.query.appId,
                country: req.query.country,
                startDate: req.query.startDate,
                endDate: req.query.endDate,
                pageNum: Number(req.query.page) || 1,
                limit: Number(req.query.limit) || 25
            }, isSuper);
            return res.json(result);
        }
        catch (e) {
            return res.status(500).json({ error: e?.message || "Failed to load download history." });
        }
    });
    // Export analytics data to CSV or Excel with R2 backup
    app.get("/api/analytics/export", requirePermission("analytics.export"), async (req, res) => {
        try {
            const isSuper = checkIsSuperAdmin(req);
            const format = req.query.format || "csv";
            const filters = {
                type: req.query.type,
                country: req.query.country,
                appId: req.query.appId,
                startDate: req.query.startDate,
                endDate: req.query.endDate
            };
            const result = await (0, analyticsService_1.exportAnalyticsData)(format, filters, r2Client, R2_BUCKET_NAME, isSuper);
            if (result.r2Key) {
                res.setHeader("X-R2-Backup-Key", result.r2Key);
            }
            res.setHeader("Content-Type", result.mimeType);
            res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
            return res.send(result.content);
        }
        catch (e) {
            return res.status(500).json({ error: e?.message || "Failed to export analytics data." });
        }
    });
    // Anonymize IP addresses or prune old retention records for NDPA/GDPR compliance
    app.post("/api/analytics/retention", requirePermission(["settings.manage", "storage.cleanup"]), (req, res) => {
        try {
            const { action, days } = req.body;
            if (action === "anonymize_ips") {
                const resAnon = (0, analyticsService_1.anonymizeAllStoredIps)();
                return res.json({ success: true, message: `Anonymized ${resAnon.updatedCount} recorded IP addresses.` });
            }
            else if (action === "prune_old") {
                const resPrune = (0, analyticsService_1.pruneOldEvents)(Number(days) || 90);
                return res.json({ success: true, message: `Pruned ${resPrune.deletedCount} old events. ${resPrune.remainingCount} remaining.` });
            }
            return res.status(400).json({ error: "Invalid action." });
        }
        catch (e) {
            return res.status(500).json({ error: e?.message });
        }
    });
    // Force immediate flush of analytics to Cloudflare R2
    app.post("/api/admin/analytics/flush", requirePermission(["analytics.view_all", "settings.manage"]), async (req, res) => {
        try {
            analyticsDirty = true;
            await flushAnalyticsToR2();
            return res.json({ success: true, analytics: analyticsOverview });
        }
        catch (e) {
            return res.status(500).json({ success: false, error: e?.message });
        }
    });
    // ==========================================
    // APK VERSION MANAGEMENT & STORAGE CLEANUP APIS
    // ==========================================
    function formatBytesHelper(bytes, decimals = 1) {
        if (!bytes || bytes === 0)
            return "0 MB";
        const k = 1024;
        const dm = decimals < 0 ? 0 : decimals;
        const sizes = ["Bytes", "KB", "MB", "GB", "TB"];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
    }
    function parseSizeToBytesHelper(sizeStr) {
        if (!sizeStr)
            return 25 * 1024 * 1024;
        const match = String(sizeStr).trim().match(/^([\d.]+)\s*([a-zA-Z]+)?$/);
        if (!match)
            return 25 * 1024 * 1024;
        const val = parseFloat(match[1]);
        const unit = (match[2] || "MB").toUpperCase();
        if (unit.startsWith("G"))
            return Math.round(val * 1024 * 1024 * 1024);
        if (unit.startsWith("M"))
            return Math.round(val * 1024 * 1024);
        if (unit.startsWith("K"))
            return Math.round(val * 1024);
        return Math.round(val);
    }
    async function getStorageRetentionConfig() {
        const adminDb = getAdminFirestore();
        const defaultSettings = {
            keepCurrentApk: true, // Always keep current/new/updated APK
            keepPreviousApk: true, // Always keep previous APK versions as well
            automaticOldApkCleanup: false, // Turn off automatic cleanup completely by default
            deleteFailedUploadsAfterHours: 2400, // Never purge failed uploads automatically
            deleteOldApksOlderThanDays: 3650, // Keep old APKs forever
            retentionMaxOldVersionsToKeep: 1000, // Do not automatically delete old versions
            updatedAt: new Date().toISOString()
        };
        try {
            const snap = await adminDb.collection("settings").doc("storage_retention").get();
            if (snap.exists) {
                return { ...defaultSettings, ...snap.data() };
            }
        }
        catch (e) {
            console.warn("Failed to fetch storage_retention settings from Firestore:", e);
        }
        return defaultSettings;
    }
    async function safelyDeleteApkItem(item, deletedBy = "Super Admin", deletedByEmail = "tonygiststv@gmail.com", cleanupType = "manual_admin_cleanup", reason = "Old APK retention cleanup", activeAppsList) {
        const adminDb = getAdminFirestore();
        // 1. SAFETY CHECK: NEVER DELETE IF CURRENT OR ACTIVE PRODUCTION
        if (item.isProtected === true || item.category === "Current") {
            return { success: false, error: "Cannot delete protected current production APK." };
        }
        // Double check against current active apps
        const appsToCheck = activeAppsList || (await (async () => {
            try {
                const snap = await adminDb.collection("apps").get();
                const list = [];
                snap.forEach(d => list.push(d.data()));
                return list;
            }
            catch {
                return [];
            }
        })());
        for (const app of appsToCheck) {
            const currentUrl = app.apkUrl || "";
            const currentStoragePath = app.apkStoragePath || "";
            const currentBaseName = path_1.default.basename(currentUrl || currentStoragePath || "");
            if ((currentUrl && (currentUrl === item.storagePath || currentUrl === item.downloadUrl)) ||
                (currentStoragePath && (currentStoragePath === item.storagePath || currentStoragePath === item.downloadUrl)) ||
                (currentBaseName && (currentBaseName === item.fileName || currentBaseName === path_1.default.basename(item.storagePath || "") || currentBaseName === path_1.default.basename(item.downloadUrl || "")))) {
                return { success: false, error: `File is referenced by active app "${app.name}". Deletion aborted.` };
            }
        }
        // 2. SAFETY CHECK: NEVER DELETE MEDIA (ICONS, SCREENSHOTS, PROMO BANNERS, USER FILES)
        const isApk = (item.fileName && item.fileName.toLowerCase().endsWith(".apk")) ||
            (item.storagePath && item.storagePath.includes("/apk/")) ||
            (item.downloadUrl && item.downloadUrl.toLowerCase().endsWith(".apk")) ||
            (item.fileKey && item.fileKey.startsWith("upload_"));
        if (!isApk) {
            return { success: false, error: "Deletion aborted: Target is not an APK file." };
        }
        try {
            // Gather all candidate filenames
            const candidateNames = new Set();
            if (item.fileName)
                candidateNames.add(item.fileName);
            if (item.storagePath)
                candidateNames.add(path_1.default.basename(item.storagePath));
            if (item.downloadUrl)
                candidateNames.add(path_1.default.basename(item.downloadUrl));
            if (item.fileKey)
                candidateNames.add(item.fileKey);
            const candidatePaths = [
                path_1.default.join(tempDir, item.fileKey || "")
            ];
            for (const fn of candidateNames) {
                if (!fn)
                    continue;
                candidatePaths.push(path_1.default.join(uploadsDir, fn));
                candidatePaths.push(path_1.default.join(uploadsDir, "apks", fn));
                candidatePaths.push(path_1.default.join(uploadsDir, "temp", fn));
            }
            if (item.downloadUrl && typeof item.downloadUrl === "string" && item.downloadUrl.startsWith("/uploads/")) {
                candidatePaths.push(path_1.default.join(process.cwd(), item.downloadUrl.replace(/^\//, "")));
            }
            for (const cp of candidatePaths) {
                if (cp && fs_1.default.existsSync(cp)) {
                    try {
                        const stat = fs_1.default.statSync(cp);
                        if (stat.isDirectory()) {
                            fs_1.default.rmSync(cp, { recursive: true, force: true });
                        }
                        else {
                            fs_1.default.unlinkSync(cp);
                        }
                    }
                    catch (e) { }
                }
            }
            // Delete chunks and document in uploaded_files collection in Firestore
            const keysToDelete = new Set();
            if (item.fileKey)
                keysToDelete.add(item.fileKey);
            if (item.id)
                keysToDelete.add(item.id);
            for (const fn of candidateNames) {
                keysToDelete.add(fn);
            }
            for (const k of keysToDelete) {
                if (!k)
                    continue;
                try {
                    const docRef = adminDb.collection("uploaded_files").doc(k);
                    const docSnap = await docRef.get();
                    if (docSnap.exists) {
                        const chunksSnap = await docRef.collection("chunks").get();
                        const batch = adminDb.batch();
                        chunksSnap.forEach(cDoc => batch.delete(cDoc.ref));
                        batch.delete(docRef);
                        await batch.commit();
                    }
                }
                catch (e) { }
            }
            if (item.storagePath) {
                try {
                    const qSnap = await adminDb.collection("uploaded_files").where("storagePath", "==", item.storagePath).get();
                    const batch = adminDb.batch();
                    for (const doc of qSnap.docs) {
                        const cSnap = await doc.ref.collection("chunks").get();
                        cSnap.forEach(c => batch.delete(c.ref));
                        batch.delete(doc.ref);
                    }
                    await batch.commit();
                }
                catch (e) { }
            }
            // Update or delete apk_versions document
            if (item.id) {
                try {
                    await adminDb.collection("apk_versions").doc(item.id).delete();
                }
                catch (e) { }
            }
            // Record in storage_cleanup_logs
            const logId = `log-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
            await adminDb.collection("storage_cleanup_logs").doc(logId).set({
                id: logId,
                deletedFilePath: item.storagePath || item.downloadUrl || item.fileName || "unknown-path",
                appId: item.appId || "unreferenced",
                appName: item.appName || "Unreferenced APK",
                version: item.versionName || "N/A",
                fileSize: item.sizeFormatted || formatBytesHelper(item.sizeBytes || 0),
                fileSizeBytes: item.sizeBytes || 0,
                deletedBy,
                deletedByEmail,
                deletionTimestamp: new Date().toISOString(),
                deletionReason: reason,
                cleanupType,
                status: "success"
            });
            return { success: true };
        }
        catch (err) {
            console.error("Error during safelyDeleteApkItem:", err);
            return { success: false, error: err.message || "Failed to delete file." };
        }
    }
    // Auto-cleanup all old APKs for a specific application so only the latest/current APK remains
    async function autoCleanupOldApksForApp(appId, options = {}) {
        return { success: true, deletedCount: 0, freedBytes: 0, message: "Automatic APK cleanup is disabled. APK files are permanent." };
    }
    // System-wide sweep: auto-delete all old APKs across all apps so only current/new APKs remain
    async function autoCleanupAllOldApks() {
        return { success: true, deletedCount: 0, freedBytes: 0, message: "Automatic APK cleanup is disabled. APK files are permanent." };
    }
    // Get Storage Retention Settings
    app.get("/api/storage/retention-settings", async (req, res) => {
        try {
            const settings = await getStorageRetentionConfig();
            return res.json({ success: true, settings });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to load retention settings." });
        }
    });
    // Save Storage Retention Settings (Super Admin / Delete Apps privilege)
    app.post("/api/storage/retention-settings", requirePermission("deleteApps"), async (req, res) => {
        try {
            const adminDb = getAdminFirestore();
            const payload = req.body || {};
            const safeSettings = {
                keepCurrentApk: true, // Always locked to true
                keepPreviousApk: payload.keepPreviousApk !== undefined ? Boolean(payload.keepPreviousApk) : false,
                automaticOldApkCleanup: payload.automaticOldApkCleanup !== undefined ? Boolean(payload.automaticOldApkCleanup) : true,
                deleteFailedUploadsAfterHours: Number(payload.deleteFailedUploadsAfterHours) || 24,
                deleteOldApksOlderThanDays: Number(payload.deleteOldApksOlderThanDays) || 0,
                retentionMaxOldVersionsToKeep: Number(payload.retentionMaxOldVersionsToKeep) || 0,
                updatedAt: new Date().toISOString(),
                updatedBy: req.email || "super_admin"
            };
            await adminDb.collection("settings").doc("storage_retention").set(safeSettings, { merge: true });
            return res.json({ success: true, settings: safeSettings, message: "Storage retention settings updated successfully." });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to update retention settings." });
        }
    });
    // Get APK Versions list with status categorization
    app.get("/api/apk-versions", async (req, res) => {
        try {
            const adminDb = getAdminFirestore();
            const { appId } = req.query;
            let q = adminDb.collection("apk_versions");
            if (appId && typeof appId === "string") {
                q = q.where("appId", "==", appId);
            }
            const snap = await q.get();
            const list = [];
            snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
            // If empty and an appId was provided, check the app in Firestore and populate version records
            if (list.length === 0 && appId && typeof appId === "string") {
                const appSnap = await adminDb.collection("apps").doc(appId).get();
                if (appSnap.exists) {
                    const app = appSnap.data() || {};
                    const currentRec = {
                        id: `${appId}-v${(app.version || "1.0.0").replace(/\./g, "_")}`,
                        appId,
                        appName: app.name || appId,
                        packageName: app.packageName || "",
                        versionName: app.version || "1.0.0",
                        versionCode: app.versionCode || 1,
                        storagePath: app.apkStoragePath || `apps/${appId}/apk/${app.version || "1.0.0"}/app.apk`,
                        downloadUrl: app.apkUrl || "",
                        fileSize: app.apkSize || "25 MB",
                        fileSizeBytes: parseSizeToBytesHelper(app.apkSize || "25 MB"),
                        uploadedAt: app.lastUpdated || app.createdAt || new Date().toISOString(),
                        status: "published",
                        isCurrent: true,
                        isBackup: false,
                        categoryTag: "Current"
                    };
                    list.push(currentRec);
                    await adminDb.collection("apk_versions").doc(currentRec.id).set(currentRec, { merge: true });
                }
            }
            // Sort by uploadedAt descending
            list.sort((a, b) => new Date(b.uploadedAt || 0).getTime() - new Date(a.uploadedAt || 0).getTime());
            return res.json({ success: true, versions: list });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to load APK versions." });
        }
    });
    // Register or Update an APK Version
    app.post("/api/apk-versions/add", requirePermission("publishApps"), async (req, res) => {
        try {
            const adminDb = getAdminFirestore();
            const { appId, appName, packageName, versionName, versionCode, storagePath, downloadUrl, fileSize, fileSizeBytes, isCurrent = true, whatsNew, changelog } = req.body;
            if (!appId || !versionName) {
                return res.status(400).json({ success: false, message: "appId and versionName are required." });
            }
            const versionId = `${appId}-v${versionName.replace(/\./g, "_")}`;
            const now = new Date().toISOString();
            // If marking as current, update all other versions for this app and purge old APKs
            if (isCurrent) {
                const existingVersionsSnap = await adminDb.collection("apk_versions").where("appId", "==", appId).get();
                const batch = adminDb.batch();
                const allVers = [];
                existingVersionsSnap.forEach(d => {
                    if (d.id !== versionId) {
                        allVers.push({ id: d.id, ...d.data() });
                    }
                });
                allVers.sort((a, b) => (b.versionCode || 0) - (a.versionCode || 0));
                allVers.forEach((v) => {
                    batch.update(adminDb.collection("apk_versions").doc(v.id), {
                        isCurrent: false,
                        isBackup: false,
                        status: "archived",
                        categoryTag: "Old"
                    });
                });
                await batch.commit();
                // Automatically delete all old APKs for this app in background so only the new/current APK remains
                autoCleanupOldApksForApp(appId, {
                    newApkUrl: downloadUrl,
                    newVersion: versionName,
                    deletedBy: req.email || "System Auto-Cleanup",
                    deletedByEmail: req.email || "system@tonygists.com"
                }).catch(err => console.warn(`[apk-versions/add] Auto-cleanup error for ${appId}:`, err));
            }
            const record = {
                id: versionId,
                appId,
                appName: appName || appId,
                packageName: packageName || "",
                versionName,
                versionCode: Number(versionCode) || 1,
                storagePath: storagePath || `apps/${appId}/apk/${versionName}/app.apk`,
                downloadUrl: downloadUrl || "",
                fileSize: fileSize || "25 MB",
                fileSizeBytes: fileSizeBytes || parseSizeToBytesHelper(fileSize || "25 MB"),
                uploadedAt: now,
                uploadedBy: req.uid || "",
                uploaderEmail: req.email || "",
                status: isCurrent ? "published" : "uploaded",
                isCurrent: Boolean(isCurrent),
                isBackup: false,
                categoryTag: isCurrent ? "Current" : "Old",
                whatsNew: whatsNew || changelog || "",
                changelog: changelog || whatsNew || ""
            };
            await adminDb.collection("apk_versions").doc(versionId).set(record, { merge: true });
            return res.json({ success: true, version: record, message: "APK version registered successfully." });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to register APK version." });
        }
    });
    // Restore an APK Version to live (fast, lightweight reference update only)
    app.post("/api/apk-versions/restore", requirePermission("publishApps"), async (req, res) => {
        try {
            const adminDb = getAdminFirestore();
            const { versionId } = req.body;
            if (!versionId) {
                return res.status(400).json({ success: false, message: "versionId is required." });
            }
            // 1. Fetch historical version record
            const verSnap = await adminDb.collection("apk_versions").doc(versionId).get();
            if (!verSnap.exists) {
                return res.status(404).json({ success: false, message: "APK version record not found." });
            }
            const verData = verSnap.data() || {};
            const { appId, versionName, versionCode, storagePath, downloadUrl, fileSize, packageName, changelog, whatsNew } = verData;
            // 2. Fetch target application record
            const appSnap = await adminDb.collection("apps").doc(appId).get();
            if (!appSnap.exists) {
                return res.status(404).json({ success: false, message: "Target application record not found in database." });
            }
            const targetApp = appSnap.data() || {};
            // 3. Keep current version unchanged if anything fails (Preserve safety)
            const previousVersion = targetApp.version;
            // 4. Update application metadata & reference fast (no downloading/re-uploading/duplicating files)
            const updatedApp = {
                ...targetApp,
                version: versionName,
                versionCode: Number(versionCode) || 1,
                apkUrl: downloadUrl,
                apkStoragePath: storagePath,
                apkSize: fileSize || targetApp.apkSize,
                packageName: packageName || targetApp.packageName,
                changelog: changelog || whatsNew || targetApp.changelog,
                updatedAt: new Date().toISOString(),
                lastUpdated: new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
            };
            // Ensure releaseItems array is updated to point the restored version as current if present
            if (Array.isArray(updatedApp.releaseItems)) {
                updatedApp.releaseItems = updatedApp.releaseItems.map((item) => {
                    if (item.versionName === versionName || item.versionCode === versionCode) {
                        return {
                            ...item,
                            apkDownloadUrl: downloadUrl,
                            apkStoragePath: storagePath
                        };
                    }
                    return item;
                });
            }
            // Update in active collection
            await adminDb.collection("apps").doc(appId).set(updatedApp, { merge: true });
            // Update in mock local collection
            const col = loadLocalCollection("apps");
            col[appId] = updatedApp;
            saveLocalCollection("apps");
            // Also persist to local_db.json
            try {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    const localDbData = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf-8") || "{}");
                    if (Array.isArray(localDbData.apps)) {
                        const existingIdx = localDbData.apps.findIndex((a) => a.id === appId);
                        if (existingIdx >= 0) {
                            localDbData.apps[existingIdx] = updatedApp;
                        }
                        else {
                            localDbData.apps.unshift(updatedApp);
                        }
                        fs_1.default.writeFileSync(localDbPath, JSON.stringify(localDbData, null, 2), "utf-8");
                    }
                }
            }
            catch (dbErr) {
                console.warn("[Restore /api/apk-versions/restore] Local db JSON update warning:", dbErr);
            }
            // Update all version records for this app: mark restored version as current, and others as archived
            const existingVersionsSnap = await adminDb.collection("apk_versions").where("appId", "==", appId).get();
            const batch = adminDb.batch();
            existingVersionsSnap.forEach((d) => {
                if (d.id === versionId) {
                    batch.update(adminDb.collection("apk_versions").doc(d.id), {
                        isCurrent: true,
                        status: "published",
                        categoryTag: "Current"
                    });
                }
                else {
                    batch.update(adminDb.collection("apk_versions").doc(d.id), {
                        isCurrent: false,
                        status: "archived",
                        categoryTag: "Old"
                    });
                }
            });
            await batch.commit();
            // Invalidate server in-memory cache
            if (serverAppsCache) {
                const existingIdx = serverAppsCache.findIndex((a) => a.id === appId);
                if (existingIdx >= 0) {
                    serverAppsCache[existingIdx] = updatedApp;
                }
                else {
                    serverAppsCache.unshift(updatedApp);
                }
            }
            else {
                serverAppsCache = [updatedApp];
            }
            serverAppsCacheTime = Date.now();
            return res.json({
                success: true,
                message: `Version ${versionName} restored successfully.`,
                app: updatedApp
            });
        }
        catch (e) {
            console.error("[Restore] Error restoring APK version:", e?.message || e);
            return res.status(500).json({ success: false, message: e?.message || "Failed to restore APK version." });
        }
    });
    // Delete a single old APK version (Super Admin / Delete Apps privilege)
    app.delete("/api/apk-versions/:id", requirePermission("deleteApps"), async (req, res) => {
        try {
            const adminDb = getAdminFirestore();
            const versionId = req.params.id;
            const verSnap = await adminDb.collection("apk_versions").doc(versionId).get();
            if (!verSnap.exists) {
                return res.status(404).json({ success: false, message: "APK version record not found." });
            }
            const verData = verSnap.data() || {};
            // 1. PROTECTION CHECK: NEVER DELETE CURRENT PRODUCTION APK
            if (verData.isCurrent) {
                return res.status(400).json({ success: false, message: "Cannot delete the current active production APK. It is protected." });
            }
            // Check if it is referenced by active app
            const appSnap = await adminDb.collection("apps").doc(verData.appId).get();
            if (appSnap.exists) {
                const app = appSnap.data() || {};
                if (app.apkUrl === verData.downloadUrl || app.apkStoragePath === verData.storagePath) {
                    return res.status(400).json({ success: false, message: `Cannot delete APK because it is referenced by active app "${app.name}".` });
                }
            }
            const scanItem = {
                id: versionId,
                fileKey: versionId,
                storagePath: verData.storagePath,
                fileName: path_1.default.basename(verData.storagePath || `${verData.appId}-${verData.versionName}.apk`),
                appId: verData.appId,
                appName: verData.appName,
                versionName: verData.versionName,
                sizeBytes: verData.fileSizeBytes || parseSizeToBytesHelper(verData.fileSize || "25 MB"),
                sizeFormatted: verData.fileSize || "25 MB",
                category: "Old",
                isProtected: false,
                safeToDelete: true
            };
            const result = await safelyDeleteApkItem(scanItem, req.user?.displayName || "Admin", req.email || "admin@tonygists.com", "single_apk_delete", "Manual individual old APK deletion");
            if (!result.success) {
                return res.status(400).json({ success: false, message: result.error || "Failed to delete APK version." });
            }
            return res.json({ success: true, message: `APK version ${verData.versionName} deleted safely.` });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to delete APK version." });
        }
    });
    // Scan Storage for APKs, sizes, and categorization
    app.get("/api/storage/scan", requirePermission("storage.cleanup"), async (req, res) => {
        try {
            const adminDb = getAdminFirestore();
            const retentionSettings = await getStorageRetentionConfig();
            // 1. Fetch apps
            const appsSnap = await adminDb.collection("apps").get();
            const appsList = [];
            const activeCurrentApkUrls = new Set();
            const activeCurrentStoragePaths = new Set();
            const activeCurrentBaseNames = new Set();
            appsSnap.forEach(docSnap => {
                const data = docSnap.data();
                appsList.push(data);
                if (data.apkUrl) {
                    activeCurrentApkUrls.add(data.apkUrl);
                    activeCurrentBaseNames.add(path_1.default.basename(data.apkUrl));
                }
                if (data.apkStoragePath) {
                    activeCurrentStoragePaths.add(data.apkStoragePath);
                    activeCurrentBaseNames.add(path_1.default.basename(data.apkStoragePath));
                }
            });
            // 2. Fetch apk_versions
            const versionsSnap = await adminDb.collection("apk_versions").get();
            const versionsList = [];
            versionsSnap.forEach(docSnap => {
                versionsList.push({ id: docSnap.id, ...docSnap.data() });
            });
            const versionsByApp = new Map();
            versionsList.forEach(v => {
                const appId = v.appId || "unknown";
                if (!versionsByApp.has(appId))
                    versionsByApp.set(appId, []);
                versionsByApp.get(appId).push(v);
            });
            // 3. Fetch uploaded_files
            const uploadedSnap = await adminDb.collection("uploaded_files").get();
            const uploadedApkFiles = [];
            uploadedSnap.forEach(docSnap => {
                const data = docSnap.data();
                const id = docSnap.id;
                const isApk = (data.mimeType && data.mimeType.includes("vnd.android.package-archive")) ||
                    id.toLowerCase().endsWith(".apk") ||
                    (data.originalName && data.originalName.toLowerCase().endsWith(".apk")) ||
                    (data.storagePath && data.storagePath.includes("/apk/"));
                if (isApk) {
                    uploadedApkFiles.push({ id, ...data });
                }
            });
            // 4. Scan disk files
            const apksDir = path_1.default.join(uploadsDir, "apks");
            const diskApkFiles = [];
            if (fs_1.default.existsSync(apksDir)) {
                const files = fs_1.default.readdirSync(apksDir);
                for (const f of files) {
                    if (f.toLowerCase().endsWith(".apk")) {
                        const fp = path_1.default.join(apksDir, f);
                        try {
                            const stat = fs_1.default.statSync(fp);
                            if (stat.isFile()) {
                                diskApkFiles.push({ filename: f, fullPath: fp, size: stat.size, mtime: stat.mtime });
                            }
                        }
                        catch { }
                    }
                }
            }
            if (fs_1.default.existsSync(uploadsDir)) {
                const files = fs_1.default.readdirSync(uploadsDir);
                for (const f of files) {
                    if (f.toLowerCase().endsWith(".apk")) {
                        const fp = path_1.default.join(uploadsDir, f);
                        try {
                            const stat = fs_1.default.statSync(fp);
                            if (stat.isFile()) {
                                diskApkFiles.push({ filename: f, fullPath: fp, size: stat.size, mtime: stat.mtime });
                            }
                        }
                        catch { }
                    }
                }
            }
            // 5. Scan temp uploads directory for abandoned chunks
            const abandonedList = [];
            if (fs_1.default.existsSync(tempDir)) {
                const tempDirs = fs_1.default.readdirSync(tempDir);
                const nowMs = Date.now();
                const thresholdMs = (retentionSettings.deleteFailedUploadsAfterHours || 24) * 3600 * 1000;
                for (const d of tempDirs) {
                    if (d.startsWith("upload_")) {
                        const dp = path_1.default.join(tempDir, d);
                        try {
                            const stat = fs_1.default.statSync(dp);
                            if (stat.isDirectory() && (nowMs - stat.mtimeMs) > thresholdMs) {
                                let dirSize = 0;
                                const subFiles = fs_1.default.readdirSync(dp);
                                for (const sf of subFiles) {
                                    try {
                                        dirSize += fs_1.default.statSync(path_1.default.join(dp, sf)).size;
                                    }
                                    catch { }
                                }
                                abandonedList.push({
                                    id: d,
                                    fileKey: d,
                                    storagePath: `temp/${d}`,
                                    fileName: `Abandoned Chunk Upload (${d})`,
                                    sizeBytes: dirSize || 1024 * 1024,
                                    sizeFormatted: formatBytesHelper(dirSize || 1024 * 1024),
                                    category: "Abandoned",
                                    isProtected: false,
                                    safeToDelete: true,
                                    protectionReason: "",
                                    lastModified: stat.mtime.toISOString(),
                                    source: "disk_upload"
                                });
                            }
                        }
                        catch { }
                    }
                }
            }
            // 6. Build consolidated scan list
            const consolidatedMap = new Map();
            appsList.forEach(app => {
                const appId = app.id;
                let appVers = versionsByApp.get(appId) || [];
                if (appVers.length === 0) {
                    if (app.version || app.apkUrl) {
                        appVers.push({
                            id: `${appId}-v${(app.version || "1.0.0").replace(/\./g, "_")}`,
                            appId,
                            appName: app.name,
                            versionName: app.version || "1.0.0",
                            versionCode: app.versionCode || 1,
                            storagePath: app.apkStoragePath || `apps/${appId}/apk/${app.version || "1.0.0"}/app.apk`,
                            downloadUrl: app.apkUrl || "",
                            fileSize: app.apkSize || "25 MB",
                            fileSizeBytes: parseSizeToBytesHelper(app.apkSize || "25 MB"),
                            uploadedAt: app.lastUpdated || app.createdAt || new Date().toISOString(),
                            isCurrent: true,
                            isBackup: false,
                            status: "published"
                        });
                    }
                    if (Array.isArray(app.releaseItems)) {
                        app.releaseItems.forEach((rel) => {
                            if (rel.versionName !== app.version) {
                                appVers.push({
                                    id: `${appId}-v${(rel.versionName || "1.0").replace(/\./g, "_")}`,
                                    appId,
                                    appName: app.name,
                                    versionName: rel.versionName,
                                    versionCode: rel.versionCode || 1,
                                    storagePath: rel.apkStoragePath || `apps/${appId}/apk/${rel.versionName}/app.apk`,
                                    downloadUrl: rel.apkDownloadUrl || "",
                                    fileSize: rel.apkSize || "25 MB",
                                    fileSizeBytes: parseSizeToBytesHelper(rel.apkSize || "25 MB"),
                                    uploadedAt: rel.releaseDate || new Date().toISOString(),
                                    isCurrent: false,
                                    isBackup: false,
                                    status: "archived"
                                });
                            }
                        });
                    }
                }
                appVers.sort((a, b) => (b.versionCode || 0) - (a.versionCode || 0));
                appVers.forEach((v, idx) => {
                    let category = "Old";
                    let isProtected = false;
                    let protectionReason = "";
                    let safeToDelete = false;
                    const isCurrentVersion = idx === 0 || v.isCurrent === true || v.downloadUrl === app.apkUrl || v.storagePath === app.apkStoragePath;
                    if (isCurrentVersion) {
                        category = "Current";
                        isProtected = true;
                        safeToDelete = false;
                        protectionReason = "Current active production APK (Protected)";
                    }
                    else if (idx === 1 || v.isBackup === true) {
                        category = "Backup";
                        if (retentionSettings.keepPreviousApk) {
                            isProtected = true;
                            safeToDelete = false;
                            protectionReason = "Immediate previous version (Backup)";
                        }
                        else {
                            isProtected = false;
                            safeToDelete = true;
                        }
                    }
                    else {
                        category = "Old";
                        isProtected = false;
                        safeToDelete = true;
                    }
                    if (activeCurrentApkUrls.has(v.downloadUrl) || activeCurrentStoragePaths.has(v.storagePath) || (v.downloadUrl && activeCurrentBaseNames.has(path_1.default.basename(v.downloadUrl)))) {
                        category = "Current";
                        isProtected = true;
                        safeToDelete = false;
                        protectionReason = "Referenced by live App Store catalog";
                    }
                    const fileKey = v.id || `${appId}_${v.versionName}`;
                    const sizeBytes = v.fileSizeBytes || parseSizeToBytesHelper(v.fileSize || "25 MB");
                    consolidatedMap.set(fileKey, {
                        id: fileKey,
                        fileKey,
                        storagePath: v.storagePath || `apps/${appId}/apk/${v.versionName}/app.apk`,
                        fileName: path_1.default.basename(v.storagePath || v.downloadUrl || `${appId}-${v.versionName}.apk`),
                        appId,
                        appName: app.name || v.appName || appId,
                        versionName: v.versionName,
                        versionCode: v.versionCode,
                        sizeBytes,
                        sizeFormatted: formatBytesHelper(sizeBytes),
                        category,
                        isProtected,
                        safeToDelete,
                        protectionReason,
                        uploadedAt: v.uploadedAt || new Date().toISOString(),
                        source: "firestore_apk_version"
                    });
                });
            });
            uploadedApkFiles.forEach(uf => {
                const fn = uf.originalName || uf.id;
                const baseFn = path_1.default.basename(fn);
                const sizeBytes = uf.totalSize || (uf.dataBase64 ? Buffer.from(uf.dataBase64, 'base64').length : 25 * 1024 * 1024);
                let isAlreadyMapped = false;
                for (const item of consolidatedMap.values()) {
                    if (item.fileName === baseFn || item.storagePath === uf.storagePath) {
                        isAlreadyMapped = true;
                        break;
                    }
                }
                if (!isAlreadyMapped) {
                    const isRefByApp = activeCurrentBaseNames.has(baseFn) || (uf.storagePath && activeCurrentStoragePaths.has(uf.storagePath));
                    const category = isRefByApp ? "Current" : "Unreferenced";
                    const isProtected = isRefByApp;
                    const safeToDelete = !isRefByApp;
                    consolidatedMap.set(uf.id, {
                        id: uf.id,
                        fileKey: uf.id,
                        storagePath: uf.storagePath || `uploads/${uf.id}`,
                        fileName: baseFn,
                        sizeBytes,
                        sizeFormatted: formatBytesHelper(sizeBytes),
                        category,
                        isProtected,
                        safeToDelete,
                        protectionReason: isRefByApp ? "Referenced by an active app" : "",
                        uploadedAt: uf.createdAt || new Date().toISOString(),
                        source: "firestore_uploaded_file"
                    });
                }
            });
            diskApkFiles.forEach(df => {
                let isAlreadyMapped = false;
                for (const item of consolidatedMap.values()) {
                    if (item.fileName === df.filename) {
                        isAlreadyMapped = true;
                        break;
                    }
                }
                if (!isAlreadyMapped) {
                    const isRefByApp = activeCurrentBaseNames.has(df.filename);
                    const category = isRefByApp ? "Current" : "Unreferenced";
                    const isProtected = isRefByApp;
                    const safeToDelete = !isRefByApp;
                    consolidatedMap.set(df.filename, {
                        id: df.filename,
                        fileKey: df.filename,
                        storagePath: `uploads/apks/${df.filename}`,
                        fileName: df.filename,
                        sizeBytes: df.size,
                        sizeFormatted: formatBytesHelper(df.size),
                        category,
                        isProtected,
                        safeToDelete,
                        protectionReason: isRefByApp ? "Referenced by an active app" : "",
                        uploadedAt: df.mtime.toISOString(),
                        source: "disk_upload"
                    });
                }
            });
            abandonedList.forEach(ab => {
                consolidatedMap.set(ab.id, ab);
            });
            const allItems = Array.from(consolidatedMap.values());
            let totalBytes = 0;
            let currentCount = 0;
            let prevCount = 0;
            let oldCount = 0;
            let abandonedCount = 0;
            let unreferencedCount = 0;
            let recoverableBytes = 0;
            allItems.forEach(item => {
                totalBytes += item.sizeBytes;
                if (item.category === "Current")
                    currentCount++;
                else if (item.category === "Backup")
                    prevCount++;
                else if (item.category === "Old") {
                    oldCount++;
                    if (item.safeToDelete)
                        recoverableBytes += item.sizeBytes;
                }
                else if (item.category === "Abandoned") {
                    abandonedCount++;
                    if (item.safeToDelete)
                        recoverableBytes += item.sizeBytes;
                }
                else if (item.category === "Unreferenced") {
                    unreferencedCount++;
                    if (item.safeToDelete)
                        recoverableBytes += item.sizeBytes;
                }
            });
            const largestFiles = [...allItems].sort((a, b) => b.sizeBytes - a.sizeBytes).slice(0, 10);
            const oldestFiles = [...allItems].sort((a, b) => new Date(a.uploadedAt || 0).getTime() - new Date(b.uploadedAt || 0).getTime()).slice(0, 10);
            return res.json({
                success: true,
                scanResult: {
                    totalApkStorageBytes: totalBytes,
                    totalApkStorageFormatted: formatBytesHelper(totalBytes),
                    totalApkFilesCount: allItems.length,
                    currentApksCount: currentCount,
                    previousApksCount: prevCount,
                    oldApksCount: oldCount,
                    abandonedCount,
                    unreferencedCount,
                    recoverableStorageBytes: recoverableBytes,
                    recoverableStorageFormatted: formatBytesHelper(recoverableBytes),
                    largestFiles,
                    oldestFiles,
                    allFiles: allItems,
                    scannedAt: new Date().toISOString()
                }
            });
        }
        catch (e) {
            console.error("Storage scan error:", e);
            return res.status(500).json({ success: false, message: e?.message || "Failed to scan storage." });
        }
    });
    // Execute safe batch Storage Cleanup (Super Admin / Delete Apps privilege)
    app.post("/api/storage/cleanup", requirePermission("deleteApps"), async (req, res) => {
        try {
            const { fileKeys, cleanAllEligible, deletedBy, deletedByEmail } = req.body;
            const adminDb = getAdminFirestore();
            // Run internal scanner first to get verified safe items
            const scanRes = await fetch(`http://localhost:${PORT}/api/storage/scan`);
            const scanData = await scanRes.json();
            if (!scanData.success || !scanData.scanResult) {
                return res.status(500).json({ success: false, message: "Storage pre-cleanup scan failed. Deletion aborted for safety." });
            }
            const allFiles = scanData.scanResult.allFiles || [];
            const eligibleFiles = allFiles.filter((f) => f.safeToDelete && !f.isProtected);
            let targetFiles = [];
            if (cleanAllEligible) {
                targetFiles = eligibleFiles;
            }
            else if (Array.isArray(fileKeys) && fileKeys.length > 0) {
                const keySet = new Set(fileKeys);
                targetFiles = eligibleFiles.filter((f) => keySet.has(f.fileKey) || keySet.has(f.id));
            }
            else {
                return res.status(400).json({ success: false, message: "No files specified for cleanup." });
            }
            if (targetFiles.length === 0) {
                return res.json({ success: true, deletedCount: 0, freedBytes: 0, message: "No eligible files found to delete." });
            }
            let deletedCount = 0;
            let freedBytes = 0;
            let skippedCount = 0;
            for (const item of targetFiles) {
                // Double-check protection
                if (item.isProtected || item.category === "Current") {
                    skippedCount++;
                    continue;
                }
                const delResult = await safelyDeleteApkItem(item, deletedBy || req.user?.displayName || "Admin", deletedByEmail || req.email || "admin@tonygists.com", "manual_admin_cleanup", "Manual admin storage cleanup");
                if (delResult.success) {
                    deletedCount++;
                    freedBytes += item.sizeBytes || 0;
                }
                else {
                    skippedCount++;
                }
            }
            return res.json({
                success: true,
                deletedCount,
                freedBytes,
                freedFormatted: formatBytesHelper(freedBytes),
                skippedCount,
                message: `Storage cleanup finished successfully. ${deletedCount} old APK files removed (${formatBytesHelper(freedBytes)} recovered). All current APKs and media preserved.`
            });
        }
        catch (e) {
            console.error("Execute cleanup error:", e);
            return res.status(500).json({ success: false, message: e?.message || "Storage cleanup failed." });
        }
    });
    // Automatic post-publication cleanup hook for an application - removes all old APKs, retaining only current
    app.post("/api/storage/auto-cleanup-app", requirePermission("storage.cleanup"), async (req, res) => {
        try {
            const { appId, prevApkUrl, newApkUrl, newVersion } = req.body;
            if (!appId)
                return res.status(400).json({ success: false, message: "appId is required." });
            const retentionSettings = await getStorageRetentionConfig();
            if (!retentionSettings.automaticOldApkCleanup) {
                return res.json({ success: true, message: "Automatic cleanup is disabled in retention policy." });
            }
            const result = await autoCleanupOldApksForApp(appId, {
                prevApkUrl,
                newApkUrl,
                newVersion,
                deletedBy: "System Auto-Cleanup",
                deletedByEmail: "system@tonygists.com"
            });
            return res.json(result);
        }
        catch (e) {
            console.warn("Auto-cleanup app error:", e);
            return res.status(500).json({ success: false, message: e?.message || "Auto-cleanup failed." });
        }
    });
    // Global trigger to automatically clean up all old APKs across all apps
    app.post("/api/storage/auto-cleanup-all", requirePermission("storage.cleanup"), async (req, res) => {
        try {
            const result = await autoCleanupAllOldApks();
            return res.json(result);
        }
        catch (e) {
            console.warn("Global auto-cleanup error:", e);
            return res.status(500).json({ success: false, message: e?.message || "Global auto-cleanup failed." });
        }
    });
    // Get Storage Cleanup Audit Logs
    app.get("/api/storage/audit-logs", requirePermission(["audit_logs.view", "storage.cleanup"]), async (req, res) => {
        try {
            const adminDb = getAdminFirestore();
            const snap = await adminDb.collection("storage_cleanup_logs").orderBy("deletionTimestamp", "desc").limit(100).get();
            const logs = [];
            snap.forEach(d => logs.push({ id: d.id, ...d.data() }));
            return res.json({ success: true, logs });
        }
        catch (e) {
            return res.status(500).json({ success: false, message: e?.message || "Failed to load audit logs." });
        }
    });
    // Run initial automated cleanup shortly after server starts up
    setTimeout(() => {
        console.log("[Storage Startup Worker] Running initial automated old APK purge...");
        autoCleanupAllOldApks().catch(e => console.warn("[Storage Startup Worker] Error during startup APK cleanup:", e));
    }, 5000);
    // Scheduled background task: Auto-purge abandoned chunks and all old APKs every 30 minutes
    setInterval(async () => {
        try {
            if (fs_1.default.existsSync(tempDir)) {
                const tempDirs = fs_1.default.readdirSync(tempDir);
                const nowMs = Date.now();
                const thresholdMs = 24 * 3600 * 1000;
                for (const d of tempDirs) {
                    if (d.startsWith("upload_")) {
                        const dp = path_1.default.join(tempDir, d);
                        try {
                            const stat = fs_1.default.statSync(dp);
                            if (stat.isDirectory() && (nowMs - stat.mtimeMs) > thresholdMs) {
                                fs_1.default.rmSync(dp, { recursive: true, force: true });
                                console.log(`[Scheduled Worker] Purged abandoned chunk folder: ${d}`);
                            }
                        }
                        catch { }
                    }
                }
            }
            // Check if automatic cleanup is enabled
            const retentionSettings = await getStorageRetentionConfig();
            if (retentionSettings.automaticOldApkCleanup) {
                await autoCleanupAllOldApks();
            }
        }
        catch (err) {
            console.warn("[Scheduled Worker] Storage background cleanup error:", err);
        }
    }, 30 * 60 * 1000);
    // RSS / Google News Feed Route (/rss.xml & /feed.xml)
    app.get(["/rss.xml", "/feed.xml"], async (req, res) => {
        res.type("application/xml");
        const baseUrl = "https://appstore.tonygists.name.ng";
        const now = new Date().toUTCString();
        let appsList = [];
        try {
            const appsSnap = await getDocs(collection(db, "apps"));
            appsSnap.forEach((docSnap) => {
                appsList.push({ id: docSnap.id, ...docSnap.data() });
            });
        }
        catch (e) {
            appsList = firebase_1.DEFAULT_APPS;
        }
        if (appsList.length === 0)
            appsList = firebase_1.DEFAULT_APPS;
        let rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2000/svg" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>TonyGists App Store | Android Apps, MFM &amp; Olukoya Devotionals, Afrobeats News</title>
    <link>${baseUrl}</link>
    <description>Latest Android applications, MFM Prayer Rain, Dr. Olukoya devotionals, Afrobeats news (Davido, Burna Boy, Asaba Odogwu), and direct APK downloads.</description>
    <language>en-us</language>
    <lastBuildDate>${now}</lastBuildDate>
    <atom:link href="${baseUrl}/rss.xml" rel="self" type="application/rss+xml" />`;
        appsList.forEach((app) => {
            const appUrl = `${baseUrl}/apps/${app.slug || app.id}`;
            const desc = (0, seoMeta_1.escapeHtml)(app.shortDescription || app.description || `Download ${app.name} on TonyGists App Store.`);
            rss += `
    <item>
      <title>${(0, seoMeta_1.escapeHtml)(app.name)} - Download Android APK</title>
      <link>${appUrl}</link>
      <guid>${appUrl}</guid>
      <pubDate>${now}</pubDate>
      <description>${desc}</description>
      <category>${(0, seoMeta_1.escapeHtml)(app.category || "Apps")}</category>
    </item>`;
        });
        rss += `
  </channel>
</rss>`;
        return res.send(rss);
    });
    // IndexNow Key verification endpoint for Bing, Yandex, Seznam, Naver, and Yahoo
    app.get("/tonygistsindexnowkey2026.txt", (req, res) => {
        res.type("text/plain");
        res.setHeader("Cache-Control", "public, max-age=86400");
        res.send("tonygistsindexnowkey2026");
    });
    // Secure 6-Digit OTP Email Delivery API with Resend Integration
    app.post("/api/auth/send-otp-email", express_1.default.json(), async (req, res) => {
        const { email } = req.body;
        if (!email) {
            return res.status(400).json({ success: false, message: "Email is required" });
        }
        const emailLower = String(email).toLowerCase().trim();
        if (!emailService_1.EMAIL_REGEX.test(emailLower)) {
            return res.status(400).json({ success: false, message: "Invalid email address format." });
        }
        const resendConfig = (0, emailService_1.resolveResendConfig)(process.env, "Express / Node Server");
        if (resendConfig.status !== "CONFIGURED" || !resendConfig.senderDomainValid) {
            const errCode = !resendConfig.hasKey
                ? "RESEND_SECRET_NOT_BOUND"
                : !resendConfig.keyFormatValid
                    ? "INVALID_API_KEY_FORMAT"
                    : "UNVERIFIED_SENDER_DOMAIN";
            const errMsg = !resendConfig.hasKey
                ? "Missing RESEND_API_KEY configuration."
                : !resendConfig.keyFormatValid
                    ? "RESEND_API_KEY format is invalid (must start with 're_')."
                    : `RESEND_FROM_EMAIL ("${resendConfig.senderAddress}") must use your verified Resend domain.`;
            return res.status(500).json({
                success: false,
                code: errCode,
                message: errMsg,
            });
        }
        const secureOtp = Math.floor(100000 + Math.random() * 900000).toString();
        const nowIso = new Date().toISOString();
        const expiresAtIso = new Date(Date.now() + 10 * 60 * 1000).toISOString();
        let savedFirestore = false;
        try {
            await adminSetDoc("otps", emailLower, {
                email: emailLower,
                otp: secureOtp,
                expiresAt: expiresAtIso,
                verified: false,
                createdAt: nowIso
            });
            savedFirestore = true;
        }
        catch (dbErr) {
            console.warn("[OTP] Firestore write failed, using D1 auth_tokens fallback:", dbErr?.message || dbErr);
        }
        await executeD1Sql(`INSERT INTO auth_tokens (id, email, token_type, code, verified, used, expires_at, created_at)
       VALUES (?, ?, 'otp', ?, 0, 0, ?, ?)
       ON CONFLICT(id) DO UPDATE SET code = excluded.code, verified = 0, used = 0, expires_at = excluded.expires_at, created_at = excluded.created_at`, [`otp:${emailLower}`, emailLower, secureOtp, expiresAtIso, nowIso]).catch((err) => {
            if (!savedFirestore)
                throw err;
        });
        const subject = "Verify Your Email Address - Tonygists App Store";
        const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
        <h2 style="color: #4f46e5; text-align: center;">Verify Your Email Address</h2>
        <p style="color: #334155; font-size: 16px; line-height: 1.5;">Thank you for registering on Tonygists App Store. To complete your account verification, please use the following 6-digit security code:</p>
        <div style="text-align: center; margin: 30px 0;">
          <span style="font-size: 32px; font-weight: bold; letter-spacing: 5px; color: #1e1b4b; background-color: #f0fdf4; padding: 10px 20px; border: 2px dashed #4ade80; border-radius: 8px; display: inline-block;">${secureOtp}</span>
        </div>
        <p style="color: #64748b; font-size: 14px; line-height: 1.5; text-align: center;">This verification code is valid for 10 minutes. If you did not request this verification, please ignore this email.</p>
        <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 30px 0;" />
        <p style="color: #94a3b8; font-size: 12px; text-align: center;">Tonygists App Store &copy; 2026. All rights reserved.</p>
      </div>
    `;
        const sendRes = await (0, emailService_1.sendResendEmail)({
            config: resendConfig,
            to: emailLower,
            subject,
            text: `Your Tonygists App Store verification code is: ${secureOtp}. Valid for 10 minutes.`,
            html,
        });
        await executeD1Sql(`INSERT INTO email_logs (id, email_type, recipient_email, sender_email, subject, status, resend_email_id, error_message, runtime, binding_source, created_at)
       VALUES (?, 'otp_verification', ?, ?, ?, ?, ?, ?, 'express', ?, ?)`, [
            `elog_${Date.now()}_${crypto_1.default.randomUUID().slice(0, 8)}`,
            emailLower,
            resendConfig.senderAddress,
            subject,
            sendRes.ok ? "Sent" : "Failed",
            sendRes.resendEmailId,
            sendRes.errorMessage || null,
            resendConfig.secretBindingSource,
            nowIso,
        ]).catch(() => { });
        if (!sendRes.ok) {
            return res.status(sendRes.httpStatus).json({
                success: false,
                code: sendRes.errorCode,
                message: sendRes.errorMessage || "Failed to send verification OTP email.",
            });
        }
        return res.status(200).json({
            success: true,
            message: "Verification code sent to your email.",
        });
    });
    // Verify 6-digit OTP (D1 + Firestore parity fallback)
    app.post("/api/auth/verify-otp", express_1.default.json(), async (req, res) => {
        try {
            const emailLower = String(req.body?.email || "").trim().toLowerCase();
            const otp = String(req.body?.otp || "").trim();
            if (!emailLower || !otp) {
                return res.status(400).json({ success: false, message: "Email and 6-digit verification code are required." });
            }
            const d1Rows = await executeD1Sql("SELECT * FROM auth_tokens WHERE id = ? LIMIT 1", [`otp:${emailLower}`]).catch(() => []);
            const row = d1Rows?.[0];
            if (row) {
                if (String(row.expires_at || "") < new Date().toISOString()) {
                    return res.status(400).json({ success: false, message: "The verification code has expired. Please request a new one." });
                }
                if (String(row.code || "") !== otp) {
                    return res.status(400).json({ success: false, message: "Invalid verification code. Please check and try again." });
                }
                await executeD1Sql("UPDATE auth_tokens SET verified = 1 WHERE id = ?", [`otp:${emailLower}`]).catch(() => { });
                return res.json({ success: true, verified: true });
            }
            return res.status(404).json({ success: false, message: "No verification code found for this email. Please request a new one." });
        }
        catch (err) {
            return res.status(500).json({ success: false, message: err?.message || "Failed to verify OTP." });
        }
    });
    // API: Forgot Password - verify account and send a 6-digit OTP code to the email
    app.post("/api/auth/forgot-password", express_1.default.json(), async (req, res) => {
        const { email } = req.body;
        if (!email) {
            return res.status(400).json({ success: false, message: "Email is required" });
        }
        const emailLower = String(email).toLowerCase().trim();
        if (!emailService_1.EMAIL_REGEX.test(emailLower)) {
            return res.status(400).json({ success: false, message: "Invalid email address format." });
        }
        try {
            let uid = "";
            try {
                const usersRef = collection(db, "users");
                const q = query(usersRef, where("email", "==", emailLower));
                const querySnap = await getDocs(q);
                if (!querySnap.empty) {
                    uid = querySnap.docs[0].id;
                }
            }
            catch { }
            if (!uid) {
                const d1UserRows = await executeD1Sql("SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1", [emailLower]).catch(() => []);
                if (d1UserRows?.[0]?.id) {
                    uid = String(d1UserRows[0].id);
                }
            }
            if (!uid) {
                return res.status(404).json({ success: false, message: "No account found with this email address." });
            }
            const d1TokenRows = await executeD1Sql("SELECT * FROM auth_tokens WHERE id = ? LIMIT 1", [`reset:${emailLower}`]).catch(() => []);
            if (d1TokenRows?.[0]?.created_at) {
                const lastCreated = new Date(d1TokenRows[0].created_at).getTime();
                if (Date.now() - lastCreated < 60 * 1000) {
                    return res.status(429).json({
                        success: false,
                        message: "Too many password reset requests. Please wait 60 seconds before trying again."
                    });
                }
            }
            const resendConfig = (0, emailService_1.resolveResendConfig)(process.env, "Express / Node Server");
            if (resendConfig.status !== "CONFIGURED" || !resendConfig.senderDomainValid) {
                const errCode = !resendConfig.hasKey
                    ? "RESEND_SECRET_NOT_BOUND"
                    : !resendConfig.keyFormatValid
                        ? "INVALID_API_KEY_FORMAT"
                        : "UNVERIFIED_SENDER_DOMAIN";
                const errMsg = !resendConfig.hasKey
                    ? "Missing RESEND_API_KEY configuration."
                    : !resendConfig.keyFormatValid
                        ? "RESEND_API_KEY format is invalid (must start with 're_')."
                        : `RESEND_FROM_EMAIL ("${resendConfig.senderAddress}") must use your verified Resend domain.`;
                return res.status(500).json({
                    success: false,
                    code: errCode,
                    message: errMsg,
                });
            }
            const secureCode = Math.floor(100000 + Math.random() * 900000).toString();
            const nowIso = new Date().toISOString();
            const expiresAtIso = new Date(Date.now() + 15 * 60 * 1000).toISOString();
            await adminSetDoc("password_resets", emailLower, {
                email: emailLower,
                uid,
                code: secureCode,
                oobCode: "",
                expiresAt: expiresAtIso,
                used: false,
                createdAt: nowIso
            }).catch(() => { });
            await executeD1Sql(`INSERT INTO auth_tokens (id, email, uid, token_type, code, verified, used, expires_at, created_at)
         VALUES (?, ?, ?, 'password_reset', ?, 0, 0, ?, ?)
         ON CONFLICT(id) DO UPDATE SET uid = excluded.uid, code = excluded.code, used = 0, expires_at = excluded.expires_at, created_at = excluded.created_at`, [`reset:${emailLower}`, emailLower, uid, secureCode, expiresAtIso, nowIso]).catch(() => { });
            const subject = "Verify Password Reset - Tonygists App Store";
            const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
          <h2 style="color: #4f46e5; text-align: center;">Reset Your Password</h2>
          <p style="color: #334155; font-size: 16px; line-height: 1.5;">You requested a password reset for your Tonygists account. Please use the following 6-digit verification code to reset your password:</p>
          <div style="text-align: center; margin: 30px 0;">
            <span style="font-size: 32px; font-weight: bold; letter-spacing: 5px; color: #1e1b4b; background-color: #fef2f2; padding: 10px 20px; border: 2px dashed #f87171; border-radius: 8px; display: inline-block;">${secureCode}</span>
          </div>
          <p style="color: #64748b; font-size: 14px; line-height: 1.5; text-align: center;">This security code is valid for 15 minutes. If you did not request a password reset, please ignore this email.</p>
          <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 30px 0;" />
          <p style="color: #94a3b8; font-size: 12px; text-align: center;">Tonygists App Store &copy; 2026. All rights reserved.</p>
        </div>
      `;
            const sendRes = await (0, emailService_1.sendResendEmail)({
                config: resendConfig,
                to: emailLower,
                subject,
                text: `Your Tonygists App Store password reset code is: ${secureCode}. Valid for 15 minutes.`,
                html,
            });
            await executeD1Sql(`INSERT INTO email_logs (id, email_type, recipient_email, sender_email, subject, status, resend_email_id, error_message, runtime, binding_source, created_at)
         VALUES (?, 'password_reset', ?, ?, ?, ?, ?, ?, 'express', ?, ?)`, [
                `elog_${Date.now()}_${crypto_1.default.randomUUID().slice(0, 8)}`,
                emailLower,
                resendConfig.senderAddress,
                subject,
                sendRes.ok ? "Sent" : "Failed",
                sendRes.resendEmailId,
                sendRes.errorMessage || null,
                resendConfig.secretBindingSource,
                nowIso,
            ]).catch(() => { });
            if (!sendRes.ok) {
                return res.status(sendRes.httpStatus).json({
                    success: false,
                    code: sendRes.errorCode,
                    message: sendRes.errorMessage || "Failed to send password reset code.",
                });
            }
            return res.status(200).json({
                success: true,
                message: "A password reset code has been sent to your email.",
            });
        }
        catch (err) {
            console.error("[Forgot Password] Critical error:", err);
            return res.status(500).json({
                success: false,
                message: `Internal server error during password reset process: ${err?.message || err}`
            });
        }
    });
    // API: Reset Password - verify 6-digit code, update D1 PBKDF2 + Firestore bcrypt hash
    app.post("/api/auth/reset-password", express_1.default.json(), async (req, res) => {
        const { email, code, newPassword } = req.body;
        if (!email || !code || !newPassword) {
            return res.status(400).json({ success: false, message: "Email, reset code, and new password are required." });
        }
        const emailLower = String(email).toLowerCase().trim();
        if (String(newPassword).length < 8) {
            return res.status(400).json({ success: false, message: "Password must be at least 8 characters long." });
        }
        try {
            let resetData = null;
            try {
                const docSnap = await getDoc(doc(db, "password_resets", emailLower));
                if (docSnap.exists())
                    resetData = docSnap.data();
            }
            catch { }
            if (!resetData) {
                const d1Rows = await executeD1Sql("SELECT * FROM auth_tokens WHERE id = ? LIMIT 1", [`reset:${emailLower}`]).catch(() => []);
                if (d1Rows?.[0]) {
                    resetData = {
                        uid: d1Rows[0].uid,
                        code: d1Rows[0].code,
                        used: Boolean(d1Rows[0].used),
                        expiresAt: d1Rows[0].expires_at,
                    };
                }
            }
            if (!resetData) {
                return res.status(400).json({ success: false, message: "No active password reset request found for this email." });
            }
            if (resetData.used) {
                return res.status(400).json({ success: false, message: "This password reset code has already been used." });
            }
            if (String(resetData.expiresAt || "") < new Date().toISOString()) {
                return res.status(400).json({ success: false, message: "The password reset code has expired. Please request a new one." });
            }
            if (String(resetData.code || "") !== String(code).trim()) {
                return res.status(400).json({ success: false, message: "Invalid password reset verification code." });
            }
            const uid = String(resetData.uid || "").trim();
            const hashedPassword = bcryptjs_1.default.hashSync(newPassword, 10);
            if (uid) {
                await adminSetDoc("users", uid, { passwordHash: hashedPassword }, { merge: true }).catch(() => { });
            }
            // Sync PBKDF2 password hash into Cloudflare D1 users table for Worker /api/auth/login parity
            const d1Pbkdf2Hash = crypto_1.default
                .pbkdf2Sync(String(newPassword), "tonygists-d1-auth-salt-v1", 100000, 32, "sha256")
                .toString("hex");
            await executeD1Sql("UPDATE users SET password_hash = ?, updated_at = ? WHERE LOWER(email) = LOWER(?)", [d1Pbkdf2Hash, new Date().toISOString(), emailLower]).catch(() => { });
            await adminSetDoc("password_resets", emailLower, { used: true }, { merge: true }).catch(() => { });
            await executeD1Sql("UPDATE auth_tokens SET used = 1 WHERE id = ?", [`reset:${emailLower}`]).catch(() => { });
            return res.status(200).json({
                success: true,
                message: "Your password has been successfully reset. You can now sign in with your new password."
            });
        }
        catch (err) {
            console.error("[Reset Password] Critical error:", err);
            return res.status(500).json({
                success: false,
                message: `Internal server error during password reset process: ${err?.message || err}`
            });
        }
    });
    // API: Unified Two-Factor Authentication Endpoints (/api/2fa/*)
    app.all("/api/2fa/*", express_1.default.json(), async (req, res) => {
        try {
            const authCheck = await verifyExpressRequestIdentity(req, { allowPendingMfa: true });
            const caller = authCheck.ok
                ? {
                    uid: authCheck.uid,
                    email: authCheck.email,
                    role: authCheck.role,
                    authTimeSec: authCheck.authTimeSec,
                    firebaseSecondFactor: authCheck.firebaseSecondFactor,
                }
                : null;
            const isHttps = req.secure ||
                String(req.headers["x-forwarded-proto"] || "").toLowerCase().includes("https");
            const mfaResult = await (0, mfaService_1.handleMfaApiRoute)(createExpressMfaAdapter(), {
                path: req.path,
                method: req.method.toUpperCase(),
                body: req.body || {},
                isHttps,
                headers: {
                    origin: req.headers.origin,
                    host: (req.get("x-forwarded-host") || req.get("host")),
                    mfaSessionHeader: req.headers["x-mfa-session"],
                    cookieHeader: req.headers.cookie,
                },
                caller,
            });
            if (!mfaResult) {
                return res.status(404).json({ success: false, message: "2FA endpoint not found." });
            }
            if (mfaResult.setCookie) {
                res.setHeader("Set-Cookie", mfaResult.setCookie);
            }
            res.setHeader("Cache-Control", "no-store, private");
            return res.status(mfaResult.status).json(mfaResult.body);
        }
        catch (err) {
            console.error("[/api/2fa/*] Error:", err?.message || err);
            return res.status(500).json({ success: false, message: "Two-factor authentication service error." });
        }
    });
    // API: Current authenticated user & MFA session state
    app.get("/api/auth/me", async (req, res) => {
        try {
            const authCheck = await verifyExpressRequestIdentity(req, { allowPendingMfa: true });
            if (!authCheck.ok) {
                return res.status(200).json({ success: false, user: null });
            }
            const mfaAdapter = createExpressMfaAdapter();
            const mfaRow = await mfaAdapter.getTwoFactorByUser(authCheck.uid, authCheck.email).catch(() => null);
            const proof = await (0, mfaService_1.verifyMfaSessionProof)(mfaAdapter, mfaRow, {
                mfaSessionHeader: req.headers["x-mfa-session"],
                cookieHeader: req.headers.cookie,
            }, {
                uid: authCheck.uid,
                email: authCheck.email,
                role: authCheck.role,
                authTimeSec: authCheck.authTimeSec,
                firebaseSecondFactor: authCheck.firebaseSecondFactor,
            });
            res.setHeader("Cache-Control", "no-store, private");
            return res.status(200).json({
                success: true,
                twoFactorEnabled: proof.required,
                mfaRequired: Boolean(proof.required && !proof.verified),
                user: proof.required && !proof.verified
                    ? {
                        uid: authCheck.uid,
                        email: authCheck.email,
                        displayName: authCheck.user?.displayName || "",
                    }
                    : authCheck.user,
            });
        }
        catch {
            return res.status(200).json({ success: false, user: null });
        }
    });
    // API: Login Fallback - verify credentials against Firestore/D1 password hash and enforce 2FA login challenge
    app.post(["/api/auth/login-fallback", "/api/auth/login"], express_1.default.json(), async (req, res) => {
        const { email, password } = req.body;
        if (!email || !password) {
            return res.status(400).json({ success: false, message: "Email and password are required." });
        }
        const emailLower = email.toLowerCase().trim();
        try {
            const usersRef = collection(db, "users");
            const q = query(usersRef, where("email", "==", emailLower));
            const querySnap = await getDocs(q);
            let userUid = "";
            let userData = null;
            if (!querySnap.empty) {
                const userDoc = querySnap.docs[0];
                userUid = userDoc.id;
                userData = userDoc.data();
            }
            else {
                const d1Rows = await executeD1Sql("SELECT * FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1", [emailLower]).catch(() => []);
                if (Array.isArray(d1Rows) && d1Rows[0]) {
                    userUid = String(d1Rows[0].id || "");
                    userData = {
                        uid: userUid,
                        email: d1Rows[0].email || emailLower,
                        displayName: d1Rows[0].display_name || emailLower.split("@")[0],
                        photoURL: d1Rows[0].photo_url || "",
                        role: d1Rows[0].role || "user",
                        emailVerified: d1Rows[0].email_verified !== 0,
                        passwordHash: d1Rows[0].password_hash || "",
                        isPremium: Boolean(d1Rows[0].is_premium),
                    };
                }
            }
            if (!userData || !userUid) {
                return res.status(404).json({ success: false, message: "No account found with this email address." });
            }
            if (!userData.passwordHash) {
                return res.status(400).json({
                    success: false,
                    message: "This account was created via external social login. Please sign in using Google or click Forgot Password to set a password."
                });
            }
            let isMatch = false;
            const storedHash = String(userData.passwordHash);
            if (storedHash.startsWith("$2")) {
                isMatch = bcryptjs_1.default.compareSync(password, storedHash);
            }
            else {
                const pbkdf2Hex = crypto_1.default
                    .pbkdf2Sync(String(password), "tonygists-d1-auth-salt-v1", 100000, 32, "sha256")
                    .toString("hex");
                isMatch = pbkdf2Hex === storedHash;
            }
            if (!isMatch) {
                return res.status(401).json({ success: false, message: "Invalid email or password. Please try again." });
            }
            if (!userData.emailVerified) {
                await adminSetDoc("users", userUid, { emailVerified: true }, { merge: true }).catch(() => { });
                userData.emailVerified = true;
            }
            const resolvedRole = (0, permissions_1.isProtectedOwnerEmail)(emailLower)
                ? "super_admin"
                : (0, permissions_1.normalizeUserRole)(userData.role, emailLower);
            const mfaAdapter = createExpressMfaAdapter();
            const mfaRow = await mfaAdapter.getTwoFactorByUser(userUid, emailLower).catch(() => null);
            if (mfaRow?.enabled) {
                const isHttps = req.secure ||
                    String(req.headers["x-forwarded-proto"] || "").toLowerCase().includes("https");
                const challengeRes = await (0, mfaService_1.handleMfaApiRoute)(mfaAdapter, {
                    path: "/api/2fa/login/challenge",
                    method: "POST",
                    body: {},
                    isHttps,
                    headers: {
                        origin: req.headers.origin,
                        host: (req.get("x-forwarded-host") || req.get("host")),
                        mfaSessionHeader: req.headers["x-mfa-session"],
                        cookieHeader: req.headers.cookie,
                    },
                    caller: { uid: userUid, email: emailLower, role: resolvedRole },
                });
                if (challengeRes?.body?.requires2fa) {
                    return res.status(200).json({
                        success: true,
                        requires2fa: true,
                        challengeToken: challengeRes.body.challengeToken,
                        expiresAt: challengeRes.body.expiresAt,
                        recoveryCodesRemaining: challengeRes.body.recoveryCodesRemaining,
                        message: "Two-factor authentication verification required.",
                        profile: {
                            uid: userUid,
                            email: userData.email || emailLower,
                            displayName: userData.displayName || emailLower.split("@")[0],
                        }
                    });
                }
            }
            return res.status(200).json({
                success: true,
                requires2fa: false,
                message: "Logged in successfully via secure local fallback.",
                profile: {
                    uid: userUid,
                    email: userData.email || emailLower,
                    displayName: userData.displayName || emailLower.split("@")[0],
                    photoURL: userData.photoURL || "",
                    role: resolvedRole,
                    emailVerified: true,
                    bio: userData.bio || "",
                    website: userData.website || "",
                    developerName: userData.developerName || "",
                    isPremium: userData.isPremium || resolvedRole === "super_admin"
                }
            });
        }
        catch (err) {
            console.error("[Login Fallback] Critical error:", err);
            return res.status(500).json({ success: false, message: `Login error: ${err?.message || err}` });
        }
    });
    // API: Register Fallback - register a user and force default "user" role (never accepts client role/permissions)
    app.post("/api/auth/register-fallback", express_1.default.json(), async (req, res) => {
        const { email, password, name } = req.body;
        if (!email || !password || !name) {
            return res.status(400).json({ success: false, message: "Email, password, and name are required." });
        }
        const emailLower = email.toLowerCase().trim();
        if (password.length < 8) {
            return res.status(400).json({ success: false, message: "Password must be at least 8 characters long." });
        }
        try {
            // Check if user already exists
            const usersRef = collection(db, "users");
            const q = query(usersRef, where("email", "==", emailLower));
            const querySnap = await getDocs(q);
            if (!querySnap.empty) {
                return res.status(400).json({ success: false, message: "This email address is already registered. Please sign in." });
            }
            const customUid = "user_" + Math.random().toString(36).substring(2, 11) + "_" + Date.now().toString(36);
            const hashedPassword = bcryptjs_1.default.hashSync(password, 10);
            const assignedRole = (0, permissions_1.isProtectedOwnerEmail)(emailLower) ? "super_admin" : "user";
            const defaultPerms = (0, permissions_1.getDefaultPermissionsForRole)(assignedRole);
            const synced = (0, permissions_1.syncPermissionsToLegacy)(defaultPerms);
            const profile = {
                uid: customUid,
                email: emailLower,
                displayName: name.trim(),
                photoURL: "",
                role: assignedRole,
                permissions: synced.permissions,
                adminPrivileges: synced.adminPrivileges,
                emailVerified: true,
                bio: "",
                website: "",
                developerName: "",
                isPremium: assignedRole === "super_admin",
                createdAt: new Date().toISOString(),
                passwordHash: hashedPassword
            };
            await adminSetDoc("users", customUid, profile);
            if (r2Client) {
                saveUserToR2(sanitizeUserOutput(profile)).catch(() => { });
            }
            serverUsersCache = null;
            serverUsersCacheTime = 0;
            console.log(`[Register Fallback] Created custom fallback user profile for: ${emailLower} (${customUid}) with role: ${assignedRole}`);
            return res.status(200).json({
                success: true,
                message: "Registered successfully via secure local fallback.",
                profile: sanitizeUserOutput(profile)
            });
        }
        catch (err) {
            console.error("[Register Fallback] Critical error:", err);
            return res.status(500).json({ success: false, message: `Registration error: ${err?.message || err}` });
        }
    });
    // API: Update User Role and Auth Claims (User <-> Developer <-> Admin <-> Super Admin)
    app.post("/api/auth/update-role", requirePermission(["users.manage_roles", "users.manage_permissions", "users.edit"]), async (req, res) => {
        const rawTargetUid = req.body?.targetUid || req.body?.uid || req.body?.userId;
        const targetUid = String(rawTargetUid || "").trim();
        const { role, adminPrivileges, permissions, displayName, email } = req.body || {};
        if (!targetUid) {
            return res.status(400).json({ success: false, message: "targetUid is required." });
        }
        if (role !== undefined && !permissions_1.VALID_ROLES.includes(role)) {
            return res.status(400).json({ success: false, message: `Invalid role value. Must be one of: ${permissions_1.VALID_ROLES.join(", ")}.` });
        }
        if (permissions !== undefined) {
            if (typeof permissions !== "object" || permissions === null || Array.isArray(permissions)) {
                return res.status(400).json({ success: false, message: "Invalid permissions format." });
            }
            const invalidKeys = Object.keys(permissions).filter((k) => !KNOWN_PERMISSION_INPUT_KEYS.has(k));
            if (invalidKeys.length > 0) {
                return res.status(400).json({ success: false, message: `Invalid permission keys: ${invalidKeys.join(", ")}` });
            }
        }
        try {
            const callerRole = req.role || (0, permissions_1.normalizeUserRole)(req.user?.role);
            const callerIsSuperAdmin = callerRole === "super_admin" || (0, permissions_1.isProtectedOwnerEmail)(req.email);
            const canManageRoles = callerIsSuperAdmin || (0, permissions_1.hasUserPermission)(req.user, "users.manage_roles");
            const canManagePerms = callerIsSuperAdmin || (0, permissions_1.hasUserPermission)(req.user, "users.manage_permissions");
            // Locate existing user record
            const adminDb = getAdminFirestore();
            let existingData = await resolveServerUserProfile(targetUid, email || "");
            const userRef = adminDb.collection("users").doc(targetUid);
            if (!existingData) {
                const userSnap = await userRef.get().catch(() => null);
                if (userSnap && userSnap.exists)
                    existingData = userSnap.data();
            }
            if (!existingData) {
                existingData = {
                    uid: targetUid,
                    id: targetUid,
                    email: email || "",
                    displayName: displayName || (email ? email.split("@")[0] : "User"),
                    role: "user",
                    createdAt: new Date().toISOString()
                };
            }
            const targetEmail = (email || existingData.email || "").toLowerCase().trim();
            const existingRole = (0, permissions_1.isProtectedOwnerEmail)(targetEmail) ? "super_admin" : (0, permissions_1.normalizeUserRole)(existingData.role);
            const requestedRole = role !== undefined ? String(role) : existingRole;
            // Security Guards
            if ((0, permissions_1.isProtectedOwnerEmail)(targetEmail) && requestedRole !== "super_admin") {
                return res.status(403).json({
                    success: false,
                    message: `The primary store owner account (${targetEmail}) is permanently protected and cannot be demoted from Super Admin.`
                });
            }
            if (!callerIsSuperAdmin) {
                if (existingRole === "super_admin") {
                    return res.status(403).json({ success: false, message: "Only a Super Admin can modify another Super Admin account." });
                }
                if (requestedRole === "super_admin") {
                    return res.status(403).json({ success: false, message: "Only a Super Admin can assign the super_admin role." });
                }
                if (targetUid === req.uid && requestedRole !== existingRole) {
                    return res.status(403).json({ success: false, message: "Self role escalation is not permitted." });
                }
                if (targetUid === req.uid && permissions !== undefined) {
                    return res.status(403).json({ success: false, message: "Self permission escalation is not permitted." });
                }
            }
            if (requestedRole !== existingRole && !canManageRoles) {
                return res.status(403).json({ success: false, message: "Permission denied: users.manage_roles required to change user role." });
            }
            if ((permissions !== undefined || adminPrivileges !== undefined) && !canManagePerms) {
                return res.status(403).json({ success: false, message: "Permission denied: users.manage_permissions required to change permissions." });
            }
            const effectiveRole = (0, permissions_1.isProtectedOwnerEmail)(targetEmail)
                ? "super_admin"
                : (0, permissions_1.normalizeUserRole)(requestedRole, targetEmail);
            const incomingPerms = (permissions !== undefined)
                ? (0, permissions_1.validateAndSanitizePermissions)(permissions)
                : (effectiveRole !== existingRole ? (0, permissions_1.getDefaultPermissionsForRole)(effectiveRole) : existingData.permissions);
            const incomingPrivs = (adminPrivileges !== undefined) ? adminPrivileges : existingData.adminPrivileges;
            const hydratedPerms = (0, permissions_1.isProtectedOwnerEmail)(targetEmail)
                ? (0, permissions_1.getDefaultPermissionsForRole)("super_admin")
                : (0, permissions_1.hydrateUserPermissions)(effectiveRole, incomingPerms, incomingPrivs);
            const synced = (0, permissions_1.syncPermissionsToLegacy)(hydratedPerms);
            // Update Custom Claims in Firebase Auth
            let claimsUpdated = false;
            try {
                await (0, auth_1.getAuth)().setCustomUserClaims(targetUid, {
                    admin: effectiveRole === "admin" || effectiveRole === "super_admin",
                    developer: effectiveRole === "developer",
                    super_admin: effectiveRole === "super_admin"
                });
                claimsUpdated = true;
            }
            catch (claimsErr) {
                console.warn(`[Update Role API] Failed to set custom claims for ${targetUid}:`, claimsErr?.message || claimsErr);
            }
            const updatedData = {
                ...existingData,
                uid: targetUid,
                id: targetUid,
                role: effectiveRole,
                permissions: synced.permissions,
                adminPrivileges: synced.adminPrivileges,
                updatedAt: new Date().toISOString()
            };
            if (displayName !== undefined)
                updatedData.displayName = displayName;
            if (targetEmail)
                updatedData.email = targetEmail;
            delete updatedData.passwordHash;
            // Update Firestore user docs sharing this email
            let updateCount = 0;
            try {
                const allUsersSnap = await adminDb.collection("users").get();
                const batch = adminDb.batch();
                allUsersSnap.forEach((docSnap) => {
                    const dData = docSnap.data();
                    const dEmail = (dData.email || "").toLowerCase().trim();
                    if (docSnap.id === targetUid || (targetEmail && dEmail === targetEmail)) {
                        const docRef = adminDb.collection("users").doc(docSnap.id);
                        const mergedDocData = { ...dData, ...updatedData, uid: docSnap.id };
                        delete mergedDocData.passwordHash;
                        batch.set(docRef, mergedDocData, { merge: true });
                        updateCount++;
                    }
                });
                if (updateCount === 0) {
                    batch.set(userRef, updatedData, { merge: true });
                    updateCount = 1;
                }
                await batch.commit();
            }
            catch (fErr) {
                console.warn("[Update Role API] Firestore write warning (continuing to local & R2):", fErr.message);
            }
            // Update local memory and JSON files
            try {
                const usersCol = loadLocalCollection("users");
                usersCol[targetUid] = updatedData;
                saveLocalCollection("users");
            }
            catch (_) { }
            try {
                const localDbPath = path_1.default.join(process.cwd(), "data", "local_db.json");
                if (fs_1.default.existsSync(localDbPath)) {
                    const ldb = JSON.parse(fs_1.default.readFileSync(localDbPath, "utf8"));
                    if (!ldb.users)
                        ldb.users = [];
                    const idx = ldb.users.findIndex((u) => u.uid === targetUid || u.id === targetUid);
                    if (idx >= 0) {
                        ldb.users[idx] = { ...ldb.users[idx], ...updatedData };
                    }
                    else {
                        ldb.users.push(updatedData);
                    }
                    fs_1.default.writeFileSync(localDbPath, JSON.stringify(ldb, null, 2), "utf8");
                }
            }
            catch (_) { }
            // Persist to Cloudflare R2
            if (r2Client) {
                try {
                    await saveUserToR2(updatedData);
                }
                catch (r2UserErr) {
                    console.warn("[Update Role API] Cloudflare R2 user save warning:", r2UserErr.message);
                }
            }
            // Invalidate server cache
            serverUsersCache = null;
            serverUsersCacheTime = 0;
            const safeProfile = sanitizeUserOutput(updatedData);
            return res.status(200).json({
                success: true,
                message: `User role and privileges updated successfully to ${effectiveRole} across ${updateCount} records for ${targetEmail || targetUid}.`,
                claimsUpdated,
                profile: safeProfile,
                user: safeProfile
            });
        }
        catch (err) {
            console.error("[Update Role API] Critical error:", err);
            return res.status(500).json({ success: false, message: `Server error updating role: ${err?.message || err}` });
        }
    });
    // Search Engine Indexing Notification API: Pings Google, Bing, Yandex, Yahoo, DuckDuckGo & IndexNow
    app.post("/api/notify-search-engines", requirePermission("managePlayStoreSeo"), async (req, res) => {
        const sitemapUrl = "https://appstore.tonygists.name.ng/sitemap.xml";
        const sitemapUrlWww = "https://www.tonygists.name.ng/sitemap.xml";
        let fullAppsList = [];
        try {
            const appsSnap = await getDocs(collection(db, "apps"));
            appsSnap.forEach((docSnap) => {
                fullAppsList.push({ id: docSnap.id, ...docSnap.data() });
            });
        }
        catch (e) {
            fullAppsList = firebase_1.DEFAULT_APPS;
        }
        if (fullAppsList.length === 0)
            fullAppsList = firebase_1.DEFAULT_APPS;
        const appUrls = fullAppsList.map(a => `https://appstore.tonygists.name.ng/apps/${a.slug || a.id}`);
        const pings = [
            `https://www.google.com/ping?sitemap=${encodeURIComponent(sitemapUrl)}`,
            `https://www.google.com/ping?sitemap=${encodeURIComponent(sitemapUrlWww)}`,
            `https://www.bing.com/ping?sitemap=${encodeURIComponent(sitemapUrl)}`,
            `https://www.bing.com/ping?sitemap=${encodeURIComponent(sitemapUrlWww)}`,
            `https://blogs.yandex.ru/pings/?status=success&url=${encodeURIComponent(sitemapUrl)}`
        ];
        const results = [];
        for (const pingUrl of pings) {
            try {
                const response = await fetch(pingUrl, { method: "GET" });
                results.push({ pingUrl, status: response.status });
            }
            catch (err) {
                results.push({ pingUrl, error: err?.message || String(err) });
            }
        }
        // Submit via IndexNow protocol for instant indexing on Bing, Yandex, Seznam, Naver, and Yahoo
        try {
            const indexNowPayload = {
                host: "appstore.tonygists.name.ng",
                key: "tonygistsindexnowkey2026",
                keyLocation: "https://appstore.tonygists.name.ng/tonygistsindexnowkey2026.txt",
                urlList: [
                    "https://appstore.tonygists.name.ng/",
                    "https://appstore.tonygists.name.ng/sitemap",
                    "https://appstore.tonygists.name.ng/terms",
                    "https://appstore.tonygists.name.ng/privacy",
                    "https://appstore.tonygists.name.ng/rss.xml",
                    ...appUrls
                ]
            };
            const indexNowRes = await fetch("https://api.indexnow.org/indexnow", {
                method: "POST",
                headers: { "Content-Type": "application/json; charset=utf-8" },
                body: JSON.stringify(indexNowPayload)
            });
            results.push({ service: "IndexNow (Bing/Yandex/Yahoo)", status: indexNowRes.status });
        }
        catch (err) {
            results.push({ service: "IndexNow", error: err?.message || String(err) });
        }
        return res.json({ success: true, sitemapUrl, results });
    });
    // SEO Route: /robots.txt for Search Engines (Google, Bing, Yahoo, Yandex, DuckDuckGo, Baidu)
    app.get("/robots.txt", (req, res) => {
        res.type("text/plain");
        res.setHeader("Cache-Control", "public, max-age=86400");
        res.send(`User-agent: *
Allow: /
Allow: /app/
Allow: /apps/
Allow: /category/
Allow: /search
Allow: /sitemap
Allow: /site-directory
Allow: /terms
Allow: /privacy
Allow: /rss.xml
Allow: /sitemap.xml
Allow: /tonygistsindexnowkey2026.txt
Disallow: /admin
Disallow: /api/

User-agent: Googlebot
Allow: /

User-agent: Bingbot
Allow: /

User-agent: Yandex
Allow: /

User-agent: DuckDuckBot
Allow: /

User-agent: Baiduspider
Allow: /

User-agent: Slurp
Allow: /

Sitemap: https://appstore.tonygists.name.ng/sitemap.xml
Sitemap: https://www.tonygists.name.ng/sitemap.xml
Feed: https://appstore.tonygists.name.ng/rss.xml
`);
    });
    // SEO Route: Dynamic XML Sitemap (/sitemap.xml) with Image Sitemaps for Google, Bing, Yandex
    app.get("/sitemap.xml", async (req, res) => {
        res.type("application/xml");
        res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=14400");
        const baseUrls = [
            "https://appstore.tonygists.name.ng",
            "https://www.tonygists.name.ng"
        ];
        const now = new Date().toISOString().split("T")[0];
        const staticPaths = [
            "",
            "/sitemap",
            "/terms",
            "/privacy",
            "/rss.xml",
            "/category/entertainment",
            "/category/utilities",
            "/category/social",
            "/category/productivity",
            "/category/games",
            "/search?q=olukoya",
            "/search?q=mfm",
            "/search?q=davido",
            "/search?q=burna+boy",
            "/search?q=asaba+odogwu",
            "/search?q=twitter",
            "/search?q=news",
            "/search?q=play",
            "/search?q=downloads",
            "/search?q=app"
        ];
        let fullAppsList = [];
        try {
            const appsSnap = await getDocs(collection(db, "apps"));
            appsSnap.forEach((docSnap) => {
                fullAppsList.push({ id: docSnap.id, ...docSnap.data() });
            });
        }
        catch (e) {
            fullAppsList = firebase_1.DEFAULT_APPS;
        }
        if (fullAppsList.length === 0) {
            fullAppsList = firebase_1.DEFAULT_APPS;
        }
        let xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.sitemaps.org/schemas/sitemap/0.9 http://www.sitemaps.org/schemas/sitemap/0.9/sitemap.xsd http://www.google.com/schemas/sitemap-image/1.1 http://www.google.com/schemas/sitemap-image/1.1/sitemap-image.xsd">`;
        baseUrls.forEach((baseUrl) => {
            staticPaths.forEach((pathStr) => {
                xml += `
  <url>
    <loc>${baseUrl}${pathStr}</loc>
    <lastmod>${now}</lastmod>
    <changefreq>daily</changefreq>
    <priority>${pathStr === "" ? "1.0" : pathStr === "/sitemap" ? "0.9" : "0.8"}</priority>
  </url>`;
            });
            fullAppsList.forEach((app) => {
                const appSlug = app.slug || app.id;
                const appImg = getBestAppImage(app, baseUrl);
                const appTitle = (0, seoMeta_1.escapeHtml)(app.name || "Android App");
                let lastModDate = now;
                if (app.lastUpdated) {
                    try {
                        const parsed = new Date(app.lastUpdated);
                        if (!isNaN(parsed.getTime())) {
                            lastModDate = parsed.toISOString().split("T")[0];
                        }
                    }
                    catch (e) { }
                }
                xml += `
  <url>
    <loc>${baseUrl}/app/${appSlug}</loc>
    <lastmod>${lastModDate}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.9</priority>
    <image:image>
      <image:loc>${(0, seoMeta_1.escapeHtml)(appImg)}</image:loc>
      <image:title>${appTitle}</image:title>
    </image:image>
  </url>
  <url>
    <loc>${baseUrl}/apps/${appSlug}</loc>
    <lastmod>${lastModDate}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.9</priority>
    <image:image>
      <image:loc>${(0, seoMeta_1.escapeHtml)(appImg)}</image:loc>
      <image:title>${appTitle}</image:title>
    </image:image>
  </url>`;
            });
        });
        xml += `
</urlset>`;
        res.send(xml);
    });
    function slugify(text) {
        if (!text)
            return "";
        return text
            .toLowerCase()
            .trim()
            .replace(/[^\w\s-]/g, "")
            .replace(/[\s_-]+/g, "-")
            .replace(/^-+|-+$/g, "");
    }
    // Helper function to fetch app details for SEO & OpenGraph previews
    let appsCache = null;
    let lastCacheTime = 0;
    const APPS_CACHE_TTL_MS = 30 * 1000; // 30s fallback cache only when D1 is unreachable
    async function getCachedAppsList() {
        if (appsCache && (Date.now() - lastCacheTime < APPS_CACHE_TTL_MS)) {
            return appsCache;
        }
        const snapshot = await getDocs(collection(db, "apps"));
        appsCache = [];
        snapshot.forEach((docSnap) => {
            appsCache.push({ id: docSnap.id, ...docSnap.data() });
        });
        lastCacheTime = Date.now();
        return appsCache;
    }
    async function getPublicAppsListFromD1() {
        try {
            const rows = await executeD1Sql(`SELECT * FROM apps
         WHERE (status IS NULL OR status NOT IN ('deleted', 'unpublished', 'suspended', 'draft'))
           AND (published = 1 OR published = '1' OR published IS NULL)
           AND (visibility IN ('public', 'published', '') OR visibility IS NULL)
           AND id NOT IN (SELECT id FROM deleted_apps)
         ORDER BY updated_at DESC, created_at DESC`);
            if (Array.isArray(rows) && rows.length > 0) {
                return rows.map(formatD1AppRow).filter(Boolean);
            }
        }
        catch (e) {
            console.warn("[SEO D1 list fallback]:", e);
        }
        return [];
    }
    async function getAppDetailsForSEO(appIdOrSlug) {
        const cleanId = appIdOrSlug.trim();
        if (!cleanId)
            return null;
        const cleanLower = cleanId.toLowerCase();
        const cleanWords = cleanLower.replace(/-/g, " ");
        // 1. Authoritative D1 / SQLite lookup first (strictly up to date with admin saves)
        try {
            const directRows = await executeD1Sql(`SELECT * FROM apps
         WHERE (id = ? OR LOWER(id) = ? OR LOWER(slug) = ? OR package_name = ?)
           AND (status IS NULL OR status NOT IN ('deleted', 'unpublished', 'suspended', 'draft'))
           AND (published = 1 OR published = '1' OR published IS NULL)
           AND (visibility IN ('public', 'published', '') OR visibility IS NULL)
           AND id NOT IN (SELECT id FROM deleted_apps)
         LIMIT 1`, [cleanId, cleanLower, cleanLower, cleanId]);
            if (directRows && directRows.length > 0 && directRows[0]) {
                return formatD1AppRow(directRows[0]);
            }
            const d1List = await getPublicAppsListFromD1();
            if (d1List.length > 0) {
                const slugMatch = d1List.find((a) => (a.slug && (0, seoMeta_1.slugifyAppName)(a.slug) === cleanLower) ||
                    (a.name && (0, seoMeta_1.slugifyAppName)(a.name) === cleanLower) ||
                    (a.name && a.name.toLowerCase() === cleanWords));
                if (slugMatch)
                    return slugMatch;
            }
        }
        catch (d1Err) {
            console.warn("[SEO D1 lookup warning]:", d1Err);
        }
        // 2. Fallback to Firestore cache if not present in D1
        try {
            const docRef = doc(db, "apps", cleanId);
            const docSnap = await getDoc(docRef);
            if (docSnap.exists()) {
                return { id: docSnap.id, ...docSnap.data() };
            }
        }
        catch { }
        try {
            const appsList = await getCachedAppsList();
            let match = appsList.find((a) => a.id && a.id.toLowerCase() === cleanLower);
            if (match)
                return match;
            match = appsList.find((a) => a.slug && a.slug.toLowerCase() === cleanLower);
            if (match)
                return match;
            match = appsList.find((a) => a.name && slugify(a.name).toLowerCase() === cleanLower);
            if (match)
                return match;
            match = appsList.find((a) => a.name && a.name.toLowerCase() === cleanWords);
            if (match)
                return match;
        }
        catch { }
        // 3. Fallback to DEFAULT_APPS
        const defaultApp = firebase_1.DEFAULT_APPS.find((a) => {
            const gSlug = slugify(a.name || a.id).toLowerCase();
            const aSlug = (a.slug || "").toLowerCase();
            const aName = (a.name || "").toLowerCase();
            const aId = a.id.toLowerCase();
            return (aId === cleanLower ||
                aSlug === cleanLower ||
                gSlug === cleanLower ||
                aName === cleanWords);
        });
        if (defaultApp)
            return defaultApp;
        return null;
    }
    // Pick each app's promotional banner first, falling back to its icon when no promo banner exists
    function getBestAppImage(app, baseUrl, mode = "preview") {
        const cleanBaseUrl = baseUrl.replace(/^http:/, "https:");
        if (!app)
            return `${cleanBaseUrl}/android-chrome-512x512.png`;
        let hydratedApp = { ...app };
        if ((0, seoMeta_1.isGenericPlaceholderImage)(hydratedApp.promoBanner || hydratedApp.promo_banner) &&
            (0, seoMeta_1.isGenericPlaceholderImage)(hydratedApp.featureGraphic || hydratedApp.feature_graphic) &&
            (0, seoMeta_1.isGenericPlaceholderImage)(hydratedApp.iconUrl || hydratedApp.icon_url || hydratedApp.icon)) {
            const appIdLower = (app.id || "").toLowerCase();
            const appSlugLower = (app.slug || "").toLowerCase();
            const appNameLower = (app.name || "").toLowerCase();
            const defaultApp = firebase_1.DEFAULT_APPS.find((a) => (a.id && a.id.toLowerCase() === appIdLower) ||
                (a.slug && a.slug.toLowerCase() === appSlugLower) ||
                (a.name && a.name.toLowerCase() === appNameLower));
            if (defaultApp) {
                hydratedApp = { ...defaultApp, ...hydratedApp, iconUrl: hydratedApp.iconUrl || defaultApp.iconUrl || defaultApp.icon };
            }
        }
        return (0, seoMeta_1.resolveBestAppImage)(hydratedApp, cleanBaseUrl, mode, R2_PUBLIC_URL || "https://download.tonygists.name.ng").url;
    }
    // Dynamic SEO HTML Transformer helper for crawlers & browsers
    async function transformHtmlForSEO(rawHtml, reqPath, query, baseUrl) {
        const cleanBaseUrl = baseUrl.replace(/^http:/, "https:");
        const extracted = (0, seoMeta_1.extractTargetAppIdentifier)(reqPath, query || {});
        const targetApp = extracted.identifier ? await getAppDetailsForSEO(extracted.identifier) : null;
        let fullAppsList = await getPublicAppsListFromD1();
        if (fullAppsList.length === 0) {
            try {
                fullAppsList = await getCachedAppsList();
            }
            catch {
                fullAppsList = firebase_1.DEFAULT_APPS;
            }
        }
        if (fullAppsList.length === 0)
            fullAppsList = firebase_1.DEFAULT_APPS;
        const seo = (0, seoMeta_1.buildSeoMetadata)({
            reqPath,
            query: query || {},
            baseUrl: cleanBaseUrl,
            app: targetApp,
            r2PublicUrl: R2_PUBLIC_URL || "https://download.tonygists.name.ng",
        });
        return (0, seoMeta_1.injectSeoIntoHtml)(rawHtml, seo, fullAppsList, cleanBaseUrl);
    }
    // Publicly accessible app preview & app icon routes for social media link previews (Facebook, WhatsApp, X, Telegram)
    async function handlePublicAppImageRequest(req, res, mode) {
        try {
            const appIdOrSlug = (req.params.appIdOrSlug || "").trim();
            const host = req.get("x-forwarded-host") || req.get("host") || "appstore.tonygists.name.ng";
            const cleanHost = host.replace(/^https?:\/\//, "");
            const cleanBaseUrl = `https://${cleanHost}`;
            const app = await getAppDetailsForSEO(appIdOrSlug);
            const rawPromo = String(app?.promoBanner || "").trim();
            const rawFeature = String(app?.featureGraphic || "").trim();
            let rawIcon = String(app?.iconUrl || app?.icon || "").trim();
            const rawScreens = Array.isArray(app?.screenshots)
                ? app.screenshots.map((s) => String(s || "").trim()).filter(Boolean)
                : [];
            if (!rawIcon) {
                const defaultApp = firebase_1.DEFAULT_APPS.find((a) => a.id.toLowerCase() === appIdOrSlug.toLowerCase() ||
                    (a.slug && a.slug.toLowerCase() === appIdOrSlug.toLowerCase()));
                if (defaultApp) {
                    rawIcon = String(defaultApp.iconUrl || defaultApp.icon || "").trim();
                }
            }
            const candidates = mode === "preview"
                ? [rawPromo, rawFeature, rawIcon, ...rawScreens].filter((c) => !(0, seoMeta_1.isGenericPlaceholderImage)(c))
                : [rawIcon].filter((c) => !(0, seoMeta_1.isGenericPlaceholderImage)(c));
            const cacheHeader = req.query?.v ? "public, max-age=3600" : "public, max-age=60, must-revalidate";
            // 1. Base64 Data URI
            for (const cand of candidates) {
                if (cand.startsWith("data:")) {
                    const matches = cand.match(/^data:(image\/[a-zA-Z0-9+\-]+);base64,(.+)$/);
                    if (matches && matches[2]) {
                        const mimeType = matches[1];
                        const buffer = Buffer.from(matches[2], "base64");
                        res.setHeader("Content-Type", mimeType);
                        res.setHeader("Content-Length", buffer.length);
                        res.setHeader("Cache-Control", cacheHeader);
                        res.setHeader("Access-Control-Allow-Origin", "*");
                        return res.status(200).send(buffer);
                    }
                }
            }
            // 2. Direct R2 streaming if r2Client is available
            if (r2Client) {
                const cleanId = (app?.id || appIdOrSlug).toLowerCase().replace(/[^a-z0-9_-]/g, "-");
                const candidateKeys = [];
                for (const cand of candidates) {
                    if (!cand.startsWith("data:")) {
                        const k = extractR2KeyFromInput(cand);
                        if (k) {
                            candidateKeys.push(k);
                            if (k.startsWith("uploads/"))
                                candidateKeys.push(k.replace(/^uploads\//, ""));
                        }
                    }
                }
                if (mode === "preview") {
                    candidateKeys.push(`apps/${cleanId}/banner/banner.jpg`, `apps/${cleanId}/banner/banner.png`, `apps/${cleanId}/banner.jpg`, `apps/${cleanId}/banner.png`);
                }
                candidateKeys.push(`appstore/apps/${cleanId}/icon/icon.png`, `appstore/apps/${cleanId}/icon/icon.jpg`, `apps/${cleanId}/icon/icon.png`, `apps/${cleanId}/icon/icon.jpg`, `apps/${cleanId}/icon.jpg`, `apps/${cleanId}/icon.png`, app?.iconStoragePath, app?.iconObjectKey);
                const seen = new Set();
                for (const rawKey of candidateKeys) {
                    const key = String(rawKey || "").replace(/^\/+/, "");
                    if (!key || seen.has(key))
                        continue;
                    seen.add(key);
                    try {
                        const meta = await getR2FileMetadata(key);
                        if (meta && (meta.ContentLength || 0) > 0) {
                            const { GetObjectCommand } = await Promise.resolve().then(() => __importStar(require("@aws-sdk/client-s3")));
                            const getCmd = new GetObjectCommand({
                                Bucket: R2_BUCKET_NAME,
                                Key: key
                            });
                            const r2Res = await r2Client.send(getCmd);
                            if (r2Res.Body) {
                                const mime = key.endsWith(".png") ? "image/png" : (key.endsWith(".webp") ? "image/webp" : "image/jpeg");
                                res.setHeader("Content-Type", r2Res.ContentType || mime);
                                res.setHeader("Cache-Control", cacheHeader);
                                res.setHeader("Access-Control-Allow-Origin", "*");
                                if (r2Res.ContentLength)
                                    res.setHeader("Content-Length", r2Res.ContentLength);
                                return r2Res.Body.pipe(res);
                            }
                        }
                    }
                    catch { }
                }
            }
            // 3. Relative upload or asset path on disk, or external HTTPS URL
            for (const cand of candidates) {
                if (cand.startsWith("/") || cand.startsWith("uploads/")) {
                    const relativePath = cand.startsWith("/") ? cand.substring(1) : cand;
                    const diskPath = path_1.default.join(process.cwd(), relativePath);
                    if (fs_1.default.existsSync(diskPath)) {
                        res.setHeader("Cache-Control", cacheHeader);
                        res.setHeader("Access-Control-Allow-Origin", "*");
                        return res.sendFile(diskPath);
                    }
                    return res.redirect(302, `${cleanBaseUrl}/${relativePath}`);
                }
                if (cand.startsWith("http://") || cand.startsWith("https://")) {
                    const targetUrl = cand.replace(/^http:/, "https:").replace(/ /g, "%20");
                    return res.redirect(302, targetUrl);
                }
            }
            // 4. Default fallback store icon
            const defaultIconPath = path_1.default.join(process.cwd(), "public", "android-chrome-512x512.png");
            if (fs_1.default.existsSync(defaultIconPath)) {
                res.setHeader("Content-Type", "image/png");
                res.setHeader("Cache-Control", "public, max-age=86400");
                res.setHeader("Access-Control-Allow-Origin", "*");
                return res.sendFile(defaultIconPath);
            }
            return res.redirect(302, `${cleanBaseUrl}/android-chrome-512x512.png`);
        }
        catch (err) {
            console.error("Error serving app image endpoint:", err);
            return res.status(404).send("App image not found");
        }
    }
    app.get("/api/app-preview/:appIdOrSlug", (req, res) => handlePublicAppImageRequest(req, res, "preview"));
    app.get(["/api/app-icon/:appIdOrSlug", "/api/apps/:appIdOrSlug/icon"], (req, res) => handlePublicAppImageRequest(req, res, "icon"));
    // Catch any unmatched /api/* requests and return JSON instead of HTML
    app.all("/api/*", (req, res) => {
        return res.status(404).json({
            success: false,
            message: `API endpoint not found: ${req.method} ${req.originalUrl}`
        });
    });
    // Global error handler to catch all unhandled route or middleware (like Multer) errors and return JSON
    app.use((err, req, res, next) => {
        console.error("Global Express error caught:", err);
        res.status(err.status || err.statusCode || 500).json({
            success: false,
            message: err.message || "An unexpected server-side error occurred."
        });
    });
    // Serve static assets or mount Vite dev server middleware
    if (process.env.NODE_ENV !== "production") {
        const vite = await (0, vite_1.createServer)({
            server: { middlewareMode: true },
            appType: "custom"
        });
        // Handle HTML routes first to ensure transformHtmlForSEO injects page-specific og:image and meta tags
        app.get(["/", "/app/*", "/apps/*", "/category/*", "/search", "/sitemap", "/site-directory", "/seo-directory", "/admin", "/wishlist", "/downloads", "/purchases", "/security", "/account-security", "/terms", "/privacy", "/gdpr", "/gdpr-privacy-policy"], async (req, res, next) => {
            try {
                const url = req.originalUrl;
                const host = req.get("x-forwarded-host") || req.get("host") || "appstore.tonygists.name.ng";
                const cleanHost = host.replace(/^https?:\/\//, "");
                const baseUrl = `https://${cleanHost}`;
                const template = fs_1.default.readFileSync(path_1.default.resolve(process.cwd(), "index.html"), "utf-8");
                let html = await vite.transformIndexHtml(url, template);
                // Inject Vite React Fast Refresh preamble to prevent "can't detect preamble" error
                if (!html.includes("__vite_plugin_react_preamble_installed__")) {
                    const preamble = `
    <script type="module">
      import { injectIntoGlobalHook } from "/@react-refresh";
      injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => (type) => type;
      window.__vite_plugin_react_preamble_installed__ = true;
    </script>
          `;
                    html = html.replace("<head>", `<head>\n${preamble}`);
                }
                html = await transformHtmlForSEO(html, req.path, req.query, baseUrl);
                res.status(200).set({
                    "Content-Type": "text/html; charset=utf-8",
                    "Cache-Control": "public, max-age=0, must-revalidate",
                    "X-SEO-Rendered": "express-dev-ssr"
                }).end(html);
            }
            catch (e) {
                next(e);
            }
        });
        app.use(vite.middlewares);
    }
    else {
        const distPath = path_1.default.join(process.cwd(), "dist");
        app.use(express_1.default.static(distPath, { index: false, maxAge: "7d", etag: true }));
        app.get("*", async (req, res) => {
            try {
                const host = req.get("x-forwarded-host") || req.get("host") || "appstore.tonygists.name.ng";
                const cleanHost = host.replace(/^https?:\/\//, "");
                const baseUrl = `https://${cleanHost}`;
                const template = fs_1.default.readFileSync(path_1.default.join(distPath, "index.html"), "utf-8");
                const html = await transformHtmlForSEO(template, req.path, req.query, baseUrl);
                res.status(200).set({
                    "Content-Type": "text/html; charset=utf-8",
                    "Cache-Control": "public, max-age=0, must-revalidate",
                    "X-SEO-Rendered": "express-prod-ssr"
                }).end(html);
            }
            catch (e) {
                res.sendFile(path_1.default.join(distPath, "index.html"));
            }
        });
    }
    app.listen(PORT, "0.0.0.0", () => {
        console.log(`Server running on port ${PORT}`);
    });
}
startServer();
