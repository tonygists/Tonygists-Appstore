import fs from "fs";
import path from "path";
import {
  LOCAL_APPS_DATA,
  LOCAL_USERS_DATA,
  LOCAL_REVIEWS_DATA,
  LOCAL_COUPONS_DATA,
  LOCAL_NOTIFICATIONS_DATA,
} from "../src/localData";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_FILE = path.join(DATA_DIR, "local_db.json");

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// In-memory representation of collections
let dbState: Record<string, any[]> = {};

// Load data from disk
function loadFromDisk() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const content = fs.readFileSync(DB_FILE, "utf-8");
      dbState = JSON.parse(content);
      console.log(`[LocalDb] Successfully loaded local database from ${DB_FILE}`);
    } else {
      dbState = {};
      console.log(`[LocalDb] Database file not found, initialized empty state.`);
    }
  } catch (err) {
    console.error(`[LocalDb] Failed to read ${DB_FILE}:`, err);
    dbState = {};
  }

  // Ensure default collections are seeded if empty
  let modified = false;

  // Purge any legacy analytics collections
  if (dbState.analytics_events || dbState.analytics || dbState.analytics_daily_stats || dbState.live_visitors) {
    delete dbState.analytics_events;
    delete dbState.analytics;
    delete dbState.analytics_daily_stats;
    delete dbState.live_visitors;
    modified = true;
  }
  if (!Array.isArray(dbState.apps) || dbState.apps.length === 0) {
    dbState.apps = LOCAL_APPS_DATA.map((app) => ({ ...app, id: app.id }));
    modified = true;
  }
  if (!Array.isArray(dbState.users) || dbState.users.length === 0) {
    dbState.users = LOCAL_USERS_DATA.map((u: any) => ({ ...u, id: u.uid || u.id }));
    modified = true;
  } else {
    // Ensure all 6 essential users (including super_admin tonygiststv@gmail.com) exist
    LOCAL_USERS_DATA.forEach((u: any) => {
      const exists = dbState.users.some(
        (existing: any) => existing.id === (u.uid || u.id) || (existing.email && existing.email === u.email && existing.role === u.role)
      );
      if (!exists) {
        dbState.users.push({ ...u, id: u.uid || u.id });
        modified = true;
      }
    });
  }
  if (!Array.isArray(dbState.reviews) || dbState.reviews.length === 0) {
    dbState.reviews = LOCAL_REVIEWS_DATA.map((r: any, i) => ({ ...r, id: r.id || `review-${i + 1}` }));
    modified = true;
  } else {
    const dummyIds = new Set(["rev-1", "rev-2", "rev-3", "rev-4", "rev-5", "rev-6", "rev-hc-1", "rev-hc-2", "rev-church-1", "rev-2fa-1"]);
    const cleaned = dbState.reviews.filter((r: any) => !dummyIds.has(r.id));
    if (cleaned.length !== dbState.reviews.length) {
      dbState.reviews = cleaned;
      modified = true;
    }
  }
  if (!Array.isArray(dbState.coupons) || dbState.coupons.length === 0) {
    dbState.coupons = LOCAL_COUPONS_DATA.map((c: any, i) => ({ ...c, id: c.id || c.code || `coupon-${i + 1}` }));
    modified = true;
  }
  if (!Array.isArray(dbState.system_notifications) || dbState.system_notifications.length === 0) {
    dbState.system_notifications = LOCAL_NOTIFICATIONS_DATA.map((n: any, i) => ({ ...n, id: n.id || `notif-${i + 1}` }));
    modified = true;
  }
  if (!Array.isArray(dbState.settings) || dbState.settings.length === 0) {
    dbState.settings = [
      {
        id: "store_settings",
        storeName: "TonyGists App Store",
        currency: "USD",
        exchangeRate: 1400,
        maintenanceMode: false,
      },
    ];
    modified = true;
  }

  if (modified) {
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(dbState, null, 2), "utf-8");
      console.log(`[LocalDb] Auto-seeded database with ${dbState.apps.length} apps and ${dbState.users.length} users.`);
    } catch (e) {}
  }
}

// Initial load
loadFromDisk();

// Save state to disk debounced
let saveTimer: NodeJS.Timeout | null = null;
export function persistLocalDb() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(dbState, null, 2), "utf-8");
    } catch (err) {
      console.error(`[LocalDb] Failed to persist database:`, err);
    }
  }, 500);
}

export function persistLocalDbSync() {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(dbState, null, 2), "utf-8");
  } catch (err) {
    console.error(`[LocalDb] Failed to persist database synchronously:`, err);
  }
}

function getCollectionItems(colName: string): any[] {
  if (!dbState[colName]) {
    dbState[colName] = [];
  }
  return dbState[colName];
}

function applyFieldValueUpdates(existingObj: any, updates: any): any {
  const result = { ...(existingObj || {}) };
  for (const [key, val] of Object.entries(updates)) {
    if (val && typeof val === "object") {
      if ((val as any)._type === "increment") {
        result[key] = (Number(result[key]) || 0) + Number((val as any).value);
        continue;
      }
      if ((val as any)._type === "arrayUnion") {
        const arr = Array.isArray(result[key]) ? [...result[key]] : [];
        for (const item of (val as any).value) {
          if (!arr.includes(item)) arr.push(item);
        }
        result[key] = arr;
        continue;
      }
      if ((val as any)._type === "arrayRemove") {
        const arr = Array.isArray(result[key]) ? [...result[key]] : [];
        const toRemove = new Set((val as any).value);
        result[key] = arr.filter((x: any) => !toRemove.has(x));
        continue;
      }
      if ((val as any)._type === "delete") {
        delete result[key];
        continue;
      }
    }
    result[key] = val;
  }
  return result;
}

