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
  type User as FirebaseUser
} from "firebase/auth";
import firebaseConfig from "../firebase-applet-config.json";
import { AppDetails, UserProfile, AboutInfoSettings, SystemNotification, HtmlBlock, Review } from "./types";
import { DEFAULT_APPS } from "./data/initialApps";

// Initialize Firebase Auth
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new FirebaseGoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

// Re-export Auth functions
export { signInWithPopup, signInWithRedirect, getRedirectResult, FirebaseUser };
export const onAuthStateChanged = firebaseOnAuthStateChanged;
export const signOut = firebaseSignOut;
export const signInWithEmailAndPassword = firebaseSignInWithEmailAndPassword;
export const createUserWithEmailAndPassword = firebaseCreateUserWithEmailAndPassword;
export const sendEmailVerification = firebaseSendEmailVerification;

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
      if (res.status === 429 || (res.status >= 502 && res.status <= 504)) {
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
    const res = await fetchWithRetry(`/api/db/${encodeURIComponent(docRef.colPath)}/${encodeURIComponent(docRef.docId)}`);
    if (!res.ok) return { exists: () => false, data: () => undefined, id: docRef.docId };
    const json = await res.json();
    return { exists: () => !!json.data, data: () => json.data, id: docRef.docId };
  } catch { return { exists: () => false, data: () => undefined, id: docRef.docId }; }
}

export async function getDocFromServer(docRef: MockDocRef) { return await getDoc(docRef); }

export async function getDocs(q: any) {
  let colPath = typeof q === "string" ? q : (q && typeof q === "object" ? q.colPath : "apps");
  const res = await fetchWithRetry(`/api/db/${encodeURIComponent(colPath)}`);
  const json = await res.json();
  const list = Array.isArray(json.data) ? json.data : [];
  return {
    docs: list.map((item: any) => ({ data: () => item, id: item.id || Math.random().toString(36).substring(2, 9) })),
    empty: list.length === 0,
    size: list.length
  };
}

