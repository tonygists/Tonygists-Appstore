import { initializeApp } from "firebase/app";
import { 
  getAuth, 
  signInWithPopup, 
  GoogleAuthProvider as FirebaseGoogleAuthProvider,
  signInWithRedirect,
  getRedirectResult,
  signOut as firebaseSignOut,
  onAuthStateChanged as firebaseOnAuthStateChanged,
  signInWithEmailAndPassword as firebaseSignInWithEmailAndPassword,
  createUserWithEmailAndPassword as firebaseCreateUserWithEmailAndPassword,
  sendEmailVerification as firebaseSendEmailVerification,
  reauthenticateWithCredential as firebaseReauthenticateWithCredential,
  reauthenticateWithPopup as firebaseReauthenticateWithPopup,
  EmailAuthProvider,
  GoogleAuthProvider,
  multiFactor,
  TotpMultiFactorGenerator,
  getMultiFactorResolver,
  type User as FirebaseUser
} from "firebase/auth";
import firebaseConfig from "../firebase-applet-config.json";
import { AppDetails, UserProfile, AboutInfoSettings, SystemNotification, HtmlBlock, Review, FraudReport, FraudReportEmailLog } from "./types";
import { DEFAULT_APPS } from "./data/initialApps";
import {
  isProtectedOwnerEmail,
  normalizeUserRole,
  hydrateUserPermissions,
  syncPermissionsToLegacy
} from "./lib/permissions";

// Initialize Firebase Auth
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new FirebaseGoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

// Re-export Auth functions & MFA helpers
export {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  FirebaseUser,
  EmailAuthProvider,
  GoogleAuthProvider,
  multiFactor,
  TotpMultiFactorGenerator,
  getMultiFactorResolver,
};
export const onAuthStateChanged = firebaseOnAuthStateChanged;
export const signOut = firebaseSignOut;
export const signInWithEmailAndPassword = firebaseSignInWithEmailAndPassword;
export const createUserWithEmailAndPassword = firebaseCreateUserWithEmailAndPassword;
export const sendEmailVerification = firebaseSendEmailVerification;
export const reauthenticateWithCredential = firebaseReauthenticateWithCredential;
export const reauthenticateWithPopup = firebaseReauthenticateWithPopup;

// --- MOCK DATABASE PROXY (NO FIREBASE FIRESTORE SDK) ---
// These functions act as proxies to the application's own /api/db endpoints.
// They DO NOT connect to a real Cloud Firestore instance.
export const db = { type: "mock-db" };

class MockDocRef {
  colPath: string;
  docId: string;
  constructor(colPath: string, docId: string) {
    this.colPath = colPath;
    this.docId = docId;
  }
}

class MockCollectionRef {
  colPath: string;
  constructor(colPath: string) {
    this.colPath = colPath;
  }
}

class MockQuery {
  colPath: string;
  conditions: Array<{ field: string; op: string; val: any }>;
  orderFields: Array<{ field: string; dir: "asc" | "desc" }>;
  limitVal?: number;
  constructor(
    colPath: string,
    conditions: Array<{ field: string; op: string; val: any }> = [],
    orderFields: Array<{ field: string; dir: "asc" | "desc" }> = [],
    limitVal?: number
  ) {
    this.colPath = colPath;
    this.conditions = conditions;
    this.orderFields = orderFields;
    this.limitVal = limitVal;
  }
}

export function doc(dbAny: any, colPath: string, docId?: string): MockDocRef {
  const id = docId || Math.random().toString(36).substring(2, 15);
  return new MockDocRef(colPath, id);
}

export function collection(dbAny: any, colPath: string): MockCollectionRef {
  return new MockCollectionRef(colPath);
}

export function query(colRef: any, ...constraints: any[]): MockQuery {
  const colPath = colRef.colPath || colRef;
  const q = new MockQuery(colPath);
  for (const c of constraints) {
    if (c && c.type === "where") q.conditions.push(c);
    else if (c && c.type === "orderBy") q.orderFields.push(c);
    else if (c && c.type === "limit") q.limitVal = c.val;
  }
  return q;
}

export function where(field: string, op: string, val: any) { return { type: "where", field, op, val }; }
export function orderBy(field: string, dir: "asc" | "desc" = "asc") { return { type: "orderBy", field, dir }; }
export function limit(val: number) { return { type: "limit", val }; }

async function fetchWithRetry(url: string, init?: RequestInit, maxRetries = 3): Promise<Response> {
  let attempt = 0;
  while (attempt < maxRetries) {
    attempt++;
    try {
      const res = await fetch(url, init);
      if (res.ok) return res;
      // Never retry Cloudflare D1 quota exhaustion or explicit 503 circuit-breaker responses
      if (res.status === 503 || res.headers.get("X-D1-Quota-Exhausted") === "true") {
        return res;
      }
      if (res.status === 429 || res.status === 502 || res.status === 504) {
        if (attempt < maxRetries) {
          await new Promise(r => setTimeout(r, 1000 * attempt));
          continue;
        }
      }
      return res;
    } catch (err) {
      if (attempt >= maxRetries) throw err;
      await new Promise(r => setTimeout(r, 1000 * attempt));
    }
  }
  return fetch(url, init);
}

export async function getDoc(docRef: MockDocRef) {
  try {
    const headers = await getClientAuthHeaders();
    const res = await fetchWithRetry(`/api/db/${encodeURIComponent(docRef.colPath)}/${encodeURIComponent(docRef.docId)}`, {
      headers,
      cache: "no-store"
    });
    if (!res.ok) return { exists: () => false, data: () => undefined, id: docRef.docId };
    const json = await res.json();
    return { exists: () => !!json.data, data: () => json.data, id: docRef.docId };
  } catch { return { exists: () => false, data: () => undefined, id: docRef.docId }; }
}

export async function getDocFromServer(docRef: MockDocRef) { return await getDoc(docRef); }

export async function getDocs(q: any) {
  let colPath = typeof q === "string" ? q : (q && typeof q === "object" ? q.colPath : "apps");
  const headers = await getClientAuthHeaders();
  const res = await fetchWithRetry(`/api/db/${encodeURIComponent(colPath)}`, {
    headers,
    cache: "no-store"
  });
  const json = await res.json().catch(() => ({}));
  const list = Array.isArray(json.data) ? json.data : [];
  return {
    docs: list.map((item: any) => ({ data: () => item, id: item.id || Math.random().toString(36).substring(2, 9) })),
    empty: list.length === 0,
    size: list.length
  };
}

export async function setDoc(docRef: MockDocRef, data: any, options?: { merge?: boolean }) {
  const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
  const res = await fetch(`/api/db/${encodeURIComponent(docRef.colPath)}/${encodeURIComponent(docRef.docId)}`, {
    method: "POST",
    headers,
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || err.error || `Failed to save ${docRef.colPath} record (HTTP ${res.status})`);
  }
}

export async function updateDoc(docRef: MockDocRef, data: any) { await setDoc(docRef, data, { merge: true }); }

export async function deleteDoc(docRef: MockDocRef) {
  const headers = await getClientAuthHeaders();
  const res = await fetch(`/api/db/${encodeURIComponent(docRef.colPath)}/${encodeURIComponent(docRef.docId)}`, {
    method: "DELETE",
    headers
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || err.error || `Failed to delete ${docRef.colPath} record (HTTP ${res.status})`);
  }
}

export function onSnapshot(q: any, onNext: (snapshot: any) => void) {
  getDocs(q).then(onNext).catch(() => {});
  return () => {};
}

// Keep R2 / Storage Mock
export const storage = { type: "local-storage" };
export function ref(storageObj: any, pathStr: string) { return { fullPath: pathStr }; }
export async function uploadBytesResumable(storageRef: any, file: any) {
  return { on: (event: string, p: any, e: any, c: any) => c && c() };
}
export async function getDownloadURL(storageRef: any) { return `/api/storage/file?path=${encodeURIComponent(storageRef.fullPath)}`; }
export async function recordDownload(userIdOrAppId?: any, maybeAppId?: any, maybeAppName?: any) {
  const targetId = maybeAppId || userIdOrAppId;
  if (!targetId) return null;
  return fetch(`/api/apps/${targetId}/download`, { method: "POST" }).catch(() => {});
}
let inMemoryMfaSessionToken: string | null = null;
let inMemoryPendingAuthUid: string | null = null;

export function setClientMfaSessionToken(token: string | null) {
  inMemoryMfaSessionToken = token && String(token).trim() ? String(token).trim() : null;
}

export function getClientMfaSessionToken(): string | null {
  return inMemoryMfaSessionToken;
}

export function setClientPendingAuthUid(uid: string | null) {
  inMemoryPendingAuthUid = uid && String(uid).trim() ? String(uid).trim() : null;
}

