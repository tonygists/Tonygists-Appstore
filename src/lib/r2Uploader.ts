/**
 * Cloudflare R2 Direct Client-Side Uploader
 * Uploads APKs and media assets directly to Cloudflare R2 using either
 * S3 pre-signed URLs / multipart (when S3 credentials exist) or Cloudflare
 * Worker/Pages Function R2 bindings (PUT & native R2 chunked multipart).
 */

import { auth } from "../firebase";
import { formatBytes } from "./apkUtils";
export { formatBytes };

export interface R2UploadProgress {
  percentage: number; // 0 - 100
  uploadedBytes: number;
  totalBytes: number;
  speed: string;
  timeRemaining: string;
  status: "preparing" | "uploading" | "verifying" | "completed" | "failed" | "retrying";
  currentPart?: number;
  totalParts?: number;
  error?: string;
}

export interface R2UploadOptions {
  appId: string;
  fileType: "apk" | "icon" | "screenshot" | "banner" | "feature" | "asset";
  fileName?: string;
  versionName?: string;
  versionCode?: number;
  packageName?: string;
  slotIndex?: number;
  onProgress?: (info: R2UploadProgress) => void;
  signal?: AbortSignal;
}

export interface R2UploadResult {
  success: boolean;
  key: string;
  url: string;
  size: number;
  lastUpdated?: string;
  updatedAt?: string;
  sha256?: string;
  message?: string;
  app?: any;
}

const DEFAULT_CHUNK_SIZE = 8 * 1024 * 1024; // 8MB per part (above S3/R2 5MB minimum, well within 100MB Worker limit)

function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec <= 0) return "0 KB/s";
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
}

function formatTime(seconds: number): string {
  if (seconds <= 0 || !isFinite(seconds)) return "0s";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${mins}m ${secs}s`;
}

async function getAuthHeaders(includeJsonContentType = true): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (includeJsonContentType) {
    headers["Content-Type"] = "application/json";
  }
  try {
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken();
      if (token) headers["Authorization"] = `Bearer ${token}`;
    }
  } catch {}
  return headers;
}

async function parseJsonResponseSafe(res: Response, endpointLabel: string): Promise<any> {
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const text = await res.text().catch(() => "");
  if (contentType.includes("text/html") || text.trim().startsWith("<!DOCTYPE") || text.trim().startsWith("<html")) {
    throw new Error(`Backend endpoint ${endpointLabel} returned HTML instead of JSON. Ensure Cloudflare Pages Functions / Worker backend is deployed.`);
  }
  if (!text) {
    if (!res.ok) {
      throw new Error(`${endpointLabel} failed with HTTP ${res.status} ${res.statusText || ""}`.trim());
    }
    return {};
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${endpointLabel} returned non-JSON response (HTTP ${res.status}): ${text.slice(0, 160)}`);
  }
}

/**
 * Uploads any file directly to Cloudflare R2 using single PUT or multipart upload.
 */