export async function setDoc(docRef: MockDocRef, data: any, options?: { merge?: boolean }) {
  await fetch(`/api/db/${encodeURIComponent(docRef.colPath)}/${encodeURIComponent(docRef.docId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
}

export async function updateDoc(docRef: MockDocRef, data: any) { await setDoc(docRef, data, { merge: true }); }

export async function deleteDoc(docRef: MockDocRef) {
  await fetch(`/api/db/${encodeURIComponent(docRef.colPath)}/${encodeURIComponent(docRef.docId)}`, { method: "DELETE" });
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
export async function submitFraudReport(data: any): Promise<any> {
  try {
    const res = await fetch("/api/fraud/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
    return await res.json();
  } catch {
    return { id: `report-${Date.now()}` };
  }
}
export async function getReviews(appId: string) {
  if (!appId) return [];
  try {
    const res = await fetchWithRetry(`/api/apps/${encodeURIComponent(appId)}/reviews`);
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.reviews)) return json.reviews;
    }
  } catch (err) {
    console.warn(`[getReviews] /api/apps/${appId}/reviews error, trying fallback:`, err);
  }

  // Fallback to /api/db/reviews?appId=...
  try {
    const res = await fetchWithRetry(`/api/db/reviews?appId=${encodeURIComponent(appId)}`);
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.data)) return json.data;
    }
  } catch (err) {
    console.warn(`[getReviews] /api/db/reviews fallback error:`, err);
  }

  return [];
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

  const headers: Record<string, string> = { "Content-Type": "application/json" };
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
  const headers: Record<string, string> = { "Content-Type": "application/json" };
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
  const headers: Record<string, string> = { "Content-Type": "application/json" };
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

  const headers: Record<string, string> = {};
  if (currentUser?.uid) headers["x-user-id"] = currentUser.uid;
  if (currentUser?.email) headers["x-user-email"] = currentUser.email;

  const endpoint = appId ? `/api/apps/${encodeURIComponent(appId)}/reviews/${encodeURIComponent(reviewId)}` : `/api/db/reviews/${encodeURIComponent(reviewId)}`;
  const res = await fetch(endpoint, {
    method: "DELETE",
    headers
  });
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson.message || `Failed to delete review (${res.status})`);
  }
  return await res.json();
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

      const res = await fetch("/api/upload", {
        method: "POST",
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
        const res = await fetch("/api/upload-chunk", {
          method: "POST",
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

    const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => "") : "";
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers["Authorization"] = `Bearer ${token}`;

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
  const res = await fetch(`/api/user/wishlist/${appId}`, { method: "POST" }).catch(() => null);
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

export async function createUserProfile(uid: string, email: string, name: string, photo: string | undefined, verified: boolean): Promise<UserProfile> {
  const normEmail = email.toLowerCase().trim();
  const isSuper = normEmail === "tonygiststv@gmail.com" || normEmail === "tonygists@gmail.com" || normEmail === "tonygists2@gmail.com";
  const newProfile: UserProfile = {
    uid,
    id: uid,
    email,
    displayName: name || email.split("@")[0] || "User",
    photoURL: photo || "",
    role: isSuper ? "super_admin" : "user",
    createdAt: new Date().toISOString(),
    emailVerified: verified
  } as any;

  try {
    await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newProfile)
    });
  } catch (e) {
    console.warn("createUserProfile error:", e);
  }
  try {
    localStorage.setItem(`profile_${uid}`, JSON.stringify(newProfile));
  } catch (_) {}
  return newProfile;
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  if (!uid) return null;
  try {
    const res = await fetch(`/api/users/${encodeURIComponent(uid)}`);
    if (res.ok) {
      const data = await res.json();
      if (data && (data.uid || data.id)) {
        const normEmail = (data.email || "").toLowerCase().trim();
        const isSuper = normEmail === "tonygiststv@gmail.com" || normEmail === "tonygists@gmail.com" || normEmail === "tonygists2@gmail.com";
        return {
          ...data,
          uid: data.uid || data.id,
          email: data.email || "",
          displayName: data.displayName || data.name || (normEmail ? normEmail.split("@")[0] : "User"),
          role: data.role || (isSuper ? "super_admin" : "user")
        };
      }
    }
  } catch (e) {
    console.warn("fetchUserProfile error:", e);
  }
  try {
    const local = localStorage.getItem(`profile_${uid}`);
    if (local) return JSON.parse(local);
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
    const res = await fetch("/api/db/settings/payment");
    if (res.ok) {
      const data = await res.json();
      return data.data || {};
    }
  } catch (_) {}
  return {};
}

export async function savePaymentSettings(settings: any) {
  return fetch("/api/db/settings/payment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings)
  });
}

export async function updateAppStatusTransaction(appId: string, status: string) {
  const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => "") : "";
  const headers: Record<string, string> = { 
    "Content-Type": "application/json",
    "x-admin-request": "true"
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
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

export function subscribeToFraudReports(cb: any) {
  fetch("/api/db/fraud_reports")
    .then(r => r.json())
    .then(data => { if (data && Array.isArray(data.data)) cb(data.data); })
    .catch(() => cb([]));
  return () => {};
}

export async function updateFraudReportStatus(reportId: string, status: string) {
  return fetch(`/api/db/fraud_reports/${reportId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status, updatedAt: new Date().toISOString() })
  });
}

export async function deleteFraudReport(reportId: string) {
  return fetch(`/api/db/fraud_reports/${reportId}`, { method: "DELETE" });
}

export const DEFAULT_ABOUT_INFO: AboutInfoSettings = {
  aboutTitle: "About TonyGists App Store",
  aboutItems: [
    { id: "curated", label: "Curated Applications", value: "Every application is reviewed, signature-verified, and validated for Android compatibility." },
    { id: "direct", label: "Direct APK Downloads", value: "Fast, reliable, and virus-scanned direct package downloads with complete version history." },
    { id: "ecosystem", label: "Developer Ecosystem", value: "Built for verified developers and users to discover innovative Android software." }
  ],
  securityTitle: "Security & Trust",
  securityPoints: [
    { id: "sec1", text: "Zero Malware Policy: All packages are SHA-256 integrity-checked." },
    { id: "sec2", text: "Privacy First: Transparent permissions and no intrusive tracking." },
    { id: "sec3", text: "Continuous Updates: Immediate access to latest bug fixes and release updates." }
  ],
  pwaTitle: "Install TonyGists App Store",
  pwaDescription: "Add TonyGists App Store directly to your home screen for instantaneous access.",
  pwaBadgeText: "Progressive Web App"
};