export async function getClientAuthToken(): Promise<string> {
  try {
    if (auth.currentUser) {
      const idToken = await auth.currentUser.getIdToken().catch(() => "");
      if (idToken) return idToken;
    }
  } catch {}
  if (inMemoryPendingAuthUid && inMemoryPendingAuthUid.startsWith("user_")) {
    return inMemoryPendingAuthUid;
  }
  try {
    const uid = localStorage.getItem("current_uid") || "";
    if (uid.startsWith("user_")) return uid;
  } catch {}
  return "";
}

export async function getClientAuthHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...extra };
  const token = await getClientAuthToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (inMemoryMfaSessionToken) headers["X-MFA-Session"] = inMemoryMfaSessionToken;
  return headers;
}

export async function submitFraudReport(data: any): Promise<any> {
  const res = await fetch("/api/fraud/report", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.message || `Failed to submit fraud report (HTTP ${res.status})`);
  }
  return json;
}
const reviewsMemoryCache = new Map<string, { expiresAt: number; reviews: any[] }>();
const reviewsInflightMap = new Map<string, Promise<any[]>>();
const REVIEWS_CACHE_TTL_MS = 60_000;

export function notifyReviewsChanged(appIds?: string[]) {
  if (Array.isArray(appIds) && appIds.length > 0) {
    for (const id of appIds) {
      reviewsMemoryCache.delete(id);
    }
  } else {
    reviewsMemoryCache.clear();
  }
  try {
    window.dispatchEvent(
      new CustomEvent("tonygists:reviews-changed", {
        detail: { appIds: Array.isArray(appIds) ? appIds : undefined },
      })
    );
  } catch {}
}

export async function getReviews(appId: string, forceRefresh = false) {
  if (!appId) return [];
  const cached = reviewsMemoryCache.get(appId);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.reviews;
  }
  const existingInflight = reviewsInflightMap.get(appId);
  if (!forceRefresh && existingInflight) {
    return existingInflight;
  }

  const reqPromise = (async () => {
    try {
      const res = await fetchWithRetry(`/api/apps/${encodeURIComponent(appId)}/reviews`, {
        cache: forceRefresh ? "no-store" : "default",
      });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.reviews)) {
          reviewsMemoryCache.set(appId, { expiresAt: Date.now() + REVIEWS_CACHE_TTL_MS, reviews: json.reviews });
          return json.reviews;
        }
      }
      if (res.status === 503 || res.headers.get("X-D1-Quota-Exhausted") === "true") {
        return cached?.reviews || [];
      }
    } catch (err) {
      console.warn(`[getReviews] /api/apps/${appId}/reviews error, trying fallback:`, err);
    }

    // Fallback to /api/db/reviews?appId=...
    try {
      const res = await fetchWithRetry(`/api/db/reviews?appId=${encodeURIComponent(appId)}`, {
        cache: forceRefresh ? "no-store" : "default",
      });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.data)) {
          reviewsMemoryCache.set(appId, { expiresAt: Date.now() + REVIEWS_CACHE_TTL_MS, reviews: json.data });
          return json.data;
        }
      }
    } catch (err) {
      console.warn(`[getReviews] /api/db/reviews fallback error:`, err);
    }

    return cached?.reviews || [];
  })().finally(() => {
    reviewsInflightMap.delete(appId);
  });

  reviewsInflightMap.set(appId, reqPromise);
  return reqPromise;
}

export async function addReview(appIdOrReview: string | any, maybeReview?: any) {
  let appId = "";
  let review = maybeReview;
  if (typeof appIdOrReview === "object" && appIdOrReview !== null) {
    review = appIdOrReview;
    appId = review.appId || review.app_id;
  } else {
    appId = appIdOrReview;
  }
  if (!appId && review) {
    appId = review.appId || review.app_id;
  }
  if (!appId) throw new Error("Missing app ID for review");

  const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
  if (review.userId) headers["x-user-id"] = review.userId;
  if (review.userEmail) headers["x-user-email"] = review.userEmail;

  const res = await fetch(`/api/apps/${encodeURIComponent(appId)}/reviews`, {
    method: "POST",
    headers,
    body: JSON.stringify(review)
  });
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson.message || `Failed to submit review (${res.status})`);
  }
  const json = await res.json();
  return json.review || json;
}

export async function updateReview(appId: string, reviewId: string, data: Partial<Review>) {
  if (!appId || !reviewId) throw new Error("Missing app ID or review ID");
  const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
  if (data.userId) headers["x-user-id"] = data.userId;
  if (data.userEmail) headers["x-user-email"] = data.userEmail;

  const res = await fetch(`/api/apps/${encodeURIComponent(appId)}/reviews/${encodeURIComponent(reviewId)}`, {
    method: "PUT",
    headers,
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson.message || `Failed to update review (${res.status})`);
  }
  const json = await res.json();
  return json.review || json;
}

export async function voteHelpfulReview(appId: string, reviewId: string, userId?: string) {
  if (!appId || !reviewId) return { success: false };
  const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
  if (userId) headers["x-user-id"] = userId;

  const res = await fetch(`/api/apps/${encodeURIComponent(appId)}/reviews/${encodeURIComponent(reviewId)}/helpful`, {
    method: "POST",
    headers,
    body: JSON.stringify({ userId })
  });
  if (!res.ok) {
    return { success: false };
  }
  return await res.json();
}

export async function deleteReview(appIdOrReviewId: string, reviewIdOrAppId: string, currentUser?: { uid?: string; email?: string }) {
  let appId = "";
  let reviewId = "";
  if (appIdOrReviewId && appIdOrReviewId.startsWith("review-")) {
    reviewId = appIdOrReviewId;
    appId = reviewIdOrAppId;
  } else if (reviewIdOrAppId && reviewIdOrAppId.startsWith("review-")) {
    appId = appIdOrReviewId;
    reviewId = reviewIdOrAppId;
  } else {
    appId = appIdOrReviewId;
    reviewId = reviewIdOrAppId;
  }

  if (!appId || !reviewId) {
    reviewId = reviewId || appIdOrReviewId;
  }

  const headers = await getClientAuthHeaders();
  if (currentUser?.uid) headers["x-user-id"] = currentUser.uid;
  if (currentUser?.email) headers["x-user-email"] = currentUser.email;

  const endpoint = appId ? `/api/apps/${encodeURIComponent(appId)}/reviews/${encodeURIComponent(reviewId)}` : `/api/db/reviews/${encodeURIComponent(reviewId)}`;
  const res = await fetch(endpoint, {
    method: "DELETE",
    headers,
    cache: "no-store",
  });
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson.message || `Failed to delete review (${res.status})`);
  }
  const json = await res.json();
  notifyReviewsChanged(appId ? [appId] : undefined);
  return json;
}

export interface BulkDeleteReviewsResult {
  success: boolean;
  partial: boolean;
  deletedCount: number;
  deletedIds: string[];
  missingIds: string[];
  failedItems: Array<{ id: string; reason: string }>;
  affectedAppIds: string[];
  message: string;
}