export function getLocalFirestore() {
  function createDocRef(colPath: string, docId: string): any {
    const docObj: any = {
      id: docId,
      path: `${colPath}/${docId}`,
      async set(data: any, options: { merge?: boolean } = {}) {
        const items = getCollectionItems(colPath);
        const idx = items.findIndex((i: any) => i.id === docId);
        let updated: any;
        if (options?.merge && idx !== -1) {
          updated = applyFieldValueUpdates(items[idx], data);
          updated.id = docId;
          items[idx] = updated;
        } else {
          updated = { ...data, id: docId };
          if (idx !== -1) {
            items[idx] = updated;
          } else {
            items.push(updated);
          }
        }
        persistLocalDb();
        return updated;
      },
      async update(data: any) {
        const items = getCollectionItems(colPath);
        const idx = items.findIndex((i: any) => i.id === docId);
        if (idx !== -1) {
          const updated = applyFieldValueUpdates(items[idx], data);
          updated.id = docId;
          items[idx] = updated;
          persistLocalDb();
          return updated;
        }
        const created = { ...data, id: docId };
        items.push(created);
        persistLocalDb();
        return created;
      },
      async get() {
        const items = getCollectionItems(colPath);
        const item = items.find((i: any) => i.id === docId);
        const exists = Boolean(item);
        return {
          exists,
          id: docId,
          ref: docObj,
          data: () => (item ? { ...item } : undefined)
        };
      },
      async delete() {
        const items = getCollectionItems(colPath);
        const idx = items.findIndex((i: any) => i.id === docId);
        if (idx !== -1) {
          items.splice(idx, 1);
          persistLocalDb();
        }
        return true;
      }
    };
    return docObj;
  }

  function createQuery(colPath: string, filters: { field: string; op: string; val: any }[] = [], sorts: { field: string; dir: "asc" | "desc" }[] = [], limitVal?: number): any {
    return {
      where(field: string, op: string, val: any) {
        return createQuery(colPath, [...filters, { field, op, val }], sorts, limitVal);
      },
      orderBy(field: string, dir: "asc" | "desc" = "asc") {
        return createQuery(colPath, filters, [...sorts, { field, dir }], limitVal);
      },
      limit(n: number) {
        return createQuery(colPath, filters, sorts, n);
      },
      doc(docId: string) {
        return createDocRef(colPath, docId);
      },
      async get() {
        let items = [...getCollectionItems(colPath)];

        // Apply filters
        for (const { field, op, val } of filters) {
          items = items.filter((item: any) => {
            const itemVal = item[field];
            if (op === "==") return itemVal === val;
            if (op === "!=") return itemVal !== val;
            if (op === ">") return itemVal > val;
            if (op === ">=") return itemVal >= val;
            if (op === "<") return itemVal < val;
            if (op === "<=") return itemVal <= val;
            if (op === "array-contains") return Array.isArray(itemVal) && itemVal.includes(val);
            if (op === "in") return Array.isArray(val) && val.includes(itemVal);
            return true;
          });
        }

        // Apply sorts
        if (sorts.length > 0) {
          items.sort((a: any, b: any) => {
            for (const { field, dir } of sorts) {
              const valA = a[field] ?? "";
              const valB = b[field] ?? "";
              if (valA < valB) return dir === "asc" ? -1 : 1;
              if (valA > valB) return dir === "asc" ? 1 : -1;
            }
            return 0;
          });
        }

        // Apply limit
        if (limitVal !== undefined && limitVal >= 0) {
          items = items.slice(0, limitVal);
        }

        const docs = items.map((d: any) => ({
          id: d.id,
          exists: true,
          ref: createDocRef(colPath, d.id),
          data: () => ({ ...d })
        }));

        return {
          docs,
          size: docs.length,
          empty: docs.length === 0,
          forEach(cb: (doc: any) => void) {
            docs.forEach(cb);
          }
        };
      }
    };
  }

  return {
    collection(colPath: string) {
      return createQuery(colPath);
    },
    batch() {
      const operations: (() => void)[] = [];
      return {
        set(docRef: any, data: any, options: { merge?: boolean } = {}) {
          operations.push(() => docRef.set(data, options));
          return this;
        },
        update(docRef: any, data: any) {
          operations.push(() => docRef.update(data));
          return this;
        },
        delete(docRef: any) {
          operations.push(() => docRef.delete());
          return this;
        },
        async commit() {
          for (const op of operations) {
            op();
          }
          persistLocalDbSync();
        }
      };
    },
    async runTransaction(updateFunction: (txn: any) => Promise<any>) {
      const txnWrapper = {
        async get(docRef: any) {
          return await docRef.get();
        },
        set(docRef: any, data: any, options: { merge?: boolean } = {}) {
          docRef.set(data, options);
          return this;
        },
        update(docRef: any, data: any) {
          docRef.update(data);
          return this;
        },
        delete(docRef: any) {
          docRef.delete();
          return this;
        }
      };
      const result = await updateFunction(txnWrapper);
      persistLocalDbSync();
      return result;
    }
  };
}

export const LocalFieldValue = {
  serverTimestamp: () => new Date().toISOString(),
  increment: (n: number) => ({ _type: "increment", value: n }),
  arrayUnion: (...elements: any[]) => ({ _type: "arrayUnion", value: elements }),
  arrayRemove: (...elements: any[]) => ({ _type: "arrayRemove", value: elements }),
  delete: () => ({ _type: "delete" })
};