export const DEFAULT_PRIVACY_SECTIONS: any[] = [
  {
    title: "1. Information We Collect",
    content: "TonyGists App Store collects minimal account information (email, display name) necessary for account authentication and developer verification. We do not sell user data to third parties."
  },
  {
    title: "2. Application Security & Integrity",
    content: "All APK packages hosted on TonyGists App Store are analyzed with SHA-256 integrity verification. We do not distribute malicious code or modified third-party software."
  },
  {
    title: "3. Storage & Analytics",
    content: "Download telemetry and performance metrics are processed anonymously to ensure platform reliability and cost efficiency."
  }
];

export async function saveAboutInfo(info: any) {
  try {
    await fetch("/api/db/settings/about", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(info)
    });
  } catch (e) {
    console.warn("saveAboutInfo error:", e);
  }
}

export async function getPremiumRequests(): Promise<any[]> {
  try {
    const res = await fetch("/api/db/premium_requests");
    if (res.ok) {
      const data = await res.json();
      return Array.isArray(data.data) ? data.data : [];
    }
  } catch (_) {}
  return [];
}

export async function updatePremiumRequestStatus(requestId: string, status: string) {
  return fetch(`/api/db/premium_requests/${requestId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status, updatedAt: new Date().toISOString() })
  });
}

export async function revokeUserPremium(uid: string) {
  return updateUserProfile(uid, { isPremium: false });
}

export async function grantUserPremium(uid: string) {
  return updateUserProfile(uid, { isPremium: true, premiumSince: new Date().toISOString() });
}

export async function getApps(forceRefresh = true, isAdmin?: boolean): Promise<AppDetails[]> {
  void forceRefresh; // API responses are always fetched with no-store semantics.
  const isExplicitAdmin = isAdmin === true || (typeof window !== "undefined" && (
    window.location.pathname.startsWith("/admin") ||
    window.location.search.includes("admin=true") ||
    localStorage.getItem("admin_logged_in") === "true" ||
    localStorage.getItem("tonygists_admin") === "true" ||
    !!auth.currentUser
  ));
  const adminParam = isExplicitAdmin ? "&admin=true" : "";
  const headers: Record<string, string> = {
    "Cache-Control": "no-cache, no-store, must-revalidate",
    "Pragma": "no-cache"
  };
  if (isExplicitAdmin) {
    headers["x-admin-request"] = "true";
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken().catch(() => "");
      if (token) headers["Authorization"] = `Bearer ${token}`;
    }
  }

  try {
    const res = await fetch(`/api/apps?t=${Date.now()}${adminParam}`, {
      cache: "no-store",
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
    const res = await fetch("/api/db/sales");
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
    type: "info",
    createdAt: new Date().toISOString(),
    created_at: new Date().toISOString()
  }
];

export async function getSystemNotifications(): Promise<SystemNotification[]> {
  try {
    const res = await fetch("/api/db/notifications");
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.data) && data.data.length > 0) return data.data;
    }
  } catch (_) {}
  return DEFAULT_NOTIFICATIONS;
}

export async function addSystemNotification(notification: any) {
  const id = notification.id || `notif_${Date.now()}`;
  return fetch(`/api/db/notifications/${id}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...notification, id })
  });
}

export async function addOrUpdateApp(app: any) {
  const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => "") : "";
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch("/api/apps", {
    method: "POST",
    headers,
    body: JSON.stringify(app)
  });
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  const rawText = await res.text().catch(() => "");
  if (res.status === 405 || ct.includes("text/html") || rawText.trim().startsWith("<!DOCTYPE") || rawText.trim().startsWith("<html")) {
    throw new Error(`Cloudflare API endpoint /api/apps is not active (HTTP ${res.status}). Ensure Pages Functions / Worker is deployed with D1 binding DB.`);
  }
  let parsed: any = {};
  try { parsed = rawText ? JSON.parse(rawText) : {}; } catch {}
  if (!res.ok || parsed.success === false) {
    throw new Error(parsed.message || parsed.error || `Failed to save application to Cloudflare D1 (HTTP ${res.status})`);
  }
  return Object.keys(parsed).length > 0 ? parsed : { success: true };
}

export async function deleteApp(appId: string, permanent: boolean = true) {
  const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => "") : "";
  const headers: Record<string, string> = { 
    "Content-Type": "application/json",
    "x-admin-request": "true"
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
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

export async function getAllUsers(): Promise<UserProfile[]> {
  try {
    const res = await fetch("/api/users");
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) return data;
      if (data && Array.isArray(data.users)) return data.users;
    }
  } catch (e) {
    console.warn("getAllUsers error:", e);
  }
  return [];
}