export async function bulkDeleteReviews(ids: string[], appId?: string): Promise<BulkDeleteReviewsResult> {
  const cleanIds = Array.from(new Set(ids.map((id) => String(id).trim()).filter(Boolean)));
  if (cleanIds.length === 0) {
    throw new Error("Please select at least one review to delete.");
  }
  const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
  const body: Record<string, any> = { ids: cleanIds, action: "delete" };
  if (appId && appId !== "all") body.appId = appId;
  const res = await fetch("/api/admin/reviews/bulk-delete", {
    method: "POST",
    headers,
    cache: "no-store",
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({
    success: false,
    message: `Bulk delete failed (HTTP ${res.status}).`,
  }));
  if (!res.ok || data?.success === false) {
    const err: any = new Error(data?.message || `Bulk delete failed (HTTP ${res.status}).`);
    err.result = data;
    throw err;
  }
  const result: BulkDeleteReviewsResult = {
    success: Boolean(data.success),
    partial: Boolean(data.partial),
    deletedCount: Number(data.deletedCount ?? data.updatedCount ?? 0),
    deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
    missingIds: Array.isArray(data.missingIds) ? data.missingIds : [],
    failedItems: Array.isArray(data.failedItems) ? data.failedItems : [],
    affectedAppIds: Array.isArray(data.affectedAppIds) ? data.affectedAppIds : [],
    message: String(data.message || `Deleted ${Number(data.deletedCount ?? 0)} review(s).`),
  };
  if (result.deletedIds.length > 0) {
    notifyReviewsChanged(result.affectedAppIds);
  }
  return result;
}

export async function deleteAllReviewsByApp(appId: string): Promise<BulkDeleteReviewsResult> {
  const cleanAppId = String(appId || "").trim();
  if (!cleanAppId || cleanAppId.toLowerCase() === "all") {
    throw new Error("Please select a specific app category first.");
  }
  const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
  const res = await fetch("/api/admin/reviews/delete-by-app", {
    method: "POST",
    headers,
    cache: "no-store",
    body: JSON.stringify({ appId: cleanAppId }),
  });
  const data = await res.json().catch(() => ({
    success: false,
    message: `Delete all failed (HTTP ${res.status}).`,
  }));
  if (!res.ok || data?.success === false) {
    const err: any = new Error(data?.message || `Delete all failed (HTTP ${res.status}).`);
    err.result = data;
    throw err;
  }
  const result: BulkDeleteReviewsResult = {
    success: Boolean(data.success),
    partial: Boolean(data.partial),
    deletedCount: Number(data.deletedCount ?? 0),
    deletedIds: Array.isArray(data.deletedIds) ? data.deletedIds : [],
    missingIds: [],
    failedItems: Array.isArray(data.failedItems) ? data.failedItems : [],
    affectedAppIds: Array.isArray(data.affectedAppIds) ? data.affectedAppIds : [cleanAppId],
    message: String(data.message || `Deleted ${Number(data.deletedCount ?? 0)} review(s).`),
  };
  if (result.deletedIds.length > 0) {
    notifyReviewsChanged(result.affectedAppIds);
  }
  return result;
}
export async function uploadFileToLocalServer(
  file: File | Blob,
  onProgress?: (percent: number) => void,
  customStoragePath?: string
): Promise<string> {
  if (!file) throw new Error("No file provided for upload");
  const fileName = (file as File).name || `file_${Date.now()}`;
  const fileSize = file.size;

  const CHUNK_SIZE = 1024 * 1024; // 1MB chunks to safely stream through any proxy limit

  // For small files (< 1MB), use fast direct upload via /api/upload
  if (fileSize <= CHUNK_SIZE) {
    try {
      const formData = new FormData();
      formData.append("file", file, fileName);
      if (customStoragePath) {
        formData.append("storagePath", customStoragePath);
      }

      if (onProgress) onProgress(30);

      const uploadHeaders = await getClientAuthHeaders();
      const res = await fetch("/api/upload", {
        method: "POST",
        headers: uploadHeaders,
        body: formData
      });

      if (res.ok) {
        const data = await res.json();
        if (onProgress) onProgress(100);
        if (data.url) return data.url;
        if (data.storagePath) {
          return data.storagePath.startsWith("/") ? data.storagePath : `/uploads/${data.storagePath.replace(/^uploads\//, "")}`;
        }
      }
    } catch (e) {
      console.warn("[uploadFileToLocalServer] Direct upload attempt failed, switching to chunked upload:", e);
    }
  }

  // Chunked upload for files >= 1MB (or as fallback)
  const totalChunks = Math.max(1, Math.ceil(fileSize / CHUNK_SIZE));
  const uploadId = `upload_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

  for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
    const start = chunkIndex * CHUNK_SIZE;
    const end = Math.min(start + CHUNK_SIZE, fileSize);
    const chunk = file.slice(start, end);

    const formData = new FormData();
    formData.append("chunk", chunk, `${fileName}.part${chunkIndex}`);
    formData.append("uploadId", uploadId);
    formData.append("chunkIndex", String(chunkIndex));
    formData.append("totalChunks", String(totalChunks));
    formData.append("filename", fileName);
    if (customStoragePath) {
      formData.append("storagePath", customStoragePath);
    }

    let retries = 3;
    let success = false;
    let lastError: any = null;

    while (retries > 0 && !success) {
      try {
        const chunkHeaders = await getClientAuthHeaders();
        const res = await fetch("/api/upload-chunk", {
          method: "POST",
          headers: chunkHeaders,
          body: formData
        });

        if (res.ok) {
          const data = await res.json();
          success = true;

          const percent = Math.min(99, Math.round(((chunkIndex + 1) / totalChunks) * 100));
          if (onProgress) onProgress(percent);

          // If final chunk completed and reassembled
          if (data.completed && data.url) {
            if (onProgress) onProgress(100);
            return data.url;
          }
        } else {
          retries--;
          if (retries > 0) await new Promise((r) => setTimeout(r, 600));
        }
      } catch (err) {
        lastError = err;
        retries--;
        if (retries > 0) await new Promise((r) => setTimeout(r, 600));
      }
    }

    if (!success) {
      throw new Error(`Failed to upload chunk ${chunkIndex + 1} of ${totalChunks}: ${lastError?.message || "Network error"}`);
    }
  }

  return `/uploads/${fileName}`;
}

export async function uploadFileToStorage(
  storagePath: string,
  file: File | Blob,
  onProgress?: (percent: number) => void
): Promise<string> {
  try {
    const pathParts = storagePath.split("/");
    const appId = pathParts[1] || "general";
    let assetType = "icon";
    let slotIndex: number | undefined = undefined;
    if (storagePath.includes("/icon")) assetType = "icon";
    else if (storagePath.includes("/banner")) assetType = "banner";
    else if (storagePath.includes("/feature")) assetType = "feature";
    else if (storagePath.includes("/screenshot")) {
      assetType = "screenshot";
      const match = storagePath.match(/screenshot_(\d+)/);
      if (match) slotIndex = parseInt(match[1], 10);
    }

    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64 = btoa(binary);

    const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });

    if (onProgress) onProgress(50);

    const res = await fetch("/api/admin/media/upload", {
      method: "POST",
      headers,
      body: JSON.stringify({
        appId,
        assetType,
        fileName: (file as File).name || `${assetType}.png`,
        fileData: base64,
        mimeType: file.type || "image/png",
        slotIndex
      })
    });

    if (onProgress) onProgress(100);

    const data = await res.json().catch(() => ({}));
    if (data.success && data.url) {
      return data.url;
    }
  } catch (e) {
    console.warn("[uploadFileToStorage] R2 direct media upload fallback warning:", e);
  }

  return await uploadFileToLocalServer(file, onProgress, storagePath);
}
export async function toggleWishlist(userIdOrAppId: any, maybeAppId?: any, isWishlisted?: any): Promise<any> {
  const appId = maybeAppId || userIdOrAppId;
  const headers = await getClientAuthHeaders();
  const res = await fetch(`/api/user/wishlist/${appId}`, { method: "POST", headers }).catch(() => null);
  if (res && res.ok) {
    try { return await res.json(); } catch { return null; }
  }
  return null;
}

export function toPermanentHttpsUrl(rawUrl: string, versionTag?: string | number): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  let clean = rawUrl.trim();
  if (!clean) return "";

  // Data and blob URLs are used for local instant previews
  if (clean.startsWith("data:") || clean.startsWith("blob:")) {
    return clean;
  }

  // Strip leading /uploads/ prefix if pointing to standard R2 folder structures
  if (clean.startsWith("/uploads/")) {
    const withoutUploads = clean.replace(/^\/uploads\//, "");
    if (
      withoutUploads.startsWith("apps/") ||
      withoutUploads.startsWith("appstore/") ||
      withoutUploads.startsWith("icons/") ||
      withoutUploads.startsWith("screenshots/") ||
      withoutUploads.startsWith("banner/") ||
      withoutUploads.startsWith("feature/")
    ) {
      clean = withoutUploads;
    }
  }

  // If it is an R2 key or relative path, prepend canonical public R2 domain
  if (
    clean.startsWith("apps/") ||
    clean.startsWith("appstore/") ||
    clean.startsWith("icons/") ||
    clean.startsWith("screenshots/") ||
    clean.startsWith("banner/") ||
    clean.startsWith("feature/")
  ) {
    clean = `https://download.tonygists.name.ng/${clean}`;
  } else if (!clean.startsWith("http://") && !clean.startsWith("https://") && !clean.startsWith("/")) {
    clean = `https://download.tonygists.name.ng/${clean}`;
  }

  // Force https on R2 public domain
  if (clean.startsWith("http://download.tonygists.name.ng")) {
    clean = clean.replace("http://", "https://");
  }

  // Deterministic cache-busting when versionTag is provided
  if (versionTag && clean.includes("download.tonygists.name.ng") && !clean.includes("?v=") && !clean.includes("&v=") && !clean.includes("?t=") && !clean.includes("&t=")) {
    const sep = clean.includes("?") ? "&" : "?";
    clean = `${clean}${sep}v=${versionTag}`;
  }

  return clean;
}

export function isValidPermanentImageUrl(url: string): boolean {
  if (!url || typeof url !== "string") return false;
  const clean = url.trim();
  if (!clean || clean === "null" || clean === "undefined") return false;
  if (clean.startsWith("data:") || clean.startsWith("blob:")) return false;
  return true;
}
export function parseSafeNumber(val: any): number {
  return parseFloat(String(val)) || 0;
}
export function formatDateString(val?: any): string {
  if (!val) return "";
  const str = String(val).trim();
  // Already in "Month Day, Year" format (e.g., July 19, 2026)
  if (/^[A-Za-z]+\s+\d{1,2},\s+\d{4}$/.test(str)) {
    return str;
  }
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return parsed.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  }
  return str;
}

