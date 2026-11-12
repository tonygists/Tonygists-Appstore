# TonyGists App Store – persistent app listings and release updates

## Source fixes in this archive

1. `src/firebase.ts`
   - A successful `GET /api/apps` response is authoritative, including `[]`.
   - Empty successful responses are written to the relevant browser cache instead of being replaced by an old cached catalogue.
   - `subscribeToApps()` forwards empty arrays to its subscriber. Network failures can still use the existing cache fallback.

2. `src/App.tsx`
   - The store's app subscription now applies every valid array response, including an empty array, rather than silently keeping old in-memory listings.

3. `worker.ts`
   - The R2 catalogue writer now replaces `appstore/catalog.json` even when no apps are published, so a stale catalogue cannot remain indefinitely.
   - Its R2 catalogue filter now matches the public catalogue's published status, published flag, and public visibility rules.

4. `worker.ts` release/update behavior
   - The `/api/apps` D1 upsert continues resolving an existing app by package name before ID, retaining its canonical app ID, and merging release history by version code.
   - Metadata edits and APK release uploads now always preserve the existing app's `status`, `published`, and `visibility` fields. Publication changes remain handled by the dedicated `/api/apps/status` endpoint, preventing a stale upload payload from unpublishing an existing listing.

## Deployment and verification

- No database migration is required for these source changes.
- Keep the existing Cloudflare D1 database and R2 bucket. Do not reset or recreate either resource.
- Deploy the updated source through the existing GitHub/Cloudflare Workers workflow.
- Verify with a test app: publish a new listing, wait longer than one minute, refresh from a separate browser/device, then upload a higher-version APK to that same package and repeat the check.
- Also confirm that deliberately unpublished apps remain unpublished.

## Build limitation

The dependency installation timed out in this environment (`npm ci`), so `npm run build` could not run because Vite was not installed. Run `npm ci` followed by `npm run build` in the project environment before deploying.
