-- Migration 0011: Advanced Auto Review Generator & Review Management System
-- Extends the existing reviews table with editorial/AI status tracking,
-- unique reviewer_name registry, and review_generation_jobs history table.
-- Designed to be safe and idempotent alongside d1SchemaInitializer.ts (SCHEMA_VERSION 16).

-- Extend existing reviews table (ALTER TABLE statements fail gracefully if run twice via d1SchemaInitializer)
-- NOTE: When running via `wrangler d1 migrations apply`, ensure this migration runs once.
ALTER TABLE reviews ADD COLUMN reviewer_name TEXT DEFAULT '';
ALTER TABLE reviews ADD COLUMN review_type TEXT NOT NULL DEFAULT 'customer';
ALTER TABLE reviews ADD COLUMN ai_generated INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reviews ADD COLUMN status TEXT NOT NULL DEFAULT 'published';
ALTER TABLE reviews ADD COLUMN writing_style TEXT DEFAULT '';
ALTER TABLE reviews ADD COLUMN language TEXT DEFAULT 'English';
ALTER TABLE reviews ADD COLUMN comment_hash TEXT DEFAULT '';
ALTER TABLE reviews ADD COLUMN generation_job_id TEXT DEFAULT '';
ALTER TABLE reviews ADD COLUMN editorial_title TEXT DEFAULT '';
ALTER TABLE reviews ADD COLUMN approved_at TEXT;
ALTER TABLE reviews ADD COLUMN approved_by TEXT;

-- Backfill existing records so legacy reviews remain published and accurately categorized
UPDATE reviews
SET
  reviewer_name = COALESCE(NULLIF(reviewer_name, ''), NULLIF(user_name, ''), 'Verified User'),
  review_type = CASE WHEN is_editorial = 1 THEN 'editorial' ELSE 'customer' END,
  ai_generated = 0,
  status = 'published'
WHERE reviewer_name IS NULL OR reviewer_name = '';

-- Unique Reviewer Display Name Registry
CREATE TABLE IF NOT EXISTS reviewer_names (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE,
  app_id TEXT,
  review_id TEXT,
  source TEXT NOT NULL DEFAULT 'auto',
  created_at TEXT NOT NULL
);

-- Single & Bulk Generation Job History Table
CREATE TABLE IF NOT EXISTS review_generation_jobs (
  id TEXT PRIMARY KEY,
  job_type TEXT NOT NULL DEFAULT 'single',
  target_app_ids TEXT NOT NULL DEFAULT '[]',
  requested_per_app INTEGER NOT NULL DEFAULT 1,
  writing_style TEXT NOT NULL DEFAULT 'Balanced',
  language TEXT NOT NULL DEFAULT 'English',
  status TEXT NOT NULL DEFAULT 'queued',
  total_target_count INTEGER NOT NULL DEFAULT 0,
  generated_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  apps_total INTEGER NOT NULL DEFAULT 0,
  apps_processed INTEGER NOT NULL DEFAULT 0,
  provider TEXT DEFAULT '',
  model TEXT DEFAULT '',
  error_summary TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_by_email TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

-- Performance & Duplicate-Prevention Indexes
CREATE INDEX IF NOT EXISTS idx_reviews_app_status
  ON reviews(app_id, status);

CREATE INDEX IF NOT EXISTS idx_reviews_app_type
  ON reviews(app_id, review_type);

CREATE INDEX IF NOT EXISTS idx_reviews_comment_hash
  ON reviews(app_id, comment_hash);

CREATE INDEX IF NOT EXISTS idx_reviews_status_created
  ON reviews(status, created_at);

CREATE INDEX IF NOT EXISTS idx_reviews_job_id
  ON reviews(generation_job_id);

CREATE INDEX IF NOT EXISTS idx_reviewer_names_norm
  ON reviewer_names(normalized_name);

CREATE INDEX IF NOT EXISTS idx_reviewer_names_app
  ON reviewer_names(app_id);

CREATE INDEX IF NOT EXISTS idx_review_jobs_status
  ON review_generation_jobs(status, created_at);