export function getInitialReleaseDate(app: any): string {
  if (!app) return "July 19, 2026";

  let explicit = (app.initialReleaseDate && typeof app.initialReleaseDate === "string") ? app.initialReleaseDate.trim() : "";
  let lastUpdated = (app.lastUpdated && typeof app.lastUpdated === "string") ? app.lastUpdated.trim() : "";

  // Check release history for earliest release
  let earliestReleaseDate = "";
  if (Array.isArray(app.releaseItems) && app.releaseItems.length > 0) {
    const sorted = [...app.releaseItems].sort((a: any, b: any) => {
      const tA = new Date(a.releaseDate || a.createdAt || 0).getTime();
      const tB = new Date(b.releaseDate || b.createdAt || 0).getTime();
      return tA - tB;
    });
    if (sorted[0]?.releaseDate) earliestReleaseDate = formatDateString(sorted[0].releaseDate);
    else if (sorted[0]?.createdAt) earliestReleaseDate = formatDateString(sorted[0].createdAt);
  }

  let createdDate = "";
  if (app.createdAt) createdDate = formatDateString(app.createdAt);
  else if (app.createdDate) createdDate = formatDateString(app.createdDate);

  let initialCandidate = explicit || earliestReleaseDate || createdDate || "July 19, 2026";
  initialCandidate = formatDateString(initialCandidate);

  // Chronological verification: Initial Release Date CANNOT be after Last Updated date
  if (lastUpdated) {
    const initTime = new Date(initialCandidate).getTime();
    const lastTime = new Date(formatDateString(lastUpdated)).getTime();
    if (!isNaN(initTime) && !isNaN(lastTime) && initTime > lastTime) {
      // Reversed fields detected: the earlier date is the true initial release date
      return formatDateString(lastUpdated);
    }
  }

  return initialCandidate;
}

export function getLastUpdatedDate(app: any): string {
  if (!app) return "October 23, 2026";

  let lastDate = "";
  if (app.lastUpdated && typeof app.lastUpdated === "string" && app.lastUpdated.trim()) {
    lastDate = formatDateString(app.lastUpdated);
  } else if (app.updatedAt) {
    lastDate = formatDateString(app.updatedAt);
  } else if (app.updatedDate) {
    lastDate = formatDateString(app.updatedDate);
  } else if (Array.isArray(app.releaseItems) && app.releaseItems.length > 0) {
    const sorted = [...app.releaseItems].sort((a: any, b: any) => {
      const tA = new Date(a.releaseDate || a.createdAt || 0).getTime();
      const tB = new Date(b.releaseDate || b.createdAt || 0).getTime();
      return tB - tA; // newest first
    });
    if (sorted[0]?.releaseDate) lastDate = formatDateString(sorted[0].releaseDate);
  }

  if (!lastDate) {
    lastDate = app.initialReleaseDate ? formatDateString(app.initialReleaseDate) : "October 23, 2026";
  }

  // Chronological verification: If lastUpdated is earlier than initialReleaseDate, the later date is the true update date
  if (app.initialReleaseDate) {
    const initDate = formatDateString(app.initialReleaseDate);
    const initTime = new Date(initDate).getTime();
    const lastTime = new Date(lastDate).getTime();
    if (!isNaN(initTime) && !isNaN(lastTime) && lastTime < initTime) {
      return initDate;
    }
  }

  return lastDate;
}
export { DEFAULT_APPS };

function normalizeClientUserProfile(raw: any): UserProfile {
  const normEmail = String(raw?.email || "").toLowerCase().trim();
  const uid = String(raw?.uid || raw?.id || "");
  const isOwner = isProtectedOwnerEmail(normEmail);
  const role = isOwner ? "super_admin" : normalizeUserRole(raw?.role);
  const rawPerms = raw?.permissions ?? raw?.privileges ?? {};
  const hydratedPerms = hydrateUserPermissions(role, rawPerms, raw?.adminPrivileges);
  const { permissions, adminPrivileges } = syncPermissionsToLegacy(hydratedPerms);

  return {
    ...raw,
    uid,
    id: uid,
    email: raw?.email || normEmail,
    displayName: raw?.displayName || raw?.name || (normEmail ? normEmail.split("@")[0] : "User"),
    photoURL: raw?.photoURL || "",
    role,
    permissions,
    privileges: adminPrivileges,
    adminPrivileges,
    customPermissionsConfigured: Boolean(raw?.customPermissionsConfigured || (typeof rawPerms === "object" && rawPerms && (rawPerms as any)._customConfigured))
  } as UserProfile;
}

export async function createUserProfile(uid: string, email: string, name: string, photo: string | undefined, verified: boolean): Promise<UserProfile> {
  const normEmail = (email || "").toLowerCase().trim();
  const isSuper = isProtectedOwnerEmail(normEmail);
  const defaultRole = isSuper ? "super_admin" : "user";
  const defaultPerms = hydrateUserPermissions(defaultRole);
  const { permissions, adminPrivileges } = syncPermissionsToLegacy(defaultPerms);

  const newProfile: UserProfile = {
    uid,
    id: uid,
    email: normEmail || email,
    displayName: name || (normEmail ? normEmail.split("@")[0] : "User"),
    photoURL: photo || "",
    role: defaultRole,
    permissions,
    privileges: adminPrivileges,
    adminPrivileges,
    createdAt: new Date().toISOString(),
    emailVerified: verified
  } as any;

  let authoritative = newProfile;
  try {
    const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/users", {
      method: "POST",
      headers,
      body: JSON.stringify(newProfile)
    });
    if (res.ok) {
      const json = await res.json().catch(() => null);
      const saved = json?.user || json?.profile || (json && (json.uid || json.id) ? json : null);
      if (saved) {
        authoritative = normalizeClientUserProfile(saved);
      }
    }
  } catch (e) {
    console.warn("createUserProfile error:", e);
  }
  try {
    localStorage.setItem(`profile_${uid}`, JSON.stringify(authoritative));
  } catch (_) {}
  return authoritative;
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  if (!uid) return null;
  try {
    const headers = await getClientAuthHeaders({
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Pragma": "no-cache"
    });
    const res = await fetch(`/api/users/${encodeURIComponent(uid)}?t=${Date.now()}`, {
      cache: "no-store",
      headers
    });
    if (res.ok) {
      const json = await res.json();
      const data = json?.user || json?.profile || json;
      if (data && (data.uid || data.id)) {
        const normalized = normalizeClientUserProfile(data);
        try {
          localStorage.setItem(`profile_${normalized.uid}`, JSON.stringify(normalized));
        } catch (_) {}
        return normalized;
      }
    }
  } catch (e) {
    console.warn("fetchUserProfile error:", e);
  }
  try {
    const local = localStorage.getItem(`profile_${uid}`);
    if (local) return normalizeClientUserProfile(JSON.parse(local));
  } catch (_) {}
  return null;
}

export const DEFAULT_PREMIUM_PLANS: any[] = [
  {
    id: "plan-monthly",
    name: "Developer Pro (Monthly)",
    price: 4.99,
    currency: "USD",
    duration: "monthly",
    durationLabel: "1 Month",
    description: "Publish unlimited apps with priority virus scanning and analytics.",
    features: ["Unlimited App Publishing", "Real-Time R2 Delivery", "Advanced Analytics", "Priority Verified Badge"],
    isPopular: true,
    isActive: true
  },
  {
    id: "plan-annual",
    name: "Developer Pro (Annual)",
    price: 49.99,
    currency: "USD",
    duration: "annual",
    durationLabel: "1 Year",
    description: "Annual plan with 2 months free and VIP support.",
    features: ["All Monthly Features", "2 Months Free", "Direct APK CDN Delivery", "Featured App Listing"],
    isPopular: false,
    isActive: true
  }
];

