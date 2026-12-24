-- Migration 0010: Dynamic Website Popup Management System
-- Adds website_popups table for persistent promotional popup configuration,
-- scheduling, styling, CTA actions, and real-time public website synchronization.

CREATE TABLE IF NOT EXISTS website_popups (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  business_name TEXT DEFAULT 'Tonygists App Store',
  headline TEXT NOT NULL,
  description TEXT DEFAULT '',
  banner_image TEXT DEFAULT '',
  banner_image_key TEXT DEFAULT '',
  logo TEXT DEFAULT '',
  logo_key TEXT DEFAULT '',
  button_text TEXT NOT NULL DEFAULT 'Learn More',
  button_action_type TEXT NOT NULL DEFAULT 'website',
  button_destination TEXT NOT NULL DEFAULT '',
  email_subject TEXT DEFAULT '',
  popup_status TEXT NOT NULL DEFAULT 'draft',
  display_delay INTEGER NOT NULL DEFAULT 3,
  display_frequency TEXT NOT NULL DEFAULT 'once_per_visitor',
  start_date TEXT,
  end_date TEXT,
  background_color TEXT NOT NULL DEFAULT '#ffffff',
  button_color TEXT NOT NULL DEFAULT '#5b21b6',
  button_text_color TEXT NOT NULL DEFAULT '#ffffff',
  text_color TEXT NOT NULL DEFAULT '#0f172a',
  font_family TEXT NOT NULL DEFAULT 'Plus Jakarta Sans',
  border_radius INTEGER NOT NULL DEFAULT 20,
  popup_width INTEGER NOT NULL DEFAULT 540,
  popup_max_height INTEGER NOT NULL DEFAULT 90,
  overlay_opacity INTEGER NOT NULL DEFAULT 68,
  show_business_header INTEGER NOT NULL DEFAULT 1,
  open_in_new_tab INTEGER NOT NULL DEFAULT 1,
  close_on_backdrop INTEGER NOT NULL DEFAULT 1,
  close_on_escape INTEGER NOT NULL DEFAULT 1,
  created_by TEXT DEFAULT '',
  updated_by TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_website_popups_status_updated
  ON website_popups(popup_status, updated_at);

CREATE INDEX IF NOT EXISTS idx_website_popups_dates
  ON website_popups(start_date, end_date);
