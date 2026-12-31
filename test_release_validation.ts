import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fr } from "./src/locales/fr";
import {
  parseTimestamp,
  normalizeToIsoTimestamp,
  formatLagosDateTime,
  pickFraudReportTimestamp,
  normalizeFraudStatus,
  DATE_UNAVAILABLE_LABEL,
} from "./src/lib/dateFormat";
import { handleExtendedWorkerRoutes } from "./workerExtraRoutes";
import worker, { listWorkerPublicAppsForSeo } from "./worker";
import {
  ALL_PERMISSIONS,
  PRIMARY_OWNER_EMAIL,
  isProtectedOwnerEmail,
  normalizeUserRole,
  validateAndSanitizePermissions,
  getDefaultPermissionsForRole,
  syncPermissionsToLegacy,
  hydrateUserPermissions,
  hasUserPermission,
} from "./src/lib/permissions";
import {
  resolveResendConfig,
  sendResendEmail,
  buildTransactionalEmailHtml,
} from "./src/lib/emailService";
import {
  getLagosDateString,
  getLagosMidnightUtc,
  resolveLagosDateRange,
  getBucketKeyForTimestamp,
} from "./src/lib/lagosTime";
import {
  collectAppOwnedR2Keys,
  buildAppR2Prefixes,
  buildProtectedR2KeySet,
  classifyR2ApkObject,
} from "./src/lib/r2KeyUtils";
import { generateTotpCode } from "./src/lib/totp";
import {
  resetD1QuotaCooldown,
  resetD1UsageTracker,
  clearIdempotentPublishKey,
  clearAllWorkerAuthCaches,
  recordD1QuotaError,
  diffAppColumnsForUpdate,
  validateAppPublishPayload,
} from "./src/lib/d1Optimization";
import QRCode from "qrcode";
import crypto from "crypto";

// Test 1: Filename Version Extraction Helper
function parseVersionFromName(filename: string): { versionName?: string; versionCode?: number } {
  if (!filename) return {};
  const matches = [
    filename.match(/[vV](?:er(?:sion)?)?[_-]?(\d+(?:\.\d+)+)/),
    filename.match(/[vV](\d+(?:\.\d+)*)/),
    filename.match(/[\._-]v?(\d+\.\d+\.\d+)/i),
    filename.match(/[\._-]v?(\d+\.\d+)/i),
    filename.match(/_v_v(\d+)/i)
  ];
  for (const match of matches) {
    if (match && match[1]) {
      const vName = match[1];
      const parts = vName.split('.').map(p => parseInt(p, 10) || 0);
      let vCode = 1;
      if (parts.length === 1) {
        vCode = parts[0];
      } else if (parts.length === 2) {
        vCode = parts[0] * 100 + parts[1];
      } else if (parts.length >= 3) {
        vCode = parts[0] * 10000 + parts[1] * 100 + parts[2];
      }
      return { versionName: vName, versionCode: vCode };
    }
  }
  return {};
}

// Test 2: Slug Generator Helper
function generateUniqueSlug(appTitle: string, packageName: string): string {
  const cleanTitle = (appTitle || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (cleanTitle && cleanTitle.length >= 3) {
    return cleanTitle;
  }
  const cleanPkg = (packageName || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return cleanPkg || `app-${Math.random().toString(36).substring(2, 8)}`;
}

// Test 3: Version Code Auto-Increment Logic
function resolveNextVersionCode(currentVc: number, incomingVc: number, isIdenticalSha: boolean): number {
  if (isIdenticalSha) {
    return currentVc; // Retrying exact same binary keeps current version code
  }
  if (incomingVc <= currentVc) {
    return currentVc + 1; // Always increment version code for new releases
  }
  return incomingVc;
}

// Test 4: Android Specifications Sync Resolution (matches AppDetailsView/worker/server)
function pickNonBlankSpec(fallback: string, ...candidates: Array<unknown>): string {
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) {
      return c.trim();
    }
  }
  return fallback;
}

