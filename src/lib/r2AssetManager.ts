import { S3Client, PutObjectCommand, DeleteObjectCommand, HeadObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import crypto from "crypto";
import path from "path";
import fs from "fs";

export type AssetType = "icon" | "screenshot" | "featured" | "banner" | "apk" | "other";

export interface AppAssetRecord {
  id: string;
  app_id: string;
  asset_type: AssetType;
  r2_bucket: string;
  r2_key: string;
  r2_url: string;
  sha256_hash: string;
  filename: string;
  mime_type: string;
  file_size: number;
  created_at: string;
  updated_at: string;
}

export interface AssetAuditLog {
  id: string;
  admin_id: string;
  admin_email: string;
  app_id: string;
  asset_id?: string;
  action: "UPLOAD" | "REUSE_EXISTING" | "REPLACE" | "DELETE" | "DELETE_DRAFT" | "DELETE_APP" | "PUBLISH" | "SUSPEND" | "RESTORE";
  r2_key?: string;
  timestamp: string;
  status: "success" | "failure";
  details?: string;
  error?: string;
}

export function calculateBufferSha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export function generateStructuredR2Key(appId: string, assetType: AssetType, sha256Hash: string, originalFilename: string, version?: string): string {
  const cleanAppId = appId.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "-") || "general";
  const ext = path.extname(originalFilename).toLowerCase() || (assetType === "apk" ? ".apk" : ".png");
  const cleanBaseName = path.basename(originalFilename, ext).replace(/[^a-zA-Z0-9._-]/g, "_") || "asset";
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
        ? path.basename(originalFilename).replace(/[^a-zA-Z0-9._-]/g, "_")
        : `${cleanAppId}_${cleanVer}.apk`;
      return `appstore/apps/${cleanAppId}/assets/${apkName}`;
    }
    default:
      return `appstore/apps/${cleanAppId}/assets/${cleanBaseName}_${shortHash}${ext}`;
  }
}

export function generateR2MetadataKey(appId: string): string {
  const cleanAppId = appId.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "-") || "general";
  return `appstore/apps/${cleanAppId}/metadata.json`;
}

export function generateR2ReleaseKey(appId: string, version?: string): string {
  const cleanAppId = appId.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "-") || "general";
  const cleanVer = (version || "v1.0.0").replace(/[^a-zA-Z0-9._-]/g, "_");
  return `appstore/apps/${cleanAppId}/releases/${cleanVer}/release.json`;
}

export function generateR2CatalogKey(): string {
  return `appstore/catalog.json`;
}

export function generateUniqueApkKey(appId: string, versionCode: number | string, uploadId: string, originalFilename: string): string {
  const cleanAppId = appId.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "-") || "general";
  const cleanVer = String(versionCode).replace(/[^a-zA-Z0-9._-]/g, "_");
  const cleanUploadId = uploadId.replace(/[^a-zA-Z0-9._-]/g, "_");
  const ext = path.extname(originalFilename).toLowerCase() || ".apk";
  const cleanFileName = path.basename(originalFilename, ext).replace(/[^a-zA-Z0-9._-]/g, "_");
  
  return `apps/${cleanAppId}/releases/${cleanVer}/${cleanUploadId}/${cleanFileName}${ext}`;
}
