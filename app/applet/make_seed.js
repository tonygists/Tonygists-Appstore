import fs from "fs";
import path from "path";

const dbPath = path.join(process.cwd(), "data", "db_apps.json");
const db = JSON.parse(fs.readFileSync(dbPath, "utf8"));
const sqlStatements = [];
sqlStatements.push("DROP TABLE IF EXISTS app_releases;");
sqlStatements.push("DROP TABLE IF EXISTS apps;");
sqlStatements.push(`
CREATE TABLE apps (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT,
  package_name TEXT UNIQUE,
  version TEXT,
  version_code INTEGER,
  apk_object_key TEXT,
  apk_storage_path TEXT,
  apk_url TEXT,
  apk_file_size TEXT,
  file_size_bytes INTEGER,
  apk_sha256 TEXT,
  icon TEXT,
  icon_url TEXT,
  promo_banner TEXT,
  feature_graphic TEXT,
  screenshots TEXT,
  category TEXT,
  is_free INTEGER,
  price REAL,
  published INTEGER,
  visibility TEXT,
  min_android TEXT,
  target_android TEXT,
  average_rating REAL,
  reviews_count INTEGER,
  downloads_count INTEGER,
  verified_developer INTEGER,
  created_at TEXT,
  updated_at TEXT,
  last_updated TEXT,
  initial_release_date TEXT,
  short_description TEXT,
  description TEXT,
  key_features TEXT,
  changelog TEXT,
  permissions_required TEXT,
  data_safety TEXT,
  privacy_policy TEXT,
  terms_conditions TEXT,
  contact_email TEXT,
  website_link TEXT,
  release_items TEXT,
  metadata_json TEXT
);
`);

sqlStatements.push(`
CREATE TABLE app_releases (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  version_name TEXT,
  version_code INTEGER,
  release_date TEXT,
  apk_object_key TEXT,
  apk_storage_path TEXT,
  apk_download_url TEXT,
  apk_size TEXT,
  file_size_bytes INTEGER,
  sha256 TEXT,
  whats_new TEXT,
  changelog TEXT,
  FOREIGN KEY (app_id) REFERENCES apps(id) ON DELETE CASCADE
);
`);

for (const [appId, app] of Object.entries(db)) {
  const esc = (val) => val === undefined || val === null ? "NULL" : `'${String(val).replace(/'/g, "''")}'`;
  const escBool = (val) => val ? 1 : 0;
  const escNum = (val) => typeof val === "number" ? val : (Number(val) || 0);

  const screenshotsJson = esc(JSON.stringify(app.screenshots || []));
  const keyFeaturesJson = esc(JSON.stringify(app.keyFeatures || []));
  const permissionsJson = esc(JSON.stringify(app.permissionsRequired || []));
  const dataSafetyJson = esc(JSON.stringify(app.dataSafety || []));
  const releaseItemsJson = esc(JSON.stringify(app.releaseItems || []));
  const fullJson = esc(JSON.stringify(app));

  sqlStatements.push(`
INSERT OR REPLACE INTO apps (
  id, name, slug, package_name, version, version_code, apk_object_key, apk_storage_path, apk_url,
  apk_file_size, file_size_bytes, apk_sha256, icon, icon_url, promo_banner, feature_graphic,
  screenshots, category, is_free, price, published, visibility, min_android, target_android,
  average_rating, reviews_count, downloads_count, verified_developer, created_at, updated_at,
  last_updated, initial_release_date, short_description, description, key_features, changelog,
  permissions_required, data_safety, privacy_policy, terms_conditions, contact_email, website_link,
  release_items, metadata_json
) VALUES (
  ${esc(app.id)}, ${esc(app.name)}, ${esc(app.slug || app.id)}, ${esc(app.packageName)}, ${esc(app.version)}, ${escNum(app.versionCode)},
  ${esc(app.apkObjectKey)}, ${esc(app.apkStoragePath)}, ${esc(app.apkUrl)}, ${esc(app.apkFileSize)}, ${escNum(app.fileSizeBytes)},
  ${esc(app.apkSha256)}, ${esc(app.icon || app.iconUrl)}, ${esc(app.iconUrl || app.icon)}, ${esc(app.promoBanner || app.featureGraphic)},
  ${esc(app.featureGraphic || app.promoBanner)}, ${screenshotsJson}, ${esc(app.category)}, ${escBool(app.isFree !== false)},
  ${escNum(app.price)}, ${escBool(app.published !== false)}, ${esc(app.visibility || "public")}, ${esc(app.minAndroid)},
  ${esc(app.targetAndroid)}, ${escNum(app.averageRating || 4.8)}, ${escNum(app.reviewsCount)}, ${escNum(app.downloadsCount || app.installationCount)},
  ${escBool(app.verifiedDeveloper)}, ${esc(app.createdAt || app.createdDate || new Date().toISOString())}, ${esc(app.updatedAt || app.updatedDate || new Date().toISOString())},
  ${esc(app.lastUpdated || "October 23, 2026")}, ${esc(app.initialReleaseDate || "July 19, 2026")}, ${esc(app.shortDescription)},
  ${esc(app.description || app.fullDescription)}, ${keyFeaturesJson}, ${esc(app.changelog)}, ${permissionsJson}, ${dataSafetyJson},
  ${esc(app.privacyPolicy)}, ${esc(app.termsConditions)}, ${esc(app.contactEmail)}, ${esc(app.websiteLink || app.websiteUrl)},
  ${releaseItemsJson}, ${fullJson}
);
`);

  if (Array.isArray(app.releaseItems)) {
    for (const rel of app.releaseItems) {
      if (rel && rel.id) {
        sqlStatements.push(`
INSERT OR REPLACE INTO app_releases (
  id, app_id, version_name, version_code, release_date, apk_object_key, apk_storage_path,
  apk_download_url, apk_size, file_size_bytes, sha256, whats_new, changelog
) VALUES (
  ${esc(rel.id)}, ${esc(app.id)}, ${esc(rel.versionName || rel.version)}, ${escNum(rel.versionCode || app.versionCode)},
  ${esc(rel.releaseDate || app.lastUpdated)}, ${esc(rel.apkObjectKey || rel.apkStoragePath)}, ${esc(rel.apkStoragePath || rel.apkObjectKey)},
  ${esc(rel.apkDownloadUrl || app.apkUrl)}, ${esc(rel.apkSize || app.apkFileSize)}, ${escNum(rel.fileSizeBytes || app.fileSizeBytes)},
  ${esc(rel.sha256 || app.apkSha256)}, ${esc(rel.whatsNew)}, ${esc(rel.changelog || app.changelog)}
);
`);
      }
    }
  }
}

fs.writeFileSync("d1_migration_seed.sql", sqlStatements.join("\n"), "utf8");
console.log("Generated d1_migration_seed.sql successfully with", sqlStatements.length, "statements.");