async function runTests() {
  console.log("==========================================");
  console.log("RUNNING TONYGISTS APP STORE RELEASE TESTS");
  console.log("==========================================");

  // Test 1 Execution
  console.log("\n[Test 1] Filename Version Parser:");
  const testFiles = [
    { name: "Tonygists_Radio_P_tonygists.radio_V_v2.1.apk", expectedVer: "2.1", expectedVc: 201 },
    { name: "Facebook_Lite_v340.0.0.8.apk", expectedVer: "340.0.0.8", expectedVc: 3400000 },
    { name: "Telegram_v10.2.1.apk", expectedVer: "10.2.1", expectedVc: 100201 }
  ];

  for (const item of testFiles) {
    const res = parseVersionFromName(item.name);
    console.log(`  File: "${item.name}" -> Version: "${res.versionName}", Code: ${res.versionCode}`);
    assert(res.versionName === item.expectedVer, `Expected ${item.expectedVer} but got ${res.versionName}`);
  }
  console.log("  ✓ Filename Version Parser tests passed.");

  // Test 2 Execution
  console.log("\n[Test 2] Unique Slug Generation:");
  const slug1 = generateUniqueSlug("Tonygists Radio Live", "com.tonygists.tonygistsradio");
  console.log(`  Title: "Tonygists Radio Live" -> Slug: "${slug1}"`);
  assert(slug1 === "tonygists-radio-live", `Expected "tonygists-radio-live" but got "${slug1}"`);

  const slug2 = generateUniqueSlug("", "com.company.coolapp");
  console.log(`  Package: "com.company.coolapp" -> Slug: "${slug2}"`);
  assert(slug2 === "com-company-coolapp", `Expected "com-company-coolapp" but got "${slug2}"`);
  console.log("  ✓ Unique Slug Generator tests passed.");

  // Test 3 Execution
  console.log("\n[Test 3] Version Code Validation & Auto-Increment:");
  const vcResult1 = resolveNextVersionCode(1, 1, false);
  console.log(`  Current VC: 1, Incoming VC: 1, Identical SHA: false -> Next VC: ${vcResult1}`);
  assert(vcResult1 === 2, "Expected VC 2 when updating existing app with VC 1");

  const vcResult2 = resolveNextVersionCode(5, 5, true);
  console.log(`  Current VC: 5, Incoming VC: 5, Identical SHA: true -> Next VC: ${vcResult2}`);
  assert(vcResult2 === 5, "Expected VC 5 for identical retry upload");

  const vcResult3 = resolveNextVersionCode(1, 10, false);
  console.log(`  Current VC: 1, Incoming VC: 10, Identical SHA: false -> Next VC: ${vcResult3}`);
  assert(vcResult3 === 10, "Expected VC 10 when explicit higher incoming VC provided");
  console.log("  ✓ Version Code Validation tests passed.");

  // Test 4 Execution: D1 Schema Completeness
  console.log("\n[Test 4] D1 Schema & Migrations Verification:");
  const schemaSrc = fs.readFileSync(path.resolve("d1SchemaInitializer.ts"), "utf-8");
  for (const requiredToken of ["fcm_tokens", "read_by", "min_android", "target_android", "CREATE TABLE IF NOT EXISTS apps"]) {
    assert(schemaSrc.includes(requiredToken), `d1SchemaInitializer.ts missing required schema token: ${requiredToken}`);
  }
  console.log("  ✓ d1SchemaInitializer.ts contains fcm_tokens, notifications.read_by, apps.min_android, and apps.target_android.");

  // Test 5 Execution: Android Specs Normalization
  console.log("\n[Test 5] Admin-to-Public Android Specs Resolution:");
  const minVal = pickNonBlankSpec("Android 8.0 (Oreo)", "   ", "", "Android 8.0 (Oreo)", undefined);
  const targetVal = pickNonBlankSpec("Android 14 (U)", null, "  Android 14 (U) ");
  const fallbackMin = pickNonBlankSpec("Android 8.0 (Oreo)", "", "   ", null);
  assert(minVal === "Android 8.0 (Oreo)", `Expected "Android 8.0 (Oreo)", got "${minVal}"`);
  assert(targetVal === "Android 14 (U)", `Expected "Android 14 (U)", got "${targetVal}"`);
  assert(fallbackMin === "Android 8.0 (Oreo)", `Expected fallback "Android 8.0 (Oreo)", got "${fallbackMin}"`);
  console.log("  ✓ Android minAndroid / targetAndroid normalization never produces blanks.");

  // Test 6 Execution: French Translation Coverage
  console.log("\n[Test 6] French (fr) Translation Completeness:");
  const requiredFrKeys = [
    "signin", "signout", "admin", "wishlist", "downloads", "dl", "search",
    "Apps found", "apps (Page", "copyright",
    "Games", "Productivity", "Utilities", "Social & Communication", "Entertainment", "Finance", "Tools", "Photography", "Education",
    "Store Broadcasts", "Mark all read", "Enable Push Alerts", "All", "General", "App Updates",
    "General Broadcast", "App Update", "View App Upgrade →", "No store alerts are broadcast at this time.",
    "Min Android Required", "Target Android Version", "Application Specifications",
    "Browse Specifications", "Install APK", "Broadcast Push Notification"
  ];
  for (const key of requiredFrKeys) {
    assert(typeof fr[key] === "string" && fr[key].trim().length > 0, `Missing French translation for key: "${key}"`);
  }
  console.log(`  ✓ Verified ${requiredFrKeys.length} critical keys + ${Object.keys(fr).length} total keys in src/locales/fr.ts.`);

  // Test 7 Execution: Tailwind Dark Mode & Theme Verification
  console.log("\n[Test 7] Tailwind & Light/Dark Theme Config Verification:");
  const twSrc = fs.readFileSync(path.resolve("tailwind.config.js"), "utf-8");
  assert(twSrc.includes("darkMode: 'class'") || twSrc.includes('darkMode: "class"'), "tailwind.config.js missing darkMode: 'class'");
  assert(twSrc.includes("slate") && twSrc.includes("850"), "tailwind.config.js missing custom slate intermediate shades");
  const cssSrc = fs.readFileSync(path.resolve("src/index.css"), "utf-8");
  assert(cssSrc.includes("html.dark") && cssSrc.includes("select option"), "src/index.css missing theme-aware html.dark & select option styling");
  console.log("  ✓ Tailwind darkMode:'class' and theme-aware CSS rules verified.");

  // Test 8: Timestamp Parsing & Africa/Lagos Formatting
  console.log("\n[Test 8] Submission Timestamp Parsing & Africa/Lagos Formatting:");
  const isoSample = "2026-11-14T09:45:00.000Z";
  const expectedLagos = "14 November 2026, 10:45 AM";
  const formattedIso = formatLagosDateTime(isoSample);
  assert.equal(formattedIso, expectedLagos, `Expected "${expectedLagos}", got "${formattedIso}"`);

  const unixSeconds = Math.floor(Date.parse(isoSample) / 1000);
  const unixMs = Date.parse(isoSample);
  assert.equal(formatLagosDateTime(unixSeconds), expectedLagos, "Unix seconds should convert to Africa/Lagos");
  assert.equal(formatLagosDateTime(unixMs), expectedLagos, "Unix ms should convert to Africa/Lagos");
  assert.equal(formatLagosDateTime({ _seconds: unixSeconds, _nanoseconds: 0 }), expectedLagos, "Firestore {_seconds} should convert");
  assert.equal(formatLagosDateTime({ seconds: unixSeconds }), expectedLagos, "Firestore {seconds} should convert");
  assert.equal(formatLagosDateTime("2026-11-14 09:45:00"), expectedLagos, "SQLite UTC timestamp should convert");

  for (const invalidVal of [null, undefined, "", "   ", "Invalid Date", "not-a-date", 0, -50, NaN]) {
    assert.equal(parseTimestamp(invalidVal), null, `Invalid value should parse to null: ${String(invalidVal)}`);
    const rendered = formatLagosDateTime(invalidVal);
    assert.equal(rendered, DATE_UNAVAILABLE_LABEL, `Invalid date must render "${DATE_UNAVAILABLE_LABEL}", got "${rendered}"`);
    assert(!rendered.includes("Invalid Date"), "Must never render literal 'Invalid Date'");
  }
  assert.equal(normalizeToIsoTimestamp(unixSeconds), isoSample);
  assert.equal(normalizeFraudStatus("under review"), "Reviewing");
  assert.equal(normalizeFraudStatus("pending"), "Pending");
  assert.equal(pickFraudReportTimestamp({ createdAt: isoSample }), isoSample);
  console.log("  ✓ Africa/Lagos date parsing & fallback formatting verified.");

  // Test 9: D1 Fraud Schema + Client UI Security Invariants
  console.log("\n[Test 9] Fraud Schema, UI Security & Resend Architecture Checks:");
  assert(schemaSrc.includes("fraud_reports"), "d1SchemaInitializer.ts missing fraud_reports table");
  assert(schemaSrc.includes("fraud_report_emails"), "d1SchemaInitializer.ts missing fraud_report_emails table");
  assert(schemaSrc.includes("INSERT OR IGNORE INTO fraud_reports"), "d1SchemaInitializer.ts missing non-destructive kv_documents backfill");

  const modalsSrc = fs.readFileSync(path.resolve("src/components/FraudReportModals.tsx"), "utf-8");
  const adminSrc = fs.readFileSync(path.resolve("src/components/AdminPanel.tsx"), "utf-8");
  assert(!modalsSrc.includes("mailto:"), "FraudReportModals.tsx must not use mailto: links");
  assert(!adminSrc.includes("mailto:"), "AdminPanel.tsx must not use mailto: links");
  for (const actionLabel of ["Mark Under Review", "Mark Resolved", "Reject Report", "Suspend / Ban App", "Email Reporter", "Delete Report"]) {
    assert(modalsSrc.includes(actionLabel), `FraudReportModals.tsx missing action button: ${actionLabel}`);
  }
  const firebaseSrc = fs.readFileSync(path.resolve("src/firebase.ts"), "utf-8");
  assert(!firebaseSrc.includes("RESEND_API_KEY") && !modalsSrc.includes("RESEND_API_KEY"), "Resend secrets must never exist in client code");
  console.log("  ✓ D1 fraud tables, UI moderation actions, zero-mailto, and zero-client-secret invariants verified.");

  // Test 10: Worker Resend Email Endpoint Auth, Validation & Audit Log Integration
  console.log("\n[Test 10] Worker Resend Fraud Email Auth & Audit Log Behavior:");
  const memUsers = new Map<string, any>([
    ["user_admin_1", { id: "user_admin_1", email: "admin-role@example.com", role: "admin" }],
    ["user_regular_1", { id: "user_regular_1", email: "viewer@example.com", role: "user" }],
  ]);
  const memReports = new Map<string, any>([
    [
      "rep_100",
      {
        id: "rep_100",
        app_id: "test-app",
        app_name: "Test App",
        user_id: "user_regular_1",
        reporter_name: "Ada",
        email: "reporter@example.com",
        reason: "Malware",
        description: "Suspicious behavior",
        status: "Pending",
        created_at: isoSample,
        updated_at: isoSample,
      },
    ],
  ]);
  const memEmailLogs: any[] = [];

  const mockDb: any = {
    prepare(sql: string) {
      let bound: any[] = [];
      const q = {
        bind(...args: any[]) {
          bound = args;
          return q;
        },
        async first() {
          if (sql.includes("SELECT 1 as ok")) return { ok: 1 };
          if (sql.includes("MAX(version) as ver FROM schema_migrations")) return { ver: 15 };
          if (sql.includes("FROM users WHERE id = ?")) return memUsers.get(bound[0]) || null;
          if (sql.includes("FROM fraud_reports WHERE id = ?")) return memReports.get(bound[0]) || null;
          return null;
        },
        async all() {
          if (sql.includes("FROM sqlite_master")) {
            return {
              results: [
                "schema_migrations", "apps", "users", "app_backups", "deleted_apps", "deleted_users",
                "reviews", "notifications", "fcm_tokens", "coupons", "sales", "downloads",
                "pending_payments", "premium_requests", "audit_logs", "app_assets", "html_blocks",
                "analytics_events", "analytics_daily_aggregates", "analytics_download_events",
                "publishing_audit_logs", "fraud_reports", "fraud_report_emails", "kv_documents",
                "email_logs", "auth_tokens", "r2_cleanup_queue", "r2_cleanup_audit_logs",
                "user_two_factor", "mfa_challenges", "countdown_events", "website_popups", "reviewer_names", "review_generation_jobs",
                "download_email_notifications", "html_ad_events"
              ].map((name) => ({ name })),
            };
          }
          if (sql.includes("FROM fraud_report_emails WHERE report_id = ?")) {
            return { results: memEmailLogs.filter((l) => l.report_id === bound[0]) };
          }
          return { results: [] };
        },
        async run() {
          if (sql.includes("INSERT INTO fraud_report_emails")) {
            memEmailLogs.push({
              id: bound[0],
              report_id: bound[1],
              app_id: bound[2],
              recipient_email: bound[3],
              sender_email: bound[4],
              subject: bound[5],
              message: bound[6],
              status: bound[7],
              resend_email_id: bound[8],
              error_message: bound[9],
              admin_id: bound[10],
              admin_email: bound[11],
              sent_at: bound[12],
            });
          }
          return { success: true };
        },
      };
      return q;
    },
  };

  const mockEnv: any = {
    DB: mockDb,
    RESEND_API_KEY: "re_test_mock_key_123456",
    RESEND_FROM_EMAIL: "Tonygists Support <support@tonygists.name.ng>",
  };

  // Unauthenticated request -> 401
  const unauthRes = await handleExtendedWorkerRoutes(
    new Request("https://tonygists.test/api/admin/fraud-reports/rep_100/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to: "reporter@example.com", subject: "Hi", message: "Test" }),
    }),
    mockEnv,
    new URL("https://tonygists.test/api/admin/fraud-reports/rep_100/email"),
    "/api/admin/fraud-reports/rep_100/email",
    "POST",
    {},
    (r) => r
  );
  assert.equal(unauthRes?.status, 401, "Unauthenticated fraud email call must return 401");

  // Non-admin user -> 403
  const nonAdminRes = await handleExtendedWorkerRoutes(
    new Request("https://tonygists.test/api/admin/fraud-reports/rep_100/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer user_regular_1" },
      body: JSON.stringify({ to: "reporter@example.com", subject: "Hi", message: "Test" }),
    }),
    mockEnv,
    new URL("https://tonygists.test/api/admin/fraud-reports/rep_100/email"),
    "/api/admin/fraud-reports/rep_100/email",
    "POST",
    {},
    (r) => r
  );
  assert.equal(nonAdminRes?.status, 403, "Non-admin user must be blocked with 403");

  // Recipient mismatch -> 400
  const mismatchRes = await handleExtendedWorkerRoutes(
    new Request("https://tonygists.test/api/admin/fraud-reports/rep_100/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer user_admin_1" },
      body: JSON.stringify({ to: "someoneelse@evil.com", subject: "Hi", message: "Test" }),
    }),
    mockEnv,
    new URL("https://tonygists.test/api/admin/fraud-reports/rep_100/email"),
    "/api/admin/fraud-reports/rep_100/email",
    "POST",
    {},
    (r) => r
  );
  assert.equal(mismatchRes?.status, 400, "Recipient mismatch must return 400");

  // Valid admin + mocked Resend API fetch -> 200 + audit log
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any) => {
    if (String(input).includes("api.resend.com/emails")) {
      return new Response(JSON.stringify({ id: "re_email_999" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error("Unexpected fetch in test: " + String(input));
  }) as any;

  try {
    const sentRes = await handleExtendedWorkerRoutes(
      new Request("https://tonygists.test/api/admin/fraud-reports/rep_100/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer user_admin_1" },
        body: JSON.stringify({
          to: "reporter@example.com",
          subject: "Investigation Update",
          message: "We have reviewed your report.",
        }),
      }),
      mockEnv,
      new URL("https://tonygists.test/api/admin/fraud-reports/rep_100/email"),
      "/api/admin/fraud-reports/rep_100/email",
      "POST",
      {},
      (r) => r
    );
    assert.equal(sentRes?.status, 200, "Authorized Resend send should return 200");
    const sentJson: any = await sentRes!.json();
    assert.equal(sentJson.success, true);
    assert.equal(sentJson.emailRecord?.status, "Sent");
    assert.equal(sentJson.emailRecord?.resend_email_id, "re_email_999");
    assert.equal(memEmailLogs.length, 1, "Email log must be recorded in fraud_report_emails");
  } finally {
    globalThis.fetch = originalFetch;
  }
  console.log("  ✓ Worker Resend email auth (401/403), validation (400), and D1 audit log verified.");

  // Test 11: User Registration Default Role & Escalation Prevention
  console.log("\n[Test 11] User Registration Default Role & Role Escalation Prevention:");
  assert.equal(normalizeUserRole(undefined, "customer@example.com"), "user");
  assert.equal(normalizeUserRole("", "customer@example.com"), "user");
  assert.equal(normalizeUserRole("bogus_role", "customer@example.com"), "user");
  assert.equal(normalizeUserRole("user", PRIMARY_OWNER_EMAIL), "super_admin");
  assert.equal(isProtectedOwnerEmail(PRIMARY_OWNER_EMAIL), true);
  assert.equal(isProtectedOwnerEmail("tonygists@gmail.com"), false);

  const rbacUsers = new Map<string, any>([
    [
      "user_super_owner",
      {
        id: "user_super_owner",
        email: PRIMARY_OWNER_EMAIL,
        role: "super_admin",
        display_name: "Primary Store Owner",
        permissions: JSON.stringify(getDefaultPermissionsForRole("super_admin")),
        admin_privileges: JSON.stringify(syncPermissionsToLegacy(getDefaultPermissionsForRole("super_admin")).adminPrivileges),
        is_premium: 1,
        email_verified: 1,
        account_status: "active",
        created_at: isoSample,
        updated_at: isoSample,
      },
    ],
    [
      "user_secondary_admin",
      {
        id: "user_secondary_admin",
        email: "staff-admin@example.com",
        role: "admin",
        display_name: "Staff Admin",
        permissions: JSON.stringify(getDefaultPermissionsForRole("admin")),
        admin_privileges: JSON.stringify(syncPermissionsToLegacy(getDefaultPermissionsForRole("admin")).adminPrivileges),
        is_premium: 0,
        email_verified: 1,
        account_status: "active",
        created_at: isoSample,
        updated_at: isoSample,
      },
    ],
    [
      "user_standard_1",
      {
        id: "user_standard_1",
        email: "standard@example.com",
        role: "user",
        display_name: "Standard User",
        permissions: JSON.stringify(getDefaultPermissionsForRole("user")),
        admin_privileges: JSON.stringify(syncPermissionsToLegacy(getDefaultPermissionsForRole("user")).adminPrivileges),
        is_premium: 0,
        email_verified: 1,
        account_status: "active",
        created_at: isoSample,
        updated_at: isoSample,
      },
    ],
  ]);

  const r2Objects = new Map<string, string>();
  const rbacAuditLogs: any[] = [];

  const mockR2Bucket: any = {
    async put(key: string, value: any) {
      const text = typeof value === "string" ? value : new TextDecoder().decode(value);
      r2Objects.set(key, text);
      return { key };
    },
    async get(key: string) {
      if (!r2Objects.has(key)) return null;
      const raw = r2Objects.get(key)!;
      return {
        key,
        async json() {
          return JSON.parse(raw);
        },
        async text() {
          return raw;
        },
        async arrayBuffer() {
          return new TextEncoder().encode(raw).buffer;
        },
      };
    },
    async head(key: string) {
      if (!r2Objects.has(key)) return null;
      return { key, size: r2Objects.get(key)!.length };
    },
    async list(opts?: { prefix?: string }) {
      const prefix = opts?.prefix || "";
      const objects = Array.from(r2Objects.entries())
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, v]) => ({ key: k, size: v.length, uploaded: new Date() }));
      return { objects, truncated: false };
    },
    async delete(key: string) {
      r2Objects.delete(key);
    },
  };

  const rbacDb: any = {
    async batch(stmts: any[]) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    async exec() {
      return { count: 0, duration: 1 };
    },
    prepare(sql: string) {
      let bound: any[] = [];
      const q = {
        bind(...args: any[]) {
          bound = args;
          return q;
        },
        async first() {
          if (sql.includes("SELECT 1 as ok")) return { ok: 1 };
          if (sql.includes("MAX(version) as ver FROM schema_migrations")) return { ver: 15 };
          if (sql.includes("SELECT id, role FROM users")) {
            const matches = Array.from(rbacUsers.values()).filter(
              (u) => !u.role || !["user", "developer", "admin", "super_admin"].includes(String(u.role).toLowerCase())
            );
            return matches[0] || null;
          }
          if (sql.includes("FROM users WHERE id = ? OR (email != '' AND LOWER(email) = LOWER(?))")) {
            const [id, email] = bound;
            return (
              rbacUsers.get(id) ||
              Array.from(rbacUsers.values()).find((u) => u.email.toLowerCase() === String(email || "").toLowerCase()) ||
              null
            );
          }
          if (sql.includes("FROM users WHERE id = ? OR LOWER(email) = LOWER(?)")) {
            const [id, email] = bound;
            return (
              rbacUsers.get(id) ||
              Array.from(rbacUsers.values()).find((u) => u.email.toLowerCase() === String(email || "").toLowerCase()) ||
              null
            );
          }
          if (sql.includes("FROM users WHERE LOWER(email) = LOWER(?)")) {
            const [email] = bound;
            return Array.from(rbacUsers.values()).find((u) => u.email.toLowerCase() === String(email || "").toLowerCase()) || null;
          }
          if (sql.includes("FROM users WHERE id = ?")) {
            return rbacUsers.get(bound[0]) || null;
          }
          if (sql.includes("SELECT COUNT(*) as cnt FROM users")) {
            return { cnt: rbacUsers.size };
          }
          return null;
        },
        async all() {
          if (sql.includes("FROM sqlite_master")) {
            return {
              results: [
                "schema_migrations", "apps", "users", "app_backups", "deleted_apps", "deleted_users",
                "reviews", "notifications", "fcm_tokens", "coupons", "sales", "downloads",
                "pending_payments", "premium_requests", "audit_logs", "app_assets", "html_blocks",
                "analytics_events", "analytics_daily_aggregates", "analytics_download_events",
                "publishing_audit_logs", "fraud_reports", "fraud_report_emails", "kv_documents",
                "email_logs", "auth_tokens", "r2_cleanup_queue", "r2_cleanup_audit_logs",
                "user_two_factor", "mfa_challenges", "countdown_events", "website_popups", "reviewer_names", "review_generation_jobs",
                "download_email_notifications", "html_ad_events"
              ].map((name) => ({ name })),
            };
          }
          if (sql.startsWith("PRAGMA table_info(users)")) {
            return {
              results: [
                "id", "email", "password_hash", "role", "display_name", "photo_url",
                "permissions", "admin_privileges", "account_status", "email_verified",
                "is_premium", "wishlist", "downloads", "purchases", "bio", "website",
                "developer_name", "last_active", "migrated_to_r2_at", "created_at", "updated_at",
              ].map((name) => ({ name })),
            };
          }
          if (sql.startsWith("PRAGMA table_info")) {
            return {
              results: [
                "id", "name", "min_android", "target_android", "read_by", "email", "created_at", "updated_at"
              ].map((name) => ({ name })),
            };
          }
          if (sql.includes("FROM deleted_users")) {
            return { results: [] };
          }
          if (sql.includes("FROM users")) {
            return { results: Array.from(rbacUsers.values()) };
          }
          return { results: [] };
        },
        async run() {
          if (sql.includes("INSERT INTO users")) {
            const [
              id, email, password_hash, role, display_name,
              permissions, admin_privileges, is_premium,
              last_active, created_at, updated_at,
            ] = bound;
            rbacUsers.set(id, {
              id,
              email,
              password_hash,
              role,
              display_name,
              photo_url: "",
              permissions,
              admin_privileges,
              account_status: "active",
              email_verified: 1,
              is_premium,
              last_active,
              created_at,
              updated_at,
            });
          } else if (sql.includes("UPDATE users SET") && sql.includes("migrated_to_r2_at")) {
            const [migratedAt, id] = bound;
            const row = rbacUsers.get(id);
            if (row) {
              row.migrated_to_r2_at = migratedAt;
            }
          } else if (sql.includes("UPDATE users SET")) {
            const [role, display_name, email, permissions, admin_privileges, is_premium, updated_at, id] = bound;
            const row = rbacUsers.get(id);
            if (row) {
              row.role = role;
              row.display_name = display_name;
              row.email = email;
              row.permissions = permissions;
              row.admin_privileges = admin_privileges;
              row.is_premium = is_premium;
              row.updated_at = updated_at;
            }
          } else if (sql.includes("INSERT INTO audit_logs")) {
            rbacAuditLogs.push({ id: bound[0], action: bound[1], targetUid: bound[2], actor: bound[4] });
          }
          return { success: true };
        },
      };
      return q;
    },
  };

  const rbacEnv: any = {
    DB: rbacDb,
    APPS_BUCKET: mockR2Bucket,
  };

  // Attempt to register with spoofed admin/super_admin role -> forced to "user"
  const regRes = await worker.fetch(
    new Request("https://tonygists.test/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "newcustomer@example.com",
        password: "Password123!",
        name: "New Customer",
        role: "super_admin",
        permissions: { "users.manage_roles": true, "settings.manage": true },
      }),
    }),
    rbacEnv
  );
  assert.equal(regRes.status, 200, "Registration fallback should return 200");
  const regJson: any = await regRes.json();
  assert.equal(regJson.success, true);
  assert.equal(regJson.profile?.role, "user", "New registration must always receive standard 'user' role");
  assert.equal(hasUserPermission(regJson.profile, "users.manage_roles"), false, "New customer must not inherit admin permissions");

  // Verify /api/auth/me returns the exact same "user" role from DB
  const meRes = await worker.fetch(
    new Request("https://tonygists.test/api/auth/me", {
      method: "GET",
      headers: { Authorization: `Bearer ${regJson.profile.uid}` },
    }),
    rbacEnv
  );
  const meJson: any = await meRes.json();
  assert.equal(meJson.success, true);
  assert.equal(meJson.user?.role, "user", "/api/auth/me must return authoritative 'user' role");
  console.log("  ✓ Registration forces 'user' role, rejects client escalation, and /api/auth/me agrees.");

  // Test 12: All 33 Canonical Permissions Lifecycle (27 core + 6 countdowns)
  console.log("\n[Test 12] All 33 Canonical Permissions Lifecycle:");
  assert.equal(ALL_PERMISSIONS.length, 33, `Expected 33 canonical permissions, found ${ALL_PERMISSIONS.length}`);

  const userDefaults = getDefaultPermissionsForRole("user");
  const devDefaults = getDefaultPermissionsForRole("developer");
  const adminDefaults = getDefaultPermissionsForRole("admin");
  const superDefaults = getDefaultPermissionsForRole("super_admin");

  assert.equal(Object.values(userDefaults).filter(Boolean).length, 0, "User role should have 0 privileged permissions by default");
  assert.equal(devDefaults["apps.create"], true, "Developer default includes apps.create");
  assert.equal(devDefaults["apps.publish"], false, "Developer default excludes apps.publish");
  assert.equal(adminDefaults["apps.publish"], true, "Admin default includes apps.publish");
  assert.equal(adminDefaults["countdowns.view"], true, "Admin default includes countdowns.view");
  assert.equal(adminDefaults["users.manage_roles"], false, "Admin default excludes users.manage_roles");
  assert.equal(Object.values(superDefaults).filter(Boolean).length, 33, "Super Admin must have all 33 permissions enabled");

  // Toggle each of the 27 permissions individually on an admin baseline
  for (const perm of ALL_PERMISSIONS) {
    const allFalse = Object.fromEntries(ALL_PERMISSIONS.map((p) => [p.id, false]));
    const singleEnabled = { ...allFalse, [perm.id]: true };
    const synced = syncPermissionsToLegacy(singleEnabled);
    const hydrated = hydrateUserPermissions("admin", synced.permissions, synced.adminPrivileges);
    assert.equal(hydrated[perm.id], true, `Permission ${perm.id} should be enabled when toggled ON`);
    for (const other of ALL_PERMISSIONS) {
      if (other.id !== perm.id) {
        assert.equal(hydrated[other.id], false, `Permission ${other.id} should remain false when only ${perm.id} is ON`);
      }
    }
    assert.equal(
      hasUserPermission({ role: "admin", email: "staff@example.com", permissions: synced.permissions, adminPrivileges: synced.adminPrivileges }, perm.id),
      true
    );
  }

  // Select All vs Clear All + sanitization
  const sanitizedDirty = validateAndSanitizePermissions({
    "apps.create": true,
    "fake.nonexistent.perm": true,
    publishApps: true,
    "users.view": false,
  });
  assert.equal(sanitizedDirty["apps.create"], true);
  assert.equal(sanitizedDirty["apps.publish"], true);
  assert.equal(sanitizedDirty["users.view"], false);
  assert.equal("fake.nonexistent.perm" in sanitizedDirty, false, "Unknown permission keys must be stripped");
  console.log("  ✓ All 27 permissions verified for role defaults, individual toggles, Select All, Clear All, and sanitization.");

  // Test 13: Worker RBAC & Cloudflare R2 User Sync Endpoints
  console.log("\n[Test 13] Worker RBAC Enforcement & Cloudflare R2 User Sync:");
  const callUpdateRole = (authHeader: string | null, payload: any) =>
    handleExtendedWorkerRoutes(
      new Request("https://tonygists.test/api/auth/update-role", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authHeader ? { Authorization: authHeader } : {}),
        },
        body: JSON.stringify(payload),
      }),
      rbacEnv,
      new URL("https://tonygists.test/api/auth/update-role"),
      "/api/auth/update-role",
      "POST",
      {},
      (r) => r
    );

  // 13a. Unauthenticated -> 401
  assert.equal((await callUpdateRole(null, { targetUid: "user_standard_1", role: "admin" }))?.status, 401);
  // 13b. Standard user cannot escalate roles -> 403
  assert.equal((await callUpdateRole("Bearer user_standard_1", { targetUid: "user_standard_1", role: "admin" }))?.status, 403);
  // 13c. Secondary admin without users.manage_roles cannot change roles -> 403
  assert.equal((await callUpdateRole("Bearer user_secondary_admin", { targetUid: "user_standard_1", role: "developer" }))?.status, 403);
  // 13d. Secondary admin cannot assign super_admin -> 403
  assert.equal((await callUpdateRole("Bearer user_secondary_admin", { targetUid: "user_standard_1", role: "super_admin" }))?.status, 403);
  // 13e. Nobody can demote primary store owner -> 403
  assert.equal((await callUpdateRole("Bearer user_super_owner", { targetUid: "user_super_owner", role: "user" }))?.status, 403);

  // 13f. Super Admin promotes standard user to developer with custom permission subset -> 200 & synced to R2 without passwordHash
  const allPermsOff = Object.fromEntries(ALL_PERMISSIONS.map((p) => [p.id, false]));
  const customDevPerms = { ...allPermsOff, "apps.create": true, "apps.edit_own": true, "analytics.view_own": true };
  const promoteRes = await callUpdateRole("Bearer user_super_owner", {
    targetUid: "user_standard_1",
    role: "developer",
    permissions: customDevPerms,
  });
  assert.equal(promoteRes?.status, 200, "Super Admin role/permission update must return 200");
  const promoteJson: any = await promoteRes!.json();
  assert.equal(promoteJson.role, "developer");
  assert.equal(promoteJson.permissions?.["apps.create"], true);
  assert.equal(promoteJson.permissions?.["apps.delete"], false);
  const r2UserObj = await mockR2Bucket.get("users/user_standard_1.json");
  assert(r2UserObj, "Updated user must be written to R2");
  const r2UserJson = await r2UserObj.json();
  assert.equal(r2UserJson.role, "developer");
  assert.equal("passwordHash" in r2UserJson, false, "R2 user profile must never store passwordHash");
  assert.equal("password_hash" in r2UserJson, false, "R2 user profile must never store password_hash");

  // 13g. R2 Sync & Status endpoints RBAC + Verification
  const r2MigrateUnauth = await handleExtendedWorkerRoutes(
    new Request("https://tonygists.test/api/admin/users/migrate-to-r2", { method: "POST" }),
    rbacEnv,
    new URL("https://tonygists.test/api/admin/users/migrate-to-r2"),
    "/api/admin/users/migrate-to-r2",
    "POST",
    {},
    (r) => r
  );
  assert.equal(r2MigrateUnauth?.status, 401);

  const r2MigrateForbidden = await handleExtendedWorkerRoutes(
    new Request("https://tonygists.test/api/admin/users/migrate-to-r2", {
      method: "POST",
      headers: { Authorization: "Bearer user_standard_1" },
    }),
    rbacEnv,
    new URL("https://tonygists.test/api/admin/users/migrate-to-r2"),
    "/api/admin/users/migrate-to-r2",
    "POST",
    {},
    (r) => r
  );
  assert.equal(r2MigrateForbidden?.status, 403);

  const r2MigrateOk = await handleExtendedWorkerRoutes(
    new Request("https://tonygists.test/api/admin/users/migrate-to-r2", {
      method: "POST",
      headers: { Authorization: "Bearer user_super_owner" },
    }),
    rbacEnv,
    new URL("https://tonygists.test/api/admin/users/migrate-to-r2"),
    "/api/admin/users/migrate-to-r2",
    "POST",
    {},
    (r) => r
  );
  assert.equal(r2MigrateOk?.status, 200);
  const r2MigrateJson: any = await r2MigrateOk!.json();
  assert.equal(r2MigrateJson.success, true);
  assert(r2MigrateJson.verified >= 4, `Expected >=4 verified users in R2, got ${r2MigrateJson.verified}`);

  const r2StatusOk = await handleExtendedWorkerRoutes(
    new Request("https://tonygists.test/api/admin/users/r2-status", {
      method: "GET",
      headers: { Authorization: "Bearer user_secondary_admin" },
    }),
    rbacEnv,
    new URL("https://tonygists.test/api/admin/users/r2-status"),
    "/api/admin/users/r2-status",
    "GET",
    {},
    (r) => r
  );
  assert.equal(r2StatusOk?.status, 200);
  const r2StatusJson: any = await r2StatusOk!.json();
  assert.equal(r2StatusJson.r2Ready, true);
  assert(r2StatusJson.totalR2Users >= 4);
  console.log("  ✓ Worker RBAC (401/403/200), owner protection, audit logs, and R2 Verify Sync verified.");

  // Test 14: Client UI Security & Zero-Alert Compliance
  console.log("\n[Test 14] Client UI Security & Zero-Alert / Zero-Bypass Invariants:");
  const clientFilesToCheck = [
    "src/App.tsx",
    "src/firebase.ts",
    "src/lib/apkUtils.ts",
    "src/components/AdminPanel.tsx",
    "src/components/AnalyticsDashboard.tsx",
    "src/components/ReviewSection.tsx",
    "src/components/FraudReportModals.tsx",
    "src/components/PopupManagement.tsx",
    "src/components/PublicWebsitePopup.tsx",
    "src/components/PromoPopupModalCard.tsx",
  ];
  for (const relFile of clientFilesToCheck) {
    const content = fs.readFileSync(path.resolve(relFile), "utf-8");
    assert(!/\balert\s*\(/.test(content), `${relFile} must not contain alert() or window.alert()`);
    assert(!content.includes("window.open("), `${relFile} must not contain window.open()`);
    assert(!/R2_ACCESS_KEY|R2_SECRET_ACCESS_KEY|RESEND_API_KEY/.test(content), `${relFile} must not reference R2/Resend secrets`);
    assert(!/emailLower\s*===\s*["']tonygists@gmail\.com["']|uEmail\s*===\s*["']tonygists@gmail\.com["']/.test(content), `${relFile} must not have legacy secondary-owner email bypasses`);
  }
  console.log(`  ✓ Verified zero alert(), zero window.open(), zero secret leakage, and zero email bypasses across ${clientFilesToCheck.length} client files.`);

  // Test 15: Super Admin AdminPanel Render Verification Across All 13 Tabs (No TDZ / ReferenceError)
  console.log("\n[Test 15] AdminPanel Render & TDZ Regression Verification (All 13 Tabs):");
  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;
  const prevDocument = (globalThis as any).document;
  if (!(globalThis as any).localStorage) {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
    };
  }
  if (!(globalThis as any).window) {
    (globalThis as any).window = {
      location: { origin: "https://appstore.tonygists.name.ng", pathname: "/admin/dashboard", href: "https://appstore.tonygists.name.ng/admin/dashboard" },
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    };
  }
  if (!(globalThis as any).document) {
    (globalThis as any).document = {
      documentElement: { classList: { add: () => {}, remove: () => {} } },
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  }
  try {
    const React = (await import("react")).default;
    const { renderToString } = await import("react-dom/server");
    const { I18nextProvider } = await import("react-i18next");
    const i18n = (await import("./src/i18n")).default;
    const { default: AdminPanel } = await import("./src/components/AdminPanel");

    const superAdminProfile: any = {
      uid: "user_super_owner",
      id: "user_super_owner",
      email: PRIMARY_OWNER_EMAIL,
      displayName: "Tony GISTS Tv",
      role: "super_admin",
      permissions: syncPermissionsToLegacy(getDefaultPermissionsForRole("super_admin")).permissions,
      adminPrivileges: syncPermissionsToLegacy(getDefaultPermissionsForRole("super_admin")).adminPrivileges,
      wishlist: [],
      downloads: [],
      purchases: [],
      emailVerified: true,
      isPremium: true,
      updatedAt: isoSample,
    };

    const allTabs = [
      "dashboard",
      "analytics",
      "apps-manager",
      "add-app",
      "apk-versions",
      "fraud-reports",
      "users",
      "notifications",
      "reviews",
      "about-settings",
      "play-store",
      "countdowns",
      "popups",
      "html-code",
      "r2-settings",
    ] as const;

    for (const tab of allTabs) {
      const html = renderToString(
        React.createElement(
          I18nextProvider,
          { i18n },
          React.createElement(AdminPanel, {
            userEmail: PRIMARY_OWNER_EMAIL,
            onAppModified: () => {},
            onNotificationsUpdated: () => {},
            activeTab: tab,
            onTabChange: () => {},
            currentUserProfile: superAdminProfile,
          })
        )
      );
      assert(html.includes("Super Admin Console"), `Tab "${tab}" must render Super Admin Console header`);
      assert(!html.includes("Admin Console Encountered a Render Issue"), `Tab "${tab}" must not trigger render error`);
    }
    console.log(`  ✓ Rendered AdminPanel cleanly across all ${allTabs.length} tabs for Super Admin with zero TDZ/render errors.`);
  } finally {
    if (prevWindow === undefined) delete (globalThis as any).window;
    if (prevLocalStorage === undefined) delete (globalThis as any).localStorage;
    if (prevDocument === undefined) delete (globalThis as any).document;
  }

  // Test 16: Resend Secret Normalization, Aliases, Error Mapping & Secret-Free Diagnostics
  console.log("\n[Test 16] Resend Email Service & Worker Secret Diagnostics:");
  const quotedCfg = resolveResendConfig(
    { RESEND_API_KEY: '  "re_test_quoted_123456"  ', RESEND_FROM_EMAIL: "Tonygists <support@tonygists.name.ng>", DB: {} },
    "Cloudflare Worker"
  );
  assert.equal(quotedCfg.hasKey, true);
  assert.equal(quotedCfg.keyFormatValid, true);
  assert.equal(quotedCfg.status, "CONFIGURED");
  assert.equal(quotedCfg.apiKey, "re_test_quoted_123456");
  assert.equal(quotedCfg.secretBindingSource, "env.RESEND_API_KEY");
  assert.equal(quotedCfg.senderDomainValid, true);

  const aliasCfg = resolveResendConfig({ RESEND_SECRET: "re_alias_987654321", DB: {} });
  assert.equal(aliasCfg.status, "CONFIGURED");
  assert.equal(aliasCfg.secretBindingSource, "env.RESEND_SECRET");

  const badKeyCfg = resolveResendConfig({ RESEND_API_KEY: "not_a_resend_key", DB: {} });
  assert.equal(badKeyCfg.status, "INVALID_FORMAT");
  const badKeySend = await sendResendEmail({
    config: badKeyCfg,
    to: "user@example.com",
    subject: "Test",
    text: "Hello",
  });
  assert.equal(badKeySend.ok, false);
  assert.equal(badKeySend.errorCode, "INVALID_API_KEY_FORMAT");

  const personalFromCfg = resolveResendConfig({
    RESEND_API_KEY: "re_valid_1234567890",
    RESEND_FROM_EMAIL: "owner@gmail.com",
  });
  assert.equal(personalFromCfg.senderDomainValid, false);
  const personalFromSend = await sendResendEmail({
    config: personalFromCfg,
    to: "user@example.com",
    subject: "Test",
    text: "Hello",
  });
  assert.equal(personalFromSend.errorCode, "UNVERIFIED_SENDER_DOMAIN");

  const prevEmailFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ message: "API key is invalid" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    })) as any;
  try {
    const res401 = await sendResendEmail({
      config: quotedCfg,
      to: "user@example.com",
      subject: "Test",
      text: "Hello world",
    });
    assert.equal(res401.ok, false);
    assert.equal(res401.httpStatus, 401);
    assert.equal(res401.errorCode, "RESEND_UNAUTHORIZED");
    assert(!res401.errorMessage?.includes("re_test_quoted_123456"), "Error message must never echo secret");
  } finally {
    globalThis.fetch = prevEmailFetch;
  }

  const diagHtml = buildTransactionalEmailHtml({
    title: "Verification",
    bodyText: "Code attached",
    highlightCode: "123456",
  });
  assert(diagHtml.includes("123456"));

  const diagRes = await handleExtendedWorkerRoutes(
    new Request("https://tonygists.test/api/admin/email/diagnostics", {
      method: "GET",
      headers: { Authorization: "Bearer user_super_owner" },
    }),
    { ...rbacEnv, RESEND_API_KEY: "re_super_secret_should_never_leak" },
    new URL("https://tonygists.test/api/admin/email/diagnostics"),
    "/api/admin/email/diagnostics",
    "GET",
    {},
    (r) => r
  );
  assert.equal(diagRes?.status, 200);
  const diagText = await diagRes!.text();
  assert(!diagText.includes("re_super_secret_should_never_leak"), "Diagnostics response must never leak raw secret");
  const diagJson = JSON.parse(diagText);
  assert.equal(diagJson.success, true);
  assert.equal(diagJson.diagnostics?.resendApiKeyConfigured, true);
  assert.equal(diagJson.diagnostics?.resendApiKeyStatus, "CONFIGURED");
  console.log("  ✓ Resend secret normalization, aliases, error mapping, and zero-leak diagnostics verified.");

  // Test 17: Africa/Lagos (UTC+1) Midnight Boundaries & Analytics Period Resolution
  console.log("\n[Test 17] Africa/Lagos (UTC+1) Date Filtering & Chronological Buckets:");
  // 2026-11-15T23:30:00Z == 2026-11-16T00:30:00+01:00 in Africa/Lagos
  const lagosNextDayUtcMs = Date.parse("2026-11-15T23:30:00.000Z");
  assert.equal(getLagosDateString(lagosNextDayUtcMs), "2026-11-16");
  assert.equal(getLagosMidnightUtc("2026-11-16"), Date.parse("2026-11-15T23:00:00.000Z"));

  const nowSampleMs = Date.parse("2026-11-16T12:00:00.000Z");
  const todayRange = resolveLagosDateRange("today", null, null, nowSampleMs);
  const yesterdayRange = resolveLagosDateRange("yesterday", null, null, nowSampleMs);
  const sevenDayRange = resolveLagosDateRange("7days", null, null, nowSampleMs);
  const thirtyDayRange = resolveLagosDateRange("30days", null, null, nowSampleMs);
  const ninetyDayRange = resolveLagosDateRange("90days", null, null, nowSampleMs);
  const thisMonthRange = resolveLagosDateRange("this_month", null, null, nowSampleMs);
  const lastMonthRange = resolveLagosDateRange("last_month_calendar", null, null, nowSampleMs);
  const thisYearRange = resolveLagosDateRange("this_year", null, null, nowSampleMs);
  const customRange = resolveLagosDateRange("custom", "2026-11-01", "2026-11-05", nowSampleMs);

  assert.equal(todayRange.buckets.length, 24, "Today range should generate 24 hourly buckets");
  assert.equal(yesterdayRange.buckets.length, 24, "Yesterday range should generate 24 hourly buckets");
  assert.equal(sevenDayRange.buckets.length, 7, "7days range should generate 7 daily buckets");
  assert.equal(thirtyDayRange.buckets.length, 30, "30days range should generate 30 daily buckets");
  assert.equal(ninetyDayRange.buckets.length, 90, "90days range should generate 90 daily buckets");
  assert.equal(thisMonthRange.startDateStr, "2026-11-01");
  assert.equal(lastMonthRange.startDateStr, "2026-10-01");
  assert.equal(lastMonthRange.endDateStr, "2026-10-31");
  assert.equal(thisYearRange.granularity, "month");
  assert.equal(thisYearRange.buckets.length, 11);
  assert.equal(customRange.buckets.length, 5);
  assert.notEqual(todayRange.startMs, yesterdayRange.startMs);
  assert.equal(todayRange.startMs, yesterdayRange.endMs, "Today must start immediately where Yesterday ends");
  assert.equal(getBucketKeyForTimestamp(lagosNextDayUtcMs, todayRange), "2026-11-16 00:00");
  console.log("  ✓ Africa/Lagos midnight boundary and all date ranges/buckets verified.");

  // Test 18: R2 Asset Collection, Shared-Key Protection & Safe Orphan APK Classification
  console.log("\n[Test 18] R2 Shared-Key Protection & Safe Orphan APK Classification:");
  const appBeingDeleted = {
    id: "app-old-1",
    slug: "old-app",
    name: "Old App",
    apk_object_key: "apps/app-old-1/v1.apk",
    icon: "https://download.tonygists.name.ng/apps/shared/common-icon.png",
    release_items: JSON.stringify([{ version: "1.0", apkObjectKey: "apps/app-old-1/v1.apk" }]),
  };
  const survivingApp = {
    id: "app-live-2",
    slug: "live-app",
    name: "Live App",
    apk_object_key: "apps/app-live-2/v2.apk",
    icon: "https://download.tonygists.name.ng/apps/shared/common-icon.png",
    release_items: JSON.stringify([{ version: "2.0", apkObjectKey: "apps/app-live-2/v2.apk" }]),
  };

  const ownedKeys = collectAppOwnedR2Keys(appBeingDeleted);
  assert(ownedKeys.includes("apps/app-old-1/v1.apk"));
  assert(ownedKeys.includes("apps/shared/common-icon.png"));
  assert(buildAppR2Prefixes("app-old-1", appBeingDeleted).includes("apps/app-old-1/"));

  const protectedSet = buildProtectedR2KeySet([survivingApp], [], []);
  assert(protectedSet.has("apps/shared/common-icon.png"), "Shared asset must be protected");
  assert(!protectedSet.has("apps/app-old-1/v1.apk"), "Deleted app unique APK must not be blocked");

  const activeClass = classifyR2ApkObject({
    key: "apps/app-live-2/v2.apk",
    size: 1024,
    apps: [survivingApp],
    deletedAppIds: new Set(["soft-del-3"]),
    backups: [{ app_id: "app-live-2", version: "1.0", apk_object_key: "apps/app-live-2/backup-v1.apk" }],
    assets: [],
  });
  assert.equal(activeClass.classification, "active_current");
  assert.equal(activeClass.safeToDelete, false);

  const backupClass = classifyR2ApkObject({
    key: "apps/app-live-2/backup-v1.apk",
    size: 1024,
    apps: [survivingApp],
    deletedAppIds: new Set(["soft-del-3"]),
    backups: [{ app_id: "app-live-2", version: "1.0", apk_object_key: "apps/app-live-2/backup-v1.apk" }],
    assets: [],
  });
  assert.equal(backupClass.classification, "backup_version");
  assert.equal(backupClass.safeToDelete, false);

  const softDelClass = classifyR2ApkObject({
    key: "apps/soft-del-3/app.apk",
    size: 1024,
    apps: [survivingApp],
    deletedAppIds: new Set(["soft-del-3"]),
    backups: [],
    assets: [],
  });
  assert.equal(softDelClass.classification, "soft_deleted_app");
  assert.equal(softDelClass.safeToDelete, false);

  const ambiguousClass = classifyR2ApkObject({
    key: "random-root-upload.apk",
    size: 1024,
    apps: [survivingApp],
    deletedAppIds: new Set(["soft-del-3"]),
    backups: [],
    assets: [],
  });
  assert.equal(ambiguousClass.classification, "ambiguous");
  assert.equal(ambiguousClass.safeToDelete, false);

  const orphanClass = classifyR2ApkObject({
    key: "apps/permanently-gone-app/old.apk",
    size: 2048,
    apps: [survivingApp],
    deletedAppIds: new Set(["soft-del-3"]),
    backups: [],
    assets: [],
  });
  assert.equal(orphanClass.classification, "confirmed_orphan");
  assert.equal(orphanClass.safeToDelete, true);
  console.log("  ✓ R2 key collection, shared protection, and safe orphan APK classification verified.");

  // Test 19: Cloudflare D1 SQL Parity Audit & Full Application Save Lifecycle (SQLite-backed Worker)
  console.log("\n[Test 19] D1 SQL Column/Value Parity & End-to-End Application Save Lifecycle:");

  // 19a. Static audit of parameterized SQL INSERT INTO apps statements in worker.ts & d1SchemaInitializer.ts
  const auditParameterizedInserts = (filePath: string) => {
    const src = fs.readFileSync(path.resolve(filePath), "utf-8");
    const regex = /prepare\(`([\s\S]*?INSERT(?:\s+OR\s+(?:IGNORE|REPLACE))?\s+INTO\s+apps\s*\(([\s\S]*?)\)\s*VALUES\s*\(([\s\S]*?)\)[\s\S]*?)`\)\.bind\(/g;
    let match: RegExpExecArray | null;
    let count = 0;
    while ((match = regex.exec(src)) !== null) {
      count++;
      const cols = match[2].split(",").map((c) => c.trim()).filter(Boolean);
      const valsRaw = match[3].trim();
      const vals: string[] = [];
      let cur = "";
      let inStr = false;
      for (let i = 0; i < valsRaw.length; i++) {
        const ch = valsRaw[i];
        if (ch === "'" && valsRaw[i - 1] !== "\\") inStr = !inStr;
        if (ch === "," && !inStr) {
          if (cur.trim()) vals.push(cur.trim());
          cur = "";
        } else {
          cur += ch;
        }
      }
      if (cur.trim()) vals.push(cur.trim());

      const placeholderCount = vals.filter((v) => v === "?").length;

      // Scan .bind(...) with balanced parentheses
      let idx = regex.lastIndex;
      let depth = 1;
      let bindInStr: string | null = null;
      let bindArgs = 0;
      let sawContent = false;
      while (idx < src.length && depth > 0) {
        const ch = src[idx];
        if (bindInStr) {
          if (ch === bindInStr && src[idx - 1] !== "\\") bindInStr = null;
          idx++;
          continue;
        }
        if (ch === "'" || ch === '"' || ch === "`") {
          bindInStr = ch;
          sawContent = true;
        } else if (ch === "(" || ch === "[" || ch === "{") {
          depth++;
          sawContent = true;
        } else if (ch === ")" || ch === "]" || ch === "}") {
          depth--;
        } else if (ch === "," && depth === 1) {
          bindArgs++;
        } else if (!/\s/.test(ch)) {
          sawContent = true;
        }
        idx++;
      }
      if (sawContent) bindArgs++;

      assert.equal(
        cols.length,
        vals.length,
        `${filePath}: INSERT INTO apps column count (${cols.length}) != VALUES count (${vals.length})`
      );
      assert.equal(
        placeholderCount,
        bindArgs,
        `${filePath}: INSERT INTO apps ? placeholder count (${placeholderCount}) != .bind() arg count (${bindArgs})`
      );
    }
    assert(count > 0, `Expected at least one parameterized INSERT INTO apps in ${filePath}`);
  };
  auditParameterizedInserts("worker.ts");
  auditParameterizedInserts("d1SchemaInitializer.ts");

  // Audit server.ts inline SQL INSERT INTO apps column counts == value counts
  const serverSrc = fs.readFileSync(path.resolve("server.ts"), "utf-8");
  const serverInsertHeaderRegex = /INSERT\s+INTO\s+apps\s*\(/g;
  let sHeader: RegExpExecArray | null;
  let serverInsertCount = 0;
  const extractBalancedParens = (src: string, openIdx: number) => {
    let depth = 1;
    let i = openIdx;
    let inStr: string | null = null;
    while (i < src.length && depth > 0) {
      const ch = src[i];
      if (inStr) {
        if (ch === inStr && src[i - 1] !== "\\") inStr = null;
        i++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        inStr = ch;
      } else if (ch === "(" || ch === "[" || ch === "{") {
        depth++;
      } else if (ch === ")" || ch === "]" || ch === "}") {
        depth--;
      }
      i++;
    }
    return { content: src.slice(openIdx, i - 1), endIdx: i };
  };
  const countTopLevelArgs = (raw: string) => {
    let depth = 0;
    let inStr: string | null = null;
    let count = raw.trim() ? 1 : 0;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (inStr) {
        if (ch === inStr && raw[i - 1] !== "\\") inStr = null;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        inStr = ch;
      } else if (ch === "(" || ch === "[" || ch === "{") {
        depth++;
      } else if (ch === ")" || ch === "]" || ch === "}") {
        depth--;
      } else if (ch === "," && depth === 0) {
        count++;
      }
    }
    return count;
  };
  while ((sHeader = serverInsertHeaderRegex.exec(serverSrc)) !== null) {
    const colBlock = extractBalancedParens(serverSrc, serverInsertHeaderRegex.lastIndex);
    const afterCols = serverSrc.slice(colBlock.endIdx);
    const valMatch = afterCols.match(/^\s*VALUES\s*\(/i);
    if (!valMatch) continue;
    serverInsertCount++;
    const valStart = colBlock.endIdx + valMatch[0].length;
    const valBlock = extractBalancedParens(serverSrc, valStart);
    const colCount = colBlock.content.split(",").map((c) => c.trim()).filter(Boolean).length;
    const valCount = countTopLevelArgs(valBlock.content);
    assert.equal(
      colCount,
      valCount,
      `server.ts: INSERT INTO apps column count (${colCount}) != value expressions (${valCount})`
    );
  }
  assert(serverInsertCount >= 3, `Expected >=3 INSERT INTO apps statements in server.ts, found ${serverInsertCount}`);

  // 19b. Live Worker tests backed by genuine SQLite (better-sqlite3) executing real SQL queries
  const { default: BetterSqlite3 } = await import("better-sqlite3");
  const { ensureD1DatabaseInitialized } = await import("./d1SchemaInitializer");
  const realSqlite = new BetterSqlite3(":memory:");

  const createD1Adapter = (sqliteDb: any) => {
    const wrapStmt = (sql: string, boundArgs: any[] = []) => ({
      bind(...args: any[]) {
        return wrapStmt(sql, args);
      },
      async first(colName?: string) {
        const stmt = sqliteDb.prepare(sql);
        const row = stmt.get(...boundArgs);
        if (!row) return null;
        return colName ? row[colName] : row;
      },
      async all() {
        const stmt = sqliteDb.prepare(sql);
        const results = stmt.all(...boundArgs);
        return { results, success: true };
      },
      async run() {
        const stmt = sqliteDb.prepare(sql);
        const info = stmt.run(...boundArgs);
        return { success: true, meta: { changes: info.changes, last_row_id: info.lastInsertRowid } };
      },
    });

    return {
      prepare(sql: string) {
        return wrapStmt(sql);
      },
      async exec(sql: string) {
        sqliteDb.exec(sql);
        return { count: 1, duration: 1 };
      },
      async batch(stmts: any[]) {
        const out: any[] = [];
        for (const s of stmts) {
          out.push(await s.run());
        }
        return out;
      },
    };
  };

  const liveD1: any = createD1Adapter(realSqlite);
  await ensureD1DatabaseInitialized(liveD1);

  const devPerms = syncPermissionsToLegacy({
    ...Object.fromEntries(ALL_PERMISSIONS.map((p) => [p.id, false])),
    "apps.create": true,
    "apps.edit_own": true,
    "apps.upload_apk": true,
  });

  realSqlite
    .prepare(
      `INSERT INTO users (id, email, password_hash, role, display_name, permissions, admin_privileges, account_status, email_verified, is_premium, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, ?)`
    )
    .run(
      "user_super_owner",
      PRIMARY_OWNER_EMAIL,
      "hashed",
      "super_admin",
      "Tony GISTS Tv",
      JSON.stringify(syncPermissionsToLegacy(getDefaultPermissionsForRole("super_admin")).permissions),
      JSON.stringify(syncPermissionsToLegacy(getDefaultPermissionsForRole("super_admin")).adminPrivileges),
      1,
      isoSample,
      isoSample
    );

  realSqlite
    .prepare(
      `INSERT INTO users (id, email, password_hash, role, display_name, permissions, admin_privileges, account_status, email_verified, is_premium, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, ?)`
    )
    .run(
      "user_dev_1",
      "dev1@example.com",
      "hashed",
      "developer",
      "Dev One",
      JSON.stringify(devPerms.permissions),
      JSON.stringify(devPerms.adminPrivileges),
      0,
      isoSample,
      isoSample
    );

  const liveR2Store = new Map<string, { body: string; contentType: string }>();
  let failMetadataBackup = false;
  const liveR2Bucket: any = {
    async put(key: string, value: any, opts?: any) {
      if (failMetadataBackup && key.endsWith("metadata.json")) {
        throw new Error("Simulated R2 metadata backup transient outage");
      }
      const text = typeof value === "string" ? value : new TextDecoder().decode(value);
      liveR2Store.set(key, {
        body: text,
        contentType: opts?.httpMetadata?.contentType || "application/octet-stream",
      });
      return { key };
    },
    async get(key: string) {
      const item = liveR2Store.get(key);
      if (!item) return null;
      return {
        key,
        size: item.body.length,
        httpMetadata: { contentType: item.contentType },
        async json() {
          return JSON.parse(item.body);
        },
        async text() {
          return item.body;
        },
        async arrayBuffer() {
          return new TextEncoder().encode(item.body).buffer;
        },
      };
    },
    async head(key: string) {
      const item = liveR2Store.get(key);
      if (!item) return null;
      return {
        key,
        size: item.body.length,
        httpMetadata: { contentType: item.contentType },
      };
    },
    async list(opts?: { prefix?: string }) {
      const prefix = opts?.prefix || "";
      return {
        objects: Array.from(liveR2Store.entries())
          .filter(([k]) => k.startsWith(prefix))
          .map(([k, v]) => ({ key: k, size: v.body.length, uploaded: new Date() })),
        truncated: false,
      };
    },
    async delete(key: string) {
      liveR2Store.delete(key);
    },
  };

  const liveEnv: any = {
    DB: liveD1,
    APPS_BUCKET: liveR2Bucket,
    R2_PUBLIC_URL: "https://download.tonygists.name.ng",
  };

  // Case 1: Save new app WITHOUT APK
  const noApkSaveRes = await worker.fetch(
    new Request("https://tonygists.test/api/apps", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer user_super_owner",
      },
      body: JSON.stringify({
        id: "no-apk-tool",
        name: "No APK Utility",
        packageName: "com.tonygists.noapktool",
        version: "1.0.0",
        versionCode: 1,
        shortDescription: "Metadata-only app listing",
        description: "Saved cleanly without an APK binary attached.",
        screenshots: ["https://download.tonygists.name.ng/apps/no-apk-tool/sc1.png"],
        icon: "https://download.tonygists.name.ng/apps/no-apk-tool/icon.png",
        category: "Utilities",
      }),
    }),
    liveEnv
  );
  assert.equal(noApkSaveRes.status, 200, "New app without APK must return HTTP 200");
  const noApkJson: any = await noApkSaveRes.json();
  assert.equal(noApkJson.success, true);
  assert.equal(noApkJson.verifiedInD1, true);
  assert.equal(noApkJson.app?.id, "no-apk-tool");
  assert.equal(noApkJson.app?.screenshots?.length, 1);

  // Case 2: Developer (apps.create + apps.edit_own + apps.upload_apk, NO apps.publish) uploads icon + 2 screenshots + APK then saves app
  liveR2Store.set("apps/dev-notes/icon/icon.png", { body: "PNG_ICON", contentType: "image/png" });
  liveR2Store.set("apps/dev-notes/screenshots/sc1.png", { body: "PNG_SC1", contentType: "image/png" });
  liveR2Store.set("apps/dev-notes/screenshots/sc2.png", { body: "PNG_SC2", contentType: "image/png" });
  liveR2Store.set("apps/dev-notes/apk/1/devnotes.apk", { body: "APK_V1_BYTES", contentType: "application/vnd.android.package-archive" });

  for (const verifyBody of [
    { appId: "dev-notes", key: "apps/dev-notes/icon/icon.png", fileType: "icon" },
    { appId: "dev-notes", key: "apps/dev-notes/screenshots/sc1.png", fileType: "screenshot", slotIndex: 0 },
    { appId: "dev-notes", key: "apps/dev-notes/screenshots/sc2.png", fileType: "screenshot", slotIndex: 1 },
    { appId: "dev-notes", key: "apps/dev-notes/apk/1/devnotes.apk", fileType: "apk", versionName: "1.0.0", versionCode: 1, sha256: "sha_v1" },
  ]) {
    const vRes = await worker.fetch(
      new Request("https://tonygists.test/api/admin/r2/verify-and-save", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer user_dev_1",
        },
        body: JSON.stringify(verifyBody),
      }),
      liveEnv
    );
    assert.equal(vRes.status, 200, `verify-and-save for ${verifyBody.fileType} must succeed for developer`);
  }

  const devSaveRes = await worker.fetch(
    new Request("https://tonygists.test/api/apps", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer user_dev_1",
      },
      body: JSON.stringify({
        id: "dev-notes",
        name: "Dev Notes",
        packageName: "com.dev.notes",
        version: "1.0.0",
        versionCode: 1,
        shortDescription: "Developer created app",
        description: "Full description for Dev Notes",
        icon: "https://download.tonygists.name.ng/apps/dev-notes/icon/icon.png",
        iconUrl: "https://download.tonygists.name.ng/apps/dev-notes/icon/icon.png",
        screenshots: [
          "https://download.tonygists.name.ng/apps/dev-notes/screenshots/sc1.png",
          "https://download.tonygists.name.ng/apps/dev-notes/screenshots/sc2.png",
        ],
        apkObjectKey: "apps/dev-notes/apk/1/devnotes.apk",
        apkStoragePath: "apps/dev-notes/apk/1/devnotes.apk",
        apkSha256: "sha_v1",
        published: true,
        status: "published",
      }),
    }),
    liveEnv
  );
  assert.equal(devSaveRes.status, 200, "Developer POST /api/apps after R2 stub creation must succeed (not 403)");
  const devSaveJson: any = await devSaveRes.json();
  assert.equal(devSaveJson.success, true);
  assert.equal(devSaveJson.app?.status, "unpublished", "Developer without apps.publish must remain unpublished");
  assert.equal(devSaveJson.app?.published, false);
  assert.equal(devSaveJson.app?.creatorId, "user_dev_1");
  assert.equal(devSaveJson.app?.screenshots?.length, 2);

  // Case 3: Super Admin saves app with APK + 3 screenshots, updates metadata, replaces APK, retries without duplicate rows
  liveR2Store.set("apps/super-cam/apk/1/cam-v1.apk", { body: "CAM_APK_V1", contentType: "application/vnd.android.package-archive" });
  liveR2Store.set("apps/super-cam/apk/2/cam-v2.apk", { body: "CAM_APK_V2_LARGER", contentType: "application/vnd.android.package-archive" });

  const superCreateRes = await worker.fetch(
    new Request("https://tonygists.test/api/apps", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer user_super_owner",
      },
      body: JSON.stringify({
        id: "super-cam",
        name: "Super Cam",
        packageName: "com.tonygists.supercam",
        version: "1.0.0",
        versionCode: 1,
        shortDescription: "Pro camera",
        description: "Initial v1 description",
        screenshots: [
          "https://download.tonygists.name.ng/apps/super-cam/s1.png",
          "https://download.tonygists.name.ng/apps/super-cam/s2.png",
          "https://download.tonygists.name.ng/apps/super-cam/s3.png",
        ],
        apkObjectKey: "apps/super-cam/apk/1/cam-v1.apk",
        apkStoragePath: "apps/super-cam/apk/1/cam-v1.apk",
        fileSizeBytes: 10,
        apkSha256: "cam_sha_1",
      }),
    }),
    liveEnv
  );
  assert.equal(superCreateRes.status, 200);
  const superCreateJson: any = await superCreateRes.json();
  assert.equal(superCreateJson.app?.screenshots?.length, 3);
  assert.equal(superCreateJson.app?.status, "published");

  // Case 4: Update existing app metadata without changing APK -> APK & version preserved
  const metaUpdateRes = await worker.fetch(
    new Request("https://tonygists.test/api/apps", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer user_super_owner",
      },
      body: JSON.stringify({
        id: "super-cam",
        name: "Super Cam Pro",
        packageName: "com.tonygists.supercam",
        description: "Updated metadata description",
        screenshots: [
          "https://download.tonygists.name.ng/apps/super-cam/s1.png",
          "https://download.tonygists.name.ng/apps/super-cam/s2.png",
          "https://download.tonygists.name.ng/apps/super-cam/s3.png",
        ],
      }),
    }),
    liveEnv
  );
  assert.equal(metaUpdateRes.status, 200);
  const metaUpdateJson: any = await metaUpdateRes.json();
  assert.equal(metaUpdateJson.app?.name, "Super Cam Pro");
  assert.equal(metaUpdateJson.app?.apkObjectKey, "apps/super-cam/apk/1/cam-v1.apk");
  assert.equal(metaUpdateJson.app?.versionCode, 1);

  // Case 5: Replace APK binary (v2.0.0, versionCode 2) -> preserves v1 in releaseItems & switches active key
  const replaceApkRes = await worker.fetch(
    new Request("https://tonygists.test/api/apps", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer user_super_owner",
      },
      body: JSON.stringify({
        id: "super-cam",
        name: "Super Cam Pro",
        packageName: "com.tonygists.supercam",
        version: "2.0.0",
        versionCode: 2,
        apkObjectKey: "apps/super-cam/apk/2/cam-v2.apk",
        apkStoragePath: "apps/super-cam/apk/2/cam-v2.apk",
        fileSizeBytes: 17,
        apkSha256: "cam_sha_2",
        changelog: "Upgraded to v2",
      }),
    }),
    liveEnv
  );
  assert.equal(replaceApkRes.status, 200);
  const replaceApkJson: any = await replaceApkRes.json();
  assert.equal(replaceApkJson.app?.version, "2.0.0");
  assert.equal(replaceApkJson.app?.versionCode, 2);
  assert.equal(replaceApkJson.app?.apkObjectKey, "apps/super-cam/apk/2/cam-v2.apk");
  assert.equal(replaceApkJson.app?.releaseItems?.length, 2, "Release history must preserve both v1 and v2");

  // Case 6: Retry save does not create duplicate records & persists across GET /api/apps
  const countBeforeRetry = (realSqlite.prepare("SELECT COUNT(*) as cnt FROM apps").get() as any).cnt;
  const retryRes = await worker.fetch(
    new Request("https://tonygists.test/api/apps", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer user_super_owner",
      },
      body: JSON.stringify({
        id: "super-cam",
        name: "Super Cam Pro",
        packageName: "com.tonygists.supercam",
        version: "2.0.0",
        versionCode: 2,
        apkObjectKey: "apps/super-cam/apk/2/cam-v2.apk",
        apkStoragePath: "apps/super-cam/apk/2/cam-v2.apk",
      }),
    }),
    liveEnv
  );
  assert.equal(retryRes.status, 200);
  const countAfterRetry = (realSqlite.prepare("SELECT COUNT(*) as cnt FROM apps").get() as any).cnt;
  assert.equal(countAfterRetry, countBeforeRetry, "Retrying save must never insert duplicate app records");

  // Case 7: Secondary R2 metadata backup failure still reports primary D1 save success with secondaryWarnings
  failMetadataBackup = true;
  const secFailRes = await worker.fetch(
    new Request("https://tonygists.test/api/apps", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer user_super_owner",
      },
      body: JSON.stringify({
        id: "super-cam",
        name: "Super Cam Pro",
        packageName: "com.tonygists.supercam",
        shortDescription: "Updated with R2 backup temporarily offline",
      }),
    }),
    liveEnv
  );
  failMetadataBackup = false;
  assert.equal(secFailRes.status, 200, "Secondary R2 backup failure must not cause false 500 failure when D1 write succeeded");
  const secFailJson: any = await secFailRes.json();
  assert.equal(secFailJson.success, true);
  assert.equal(secFailJson.verifiedInD1, true);
  assert.equal(secFailJson.verifiedInR2, false);
  assert(Array.isArray(secFailJson.secondaryWarnings) && secFailJson.secondaryWarnings.length > 0, "Secondary failure must be accurately reported in secondaryWarnings");

  // Case 8: Persistence check via GET /api/apps (all 3 apps persisted, updated metadata intact)
  const listRes = await worker.fetch(
    new Request("https://tonygists.test/api/apps?includeUnpublished=true", {
      method: "GET",
      headers: { Authorization: "Bearer user_super_owner" },
    }),
    liveEnv
  );
  assert.equal(listRes.status, 200);
  const listJson: any = await listRes.json();
  const appsList: any[] = Array.isArray(listJson) ? listJson : (listJson.apps || []);
  const persistedSuperCam = appsList.find((a: any) => a.id === "super-cam");
  assert(persistedSuperCam, "Saved app must persist across GET /api/apps");
  assert.equal(persistedSuperCam.shortDescription, "Updated with R2 backup temporarily offline");
  assert.equal(persistedSuperCam.screenshots?.length, 3);
  assert.equal(persistedSuperCam.apkObjectKey, "apps/super-cam/apk/2/cam-v2.apk");
  console.log("  ✓ Static SQL parity, no-APK save, developer R2 stub ownership, multi-screenshot upload, APK replacement, retry dedup, and secondary warning isolation verified.");

  // Test 20: Social Media Link Preview SSR (Facebook & WhatsApp Crawlers, Worker + Pages Middleware, Dynamic D1 Sync)
  console.log("\n[Test 20] Social Media Preview SSR (Open Graph, Twitter Cards, Promo/Icon Fallback & Cache Sync):");
  const indexTemplateHtml = fs.readFileSync(path.resolve("index.html"), "utf-8");
  const base64TinyPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+X8sAAAAASUVORK5CYII=";

  // Seed diverse test apps directly into SQLite-backed D1 for SSR verification
  const seedSeoApps = [
    {
      id: "tg-word-pdf",
      slug: "tg-word-pdf",
      name: "TonyGists Word PDF",
      shortDescription: "Create, edit, read, and manage Word documents and PDF files with ease.",
      iconUrl: "https://download.tonygists.name.ng/apps/tg-word-pdf/icon.jpg",
      promoBanner: "https://download.tonygists.name.ng/apps/tg-word-pdf/banner.jpg",
      featureGraphic: "https://download.tonygists.name.ng/apps/tg-word-pdf/banner.jpg",
    },
    {
      id: "tg-music-player",
      slug: "tg-music-player",
      name: "TG Music Player",
      shortDescription: "Offline lossless audio player with equalizer.",
      iconUrl: "https://download.tonygists.name.ng/apps/tg-music-player/icon.png",
      // Generic Unsplash placeholder must be ignored in favor of the app's own icon
      promoBanner: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&auto=format&fit=crop&q=80",
      featureGraphic: "",
    },
    {
      id: "tg-base64-app",
      slug: "tg-base64-app",
      name: "Base64 Preview App",
      shortDescription: "App storing promotional graphic as base64 data URI.",
      iconUrl: base64TinyPng,
      promoBanner: base64TinyPng,
      featureGraphic: "",
    },
    {
      id: "smes",
      slug: "smes",
      name: "SMES",
      shortDescription: "Empowering Small and Medium Enterprises.",
      iconUrl: "https://download.tonygists.name.ng/appstore/apps/smes/icon/icon.png",
      promoBanner: "https://download.tonygists.name.ng/apps/smes/banner/SMES FEATURE GRAPHICS.png",
      featureGraphic: "https://download.tonygists.name.ng/apps/smes/banner/SMES FEATURE GRAPHICS.png",
    },
  ];

  for (const sa of seedSeoApps) {
    const r = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/apps", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer user_super_owner",
        },
        body: JSON.stringify({
          ...sa,
          packageName: `com.tonygists.${sa.id.replace(/-/g, "")}`,
          version: "1.0.0",
          versionCode: 1,
          status: "published",
          published: true,
        }),
      }),
      liveEnv
    );
    assert.equal(r.status, 200);
  }

  const seoEnv = {
    ...liveEnv,
    ASSETS: {
      fetch: async (input: RequestInfo | URL) => {
        const reqUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (reqUrl.endsWith("/android-chrome-512x512.png")) {
          const pngBytes = fs.readFileSync(path.resolve("public/android-chrome-512x512.png"));
          return new Response(pngBytes, { status: 200, headers: { "Content-Type": "image/png" } });
        }
        return new Response(indexTemplateHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
      },
    },
  };

  const getMetaContent = (html: string, attr: string, key: string): string => {
    const rx1 = new RegExp(`<meta\\s+[^>]*${attr}=["']${key}["'][^>]*content=["']([^"']*)["'][^>]*>`, "i");
    const rx2 = new RegExp(`<meta\\s+[^>]*content=["']([^"']*)["'][^>]*${attr}=["']${key}["'][^>]*>`, "i");
    return (html.match(rx1)?.[1] || html.match(rx2)?.[1] || "").trim();
  };

  // 20a. Facebook & WhatsApp crawler checks on /app/tg-word-pdf
  for (const crawlerUa of ["facebookexternalhit/1.1", "WhatsApp/2.23.20.0"]) {
    const res = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/app/tg-word-pdf", {
        method: "GET",
        headers: { "User-Agent": crawlerUa },
      }),
      seoEnv
    );
    assert.equal(res.status, 200, `Expected 200 for ${crawlerUa}`);
    assert.equal(res.headers.get("cache-control"), "public, max-age=0, must-revalidate");
    const html = await res.text();
    assert(getMetaContent(html, "property", "og:title").includes("TonyGists Word PDF"), `${crawlerUa} missing app og:title`);
    assert(getMetaContent(html, "property", "og:description").includes("Word documents and PDF files"), `${crawlerUa} missing app og:description`);
    assert.equal(getMetaContent(html, "property", "og:type"), "website");
    assert.equal(getMetaContent(html, "property", "og:url"), "https://appstore.tonygists.name.ng/app/tg-word-pdf");
    assert.equal(getMetaContent(html, "property", "og:image:width"), "1200");
    assert.equal(getMetaContent(html, "property", "og:image:height"), "630");
    assert(getMetaContent(html, "property", "og:image:alt").includes("TonyGists Word PDF"));
    const ogImg = getMetaContent(html, "property", "og:image");
    assert(ogImg.startsWith("https://download.tonygists.name.ng/apps/tg-word-pdf/banner.jpg"), `Expected promo banner, got ${ogImg}`);
    assert(!ogImg.includes("android-chrome-512x512.png"), "Must never use store default when app banner exists");
    assert.equal(getMetaContent(html, "name", "twitter:card"), "summary_large_image");
    assert.equal(getMetaContent(html, "name", "twitter:image"), ogImg);
  }

  // 20b. Icon fallback when promoBanner is missing/generic placeholder (tg-music-player)
  const musicRes = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/app/tg-music-player", {
      headers: { "User-Agent": "WhatsApp/2.23.20.0" },
    }),
    seoEnv
  );
  const musicHtml = await musicRes.text();
  const musicOgImg = getMetaContent(musicHtml, "property", "og:image");
  assert(musicOgImg.startsWith("https://download.tonygists.name.ng/apps/tg-music-player/icon.png"), `Expected icon fallback, got ${musicOgImg}`);

  // 20c. Base64 image routes to public /api/app-preview/:slug and serves valid image bytes without auth
  const b64HtmlRes = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/app/tg-base64-app", {
      headers: { "User-Agent": "facebookexternalhit/1.1" },
    }),
    seoEnv
  );
  const b64Html = await b64HtmlRes.text();
  const b64OgImg = getMetaContent(b64Html, "property", "og:image");
  assert(b64OgImg.startsWith("https://appstore.tonygists.name.ng/api/app-preview/tg-base64-app"), `Expected /api/app-preview URL, got ${b64OgImg}`);
  const imgEndpointRes = await worker.fetch(new Request(b64OgImg), seoEnv);
  assert.equal(imgEndpointRes.status, 200);
  assert.equal(imgEndpointRes.headers.get("content-type"), "image/png");
  const imgBytes = new Uint8Array(await imgEndpointRes.arrayBuffer());
  assert(imgBytes.length > 20, "Decoded PNG bytes must be non-empty");

  // 20d. Space-containing URLs are encoded as %20
  const smesHtml = await (
    await worker.fetch(new Request("https://appstore.tonygists.name.ng/app/smes"), seoEnv)
  ).text();
  const smesImg = getMetaContent(smesHtml, "property", "og:image");
  assert(smesImg.includes("SMES%20FEATURE%20GRAPHICS.png"), `Spaces must be percent-encoded, got ${smesImg}`);

  // 20e. Homepage uses general Store image
  const homeHtml = await (
    await worker.fetch(new Request("https://appstore.tonygists.name.ng/"), seoEnv)
  ).text();
  assert.equal(getMetaContent(homeHtml, "property", "og:image"), "https://appstore.tonygists.name.ng/android-chrome-512x512.png");

  // 20f. Dynamic DB update synchronization & ETag revalidation
  const firstHtmlRes = await worker.fetch(new Request("https://appstore.tonygists.name.ng/app/tg-word-pdf"), seoEnv);
  const etag1 = firstHtmlRes.headers.get("etag") || "";
  assert(etag1.length > 0);
  const notModifiedRes = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/app/tg-word-pdf", { headers: { "If-None-Match": etag1 } }),
    seoEnv
  );
  assert.equal(notModifiedRes.status, 304);

  await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/apps", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer user_super_owner" },
      body: JSON.stringify({
        id: "tg-word-pdf",
        name: "TonyGists Word & PDF Editor Pro",
        shortDescription: "Updated editor for DOCX and PDF conversion.",
        promoBanner: "https://download.tonygists.name.ng/apps/tg-word-pdf/banner-v2.jpg",
      }),
    }),
    liveEnv
  );
  const updatedHtmlRes = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/app/tg-word-pdf", {
      headers: { "User-Agent": "WhatsApp/2.23.20.0", "If-None-Match": etag1 },
    }),
    seoEnv
  );
  assert.equal(updatedHtmlRes.status, 200, "Updated app in D1 must bypass stale ETag");
  const updatedHtml = await updatedHtmlRes.text();
  assert(
    getMetaContent(updatedHtml, "property", "og:title").includes("TonyGists Word &amp; PDF Editor Pro"),
    `Expected escaped updated title in og:title, got: ${getMetaContent(updatedHtml, "property", "og:title")}`
  );
  assert(getMetaContent(updatedHtml, "property", "og:description").includes("Updated editor for DOCX and PDF conversion."));
  assert(getMetaContent(updatedHtml, "property", "og:image").includes("banner-v2.jpg"));

  // 20g. Cloudflare Pages _middleware.ts integration check
  const pagesMiddleware = await import("./functions/_middleware");
  const mwRes = await pagesMiddleware.onRequest({
    request: new Request("https://appstore.tonygists.name.ng/app/tg-word-pdf", {
      headers: { "User-Agent": "facebookexternalhit/1.1" },
    }),
    env: seoEnv,
    next: async () => new Response(indexTemplateHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }),
    waitUntil: () => {},
    passThroughOnException: () => {},
  });
  assert.equal(mwRes.status, 200);
  assert.equal(mwRes.headers.get("x-seo-rendered"), "cloudflare-pages-ssr");
  const mwHtml = await mwRes.text();
  assert(getMetaContent(mwHtml, "property", "og:image").includes("banner-v2.jpg"));

  console.log("  ✓ Worker SSR, Pages middleware, Facebook/WhatsApp crawler meta tags, promo->icon fallback, base64 /api/app-preview, and dynamic cache sync verified.");

  // Test 21: Complete Two-Factor Authentication (Automatic Encryption Key + Firebase TOTP Sync + Server Fallback + Security Enforcement)
  console.log("\n[Test 21] Two-Factor Authentication Lifecycle & Security Enforcement:");
  // Verify no manual MFA encryption key instruction remains in .env.example or client components
  const envExampleSrc = fs.readFileSync(path.join(process.cwd(), ".env.example"), "utf8");
  assert(!envExampleSrc.includes("MFA_ENCRYPTION_KEY"), ".env.example must not ask users to configure MFA_ENCRYPTION_KEY manually");
  const accountSecSrc = fs.readFileSync(path.join(process.cwd(), "src", "components", "AccountSecuritySettings.tsx"), "utf8");
  assert(!accountSecSrc.includes("MFA_ENCRYPTION_KEY"), "UI must not mention or prompt for MFA_ENCRYPTION_KEY");
  assert(accountSecSrc.includes("TotpMultiFactorGenerator"), "AccountSecuritySettings must support Firebase Identity Platform TOTP");

  const mfaUserId = "user_mfa_tester";
  const mfaEmail = "mfa.tester@example.com";
  const mfaPassword = "StrongTestPassword!2026";
  const mfaPwdHash = crypto
    .pbkdf2Sync(mfaPassword, "tonygists-d1-auth-salt-v1", 100000, 32, "sha256")
    .toString("hex");
  // Deliberately omit MFA_ENCRYPTION_KEY from mfaEnv so automatic CSPRNG generation & D1 persistence are exercised!
  const mfaEnv: any = {
    ...liveEnv,
  };
  delete mfaEnv.MFA_ENCRYPTION_KEY;
  delete mfaEnv.TOTP_ENCRYPTION_SECRET;

  // Verify /api/db/_internal cannot be read or written by clients
  const blockedInternalList = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/db/_internal", { method: "GET" }),
    mfaEnv
  );
  assert.equal(blockedInternalList.status, 403, "Internal KV collection must be blocked from REST API listing");
  const blockedInternalDoc = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/db/_internal/mfa_master_key", { method: "GET" }),
    mfaEnv
  );
  assert.equal(blockedInternalDoc.status, 403, "Auto-generated MFA master key must never be readable via /api/db/_internal");

  realSqlite
    .prepare(
      `INSERT INTO users (id, email, password_hash, role, display_name, permissions, admin_privileges, account_status, email_verified, is_premium, created_at, updated_at)
       VALUES (?, ?, ?, 'admin', 'MFA Admin Tester', ?, ?, 'active', 1, 1, ?, ?)`
    )
    .run(
      mfaUserId,
      mfaEmail,
      mfaPwdHash,
      JSON.stringify(syncPermissionsToLegacy(getDefaultPermissionsForRole("admin")).permissions),
      JSON.stringify(syncPermissionsToLegacy(getDefaultPermissionsForRole("admin")).adminPrivileges),
      isoSample,
      isoSample
    );

  // 21a. Unauthenticated & cross-origin checks
  const unauthStatus = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/status", { method: "GET" }),
    mfaEnv
  );
  assert.equal(unauthStatus.status, 401);

  const csrfRejected = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/reauthenticate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${mfaUserId}`,
        Origin: "https://evil-attacker.example.com",
      },
      body: JSON.stringify({ password: mfaPassword }),
    }),
    mfaEnv
  );
  assert.equal(csrfRejected.status, 403, "Cross-origin state mutation must be rejected");

  // 21b. Reauthentication gate enforced before enrollment
  const noReauthStart = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/enroll/start", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({}),
    }),
    mfaEnv
  );
  assert.equal(noReauthStart.status, 403);
  const noReauthJson: any = await noReauthStart.json();
  assert.equal(noReauthJson.code, "REAUTH_REQUIRED");

  const badReauth = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/reauthenticate", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({ password: "WrongPassword999" }),
    }),
    mfaEnv
  );
  assert.equal(badReauth.status, 401);

  const okReauth = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/reauthenticate", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({ password: mfaPassword }),
    }),
    mfaEnv
  );
  assert.equal(okReauth.status, 200);
  const okReauthJson: any = await okReauth.json();
  assert.equal(okReauthJson.status?.reauthValid, true);

  // 21c. Start enrollment -> cryptographic secret + otpauth URI + local QR + still NOT enabled
  const startRes = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/enroll/start", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({}),
    }),
    mfaEnv
  );
  assert.equal(startRes.status, 200);
  const startJson: any = await startRes.json();
  assert.equal(startJson.success, true);
  assert(startJson.setupKey.length >= 32, "TOTP secret should be >= 160 bits Base32");
  assert(startJson.otpauthUri.startsWith("otpauth://totp/"), "Must return standard otpauth URI");
  assert(startJson.otpauthUri.includes(`secret=${startJson.setupKey}`), "QR URI and manual setup key must match identically");
  assert.equal(startJson.formattedSetupKey.replace(/\s+/g, ""), startJson.setupKey);
  const qrDataUrl = await QRCode.toDataURL(startJson.otpauthUri);
  assert(qrDataUrl.startsWith("data:image/png;base64,"), "Local QR code must render cleanly");
  assert.equal(startJson.status?.enabled, false, "2FA must remain disabled prior to verification");

  // 21d. Safe cancellation & rate-limit lockout verification
  for (let i = 0; i < 4; i++) {
    const badOtp = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/2fa/enroll/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
        body: JSON.stringify({ code: "000001" }),
      }),
      mfaEnv
    );
    assert.equal(badOtp.status, 400);
  }
  const fifthBadOtp = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/enroll/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({ code: "000001" }),
    }),
    mfaEnv
  );
  assert.equal(fifthBadOtp.status, 429, "5th consecutive bad OTP must lock attempts with HTTP 429");

  const cancelRes = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/enroll/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({}),
    }),
    mfaEnv
  );
  assert.equal(cancelRes.status, 200);

  // Clear lockout timer on test record cleanly & restart enrollment
  realSqlite.prepare("UPDATE user_two_factor SET failed_attempts = 0, locked_until = NULL WHERE user_id = ?").run(mfaUserId);
  clearAllWorkerAuthCaches();
  const startRes2 = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/enroll/start", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({}),
    }),
    mfaEnv
  );
  const startJson2: any = await startRes2.json();
  const secretV1 = String(startJson2.setupKey);

  // Align step to ensure deterministic non-overlapping steps within 1s test run
  const baseNow = Date.now();
  const prevStepMs = baseNow - 30_000;
  const currStepMs = baseNow;
  const nextStepMs = baseNow + 30_000;

  const enrollOtpPrev = await generateTotpCode(secretV1, prevStepMs);
  const verifyActivateRes = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/enroll/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({ code: enrollOtpPrev }),
    }),
    mfaEnv
  );
  assert.equal(verifyActivateRes.status, 200);
  const activateJson: any = await verifyActivateRes.json();
  assert.equal(activateJson.enabled, true);
  assert.equal(activateJson.recoveryCodes?.length, 10, "Must return 10 single-use recovery codes on activation");
  assert(activateJson.recoveryCodes.every((c: string) => /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(c)));
  assert(String(verifyActivateRes.headers.get("set-cookie") || "").includes("tg_mfa_session="));
  const recoverySetV1: string[] = activateJson.recoveryCodes;

  // Replay same step code must fail even during login or status
  const statusAfterEnable = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/status", {
      method: "GET",
      headers: { Authorization: `Bearer ${mfaUserId}`, "X-MFA-Session": activateJson.mfaSessionToken },
    }),
    mfaEnv
  );
  assert.equal(statusAfterEnable.status, 200);
  const statusAfterText = await statusAfterEnable.text();
  assert(!statusAfterText.includes(secretV1), "Status API must never leak TOTP secret");
  assert(!statusAfterText.includes(recoverySetV1[0]), "Status API must never expose plaintext recovery codes");
  const statusAfterJson: any = JSON.parse(statusAfterText);
  assert.equal(statusAfterJson.status?.enabled, true);
  assert.equal(statusAfterJson.status?.recoveryCodesRemaining, 10);

  // 21e. Enforce MFA on protected endpoints & /api/auth/login + /api/auth/me
  const unverifiedProtected = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/admin/email/diagnostics", {
      method: "GET",
      headers: { Authorization: `Bearer ${mfaUserId}` },
    }),
    mfaEnv
  );
  assert.equal(unverifiedProtected.status, 403, "Protected route without MFA session proof must return 403");
  const unverifiedProtectedJson: any = await unverifiedProtected.json();
  assert.equal(unverifiedProtectedJson.code, "MFA_REQUIRED");

  const loginRes = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: mfaEmail, password: mfaPassword }),
    }),
    mfaEnv
  );
  assert.equal(loginRes.status, 200);
  const loginJson: any = await loginRes.json();
  assert.equal(loginJson.requires2fa, true);
  assert(loginJson.challengeToken, "Login with 2FA enabled must return challengeToken");

  const mePending = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/auth/me", {
      method: "GET",
      headers: { Authorization: `Bearer ${mfaUserId}` },
    }),
    mfaEnv
  );
  const mePendingJson: any = await mePending.json();
  assert.equal(mePendingJson.twoFactorEnabled, true);
  assert.equal(mePendingJson.mfaRequired, true);

  // Replaying enrollOtpPrev on login challenge must fail (CODE_REPLAYED)
  const replayLoginRes = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/login/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({ challengeToken: loginJson.challengeToken, code: enrollOtpPrev }),
    }),
    mfaEnv
  );
  assert.equal(replayLoginRes.status, 400);
  const replayLoginJson: any = await replayLoginRes.json();
  assert.equal(replayLoginJson.code, "CODE_REPLAYED");

  // Valid current-step TOTP completes login challenge & unlocks protected route
  const loginOtpCurr = await generateTotpCode(secretV1, currStepMs);
  const loginVerifyRes = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/login/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({ challengeToken: loginJson.challengeToken, code: loginOtpCurr }),
    }),
    mfaEnv
  );
  assert.equal(loginVerifyRes.status, 200);
  const loginVerifyJson: any = await loginVerifyRes.json();
  assert.equal(loginVerifyJson.verified, true);
  const activeMfaSession = String(loginVerifyJson.mfaSessionToken);

  const verifiedProtected = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/admin/email/diagnostics", {
      method: "GET",
      headers: { Authorization: `Bearer ${mfaUserId}`, "X-MFA-Session": activeMfaSession },
    }),
    mfaEnv
  );
  assert.equal(verifiedProtected.status, 200, "Protected route must succeed once MFA session proof is provided");

  // 21f. Safe Authenticator Replacement ("Switch / Re-link Authenticator")
  const switchStartRes = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/enroll/start", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${mfaUserId}`,
        "X-MFA-Session": activeMfaSession,
      },
      body: JSON.stringify({}),
    }),
    mfaEnv
  );
  assert.equal(switchStartRes.status, 200);
  const switchStartJson: any = await switchStartRes.json();
  assert.equal(switchStartJson.isReplacement, true);
  const secretV2 = String(switchStartJson.setupKey);
  assert.notEqual(secretV2, secretV1, "Replacement setup must generate a distinct secret");

  // Existing secretV1 MUST still work to verify login while replacement is unverified!
  const midSwitchChallenge = await (
    await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/2fa/login/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
        body: JSON.stringify({}),
      }),
      mfaEnv
    )
  ).json() as any;
  const oldOtpNext = await generateTotpCode(secretV1, nextStepMs);
  const midSwitchVerify = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/login/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({ challengeToken: midSwitchChallenge.challengeToken, code: oldOtpNext }),
    }),
    mfaEnv
  );
  assert.equal(midSwitchVerify.status, 200, "Old active authenticator must remain valid until new authenticator is verified");

  // Now verify replacement secretV2 -> activates V2, rotates recovery codes, invalidates V1 & old recovery codes
  const v2PrevOtp = await generateTotpCode(secretV2, prevStepMs);
  const switchVerifyRes = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/enroll/verify", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${mfaUserId}`,
        "X-MFA-Session": activeMfaSession,
      },
      body: JSON.stringify({ code: v2PrevOtp }),
    }),
    mfaEnv
  );
  assert.equal(switchVerifyRes.status, 200);
  const switchVerifyJson: any = await switchVerifyRes.json();
  assert.equal(switchVerifyJson.isReplacement, true);
  const sessionAfterSwitch = String(switchVerifyJson.mfaSessionToken);
  const recoverySetV2: string[] = switchVerifyJson.recoveryCodes;
  assert.equal(recoverySetV2.length, 10);
  assert.notEqual(recoverySetV2[0], recoverySetV1[0]);

  // Verify old secretV1 no longer passes after switch committed
  const postSwitchChallenge = await (
    await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/2fa/login/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
        body: JSON.stringify({}),
      }),
      mfaEnv
    )
  ).json() as any;
  const failOldV1 = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/login/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({ challengeToken: postSwitchChallenge.challengeToken, code: await generateTotpCode(secretV1, currStepMs) }),
    }),
    mfaEnv
  );
  assert.equal(failOldV1.status, 400, "Old authenticator secret must be invalidated after verified switch");

  // 21g. Single-use Backup Recovery Code consumption & verified regeneration
  const recLoginOk = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/login/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({ challengeToken: postSwitchChallenge.challengeToken, recoveryCode: recoverySetV2[0] }),
    }),
    mfaEnv
  );
  assert.equal(recLoginOk.status, 200);
  const recLoginJson: any = await recLoginOk.json();
  assert.equal(recLoginJson.usedRecoveryCode, true);
  assert.equal(recLoginJson.recoveryCodesRemaining, 9, "Consuming one backup code must leave 9 remaining");

  // Attempt recovery code reuse
  const postRecChallenge = await (
    await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/2fa/login/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
        body: JSON.stringify({}),
      }),
      mfaEnv
    )
  ).json() as any;
  const recReuseFail = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/login/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({ challengeToken: postRecChallenge.challengeToken, recoveryCode: recoverySetV2[0] }),
    }),
    mfaEnv
  );
  assert.equal(recReuseFail.status, 400, "Reusing an already-consumed single-use recovery code must fail");

  // Failed regeneration keeps existing remaining recovery codes valid
  const badRegen = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/recovery-codes/regenerate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${mfaUserId}`,
        "X-MFA-Session": sessionAfterSwitch,
      },
      body: JSON.stringify({ code: "000001" }),
    }),
    mfaEnv
  );
  assert.equal(badRegen.status, 400);

  // Verified regeneration creates 10 new codes
  const okRegen = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/2fa/recovery-codes/regenerate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${mfaUserId}`,
        "X-MFA-Session": sessionAfterSwitch,
      },
      body: JSON.stringify({ code: await generateTotpCode(secretV2, currStepMs) }),
    }),
    mfaEnv
  );
  assert.equal(okRegen.status, 200);
  const okRegenJson: any = await okRegen.json();
  assert.equal(okRegenJson.recoveryCodes?.length, 10);
  assert.equal(okRegenJson.recoveryCodesRemaining, 10);

  // Verify automatic encryption key was created in _internal kv_documents and is high-entropy
  const storedKeyRow: any = realSqlite
    .prepare("SELECT data FROM kv_documents WHERE collection = '_internal' AND id = 'mfa_master_key' LIMIT 1")
    .get();
  assert(storedKeyRow?.data, "Server must automatically initialize & persist MFA encryption key when none provided");
  const parsedKeyRow = JSON.parse(storedKeyRow.data);
  assert(String(parsedKeyRow.key || "").length >= 40, "Auto-generated encryption key must have >= 256-bit entropy");

  // 21h. Firebase Identity Platform TOTP sync endpoints + MFA session enforcement
  const { handleMfaApiRoute: runMfaRoute, enforceMfaOnProtectedRequest: checkMfaEnforce } = await import("./src/lib/mfaService");
  const { createWorkerMfaAdapter: buildWorkerAdapter } = await import("./workerExtraRoutes");
  const testAdapter = buildWorkerAdapter(mfaEnv);

  // Calling /api/2fa/firebase/enrolled without active MFA proof while server TOTP is enabled must return 403 MFA_REQUIRED
  const fbEnrolledBlocked = await runMfaRoute(testAdapter, {
    path: "/api/2fa/firebase/enrolled",
    method: "POST",
    body: { factorUid: "fb_totp_factor_1", isReplacement: false },
    isHttps: true,
    headers: {
      origin: "https://appstore.tonygists.name.ng",
      host: "appstore.tonygists.name.ng",
    },
    caller: { uid: mfaUserId, email: mfaEmail, role: "admin", authTimeSec: Math.floor(Date.now() / 1000) },
  });
  assert.equal(fbEnrolledBlocked?.status, 403);
  assert.equal(fbEnrolledBlocked?.body?.code, "MFA_REQUIRED");

  const fbEnrolledRes = await runMfaRoute(testAdapter, {
    path: "/api/2fa/firebase/enrolled",
    method: "POST",
    body: { factorUid: "fb_totp_factor_1", isReplacement: true },
    isHttps: true,
    headers: {
      origin: "https://appstore.tonygists.name.ng",
      host: "appstore.tonygists.name.ng",
      mfaSessionHeader: sessionAfterSwitch,
    },
    caller: { uid: mfaUserId, email: mfaEmail, role: "admin", authTimeSec: Math.floor(Date.now() / 1000) },
  });
  assert.equal(fbEnrolledRes?.status, 200);
  assert.equal(fbEnrolledRes?.body?.method, "firebase_totp");
  assert.equal(fbEnrolledRes?.body?.recoveryCodes?.length, 10);

  // Without firebaseSecondFactor or session cookie/header, protected request MUST be blocked even when secret is in Firebase
  const bypassBlocked = await checkMfaEnforce(
    testAdapter,
    { uid: mfaUserId, email: mfaEmail, role: "admin", firebaseSecondFactor: null },
    {}
  );
  assert.equal(bypassBlocked.allowed, false, "Must block non-MFA caller on firebase_totp account");

  // With verified Firebase JWT second-factor claim ("totp"), protected request and challenge succeed with zero double prompt
  const fbVerifiedCheck = await checkMfaEnforce(
    testAdapter,
    { uid: mfaUserId, email: mfaEmail, role: "admin", firebaseSecondFactor: "totp" },
    {}
  );
  assert.equal(fbVerifiedCheck.allowed, true, "Must recognize firebase.sign_in_second_factor=totp without double prompting");

  const fbChallengeRes = await runMfaRoute(testAdapter, {
    path: "/api/2fa/login/challenge",
    method: "POST",
    body: {},
    isHttps: true,
    headers: { origin: "https://appstore.tonygists.name.ng", host: "appstore.tonygists.name.ng" },
    caller: { uid: mfaUserId, email: mfaEmail, role: "admin", firebaseSecondFactor: "totp" },
  });
  assert.equal(fbChallengeRes?.status, 200);
  assert.equal(fbChallengeRes?.body?.requires2fa, false);
  assert.equal(fbChallengeRes?.body?.mfaVerified, true);
  assert(fbChallengeRes?.body?.mfaSessionToken, "Should silently mint mfaSessionToken from verified Firebase MFA login");

  const fbUnenrollRes = await runMfaRoute(testAdapter, {
    path: "/api/2fa/firebase/unenrolled",
    method: "POST",
    body: {},
    isHttps: true,
    headers: {
      origin: "https://appstore.tonygists.name.ng",
      host: "appstore.tonygists.name.ng",
      mfaSessionHeader: String(fbChallengeRes?.body?.mfaSessionToken || ""),
    },
    caller: { uid: mfaUserId, email: mfaEmail, role: "admin", authTimeSec: Math.floor(Date.now() / 1000), firebaseSecondFactor: "totp" },
  });
  assert.equal(fbUnenrollRes?.status, 200);
  assert.equal(fbUnenrollRes?.body?.enabled, false);

  // Render AccountSecuritySettings cleanly in SSR
  {
    const React = (await import("react")).default;
    const { renderToString } = await import("react-dom/server");
    const { default: AccountSecuritySettings } = await import("./src/components/AccountSecuritySettings");
    const html = renderToString(
      React.createElement(AccountSecuritySettings, {
        userProfile: {
          uid: mfaUserId,
          id: mfaUserId,
          email: mfaEmail,
          displayName: "MFA Admin Tester",
          role: "admin",
        } as any,
        onBack: () => {},
      })
    );
    assert(html.includes("Account &amp; Security Settings") || html.includes("Account & Security Settings"));
  }
  console.log("  ✓ Complete 2FA enrollment (auto key generation + Firebase TOTP sync + _internal protection + safe switch + backup codes + UI) verified.");

  // Test 22: Tonygists Smart Countdown Manager (Widget Script, RBAC, Lifecycle, Schedule, Domain Targeting, ETag & SSR)
  console.log("\n[Test 22] Smart Countdown Manager End-to-End Verification:");
  const { ensureD1DatabaseInitialized: initDbForCountdowns } = await import("./d1SchemaInitializer");
  await initDbForCountdowns(mfaEnv.DB, null, true);

  // 22a. Verify /countdown-widget.js route via Worker
  const widgetScriptRes = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/countdown-widget.js", { method: "GET" }),
    mfaEnv
  );
  assert.equal(widgetScriptRes.status, 200, "Widget JS route must return 200");
  assert(
    (widgetScriptRes.headers.get("content-type") || "").includes("application/javascript"),
    "Widget JS must return application/javascript Content-Type"
  );
  assert.equal(widgetScriptRes.headers.get("access-control-allow-origin"), "*", "Widget JS must include wildcard CORS header");
  const widgetScriptText = await widgetScriptRes.text();
  assert(widgetScriptText.includes("attachShadow"), "Widget JS must isolate CSS using Shadow DOM");
  assert(widgetScriptText.includes("tg-cd-card"), "Widget JS must use unique tg-cd-* class prefixes");
  assert(!widgetScriptText.includes("innerHTML"), "Widget JS must avoid innerHTML for XSS safety");
  assert(!widgetScriptText.includes("RESEND_API_KEY"), "Widget JS must never contain server secrets");

  // 22b. Prepare standard user and granular editor users in realSqlite
  const cdViewerId = "user_cd_editor_1";
  const cdViewerEmail = "cd-editor@tonygists.name.ng";
  const nowCdIso = new Date().toISOString();
  realSqlite.prepare(`
    INSERT OR REPLACE INTO users (id, email, role, display_name, permissions, admin_privileges, account_status, email_verified, created_at, updated_at)
    VALUES (?, ?, 'admin', 'Countdown Content Editor', ?, '{}', 'active', 1, ?, ?)
  `).run(
    cdViewerId,
    cdViewerEmail,
    JSON.stringify({
      "countdowns.view": true,
      "countdowns.create": true,
      "countdowns.edit": true,
      "countdowns.publish": false,
      "countdowns.configure": false,
      "countdowns.delete": false,
    }),
    nowCdIso,
    nowCdIso
  );

  const cdRegularId = "user_cd_customer_1";
  realSqlite.prepare(`
    INSERT OR REPLACE INTO users (id, email, role, display_name, permissions, admin_privileges, account_status, email_verified, created_at, updated_at)
    VALUES (?, 'customer-cd@example.com', 'user', 'Regular User', '{}', '{}', 'active', 1, ?, ?)
  `).run(cdRegularId, nowCdIso, nowCdIso);

  // Regular user must be rejected with 403
  const regDenied = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/admin/countdowns", {
      method: "GET",
      headers: { Authorization: `Bearer ${cdRegularId}` },
    }),
    mfaEnv
  );
  assert.equal(regDenied.status, 403, "Standard user must not access admin countdowns endpoint");

  // Content editor without countdowns.publish cannot create directly as published
  const futureTarget = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
  const editorPubBlocked = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/admin/countdowns", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cdViewerId}` },
      body: JSON.stringify({
        title: "Blocked Publish Launch",
        targetDate: futureTarget,
        published: true,
      }),
    }),
    mfaEnv
  );
  assert.equal(editorPubBlocked.status, 403, "Editor missing countdowns.publish cannot create published event");

  // Content editor creates draft with unsafe CSS/URL inputs -> sanitized safely
  const editorCreateRes = await worker.fetch(
    new Request("https://appstore.tonygists.name.ng/api/admin/countdowns", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cdViewerId}` },
      body: JSON.stringify({
        title: "Tonygists Christmas Special",
        description: "Festive launch countdown",
        category: "Christmas",
        targetDate: futureTarget,
        completionMessage: "Merry Christmas Everyone!",
        theme: "dark",
        gradientPreset: "aurora-spectrum",
        textColor: "red;background:url(evil)",
        backgroundImageUrl: "javascript:alert(1)",
        allowedDomains: ["*.tonygists.name.ng", "partner-news.org"],
      }),
    }),
    mfaEnv
  );
  assert.equal(editorCreateRes.status, 201, "Editor with countdowns.create should create draft event");
  const createdCdJson: any = await editorCreateRes.json();
  const cdEventId = createdCdJson.countdown.id;
  assert.equal(createdCdJson.countdown.published, false);
  assert.equal(createdCdJson.countdown.backgroundImageUrl, "", "javascript: image URL must be stripped");
  assert.equal(createdCdJson.countdown.textColor, "#ffffff", "Unsafe CSS color value must be replaced with safe default");

  // Editor missing countdowns.configure cannot alter domain allowlist or theme via PUT
  const configDeniedRes = await worker.fetch(
    new Request(`https://appstore.tonygists.name.ng/api/admin/countdowns/${cdEventId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cdViewerId}` },
      body: JSON.stringify({ allowedDomains: ["*"] }),
    }),
    mfaEnv
  );
  assert.equal(configDeniedRes.status, 403, "Editor missing countdowns.configure must be blocked from altering domains/theme");

  // Draft event must not be visible on public API
  const draftPublicRes = await worker.fetch(
    new Request(`https://appstore.tonygists.name.ng/api/countdowns/public/${cdEventId}?host=blog.tonygists.name.ng`),
    mfaEnv
  );
  assert.equal(draftPublicRes.status, 404, "Unpublished draft countdown must return 404 on public API");

  // Super Admin (mfaUserId has MFA unenrolled at end of Test 21) publishes with future schedule first -> 404 on public API
  const futureSched = new Date(Date.now() + 3600 * 1000).toISOString();
  const schedRes = await worker.fetch(
    new Request(`https://appstore.tonygists.name.ng/api/admin/countdowns/${cdEventId}/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({ published: true, isActive: true, scheduledPublishAt: futureSched }),
    }),
    mfaEnv
  );
  assert.equal(schedRes.status, 200);
  const beforeSchedPublic = await worker.fetch(
    new Request(`https://appstore.tonygists.name.ng/api/countdowns/public/${cdEventId}?host=blog.tonygists.name.ng`),
    mfaEnv
  );
  assert.equal(beforeSchedPublic.status, 404, "Future-scheduled countdown must stay hidden until scheduled time");

  // Publish immediately and mark as default active event
  const pubNowRes = await worker.fetch(
    new Request(`https://appstore.tonygists.name.ng/api/admin/countdowns/${cdEventId}/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({ published: true, isActive: true, scheduledPublishAt: null }),
    }),
    mfaEnv
  );
  assert.equal(pubNowRes.status, 200);

  const setDefaultRes = await worker.fetch(
    new Request(`https://appstore.tonygists.name.ng/api/admin/countdowns/${cdEventId}/set-default`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
      body: JSON.stringify({ isDefault: true }),
    }),
    mfaEnv
  );
  assert.equal(setDefaultRes.status, 200);

  // Domain scoping enforcement: allowed subdomain & partner domain -> 200; unauthorized host -> 403
  const allowedSubRes = await worker.fetch(
    new Request(`https://appstore.tonygists.name.ng/api/countdowns/public/active?host=blog.tonygists.name.ng`),
    mfaEnv
  );
  assert.equal(allowedSubRes.status, 200, "Wildcard subdomain *.tonygists.name.ng must receive active default countdown");
  const etag = allowedSubRes.headers.get("etag");
  assert(etag, "Public countdown response must emit ETag header");
  const pubJson: any = await allowedSubRes.json();
  assert.equal(pubJson.countdown.id, cdEventId);
  assert.equal("createdBy" in pubJson.countdown, false, "Public payload must never leak creator identity");
  assert.equal("allowedDomains" in pubJson.countdown, false, "Public payload must not expose internal allowlist");

  const notModRes = await worker.fetch(
    new Request(`https://appstore.tonygists.name.ng/api/countdowns/public/${cdEventId}?host=partner-news.org`, {
      headers: { "If-None-Match": String(etag) },
    }),
    mfaEnv
  );
  assert.equal(notModRes.status, 304, "Matching ETag must return 304 Not Modified");

  const blockedHostRes = await worker.fetch(
    new Request(`https://appstore.tonygists.name.ng/api/countdowns/public/${cdEventId}?host=untrusted-clone.com`),
    mfaEnv
  );
  assert.equal(blockedHostRes.status, 403, "Disallowed domain must be blocked with 403");

  // Duplicate creates independent unpublished copy
  const dupRes = await worker.fetch(
    new Request(`https://appstore.tonygists.name.ng/api/admin/countdowns/${cdEventId}/duplicate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cdViewerId}` },
    }),
    mfaEnv
  );
  assert.equal(dupRes.status, 201);
  const dupJson: any = await dupRes.json();
  assert(dupJson.countdown.id !== cdEventId);
  assert.equal(dupJson.countdown.published, false);
  assert.equal(dupJson.countdown.isDefault, false);

  // Editor without countdowns.delete cannot delete; Super Admin deletes cleanly
  const editorDelBlocked = await worker.fetch(
    new Request(`https://appstore.tonygists.name.ng/api/admin/countdowns/${dupJson.countdown.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${cdViewerId}` },
    }),
    mfaEnv
  );
  assert.equal(editorDelBlocked.status, 403);

  const adminDelRes = await worker.fetch(
    new Request(`https://appstore.tonygists.name.ng/api/admin/countdowns/${dupJson.countdown.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${mfaUserId}` },
    }),
    mfaEnv
  );
  assert.equal(adminDelRes.status, 200);

  // SSR render of CountdownManager
  {
    const React = (await import("react")).default;
    const { renderToString } = await import("react-dom/server");
    const { default: CountdownManager } = await import("./src/components/CountdownManager");
    const html = renderToString(
      React.createElement(CountdownManager, {
        currentUserProfile: {
          uid: mfaUserId,
          id: mfaUserId,
          email: mfaEmail,
          displayName: "Countdown Tester",
          role: "admin",
        } as any,
      })
    );
    assert(html.includes("Tonygists Smart Countdown Manager"));
    assert(html.includes("Save &amp; Publish to Homepage") || html.includes("Save & Publish to Homepage"));

    const { default: StoreHomepageCountdown } = await import("./src/components/StoreHomepageCountdown");
    const homepageCdHtml = renderToString(React.createElement(StoreHomepageCountdown));
    assert(typeof homepageCdHtml === "string", "StoreHomepageCountdown SSR must render cleanly");
  }
  assert(widgetScriptText.includes("__TG_PARENT_HOST__"), "Widget script must support srcDoc parent host propagation");
  console.log("  ✓ Smart Countdown Manager (widget, homepage reflection, RBAC, CRUD, schedule, domains, ETag, SSR) verified.");

  // Test 23: Official Branding, Documentation Cleanup, 12 Categories & Public Pages Verification
  console.log("\n[Test 23] Branding, Documentation Cleanup, Categories & Public Pages Verification:");
  const readmeContent = fs.readFileSync(path.join(process.cwd(), "README.md"), "utf8");
  assert(readmeContent.includes("Tonygists App Store"), "README.md must describe Tonygists App Store");
  assert(!/AI Studio|Google AI Studio|GitHub/i.test(readmeContent), "README.md must not contain dev/deployment write-ups referencing AI Studio or GitHub");

  for (const deletedDoc of ["CLOUDFLARE_MIGRATION.md", "BILLING_OPTIMIZATION.md", "PATCH_NOTES_DISAPPEARING_APPS.md", "PATCH-NOTES.txt"]) {
    assert(!fs.existsSync(path.join(process.cwd(), deletedDoc)), `Unnecessary dev doc ${deletedDoc} must be removed`);
  }

  const indexHtmlContent = fs.readFileSync(path.join(process.cwd(), "index.html"), "utf8");
  assert(
    indexHtmlContent.includes("Tonygists App Store | Discover and Download Android Apps"),
    "index.html must contain the official homepage SEO title"
  );
  assert(
    indexHtmlContent.includes("Discover useful Android applications on Tonygists App Store."),
    "index.html must contain the official homepage SEO description"
  );

  const { AppCategory, normalizeStoreCategory } = await import("./src/types");
  const allCats = Object.values(AppCategory);
  assert.equal(allCats.length, 12, "Marketplace must define the 12 official categories");
  assert.equal(normalizeStoreCategory("Utilities"), AppCategory.UTILITIES);
  assert.equal(normalizeStoreCategory("Tools"), AppCategory.UTILITIES);
  assert.equal(normalizeStoreCategory("Finance"), AppCategory.FINANCE);
  assert.equal(normalizeStoreCategory("Education"), AppCategory.EDUCATION);
  assert.equal(normalizeStoreCategory("Social & Communication"), AppCategory.SOCIAL);
  assert.equal(normalizeStoreCategory("Photography"), AppCategory.PHOTOGRAPHY);

  {
    const React = (await import("react")).default;
    const { renderToString } = await import("react-dom/server");
    const { AboutPageView, PoliciesPageView, ContactPageView, FaqPageView, STORE_FAQ_ITEMS } = await import("./src/components/PublicInfoPages");

    const aboutHtml = renderToString(React.createElement(AboutPageView, { onBack: () => {}, onNavigate: () => {} }));
    assert(aboutHtml.includes("Tonygists Media and Tech Hub"), "About page must display official operator");
    assert(aboutHtml.includes("Accessibility"), "About page must display core values");

    const policiesHtml = renderToString(React.createElement(PoliciesPageView, { initialSection: "security", onBack: () => {}, onNavigate: () => {} }));
    assert(policiesHtml.includes("Security Policy"), "Policies page must render Security Policy");

    const contactHtml = renderToString(React.createElement(ContactPageView, { onBack: () => {}, onNavigate: () => {} }));
    assert(contactHtml.includes("tonygists@gmail.com"), "Contact page must display support email");
    assert(contactHtml.includes("+234 705 801 6223"), "Contact page must display support phone");

    const faqHtml = renderToString(React.createElement(FaqPageView, { onBack: () => {}, onNavigate: () => {} }));
    assert(faqHtml.includes("Frequently Asked Questions"), "FAQ page must render FAQ heading");
    assert(faqHtml.includes("Why does Android show a warning for apps outside Google Play?"), "FAQ page must render Android warning question");
    assert(STORE_FAQ_ITEMS.some((item) => item.a.includes("Install unknown apps")), "FAQ items must include transparent Android installation guidance");
  }

  for (const infoRoute of ["/about", "/contact", "/faq", "/policies", "/download-policy", "/security-policy"]) {
    const infoRes = await worker.fetch(new Request(`https://appstore.tonygists.name.ng${infoRoute}`), seoEnv);
    assert.equal(infoRes.status, 200, `SSR route ${infoRoute} must return HTTP 200`);
    const infoHtml = await infoRes.text();
    assert(infoHtml.includes("Tonygists App Store"), `SSR route ${infoRoute} must include Tonygists App Store metadata`);
  }
  console.log("  ✓ Official branding, clean README, 12 normalized categories, public info pages SSR, and SEO routes verified.");

  // Test 24: Dynamic Greeting, Date, Live Clock & Timezone Verification
  console.log("\n[Test 24] Dynamic Greeting, Date, Live Clock & Timezone Verification:");
  {
    const {
      default: GreetingClockCard,
      getGreetingForHour,
      extractFirstName,
      formatFullDate,
      formatLiveClock,
      formatUtcOffset,
      getTimezoneLabel,
    } = await import("./src/components/GreetingClockCard");

    // Greeting boundaries (12:00 AM - 11:59 AM, 12:00 PM - 4:59 PM, 5:00 PM - 11:59 PM)
    assert.equal(getGreetingForHour(0), "Good Morning");
    assert.equal(getGreetingForHour(7), "Good Morning");
    assert.equal(getGreetingForHour(11), "Good Morning");
    assert.equal(getGreetingForHour(12), "Good Afternoon");
    assert.equal(getGreetingForHour(16), "Good Afternoon");
    assert.equal(getGreetingForHour(17), "Good Evening");
    assert.equal(getGreetingForHour(23), "Good Evening");

    // First name extraction
    assert.equal(extractFirstName({ displayName: "Tony GISTS Tv" }), "Tony");
    assert.equal(extractFirstName({ displayName: "  sarah okonkwo " }), "Sarah");
    assert.equal(extractFirstName({ displayName: "User" }), "");
    assert.equal(extractFirstName({ displayName: "   " }), "");
    assert.equal(extractFirstName(null), "");

    // Sample UTC instant that equals Monday, December 21, 2026 7:35:46 AM in Africa/Lagos (UTC+1)
    const sampleInstant = new Date("2026-12-21T06:35:46.000Z");
    assert.equal(formatFullDate(sampleInstant, "Africa/Lagos"), "Monday, December 21, 2026");
    assert.equal(formatLiveClock(sampleInstant, "Africa/Lagos"), "7:35:46 AM");
    assert.equal(getTimezoneLabel(sampleInstant, "Africa/Lagos"), "WAT (UTC+1)");

    // Other international timezones
    assert.equal(formatUtcOffset(0), "UTC+0");
    assert.equal(formatUtcOffset(60), "UTC+1");
    assert.equal(formatUtcOffset(-480), "UTC-8");
    assert.equal(formatUtcOffset(330), "UTC+5:30");
    assert.equal(getTimezoneLabel(sampleInstant, "Asia/Kolkata"), "IST (UTC+5:30)");
    assert(getTimezoneLabel(sampleInstant, "America/New_York").includes("UTC-5"), "US Eastern winter must show UTC-5");
    assert(getTimezoneLabel(sampleInstant, "America/Los_Angeles").includes("UTC-8"), "US Pacific winter must show UTC-8");

    // SSR rendering check with and without user name
    const React = (await import("react")).default;
    const { renderToString } = await import("react-dom/server");
    const withNameHtml = renderToString(
      React.createElement(GreetingClockCard, { userProfile: { displayName: "Tony GISTS Tv", email: "tony@example.com" } })
    );
    assert(withNameHtml.includes("Tony"), "GreetingClockCard must render authenticated user's first name");
    assert(withNameHtml.includes("greeting-clock-time"), "GreetingClockCard must render live clock element");
    assert(withNameHtml.includes("greeting-timezone"), "GreetingClockCard must render timezone element");

    const anonHtml = renderToString(React.createElement(GreetingClockCard, { userProfile: null }));
    assert(/Good (Morning|Afternoon|Evening)/.test(anonHtml), "Anonymous GreetingClockCard must render default greeting");
    assert(!anonHtml.includes("Good Morning, <"), "Must not render dangling comma when name is absent");

    // Ensure LandingPage and AdminPanel reference GreetingClockCard
    const landingSrc = fs.readFileSync(path.join(process.cwd(), "src", "components", "LandingPage.tsx"), "utf8");
    const adminSrc = fs.readFileSync(path.join(process.cwd(), "src", "components", "AdminPanel.tsx"), "utf8");
    assert(landingSrc.includes("<GreetingClockCard"), "Homepage must render GreetingClockCard");
    assert(adminSrc.includes("<GreetingClockCard"), "Admin dashboard must render GreetingClockCard");
  }
  console.log("  ✓ Greeting boundaries, first-name extraction, full date, live clock, global timezones (incl. WAT UTC+1), and SSR verified.");

  // Test 25: Dynamic Website Popup Management (Schema, RBAC, XSS, Create/Draft/Publish/Edit/Schedule/Expire/Disable/Delete, ETag & SSR)
  console.log("\n[Test 25] Dynamic Website Popup Management End-to-End Verification:");
  {
    const { SCHEMA_VERSION, REQUIRED_TABLES } = await import("./d1SchemaInitializer");
    assert.equal(SCHEMA_VERSION, 18, "D1 SCHEMA_VERSION must be 18 after adding download monitoring & ad tracking migration");
    assert(REQUIRED_TABLES.includes("website_popups"), "REQUIRED_TABLES must include website_popups");

    // Verify website_popups table exists in realSqlite
    const popTableExists: any = realSqlite
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='website_popups'")
      .get();
    assert(popTableExists?.name === "website_popups", "website_popups table must be created in D1/SQLite");

    // 25a. Auth & RBAC enforcement
    const anonPopRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/popups", { method: "GET" }),
      mfaEnv
    );
    assert.equal(anonPopRes.status, 401, "Anonymous caller must receive 401 on /api/admin/popups");

    const regPopRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/popups", {
        method: "GET",
        headers: { Authorization: `Bearer ${cdRegularId}` },
      }),
      mfaEnv
    );
    assert.equal(regPopRes.status, 403, "Standard user must receive 403 on /api/admin/popups");

    // 25b. Reject unsafe javascript: CTA destination
    const unsafeDestRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/popups", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
        body: JSON.stringify({
          title: "Unsafe Popup",
          headline: "Malicious CTA",
          buttonText: "Click",
          buttonActionType: "website",
          buttonDestination: "javascript:alert(1)",
        }),
      }),
      mfaEnv
    );
    assert.equal(unsafeDestRes.status, 400, "javascript: CTA destination must be rejected with HTTP 400");

    // 25c. Create draft popup -> hidden from public endpoint
    const draftCreateRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/popups", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
        body: JSON.stringify({
          title: "Holiday Special Offer",
          businessName: "Tonygists App Store",
          headline: "Get Early Access to Holiday Releases",
          description: "Save big on featured premium apps this season.",
          buttonText: "Shop Deals",
          buttonActionType: "website",
          buttonDestination: "https://appstore.tonygists.name.ng",
          popupStatus: "draft",
          displayDelay: 3,
          displayFrequency: "once_per_session",
          backgroundColor: "#ffffff",
          buttonColor: "#4f46e5",
          buttonTextColor: "#ffffff",
          textColor: "#0f172a",
          borderRadius: 24,
          popupWidth: 560,
          popupMaxHeight: 90,
        }),
      }),
      mfaEnv
    );
    assert.equal(draftCreateRes.status, 201, "Admin must create draft popup");
    const draftJson: any = await draftCreateRes.json();
    const popupId = draftJson.popup.id;
    assert.equal(draftJson.popup.popupStatus, "draft");
    assert.equal(draftJson.popup.effectiveStatus, "draft");

    const publicDraftCheck = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/popups/public/active"),
      mfaEnv
    );
    assert.equal(publicDraftCheck.status, 200);
    const publicDraftJson: any = await publicDraftCheck.json();
    assert.equal(publicDraftJson.popup, null, "Draft popup must not appear on /api/popups/public/active");

    // 25d. Publish popup -> immediately appears on public endpoint with ETag & Cache-Control: no-store
    const publishRes = await worker.fetch(
      new Request(`https://appstore.tonygists.name.ng/api/admin/popups/${popupId}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
        body: JSON.stringify({}),
      }),
      mfaEnv
    );
    assert.equal(publishRes.status, 200, "Admin must publish popup");
    const pubJson: any = await publishRes.json();
    assert.equal(pubJson.popup.popupStatus, "published");
    assert.equal(pubJson.popup.effectiveStatus, "published");

    const publicLiveRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/popups/public/active"),
      mfaEnv
    );
    assert.equal(publicLiveRes.status, 200);
    assert(
      (publicLiveRes.headers.get("cache-control") || "").includes("no-store"),
      "Public popup active endpoint must disable browser caching (no-store)"
    );
    const etag = publicLiveRes.headers.get("etag") || "";
    assert(etag.startsWith('"tgpop-'), "Public popup active endpoint must emit ETag");
    const livePayload: any = await publicLiveRes.json();
    assert.equal(livePayload.popup?.id, popupId);
    assert.equal(livePayload.popup?.headline, "Get Early Access to Holiday Releases");

    const notModRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/popups/public/active", {
        headers: { "If-None-Match": etag },
      }),
      mfaEnv
    );
    assert.equal(notModRes.status, 304, "Matching ETag must return HTTP 304 Not Modified");

    // 25e. Edit popup -> Phone CTA & updated copy reflect immediately on public endpoint
    const editRes = await worker.fetch(
      new Request(`https://appstore.tonygists.name.ng/api/admin/popups/${popupId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
        body: JSON.stringify({
          headline: "Call Tonygists Support Line Now",
          buttonText: "Call Sales",
          buttonActionType: "phone",
          buttonDestination: "+234 705 801 6223",
          displayFrequency: "once_per_visitor",
        }),
      }),
      mfaEnv
    );
    assert.equal(editRes.status, 200);
    const editedJson: any = await editRes.json();
    assert.equal(editedJson.popup.buttonActionType, "phone");
    assert.equal(editedJson.popup.buttonDestination, "+2347058016223");
    assert.equal(editedJson.popup.version, 3);

    const liveAfterEdit: any = await (
      await worker.fetch(new Request("https://appstore.tonygists.name.ng/api/popups/public/active"), mfaEnv)
    ).json();
    assert.equal(liveAfterEdit.popup?.headline, "Call Tonygists Support Line Now");
    assert.equal(liveAfterEdit.popup?.buttonDestination, "+2347058016223");

    // 25f. Future startDate -> scheduled (hidden publicly); past endDate -> expired (hidden publicly)
    const futureStart = new Date(Date.now() + 3600_000).toISOString();
    const schedFutureRes = await worker.fetch(
      new Request(`https://appstore.tonygists.name.ng/api/admin/popups/${popupId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
        body: JSON.stringify({ startDate: futureStart, endDate: null }),
      }),
      mfaEnv
    );
    assert.equal(schedFutureRes.status, 200);
    assert.equal(((await schedFutureRes.json()) as any).popup.effectiveStatus, "scheduled");
    const pubWhenScheduled: any = await (
      await worker.fetch(new Request("https://appstore.tonygists.name.ng/api/popups/public/active"), mfaEnv)
    ).json();
    assert.equal(pubWhenScheduled.popup, null, "Scheduled future popup must not display before startDate");

    const pastStart = new Date(Date.now() - 7200_000).toISOString();
    const pastEnd = new Date(Date.now() - 3600_000).toISOString();
    const expiredRes = await worker.fetch(
      new Request(`https://appstore.tonygists.name.ng/api/admin/popups/${popupId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
        body: JSON.stringify({ startDate: pastStart, endDate: pastEnd }),
      }),
      mfaEnv
    );
    assert.equal(expiredRes.status, 200);
    assert.equal(((await expiredRes.json()) as any).popup.effectiveStatus, "expired");
    const pubWhenExpired: any = await (
      await worker.fetch(new Request("https://appstore.tonygists.name.ng/api/popups/public/active"), mfaEnv)
    ).json();
    assert.equal(pubWhenExpired.popup, null, "Expired popup must not display after endDate");

    // Reset schedule so popup goes live again, then Duplicate -> Disable -> Delete
    await worker.fetch(
      new Request(`https://appstore.tonygists.name.ng/api/admin/popups/${popupId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
        body: JSON.stringify({ startDate: null, endDate: null }),
      }),
      mfaEnv
    );

    const dupRes = await worker.fetch(
      new Request(`https://appstore.tonygists.name.ng/api/admin/popups/${popupId}/duplicate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
        body: JSON.stringify({}),
      }),
      mfaEnv
    );
    assert.equal(dupRes.status, 201);
    const dupId = ((await dupRes.json()) as any).popup.id;

    const disableRes = await worker.fetch(
      new Request(`https://appstore.tonygists.name.ng/api/admin/popups/${popupId}/disable`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${mfaUserId}` },
        body: JSON.stringify({}),
      }),
      mfaEnv
    );
    assert.equal(disableRes.status, 200);
    const pubAfterDisable: any = await (
      await worker.fetch(new Request("https://appstore.tonygists.name.ng/api/popups/public/active"), mfaEnv)
    ).json();
    assert.equal(pubAfterDisable.popup, null, "Disabled popup must disappear immediately from public endpoint");

    const del1 = await worker.fetch(
      new Request(`https://appstore.tonygists.name.ng/api/admin/popups/${popupId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${mfaUserId}` },
      }),
      mfaEnv
    );
    const del2 = await worker.fetch(
      new Request(`https://appstore.tonygists.name.ng/api/admin/popups/${dupId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${mfaUserId}` },
      }),
      mfaEnv
    );
    assert.equal(del1.status, 200);
    assert.equal(del2.status, 200);

    // 25g. SSR & Routing verification
    const React = (await import("react")).default;
    const { renderToString } = await import("react-dom/server");
    const { default: PopupManagement } = await import("./src/components/PopupManagement");
    const { PublicWebsitePopup } = await import("./src/components/PublicWebsitePopup");
    const { PromoPopupModalCard } = await import("./src/components/PromoPopupModalCard");
    const { DEFAULT_POPUP_DRAFT } = await import("./src/lib/popupConfig");

    const mgmtHtml = renderToString(React.createElement(PopupManagement, {}));
    assert(mgmtHtml.includes("Popup Management"), "PopupManagement SSR must render Popup Management heading");
    assert(mgmtHtml.includes("Create Popup"), "PopupManagement SSR must render Create Popup button");

    const cardHtml = renderToString(
      React.createElement(PromoPopupModalCard, {
        popup: {
          ...DEFAULT_POPUP_DRAFT,
          id: "ssr_preview",
          createdAt: nowCdIso,
          updatedAt: nowCdIso,
          version: 1,
        },
        isOpen: true,
        isPreview: true,
        onClose: () => {},
      })
    );
    assert(cardHtml.includes("Unlock Premium Android Apps"), "PromoPopupModalCard must render headline");
    assert(cardHtml.includes(DEFAULT_POPUP_DRAFT.buttonText), "PromoPopupModalCard must render CTA text");

    const pubCompHtml = renderToString(React.createElement(PublicWebsitePopup, { disabled: true }));
    assert.equal(pubCompHtml, "", "Disabled PublicWebsitePopup must render empty string");

    const adminPopupsRouteRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/admin/popups"),
      seoEnv
    );
    assert.equal(adminPopupsRouteRes.status, 200, "Worker SPA fallback must serve /admin/popups");

    const appSrc = fs.readFileSync(path.join(process.cwd(), "src", "App.tsx"), "utf8");
    assert(appSrc.includes("/admin/popups"), "App.tsx must register /admin/popups route");
    assert(appSrc.includes("<PublicWebsitePopup"), "App.tsx must mount PublicWebsitePopup");
  }
  console.log("  ✓ Website Popup Management schema, RBAC, XSS validation, lifecycle, schedule, ETag caching, and SSR verified.");

  // Test 26: Advanced Auto Review Generator & SQL Aggregation Verification
  console.log("\n[Test 26] Advanced Auto Review Generator & SQL Aggregation Verification:");
  {
    const { SCHEMA_VERSION, REQUIRED_TABLES } = await import("./d1SchemaInitializer");
    assert.equal(SCHEMA_VERSION, 18);
    assert(REQUIRED_TABLES.includes("reviewer_names"), "REQUIRED_TABLES must include reviewer_names");
    assert(REQUIRED_TABLES.includes("review_generation_jobs"), "REQUIRED_TABLES must include review_generation_jobs");

    for (const tbl of ["reviewer_names", "review_generation_jobs"]) {
      const exists: any = realSqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
        .get(tbl);
      assert(exists?.name === tbl, `${tbl} table must exist in D1/SQLite`);
    }

    const revCols = new Set(
      (realSqlite.prepare("PRAGMA table_info(reviews)").all() as any[]).map((c: any) => String(c.name))
    );
    for (const col of [
      "reviewer_name",
      "editorial_title",
      "review_type",
      "ai_generated",
      "status",
      "writing_style",
      "language",
      "comment_hash",
      "generation_job_id",
      "approved_at",
      "approved_by",
    ]) {
      assert(revCols.has(col), `reviews table must include column ${col}`);
    }

    const {
      generateUniqueDisplayNames,
      isReservedReviewerName,
      computeCommentFingerprint,
      buildEditorialBatchPrompt,
    } = await import("./src/lib/autoReviewConfig");
    const {
      parseAiDraftArray,
      handleAutoReviewApiRoute,
    } = await import("./src/lib/autoReviewService");
    const { createWorkerAutoReviewAdapter } = await import("./workerExtraRoutes");

    // 26a. Unique name generator & anti-impersonation
    const existingSet = new Set<string>(["admin", "administrator"]);
    const generatedNames = generateUniqueDisplayNames(25, existingSet);
    assert.equal(generatedNames.length, 25, "Must generate 25 unique display names");
    const uniqueLower = new Set(generatedNames.map((n) => n.toLowerCase()));
    assert.equal(uniqueLower.size, 25, "All generated reviewer display names must be unique");
    assert(isReservedReviewerName("Administrator"), "Administrator must be blocked as reserved");
    assert(isReservedReviewerName("Tonygists Admin"), "Tonygists Admin must be blocked as reserved");

    // 26b. Duplicate comment fingerprinting
    const h1 = computeCommentFingerprint("Great app metadata and clean interface!");
    const h2 = computeCommentFingerprint("  great   app metadata and clean interface!! ");
    assert.equal(h1, h2, "Normalized comment fingerprints must match to prevent duplicates");

    // 26c. Prompt anti-fabrication rules & JSON parsing
    const promptText = buildEditorialBatchPrompt({
      app: {
        id: "app_test_a",
        name: "Focus Note Pro",
        category: "Productivity",
        version: "2.4.0",
        apkFileSize: "18 MB",
        minAndroid: "Android 9.0",
        description: "Offline notes app with local backups.",
        keyFeatures: ["Local markdown", "Dark mode"],
      },
      count: 2,
      style: "Technical",
      language: "English",
      ratings: [4, 5],
      avoidComments: [],
    });
    assert(promptText.includes("Focus Note Pro"), "Prompt must include target app name");
    assert(!promptText.includes("18 MB"), "Prompt must NOT inject raw APK size metadata");

    const parsedDrafts = parseAiDraftArray(
      '```json\n[{"rating":4,"comment":"Focus Note Pro lists offline markdown storage and local backups for Android 9.0+."}]\n```',
      [4]
    );
    assert.equal(parsedDrafts.length, 1, "parseAiDraftArray must unwrap fenced JSON safely");
    assert.equal(parsedDrafts[0].rating, 4);

    // 26d. Auth & RBAC enforcement on /api/admin/reviews/overview and /api/admin/reviews/apps
    const unauthOverview = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/reviews/overview"),
      mfaEnv
    );
    assert.equal(unauthOverview.status, 401, "Unauthenticated access to /api/admin/reviews/overview must be 401");

    const unauthApps = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/reviews/apps?search=browser"),
      mfaEnv
    );
    assert.equal(unauthApps.status, 401, "Unauthenticated access to /api/admin/reviews/apps must be 401");

    // 26e. Zero-key built-in local engine + app search + deep review search + lifecycle using real D1 SQLite adapter
    realSqlite
      .prepare("INSERT OR REPLACE INTO apps (id, name, category, description, version, apk_file_size, reviews_count, average_rating) VALUES (?, ?, ?, ?, ?, ?, 0, 5.0)")
      .run("app_review_iso_browser", "TonyGists Browser Test", "Utilities and Tools", "Fast mobile web browser with clean tab handling.", "2.1.0", "14 MB");
    realSqlite
      .prepare("INSERT OR REPLACE INTO apps (id, name, category, description, version, apk_file_size, reviews_count, average_rating) VALUES (?, ?, ?, ?, ?, ?, 0, 5.0)")
      .run("app_review_iso_qr", "Tonygists QR Scanner Test", "Utilities and Tools", "Instant QR code scanner and barcode reader.", "1.4.0", "8 MB");
    realSqlite
      .prepare("INSERT OR REPLACE INTO apps (id, name, category, description, version, apk_file_size, reviews_count, average_rating) VALUES (?, ?, ?, ?, ?, ?, 0, 5.0)")
      .run("app_review_iso_call", "Tonygists Call Blocker Test", "Communication and Social", "Blocks spam calls and organizes caller rules.", "3.0.1", "11 MB");
    realSqlite
      .prepare("INSERT OR REPLACE INTO apps (id, name, category, description, version, apk_file_size, reviews_count, average_rating) VALUES (?, ?, ?, ?, ?, ?, 0, 5.0)")
      .run("app_review_iso_curr", "Tonygists Currency Converter Test", "Finance", "Converts multi-currency exchange values quickly.", "1.9.0", "9 MB");

    const baseAdapter = createWorkerAutoReviewAdapter(mfaEnv);
    const adminCaller = { uid: "rev_admin_test", email: "admin@tonygists.name.ng", role: "super_admin" };

    // Adapter with NO Gemini key & NO Workers AI binding
    const zeroKeyAdapter = {
      ...baseAdapter,
      getProviderStatus: () => ({
        configured: true,
        localEngineAvailable: true,
        geminiConfigured: false,
        workersAiConfigured: false,
        queueConfigured: false,
        turnstileConfigured: false,
        activeProviderLabel: "Built-in Editorial Engine (No API Key)",
        missingNotes: [],
      }),
    };

    // Search Application endpoint by name and by category
    const appSearchByName = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/apps",
      method: "GET",
      query: { search: "currency" },
      body: null,
      caller: adminCaller,
      adapter: zeroKeyAdapter,
    });
    assert.equal(appSearchByName?.status, 200);
    assert(appSearchByName?.body?.apps?.some((a: any) => a.id === "app_review_iso_curr"), "App search by name must return matching DB app");

    const appSearchByCat = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/apps",
      method: "GET",
      query: { search: "Communication and Social" },
      body: null,
      caller: adminCaller,
      adapter: zeroKeyAdapter,
    });
    assert.equal(appSearchByCat?.status, 200);
    assert(appSearchByCat?.body?.apps?.some((a: any) => a.id === "app_review_iso_call"), "App search by category must return matching DB app");

    // Generate 1, 5, 10, and custom (7) drafts WITHOUT Gemini or Workers AI
    for (const [appId, qty, expectedTerm] of [
      ["app_review_iso_browser", 1, "brows"],
      ["app_review_iso_qr", 5, "qr"],
      ["app_review_iso_call", 10, "call"],
      ["app_review_iso_curr", 7, "currenc"],
    ] as const) {
      const genRes = await handleAutoReviewApiRoute({
        path: "/api/admin/reviews/generate",
        method: "POST",
        query: {},
        body: { appId, count: qty, writingStyle: "Balanced", language: "English" },
        caller: adminCaller,
        adapter: zeroKeyAdapter,
      });
      assert.equal(genRes?.status, 200, `Zero-key generation of ${qty} drafts for ${appId} must return 200`);
      const created = genRes?.body?.drafts || [];
      assert.equal(created.length, qty, `Expected ${qty} persisted drafts for ${appId}, got ${created.length}`);
      assert.equal(genRes?.body?.provider, "local_engine", "Default generation must use built-in local engine");
      assert(
        created.every((r: any) => r.status === "draft" && r.aiGenerated === false && r.reviewType === "system_editorial"),
        "Built-in generator drafts must be honestly labeled system_editorial with aiGenerated=false"
      );
      const commentSet = new Set(created.map((r: any) => r.comment.toLowerCase()));
      assert.equal(commentSet.size, qty, `All ${qty} drafts for ${appId} must be unique`);
      const nameSet = new Set(created.map((r: any) => r.reviewerName.toLowerCase()));
      assert.equal(nameSet.size, qty, `All ${qty} display names for ${appId} must be unique`);
      assert(
        created.every((r: any) => r.comment.toLowerCase().includes(expectedTerm)),
        `Drafts for ${appId} must contain app-specific domain wording (${expectedTerm})`
      );
    }

    // Grab one generated draft for browser app and verify regenerate-name, publish, counts, and deep search
    const browserDraftsRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews",
      method: "GET",
      query: { appId: "app_review_iso_browser", status: "draft" },
      body: null,
      caller: adminCaller,
      adapter: zeroKeyAdapter,
    });
    const browserDraft = browserDraftsRes?.body?.reviews?.[0];
    assert(browserDraft?.id, "Browser draft must exist in DB");
    const oldName = browserDraft.reviewerName;

    // Regenerate display name
    const regenNameRes = await handleAutoReviewApiRoute({
      path: `/api/admin/reviews/${browserDraft.id}/regenerate-name`,
      method: "POST",
      query: {},
      body: {},
      caller: adminCaller,
      adapter: zeroKeyAdapter,
    });
    assert.equal(regenNameRes?.status, 200);
    assert(regenNameRes?.body?.displayName && regenNameRes.body.displayName !== oldName, "Regenerated display name must be fresh & unique");
    const updatedName = regenNameRes.body.displayName;

    // Drafts must NOT count in public published totals
    const statsBeforePublish = await baseAdapter.getAppReviewStats("app_review_iso_browser");
    assert.equal(statsBeforePublish.totalPublished, 0, "Drafts must not inflate published count");
    assert.equal(statsBeforePublish.totalDrafts, 1, "Draft count must be 1");

    // Publish browser draft
    const publishRes = await handleAutoReviewApiRoute({
      path: `/api/admin/reviews/${browserDraft.id}`,
      method: "PATCH",
      query: {},
      body: { status: "published" },
      caller: adminCaller,
      adapter: zeroKeyAdapter,
    });
    assert.equal(publishRes?.status, 200);

    const statsAfterPublish = await baseAdapter.getAppReviewStats("app_review_iso_browser");
    assert.equal(statsAfterPublish.totalPublished, 1, "Published count must be 1");
    assert.equal(statsAfterPublish.totalSystemEditorial, 1, "System editorial count must be 1");
    assert.equal(statsAfterPublish.totalAiEditorial, 0, "AI editorial count must remain 0 for local engine drafts");

    // Deep SQL review search: by app name, reviewer name, review ID, and date
    const todayIso = new Date().toISOString().slice(0, 10);
    const searchByAppName = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews",
      method: "GET",
      query: { search: "Currency Converter Test", reviewType: "system_editorial", date: todayIso },
      body: null,
      caller: adminCaller,
      adapter: zeroKeyAdapter,
    });
    assert.equal(searchByAppName?.body?.total, 7, "Review search by app name + date + type must find all 7 currency drafts");

    const searchByReviewer = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews",
      method: "GET",
      query: { search: updatedName },
      body: null,
      caller: adminCaller,
      adapter: zeroKeyAdapter,
    });
    assert(searchByReviewer?.body?.total >= 1, "Review search by regenerated display name must match");

    const searchById = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews",
      method: "GET",
      query: { search: browserDraft.id },
      body: null,
      caller: adminCaller,
      adapter: zeroKeyAdapter,
    });
    assert.equal(searchById?.body?.total, 1, "Review search by review ID must return exact draft");

    // Fallback when optional external AI provider is selected but throws an error
    const failingExternalAdapter = {
      ...baseAdapter,
      getSettings: async () => ({
        ...(await baseAdapter.getSettings()),
        preferredProvider: "gemini" as const,
      }),
      getProviderStatus: () => ({
        configured: true,
        localEngineAvailable: true,
        geminiConfigured: true,
        workersAiConfigured: false,
        queueConfigured: false,
        turnstileConfigured: false,
        activeProviderLabel: "Built-in Editorial Engine (No API Key)",
        missingNotes: [],
      }),
      generateWithAi: async () => {
        throw new Error("Simulated Gemini outage");
      },
    };
    const fallbackRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/generate",
      method: "POST",
      query: {},
      body: { appId: "app_review_iso_browser", count: 1, writingStyle: "Short", language: "English" },
      caller: adminCaller,
      adapter: failingExternalAdapter,
    });
    assert.equal(fallbackRes?.status, 200, "External AI error must gracefully fall back to built-in local engine");
    assert.equal(fallbackRes?.body?.provider, "local_engine", "Fallback must run local_engine");

    // Bulk generation using built-in engine with countPerApp
    const bulkRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/bulk-generate",
      method: "POST",
      query: {},
      body: { appIds: ["app_review_iso_browser", "app_review_iso_qr"], countPerApp: 2, writingStyle: "Short", language: "English" },
      caller: adminCaller,
      adapter: zeroKeyAdapter,
    });
    assert.equal(bulkRes?.status, 200);
    assert.equal(bulkRes?.body?.job?.appsProcessed, 2, "Bulk job must process both apps");
    assert.equal(bulkRes?.body?.job?.generatedCount, 4, "Bulk job must generate 2 drafts per app");

    // Clean up test rows
    realSqlite.prepare("DELETE FROM reviews WHERE app_id IN ('app_review_iso_browser', 'app_review_iso_qr', 'app_review_iso_call', 'app_review_iso_curr')").run();
    realSqlite.prepare("DELETE FROM reviewer_names WHERE app_id IN ('app_review_iso_browser', 'app_review_iso_qr', 'app_review_iso_call', 'app_review_iso_curr')").run();
    realSqlite.prepare("DELETE FROM review_generation_jobs").run();
    realSqlite.prepare("DELETE FROM apps WHERE id IN ('app_review_iso_browser', 'app_review_iso_qr', 'app_review_iso_call', 'app_review_iso_curr')").run();
  }
  console.log("  ✓ Auto Review Generator zero-key local engine, app search, deep review search, unique names, regenerate-name, fallback, SQL aggregation & bulk jobs verified.");

  // 27. Bulk Delete & Automatic Database Synchronization
  console.log("[Test 27] Bulk Review Delete RBAC, Partial Failures, Exact-ID Deletion & Store Sync");
  {
    const { createWorkerAutoReviewAdapter } = await import("./workerExtraRoutes");
    const { handleAutoReviewApiRoute } = await import("./src/lib/autoReviewService");
    const nowIso = new Date().toISOString();
    realSqlite.prepare("DELETE FROM reviews WHERE app_id IN ('app_bulk_del_a', 'app_bulk_del_b')").run();
    realSqlite.prepare("DELETE FROM apps WHERE id IN ('app_bulk_del_a', 'app_bulk_del_b')").run();
    realSqlite.prepare(`INSERT INTO apps (id, name, package_name, category, version, description, average_rating, reviews_count, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run("app_bulk_del_a", "Bulk Delete App A", "com.tonygists.bulka", "Utilities", "1.0", "App A", 5.0, 0, "published");
    realSqlite.prepare(`INSERT INTO apps (id, name, package_name, category, version, description, average_rating, reviews_count, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run("app_bulk_del_b", "Bulk Delete App B", "com.tonygists.bulkb", "Utilities", "1.0", "App B", 5.0, 0, "published");

    const insertRev = (id: string, appId: string, rating: number, comment: string) => {
      realSqlite.prepare(`INSERT INTO reviews (id, app_id, user_id, user_name, reviewer_name, user_email, rating, comment, status, review_type, ai_generated, is_editorial, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published', 'customer', 0, 0, ?, ?)`)
        .run(id, appId, `u_${id}`, `User ${id}`, `User ${id}`, `${id}@test.com`, rating, comment, nowIso, nowIso);
    };
    insertRev("rev_bd_1", "app_bulk_del_a", 5, "Great app A review one");
    insertRev("rev_bd_2", "app_bulk_del_a", 4, "Good app A review two");
    insertRev("rev_bd_3", "app_bulk_del_a", 2, "Keep this app A review three");
    insertRev("rev_bd_4", "app_bulk_del_b", 5, "App B review stays untouched");

    const bdAdapter = createWorkerAutoReviewAdapter(liveEnv as any);
    await bdAdapter.syncAppAggregates("app_bulk_del_a");
    await bdAdapter.syncAppAggregates("app_bulk_del_b");

    // 1. Unauthenticated blocked (401)
    const unauthBulkRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/bulk-delete",
      method: "POST",
      query: {},
      body: { ids: ["rev_bd_1"] },
      caller: null as any,
      adapter: bdAdapter,
    });
    assert.equal(unauthBulkRes?.status, 401, "Unauthenticated bulk-delete must return 401");

    // 2. Ordinary visitor blocked (403)
    const visitorBulkRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/bulk-delete",
      method: "POST",
      query: {},
      body: { ids: ["rev_bd_1"] },
      caller: { uid: "u_visitor", email: "visitor@test.com", role: "user", permissions: {} },
      adapter: bdAdapter,
    });
    assert.equal(visitorBulkRes?.status, 403, "Ordinary visitor bulk-delete must return 403");

    const adminCaller = {
      uid: "user_super_owner",
      email: "owner@tonygists.name.ng",
      role: "super_admin",
      permissions: { "reviews.moderate": true },
    };

    // 3. Empty IDs rejected (400)
    const emptyRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/bulk-delete",
      method: "POST",
      query: {},
      body: { ids: [] },
      caller: adminCaller,
      adapter: bdAdapter,
    });
    assert.equal(emptyRes?.status, 400, "Empty IDs bulk-delete must return 400");

    // 4. Non-existent IDs return 404 (do not falsely report deleted)
    const missingRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/bulk-delete",
      method: "POST",
      query: {},
      body: { ids: ["rev_does_not_exist"] },
      caller: adminCaller,
      adapter: bdAdapter,
    });
    assert.equal(missingRes?.status, 404, "Missing-only bulk-delete must return 404");
    assert.equal(missingRes?.body?.success, false);
    assert.equal(missingRes?.body?.deletedCount, 0);

    // 5. Cross-app DELETE mismatch rejected on Worker route (leaves rev_bd_4 intact)
    const mismatchRes = await worker.fetch(
      new Request("https://tonygists.test/api/apps/app_bulk_del_a/reviews/rev_bd_4", {
        method: "DELETE",
        headers: { Authorization: "Bearer user_super_owner" },
      }),
      liveEnv
    );
    assert.equal(mismatchRes.status, 404, "Deleting review with wrong appId must return 404");
    assert(realSqlite.prepare("SELECT id FROM reviews WHERE id = 'rev_bd_4'").get(), "App B review must remain intact after mismatched appId delete");

    // 6. Partial failure simulation: rev_bd_1 deletes, rev_bd_2 throws DB error
    const partialAdapter = {
      ...bdAdapter,
      deleteReview: async (id: string) => {
        if (id === "rev_bd_2") throw new Error("Simulated D1 write lock");
        return bdAdapter.deleteReview(id);
      },
    };
    const partialRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/bulk-delete",
      method: "POST",
      query: {},
      body: { ids: ["rev_bd_1", "rev_bd_2"] },
      caller: adminCaller,
      adapter: partialAdapter,
    });
    assert.equal(partialRes?.status, 200);
    assert.equal(partialRes?.body?.partial, true, "Partial delete must flag partial: true");
    assert.deepEqual(partialRes?.body?.deletedIds, ["rev_bd_1"]);
    assert.equal(partialRes?.body?.failedItems?.length, 1);
    assert.equal(partialRes?.body?.failedItems?.[0]?.id, "rev_bd_2");
    assert(!realSqlite.prepare("SELECT id FROM reviews WHERE id = 'rev_bd_1'").get(), "Deleted review must be permanently removed from DB");
    assert(realSqlite.prepare("SELECT id FROM reviews WHERE id = 'rev_bd_2'").get(), "Failed review must remain in DB");

    // 7. Full failure returns HTTP 500
    const failAllAdapter = {
      ...bdAdapter,
      deleteReview: async () => { throw new Error("Database offline"); },
    };
    const failAllRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/bulk-delete",
      method: "POST",
      query: {},
      body: { ids: ["rev_bd_2"] },
      caller: adminCaller,
      adapter: failAllAdapter,
    });
    assert.equal(failAllRes?.status, 500, "Total delete failure must return 500");
    assert.equal(failAllRes?.body?.success, false);

    // 8. Retry rev_bd_2 via bulk-action delete -> succeeds & syncs public API + app stats
    const okRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/bulk-action",
      method: "POST",
      query: {},
      body: { ids: ["rev_bd_2"], action: "delete" },
      caller: adminCaller,
      adapter: bdAdapter,
    });
    assert.equal(okRes?.status, 200);
    assert.equal(okRes?.body?.deletedCount, 1);

    // Verify public GET /api/apps/app_bulk_del_a/reviews reflects ONLY rev_bd_3 (rating 2, count 1)
    const pubListRes = await worker.fetch(
      new Request("https://tonygists.test/api/apps/app_bulk_del_a/reviews"),
      liveEnv
    );
    assert.equal(pubListRes.status, 200);
    const pubListJson: any = await pubListRes.json();
    assert.equal(pubListJson.reviews?.length, 1, "Public store must only show remaining review");
    assert.equal(pubListJson.reviews?.[0]?.id, "rev_bd_3");
    assert.equal(pubListJson.stats?.reviewsCount, 1, "Stats count must sync immediately");
    assert.equal(pubListJson.stats?.averageRating, 2, "Average rating must sync immediately");

    // Verify apps table synced & app B untouched
    const appARow: any = realSqlite.prepare("SELECT reviews_count, average_rating FROM apps WHERE id = 'app_bulk_del_a'").get();
    assert.equal(appARow.reviews_count, 1);
    assert.equal(appARow.average_rating, 2);
    const appBRow: any = realSqlite.prepare("SELECT reviews_count FROM apps WHERE id = 'app_bulk_del_b'").get();
    assert.equal(appBRow.reviews_count, 1, "Unrelated app review count must stay untouched");

    // Clean up Test 27 rows
    realSqlite.prepare("DELETE FROM reviews WHERE app_id IN ('app_bulk_del_a', 'app_bulk_del_b')").run();
    realSqlite.prepare("DELETE FROM apps WHERE id IN ('app_bulk_del_a', 'app_bulk_del_b')").run();
  }
  console.log("  ✓ Bulk review delete RBAC, exact-ID deletion, partial/total failures, cross-app guard & store sync verified.");

  // 28. Category-Based Bulk Delete & Delete All Reviews by App
  console.log("[Test 28] App-Category Scoped Bulk Delete, Delete-By-App Isolation, Counts & Audit Log");
  {
    const { createWorkerAutoReviewAdapter } = await import("./workerExtraRoutes");
    const { handleAutoReviewApiRoute } = await import("./src/lib/autoReviewService");
    const nowIso = new Date().toISOString();
    realSqlite.prepare("DELETE FROM reviews WHERE app_id IN ('app_cat_loc_tracker', 'app_cat_call_blocker')").run();
    realSqlite.prepare("DELETE FROM apps WHERE id IN ('app_cat_loc_tracker', 'app_cat_call_blocker')").run();
    realSqlite.prepare(`INSERT INTO apps (id, name, package_name, category, version, description, average_rating, reviews_count, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run("app_cat_loc_tracker", "Location Tracker", "com.tonygists.loctracker", "Utilities and Tools", "1.0", "Tracks device location", 5.0, 0, "published");
    realSqlite.prepare(`INSERT INTO apps (id, name, package_name, category, version, description, average_rating, reviews_count, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run("app_cat_call_blocker", "Tonygists Call Blocker", "com.tonygists.callblocker", "Communication and Social", "2.1", "Blocks unwanted spam calls", 5.0, 0, "published");

    const addRev = (id: string, appId: string, rating: number, comment: string) => {
      realSqlite.prepare(`INSERT INTO reviews (id, app_id, user_id, user_name, reviewer_name, user_email, rating, comment, status, review_type, ai_generated, is_editorial, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published', 'customer', 0, 0, ?, ?)`)
        .run(id, appId, `u_${id}`, `Tester ${id}`, `Tester ${id}`, `${id}@test.com`, rating, comment, nowIso, nowIso);
    };
    addRev("rev_loc_1", "app_cat_loc_tracker", 5, "Location tracker review 1");
    addRev("rev_loc_2", "app_cat_loc_tracker", 4, "Location tracker review 2");
    addRev("rev_loc_3", "app_cat_loc_tracker", 3, "Location tracker review 3");
    addRev("rev_call_1", "app_cat_call_blocker", 5, "Call blocker review 1 stays safe");
    addRev("rev_call_2", "app_cat_call_blocker", 4, "Call blocker review 2 stays safe");

    const auditEntries: Array<{ actorId: string; actorEmail: string; action: string; details: string }> = [];
    const baseCatAdapter = createWorkerAutoReviewAdapter(liveEnv as any);
    const catAdapter = {
      ...baseCatAdapter,
      logAudit: async (entry: { actorId: string; actorEmail: string; action: string; details: string }) => {
        auditEntries.push(entry);
      },
    };
    await catAdapter.syncAppAggregates("app_cat_loc_tracker");
    await catAdapter.syncAppAggregates("app_cat_call_blocker");

    const adminCaller = {
      uid: "user_super_owner",
      email: "owner@tonygists.name.ng",
      role: "super_admin",
      permissions: { "reviews.moderate": true },
    };

    // 1. Unauthenticated & non-admin blocked
    const unauthDelAll = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/delete-by-app",
      method: "POST",
      query: {},
      body: { appId: "app_cat_loc_tracker" },
      caller: null as any,
      adapter: catAdapter,
    });
    assert.equal(unauthDelAll?.status, 401);

    const visitorDelAll = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/delete-by-app",
      method: "POST",
      query: {},
      body: { appId: "app_cat_loc_tracker" },
      caller: { uid: "u_vis", email: "vis@test.com", role: "user", permissions: {} },
      adapter: catAdapter,
    });
    assert.equal(visitorDelAll?.status, 403);

    // 2. Reject "all" appId so entire store cannot be wiped
    const allRejected = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/delete-by-app",
      method: "POST",
      query: {},
      body: { appId: "all" },
      caller: adminCaller,
      adapter: catAdapter,
    });
    assert.equal(allRejected?.status, 400, "delete-by-app must reject 'all'");

    // 3. Cross-app scope protection on bulk-delete: rev_call_1 must NOT be deleted when scoped to Location Tracker
    const crossScopeRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/bulk-delete",
      method: "POST",
      query: {},
      body: { ids: ["rev_loc_1", "rev_call_1"], appId: "app_cat_loc_tracker" },
      caller: adminCaller,
      adapter: catAdapter,
    });
    assert.equal(crossScopeRes?.status, 200);
    assert.equal(crossScopeRes?.body?.partial, true);
    assert.deepEqual(crossScopeRes?.body?.deletedIds, ["rev_loc_1"]);
    assert.equal(crossScopeRes?.body?.failedItems?.length, 1);
    assert.equal(crossScopeRes?.body?.failedItems?.[0]?.id, "rev_call_1");
    assert(realSqlite.prepare("SELECT id FROM reviews WHERE id = 'rev_call_1'").get(), "Call Blocker review must never be deleted when scoped to Location Tracker");
    assert(!realSqlite.prepare("SELECT id FROM reviews WHERE id = 'rev_loc_1'").get(), "Scoped Location Tracker review must be deleted");

    // 4. Delete ALL remaining reviews in Location Tracker category
    const delAllRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/delete-by-app",
      method: "POST",
      query: {},
      body: { appId: "app_cat_loc_tracker" },
      caller: adminCaller,
      adapter: catAdapter,
    });
    assert.equal(delAllRes?.status, 200);
    assert.equal(delAllRes?.body?.deletedCount, 2, "Must delete remaining 2 Location Tracker reviews");
    assert.equal(delAllRes?.body?.appName, "Location Tracker");
    assert.equal(
      (realSqlite.prepare("SELECT COUNT(*) as c FROM reviews WHERE app_id = 'app_cat_loc_tracker'").get() as any).c,
      0,
      "Zero reviews should remain for Location Tracker"
    );
    assert.equal(
      (realSqlite.prepare("SELECT COUNT(*) as c FROM reviews WHERE app_id = 'app_cat_call_blocker'").get() as any).c,
      2,
      "Both Call Blocker reviews must remain untouched"
    );

    // 5. Audit log recorded with app name & deleted count
    assert(
      auditEntries.some((e) => e.action === "reviews.delete_by_app" && e.details.includes("Location Tracker") && e.details.includes("2 review(s)")),
      "Audit log must record reviews.delete_by_app with app name and count"
    );

    // 6. Dynamic GET /api/admin/reviews/apps reflects live reviewCount per app
    const appsListRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/apps",
      method: "GET",
      query: { limit: "100" },
      body: null,
      caller: adminCaller,
      adapter: catAdapter,
    });
    assert.equal(appsListRes?.status, 200);
    const locEntry = appsListRes?.body?.apps?.find((a: any) => a.id === "app_cat_loc_tracker");
    const callEntry = appsListRes?.body?.apps?.find((a: any) => a.id === "app_cat_call_blocker");
    assert.equal(locEntry?.reviewCount, 0, "Location Tracker live reviewCount must be 0");
    assert.equal(callEntry?.reviewCount, 2, "Call Blocker live reviewCount must be 2");

    // 7. Retrying delete-by-app on now-empty Location Tracker returns 404
    const retryEmptyRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/delete-by-app",
      method: "POST",
      query: {},
      body: { appId: "app_cat_loc_tracker" },
      caller: adminCaller,
      adapter: catAdapter,
    });
    assert.equal(retryEmptyRes?.status, 404);

    // Clean up Test 28 rows
    realSqlite.prepare("DELETE FROM reviews WHERE app_id IN ('app_cat_loc_tracker', 'app_cat_call_blocker')").run();
    realSqlite.prepare("DELETE FROM apps WHERE id IN ('app_cat_loc_tracker', 'app_cat_call_blocker')").run();
  }
  console.log("  ✓ App-category scoped bulk delete, delete-by-app isolation, live counts & audit log verified.");

  // ------------------------------------------------------------------
  // Test 29: Global Removal of Robotic/Metadata Review Write-Ups & Natural Sample Review Engine
  // ------------------------------------------------------------------
  console.log("\nTest 29: Robotic/Metadata Review Removal, Cleanup Migration & Natural Sample Generator...");
  {
    const { generateLocalEditorialDrafts } = await import("./src/lib/localReviewEngine");
    const { isRoboticMetadataReview } = await import("./src/lib/autoReviewConfig");
    const { createWorkerAutoReviewAdapter } = await import("./workerExtraRoutes");
    const { handleAutoReviewApiRoute, formatReviewRow } = await import("./src/lib/autoReviewService");

    // 1. Verify generator produces short, simple, everyday English with zero robotic/metadata phrases across apps
    const testApps = [
      { id: "t29_cb", name: "Tonygists Call Blocker", category: "Communication", description: "Blocks unwanted spam calls and unknown numbers" },
      { id: "t29_lt", name: "Location Tracker", category: "Utilities", description: "Simple GPS location tracker" },
      { id: "t29_new", name: "Brand New Helper App", category: "Tools", description: "Everyday utility" },
    ];
    const forbiddenRegex = /looking closely at the listing|structured around|developer notes summarize|distribution records list|positions itself as|based on the app listing|marketplace profile|declared apk footprint|metadata review|category note:|package details show|allowlist configuration/i;

    for (const testApp of testApps) {
      const drafts = generateLocalEditorialDrafts({
        app: testApp,
        count: 15,
        style: "Balanced",
        language: "English",
        ratings: [5, 5, 4, 4, 3, 5, 4, 4, 5, 3, 2, 4, 5, 4, 5],
      });
      assert.ok(drafts.length >= 12, `Expected rich unique natural drafts for ${testApp.name}, got ${drafts.length}`);
      const seen = new Set<string>();
      for (const d of drafts) {
        assert.equal(forbiddenRegex.test(d.comment), false, `Robotic phrase leaked for ${testApp.name}: ${d.comment}`);
        assert.equal(isRoboticMetadataReview(d.comment, { reviewType: "system_editorial", aiGenerated: 0 }), false, `Flagged natural sample as robotic: ${d.comment}`);
        assert.ok(d.comment.length <= 260, `Draft too long/essay-like for ${testApp.name}: ${d.comment}`);
        assert.equal(seen.has(d.comment), false, `Duplicate generated draft for ${testApp.name}`);
        seen.add(d.comment);
      }
    }

    // 2. Seed old robotic reviews + genuine customer reviews across Call Blocker, Location Tracker & New App
    const nowIso = new Date().toISOString();
    const insApp = realSqlite.prepare(
      "INSERT OR REPLACE INTO apps (id, name, category, developer, reviews_count, average_rating) VALUES (?, ?, ?, ?, ?, ?)"
    );
    insApp.run("t29_cb", "Tonygists Call Blocker", "Communication", "Tonygists", 4, 4.5);
    insApp.run("t29_lt", "Location Tracker", "Utilities", "Tonygists", 3, 4.3);
    insApp.run("t29_new", "Brand New Helper App", "Tools", "Tonygists", 1, 4.0);

    const insRev = realSqlite.prepare(`
      INSERT INTO reviews (
        id, app_id, user_id, user_name, reviewer_name, user_email, rating, comment,
        helpful_count, is_editorial, editorial_title, review_type, ai_generated, status,
        writing_style, language, comment_hash, generation_job_id, approved_at, approved_by,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'published', '', 'English', '', '', ?, 'admin', ?, ?)
    `);

    const roboticSamples: Array<[string, string, string, string, number]> = [
      ["t29_rob_1", "t29_cb", "Structured around call management and blocking, Tonygists Call Blocker delivers a concise marketplace profile under Tonygists. Package details show listed at version 2.1. [Metadata Review #680]", "system_editorial", 0],
      ["t29_rob_2", "t29_cb", "Looking closely at the listing metadata, Tonygists Call Blocker positions itself neatly around call filtering.", "ai_editorial", 1],
      ["t29_rob_3", "t29_cb", "Developer notes summarize the package around advanced spam blocking. [Category Note: Communication and Social]", "system_editorial", 0],
      ["t29_rob_4", "t29_lt", "Distribution records list Location Tracker under Tonygists as a free APK download at v1.0.", "system_editorial", 0],
      ["t29_rob_5", "t29_lt", "The application positions itself as a lightweight GPS tool. Based on the app listing information, it targets Android 8.0+.", "system_editorial", 0],
      ["t29_rob_6", "t29_new", "From the published catalog specifications, Brand New Helper App offers a direct entry point.", "system_editorial", 0],
    ];
    for (const [id, appId, comment, rType, aiFlag] of roboticSamples) {
      insRev.run(id, appId, "system", "Legacy Author", "Legacy Author", "", 4, comment, 1, "System-Generated Editorial", rType, aiFlag, nowIso, nowIso, nowIso);
    }

    const genuineCbComment = "Very good app. It blocks unwanted spam calls and keeps my phone quiet.";
    const genuineLtComment = "Nice app, very easy to check locations with my family.";
    insRev.run("t29_real_cb", "t29_cb", "u_real_1", "Ada O.", "Ada O.", "ada@example.com", 5, genuineCbComment, 0, "", "customer", 0, nowIso, nowIso, nowIso);
    insRev.run("t29_real_lt", "t29_lt", "u_real_2", "Chidi N.", "Chidi N.", "chidi@example.com", 5, genuineLtComment, 0, "", "customer", 0, nowIso, nowIso, nowIso);

    const adapter29 = createWorkerAutoReviewAdapter({ DB: liveD1 } as any);
    const adminCaller29 = { uid: "admin_29", email: "admin@tonygists.name.ng", role: "super_admin" };
    const normalUser29 = { uid: "user_29", email: "reader@example.com", role: "user" };

    // 3. Verify RBAC on cleanup endpoint
    const unauthCleanup = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/cleanup-robotic",
      method: "POST",
      query: {},
      body: {},
      caller: null,
      adapter: adapter29,
    });
    assert.equal(unauthCleanup?.status, 401);

    const forbCleanup = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/cleanup-robotic",
      method: "POST",
      query: {},
      body: {},
      caller: normalUser29,
      adapter: adapter29,
    });
    assert.equal(forbCleanup?.status, 403);

    // 4. Dry-run finds all 6 published robotic reviews without mutating DB
    const dryRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/cleanup-robotic",
      method: "POST",
      query: {},
      body: { dryRun: true },
      caller: adminCaller29,
      adapter: adapter29,
    });
    assert.equal(dryRes?.status, 200);
    assert.equal(dryRes?.body.matchedPublishedCount, 6);
    assert.equal(dryRes?.body.quarantinedCount, 0);
    assert.equal(dryRes?.body.preservedCustomerCount, 2);

    // 5. Real cleanup moves all 6 robotic reviews to 'draft' & keeps genuine customer reviews untouched
    const cleanRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/cleanup-robotic",
      method: "POST",
      query: {},
      body: {},
      caller: adminCaller29,
      adapter: adapter29,
    });
    assert.equal(cleanRes?.status, 200);
    assert.equal(cleanRes?.body.quarantinedCount, 6);
    assert.equal(cleanRes?.body.preservedCustomerCount, 2);
    assert.equal(cleanRes?.body.affectedAppIds.length, 3);

    for (const [id] of roboticSamples) {
      const row: any = realSqlite.prepare("SELECT status, editorial_title FROM reviews WHERE id = ?").get(id);
      assert.equal(row.status, "draft", `Expected robotic review ${id} to be moved to draft`);
      assert.equal(row.editorial_title, "Sample Review", `Expected legacy boilerplate title cleared on ${id}`);
    }

    const realCbRow: any = realSqlite.prepare("SELECT status, comment, user_name, rating FROM reviews WHERE id = 't29_real_cb'").get();
    assert.equal(realCbRow.status, "published");
    assert.equal(realCbRow.comment, genuineCbComment);
    assert.equal(realCbRow.user_name, "Ada O.");
    assert.equal(realCbRow.rating, 5);

    const realLtRow: any = realSqlite.prepare("SELECT status, comment, user_name, rating FROM reviews WHERE id = 't29_real_lt'").get();
    assert.equal(realLtRow.status, "published");
    assert.equal(realLtRow.comment, genuineLtComment);

    // 6. Verify app aggregates updated accurately
    const cbApp: any = realSqlite.prepare("SELECT reviews_count, average_rating FROM apps WHERE id = 't29_cb'").get();
    assert.equal(cbApp.reviews_count, 1);
    assert.equal(cbApp.average_rating, 5);
    const ltApp: any = realSqlite.prepare("SELECT reviews_count, average_rating FROM apps WHERE id = 't29_lt'").get();
    assert.equal(ltApp.reviews_count, 1);
    assert.equal(ltApp.average_rating, 5);
    const newApp: any = realSqlite.prepare("SELECT reviews_count FROM apps WHERE id = 't29_new'").get();
    assert.equal(newApp.reviews_count, 0);

    // 7. Verify formatReviewRow marks robotic drafts honestly & labels sample reviews as Sample Review
    const formattedRob = formatReviewRow(realSqlite.prepare("SELECT * FROM reviews WHERE id = 't29_rob_1'").get() as any);
    assert.equal(formattedRob.isRoboticLegacy, true);
    assert.equal(formattedRob.editorialTitle, "Sample Review");

    // 8. Verify generated review via API produces clean natural sample draft labeled Sample Review
    const genRes = await handleAutoReviewApiRoute({
      path: "/api/admin/reviews/generate",
      method: "POST",
      query: {},
      body: { appId: "t29_lt", count: 3, writingStyle: "Short", language: "English" },
      caller: adminCaller29,
      adapter: adapter29,
    });
    assert.equal(genRes?.status, 200);
    assert.equal(genRes?.body?.job?.generatedCount, 3);
    assert.equal((genRes?.body.drafts || []).length, 3);
    for (const r of genRes?.body.drafts || []) {
      assert.equal(r.status, "draft");
      assert.equal(r.editorialTitle, "Sample Review");
      assert.equal(r.isRoboticLegacy, false);
      assert.equal(forbiddenRegex.test(r.comment), false, `Generated API draft had robotic phrase: ${r.comment}`);
    }

    // 9. Verify public Worker GET /api/apps/:id/reviews returns ONLY genuine customer reviews (no drafts, no robotic write-ups)
    const pubCbRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/apps/t29_cb/reviews", { method: "GET" }),
      mfaEnv
    );
    assert.equal(pubCbRes.status, 200);
    const pubCbJson: any = await pubCbRes.json();
    assert.equal(pubCbJson.reviews.length, 1);
    assert.equal(pubCbJson.reviews[0].comment, genuineCbComment);

    const pubLtRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/apps/t29_lt/reviews", { method: "GET" }),
      mfaEnv
    );
    assert.equal(pubLtRes.status, 200);
    const pubLtJson: any = await pubLtRes.json();
    assert.equal(pubLtJson.reviews.length, 1);
    assert.equal(pubLtJson.reviews[0].comment, genuineLtComment);

    // Clean up Test 29 rows
    realSqlite.prepare("DELETE FROM reviews WHERE app_id IN ('t29_cb', 't29_lt', 't29_new')").run();
    realSqlite.prepare("DELETE FROM reviewer_names WHERE app_id IN ('t29_cb', 't29_lt', 't29_new')").run();
    realSqlite.prepare("DELETE FROM review_generation_jobs WHERE target_app_ids LIKE '%t29_lt%'").run();
    realSqlite.prepare("DELETE FROM apps WHERE id IN ('t29_cb', 't29_lt', 't29_new')").run();
  }
  console.log("  ✓ Global robotic/metadata review cleanup, natural sample generator, RBAC & customer preservation verified.");

  // Test 30: Download Monitoring, Email Alerts, RBAC/CSV Security & HTML Ad Sandboxing
  console.log("\n[Test 30] Download Monitoring, Email Alerts & Sandboxed HTML Ads Verification:");
  {
    const {
      DEFAULT_DOWNLOAD_ALERT_RECIPIENT,
      DOWNLOAD_ALERT_SUBJECT,
      extractTrustedRequestMetadata,
      formatDownloadAlertEmail,
      escapeCsvCell,
      maskIpAddress,
    } = await import("./src/lib/downloadTracking");
    const {
      normalizeAdPlacement,
      isAdActiveForVisitor,
      sanitizeStaticAdHtml,
      buildSandboxedAdSrcDoc,
    } = await import("./src/lib/htmlAdSecurity");

    assert.equal(DEFAULT_DOWNLOAD_ALERT_RECIPIENT, "tonygiststv@tonygistsmail.name.ng");
    assert.equal(DOWNLOAD_ALERT_SUBJECT, "Tonygists App Store – New App Download Activity");

    // 30a. Ensure trusted CF headers override spoofed client IP headers and parse Android & iPhone honestly
    const spoofCheck = extractTrustedRequestMetadata({
      headers: {
        "x-client-ip": "9.9.9.9",
        "x-originating-ip": "8.8.8.8",
        "cf-connecting-ip": "102.89.45.12",
        "cf-ipcountry": "NG",
        "cf-region": "Lagos",
        "cf-ipcity": "Ikeja",
        "referer": "https://appstore.tonygists.name.ng/app/tonygists-call-blocker",
        "user-agent": "Mozilla/5.0 (Linux; Android 14; TECNO CK6 Build/UP1A.231005.007) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
      },
      socketRemoteAddress: "127.0.0.1",
    });
    assert.equal(spoofCheck.ipAddress, "102.89.45.12", "Must use trusted CF-Connecting-IP rather than spoofed X-Client-IP");
    assert.equal(spoofCheck.countryCode, "NG");
    assert.equal(spoofCheck.country, "Nigeria");
    assert.equal(spoofCheck.region, "Lagos");
    assert.equal(spoofCheck.city, "Ikeja");
    assert.equal(spoofCheck.device.deviceType, "Android");
    assert.equal(spoofCheck.device.deviceBrand, "TECNO");
    assert.equal(spoofCheck.device.os, "Android");
    assert.equal(spoofCheck.device.osVersion, "14");
    assert.equal(spoofCheck.device.browser, "Chrome");

    // 30b. Email alert template formatting + CSV formula-injection neutralization + IP masking
    const sampleEmail = formatDownloadAlertEmail({
      id: "dl_act_test_01",
      appId: "tonygists-call-blocker",
      appName: "Tonygists Call Blocker",
      appCategory: "Security and Privacy",
      visitorType: "guest",
      ipAddress: "102.89.45.12",
      countryCode: "NG",
      country: "Nigeria",
      region: "Lagos",
      city: "Ikeja",
      deviceType: "Android",
      deviceBrand: "TECNO",
      deviceModel: "TECNO CK6",
      os: "Android",
      osVersion: "14",
      browser: "Chrome",
      browserVersion: "126.0.0.0",
      userAgent: "Mozilla/5.0",
      referrer: "https://appstore.tonygists.name.ng/",
      downloadType: "internal_r2",
      status: "clicked",
      eventStage: "clicked",
      activityDate: "29 Dec 2026",
      activityTime: "10:15:00 AM WAT",
      createdAt: new Date().toISOString(),
    });
    assert.equal(sampleEmail.subject, "Tonygists App Store – New App Download Activity");
    assert(sampleEmail.text.includes("TONYGISTS APP STORE ADMINISTRATION"));
    assert(sampleEmail.text.includes("App Name: Tonygists Call Blocker"));
    assert(sampleEmail.text.includes("App ID: tonygists-call-blocker"));
    assert(sampleEmail.text.includes("Activity ID: dl_act_test_01"));
    assert(sampleEmail.text.includes("approximate and not an exact physical address"));

    assert.equal(escapeCsvCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0", "CSV export must neutralize leading formula characters");
    assert.equal(maskIpAddress("102.89.45.12"), "102.89.45.xxx");

    // 30c. Seed Test 30 users & app, then verify guest POST /api/apps/:id/track-download records clicked (never completed), logs email status
    const t30NowIso = new Date().toISOString();
    realSqlite
      .prepare(
        `INSERT OR REPLACE INTO users (id, email, role, display_name, permissions, admin_privileges, account_status, email_verified, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`
      )
      .run("user_t30_reg", "t30-user@example.com", "user", "T30 User", "{}", "{}", t30NowIso, t30NowIso);
    realSqlite
      .prepare(
        `INSERT OR REPLACE INTO users (id, email, role, display_name, permissions, admin_privileges, account_status, email_verified, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`
      )
      .run(
        "user_t30_admin",
        "t30-admin@example.com",
        "admin",
        "T30 Admin",
        JSON.stringify({ "analytics.view_all": true, "ads.manage": true }),
        "{}",
        t30NowIso,
        t30NowIso
      );
    realSqlite
      .prepare(
        `INSERT OR REPLACE INTO users (id, email, role, display_name, permissions, admin_privileges, account_status, email_verified, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`
      )
      .run(
        "user_t30_super",
        "tonygiststv@gmail.com",
        "super_admin",
        "T30 Super Admin",
        JSON.stringify({ "analytics.view_all": true, "settings.manage": true, "ads.manage": true }),
        "{}",
        t30NowIso,
        t30NowIso
      );

    realSqlite
      .prepare(
        `INSERT OR REPLACE INTO apps (id, name, developer, category, version, published, status, visibility, apk_url, downloads_count, download_requests_count, failed_downloads_count)
         VALUES ('t30_cb', 'Tonygists Call Blocker', 'Tonygists', 'Security and Privacy', '2.0.0', 1, 'published', 'published', 'https://example.com/t30_cb.apk', 0, 0, 0)`
      )
      .run();

    const dlTrackRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/apps/t30_cb/track-download", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": "102.89.45.77",
          "CF-IPCountry": "NG",
          "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
        },
        body: JSON.stringify({ eventStage: "clicked", referrer: "https://appstore.tonygists.name.ng/" }),
      }),
      mfaEnv
    );
    assert.equal(dlTrackRes.status, 200);
    const dlTrackJson: any = await dlTrackRes.json();
    assert.equal(dlTrackJson.status, "clicked", "Button click must stay honestly 'clicked', not fake 'completed'");
    assert(dlTrackJson.activityId, "Track endpoint must return unique activityId");

    // Verify activity & notification rows exist in SQLite
    const actRow: any = realSqlite
      .prepare("SELECT * FROM downloads WHERE id = ?")
      .get(dlTrackJson.activityId);
    assert(actRow, "downloads row must persist in DB");
    assert.equal(actRow.device_type, "iPhone");
    assert.equal(actRow.country, "Nigeria");

    const emailLogRow: any = realSqlite
      .prepare("SELECT * FROM download_email_notifications WHERE activity_id = ?")
      .get(dlTrackJson.activityId);
    assert(emailLogRow, "download_email_notifications audit row must be created");
    assert.equal(emailLogRow.recipient_email, "tonygiststv@tonygistsmail.name.ng");
    assert.equal(emailLogRow.subject, "Tonygists App Store – New App Download Activity");

    // 30d. Strict RBAC on monitoring & settings endpoints
    const anonMonRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/downloads/monitoring"),
      mfaEnv
    );
    assert.equal(anonMonRes.status, 401, "Anonymous caller must receive 401 on /api/admin/downloads/monitoring");

    const regMonRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/downloads/monitoring", {
        headers: { Authorization: "Bearer user_t30_reg" },
      }),
      mfaEnv
    );
    assert.equal(regMonRes.status, 403, "Non-admin user must receive 403 on /api/admin/downloads/monitoring");

    const adminMonRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/downloads/monitoring", {
        headers: { Authorization: "Bearer user_t30_admin" },
      }),
      mfaEnv
    );
    assert.equal(adminMonRes.status, 200);
    const adminMonJson: any = await adminMonRes.json();
    assert(adminMonJson.summary.totalClicks >= 1);

    // Settings PUT must require super_admin (regular admin must be rejected with 403)
    const regAdminSetRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/downloads/settings", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer user_t30_admin",
        },
        body: JSON.stringify({ recipientEmail: "attacker@example.com" }),
      }),
      mfaEnv
    );
    assert.equal(regAdminSetRes.status, 403, "Non-super-admin must receive 403 on settings PUT");

    // 30e. HTML Ad Placement Normalization, Lifecycle Filtering, Sanitization, Sandbox & Event Counting
    assert.equal(normalizeAdPlacement("homepage"), "below_welcome");
    assert.equal(normalizeAdPlacement("header"), "top_of_dashboard");
    assert.equal(normalizeAdPlacement("between_content"), "between_listings");
    assert.equal(normalizeAdPlacement("custom_page"), "dedicated_section");

    assert.equal(isAdActiveForVisitor({ status: "paused", published: true }).eligible, false);
    assert.equal(isAdActiveForVisitor({ status: "active", published: false }).eligible, false);
    assert.equal(
      isAdActiveForVisitor({ status: "active", published: true, expiry_date: "2020-01-01T00:00:00Z" }).eligible,
      false
    );
    assert.equal(
      isAdActiveForVisitor(
        { status: "active", published: true, device_target: "desktop" },
        { isMobileViewport: true }
      ).eligible,
      false
    );

    const sanitizedBanner = sanitizeStaticAdHtml(`<div onclick="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">Ad</a></div>`);
    assert(!sanitizedBanner.includes("<script"), "Static HTML sanitizer must remove script tags");
    assert(!sanitizedBanner.includes("onclick"), "Static HTML sanitizer must strip inline event handlers");
    assert(!sanitizedBanner.includes("javascript:"), "Static HTML sanitizer must strip javascript: URLs");

    const srcDoc = buildSandboxedAdSrcDoc({
      blockId: "t30_ad",
      rawCode: `<div>Safe Ad</div>`,
      channelId: "ch_t30",
    });
    assert(srcDoc.includes("Content-Security-Policy"), "Sandboxed ad srcDoc must include CSP meta tag");

    // Seed HTML ad block & test public /api/html-blocks R2/D1 visibility + event tracking
    const createAdRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/html-blocks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer user_t30_super",
        },
        body: JSON.stringify({
          id: "t30_ad_live",
          title: "Test 30 Banner",
          placement: "below_welcome",
          html_code: "<div>Sponsored Banner</div>",
          status: "active",
          published: true,
        }),
      }),
      mfaEnv
    );
    assert.equal(createAdRes.status, 200);

    const pubAdsRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/html-blocks"),
      mfaEnv
    );
    assert.equal(pubAdsRes.status, 200);
    const pubAdsJson: any = await pubAdsRes.json();
    assert((pubAdsJson.data || []).some((b: any) => b.id === "t30_ad_live"), "Public GET /api/html-blocks must return published active ad");

    const impRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/html-blocks/t30_ad_live/event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventType: "impression" }),
      }),
      mfaEnv
    );
    assert.equal(impRes.status, 200);
    const adDbRow: any = realSqlite
      .prepare("SELECT impressions_count FROM html_blocks WHERE id = 't30_ad_live'")
      .get();
    assert.equal(Number(adDbRow?.impressions_count || 0), 1, "Impression event must increment impressions_count");

    // Cleanup Test 30 rows
    realSqlite.prepare("DELETE FROM download_email_notifications WHERE app_id = 't30_cb'").run();
    realSqlite.prepare("DELETE FROM downloads WHERE app_id = 't30_cb'").run();
    realSqlite.prepare("DELETE FROM apps WHERE id = 't30_cb'").run();
    realSqlite.prepare("DELETE FROM html_ad_events WHERE ad_id = 't30_ad_live'").run();
    realSqlite.prepare("DELETE FROM html_blocks WHERE id = 't30_ad_live'").run();
    realSqlite.prepare("DELETE FROM users WHERE id IN ('user_t30_reg', 'user_t30_admin', 'user_t30_super')").run();
  }
  console.log("  ✓ Download monitoring, email alert template, RBAC/CSV security & sandboxed HTML ads verified.");

  // Test 31: Permanent App Publishing Protection (Minimal Queries, Pre-Validation, Idempotency, Diff Updates, No-Op Skip & R2 Quota Recovery)
  console.log("\n[Test 31] Permanent App Publishing Protection & Minimal D1 Consumption:");
  {
    resetD1QuotaCooldown();
    resetD1UsageTracker();
    clearIdempotentPublishKey();
    clearAllWorkerAuthCaches();

    let queryCount = 0;
    let batchCallCount = 0;
    let lastUpdateSql = "";
    const sqlLog: string[] = [];
    const wrappedT31Db: any = {
      prepare(sql: string) {
        const makeStmt = (bound: any[] = []) => ({
          bind(...args: any[]) {
            return makeStmt(args);
          },
          async first() {
            queryCount++;
            sqlLog.push(sql);
            const row = realSqlite.prepare(sql).get(...bound);
            return row ?? null;
          },
          async all() {
            queryCount++;
            sqlLog.push(sql);
            return { results: realSqlite.prepare(sql).all(...bound), success: true };
          },
          async run() {
            queryCount++;
            sqlLog.push(sql);
            if (/^\s*UPDATE\s+apps\s+SET/i.test(sql)) {
              lastUpdateSql = sql;
            }
            const info = realSqlite.prepare(sql).run(...bound);
            return { success: true, meta: { changes: info.changes, rows_read: 0, rows_written: info.changes } };
          },
        });
        return makeStmt();
      },
      async exec(sql: string) {
        realSqlite.exec(sql);
        return { count: 1, duration: 1 };
      },
      async batch(stmts: any[]) {
        batchCallCount++;
        const out: any[] = [];
        for (const s of stmts) {
          out.push(await s.run());
        }
        return out;
      },
    };

    const t31R2 = new Map<string, { data: Uint8Array; text: string; contentType: string }>();
    const t31Env: any = {
      DB: wrappedT31Db,
      ASSETS: {
        async fetch() {
          return new Response("<!DOCTYPE html><html><head><title>Tonygists App Store</title></head><body><div id='root'></div></body></html>", {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          });
        },
      },
      APPS_BUCKET: {
        async put(key: string, val: any, opts?: { httpMetadata?: { contentType?: string } }) {
          const data =
            typeof val === "string"
              ? new TextEncoder().encode(val)
              : val instanceof ArrayBuffer
                ? new Uint8Array(val)
                : new Uint8Array(val);
          const text = typeof val === "string" ? val : new TextDecoder().decode(data);
          t31R2.set(key, {
            data,
            text,
            contentType: opts?.httpMetadata?.contentType || "application/octet-stream",
          });
        },
        async head(key: string) {
          const entry = t31R2.get(key);
          if (!entry) return null;
          return {
            key,
            size: entry.data.byteLength,
            httpMetadata: { contentType: entry.contentType },
          };
        },
        async get(key: string) {
          const entry = t31R2.get(key);
          if (!entry) return null;
          return {
            text: async () => entry.text,
            json: async () => JSON.parse(entry.text),
            arrayBuffer: async () => entry.data.buffer.slice(entry.data.byteOffset, entry.data.byteOffset + entry.data.byteLength),
            size: entry.data.byteLength,
            httpMetadata: { contentType: entry.contentType },
          };
        },
        async list(opts?: { prefix?: string }) {
          const p = opts?.prefix || "";
          return {
            objects: Array.from(t31R2.keys()).filter((k) => k.startsWith(p)).map((k) => ({ key: k })),
            truncated: false,
          };
        },
        async delete(key: string) {
          t31R2.delete(key);
        },
      },
    };

    // Ensure super admin user exists for Test 31
    realSqlite.prepare(
      `INSERT OR REPLACE INTO users (id, email, password_hash, role, display_name, permissions, admin_privileges, account_status, email_verified, is_premium, created_at, updated_at)
       VALUES ('user_t31_super', ?, 'hashed', 'super_admin', 'Owner', '{}', '{}', 'active', 1, 1, ?, ?)`
    ).run(PRIMARY_OWNER_EMAIL, isoSample, isoSample);

    // 1. Pre-validation rejects invalid payload with 0 D1 queries
    assert.equal(validateAppPublishPayload({ id: "bad id!", name: "Bad" }).valid, false);
    assert.equal(validateAppPublishPayload({ id: "ok-id", websiteLink: "javascript:alert(1)" }).valid, false);
    queryCount = 0;
    const badRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/apps", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer user_t31_super" },
        body: JSON.stringify({ id: "bad id with spaces", price: -5 }),
      }),
      t31Env
    );
    assert.equal(badRes.status, 400);
    assert.equal(queryCount, 0, "Invalid publish payload must consume 0 D1 queries");

    // 2. Publish 3 new apps and verify minimal atomic batch queries
    for (let i = 1; i <= 3; i++) {
      batchCallCount = 0;
      const res = await worker.fetch(
        new Request("https://appstore.tonygists.name.ng/api/apps", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer user_t31_super",
            "Idempotency-Key": `t31-create-${i}`,
          },
          body: JSON.stringify({
            id: `t31-app-${i}`,
            name: `T31 App ${i}`,
            packageName: `com.tonygists.t31app${i}`,
            version: "1.0.0",
            versionCode: 1,
            shortDescription: `Short ${i}`,
            description: `Full description ${i}`,
            category: "Utilities",
          }),
        }),
        t31Env
      );
      assert.equal(res.status, 200);
      const json: any = await res.json();
      assert.equal(json.success, true);
      assert.equal(json.verifiedInD1, true);
      assert.equal(json.updateMode, "atomic_insert");
      assert.equal(batchCallCount, 1, "New app publish must commit atomically in 1 D1 batch");
    }

    // 3. Duplicate click / retry with same Idempotency-Key consumes 0 D1 queries
    queryCount = 0;
    const dupRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/apps", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer user_t31_super",
          "Idempotency-Key": "t31-create-1",
        },
        body: JSON.stringify({
          id: "t31-app-1",
          name: "T31 App 1",
          packageName: "com.tonygists.t31app1",
          version: "1.0.0",
          versionCode: 1,
          shortDescription: "Short 1",
          description: "Full description 1",
          category: "Utilities",
        }),
      }),
      t31Env
    );
    assert.equal(dupRes.status, 200);
    const dupJson: any = await dupRes.json();
    assert.equal(dupJson.deduplicated, true);
    assert.equal(queryCount, 0, "Idempotent retry must consume 0 D1 queries");

    // 4. Re-saving identical app with a NEW idempotency key skips D1 write completely (noOp)
    clearIdempotentPublishKey("t31-create-1");
    batchCallCount = 0;
    const noOpRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/apps", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer user_t31_super",
          "Idempotency-Key": "t31-noop-check",
        },
        body: JSON.stringify({
          id: "t31-app-1",
          name: "T31 App 1",
          packageName: "com.tonygists.t31app1",
          version: "1.0.0",
          versionCode: 1,
          shortDescription: "Short 1",
          description: "Full description 1",
          category: "Utilities",
        }),
      }),
      t31Env
    );
    assert.equal(noOpRes.status, 200);
    const noOpJson: any = await noOpRes.json();
    assert.equal(noOpJson.noOp, true);
    assert.equal(noOpJson.skippedWrite, true);
    assert.equal(batchCallCount, 0, "No-op save must execute 0 D1 write batches");

    // 5. Partial edit updates ONLY changed fields (not full 56-column rewrite)
    lastUpdateSql = "";
    const diffRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/apps", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer user_t31_super",
          "Idempotency-Key": "t31-partial-edit",
        },
        body: JSON.stringify({
          id: "t31-app-1",
          packageName: "com.tonygists.t31app1",
          shortDescription: "Short 1 Updated",
        }),
      }),
      t31Env
    );
    assert.equal(diffRes.status, 200);
    const diffJson: any = await diffRes.json();
    assert.equal(diffJson.updateMode, "partial_diff_update");
    assert(diffJson.changedFields.includes("short_description"), "Changed fields must include short_description");
    assert(!diffJson.changedFields.includes("category"), "Unchanged column category must NOT be rewritten");
    assert(lastUpdateSql.includes("short_description = ?"), "SQL UPDATE must target only changed columns");
    assert(!lastUpdateSql.includes("category = ?"), "SQL UPDATE must omit unchanged columns");

    // Confirm diffAppColumnsForUpdate ignores timestamp-only noise
    const unitDiff = diffAppColumnsForUpdate({ name: "A", updated_at: "t1" }, { name: "A", updated_at: "t2" });
    assert.equal(unitDiff.isNoOp, true);

    // 6. Duplicate package_name maps to existing record (no duplicate app rows)
    const countBefore = Number((realSqlite.prepare("SELECT COUNT(*) as c FROM apps WHERE package_name = 'com.tonygists.t31app2'").get() as any).c);
    assert.equal(countBefore, 1);
    const pkgDupRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/apps", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer user_t31_super",
          "Idempotency-Key": "t31-pkg-dup",
        },
        body: JSON.stringify({
          id: "t31-app-2-duplicate-id",
          packageName: "com.tonygists.t31app2",
          shortDescription: "Updated via package match",
        }),
      }),
      t31Env
    );
    assert.equal(pkgDupRes.status, 200);
    const pkgDupJson: any = await pkgDupRes.json();
    assert.equal(pkgDupJson.app?.id, "t31-app-2", "Duplicate packageName must update canonical app record");
    const countAfter = Number((realSqlite.prepare("SELECT COUNT(*) as c FROM apps WHERE package_name = 'com.tonygists.t31app2'").get() as any).c);
    assert.equal(countAfter, 1, "Must never create duplicate app row for same packageName");

    // 7. Simulated D1 quota exhaustion preserves unpublished draft in R2, returns 503 (never falsely reports success)
    recordD1QuotaError("D1_ERROR: Your account has exceeded D1's free tier daily row read limit.");
    const quotaRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/apps", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer user_t31_super",
          "Idempotency-Key": "t31-quota-draft",
        },
        body: JSON.stringify({
          id: "t31-quota-app",
          name: "Quota Preserved App",
          packageName: "com.tonygists.t31quota",
          version: "1.0.0",
          versionCode: 1,
          shortDescription: "Must be saved in R2 until quota resets",
        }),
      }),
      t31Env
    );
    assert.equal(quotaRes.status, 503, "Quota hit must return HTTP 503");
    const quotaJson: any = await quotaRes.json();
    assert.equal(quotaJson.success, false, "Must NEVER falsely report successful publish when quota is exceeded");
    assert.equal(quotaJson.verifiedInD1, false);
    assert.equal(quotaJson.code, "D1_QUOTA_EXHAUSTED");
    assert.equal(quotaJson.savedAsDraftInR2, true, "Draft must be safely preserved in R2");
    assert(quotaJson.pendingPublishId, "Response must include pendingPublishId");

    // 8. After quota resets, admin lists & resumes queued R2 draft cleanly
    resetD1QuotaCooldown();
    const listPendingRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/apps/pending-publishes", {
        headers: { Authorization: "Bearer user_t31_super" },
      }),
      t31Env
    );
    assert.equal(listPendingRes.status, 200);
    const listPendingJson: any = await listPendingRes.json();
    assert(listPendingJson.drafts.some((d: any) => d.pendingPublishId === quotaJson.pendingPublishId));

    const resumeRes = await worker.fetch(
      new Request(`https://appstore.tonygists.name.ng/api/admin/apps/pending-publishes/${quotaJson.pendingPublishId}/resume`, {
        method: "POST",
        headers: { Authorization: "Bearer user_t31_super" },
      }),
      t31Env
    );
    assert.equal(resumeRes.status, 200);
    const resumeJson: any = await resumeRes.json();
    assert.equal(resumeJson.success, true);
    assert.equal(resumeJson.verifiedInD1, true);
    assert.equal(resumeJson.app?.id, "t31-quota-app");
    assert.equal(t31R2.has(`appstore/pending-publishes/${quotaJson.pendingPublishId}.json`), false, "Resumed draft must be removed from R2 queue");

    // 9. Multi-asset R2 upload (icon + APK) + POST /api/apps avoids full-table scans and caches auth/ownership lookups
    clearAllWorkerAuthCaches();
    sqlLog.length = 0;

    // Upload Icon: request-upload -> upload -> verify-and-save
    const iconReqRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/r2/request-upload", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer user_t31_super" },
        body: JSON.stringify({ appId: "t31-multi-asset", fileType: "icon", fileName: "icon.png", fileSize: 128 }),
      }),
      t31Env
    );
    assert.equal(iconReqRes.status, 200);
    const iconReqJson: any = await iconReqRes.json();

    const iconUpRes = await worker.fetch(
      new Request(`https://appstore.tonygists.name.ng${iconReqJson.url}`, {
        method: "PUT",
        headers: { "Content-Type": "image/png", Authorization: "Bearer user_t31_super" },
        body: new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]),
      }),
      t31Env
    );
    assert.equal(iconUpRes.status, 200);

    const iconVerifyRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/r2/verify-and-save", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer user_t31_super" },
        body: JSON.stringify({ appId: "t31-multi-asset", key: iconReqJson.key, fileType: "icon", fileName: "icon.png" }),
      }),
      t31Env
    );
    assert.equal(iconVerifyRes.status, 200);

    // Upload APK: request-upload -> upload -> verify-and-save
    const apkReqRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/r2/request-upload", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer user_t31_super" },
        body: JSON.stringify({ appId: "t31-multi-asset", fileType: "apk", fileName: "multi-v1.0.0.apk", versionCode: 1, fileSize: 256 }),
      }),
      t31Env
    );
    assert.equal(apkReqRes.status, 200);
    const apkReqJson: any = await apkReqRes.json();

    const apkUpRes = await worker.fetch(
      new Request(`https://appstore.tonygists.name.ng${apkReqJson.url}`, {
        method: "PUT",
        headers: { "Content-Type": "application/vnd.android.package-archive", Authorization: "Bearer user_t31_super" },
        body: new Uint8Array([80, 75, 3, 4, 10, 20, 30, 40]),
      }),
      t31Env
    );
    assert.equal(apkUpRes.status, 200);

    const apkVerifyRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/r2/verify-and-save", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer user_t31_super" },
        body: JSON.stringify({
          appId: "t31-multi-asset",
          key: apkReqJson.key,
          fileType: "apk",
          fileName: "multi-v1.0.0.apk",
          versionName: "1.0.0",
          versionCode: 1,
        }),
      }),
      t31Env
    );
    assert.equal(apkVerifyRes.status, 200);

    // Finalize app details via POST /api/apps
    const multiPubRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/apps", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer user_t31_super",
          "Idempotency-Key": "t31-multi-pub",
        },
        body: JSON.stringify({
          id: "t31-multi-asset",
          name: "T31 Multi Asset",
          packageName: "com.tonygists.t31multi",
          version: "1.0.0",
          versionCode: 1,
          shortDescription: "Multi asset test",
          description: "Full multi asset publish description",
          category: "Utilities",
        }),
      }),
      t31Env
    );
    assert.equal(multiPubRes.status, 200);

    const fullAppsScans = sqlLog.filter((s) => /SELECT\s+\*\s+FROM\s+apps\b/i.test(s) && !/\bWHERE\b/i.test(s));
    assert.equal(fullAppsScans.length, 0, `Expected 0 full-table apps scans during multi-asset publish, saw: ${fullAppsScans.join(" | ")}`);

    const userAuthReads = sqlLog.filter((s) => /SELECT\b[\s\S]*\bFROM\s+users\b/i.test(s));
    assert.equal(userAuthReads.length, 1, `Expected cached user auth row across 7 upload/publish requests (got ${userAuthReads.length} reads)`);

    // 10. Immediate cache invalidation on role change (/api/auth/update-role)
    realSqlite.prepare(
      `INSERT OR REPLACE INTO users (id, email, password_hash, role, display_name, permissions, admin_privileges, account_status, email_verified, is_premium, created_at, updated_at)
       VALUES ('user_t31_dev', 't31dev@example.com', 'hashed', 'developer', 'T31 Dev', '{}', '{}', 'active', 1, 0, ?, ?)`
    ).run(isoSample, isoSample);

    const devAllowedRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/r2/request-upload", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer user_t31_dev" },
        body: JSON.stringify({ appId: "t31-dev-app", fileType: "icon", fileName: "icon.png" }),
      }),
      t31Env
    );
    assert.equal(devAllowedRes.status, 200, "Developer should initially be authorized for request-upload");

    const demoteRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/auth/update-role", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer user_t31_super" },
        body: JSON.stringify({ targetUid: "user_t31_dev", role: "user" }),
      }),
      t31Env
    );
    assert.equal(demoteRes.status, 200);

    const devRevokedRes = await worker.fetch(
      new Request("https://appstore.tonygists.name.ng/api/admin/r2/request-upload", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer user_t31_dev" },
        body: JSON.stringify({ appId: "t31-dev-app", fileType: "icon", fileName: "icon.png" }),
      }),
      t31Env
    );
    assert.equal(devRevokedRes.status, 403, "Role demotion must immediately invalidate auth cache and return 403");

    // 11. SSR listWorkerPublicAppsForSeo caches app catalog across consecutive SSR page hits
    sqlLog.length = 0;
    const ssrList1 = await listWorkerPublicAppsForSeo(t31Env);
    assert(Array.isArray(ssrList1));
    const ssrQueriesAfterFirst = sqlLog.filter((s) => /\bFROM\s+apps\b/i.test(s)).length;
    assert(ssrQueriesAfterFirst >= 1, "First SSR catalog lookup should query D1");

    sqlLog.length = 0;
    const ssrList2 = await listWorkerPublicAppsForSeo(t31Env);
    assert.equal(ssrList2.length, ssrList1.length);
    const ssrQueriesAfterSecond = sqlLog.filter((s) => /\bFROM\s+apps\b/i.test(s)).length;
    assert.equal(ssrQueriesAfterSecond, 0, "Repeated SSR catalog lookup within TTL must serve from isolate cache with 0 D1 queries");

    // Cleanup Test 31 rows & reset singleton states
    realSqlite.prepare("DELETE FROM app_assets WHERE app_id LIKE 't31-%'").run();
    realSqlite.prepare("DELETE FROM publishing_audit_logs WHERE app_id LIKE 't31-%'").run();
    realSqlite.prepare("DELETE FROM apps WHERE id LIKE 't31-%'").run();
    realSqlite.prepare("DELETE FROM users WHERE id IN ('user_t31_super', 'user_t31_dev')").run();
    resetD1QuotaCooldown();
    resetD1UsageTracker();
    clearIdempotentPublishKey();
    clearAllWorkerAuthCaches();
  }
  console.log("  ✓ Pre-validation, minimal batch writes, idempotency, no-op skip, partial diff updates, auth/SSR caching & R2 quota recovery verified.");

  realSqlite.close();

  console.log("\n==========================================");
  console.log("ALL AUTOMATED TESTS PASSED SUCCESSFULLY 🎉");
  console.log("==========================================");
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
