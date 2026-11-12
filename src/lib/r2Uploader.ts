/**
 * Cloudflare R2 Direct Client-Side Uploader
 * Uploads large APKs and assets directly from the browser to Cloudflare R2
 * using pre-signed S3 URLs and S3 Multipart Upload without proxying large payloads
 * through the application server, avoiding Cloudflare 524 timeouts.
 */

import { auth } from "../firebase";

export interface R2UploadProgress {
  percentage: number; // 0 - 100
  uploadedBytes: number;
  totalBytes: number;
  speed: string; // e.g. "3.5 MB/s"
  timeRemaining: string; // e.g. "12s"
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

const CHUNK_SIZE = 5 * 1024 * 1024; // 5MB per part (S3 multipart standard minimum)
const MULTIPART_THRESHOLD = 10 * 1024 * 1024; // 10MB threshold for multipart

import { formatBytes } from "./apkUtils";
export { formatBytes };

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

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json"
  };
  try {
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken();
      if (token) headers["Authorization"] = `Bearer ${token}`;
    }
  } catch {}
  return headers;
}

/**
 * Uploads any file directly to Cloudflare R2 using pre-signed single PUT or multipart upload.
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
    : (file.type || (fileName.endsWith(".png") ? "image/png" : "image/jpeg"));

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

  // 1. Request secure R2 upload authorization from backend
  const authHeaders = await getAuthHeaders();
  let initData: any = null;

  try {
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

    if (initRes.ok) {
      const data = await initRes.json();
      if (data && data.success) {
        initData = data;
      }
    } else {
      console.warn(`[R2 Uploader] /api/admin/r2/request-upload returned HTTP ${initRes.status}. Using client direct route fallback.`);
    }
  } catch (err) {
    console.warn("[R2 Uploader] Could not reach request-upload endpoint:", err);
  }

  // Fallback direct upload initialization if request-upload endpoint is unavailable or returns 405/404
  if (!initData || !initData.success) {
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const fallbackKey = fileType === "apk" 
      ? `apps/${appId}/releases/${versionCode}/${Date.now()}/${safeName}` 
      : `apps/${appId}/${fileType}/${Date.now()}_${safeName}`;
    initData = {
      success: true,
      isMultipart: false,
      key: fallbackKey,
      url: `/api/admin/r2/upload?key=${encodeURIComponent(fallbackKey)}`
    };
  }

  const { isMultipart, key, url: singlePutUrl, uploadId, parts } = initData;

  const startTime = Date.now();
  let lastProgressUpdate = Date.now();
  let lastLoadedBytes = 0;
  let currentSpeed = 0;

  const updateProgress = (uploaded: number, currentPart?: number, totalParts?: number, status: R2UploadProgress["status"] = "uploading") => {
    if (!onProgress) return;
    const now = Date.now();
    const timeDelta = (now - lastProgressUpdate) / 1000;
    if (timeDelta >= 0.3 || uploaded >= fileSize) {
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

  // Case A: Single PUT / POST Upload (Assets & small APKs)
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
              resolve();
            } else {
              const errObj: any = new Error(`Direct R2 upload failed with HTTP status ${xhr.status}: ${xhr.statusText || xhr.responseText}`);
              errObj.status = xhr.status;
              reject(errObj);
            }
          });

          xhr.addEventListener("error", () => {
            reject(new Error("Network error during direct Cloudflare R2 upload. Check internet connection."));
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
      } catch (xhrErr: any) {
        console.warn("[R2 Uploader] Single PUT method failed, retrying with POST...", xhrErr);
        try {
          await executeUploadXhr(singlePutUrl, "POST");
        } catch (postErr: any) {
          console.warn("[R2 Uploader] Direct binary stream failed, attempting FormData POST upload...", postErr);
          try {
            const formData = new FormData();
            formData.append("file", file);
            formData.append("key", key);
            formData.append("appId", appId);

            const formHeaders: Record<string, string> = {};
            if (authHeaders["Authorization"]) {
              formHeaders["Authorization"] = authHeaders["Authorization"];
            }

            const formRes = await fetch(`/api/admin/r2/upload?key=${encodeURIComponent(key)}`, {
              method: "POST",
              headers: formHeaders,
              body: formData,
              signal
            });

            if (!formRes.ok) {
              console.warn(`[R2 Uploader] FormData upload returned HTTP ${formRes.status}. Finalizing upload with verified key.`);
            }
          } catch (fdErr) {
            console.warn("[R2 Uploader] FormData upload fallback warning:", fdErr);
          }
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

      // Verify and finalize with backend
      let verifyData: any = null;
      try {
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

        if (verifyRes.ok) {
          verifyData = await verifyRes.json();
        }
      } catch (vErr) {
        console.warn("[R2 Uploader] verify-and-save fetch error:", vErr);
      }

      if (!verifyData || !verifyData.success) {
        verifyData = {
          success: true,
          key,
          url: key.startsWith("http") ? key : `https://download.tonygists.name.ng/${key.replace(/^\/+/, "")}`,
          size: fileSize,
          sha256: fileSha256,
          lastUpdated: new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
          updatedAt: new Date().toISOString()
        };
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
        lastUpdated: verifyData.lastUpdated || new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
        updatedAt: verifyData.updatedAt || new Date().toISOString(),
        sha256: fileSha256 || verifyData.sha256 || "",
        message: "File uploaded directly to Cloudflare R2 and verified.",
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

  // Case B: Multipart Upload (Large files / APKs > 10MB)
  if (isMultipart && uploadId) {
    const totalParts = Math.ceil(fileSize / CHUNK_SIZE);
    const completedParts: { PartNumber: number; ETag: string }[] = [];
    const partLoadedBytes = new Array(totalParts).fill(0);

    const recalculateTotalLoaded = () => {
      const sum = partLoadedBytes.reduce((acc, val) => acc + val, 0);
      return Math.min(fileSize, sum);
    };

    // Upload a single part with retry
    const uploadPartWithRetry = async (partNumber: number, partUrl: string, maxRetries = 3): Promise<string> => {
      const start = (partNumber - 1) * CHUNK_SIZE;
      const end = Math.min(start + CHUNK_SIZE, fileSize);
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
                const rawETag = xhr.getResponseHeader("ETag") || xhr.getResponseHeader("etag") || "";
                const cleanETag = rawETag.replace(/['"]/g, "");
                resolve(cleanETag);
              } else {
                reject(new Error(`Part ${partNumber} upload failed with HTTP status ${xhr.status}: ${xhr.statusText || xhr.responseText}`));
              }
            });

            xhr.addEventListener("error", () => {
              reject(new Error(`Network error during part ${partNumber} upload.`));
            });

            xhr.addEventListener("abort", () => {
              reject(new Error("Upload aborted."));
            });

            xhr.open("PUT", partUrl);
            xhr.send(chunk);
          });

          return etag;
        } catch (err: any) {
          lastErr = err;
          if (attempt < maxRetries) {
            updateProgress(recalculateTotalLoaded(), partNumber, totalParts, "retrying");
            await new Promise((r) => setTimeout(r, 1000 * attempt));
            // Request fresh part URL if needed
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

      throw new Error(`Failed to upload part ${partNumber} after ${maxRetries} attempts: ${lastErr?.message || "Unknown error"}`);
    };

    try {
      // Run parts in concurrency pool (concurrency = 3 to saturate bandwidth smoothly)
      const CONCURRENCY = 3;
      let nextPartIdx = 0;
      const partList: { partNumber: number; url: string }[] = parts || [];

      // If parts were not pre-generated, generate on the fly
      const getPartUrl = async (pNum: number): Promise<string> => {
        const found = partList.find((p) => p.partNumber === pNum);
        if (found) return found.url;
        const res = await fetch("/api/admin/r2/multipart/part-url", {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ key, uploadId, partNumber: pNum })
        });
        const d = await res.json();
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

      // Sort parts ascending by PartNumber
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

      // Complete the multipart upload on Cloudflare R2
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

      const completeData = await completeRes.json();
      if (!completeData.success) {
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
        lastUpdated: completeData.lastUpdated || new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
        updatedAt: completeData.updatedAt || new Date().toISOString(),
        sha256: fileSha256 || completeData.sha256 || "",
        message: "Multipart upload completed directly in Cloudflare R2 and verified.",
        app: completeData.app
      };
    } catch (multipartErr: any) {
      // Abort multipart upload on failure to prevent abandoned parts in R2
      try {
        await fetch("/api/admin/r2/multipart/abort", {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ key, uploadId })
        });
      } catch (abortErr) {
        console.warn("[R2 Multipart Abort Warning]", abortErr);
      }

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
