-- Cloudflare D1 Migration: 0003_ensure_all_columns.sql
-- Database: tonygists_db (ID: 72d464e5-75a6-4375-a039-d9a5083c69b7)
-- Ensures that the apps table contains all 54 columns even if originally created with an earlier schema.

-- Add missing columns if they do not exist
ALTER TABLE apps ADD COLUMN permissions_required TEXT;
ALTER TABLE apps ADD COLUMN data_safety TEXT;
ALTER TABLE apps ADD COLUMN developer TEXT;
ALTER TABLE apps ADD COLUMN verified_developer INTEGER DEFAULT 0;
ALTER TABLE apps ADD COLUMN contact_email TEXT;
ALTER TABLE apps ADD COLUMN website_link TEXT;
ALTER TABLE apps ADD COLUMN privacy_policy TEXT;
ALTER TABLE apps ADD COLUMN terms_conditions TEXT;
ALTER TABLE apps ADD COLUMN initial_release_date TEXT;
ALTER TABLE apps ADD COLUMN price REAL DEFAULT 0.0;
ALTER TABLE apps ADD COLUMN price_currency TEXT DEFAULT 'USD';
ALTER TABLE apps ADD COLUMN is_free INTEGER DEFAULT 1;
ALTER TABLE apps ADD COLUMN is_featured INTEGER DEFAULT 0;
ALTER TABLE apps ADD COLUMN status TEXT DEFAULT 'published';
ALTER TABLE apps ADD COLUMN visibility TEXT DEFAULT 'public';
ALTER TABLE apps ADD COLUMN uploaded_by TEXT;
ALTER TABLE apps ADD COLUMN owner_id TEXT;
