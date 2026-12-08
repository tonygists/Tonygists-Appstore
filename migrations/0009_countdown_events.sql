-- Migration 0009: Tonygists Smart Countdown Manager
-- Idempotent table creation for countdown_events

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
