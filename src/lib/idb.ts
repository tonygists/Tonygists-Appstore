/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AppDetails, Review, Coupon, SalesRecord, DownloadRecord, SystemNotification, UserProfile, FraudReport, HtmlBlock, ApkVersionRecord, StorageRetentionSettings } from "../types";

const DB_NAME = "tonygists_app_store";
const DB_VERSION = 2;

export interface TonyGistsDB {
  applications: AppDetails;
  reviews: Review;
  coupons: Coupon;
  sales: SalesRecord;
  downloads: DownloadRecord;
  notifications: SystemNotification;
  users: UserProfile;
  fraud_reports: FraudReport;
  html_blocks: HtmlBlock;
  apk_versions: ApkVersionRecord;
  settings: { id: string; value: any };
  deleted_ids: { id: string; type: string };
}

type StoreName = keyof TonyGistsDB;

let dbPromise: Promise<IDBDatabase | null> | null = null;

export function isIdbSupported(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined" && indexedDB !== null;
}

export async function getDB(): Promise<IDBDatabase | null> {
  if (!isIdbSupported()) {
    return null;
  }
  if (dbPromise) {
    try {
      const db = await dbPromise;
      if (db && typeof db.transaction === "function") {
        return db;
      }
    } catch {
      dbPromise = null;
    }
  }

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        
        const stores: StoreName[] = [
          "applications", "reviews", "coupons", "sales", "downloads", 
          "notifications", "users", "fraud_reports", "html_blocks", 
          "apk_versions", "settings", "deleted_ids"
        ];

        for (const storeName of stores) {
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName, { keyPath: "id" });
          }
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onclose = () => {
          dbPromise = null;
        };
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = (err) => {
        dbPromise = null;
        console.warn("[IDB] Open database failed:", err);
        resolve(null);
      };
    } catch (e) {
      dbPromise = null;
      console.warn("[IDB] IndexedDB not available in current context:", e);
      resolve(null);
    }
  });

  return dbPromise;
}

export async function saveToIdb<T extends { id: string }>(storeName: StoreName, data: T): Promise<void> {
  try {
    const db = await getDB();
    if (!db) return;
    return new Promise((resolve) => {
      const transaction = db.transaction(storeName, "readwrite");
      const store = transaction.objectStore(storeName);
      const request = store.put(data);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
    });
  } catch (e) {
    // Fail silently to local storage
  }
}

export async function getFromIdb<T>(storeName: StoreName, id: string): Promise<T | null> {
  try {
    const db = await getDB();
    if (!db) return null;
    return new Promise((resolve) => {
      const transaction = db.transaction(storeName, "readonly");
      const store = transaction.objectStore(storeName);
      const request = store.get(id);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => resolve(null);
    });
  } catch (e) {
    return null;
  }
}

export async function getAllFromIdb<T>(storeName: StoreName): Promise<T[]> {
  try {
    const db = await getDB();
    if (!db) return [];
    return new Promise((resolve) => {
      const transaction = db.transaction(storeName, "readonly");
      const store = transaction.objectStore(storeName);
      const request = store.getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => resolve([]);
    });
  } catch (e) {
    return [];
  }
}

export async function deleteFromIdb(storeName: StoreName, id: string): Promise<void> {
  try {
    const db = await getDB();
    if (!db) return;
    return new Promise((resolve) => {
      const transaction = db.transaction(storeName, "readwrite");
      const store = transaction.objectStore(storeName);
      const request = store.delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
    });
  } catch (e) {}
}

export async function clearStore(storeName: StoreName): Promise<void> {
  try {
    const db = await getDB();
    if (!db) return;
    return new Promise((resolve) => {
      const transaction = db.transaction(storeName, "readwrite");
      const store = transaction.objectStore(storeName);
      const request = store.clear();
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
    });
  } catch (e) {}
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.storage && navigator.storage.persist) {
      const isPersisted = await navigator.storage.persist();
      console.log(`[Storage] Persistent storage granted: ${isPersisted}`);
      return isPersisted;
    }
  } catch (e) {}
  return false;
}
