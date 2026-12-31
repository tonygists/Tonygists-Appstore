-- Non-destructive performance indexes for Tonygists App Store (Cloudflare D1)
-- Safe to run repeatedly; never drops tables or modifies existing records.

CREATE INDEX IF NOT EXISTS idx_apps_status_pub_vis_upd ON apps(status, published, visibility, updated_at);
CREATE INDEX IF NOT EXISTS idx_apps_owner_id ON apps(owner_id);
CREATE INDEX IF NOT EXISTS idx_apps_creator_id ON apps(creator_id);
CREATE INDEX IF NOT EXISTS idx_apps_lower_id ON apps(LOWER(id));
CREATE INDEX IF NOT EXISTS idx_apps_lower_slug ON apps(LOWER(slug));
CREATE INDEX IF NOT EXISTS idx_apps_lower_pkg ON apps(LOWER(package_name));

CREATE INDEX IF NOT EXISTS idx_users_updated_created ON users(updated_at, created_at);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_lower_email ON users(LOWER(email));

CREATE INDEX IF NOT EXISTS idx_reviews_app_created ON reviews(app_id, created_at);
CREATE INDEX IF NOT EXISTS idx_reviews_lower_app_status ON reviews(LOWER(app_id), status);

CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at);
CREATE INDEX IF NOT EXISTS idx_notifications_target_app ON notifications(target_app);

CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);
CREATE INDEX IF NOT EXISTS idx_sales_app_id ON sales(app_id);

CREATE INDEX IF NOT EXISTS idx_app_backups_app_created ON app_backups(app_id, created_at);
CREATE INDEX IF NOT EXISTS idx_app_assets_app_type_hash ON app_assets(app_id, asset_type, sha256_hash);
CREATE INDEX IF NOT EXISTS idx_app_assets_sha256 ON app_assets(sha256_hash);

CREATE INDEX IF NOT EXISTS idx_analytics_events_app_type_ts ON analytics_events(app_id, event_type, timestamp_ms);
CREATE INDEX IF NOT EXISTS idx_analytics_events_visitor_ts ON analytics_events(visitor_id, timestamp_ms);
CREATE INDEX IF NOT EXISTS idx_analytics_events_type_ts ON analytics_events(event_type, timestamp_ms);

CREATE INDEX IF NOT EXISTS idx_html_blocks_pub_status_upd ON html_blocks(published, status, updated_at);
CREATE INDEX IF NOT EXISTS idx_fcm_tokens_user_id ON fcm_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_pending_payments_user ON pending_payments(user_id);
CREATE INDEX IF NOT EXISTS idx_premium_requests_status ON premium_requests(status);