export async function updateUserProfile(uid: string, data: any) {
  try {
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, ...data })
    });
    return res.json().catch(() => ({ success: true }));
  } catch (e) {
    console.warn("updateUserProfile error:", e);
  }
}

export async function deleteUserProfile(uid: string) {
  try {
    await fetch(`/api/users/${encodeURIComponent(uid)}`, { method: "DELETE" });
  } catch (e) {
    console.warn("deleteUserProfile error:", e);
  }
}

export async function getHtmlBlocks(forceRefresh = false): Promise<HtmlBlock[]> {
  try {
    const url = `/api/html-blocks${forceRefresh ? "?t=" + Date.now() : ""}`;
    const res = await fetch(url, {
      cache: "no-store",
      headers: { "Cache-Control": "no-cache" }
    });
    if (res.ok) {
      const data = await res.json();
      const rawList = Array.isArray(data.data) ? data.data : (Array.isArray(data.blocks) ? data.blocks : (Array.isArray(data) ? data : []));
      const normalized: HtmlBlock[] = rawList.map((b: any) => ({
        id: b.id,
        title: b.title || b.name || "HTML Block",
        html_code: b.html_code !== undefined ? b.html_code : (b.htmlContent !== undefined ? b.htmlContent : (b.code || "")),
        placement: b.placement || b.placementLocation || "homepage",
        status: b.status === "inactive" ? "inactive" : "active",
        published: Boolean(b.published || b.visibility === "published"),
        created_by: b.created_by || b.createdBy || "admin",
        created_at: b.created_at || b.createdAt || new Date().toISOString(),
        updated_at: b.updated_at || b.updatedAt || new Date().toISOString(),
        published_at: b.published_at || b.publishedAt,
        audit_logs: Array.isArray(b.audit_logs || b.auditLogs) ? (b.audit_logs || b.auditLogs) : [],
        ...(b.custom_page_id || b.customPageId ? { customPageId: b.custom_page_id || b.customPageId } : {})
      }));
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
  const payload = {
    ...block,
    id,
    title: block.title || block.name || "HTML Block",
    name: block.title || block.name || "HTML Block",
    html_code: block.html_code !== undefined ? block.html_code : (block.htmlContent !== undefined ? block.htmlContent : (block.code || "")),
    htmlContent: block.html_code !== undefined ? block.html_code : (block.htmlContent !== undefined ? block.htmlContent : (block.code || "")),
    placement: block.placement || block.placementLocation || "homepage",
    placementLocation: block.placement || block.placementLocation || "homepage",
    status: block.status === "inactive" ? "inactive" : "active",
    published: Boolean(block.published || block.visibility === "published")
  };

  const res = await fetch(`/api/html-blocks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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

  return saved;
}

export async function deleteHtmlBlock(blockId: string): Promise<boolean> {
  const res = await fetch(`/api/html-blocks/${encodeURIComponent(blockId)}`, {
    method: "DELETE"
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
  return true;
}

export async function getApkVersions(): Promise<any[]> {
  try {
    const res = await fetch("/api/apk-versions");
    if (res.ok) return await res.json();
  } catch (_) {}
  return [];
}

export async function deleteApkVersion(versionId: string) {
  return fetch(`/api/apk-versions/${encodeURIComponent(versionId)}`, { method: "DELETE" });
}

export async function getStorageRetentionSettings(): Promise<any> {
  try {
    const res = await fetch("/api/storage/retention-settings");
    if (res.ok) return await res.json();
  } catch (_) {}
  return {};
}

export async function saveStorageRetentionSettings(settings: any) {
  return fetch("/api/storage/retention-settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings)
  });
}

export async function getAboutInfo(): Promise<AboutInfoSettings> {
  try {
    const res = await fetch("/api/db/settings/about");
    if (res.ok) {
      const data = await res.json();
      if (data && data.data) return { ...DEFAULT_ABOUT_INFO, ...data.data };
    }
  } catch (_) {}
  return DEFAULT_ABOUT_INFO;
}

export function onQuotaStatusChanged(cb: any) {}
export const isDatabaseQuotaExceeded = false;
export async function runMigration() {}