export async function getPaymentSettings(): Promise<any> {
  try {
    const headers = await getClientAuthHeaders();
    const res = await fetch("/api/db/settings/payment", { headers, cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      return data.data || {};
    }
  } catch (_) {}
  return {};
}

export async function savePaymentSettings(settings: any) {
  const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
  return fetch("/api/db/settings/payment", {
    method: "POST",
    headers,
    body: JSON.stringify(settings)
  });
}

export async function updateAppStatusTransaction(appId: string, status: string) {
  const headers = await getClientAuthHeaders({
    "Content-Type": "application/json",
    "x-admin-request": "true"
  });
  const res = await fetch(`/api/apps/status`, {
    method: "POST",
    headers,
    body: JSON.stringify({ appId, id: appId, status })
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.message || `Failed to update app status to ${status}`);
  }
  return res.json().catch(() => ({ success: true }));
}

export async function getFraudReports(): Promise<FraudReport[]> {
  const headers = await getClientAuthHeaders({ "x-admin-request": "true" });
  const res = await fetch("/api/db/fraud_reports", { headers, cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (res.ok && json && Array.isArray(json.data)) {
    return json.data;
  }
  return [];
}

export function subscribeToFraudReports(cb: (reports: FraudReport[]) => void) {
  let cancelled = false;
  const load = async () => {
    try {
      const list = await getFraudReports();
      if (!cancelled) cb(list);
    } catch {
      if (!cancelled) cb([]);
    }
  };
  load();
  const unsubAuth = firebaseOnAuthStateChanged(auth, (user) => {
    if (user && !cancelled) load();
  });
  return () => {
    cancelled = true;
    unsubAuth();
  };
}

export async function updateFraudReportStatus(reportId: string, status: string) {
  const headers = await getClientAuthHeaders({
    "Content-Type": "application/json",
    "x-admin-request": "true"
  });
  const res = await fetch(`/api/db/fraud_reports/${encodeURIComponent(reportId)}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ status, updatedAt: new Date().toISOString() })
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.message || `Failed to update fraud report status (HTTP ${res.status})`);
  }
  return json;
}

export async function deleteFraudReport(reportId: string) {
  const headers = await getClientAuthHeaders({ "x-admin-request": "true" });
  const res = await fetch(`/api/db/fraud_reports/${encodeURIComponent(reportId)}`, {
    method: "DELETE",
    headers
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.message || `Failed to delete fraud report (HTTP ${res.status})`);
  }
  return json;
}

export async function getFraudReportEmails(reportId: string): Promise<FraudReportEmailLog[]> {
  const headers = await getClientAuthHeaders({ "x-admin-request": "true" });
  const res = await fetch(`/api/admin/fraud-reports/${encodeURIComponent(reportId)}/emails`, {
    headers,
    cache: "no-store"
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.message || `Failed to load email history (HTTP ${res.status})`);
  }
  return Array.isArray(json.emails) ? json.emails : [];
}

export async function sendFraudReportEmail(
  reportId: string,
  payload: { to: string; subject: string; message: string }
): Promise<{ success: boolean; message: string; emailRecord?: FraudReportEmailLog }> {
  const headers = await getClientAuthHeaders({
    "Content-Type": "application/json",
    "x-admin-request": "true"
  });
  const res = await fetch(`/api/admin/fraud-reports/${encodeURIComponent(reportId)}/email`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    const err: any = new Error(json.message || `Failed to send email via Resend (HTTP ${res.status})`);
    if (json.emailRecord) err.emailRecord = json.emailRecord;
    throw err;
  }
  return json;
}

export const DEFAULT_ABOUT_INFO: AboutInfoSettings = {
  aboutTitle: "About Tonygists App Store",
  aboutItems: [
    { id: "curated", label: "Marketplace:", value: "Independent Android application catalog powered by Tonygists Media and Tech Hub." },
    { id: "direct", label: "Direct APKs:", value: "Organized app details, clear compatibility specs, and direct Android package downloads." },
    { id: "ecosystem", label: "Contact:", value: "tonygists@gmail.com • +234 705 801 6223", isLink: true, linkUrl: "mailto:tonygists@gmail.com" }
  ],
  securityTitle: "Security & Transparency",
  securityPoints: [
    { id: "sec1", text: "SHA-256 checksums displayed when supplied for release packages" },
    { id: "sec2", text: "Visible Android compatibility and declared manifest permissions" },
    { id: "sec3", text: "Built-in community issue reporting and GDPR privacy policy" }
  ],
  pwaTitle: "Install Tonygists App Store",
  pwaDescription: "Add Tonygists App Store to your home screen for fast catalog browsing and instant access to releases.",
  pwaBadgeText: "Discover. Download. Experience."
};

export const DEFAULT_PRIVACY_SECTIONS: any[] = [
  {
    id: "privacy-info",
    title: "1. Information We Collect",
    content: "Tonygists App Store collects minimal account information (email address and display name) when you sign in to manage wishlists, downloads, reviews, or publisher listings. We do not sell user personal data to third parties."
  },
  {
    id: "privacy-security",
    title: "2. Application Listings & File Integrity",
    content: "Application metadata, package identifiers, permissions, and available SHA-256 checksums are presented transparently so users can make informed installation decisions. Users can report suspicious or defective listings directly from any app page."
  },
  {
    id: "privacy-analytics",
    title: "3. Service Operations & Contact",
    content: "Basic download counts and platform health metrics help keep the marketplace reliable. For privacy questions or data deletion requests, contact Tonygists Media and Tech Hub at tonygists@gmail.com."
  }
];

export async function saveAboutInfo(info: any) {
  const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
  const res = await fetch("/api/db/settings/about", {
    method: "POST",
    headers,
    cache: "no-store",
    body: JSON.stringify(info)
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || err.error || `Failed to save About & Privacy settings (HTTP ${res.status})`);
  }
  return res.json().catch(() => ({ success: true }));
}

export async function getPremiumRequests(): Promise<any[]> {
  try {
    const headers = await getClientAuthHeaders();
    const res = await fetch("/api/db/premium_requests", { headers, cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      return Array.isArray(data.data) ? data.data : [];
    }
  } catch (_) {}
  return [];
}

export async function updatePremiumRequestStatus(requestId: string, status: string) {
  const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
  return fetch(`/api/db/premium_requests/${requestId}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ status, updatedAt: new Date().toISOString() })
  });
}

export async function revokeUserPremium(uid: string) {
  return updateUserProfile(uid, { isPremium: false });
}

export async function grantUserPremium(uid: string) {
  return updateUserProfile(uid, { isPremium: true, premiumSince: new Date().toISOString() });
}

export async function getApps(forceRefresh = false, isAdmin?: boolean): Promise<AppDetails[]> {
  const isExplicitAdmin = isAdmin === true || (typeof window !== "undefined" && (
    window.location.pathname.startsWith("/admin") ||
    window.location.search.includes("admin=true") ||
    localStorage.getItem("admin_logged_in") === "true" ||
    localStorage.getItem("tonygists_admin") === "true" ||
    !!auth.currentUser
  ));
  const useNoStore = isExplicitAdmin || forceRefresh;
  const adminParam = isExplicitAdmin ? "admin=true" : "";
  const qsParts: string[] = [];
  if (useNoStore) qsParts.push(`t=${Date.now()}`);
  if (adminParam) qsParts.push(adminParam);
  const qs = qsParts.length > 0 ? `?${qsParts.join("&")}` : "";

  const baseHeaders: Record<string, string> = useNoStore
    ? { "Cache-Control": "no-cache, no-store, must-revalidate", "Pragma": "no-cache" }
    : {};
  if (isExplicitAdmin) {
    baseHeaders["x-admin-request"] = "true";
  }
  const headers = await getClientAuthHeaders(baseHeaders);

  try {
    const res = await fetch(`/api/apps${qs}`, {
      cache: useNoStore ? "no-store" : "default",
      headers
    });
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    const rawText = await res.text().catch(() => "");
    if (ct.includes("text/html") || rawText.trim().startsWith("<!DOCTYPE") || rawText.trim().startsWith("<html")) {
      throw new Error("Applications API (/api/apps) returned HTML instead of JSON. Ensure Cloudflare Pages Functions / Worker backend is deployed.");
    }
    if (!res.ok) {
      let errJson: any = {};
      try { errJson = rawText ? JSON.parse(rawText) : {}; } catch {}
      throw new Error(errJson.message || errJson.error || `Failed to fetch applications (HTTP ${res.status})`);
    }

    const data = rawText ? JSON.parse(rawText) : [];
    const apps = Array.isArray(data) ? data : (Array.isArray(data?.apps) ? data.apps : null);

    // A successful API response is authoritative, including an empty catalogue.
    // Never resurrect deleted/unpublished apps from a stale browser cache.
    if (!Array.isArray(apps)) {
      throw new Error("The applications API returned an invalid catalogue response.");
    }

    try {
      const cacheKey = isExplicitAdmin ? "admin_apps_cache" : "public_apps_cache";
      localStorage.setItem(cacheKey, JSON.stringify(apps));
    } catch {}
    return apps;
  } catch (err) {
    // On fetch error, fallback to cached apps if available rather than throwing empty/failing
    const cacheKey = isExplicitAdmin ? "admin_apps_cache" : "public_apps_cache";
    try {
      const cached = localStorage.getItem(cacheKey) || localStorage.getItem("admin_apps_cache");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          console.warn("[getApps] Fetch failed, falling back to cached apps:", err);
          return parsed;
        }
      }
    } catch {}
    throw err;
  }
}

