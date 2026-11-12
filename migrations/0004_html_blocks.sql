-- Cloudflare D1 (SQLite) Migration: 0004_html_blocks.sql
-- Database: tonygists_db (ID: 72d464e5-75a6-4375-a039-d9a5083c69b7)
-- Authoritative table for HTML Code Manager custom blocks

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

CREATE INDEX IF NOT EXISTS idx_html_blocks_placement ON html_blocks(placement);
CREATE INDEX IF NOT EXISTS idx_html_blocks_status ON html_blocks(status);
CREATE INDEX IF NOT EXISTS idx_html_blocks_published ON html_blocks(published);
