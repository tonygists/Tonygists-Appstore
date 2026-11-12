-- Cloudflare D1 Migration: 0007_publishing_audit_logs.sql
-- Table for permanent publishing and update diagnostics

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
