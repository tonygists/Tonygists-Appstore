"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.calculateBufferSha256 = calculateBufferSha256;
exports.generateStructuredR2Key = generateStructuredR2Key;
exports.generateR2MetadataKey = generateR2MetadataKey;
exports.generateR2ReleaseKey = generateR2ReleaseKey;
exports.generateR2CatalogKey = generateR2CatalogKey;
exports.generateUniqueApkKey = generateUniqueApkKey;
const crypto_1 = __importDefault(require("crypto"));
const path_1 = __importDefault(require("path"));
function calculateBufferSha256(buffer) {
    return crypto_1.default.createHash("sha256").update(buffer).digest("hex");
}
function generateStructuredR2Key(appId, assetType, sha256Hash, originalFilename, version) {
    const cleanAppId = appId.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "-") || "general";
    const ext = path_1.default.extname(originalFilename).toLowerCase() || (assetType === "apk" ? ".apk" : ".png");
    const cleanBaseName = path_1.default.basename(originalFilename, ext).replace(/[^a-zA-Z0-9._-]/g, "_") || "asset";
    const shortHash = sha256Hash ? sha256Hash.slice(0, 16) : Date.now().toString(36);
    switch (assetType) {
        case "icon":
            return `appstore/apps/${cleanAppId}/icon/icon${ext}`;
        case "screenshot":
            return `appstore/apps/${cleanAppId}/screenshots/${cleanBaseName}_${shortHash}${ext}`;
        case "featured":
            return `appstore/apps/${cleanAppId}/feature/feature${ext}`;
        case "banner":
            return `appstore/apps/${cleanAppId}/banner/banner${ext}`;
        case "apk": {
            const cleanVer = (version || "v1.0.0").replace(/[^a-zA-Z0-9._-]/g, "_");
            const apkName = originalFilename.endsWith(".apk") || originalFilename.endsWith(".aab")
                ? path_1.default.basename(originalFilename).replace(/[^a-zA-Z0-9._-]/g, "_")
                : `${cleanAppId}_${cleanVer}.apk`;
            return `appstore/apps/${cleanAppId}/assets/${apkName}`;
        }
        default:
            return `appstore/apps/${cleanAppId}/assets/${cleanBaseName}_${shortHash}${ext}`;
    }
}
function generateR2MetadataKey(appId) {
    const cleanAppId = appId.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "-") || "general";
    return `appstore/apps/${cleanAppId}/metadata.json`;
}
function generateR2ReleaseKey(appId, version) {
    const cleanAppId = appId.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "-") || "general";
    const cleanVer = (version || "v1.0.0").replace(/[^a-zA-Z0-9._-]/g, "_");
    return `appstore/apps/${cleanAppId}/releases/${cleanVer}/release.json`;
}
function generateR2CatalogKey() {
    return `appstore/catalog.json`;
}
function generateUniqueApkKey(appId, versionCode, uploadId, originalFilename) {
    const cleanAppId = appId.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "-") || "general";
    const cleanVer = String(versionCode).replace(/[^a-zA-Z0-9._-]/g, "_");
    const cleanUploadId = uploadId.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = path_1.default.extname(originalFilename).toLowerCase() || ".apk";
    const cleanFileName = path_1.default.basename(originalFilename, ext).replace(/[^a-zA-Z0-9._-]/g, "_");
    return `apps/${cleanAppId}/releases/${cleanVer}/${cleanUploadId}/${cleanFileName}${ext}`;
}