export async function uploadFileDirectToR2(
  file: File | Blob,
  options: R2UploadOptions
): Promise<R2UploadResult> {
  const { appId, fileType, versionName = "1.0.0", versionCode = 1, packageName = "", onProgress, signal } = options;
  const fileName = options.fileName || (file as File).name || `${fileType}-${Date.now()}`;
  const fileSize = file.size;
  const mimeType = fileType === "apk"
    ? "application/vnd.android.package-archive"
    : (file.type || (fileName.endsWith(".png") ? "image/png" : fileName.endsWith(".webp") ? "image/webp" : "image/jpeg"));

  if (onProgress) {
    onProgress({
      percentage: 0,
      uploadedBytes: 0,
      totalBytes: fileSize,
      speed: "Calculating...",
      timeRemaining: "Estimating...",
      status: "preparing"
    });
  }

  let fileSha256 = "";
  try {
    const arrayBuffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", arrayBuffer);
    fileSha256 = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
  } catch {}

  const authHeaders = await getAuthHeaders(true);

  // 1. Request R2 upload session from backend Worker / Pages Function
  const initRes = await fetch("/api/admin/r2/request-upload", {
    method: "POST",
    headers: authHeaders,
    body: JSON.stringify({
      appId,
      fileType,
      fileName,
      fileSize,
      mimeType,
      versionName,
      versionCode,
      packageName,
      slotIndex: options.slotIndex
    }),
    signal
  });

  const initData = await parseJsonResponseSafe(initRes, "/api/admin/r2/request-upload");
  if (!initRes.ok || !initData?.success) {
    throw new Error(initData?.message || initData?.error || `Failed to initialize R2 upload (HTTP ${initRes.status})`);
  }

  const { isMultipart, key, url: singlePutUrl, uploadId, parts, chunkSize: serverChunkSize } = initData;
  const partChunkSize = Number(serverChunkSize) || DEFAULT_CHUNK_SIZE;

  let lastProgressUpdate = Date.now();
  let lastLoadedBytes = 0;
  let currentSpeed = 0;

  const updateProgress = (uploaded: number, currentPart?: number, totalParts?: number, status: R2UploadProgress["status"] = "uploading") => {
    if (!onProgress) return;
    const now = Date.now();
    const timeDelta = (now - lastProgressUpdate) / 1000;
    if (timeDelta >= 0.25 || uploaded >= fileSize) {
      const bytesDelta = uploaded - lastLoadedBytes;
      if (timeDelta > 0 && bytesDelta > 0) {
        currentSpeed = bytesDelta / timeDelta;
      }
      lastProgressUpdate = now;
      lastLoadedBytes = uploaded;
    }

    const remainingBytes = Math.max(0, fileSize - uploaded);
    const estSeconds = currentSpeed > 0 ? remainingBytes / currentSpeed : 0;
    const percentage = fileSize > 0 ? Math.min(99, Math.round((uploaded / fileSize) * 100)) : 0;

    onProgress({
      percentage,
      uploadedBytes: uploaded,
      totalBytes: fileSize,
      speed: formatSpeed(currentSpeed),
      timeRemaining: formatTime(estSeconds),
      status,
      currentPart,
      totalParts
    });
  };

  // Case A: Single PUT / POST Upload
  if (!isMultipart && singlePutUrl) {
    try {
      const executeUploadXhr = (url: string, method: "PUT" | "POST"): Promise<void> => {
        return new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          if (signal) {
            signal.addEventListener("abort", () => {
              xhr.abort();
              reject(new Error("Upload aborted by user."));
            });
          }

          xhr.upload.addEventListener("progress", (e) => {
            if (e.lengthComputable) {
              updateProgress(e.loaded);
            }
          });

          xhr.addEventListener("load", () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              // Ensure relative backend upload endpoints didn't accidentally serve SPA HTML
              const respCt = (xhr.getResponseHeader("content-type") || "").toLowerCase();
              if (!url.startsWith("http") && respCt.includes("text/html")) {
                reject(new Error("R2 upload endpoint returned HTML instead of API JSON. Check Worker/Pages routing."));
                return;
              }
              resolve();
            } else {
              const errObj: any = new Error(`Direct R2 upload failed (HTTP ${xhr.status}): ${xhr.statusText || xhr.responseText?.slice(0, 160) || ""}`);
              errObj.status = xhr.status;
              reject(errObj);
            }
          });

          xhr.addEventListener("error", () => {
            reject(new Error("Network error during direct Cloudflare R2 upload."));
          });

          xhr.addEventListener("abort", () => {
            reject(new Error("Upload aborted."));
          });

          xhr.open(method, url);
          xhr.setRequestHeader("Content-Type", mimeType);
          if (!url.startsWith("http://") && !url.startsWith("https://")) {
            if (authHeaders["Authorization"]) {
              xhr.setRequestHeader("Authorization", authHeaders["Authorization"]);
            }
          }
          xhr.send(file);
        });
      };

      try {
        await executeUploadXhr(singlePutUrl, "PUT");
      } catch (putErr: any) {
        // Retry with POST only if using our own same-origin Worker upload route
        if (!singlePutUrl.startsWith("http://") && !singlePutUrl.startsWith("https://")) {
          await executeUploadXhr(singlePutUrl, "POST");
        } else {
          throw putErr;
        }
      }

      if (onProgress) {
        onProgress({
          percentage: 99,
          uploadedBytes: fileSize,
          totalBytes: fileSize,
          speed: "Verifying...",
          timeRemaining: "Finishing...",
          status: "verifying"
        });
      }

      // Verify and commit uploaded R2 object metadata into Cloudflare D1
      const verifyRes = await fetch("/api/admin/r2/verify-and-save", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          appId,
          key,
          fileType,
          fileName,
          fileSize,
          versionName,
          versionCode,
          packageName,
          slotIndex: options.slotIndex,
          sha256: fileSha256
        }),
        signal
      });

      const verifyData = await parseJsonResponseSafe(verifyRes, "/api/admin/r2/verify-and-save");
      if (!verifyRes.ok || !verifyData?.success) {
        throw new Error(verifyData?.message || verifyData?.error || `R2 verification failed (HTTP ${verifyRes.status}).`);
      }

      if (onProgress) {
        onProgress({
          percentage: 100,
          uploadedBytes: fileSize,
          totalBytes: fileSize,
          speed: "Complete",
          timeRemaining: "Complete",
          status: "completed"
        });
      }

      const canonicalUrl = verifyData.url || (key.startsWith("http") ? key : `https://download.tonygists.name.ng/${key.replace(/^\/+/, "")}`);

      return {
        success: true,
        key,
        url: canonicalUrl,
        size: verifyData.size || fileSize,
        lastUpdated: verifyData.lastUpdated,
        updatedAt: verifyData.updatedAt,
        sha256: fileSha256 || verifyData.sha256 || "",
        message: "File uploaded to Cloudflare R2 and verified in Cloudflare D1.",
        app: verifyData.app
      };
    } catch (err: any) {
      if (onProgress) {
        onProgress({
          percentage: 0,
          uploadedBytes: 0,
          totalBytes: fileSize,
          speed: "0 KB/s",
          timeRemaining: "Failed",
          status: "failed",
          error: err.message
        });
      }
      throw err;
    }
  }

  // Case B: Multipart Upload (Large files / APKs)
  if (isMultipart && uploadId) {
    const totalParts = Math.ceil(fileSize / partChunkSize);
    const completedParts: { PartNumber: number; ETag: string }[] = [];
    const partLoadedBytes = new Array(totalParts).fill(0);

    const recalculateTotalLoaded = () => {
      const sum = partLoadedBytes.reduce((acc, val) => acc + val, 0);
      return Math.min(fileSize, sum);
    };

    const uploadPartWithRetry = async (partNumber: number, partUrl: string, maxRetries = 3): Promise<string> => {
      const start = (partNumber - 1) * partChunkSize;
      const end = Math.min(start + partChunkSize, fileSize);
      const chunk = file.slice(start, end);
      const chunkBytes = end - start;

      let attempt = 0;
      let lastErr: any = null;

      while (attempt < maxRetries) {
        attempt++;
        if (signal?.aborted) throw new Error("Upload aborted by user.");

        try {
          const etag = await new Promise<string>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            if (signal) {
              signal.addEventListener("abort", () => {
                xhr.abort();
                reject(new Error("Upload aborted by user."));
              });
            }

            xhr.upload.addEventListener("progress", (e) => {
              if (e.lengthComputable) {
                partLoadedBytes[partNumber - 1] = e.loaded;
                updateProgress(recalculateTotalLoaded(), partNumber, totalParts);
              }
            });

            xhr.addEventListener("load", () => {
              if (xhr.status >= 200 && xhr.status < 300) {
                partLoadedBytes[partNumber - 1] = chunkBytes;
                updateProgress(recalculateTotalLoaded(), partNumber, totalParts);
                let etagVal = (xhr.getResponseHeader("ETag") || xhr.getResponseHeader("etag") || "").replace(/['"]/g, "");
                if (!etagVal && xhr.responseText) {
                  try {
                    const parsed = JSON.parse(xhr.responseText);
                    if (parsed?.etag) etagVal = String(parsed.etag).replace(/['"]/g, "");
                  } catch {}
                }
                resolve(etagVal);
              } else {
                reject(new Error(`Part ${partNumber} upload failed (HTTP ${xhr.status}): ${xhr.statusText || xhr.responseText?.slice(0, 120) || ""}`));
              }
            });

            xhr.addEventListener("error", () => {
              reject(new Error(`Network error during part ${partNumber} upload.`));
            });

            xhr.addEventListener("abort", () => {
              reject(new Error("Upload aborted."));
            });

            xhr.open("PUT", partUrl);
            if (!partUrl.startsWith("http://") && !partUrl.startsWith("https://")) {
              if (authHeaders["Authorization"]) {
                xhr.setRequestHeader("Authorization", authHeaders["Authorization"]);
              }
            }
            xhr.send(chunk);
          });

          return etag;
        } catch (err: any) {
          lastErr = err;
          if (attempt < maxRetries) {
            updateProgress(recalculateTotalLoaded(), partNumber, totalParts, "retrying");
            await new Promise((r) => setTimeout(r, 1000 * attempt));
            if (partUrl.startsWith("http")) {
              try {
                const refreshRes = await fetch("/api/admin/r2/multipart/part-url", {
                  method: "POST",
                  headers: authHeaders,
                  body: JSON.stringify({ key, uploadId, partNumber })
                });
                const refreshData = await refreshRes.json();
                if (refreshData.success && refreshData.url) {
                  partUrl = refreshData.url;
                }
              } catch {}
            }
          }
        }
      }

      throw new Error(`Failed to upload part ${partNumber} after ${maxRetries} attempts: ${lastErr?.message || "Unknown error"}`);
    };

    try {
      const CONCURRENCY = 3;
      let nextPartIdx = 0;
      const partList: { partNumber: number; url: string }[] = parts || [];

      const getPartUrl = async (pNum: number): Promise<string> => {
        const found = partList.find((p) => p.partNumber === pNum);
        if (found) return found.url;
        const res = await fetch("/api/admin/r2/multipart/part-url", {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ key, uploadId, partNumber: pNum })
        });
        const d = await parseJsonResponseSafe(res, "/api/admin/r2/multipart/part-url");
        if (!res.ok || !d?.url) {
          throw new Error(d?.message || `Failed to obtain URL for part ${pNum}`);
        }
        return d.url;
      };

      const workers = Array.from({ length: Math.min(CONCURRENCY, totalParts) }, async () => {
        while (nextPartIdx < totalParts) {
          const partNumber = ++nextPartIdx;
          const pUrl = await getPartUrl(partNumber);
          const etag = await uploadPartWithRetry(partNumber, pUrl);
          completedParts.push({ PartNumber: partNumber, ETag: etag });
        }
      });

      await Promise.all(workers);

      completedParts.sort((a, b) => a.PartNumber - b.PartNumber);

      if (onProgress) {
        onProgress({
          percentage: 99,
          uploadedBytes: fileSize,
          totalBytes: fileSize,
          speed: "Verifying...",
          timeRemaining: "Completing...",
          status: "verifying"
        });
      }

      const completeRes = await fetch("/api/admin/r2/multipart/complete", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          key,
          uploadId,
          parts: completedParts,
          appId,
          fileType,
          fileName,
          fileSize,
          versionName,
          versionCode,
          packageName,
          sha256: fileSha256
        })
      });

      const completeData = await parseJsonResponseSafe(completeRes, "/api/admin/r2/multipart/complete");
      if (!completeRes.ok || !completeData.success) {
        throw new Error(completeData.message || completeData.error || "Failed to complete multipart upload in R2.");
      }

      if (onProgress) {
        onProgress({
          percentage: 100,
          uploadedBytes: fileSize,
          totalBytes: fileSize,
          speed: "Complete",
          timeRemaining: "Complete",
          status: "completed"
        });
      }

      const canonicalUrl = completeData.url || (key.startsWith("http") ? key : `https://download.tonygists.name.ng/${key.replace(/^\/+/, "")}`);

      return {
        success: true,
        key,
        url: canonicalUrl,
        size: completeData.size || fileSize,
        lastUpdated: completeData.lastUpdated,
        updatedAt: completeData.updatedAt,
        sha256: fileSha256 || completeData.sha256 || "",
        message: "Multipart upload completed in Cloudflare R2 and verified.",
        app: completeData.app
      };
    } catch (multipartErr: any) {
      try {
        await fetch("/api/admin/r2/multipart/abort", {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ key, uploadId })
        });
      } catch {}

      if (onProgress) {
        onProgress({
          percentage: 0,
          uploadedBytes: 0,
          totalBytes: fileSize,
          speed: "0 KB/s",
          timeRemaining: "Failed",
          status: "failed",
          error: multipartErr.message
        });
      }

      throw multipartErr;
    }
  }

  throw new Error("Invalid R2 upload session initialization response.");
}
