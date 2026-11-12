-- Cloudflare D1 Migration: 0005_download_tracking.sql
-- Database: tonygists_db (ID: 72d464e5-75a6-4375-a039-d9a5083c69b7)
-- Authoritative Download Tracking, Requests vs Completed Transfers & Telemetry

-- Add columns to downloads table for comprehensive tracking
ALTER TABLE downloads ADD COLUMN app_name TEXT;
ALTER TABLE downloads ADD COLUMN package_name TEXT;
ALTER TABLE downloads ADD COLUMN version TEXT;
ALTER TABLE downloads ADD COLUMN status TEXT DEFAULT 'completed';
ALTER TABLE downloads ADD COLUMN bytes_transferred INTEGER DEFAULT 0;
ALTER TABLE downloads ADD COLUMN file_size_bytes INTEGER DEFAULT 0;
ALTER TABLE downloads ADD COLUMN user_agent TEXT;
ALTER TABLE downloads ADD COLUMN country TEXT;
ALTER TABLE downloads ADD COLUMN session_id TEXT;
ALTER TABLE downloads ADD COLUMN error_message TEXT;
ALTER TABLE downloads ADD COLUMN completed_at TEXT;

-- Add download metrics to apps table
ALTER TABLE apps ADD COLUMN download_requests_count INTEGER DEFAULT 0;
ALTER TABLE apps ADD COLUMN failed_downloads_count INTEGER DEFAULT 0;

-- Indexes for high performance querying and analytics aggregation
CREATE INDEX IF NOT EXISTS idx_downloads_app_id ON downloads(app_id);
CREATE INDEX IF NOT EXISTS idx_downloads_status ON downloads(status);
CREATE INDEX IF NOT EXISTS idx_downloads_created_at ON downloads(created_at);
CREATE INDEX IF NOT EXISTS idx_downloads_session_id ON downloads(session_id);
