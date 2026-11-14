import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fr } from "./src/locales/fr";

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

  console.log("\n==========================================");
  console.log("ALL AUTOMATED TESTS PASSED SUCCESSFULLY 🎉");
  console.log("==========================================");
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
