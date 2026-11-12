-- Cloudflare D1 Migration: 0006_analytics_tables.sql
-- Database: tonygists_db (ID: 72d464e5-75a6-4375-a039-d9a5083c69b7)
-- Authoritative Store Analytics, Africa/Lagos Telemetry & Granular Download Delivery Tracking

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