export function subscribeToApps(
  onUpdate: (apps: AppDetails[]) => void,
  onError?: (err: any) => void
): () => void {
  const isExplicitAdmin = typeof window !== "undefined" && (
    localStorage.getItem("admin_logged_in") === "true" ||
    localStorage.getItem("tonygists_admin") === "true" ||
    !!auth.currentUser
  );

  let hasProvidedInitial = false;

  // If client already has cached apps, provide them first as fast baseline loading state
  try {
    const cacheKey = isExplicitAdmin ? "admin_apps_cache" : "public_apps_cache";
    const cached = localStorage.getItem(cacheKey) || localStorage.getItem("admin_apps_cache") || localStorage.getItem("public_apps_cache");
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        hasProvidedInitial = true;
        onUpdate(parsed);
      }
    }
  } catch {}

  if (!hasProvidedInitial) {
    onUpdate(DEFAULT_APPS);
  }

  getApps(true, isExplicitAdmin)
    .then((apps) => {
      // Always propagate the authoritative server result, even when it is empty.
      if (Array.isArray(apps)) onUpdate(apps);
    })
    .catch((err) => {
      if (onError) onError(err);
    });

  return () => {};
}

export async function getSalesAndDownloads(): Promise<{ sales: any[]; downloads: any[] }> {
  try {
    const headers = await getClientAuthHeaders();
    const res = await fetch("/api/db/sales", { headers, cache: "no-store" });
    const json = res.ok ? await res.json() : { data: [] };
    return { sales: json.data || [], downloads: [] };
  } catch (_) {
    return { sales: [], downloads: [] };
  }
}

export const DEFAULT_NOTIFICATIONS: SystemNotification[] = [
  {
    id: "notif-welcome",
    title: "Welcome to TonyGists App Store",
    message: "Discover and download high-quality verified Android APK applications directly from TonyGists.",
    body: "Discover and download high-quality verified Android APK applications directly from TonyGists.",
    type: "general",
    createdAt: new Date().toISOString(),
    created_at: new Date().toISOString()
  }
];

