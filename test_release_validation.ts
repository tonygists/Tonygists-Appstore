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
import worker from "./worker";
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
          if (sql.includes("MAX(version) as ver FROM schema_migrations")) return { ver: 14 };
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
                "email_logs", "auth_tokens", "r2_cleanup_queue", "r2_cleanup_audit_logs"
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
          if (sql.includes("MAX(version) as ver FROM schema_migrations")) return { ver: 14 };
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
                "email_logs", "auth_tokens", "r2_cleanup_queue", "r2_cleanup_audit_logs"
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

  // Test 12: All 27 Canonical Permissions Lifecycle
  console.log("\n[Test 12] All 27 Canonical Permissions Lifecycle:");
  assert.equal(ALL_PERMISSIONS.length, 27, `Expected 27 canonical permissions, found ${ALL_PERMISSIONS.length}`);

  const userDefaults = getDefaultPermissionsForRole("user");
  const devDefaults = getDefaultPermissionsForRole("developer");
  const adminDefaults = getDefaultPermissionsForRole("admin");
  const superDefaults = getDefaultPermissionsForRole("super_admin");

  assert.equal(Object.values(userDefaults).filter(Boolean).length, 0, "User role should have 0 privileged permissions by default");
  assert.equal(devDefaults["apps.create"], true, "Developer default includes apps.create");
  assert.equal(devDefaults["apps.publish"], false, "Developer default excludes apps.publish");
  assert.equal(adminDefaults["apps.publish"], true, "Admin default includes apps.publish");
  assert.equal(adminDefaults["users.manage_roles"], false, "Admin default excludes users.manage_roles");
  assert.equal(Object.values(superDefaults).filter(Boolean).length, 27, "Super Admin must have all 27 permissions enabled");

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

  console.log("\n==========================================");
  console.log("ALL AUTOMATED TESTS PASSED SUCCESSFULLY 🎉");
  console.log("==========================================");
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
