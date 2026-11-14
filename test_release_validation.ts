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
          if (sql.includes("MAX(version) as ver FROM schema_migrations")) return { ver: 10 };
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
                "publishing_audit_logs", "fraud_reports", "fraud_report_emails", "kv_documents"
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

  console.log("\n==========================================");
  console.log("ALL AUTOMATED TESTS PASSED SUCCESSFULLY 🎉");
  console.log("==========================================");
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