export function getNotificationReaderId(): string {
  if (typeof window === "undefined") return "guest";
  try {
    const uid = auth.currentUser?.uid || localStorage.getItem("current_uid");
    if (uid && uid.trim()) return uid.trim();
    let guestId = localStorage.getItem("tonygists_reader_id");
    if (!guestId) {
      guestId = `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem("tonygists_reader_id", guestId);
    }
    return guestId;
  } catch {
    return "guest";
  }
}

function normalizeNotificationItem(raw: any): SystemNotification {
  const msg = String(raw?.message || raw?.body || "").trim();
  const appTarget = String(raw?.appId || raw?.target_app || "").trim();
  const created = String(raw?.createdAt || raw?.created_at || new Date().toISOString());
  const readList = Array.isArray(raw?.readBy)
    ? raw.readBy
    : Array.isArray(raw?.isReadBy)
      ? raw.isReadBy
      : Array.isArray(raw?.read_by)
        ? raw.read_by
        : [];
  const inferredType = String(raw?.type || (appTarget ? "app_specific" : "general")).trim() || "general";
  return {
    id: String(raw?.id || `notif_${Date.now()}`),
    title: String(raw?.title || "Store Announcement").trim(),
    message: msg,
    body: msg,
    type: inferredType,
    target_app: appTarget || undefined,
    appId: appTarget || undefined,
    target_user: raw?.target_user || undefined,
    createdAt: created,
    created_at: created,
    is_read: Boolean(raw?.is_read),
    is_archived: Boolean(raw?.is_archived),
    isReadBy: readList,
    read_by: readList,
    deleted_by: Array.isArray(raw?.deleted_by) ? raw.deleted_by : [],
    archived_by: Array.isArray(raw?.archived_by) ? raw.archived_by : []
  };
}

export async function getSystemNotifications(options?: { type?: "all" | "general" | "app_specific"; appId?: string }): Promise<SystemNotification[]> {
  try {
    const params = new URLSearchParams();
    params.set("t", String(Date.now()));
    if (options?.type && options.type !== "all") {
      params.set("type", options.type);
    }
    if (options?.appId) {
      params.set("appId", options.appId);
    }
    const readerId = getNotificationReaderId();
    const res = await fetch(`/api/notifications?${params.toString()}`, {
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Pragma": "no-cache",
        "x-user-id": readerId
      }
    });
    if (res.ok) {
      const data = await res.json();
      const rawList = Array.isArray(data?.notifications)
        ? data.notifications
        : Array.isArray(data?.data)
          ? data.data
          : [];
      if (rawList.length > 0) {
        return rawList.map(normalizeNotificationItem);
      }
      // If server returned ok with explicit empty notifications list, return empty array if table has 0 rows or fallback to welcome
      if (data?.success === true && Array.isArray(rawList) && rawList.length === 0) {
        return [];
      }
    }
  } catch (err) {
    console.warn("[getSystemNotifications] fetch failed:", err);
  }
  return DEFAULT_NOTIFICATIONS.map(normalizeNotificationItem);
}

export async function addSystemNotification(notification: any): Promise<{ success: boolean; id: string; notification?: SystemNotification; fcm?: any; message?: string }> {
  const id = notification.id || `notif_${Date.now()}`;
  const headers = await getClientAuthHeaders({
    "Content-Type": "application/json",
    "x-admin-request": "true"
  });

  const messageText = String(notification.message || notification.body || "").trim();
  const targetApp = String(notification.appId || notification.target_app || "").trim();
  const payload = {
    ...notification,
    id,
    title: String(notification.title || "").trim(),
    message: messageText,
    body: messageText,
    appId: targetApp || undefined,
    target_app: targetApp || undefined,
    type: notification.type || (targetApp ? "app_specific" : "general")
  };

  const res = await fetch("/api/notifications", {
    method: "POST",
    headers,
    body: JSON.stringify(payload)
  });

  const rawText = await res.text().catch(() => "");
  let parsed: any = {};
  try {
    parsed = rawText ? JSON.parse(rawText) : {};
  } catch {}

  if (!res.ok || parsed.success === false) {
    throw new Error(parsed.message || parsed.error || `Failed to broadcast notification (HTTP ${res.status})`);
  }

  return {
    success: true,
    id: parsed.id || id,
    notification: parsed.notification ? normalizeNotificationItem(parsed.notification) : normalizeNotificationItem(payload),
    fcm: parsed.fcm,
    message: parsed.message
  };
}

export async function markNotificationAsRead(notificationId?: string): Promise<boolean> {
  try {
    const readerId = getNotificationReaderId();
    const res = await fetch("/api/notifications/read", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-id": readerId
      },
      body: JSON.stringify({
        notificationId: notificationId || "all",
        userId: readerId
      })
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteSystemNotification(notificationId: string): Promise<void> {
  const headers = await getClientAuthHeaders({
    "x-admin-request": "true"
  });

  const res = await fetch(`/api/notifications/${encodeURIComponent(notificationId)}`, {
    method: "DELETE",
    headers
  });
  const parsed = await res.json().catch(() => ({}));
  if (!res.ok || parsed.success === false) {
    throw new Error(parsed.message || `Failed to delete notification (HTTP ${res.status})`);
  }
}

declare const __VITE_FIREBASE_VAPID_KEY__: string | undefined;

function getFirebaseVapidKey(): string {
  try {
    if (typeof __VITE_FIREBASE_VAPID_KEY__ !== "undefined" && __VITE_FIREBASE_VAPID_KEY__) {
      return String(__VITE_FIREBASE_VAPID_KEY__).trim();
    }
  } catch {}
  try {
    const g = globalThis as any;
    if (g?.__TONYGISTS_VAPID_KEY__) return String(g.__TONYGISTS_VAPID_KEY__).trim();
    if (typeof process !== "undefined" && process?.env?.VITE_FIREBASE_VAPID_KEY) {
      return String(process.env.VITE_FIREBASE_VAPID_KEY).trim();
    }
  } catch {}
  return "";
}

export async function getNotificationNetworkStatus(): Promise<{
  success: boolean;
  fcmConfigured: boolean;
  registeredTokens: number;
  notificationsCount: number;
  vapidConfigured: boolean;
  vapidKey?: string;
}> {
  const localVapidKey = getFirebaseVapidKey();
  try {
    const res = await fetch(`/api/notifications/status?t=${Date.now()}`, { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      const resolvedVapid = localVapidKey || (typeof data.vapidKey === "string" ? data.vapidKey.trim() : "");
      return {
        success: !!data.success,
        fcmConfigured: !!data.fcmConfigured,
        registeredTokens: Number(data.registeredTokens ?? data.registeredDevicesCount ?? 0),
        notificationsCount: Number(data.notificationsCount ?? data.broadcastsCount ?? 0),
        vapidConfigured: Boolean(resolvedVapid),
        vapidKey: resolvedVapid || undefined
      };
    }
  } catch {}
  return {
    success: false,
    fcmConfigured: false,
    registeredTokens: 0,
    notificationsCount: 0,
    vapidConfigured: Boolean(localVapidKey)
  };
}

export async function registerForPushNotifications(): Promise<{
  status: "granted" | "denied" | "unsupported" | "saved_sw_only" | "error";
  message: string;
  token?: string;
}> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return { status: "unsupported", message: "Browser push notifications are not supported on this device." };
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      return { status: "denied", message: "Notification permission was declined in your browser settings." };
    }

    let swReg: ServiceWorkerRegistration | undefined;
    if ("serviceWorker" in navigator) {
      swReg = await navigator.serviceWorker.register("/firebase-messaging-sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
    }

    let vapidKey = getFirebaseVapidKey();
    if (!vapidKey) {
      const status = await getNotificationNetworkStatus().catch(() => null);
      if (status?.vapidKey) {
        vapidKey = status.vapidKey;
      }
    }

    if (!vapidKey) {
      return {
        status: "saved_sw_only",
        message: "Browser alerts enabled! Service Worker registered for store broadcasts."
      };
    }

    const messagingMod = await import("firebase/messaging");
    const supported = await messagingMod.isSupported().catch(() => false);
    if (!supported) {
      return {
        status: "saved_sw_only",
        message: "Browser alerts enabled! In-app broadcasts active (FCM web push not supported on this browser)."
      };
    }

    const messaging = messagingMod.getMessaging(app);
    const fcmToken = await messagingMod.getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: swReg
    });

    if (fcmToken) {
      const readerId = getNotificationReaderId();
      await fetch("/api/notifications/register-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: fcmToken,
          userId: readerId,
          platform: /android/i.test(navigator.userAgent) ? "android-web" : "web"
        })
      });
      return {
        status: "granted",
        message: "Push notifications & FCM device token activated!",
        token: fcmToken
      };
    }

    return {
      status: "saved_sw_only",
      message: "Browser alerts enabled! Ready to receive store broadcasts."
    };
  } catch (err: any) {
    return {
      status: "error",
      message: err?.message || "Failed to enable push notifications."
    };
  }
}

const inflightClientAppSaves = new Map<string, Promise<any>>();
const LOCAL_PENDING_PUBLISHES_KEY = "tonygists_pending_publishes";

function persistLocalPendingPublish(app: any, meta: { pendingPublishId?: string | null; reason?: string; idempotencyKey?: string }) {
  try {
    const raw = localStorage.getItem(LOCAL_PENDING_PUBLISHES_KEY);
    const list: any[] = raw ? JSON.parse(raw) : [];
    const safeList = Array.isArray(list) ? list : [];
    const appId = String(app?.id || app?.appId || app?.packageName || "draft").trim().toLowerCase();
    const entryId = meta.pendingPublishId || `local_${appId}_${Date.now()}`;
    const filtered = safeList.filter((item) => item?.appId !== appId && item?.pendingPublishId !== entryId);
    filtered.unshift({
      pendingPublishId: entryId,
      appId,
      appName: String(app?.name || appId),
      packageName: String(app?.packageName || app?.package_name || ""),
      version: String(app?.version || "1.0.0"),
      idempotencyKey: meta.idempotencyKey,
      reason: meta.reason || "Cloudflare D1 daily quota reached",
      savedAt: new Date().toISOString(),
      status: "pending_quota_recovery",
      appData: app,
    });
    localStorage.setItem(LOCAL_PENDING_PUBLISHES_KEY, JSON.stringify(filtered.slice(0, 20)));
  } catch {}
}

export async function addOrUpdateApp(app: any, options?: { idempotencyKey?: string }) {
  const rawId = String(app?.id || app?.appId || "").trim().toLowerCase();
  const rawPkg = String(app?.packageName || app?.package_name || "").trim().toLowerCase();
  if (!app || typeof app !== "object" || (!rawId && !rawPkg)) {
    throw new Error("Missing app identifier: provide an app id or packageName before publishing.");
  }

  const dedupKey = options?.idempotencyKey || `${rawId}|${rawPkg}|${String(app?.version || "")}|${String(app?.versionCode || "")}|${String(app?.name || "")}`;
  const existingInflight = inflightClientAppSaves.get(dedupKey);
  if (existingInflight) {
    return existingInflight;
  }

  const idempotencyKey =
    options?.idempotencyKey ||
    `pub_${(rawId || rawPkg).replace(/[^a-z0-9_-]/g, "-")}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const reqPromise = (async () => {
    const headers = await getClientAuthHeaders({
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    });
    // Single request — never retry 503 / D1 quota exhaustion automatically
    const res = await fetch("/api/apps", {
      method: "POST",
      headers,
      body: JSON.stringify(app),
    });
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    const rawText = await res.text().catch(() => "");
    if (res.status === 405 || ct.includes("text/html") || rawText.trim().startsWith("<!DOCTYPE") || rawText.trim().startsWith("<html")) {
      throw new Error(`Cloudflare API endpoint /api/apps is not active (HTTP ${res.status}). Ensure Pages Functions / Worker is deployed with D1 binding DB.`);
    }
    let parsed: any = {};
    try { parsed = rawText ? JSON.parse(rawText) : {}; } catch {}

    if (res.status === 503 || parsed.code === "D1_QUOTA_EXHAUSTED" || parsed.quotaExhausted) {
      persistLocalPendingPublish(app, {
        pendingPublishId: parsed.pendingPublishId,
        reason: parsed.message,
        idempotencyKey,
      });
      const quotaErr: any = new Error(
        parsed.message ||
          "Cloudflare D1 daily limit has been reached. Your app was NOT published yet; your draft was safely saved to resume once quota resets."
      );
      quotaErr.code = "D1_QUOTA_EXHAUSTED";
      quotaErr.quotaExhausted = true;
      quotaErr.savedAsDraftInR2 = Boolean(parsed.savedAsDraftInR2);
      quotaErr.pendingPublishId = parsed.pendingPublishId || null;
      throw quotaErr;
    }

    if (!res.ok || parsed.success === false) {
      throw new Error(parsed.message || parsed.error || `Failed to save application to Cloudflare D1 (HTTP ${res.status})`);
    }
    return Object.keys(parsed).length > 0 ? parsed : { success: true };
  })().finally(() => {
    inflightClientAppSaves.delete(dedupKey);
  });

  inflightClientAppSaves.set(dedupKey, reqPromise);
  return reqPromise;
}

export async function getPendingPublishes() {
  const headers = await getClientAuthHeaders();
  const res = await fetch("/api/admin/apps/pending-publishes", { headers, cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.message || `Failed to fetch pending publish drafts (HTTP ${res.status})`);
  }
  return json;
}

export async function resumePendingPublish(pendingPublishId: string) {
  const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
  const res = await fetch(`/api/admin/apps/pending-publishes/${encodeURIComponent(pendingPublishId)}/resume`, {
    method: "POST",
    headers,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.message || `Failed to resume pending publish (HTTP ${res.status})`);
  }
  return json;
}

export async function deletePendingPublish(pendingPublishId: string) {
  const headers = await getClientAuthHeaders();
  const res = await fetch(`/api/admin/apps/pending-publishes/${encodeURIComponent(pendingPublishId)}`, {
    method: "DELETE",
    headers,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    throw new Error(json.message || `Failed to delete pending publish draft (HTTP ${res.status})`);
  }
  return json;
}

export async function deleteApp(appId: string, permanent: boolean = true) {
  const headers = await getClientAuthHeaders({
    "Content-Type": "application/json",
    "x-admin-request": "true"
  });
  const res = await fetch("/api/apps/delete", {
    method: "POST",
    headers,
    body: JSON.stringify({ appId, id: appId, permanent })
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.message || "Failed to delete application");
  }
  // Clear deleted app from client caches
  try {
    for (const key of ["admin_apps_cache", "public_apps_cache"]) {
      const cached = localStorage.getItem(key);
      if (cached) {
        const list = JSON.parse(cached);
        if (Array.isArray(list)) {
          localStorage.setItem(key, JSON.stringify(list.filter((a: any) => a.id !== appId)));
        }
      }
    }
  } catch {}
  return res.json().catch(() => ({ success: true }));
}

export async function getAllUsers(forceRefresh = false): Promise<UserProfile[]> {
  try {
    const headers = await getClientAuthHeaders({
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Pragma": "no-cache"
    });
    const suffix = forceRefresh ? `?force=true&t=${Date.now()}` : `?t=${Date.now()}`;
    const res = await fetch(`/api/users${suffix}`, {
      cache: "no-store",
      headers
    });
    if (res.ok) {
      const data = await res.json();
      const rawUsers = Array.isArray(data)
        ? data
        : (data && Array.isArray(data.users) ? data.users : []);
      const normalizedUsers = rawUsers.map(normalizeClientUserProfile);
      try {
        localStorage.setItem("admin_users_cache", JSON.stringify(normalizedUsers));
      } catch (_) {}
      return normalizedUsers;
    }
  } catch (e) {
    console.warn("getAllUsers error:", e);
  }
  return [];
}

export async function updateUserProfile(uid: string, data: any) {
  try {
    const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/users", {
      method: "POST",
      headers,
      body: JSON.stringify({ uid, ...data })
    });
    const json = await res.json().catch(() => ({ success: res.ok }));
    if (res.ok && (json?.user || json?.profile)) {
      const normalized = normalizeClientUserProfile(json.user || json.profile);
      try {
        localStorage.setItem(`profile_${uid}`, JSON.stringify(normalized));
      } catch (_) {}
      return { ...json, user: normalized, profile: normalized };
    }
    return json;
  } catch (e) {
    console.warn("updateUserProfile error:", e);
  }
}

export async function deleteUserProfile(uid: string) {
  const headers = await getClientAuthHeaders({ "x-admin-request": "true" });
  const res = await fetch(`/api/users/${encodeURIComponent(uid)}`, {
    method: "DELETE",
    headers
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || err.error || `Failed to delete user (HTTP ${res.status})`);
  }
  return res.json().catch(() => ({ success: true }));
}

export async function getHtmlBlocks(forceRefresh = false): Promise<HtmlBlock[]> {
  try {
    const url = `/api/html-blocks${forceRefresh ? "?t=" + Date.now() : ""}`;
    const headers = await getClientAuthHeaders(forceRefresh ? { "Cache-Control": "no-cache" } : {});
    const res = await fetch(url, {
      cache: forceRefresh ? "no-store" : "default",
      headers
    });
    if (res.ok) {
      const data = await res.json();
      const rawList = Array.isArray(data.data) ? data.data : (Array.isArray(data.blocks) ? data.blocks : (Array.isArray(data) ? data : []));
      const normalized: HtmlBlock[] = rawList.map((b: any) => {
        const rawStatus = String(b.status || "active").toLowerCase();
        const status = rawStatus === "inactive" ? "inactive" : rawStatus === "paused" ? "paused" : "active";
        const placement = b.placement || b.placementLocation || "below_welcome";
        const deviceTarget = b.device_target || b.deviceTarget || "all";
        const startDate = b.start_date ?? b.startDate ?? null;
        const expiryDate = b.expiry_date ?? b.expiryDate ?? null;
        const impressionsCount = Number(b.impressions_count ?? b.impressionsCount ?? 0) || 0;
        const clicksCount = Number(b.clicks_count ?? b.clicksCount ?? 0) || 0;
        return {
          id: b.id,
          title: b.title || b.name || "HTML Block",
          name: b.title || b.name || "HTML Block",
          html_code: b.html_code !== undefined ? b.html_code : (b.htmlContent !== undefined ? b.htmlContent : (b.code || "")),
          htmlContent: b.html_code !== undefined ? b.html_code : (b.htmlContent !== undefined ? b.htmlContent : (b.code || "")),
          placement,
          placementLocation: placement,
          status,
          published: Boolean(b.published || b.visibility === "published"),
          visibility: Boolean(b.published || b.visibility === "published") ? "published" : "draft",
          device_target: deviceTarget,
          deviceTarget,
          start_date: startDate,
          startDate,
          expiry_date: expiryDate,
          expiryDate,
          impressions_count: impressionsCount,
          impressionsCount,
          clicks_count: clicksCount,
          clicksCount,
          created_by: b.created_by || b.createdBy || "admin",
          created_at: b.created_at || b.createdAt || new Date().toISOString(),
          updated_at: b.updated_at || b.updatedAt || new Date().toISOString(),
          published_at: b.published_at || b.publishedAt,
          audit_logs: Array.isArray(b.audit_logs || b.auditLogs) ? (b.audit_logs || b.auditLogs) : [],
          ...(b.custom_page_id || b.customPageId ? { customPageId: b.custom_page_id || b.customPageId } : {})
        };
      });
      try {
        localStorage.setItem("html_blocks_cache", JSON.stringify(normalized));
      } catch (_) {}
      return normalized;
    }
  } catch (err) {
    console.warn("[getHtmlBlocks Error]", err);
  }
  try {
    const cached = localStorage.getItem("html_blocks_cache");
    if (cached) return JSON.parse(cached);
  } catch (_) {}
  return [];
}

export async function saveHtmlBlock(block: any): Promise<HtmlBlock> {
  const id = block.id || `html_${Date.now()}`;
  const rawStatus = String(block.status || "active").toLowerCase();
  const status = rawStatus === "inactive" ? "inactive" : rawStatus === "paused" ? "paused" : "active";
  const placement = block.placement || block.placementLocation || "below_welcome";
  const htmlCode = block.html_code !== undefined ? block.html_code : (block.htmlContent !== undefined ? block.htmlContent : (block.code || ""));
  const deviceTarget = block.device_target || block.deviceTarget || "all";
  const startDate = block.start_date ?? block.startDate ?? null;
  const expiryDate = block.expiry_date ?? block.expiryDate ?? null;
  const isPublished = Boolean(block.published || block.visibility === "published");

  const payload = {
    ...block,
    id,
    title: block.title || block.name || "HTML Block",
    name: block.title || block.name || "HTML Block",
    html_code: htmlCode,
    htmlContent: htmlCode,
    placement,
    placementLocation: placement,
    status,
    published: isPublished,
    visibility: isPublished ? "published" : "draft",
    device_target: deviceTarget,
    deviceTarget,
    start_date: startDate,
    startDate,
    expiry_date: expiryDate,
    expiryDate,
  };

  const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
  const res = await fetch(`/api/html-blocks`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.message || `Failed to save HTML Block (HTTP ${res.status})`);
  }

  const resData = await res.json();
  const saved = resData.data || resData.block || payload;
  try {
    const cached = localStorage.getItem("html_blocks_cache");
    const list = cached ? JSON.parse(cached) : [];
    const updatedList = [saved, ...list.filter((b: any) => b.id !== id)];
    localStorage.setItem("html_blocks_cache", JSON.stringify(updatedList));
  } catch (_) {}

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("tonygists:html-blocks-changed", { detail: { id, action: "save" } }));
  }

  return saved;
}

