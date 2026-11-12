-- Cloudflare D1 (SQLite) Migration: 0001_initial_schema.sql
-- Database: tonygists_db (ID: 72d464e5-75a6-4375-a039-d9a5083c69b7)

CREATE TABLE IF NOT EXISTS apps (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT,
  package_name TEXT,
  version TEXT,
  version_code INTEGER DEFAULT 1,
  short_description TEXT,
  description TEXT,
  full_description TEXT,
  long_description TEXT,
  icon TEXT,
  icon_url TEXT,
  promo_banner TEXT,
  feature_graphic TEXT,
  screenshots TEXT,
  key_features TEXT,
  release_items TEXT,
  permissions_required TEXT,
  data_safety TEXT,
  developer TEXT,
  verified_developer INTEGER DEFAULT 0,
  developer_email TEXT,
  contact_email TEXT,
  website_link TEXT,
  privacy_policy TEXT,
  terms_conditions TEXT,
  apk_object_key TEXT,
  apk_storage_path TEXT,
  apk_url TEXT,
  apk_file_size TEXT,
  file_size_bytes INTEGER DEFAULT 0,
  apk_sha256 TEXT,
  apk_mime_type TEXT,
  storage_type TEXT DEFAULT 'r2',
  apk_source TEXT DEFAULT 'r2',
  last_updated TEXT,
  updated_at TEXT,
  created_at TEXT,
  initial_release_date TEXT,
  downloads_count INTEGER DEFAULT 0,
  average_rating REAL DEFAULT 5.0,
  reviews_count INTEGER DEFAULT 0,
  price REAL DEFAULT 0.0,
  price_currency TEXT DEFAULT 'USD',
  is_free INTEGER DEFAULT 1,
  is_featured INTEGER DEFAULT 0,
  published INTEGER DEFAULT 1,
  status TEXT DEFAULT 'published',
  visibility TEXT DEFAULT 'public',
  category TEXT,
  pricing TEXT,
  creator_id TEXT,
  uploaded_by TEXT,
  owner_id TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT,
  role TEXT DEFAULT 'user',
  display_name TEXT,
  photo_url TEXT,
  is_premium INTEGER DEFAULT 0,
  created_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS app_backups (
  backup_key TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  version TEXT,
  version_code INTEGER,
  apk_object_key TEXT,
  created_at TEXT,
  metadata TEXT
);

CREATE TABLE IF NOT EXISTS deleted_apps (
  id TEXT PRIMARY KEY,
  deleted_at TEXT,
  deleted_by TEXT
);

CREATE TABLE IF NOT EXISTS deleted_users (
  id TEXT PRIMARY KEY,
  deleted_at TEXT,
  deleted_by TEXT
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  user_id TEXT,
  user_name TEXT,
  rating REAL DEFAULT 5.0,
  comment TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT,
  body TEXT,
  type TEXT DEFAULT 'general',
  target_app TEXT,
  target_user TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS coupons (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  discount REAL DEFAULT 0.0,
  valid_until TEXT,
  usage_count INTEGER DEFAULT 0,
  max_uses INTEGER DEFAULT 100,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  user_id TEXT,
  amount REAL DEFAULT 0.0,
  currency TEXT DEFAULT 'USD',
  status TEXT DEFAULT 'completed',
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS downloads (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  user_id TEXT,
  ip_address TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS pending_payments (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  app_id TEXT,
  amount REAL DEFAULT 0.0,
  plan TEXT,
  payment_method TEXT,
  status TEXT DEFAULT 'pending',
  proof_url TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS premium_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  plan TEXT,
  status TEXT DEFAULT 'pending',
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  admin_id TEXT,
  admin_email TEXT,
  action TEXT,
  details TEXT,
  timestamp TEXT
);

CREATE TABLE IF NOT EXISTS app_assets (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  asset_type TEXT,
  r2_bucket TEXT,
  r2_key TEXT,
  r2_url TEXT,
  sha256_hash TEXT,
  filename TEXT,
  mime_type TEXT,
  file_size INTEGER DEFAULT 0,
  created_at TEXT,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_apps_package ON apps(package_name);
CREATE INDEX IF NOT EXISTS idx_apps_slug ON apps(slug);
CREATE INDEX IF NOT EXISTS idx_apps_category ON apps(category);
CREATE INDEX IF NOT EXISTS idx_apps_updated ON apps(updated_at);
CREATE INDEX IF NOT EXISTS idx_reviews_app ON reviews(app_id);
CREATE INDEX IF NOT EXISTS idx_downloads_app ON downloads(app_id);
