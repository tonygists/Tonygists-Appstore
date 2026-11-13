-- Cloudflare D1 (SQLite) Migration: 0008_complete_schema_idempotent.sql
-- Database: tonygists_db (ID: cad68148-e8f4-414b-b8d8-4734bdd6def0)
-- Safe, idempotent full schema initialization preserving all existing records.

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL,
  tables_count INTEGER DEFAULT 0
);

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
  download_requests_count INTEGER DEFAULT 0,
  failed_downloads_count INTEGER DEFAULT 0,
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
  owner_id TEXT,
  min_android TEXT DEFAULT 'Android 8.0 (Oreo)',
  target_android TEXT DEFAULT 'Android 14 (U)'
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
  user_email TEXT,
  rating REAL DEFAULT 5.0,
  comment TEXT,
  helpful_count INTEGER DEFAULT 0,
  is_editorial INTEGER DEFAULT 0,
  created_at TEXT,
  updated_at TEXT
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
  app_name TEXT,
  package_name TEXT,
  version TEXT,
  user_id TEXT,
  ip_address TEXT,
  country TEXT,
  user_agent TEXT,
  status TEXT DEFAULT 'completed',
  bytes_transferred INTEGER DEFAULT 0,
  file_size_bytes INTEGER DEFAULT 0,
  session_id TEXT,
  error_message TEXT,
  created_at TEXT,
  completed_at TEXT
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

CREATE TABLE IF NOT EXISTS html_blocks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  name TEXT,
  html_code TEXT NOT NULL,
  html_content TEXT,
  placement TEXT NOT NULL,
  placement_location TEXT,
  custom_page_id TEXT,
  status TEXT DEFAULT 'active',
  published INTEGER DEFAULT 0,
  visibility TEXT DEFAULT 'draft',
  created_by TEXT,
  created_at TEXT,
  updated_at TEXT,
  published_at TEXT,
  version INTEGER DEFAULT 1,
  audit_logs TEXT,
  r2_key TEXT
);

CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  timestamp_ms INTEGER NOT NULL,
  reporting_date TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  session_id TEXT,
  user_id TEXT,
  app_id TEXT,
  app_name TEXT,
  package_name TEXT,
  version TEXT,
  page_url TEXT,
  page_title TEXT,
  country TEXT,
  country_code TEXT,
  region TEXT,
  city TEXT,
  device_type TEXT,
  device_model TEXT,
  os TEXT,
  browser TEXT,
  network TEXT,
  ip_address TEXT,
  referrer TEXT,
  outcome TEXT DEFAULT 'success',
  metadata TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS analytics_daily_aggregates (
  reporting_date TEXT PRIMARY KEY,
  total_events INTEGER DEFAULT 0,
  page_views INTEGER DEFAULT 0,
  unique_visitors INTEGER DEFAULT 0,
  downloads_served INTEGER DEFAULT 0,
  download_clicks INTEGER DEFAULT 0,
  failed_downloads INTEGER DEFAULT 0,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS analytics_download_events (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  app_name TEXT,
  package_name TEXT,
  version TEXT,
  visitor_id TEXT,
  ip_address TEXT,
  status TEXT DEFAULT 'completed',
  bytes_transferred INTEGER DEFAULT 0,
  file_size_bytes INTEGER DEFAULT 0,
  timestamp TEXT,
  reporting_date TEXT
);

CREATE TABLE IF NOT EXISTS publishing_audit_logs (
  id TEXT PRIMARY KEY,
  action TEXT,
  app_id TEXT NOT NULL,
  package_name TEXT,
  app_name TEXT,
  previous_version TEXT,
  new_version TEXT,
  previous_version_code INTEGER,
  new_version_code INTEGER,
  actor_id TEXT,
  r2_apk_key TEXT,
  r2_apk_size INTEGER,
  r2_upload_result TEXT,
  d1_database_result TEXT,
  metadata_backup_result TEXT,
  cache_invalidation_result TEXT,
  publication_status TEXT,
  created_at TEXT,
  error_details TEXT
);

CREATE TABLE IF NOT EXISTS kv_documents (
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT,
  PRIMARY KEY (collection, id)
);

CREATE INDEX IF NOT EXISTS idx_apps_package ON apps(package_name);
CREATE INDEX IF NOT EXISTS idx_apps_slug ON apps(slug);
CREATE INDEX IF NOT EXISTS idx_apps_category ON apps(category);
CREATE INDEX IF NOT EXISTS idx_apps_updated ON apps(updated_at);
CREATE INDEX IF NOT EXISTS idx_reviews_app ON reviews(app_id);
CREATE INDEX IF NOT EXISTS idx_downloads_app ON downloads(app_id);
CREATE INDEX IF NOT EXISTS idx_downloads_app_id ON downloads(app_id);
CREATE INDEX IF NOT EXISTS idx_downloads_status ON downloads(status);
CREATE INDEX IF NOT EXISTS idx_downloads_created_at ON downloads(created_at);
CREATE INDEX IF NOT EXISTS idx_downloads_session_id ON downloads(session_id);
CREATE INDEX IF NOT EXISTS idx_html_blocks_placement ON html_blocks(placement);
CREATE INDEX IF NOT EXISTS idx_html_blocks_status ON html_blocks(status);
CREATE INDEX IF NOT EXISTS idx_html_blocks_published ON html_blocks(published);
CREATE INDEX IF NOT EXISTS idx_analytics_events_type ON analytics_events(event_type);
CREATE INDEX IF NOT EXISTS idx_analytics_events_date ON analytics_events(reporting_date);
CREATE INDEX IF NOT EXISTS idx_analytics_events_ts ON analytics_events(timestamp_ms);
CREATE INDEX IF NOT EXISTS idx_analytics_events_app ON analytics_events(app_id);
CREATE INDEX IF NOT EXISTS idx_analytics_events_visitor ON analytics_events(visitor_id);
CREATE INDEX IF NOT EXISTS idx_dl_events_app ON analytics_download_events(app_id);
CREATE INDEX IF NOT EXISTS idx_dl_events_date ON analytics_download_events(reporting_date);
CREATE INDEX IF NOT EXISTS idx_publishing_audit_app_id ON publishing_audit_logs(app_id);
CREATE INDEX IF NOT EXISTS idx_publishing_audit_created_at ON publishing_audit_logs(created_at);