export async function deleteHtmlBlock(blockId: string): Promise<boolean> {
  const headers = await getClientAuthHeaders();
  const res = await fetch(`/api/html-blocks/${encodeURIComponent(blockId)}`, {
    method: "DELETE",
    headers
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.message || `Failed to delete HTML Block (HTTP ${res.status})`);
  }
  try {
    const cached = localStorage.getItem("html_blocks_cache");
    if (cached) {
      const list = JSON.parse(cached).filter((b: any) => b.id !== blockId);
      localStorage.setItem("html_blocks_cache", JSON.stringify(list));
    }
  } catch (_) {}

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("tonygists:html-blocks-changed", { detail: { id: blockId, action: "delete" } }));
  }

  return true;
}

export async function getApkVersions(): Promise<any[]> {
  try {
    const headers = await getClientAuthHeaders();
    const res = await fetch("/api/apk-versions", { headers, cache: "no-store" });
    if (res.ok) return await res.json();
  } catch (_) {}
  return [];
}

export async function deleteApkVersion(versionId: string) {
  const headers = await getClientAuthHeaders();
  return fetch(`/api/apk-versions/${encodeURIComponent(versionId)}`, { method: "DELETE", headers });
}

export async function getStorageRetentionSettings(): Promise<any> {
  try {
    const headers = await getClientAuthHeaders();
    const res = await fetch("/api/storage/retention-settings", { headers, cache: "no-store" });
    if (res.ok) return await res.json();
  } catch (_) {}
  return {};
}

export async function saveStorageRetentionSettings(settings: any) {
  const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
  return fetch("/api/storage/retention-settings", {
    method: "POST",
    headers,
    body: JSON.stringify(settings)
  });
}

export async function getAboutInfo(): Promise<AboutInfoSettings> {
  try {
    const res = await fetch(`/api/db/settings/about?t=${Date.now()}`, {
      cache: "no-store",
      headers: {
        "Cache-Control": "no-cache",
        "Pragma": "no-cache"
      }
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.data && typeof data.data === "object") {
        const merged: AboutInfoSettings = { ...DEFAULT_ABOUT_INFO, ...data.data };
        if (Array.isArray(data.data.aboutItems)) {
          merged.aboutItems = data.data.aboutItems.map((it: any, idx: number) => ({
            id: typeof it?.id === "string" && it.id.trim() ? it.id : `item-${idx}`,
            label: typeof it?.label === "string" ? it.label : "",
            value: typeof it?.value === "string" ? it.value : "",
            isLink: Boolean(it?.isLink),
            linkUrl: typeof it?.linkUrl === "string" ? it.linkUrl : ""
          }));
        }
        if (Array.isArray(data.data.securityPoints)) {
          merged.securityPoints = data.data.securityPoints.map((pt: any, idx: number) => ({
            id: typeof pt?.id === "string" && pt.id.trim() ? pt.id : `sec-${idx}`,
            text: typeof pt?.text === "string" ? pt.text : ""
          }));
        }
        return merged;
      }
    }
  } catch (_) {}
  return DEFAULT_ABOUT_INFO;
}

export function onQuotaStatusChanged(cb: any) {}
export const isDatabaseQuotaExceeded = false;
export async function runMigration() {}
