-- Cloudflare D1 (SQLite) Authoritative Schema for Tonygists App Store
-- Database: tonygists_db (ID: cad68148-e8f4-414b-b8d8-4734bdd6def0)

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
  screenshots TEXT,            -- JSON array of URLs
  key_features TEXT,           -- JSON array of strings
  release_items TEXT,          -- JSON array of release objects
  permissions_required TEXT,   -- JSON array of strings
  data_safety TEXT,            -- JSON array of strings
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
  metadata TEXT               -- JSON object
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

CREATE INDEX IF NOT EXISTS idx_apps_package ON apps(package_name);
CREATE INDEX IF NOT EXISTS idx_apps_slug ON apps(slug);
CREATE INDEX IF NOT EXISTS idx_apps_category ON apps(category);
CREATE INDEX IF NOT EXISTS idx_apps_updated ON apps(updated_at);
CREATE INDEX IF NOT EXISTS idx_reviews_app ON reviews(app_id);
CREATE INDEX IF NOT EXISTS idx_downloads_app ON downloads(app_id);
CREATE INDEX IF NOT EXISTS idx_html_blocks_placement ON html_blocks(placement);
CREATE INDEX IF NOT EXISTS idx_html_blocks_status ON html_blocks(status);
CREATE INDEX IF NOT EXISTS idx_html_blocks_published ON html_blocks(published);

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

CREATE INDEX IF NOT EXISTS idx_analytics_events_type ON analytics_events(event_type);
CREATE INDEX IF NOT EXISTS idx_analytics_events_date ON analytics_events(reporting_date);
CREATE INDEX IF NOT EXISTS idx_analytics_events_ts ON analytics_events(timestamp_ms);
CREATE INDEX IF NOT EXISTS idx_analytics_events_app ON analytics_events(app_id);
CREATE INDEX IF NOT EXISTS idx_analytics_events_visitor ON analytics_events(visitor_id);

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

CREATE INDEX IF NOT EXISTS idx_dl_events_app ON analytics_download_events(app_id);
CREATE INDEX IF NOT EXISTS idx_dl_events_date ON analytics_download_events(reporting_date);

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

CREATE INDEX IF NOT EXISTS idx_publishing_audit_app_id ON publishing_audit_logs(app_id);
CREATE INDEX IF NOT EXISTS idx_publishing_audit_created_at ON publishing_audit_logs(created_at);

CREATE TABLE IF NOT EXISTS kv_documents (
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT,
  PRIMARY KEY (collection, id)
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL,
  tables_count INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS fraud_reports (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL,
  app_name TEXT,
  user_id TEXT,
  reporter_name TEXT,
  email TEXT,
  reason TEXT NOT NULL,
  description TEXT,
  screenshot_url TEXT,
  ip_address TEXT,
  device TEXT,
  browser TEXT,
  user_agent TEXT,
  app_version TEXT,
  status TEXT DEFAULT 'Pending',
  created_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS fraud_report_emails (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL,
  app_id TEXT,
  recipient_email TEXT NOT NULL,
  sender_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL,
  resend_email_id TEXT,
  error_message TEXT,
  admin_id TEXT,
  admin_email TEXT,
  sent_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fraud_reports_app ON fraud_reports(app_id);
CREATE INDEX IF NOT EXISTS idx_fraud_reports_status ON fraud_reports(status);
CREATE INDEX IF NOT EXISTS idx_fraud_reports_created_at ON fraud_reports(created_at);
CREATE INDEX IF NOT EXISTS idx_fraud_report_emails_report ON fraud_report_emails(report_id);
CREATE INDEX IF NOT EXISTS idx_fraud_report_emails_sent_at ON fraud_report_emails(sent_at);

CREATE TABLE IF NOT EXISTS user_two_factor (
  user_id TEXT PRIMARY KEY,
  email TEXT,
  enabled INTEGER DEFAULT 0,
  method TEXT DEFAULT 'totp',
  firebase_mfa_uid TEXT,
  active_secret_enc TEXT,
  pending_secret_enc TEXT,
  pending_expires_at TEXT,
  pending_created_at TEXT,
  last_used_step INTEGER DEFAULT -1,
  pending_last_used_step INTEGER DEFAULT -1,
  recovery_codes_json TEXT DEFAULT '[]',
  recovery_codes_remaining INTEGER DEFAULT 0,
  failed_attempts INTEGER DEFAULT 0,
  locked_until TEXT,
  last_reauth_at TEXT,
  enrolled_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS mfa_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT,
  challenge_type TEXT DEFAULT 'login',
  expires_at TEXT NOT NULL,
  used INTEGER DEFAULT 0,
  attempts INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  verified_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_user_two_factor_email ON user_two_factor(email);
CREATE INDEX IF NOT EXISTS idx_mfa_challenges_user ON mfa_challenges(user_id);
CREATE INDEX IF NOT EXISTS idx_mfa_challenges_expires ON mfa_challenges(expires_at);

CREATE TABLE IF NOT EXISTS countdown_events (
  id TEXT PRIMARY KEY,
  slug TEXT,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Custom events',
  target_date TEXT NOT NULL,
  timezone TEXT DEFAULT 'UTC',
  completion_message TEXT DEFAULT 'The countdown has ended!',
  theme TEXT DEFAULT 'dark',
  gradient_preset TEXT DEFAULT 'blue-purple',
  custom_gradient TEXT DEFAULT '',
  background_color TEXT DEFAULT '#0f172a',
  text_color TEXT DEFAULT '#ffffff',
  accent_color TEXT DEFAULT '#f59e0b',
  background_image_url TEXT DEFAULT '',
  background_image_key TEXT DEFAULT '',
  show_branding INTEGER DEFAULT 1,
  branding_text TEXT DEFAULT 'Powered by Tonygists',
  branding_url TEXT DEFAULT 'https://appstore.tonygists.name.ng',
  allowed_domains TEXT DEFAULT '["*"]',
  is_active INTEGER DEFAULT 1,
  published INTEGER DEFAULT 0,
  is_default INTEGER DEFAULT 0,
  scheduled_publish_at TEXT,
  created_by TEXT DEFAULT '',
  updated_by TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT,
  version INTEGER DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_countdown_events_slug ON countdown_events(slug);
CREATE INDEX IF NOT EXISTS idx_countdown_events_published ON countdown_events(published, is_active);
CREATE INDEX IF NOT EXISTS idx_countdown_events_default ON countdown_events(is_default);
CREATE INDEX IF NOT EXISTS idx_countdown_events_target_date ON countdown_events(target_date);


