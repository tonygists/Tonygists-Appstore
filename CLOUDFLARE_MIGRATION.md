# Cloudflare Migration & Production Deployment Guide: Tonygists App Store

This document details the complete backend migration of **Tonygists App Store** from Google Cloud (Firestore & Cloud Run) to **Cloudflare D1, Cloudflare Workers, and Cloudflare R2**.

---

## 1. Production Configuration Summary

| Resource | Value | Notes |
| :--- | :--- | :--- |
| **Cloudflare D1 Database Name** | `tonygists_db` | Authoritative SQLite relational database |
| **Cloudflare D1 Database ID** | `cad68148-e8f4-414b-b8d8-4734bdd6def0` | Bound to `DB` in `wrangler.jsonc` |
| **Cloudflare R2 Bucket Name** | `tonygists-apps` | Primary object store for APKs and assets |
| **Cloudflare R2 Public Domain** | `https://download.tonygists.name.ng` | Direct CDN delivery domain |
| **Cloudflare Pages Functions** | `functions/api/[[path]].ts` -> `worker.ts` | Handles all `/api/*` routes on Cloudflare Pages |
| **Wrangler Config** | `wrangler.jsonc` | Configured with Pages Functions + D1 & R2 bindings (`wrangler.worker.jsonc` for standalone Worker) |

---

## 2. Root Cause Analysis

### A. Why APK uploads did not appear in admin dashboard or public app store
1. **Stale Client Deleted-Apps Cache**: The frontend maintained a `deletedAppIdsCache` in browser localStorage. When an administrator previously deleted or tested deleting an app, that ID remained cached locally. Even after publishing a brand new APK, `getApps()` was silently filtering it out (`filter(a => !deletedAppIdsCache.has(a.id))`).
2. **Dual Conflicting Writers**: When saving an app, `addOrUpdateApp` attempted a direct write to Firestore in parallel with the server `/api/apps` write. If Firestore was slow or timed out (or had permission issues), the operation failed or left Firestore with outdated metadata, which subsequently overwrote the fresh server state.
3. **No Direct Reload**: After publishing an APK, `AdminPanel.tsx` called `getApps()` without forcing a refresh (`force = true`), serving the stale in-memory cache instead of fetching the updated database record.

### B. Why version numbers, upload dates, and download links reverted
1. **Firestore Overwrite Loop**: When `/api/apps` loaded, it previously merged records from Firestore. Because APK uploads only updated R2 and local storage, Firestore held the older release (e.g. v1.0.2 from October 17, 2026). When the browser or server polled, Firestore’s older record rolled back the version, date, and download URL.
2. **Client-Side Cache Precedence**: `subscribeToApps` emitted old IndexedDB cache on initial load before server resolution completed, giving the visual appearance of an instant rollback ~1 second after save.

### C. Why users downloaded an older APK
1. **Outdated Object References**: Release records in Firestore pointed to the previous version's R2 key. When users clicked "Download", the app served the old R2 object key instead of the newly uploaded APK key.
2. **Missing Immutable Cache-Control**: Download endpoints lacked immutable versioning headers, allowing intermediate browser and CDN caches to return previously downloaded binaries.

---

## 3. Implementation Details

1. **Authoritative Cloudflare D1 Schema (`schema.sql` & `migrations/0001_initial_schema.sql`)**:
   - Complete relational schema for `apps`, `users`, `app_backups`, `deleted_apps`, `reviews`, `notifications`, `coupons`, `sales`, `downloads`, `pending_payments`, `premium_requests`, `audit_logs`, and `app_assets`.
   - Dedicated indexes on `slug`, `package_name`, `category`, and `updated_at`.
2. **Pre-Built Data Seed Migration (`migrations/0002_seed_data.sql`)**:
   - 41 complete application records exported from existing databases with all descriptions, package names, version codes, release histories, and R2 object keys.
3. **Comprehensive Cloudflare Worker API (`worker.ts`)**:
   - `GET /api/apps`: Authoritative listing from D1 `apps` table excluding `deleted_apps`.
   - `GET /api/apps/:id`: Individual app detail by ID or slug.
   - `POST /api/apps`: Upsert into D1 `apps` with anti-rollback protection and R2 release record preservation.
   - `POST /api/apps/delete`: Atomic deletion recording in `deleted_apps` and status update in `apps`.
   - `GET /api/apps/:id/download`: Resolves the exact R2 key from D1, sets `Content-Type: application/vnd.android.package-archive` and `Cache-Control: public, max-age=31536000, immutable`, and streams the binary with automatic download counter increments.
   - `GET /api/apps/:id/download-link`: Resolves the exact public R2 CDN link.
   - `POST /api/apps/:id/track-download`: Authoritative D1 download counter increment.
   - `POST /api/admin/r2/request-upload`: Generates version-specific, immutable R2 object keys.
   - `POST /api/admin/r2/verify-and-save`: Verifies object existence in R2 and commits release metadata to D1.
   - `POST /api/admin/apps/restore` & `GET /api/admin/apps/deleted`: Full recycle bin workflow.
4. **Frontend Decoupling (`src/firebase.ts` & `src/components/AdminPanel.tsx`)**:
   - Stripped all Firestore write and read loops from `addOrUpdateApp`.
   - Made `/api/apps` the single authoritative source of truth.
   - Forced `getApps(true)` on save to ensure instantaneous UI updates.
   - Automatically unblocks active server apps from `deletedAppIdsCache`.

---

## 4. Exact Deployment Commands

Run these commands in your project root to deploy to your existing Cloudflare infrastructure:

### Step 1: Install Wrangler CLI (if not already installed)
```bash
npm install -g wrangler
```

### Step 2: Log In to Your Cloudflare Account
```bash
wrangler login
```

### Step 3: Apply D1 Database Migrations
Initialize the tables on your production D1 database:
```bash
wrangler d1 execute tonygists_db --file=migrations/0001_initial_schema.sql --remote
```

### Step 4: Seed Existing 41 Applications to D1
Populate all 41 existing apps, metadata, and R2 keys into D1:
```bash
wrangler d1 execute tonygists_db --file=migrations/0002_seed_data.sql --remote
```

### Step 5: Verify the D1 Database Content
Confirm that the apps table is populated in Cloudflare D1:
```bash
wrangler d1 execute tonygists_db --command="SELECT id, name, version, apk_object_key FROM apps LIMIT 5;" --remote
```

### Step 6: Deploy the Cloudflare Worker
Deploy `worker.ts` with your D1 and R2 bindings:
```bash
wrangler deploy
```

---

## 5. Google Cloud Decommissioning Checklist

Once your Cloudflare Worker deployment is verified:
1. **Verify Cloudflare Health**: Open `https://<your-worker-subdomain>.workers.dev/api/health` or `https://appstore.tonygists.name.ng/api/health` and verify `{"status":"healthy","d1":true,"r2":true}`.
2. **Verify Public Catalogue**: Open `/api/apps` and ensure all 41 applications render correctly from D1.
3. **Verify Download**: Download Call Blocker and another app; verify that the downloaded APK is the latest version.
4. **Disable Cloud Run Services**: In Google Cloud Console, navigate to **Cloud Run**, select the Tonygists backend service, and click **Delete** or set **Maximum instances = 0**.
5. **Disable Firestore**: In Google Cloud Console, ensure no active reads/writes are reaching Cloud Firestore. (Firestore can be left in free tier or database rules set to `allow read, write: if false;`).
6. **Verify Google Cloud Billing**: Check Google Cloud Billing Console after 24 hours to confirm that charges have completely ceased.
