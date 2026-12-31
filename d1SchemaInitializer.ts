/**
 * Idempotent Cloudflare D1 Schema Initializer & Verifier
 * Automatically creates all required application tables, indexes, and missing columns
 * on deployment/cold-start without ever dropping tables or overwriting existing records.
 */

import {
  normalizeToIsoTimestamp,
  normalizeFraudStatus,
  pickFraudReportTimestamp,
} from "./src/lib/dateFormat";
import { isRoboticMetadataReview } from "./src/lib/autoReviewConfig";
import {
  isD1QuotaCooldownActive,
  isD1QuotaError,
  recordD1QuotaError,
} from "./src/lib/d1Optimization";

const verifiedD1Instances = new WeakMap<object, D1InitReport>();
const inflightD1Init = new WeakMap<object, Promise<D1InitReport>>();

export const EXPECTED_D1_DATABASE_ID = "cad68148-e8f4-414b-b8d8-4734bdd6def0";
export const SCHEMA_VERSION = 18;

export const REQUIRED_TABLES = [
  "schema_migrations",
  "apps",
  "users",
  "app_backups",
  "deleted_apps",
  "deleted_users",
  "reviews",
  "notifications",
  "fcm_tokens",
  "coupons",
  "sales",
  "downloads",
  "pending_payments",
  "premium_requests",
  "audit_logs",
  "app_assets",
  "html_blocks",
  "analytics_events",
  "analytics_daily_aggregates",
  "analytics_download_events",
  "publishing_audit_logs",
  "fraud_reports",
  "fraud_report_emails",
  "email_logs",
  "auth_tokens",
  "r2_cleanup_queue",
  "r2_cleanup_audit_logs",
  "kv_documents",
  "user_two_factor",
  "mfa_challenges",
  "countdown_events",
  "website_popups",
  "reviewer_names",
  "review_generation_jobs",
  "download_email_notifications",
  "html_ad_events",
] as const;

export interface D1InitReport {
  ready: boolean;
  initializedNow: boolean;
  existingTables: string[];
  createdTables: string[];
  addedColumns: string[];
  missingTables: string[];
  restoredFromR2Catalog: number;
  logs: string[];
  error?: string;
}

const CREATE_TABLE_STATEMENTS: Record<string, string> = {
  schema_migrations: `CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY,
    version INTEGER NOT NULL,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL,
    tables_count INTEGER DEFAULT 0
  )`,

  apps: `CREATE TABLE IF NOT EXISTS apps (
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
    screenshots TEXT,
    key_features TEXT,
    release_items TEXT,
    permissions_required TEXT,
    data_safety TEXT,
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
  )`,

  users: `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT,
    role TEXT DEFAULT 'user',
    display_name TEXT,
    photo_url TEXT,
    is_premium INTEGER DEFAULT 0,
    permissions TEXT,
    admin_privileges TEXT,
    account_status TEXT DEFAULT 'active',
    email_verified INTEGER DEFAULT 1,
    wishlist TEXT DEFAULT '[]',
    downloads TEXT DEFAULT '[]',
    purchases TEXT DEFAULT '[]',
    bio TEXT,
    website TEXT,
    developer_name TEXT,
    last_active TEXT,
    migrated_to_r2_at TEXT,
    created_at TEXT,
    updated_at TEXT
  )`,

  app_backups: `CREATE TABLE IF NOT EXISTS app_backups (
    backup_key TEXT PRIMARY KEY,
    app_id TEXT NOT NULL,
    version TEXT,
    version_code INTEGER,
    apk_object_key TEXT,
    created_at TEXT,
    metadata TEXT
  )`,

  deleted_apps: `CREATE TABLE IF NOT EXISTS deleted_apps (
    id TEXT PRIMARY KEY,
    deleted_at TEXT,
    deleted_by TEXT
  )`,

  deleted_users: `CREATE TABLE IF NOT EXISTS deleted_users (
    id TEXT PRIMARY KEY,
    deleted_at TEXT,
    deleted_by TEXT
  )`,

  reviews: `CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY,
    app_id TEXT NOT NULL,
    user_id TEXT,
    user_name TEXT,
    reviewer_name TEXT DEFAULT '',
    user_email TEXT,
    rating REAL DEFAULT 5.0,
    comment TEXT,
    helpful_count INTEGER DEFAULT 0,
    is_editorial INTEGER DEFAULT 0,
    editorial_title TEXT DEFAULT '',
    review_type TEXT NOT NULL DEFAULT 'customer',
    ai_generated INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'published',
    writing_style TEXT DEFAULT '',
    language TEXT DEFAULT 'English',
    comment_hash TEXT DEFAULT '',
    generation_job_id TEXT DEFAULT '',
    approved_at TEXT,
    approved_by TEXT,
    created_at TEXT,
    updated_at TEXT
  )`,

  notifications: `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    message TEXT,
    body TEXT,
    type TEXT DEFAULT 'general',
    target_app TEXT,
    target_user TEXT,
    read_by TEXT DEFAULT '[]',
    archived_by TEXT DEFAULT '[]',
    deleted_by TEXT DEFAULT '[]',
    created_at TEXT
  )`,

  fcm_tokens: `CREATE TABLE IF NOT EXISTS fcm_tokens (
    token TEXT PRIMARY KEY,
    user_id TEXT,
    platform TEXT DEFAULT 'web',
    user_agent TEXT,
    created_at TEXT,
    updated_at TEXT
  )`,

  coupons: `CREATE TABLE IF NOT EXISTS coupons (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    discount REAL DEFAULT 0.0,
    valid_until TEXT,
    usage_count INTEGER DEFAULT 0,
    max_uses INTEGER DEFAULT 100,
    created_at TEXT
  )`,

  sales: `CREATE TABLE IF NOT EXISTS sales (
    id TEXT PRIMARY KEY,
    app_id TEXT NOT NULL,
    user_id TEXT,
    amount REAL DEFAULT 0.0,
    currency TEXT DEFAULT 'USD',
    status TEXT DEFAULT 'completed',
    created_at TEXT
  )`,

  downloads: `CREATE TABLE IF NOT EXISTS downloads (
    id TEXT PRIMARY KEY,
    app_id TEXT NOT NULL,
    app_name TEXT,
    app_category TEXT,
    package_name TEXT,
    version TEXT,
    user_id TEXT,
    user_email TEXT,
    visitor_type TEXT DEFAULT 'guest',
    ip_address TEXT,
    country_code TEXT,
    country TEXT,
    region TEXT,
    city TEXT,
    device_type TEXT,
    device_brand TEXT,
    device_model TEXT,
    os TEXT,
    os_version TEXT,
    browser TEXT,
    browser_version TEXT,
    user_agent TEXT,
    referrer TEXT,
    download_type TEXT DEFAULT 'internal_r2',
    status TEXT DEFAULT 'clicked',
    event_stage TEXT DEFAULT 'clicked',
    activity_date TEXT,
    activity_time TEXT,
    bytes_transferred INTEGER DEFAULT 0,
    file_size_bytes INTEGER DEFAULT 0,
    session_id TEXT,
    error_message TEXT,
    email_status TEXT DEFAULT 'pending',
    is_suspicious INTEGER DEFAULT 0,
    suspicious_reason TEXT,
    created_at TEXT,
    completed_at TEXT,
    updated_at TEXT
  )`,

  download_email_notifications: `CREATE TABLE IF NOT EXISTS download_email_notifications (
    id TEXT PRIMARY KEY,
    activity_id TEXT NOT NULL,
    app_id TEXT NOT NULL,
    app_name TEXT,
    recipient_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    status TEXT DEFAULT 'pending',
    attempts INTEGER DEFAULT 0,
    resend_email_id TEXT,
    error_code TEXT,
    error_message TEXT,
    last_attempt_at TEXT,
    sent_at TEXT,
    created_at TEXT NOT NULL
  )`,

  html_ad_events: `CREATE TABLE IF NOT EXISTS html_ad_events (
    id TEXT PRIMARY KEY,
    ad_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    visitor_id TEXT,
    device_type TEXT,
    country TEXT,
    created_at TEXT NOT NULL
  )`,

  pending_payments: `CREATE TABLE IF NOT EXISTS pending_payments (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    app_id TEXT,
    amount REAL DEFAULT 0.0,
    plan TEXT,
    payment_method TEXT,
    status TEXT DEFAULT 'pending',
    proof_url TEXT,
    created_at TEXT
  )`,

  premium_requests: `CREATE TABLE IF NOT EXISTS premium_requests (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    plan TEXT,
    status TEXT DEFAULT 'pending',
    created_at TEXT
  )`,

  audit_logs: `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    admin_id TEXT,
    admin_email TEXT,
    action TEXT,
    details TEXT,
    timestamp TEXT
  )`,

  app_assets: `CREATE TABLE IF NOT EXISTS app_assets (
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
  )`,

  html_blocks: `CREATE TABLE IF NOT EXISTS html_blocks (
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
    device_target TEXT DEFAULT 'all',
    start_date TEXT,
    expiry_date TEXT,
    impressions_count INTEGER DEFAULT 0,
    clicks_count INTEGER DEFAULT 0,
    created_by TEXT,
    created_at TEXT,
    updated_at TEXT,
    published_at TEXT,
    version INTEGER DEFAULT 1,
    audit_logs TEXT,
    r2_key TEXT
  )`,

  analytics_events: `CREATE TABLE IF NOT EXISTS analytics_events (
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
  )`,

  analytics_daily_aggregates: `CREATE TABLE IF NOT EXISTS analytics_daily_aggregates (
    reporting_date TEXT PRIMARY KEY,
    total_events INTEGER DEFAULT 0,
    page_views INTEGER DEFAULT 0,
    unique_visitors INTEGER DEFAULT 0,
    downloads_served INTEGER DEFAULT 0,
    download_clicks INTEGER DEFAULT 0,
    failed_downloads INTEGER DEFAULT 0,
    updated_at TEXT
  )`,

  analytics_download_events: `CREATE TABLE IF NOT EXISTS analytics_download_events (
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
  )`,

  publishing_audit_logs: `CREATE TABLE IF NOT EXISTS publishing_audit_logs (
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
  )`,

  fraud_reports: `CREATE TABLE IF NOT EXISTS fraud_reports (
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
  )`,

  fraud_report_emails: `CREATE TABLE IF NOT EXISTS fraud_report_emails (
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
  )`,

  email_logs: `CREATE TABLE IF NOT EXISTS email_logs (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    reference_id TEXT,
    recipient_email TEXT NOT NULL,
    sender_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    status TEXT NOT NULL,
    resend_email_id TEXT,
    error_code TEXT,
    error_message TEXT,
    actor_id TEXT,
    actor_email TEXT,
    created_at TEXT NOT NULL
  )`,

  auth_tokens: `CREATE TABLE IF NOT EXISTS auth_tokens (
    id TEXT PRIMARY KEY,
    purpose TEXT NOT NULL,
    email TEXT NOT NULL,
    uid TEXT,
    code TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used INTEGER DEFAULT 0,
    created_at TEXT NOT NULL
  )`,

  r2_cleanup_queue: `CREATE TABLE IF NOT EXISTS r2_cleanup_queue (
    id TEXT PRIMARY KEY,
    app_id TEXT,
    app_name TEXT,
    object_key TEXT NOT NULL,
    asset_type TEXT DEFAULT 'apk',
    status TEXT DEFAULT 'pending',
    attempts INTEGER DEFAULT 0,
    last_error TEXT,
    requested_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT
  )`,

  r2_cleanup_audit_logs: `CREATE TABLE IF NOT EXISTS r2_cleanup_audit_logs (
    id TEXT PRIMARY KEY,
    action TEXT NOT NULL,
    app_id TEXT,
    object_key TEXT,
    size_bytes INTEGER DEFAULT 0,
    status TEXT NOT NULL,
    details TEXT,
    actor_id TEXT,
    actor_email TEXT,
    created_at TEXT NOT NULL
  )`,

  kv_documents: `CREATE TABLE IF NOT EXISTS kv_documents (
    collection TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at TEXT,
    PRIMARY KEY (collection, id)
  )`,

  user_two_factor: `CREATE TABLE IF NOT EXISTS user_two_factor (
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
  )`,

  mfa_challenges: `CREATE TABLE IF NOT EXISTS mfa_challenges (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    email TEXT,
    challenge_type TEXT DEFAULT 'login',
    expires_at TEXT NOT NULL,
    used INTEGER DEFAULT 0,
    attempts INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    verified_at TEXT
  )`,

  countdown_events: `CREATE TABLE IF NOT EXISTS countdown_events (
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
  )`,

  website_popups: `CREATE TABLE IF NOT EXISTS website_popups (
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
  )`,

  reviewer_names: `CREATE TABLE IF NOT EXISTS reviewer_names (
    id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    normalized_name TEXT NOT NULL UNIQUE,
    app_id TEXT,
    review_id TEXT,
    source TEXT NOT NULL DEFAULT 'auto',
    created_at TEXT NOT NULL
  )`,

  review_generation_jobs: `CREATE TABLE IF NOT EXISTS review_generation_jobs (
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
  )`,
};

const EXPECTED_COLUMNS: Record<string, Array<{ name: string; definition: string }>> = {
  apps: [
    { name: "slug", definition: "TEXT" },
    { name: "package_name", definition: "TEXT" },
    { name: "version", definition: "TEXT" },
    { name: "version_code", definition: "INTEGER DEFAULT 1" },
    { name: "short_description", definition: "TEXT" },
    { name: "description", definition: "TEXT" },
    { name: "full_description", definition: "TEXT" },
    { name: "long_description", definition: "TEXT" },
    { name: "icon", definition: "TEXT" },
    { name: "icon_url", definition: "TEXT" },
    { name: "promo_banner", definition: "TEXT" },
    { name: "feature_graphic", definition: "TEXT" },
    { name: "screenshots", definition: "TEXT" },
    { name: "key_features", definition: "TEXT" },
    { name: "release_items", definition: "TEXT" },
    { name: "permissions_required", definition: "TEXT" },
    { name: "data_safety", definition: "TEXT" },
    { name: "developer", definition: "TEXT" },
    { name: "verified_developer", definition: "INTEGER DEFAULT 0" },
    { name: "developer_email", definition: "TEXT" },
    { name: "contact_email", definition: "TEXT" },
    { name: "website_link", definition: "TEXT" },
    { name: "privacy_policy", definition: "TEXT" },
    { name: "terms_conditions", definition: "TEXT" },
    { name: "apk_object_key", definition: "TEXT" },
    { name: "apk_storage_path", definition: "TEXT" },
    { name: "apk_url", definition: "TEXT" },
    { name: "apk_file_size", definition: "TEXT" },
    { name: "file_size_bytes", definition: "INTEGER DEFAULT 0" },
    { name: "apk_sha256", definition: "TEXT" },
    { name: "apk_mime_type", definition: "TEXT" },
    { name: "storage_type", definition: "TEXT DEFAULT 'r2'" },
    { name: "apk_source", definition: "TEXT DEFAULT 'r2'" },
    { name: "last_updated", definition: "TEXT" },
    { name: "updated_at", definition: "TEXT" },
    { name: "created_at", definition: "TEXT" },
    { name: "initial_release_date", definition: "TEXT" },
    { name: "downloads_count", definition: "INTEGER DEFAULT 0" },
    { name: "download_requests_count", definition: "INTEGER DEFAULT 0" },
    { name: "failed_downloads_count", definition: "INTEGER DEFAULT 0" },
    { name: "average_rating", definition: "REAL DEFAULT 5.0" },
    { name: "reviews_count", definition: "INTEGER DEFAULT 0" },
    { name: "price", definition: "REAL DEFAULT 0.0" },
    { name: "price_currency", definition: "TEXT DEFAULT 'USD'" },
    { name: "is_free", definition: "INTEGER DEFAULT 1" },
    { name: "is_featured", definition: "INTEGER DEFAULT 0" },
    { name: "published", definition: "INTEGER DEFAULT 1" },
    { name: "status", definition: "TEXT DEFAULT 'published'" },
    { name: "visibility", definition: "TEXT DEFAULT 'public'" },
    { name: "category", definition: "TEXT" },
    { name: "pricing", definition: "TEXT" },
    { name: "creator_id", definition: "TEXT" },
    { name: "uploaded_by", definition: "TEXT" },
    { name: "owner_id", definition: "TEXT" },
    { name: "min_android", definition: "TEXT DEFAULT 'Android 8.0 (Oreo)'" },
    { name: "target_android", definition: "TEXT DEFAULT 'Android 14 (U)'" },
  ],
  reviews: [
    { name: "user_id", definition: "TEXT" },
    { name: "user_name", definition: "TEXT" },
    { name: "user_email", definition: "TEXT" },
    { name: "rating", definition: "REAL DEFAULT 5.0" },
    { name: "comment", definition: "TEXT" },
    { name: "helpful_count", definition: "INTEGER DEFAULT 0" },
    { name: "is_editorial", definition: "INTEGER DEFAULT 0" },
    { name: "reviewer_name", definition: "TEXT DEFAULT ''" },
    { name: "editorial_title", definition: "TEXT DEFAULT ''" },
    { name: "review_type", definition: "TEXT DEFAULT 'customer'" },
    { name: "ai_generated", definition: "INTEGER DEFAULT 0" },
    { name: "status", definition: "TEXT DEFAULT 'published'" },
    { name: "writing_style", definition: "TEXT DEFAULT ''" },
    { name: "language", definition: "TEXT DEFAULT 'English'" },
    { name: "comment_hash", definition: "TEXT DEFAULT ''" },
    { name: "generation_job_id", definition: "TEXT DEFAULT ''" },
    { name: "approved_at", definition: "TEXT" },
    { name: "approved_by", definition: "TEXT" },
    { name: "created_at", definition: "TEXT" },
    { name: "updated_at", definition: "TEXT" },
  ],
  downloads: [
    { name: "app_name", definition: "TEXT" },
    { name: "app_category", definition: "TEXT" },
    { name: "package_name", definition: "TEXT" },
    { name: "version", definition: "TEXT" },
    { name: "user_id", definition: "TEXT" },
    { name: "user_email", definition: "TEXT" },
    { name: "visitor_type", definition: "TEXT DEFAULT 'guest'" },
    { name: "ip_address", definition: "TEXT" },
    { name: "country_code", definition: "TEXT" },
    { name: "country", definition: "TEXT" },
    { name: "region", definition: "TEXT" },
    { name: "city", definition: "TEXT" },
    { name: "device_type", definition: "TEXT" },
    { name: "device_brand", definition: "TEXT" },
    { name: "device_model", definition: "TEXT" },
    { name: "os", definition: "TEXT" },
    { name: "os_version", definition: "TEXT" },
    { name: "browser", definition: "TEXT" },
    { name: "browser_version", definition: "TEXT" },
    { name: "user_agent", definition: "TEXT" },
    { name: "referrer", definition: "TEXT" },
    { name: "download_type", definition: "TEXT DEFAULT 'internal_r2'" },
    { name: "status", definition: "TEXT DEFAULT 'clicked'" },
    { name: "event_stage", definition: "TEXT DEFAULT 'clicked'" },
    { name: "activity_date", definition: "TEXT" },
    { name: "activity_time", definition: "TEXT" },
    { name: "bytes_transferred", definition: "INTEGER DEFAULT 0" },
    { name: "file_size_bytes", definition: "INTEGER DEFAULT 0" },
    { name: "session_id", definition: "TEXT" },
    { name: "error_message", definition: "TEXT" },
    { name: "email_status", definition: "TEXT DEFAULT 'pending'" },
    { name: "is_suspicious", definition: "INTEGER DEFAULT 0" },
    { name: "suspicious_reason", definition: "TEXT" },
    { name: "created_at", definition: "TEXT" },
    { name: "completed_at", definition: "TEXT" },
    { name: "updated_at", definition: "TEXT" },
  ],
  users: [
    { name: "password_hash", definition: "TEXT" },
    { name: "role", definition: "TEXT DEFAULT 'user'" },
    { name: "display_name", definition: "TEXT" },
    { name: "photo_url", definition: "TEXT" },
    { name: "is_premium", definition: "INTEGER DEFAULT 0" },
    { name: "permissions", definition: "TEXT" },
    { name: "admin_privileges", definition: "TEXT" },
    { name: "account_status", definition: "TEXT DEFAULT 'active'" },
    { name: "email_verified", definition: "INTEGER DEFAULT 1" },
    { name: "wishlist", definition: "TEXT DEFAULT '[]'" },
    { name: "downloads", definition: "TEXT DEFAULT '[]'" },
    { name: "purchases", definition: "TEXT DEFAULT '[]'" },
    { name: "bio", definition: "TEXT" },
    { name: "website", definition: "TEXT" },
    { name: "developer_name", definition: "TEXT" },
    { name: "last_active", definition: "TEXT" },
    { name: "migrated_to_r2_at", definition: "TEXT" },
    { name: "created_at", definition: "TEXT" },
    { name: "updated_at", definition: "TEXT" },
  ],
  html_blocks: [
    { name: "title", definition: "TEXT" },
    { name: "name", definition: "TEXT" },
    { name: "html_code", definition: "TEXT" },
    { name: "html_content", definition: "TEXT" },
    { name: "placement", definition: "TEXT" },
    { name: "placement_location", definition: "TEXT" },
    { name: "custom_page_id", definition: "TEXT" },
    { name: "status", definition: "TEXT DEFAULT 'active'" },
    { name: "published", definition: "INTEGER DEFAULT 0" },
    { name: "visibility", definition: "TEXT DEFAULT 'draft'" },
    { name: "device_target", definition: "TEXT DEFAULT 'all'" },
    { name: "start_date", definition: "TEXT" },
    { name: "expiry_date", definition: "TEXT" },
    { name: "impressions_count", definition: "INTEGER DEFAULT 0" },
    { name: "clicks_count", definition: "INTEGER DEFAULT 0" },
    { name: "created_by", definition: "TEXT" },
    { name: "created_at", definition: "TEXT" },
    { name: "updated_at", definition: "TEXT" },
    { name: "published_at", definition: "TEXT" },
    { name: "version", definition: "INTEGER DEFAULT 1" },
    { name: "audit_logs", definition: "TEXT" },
    { name: "r2_key", definition: "TEXT" },
  ],
  publishing_audit_logs: [
    { name: "action", definition: "TEXT" },
    { name: "app_id", definition: "TEXT" },
    { name: "package_name", definition: "TEXT" },
    { name: "app_name", definition: "TEXT" },
    { name: "previous_version", definition: "TEXT" },
    { name: "new_version", definition: "TEXT" },
    { name: "previous_version_code", definition: "INTEGER" },
    { name: "new_version_code", definition: "INTEGER" },
    { name: "actor_id", definition: "TEXT" },
    { name: "r2_apk_key", definition: "TEXT" },
    { name: "r2_apk_size", definition: "INTEGER" },
    { name: "r2_upload_result", definition: "TEXT" },
    { name: "d1_database_result", definition: "TEXT" },
    { name: "metadata_backup_result", definition: "TEXT" },
    { name: "cache_invalidation_result", definition: "TEXT" },
    { name: "publication_status", definition: "TEXT" },
    { name: "created_at", definition: "TEXT" },
    { name: "error_details", definition: "TEXT" },
  ],
  notifications: [
    { name: "message", definition: "TEXT" },
    { name: "body", definition: "TEXT" },
    { name: "type", definition: "TEXT DEFAULT 'general'" },
    { name: "target_app", definition: "TEXT" },
    { name: "target_user", definition: "TEXT" },
    { name: "read_by", definition: "TEXT DEFAULT '[]'" },
    { name: "archived_by", definition: "TEXT DEFAULT '[]'" },
    { name: "deleted_by", definition: "TEXT DEFAULT '[]'" },
    { name: "created_at", definition: "TEXT" },
  ],
  fcm_tokens: [
    { name: "user_id", definition: "TEXT" },
    { name: "platform", definition: "TEXT DEFAULT 'web'" },
    { name: "user_agent", definition: "TEXT" },
    { name: "created_at", definition: "TEXT" },
    { name: "updated_at", definition: "TEXT" },
  ],
  fraud_reports: [
    { name: "app_name", definition: "TEXT" },
    { name: "user_id", definition: "TEXT" },
    { name: "reporter_name", definition: "TEXT" },
    { name: "email", definition: "TEXT" },
    { name: "description", definition: "TEXT" },
    { name: "screenshot_url", definition: "TEXT" },
    { name: "ip_address", definition: "TEXT" },
    { name: "device", definition: "TEXT" },
    { name: "browser", definition: "TEXT" },
    { name: "user_agent", definition: "TEXT" },
    { name: "app_version", definition: "TEXT" },
    { name: "status", definition: "TEXT DEFAULT 'Pending'" },
    { name: "created_at", definition: "TEXT" },
    { name: "updated_at", definition: "TEXT" },
  ],
  fraud_report_emails: [
    { name: "app_id", definition: "TEXT" },
    { name: "resend_email_id", definition: "TEXT" },
    { name: "error_message", definition: "TEXT" },
    { name: "admin_id", definition: "TEXT" },
    { name: "admin_email", definition: "TEXT" },
    { name: "sent_at", definition: "TEXT" },
  ],
  user_two_factor: [
    { name: "email", definition: "TEXT" },
    { name: "enabled", definition: "INTEGER DEFAULT 0" },
    { name: "method", definition: "TEXT DEFAULT 'totp'" },
    { name: "firebase_mfa_uid", definition: "TEXT" },
    { name: "active_secret_enc", definition: "TEXT" },
    { name: "pending_secret_enc", definition: "TEXT" },
    { name: "pending_expires_at", definition: "TEXT" },
    { name: "pending_created_at", definition: "TEXT" },
    { name: "last_used_step", definition: "INTEGER DEFAULT -1" },
    { name: "pending_last_used_step", definition: "INTEGER DEFAULT -1" },
    { name: "recovery_codes_json", definition: "TEXT DEFAULT '[]'" },
    { name: "recovery_codes_remaining", definition: "INTEGER DEFAULT 0" },
    { name: "failed_attempts", definition: "INTEGER DEFAULT 0" },
    { name: "locked_until", definition: "TEXT" },
    { name: "last_reauth_at", definition: "TEXT" },
    { name: "enrolled_at", definition: "TEXT" },
    { name: "updated_at", definition: "TEXT" },
  ],
  countdown_events: [
    { name: "slug", definition: "TEXT" },
    { name: "description", definition: "TEXT DEFAULT ''" },
    { name: "category", definition: "TEXT DEFAULT 'Custom events'" },
    { name: "timezone", definition: "TEXT DEFAULT 'UTC'" },
    { name: "completion_message", definition: "TEXT DEFAULT 'The countdown has ended!'" },
    { name: "theme", definition: "TEXT DEFAULT 'dark'" },
    { name: "gradient_preset", definition: "TEXT DEFAULT 'blue-purple'" },
    { name: "custom_gradient", definition: "TEXT DEFAULT ''" },
    { name: "background_color", definition: "TEXT DEFAULT '#0f172a'" },
    { name: "text_color", definition: "TEXT DEFAULT '#ffffff'" },
    { name: "accent_color", definition: "TEXT DEFAULT '#f59e0b'" },
    { name: "background_image_url", definition: "TEXT DEFAULT ''" },
    { name: "background_image_key", definition: "TEXT DEFAULT ''" },
    { name: "show_branding", definition: "INTEGER DEFAULT 1" },
    { name: "branding_text", definition: "TEXT DEFAULT 'Powered by Tonygists'" },
    { name: "branding_url", definition: "TEXT DEFAULT 'https://appstore.tonygists.name.ng'" },
    { name: "allowed_domains", definition: "TEXT DEFAULT '[\"*\"]'" },
    { name: "is_active", definition: "INTEGER DEFAULT 1" },
    { name: "published", definition: "INTEGER DEFAULT 0" },
    { name: "is_default", definition: "INTEGER DEFAULT 0" },
    { name: "scheduled_publish_at", definition: "TEXT" },
    { name: "created_by", definition: "TEXT DEFAULT ''" },
    { name: "updated_by", definition: "TEXT DEFAULT ''" },
    { name: "created_at", definition: "TEXT" },
    { name: "updated_at", definition: "TEXT" },
    { name: "published_at", definition: "TEXT" },
    { name: "version", definition: "INTEGER DEFAULT 1" },
  ],
  website_popups: [
    { name: "business_name", definition: "TEXT DEFAULT 'Tonygists App Store'" },
    { name: "banner_image_key", definition: "TEXT DEFAULT ''" },
    { name: "logo_key", definition: "TEXT DEFAULT ''" },
    { name: "email_subject", definition: "TEXT DEFAULT ''" },
    { name: "font_family", definition: "TEXT DEFAULT 'Plus Jakarta Sans'" },
    { name: "button_text_color", definition: "TEXT DEFAULT '#ffffff'" },
    { name: "border_radius", definition: "INTEGER DEFAULT 20" },
    { name: "popup_width", definition: "INTEGER DEFAULT 540" },
    { name: "popup_max_height", definition: "INTEGER DEFAULT 90" },
    { name: "overlay_opacity", definition: "INTEGER DEFAULT 68" },
    { name: "show_business_header", definition: "INTEGER DEFAULT 1" },
    { name: "open_in_new_tab", definition: "INTEGER DEFAULT 1" },
    { name: "close_on_backdrop", definition: "INTEGER DEFAULT 1" },
    { name: "close_on_escape", definition: "INTEGER DEFAULT 1" },
    { name: "created_by", definition: "TEXT DEFAULT ''" },
    { name: "updated_by", definition: "TEXT DEFAULT ''" },
    { name: "published_at", definition: "TEXT" },
    { name: "version", definition: "INTEGER DEFAULT 1" },
  ],
};

const CREATE_INDEX_STATEMENTS = [
  "CREATE INDEX IF NOT EXISTS idx_apps_package ON apps(package_name)",
  "CREATE INDEX IF NOT EXISTS idx_apps_slug ON apps(slug)",
  "CREATE INDEX IF NOT EXISTS idx_apps_category ON apps(category)",
  "CREATE INDEX IF NOT EXISTS idx_apps_updated ON apps(updated_at)",
  "CREATE INDEX IF NOT EXISTS idx_reviews_app ON reviews(app_id)",
  "CREATE INDEX IF NOT EXISTS idx_downloads_app ON downloads(app_id)",
  "CREATE INDEX IF NOT EXISTS idx_downloads_app_id ON downloads(app_id)",
  "CREATE INDEX IF NOT EXISTS idx_downloads_status ON downloads(status)",
  "CREATE INDEX IF NOT EXISTS idx_downloads_event_stage ON downloads(event_stage)",
  "CREATE INDEX IF NOT EXISTS idx_downloads_country ON downloads(country)",
  "CREATE INDEX IF NOT EXISTS idx_downloads_device_type ON downloads(device_type)",
  "CREATE INDEX IF NOT EXISTS idx_downloads_ip_created ON downloads(ip_address, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_downloads_created_at ON downloads(created_at)",
  "CREATE INDEX IF NOT EXISTS idx_downloads_session_id ON downloads(session_id)",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_dl_email_notif_dedup ON download_email_notifications(activity_id, recipient_email)",
  "CREATE INDEX IF NOT EXISTS idx_dl_email_notif_status ON download_email_notifications(status)",
  "CREATE INDEX IF NOT EXISTS idx_dl_email_notif_created ON download_email_notifications(created_at)",
  "CREATE INDEX IF NOT EXISTS idx_html_ad_events_ad ON html_ad_events(ad_id, event_type)",
  "CREATE INDEX IF NOT EXISTS idx_html_ad_events_created ON html_ad_events(created_at)",
  "CREATE INDEX IF NOT EXISTS idx_html_blocks_placement ON html_blocks(placement)",
  "CREATE INDEX IF NOT EXISTS idx_html_blocks_status ON html_blocks(status)",
  "CREATE INDEX IF NOT EXISTS idx_html_blocks_published ON html_blocks(published)",
  "CREATE INDEX IF NOT EXISTS idx_analytics_events_type ON analytics_events(event_type)",
  "CREATE INDEX IF NOT EXISTS idx_analytics_events_date ON analytics_events(reporting_date)",
  "CREATE INDEX IF NOT EXISTS idx_analytics_events_ts ON analytics_events(timestamp_ms)",
  "CREATE INDEX IF NOT EXISTS idx_analytics_events_app ON analytics_events(app_id)",
  "CREATE INDEX IF NOT EXISTS idx_analytics_events_visitor ON analytics_events(visitor_id)",
  "CREATE INDEX IF NOT EXISTS idx_dl_events_app ON analytics_download_events(app_id)",
  "CREATE INDEX IF NOT EXISTS idx_dl_events_date ON analytics_download_events(reporting_date)",
  "CREATE INDEX IF NOT EXISTS idx_publishing_audit_app_id ON publishing_audit_logs(app_id)",
  "CREATE INDEX IF NOT EXISTS idx_publishing_audit_created_at ON publishing_audit_logs(created_at)",
  "CREATE INDEX IF NOT EXISTS idx_fraud_reports_app ON fraud_reports(app_id)",
  "CREATE INDEX IF NOT EXISTS idx_fraud_reports_status ON fraud_reports(status)",
  "CREATE INDEX IF NOT EXISTS idx_fraud_reports_created_at ON fraud_reports(created_at)",
  "CREATE INDEX IF NOT EXISTS idx_fraud_report_emails_report ON fraud_report_emails(report_id)",
  "CREATE INDEX IF NOT EXISTS idx_fraud_report_emails_sent_at ON fraud_report_emails(sent_at)",
  "CREATE INDEX IF NOT EXISTS idx_email_logs_category ON email_logs(category)",
  "CREATE INDEX IF NOT EXISTS idx_email_logs_created_at ON email_logs(created_at)",
  "CREATE INDEX IF NOT EXISTS idx_auth_tokens_email_purpose ON auth_tokens(email, purpose)",
  "CREATE INDEX IF NOT EXISTS idx_r2_cleanup_queue_status ON r2_cleanup_queue(status)",
  "CREATE INDEX IF NOT EXISTS idx_r2_cleanup_queue_app ON r2_cleanup_queue(app_id)",
  "CREATE INDEX IF NOT EXISTS idx_r2_cleanup_audit_created ON r2_cleanup_audit_logs(created_at)",
  "CREATE INDEX IF NOT EXISTS idx_user_two_factor_email ON user_two_factor(email)",
  "CREATE INDEX IF NOT EXISTS idx_mfa_challenges_user ON mfa_challenges(user_id)",
  "CREATE INDEX IF NOT EXISTS idx_mfa_challenges_expires ON mfa_challenges(expires_at)",
  "CREATE INDEX IF NOT EXISTS idx_countdown_events_slug ON countdown_events(slug)",
  "CREATE INDEX IF NOT EXISTS idx_countdown_events_published ON countdown_events(published, is_active)",
  "CREATE INDEX IF NOT EXISTS idx_countdown_events_default ON countdown_events(is_default)",
  "CREATE INDEX IF NOT EXISTS idx_countdown_events_target_date ON countdown_events(target_date)",
  "CREATE INDEX IF NOT EXISTS idx_website_popups_status_updated ON website_popups(popup_status, updated_at)",
  "CREATE INDEX IF NOT EXISTS idx_website_popups_dates ON website_popups(start_date, end_date)",
  "CREATE INDEX IF NOT EXISTS idx_reviews_app_status ON reviews(app_id, status)",
  "CREATE INDEX IF NOT EXISTS idx_reviews_app_type ON reviews(app_id, review_type)",
  "CREATE INDEX IF NOT EXISTS idx_reviews_comment_hash ON reviews(app_id, comment_hash)",
  "CREATE INDEX IF NOT EXISTS idx_reviews_status_created ON reviews(status, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_reviews_job_id ON reviews(generation_job_id)",
  "CREATE INDEX IF NOT EXISTS idx_reviewer_names_norm ON reviewer_names(normalized_name)",
  "CREATE INDEX IF NOT EXISTS idx_reviewer_names_app ON reviewer_names(app_id)",
  "CREATE INDEX IF NOT EXISTS idx_review_jobs_status ON review_generation_jobs(status, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_apps_status_pub_vis_upd ON apps(status, published, visibility, updated_at)",
  "CREATE INDEX IF NOT EXISTS idx_apps_owner_id ON apps(owner_id)",
  "CREATE INDEX IF NOT EXISTS idx_apps_creator_id ON apps(creator_id)",
  "CREATE INDEX IF NOT EXISTS idx_apps_lower_id ON apps(LOWER(id))",
  "CREATE INDEX IF NOT EXISTS idx_apps_lower_slug ON apps(LOWER(slug))",
  "CREATE INDEX IF NOT EXISTS idx_apps_lower_pkg ON apps(LOWER(package_name))",
  "CREATE INDEX IF NOT EXISTS idx_users_updated_created ON users(updated_at, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_users_role ON users(role)",
  "CREATE INDEX IF NOT EXISTS idx_users_lower_email ON users(LOWER(email))",
  "CREATE INDEX IF NOT EXISTS idx_reviews_app_created ON reviews(app_id, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_reviews_lower_app_status ON reviews(LOWER(app_id), status)",
  "CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at)",
  "CREATE INDEX IF NOT EXISTS idx_notifications_target_app ON notifications(target_app)",
  "CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at)",
  "CREATE INDEX IF NOT EXISTS idx_sales_app_id ON sales(app_id)",
  "CREATE INDEX IF NOT EXISTS idx_app_backups_app_created ON app_backups(app_id, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_app_assets_app_type_hash ON app_assets(app_id, asset_type, sha256_hash)",
  "CREATE INDEX IF NOT EXISTS idx_app_assets_sha256 ON app_assets(sha256_hash)",
  "CREATE INDEX IF NOT EXISTS idx_analytics_events_app_type_ts ON analytics_events(app_id, event_type, timestamp_ms)",
  "CREATE INDEX IF NOT EXISTS idx_analytics_events_visitor_ts ON analytics_events(visitor_id, timestamp_ms)",
  "CREATE INDEX IF NOT EXISTS idx_analytics_events_type_ts ON analytics_events(event_type, timestamp_ms)",
  "CREATE INDEX IF NOT EXISTS idx_html_blocks_pub_status_upd ON html_blocks(published, status, updated_at)",
  "CREATE INDEX IF NOT EXISTS idx_fcm_tokens_user_id ON fcm_tokens(user_id)",
  "CREATE INDEX IF NOT EXISTS idx_pending_payments_user ON pending_payments(user_id)",
  "CREATE INDEX IF NOT EXISTS idx_premium_requests_status ON premium_requests(status)",
];

async function listExistingTables(db: D1Database): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")
    .all<{ name: string }>();
  return (results || []).map((r) => String(r.name)).filter(Boolean);
}

async function listTableColumns(db: D1Database, tableName: string): Promise<Set<string>> {
  const { results } = await db.prepare(`PRAGMA table_info(${tableName})`).all<{ name: string }>();
  return new Set((results || []).map((r) => String(r.name).toLowerCase()));
}

async function restoreEmptyAppsFromR2Catalog(db: D1Database, bucket: R2Bucket, logs: string[]): Promise<number> {
  const countRow = await db.prepare("SELECT COUNT(*) as cnt FROM apps").first<{ cnt: number }>();
  if (Number(countRow?.cnt || 0) > 0) {
    return 0;
  }

  let catObj: R2ObjectBody | null = null;
  try {
    catObj = await bucket.get("appstore/catalog.json");
  } catch (err: any) {
    logs.push(`[D1 Init] Could not check R2 appstore/catalog.json for empty-table backfill: ${err?.message || err}`);
    return 0;
  }
  if (!catObj) return 0;

  let parsed: any = null;
  try {
    parsed = await catObj.json();
  } catch (err: any) {
    logs.push(`[D1 Init] Invalid JSON in R2 appstore/catalog.json: ${err?.message || err}`);
    return 0;
  }

  const appsList = Array.isArray(parsed?.apps) ? parsed.apps : [];
  if (appsList.length === 0) return 0;

  let restored = 0;
  for (const a of appsList) {
    const id = String(a?.id || "").trim().toLowerCase();
    if (!id) continue;
    const nowIso = new Date().toISOString();
    const toJsonText = (val: any) => (typeof val === "string" ? val : JSON.stringify(Array.isArray(val) ? val : []));

    await db.prepare(`
      INSERT OR IGNORE INTO apps (
        id, name, slug, package_name, version, version_code, short_description, description,
        full_description, long_description, icon, icon_url, promo_banner, feature_graphic,
        screenshots, key_features, release_items, permissions_required, data_safety,
        developer, verified_developer, developer_email, contact_email, website_link,
        privacy_policy, terms_conditions, apk_object_key, apk_storage_path, apk_url,
        apk_file_size, file_size_bytes, apk_sha256, apk_mime_type, storage_type, apk_source,
        last_updated, updated_at, created_at, initial_release_date, downloads_count,
        download_requests_count, failed_downloads_count, average_rating, reviews_count,
        price, price_currency, is_free, is_featured, published, status, visibility,
        category, pricing, creator_id, uploaded_by, owner_id, min_android, target_android
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      )
    `).bind(
      id,
      a.name || id,
      a.slug || id,
      a.package_name || a.packageName || "",
      a.version || "1.0.0",
      Number(a.version_code || a.versionCode || 1),
      a.short_description || a.shortDescription || "",
      a.description || "",
      a.full_description || a.fullDescription || a.description || "",
      a.long_description || a.longDescription || a.description || "",
      a.icon || a.icon_url || a.iconUrl || "",
      a.icon_url || a.iconUrl || a.icon || "",
      a.promo_banner || a.promoBanner || "",
      a.feature_graphic || a.featureGraphic || "",
      toJsonText(a.screenshots),
      toJsonText(a.key_features ?? a.keyFeatures),
      toJsonText(a.release_items ?? a.releaseItems),
      toJsonText(a.permissions_required ?? a.permissionsRequired),
      toJsonText(a.data_safety ?? a.dataSafety),
      a.developer || "Tonygists",
      a.verified_developer || a.verifiedDeveloper ? 1 : 0,
      a.developer_email || a.developerEmail || "",
      a.contact_email || a.contactEmail || "",
      a.website_link || a.websiteLink || "",
      a.privacy_policy || a.privacyPolicy || "",
      a.terms_conditions || a.termsConditions || "",
      a.apk_object_key || a.apkObjectKey || a.apk_storage_path || a.apkStoragePath || "",
      a.apk_storage_path || a.apkStoragePath || a.apk_object_key || a.apkObjectKey || "",
      a.apk_url || a.apkUrl || `/api/apps/${id}/download`,
      a.apk_file_size || a.apkSize || a.apkFileSize || "",
      Number(a.file_size_bytes || a.fileSizeBytes || 0),
      a.apk_sha256 || a.apkSha256 || "",
      a.apk_mime_type || a.apkMimeType || "application/vnd.android.package-archive",
      a.storage_type || a.storageType || "r2",
      a.apk_source || a.apkSource || "r2",
      a.last_updated || a.lastUpdated || "",
      a.updated_at || a.updatedAt || nowIso,
      a.created_at || a.createdAt || nowIso,
      a.initial_release_date || a.initialReleaseDate || a.last_updated || a.lastUpdated || "",
      Number(a.downloads_count ?? a.downloadsCount ?? 0),
      Number(a.download_requests_count ?? a.downloadRequestsCount ?? 0),
      Number(a.failed_downloads_count ?? a.failedDownloadsCount ?? 0),
      Number(a.average_rating ?? a.averageRating ?? 5.0),
      Number(a.reviews_count ?? a.reviewsCount ?? 0),
      Number(a.price ?? 0.0),
      a.price_currency || a.priceCurrency || "USD",
      a.is_free === false || a.is_free === 0 ? 0 : 1,
      a.is_featured || a.isFeatured ? 1 : 0,
      a.published === false || a.published === 0 || a.published === "0" ? 0 : 1,
      a.status || "published",
      a.visibility || "public",
      a.category || "Utilities",
      a.pricing || "free",
      a.creator_id || a.creatorId || "",
      a.uploaded_by || a.uploadedBy || "",
      a.owner_id || a.ownerId || "",
      a.min_android || a.minAndroid || "Android 8.0 (Oreo)",
      a.target_android || a.targetAndroid || "Android 14 (U)"
    ).run();
    restored++;
  }

  if (restored > 0) {
    logs.push(`[D1 Init] Restored ${restored} existing app record(s) from R2 appstore/catalog.json into empty apps table using INSERT OR IGNORE.`);
  }
  return restored;
}

export async function inspectD1SchemaStatus(db: D1Database): Promise<{
  existingTables: string[];
  missingTables: string[];
  migrationVersion: number;
  ready: boolean;
}> {
  const existingTables = await listExistingTables(db);
  const existingSet = new Set(existingTables);
  const missingTables = REQUIRED_TABLES.filter((t) => !existingSet.has(t));

  let migrationVersion = 0;
  if (existingSet.has("schema_migrations")) {
    const row = await db
      .prepare("SELECT MAX(version) as ver FROM schema_migrations")
      .first<{ ver: number }>()
      .catch(() => null);
    migrationVersion = Number(row?.ver || 0);
  }

  return {
    existingTables,
    missingTables: [...missingTables],
    migrationVersion,
    ready: missingTables.length === 0 && migrationVersion >= SCHEMA_VERSION,
  };
}

/**
 * Validates connection, creates any missing tables/columns/indexes idempotently,
 * restores catalog records only if apps table was completely empty, and verifies all tables exist.
 * Throws if any required table fails to create or cannot be verified.
 */
export async function ensureD1DatabaseInitialized(
  db: D1Database,
  bucket?: R2Bucket | null,
  forceFullCheck = false
): Promise<D1InitReport> {
  const logs: string[] = [];
  if (!db) {
    throw new Error(
      `Cloudflare D1 database binding 'DB' (tonygists_db: ${EXPECTED_D1_DATABASE_ID}) is missing from environment.`
    );
  }

  // Zero-read fast path: reuse verified result per D1 binding instance within isolate
  if (!forceFullCheck) {
    const cached = verifiedD1Instances.get(db as unknown as object);
    if (cached && cached.ready) {
      return cached;
    }
    if (isD1QuotaCooldownActive()) {
      throw new Error("D1_ERROR: Your account has exceeded D1's free tier daily row read limit (cooldown active).");
    }
    const existingPromise = inflightD1Init.get(db as unknown as object);
    if (existingPromise) {
      return existingPromise;
    }
  }

  const runInit = async (): Promise<D1InitReport> => {
  // 1. Validate live D1 connection
  let ping: { ok: number } | null = null;
  try {
    ping = await db.prepare("SELECT 1 as ok").first<{ ok: number }>();
  } catch (err: any) {
    if (isD1QuotaError(err)) {
      recordD1QuotaError(err);
    }
    throw err;
  }
  if (ping?.ok !== 1) {
    throw new Error("Cloudflare D1 connection validation failed (SELECT 1 did not return ok=1).");
  }

  const beforeStatus = await inspectD1SchemaStatus(db);
  if (beforeStatus.ready && !forceFullCheck) {
    const fastReport: D1InitReport = {
      ready: true,
      initializedNow: false,
      existingTables: beforeStatus.existingTables,
      createdTables: [],
      addedColumns: [],
      missingTables: [],
      restoredFromR2Catalog: 0,
      logs: [`[D1 Init] All ${REQUIRED_TABLES.length} tables verified (schema v${beforeStatus.migrationVersion}).`],
    };
    verifiedD1Instances.set(db as unknown as object, fastReport);
    return fastReport;
  }

  const beforeSet = new Set(beforeStatus.existingTables);
  const createdTables: string[] = [];
  const addedColumns: string[] = [];

  // 2. Execute CREATE TABLE IF NOT EXISTS for every required table
  for (const tableName of REQUIRED_TABLES) {
    const ddl = CREATE_TABLE_STATEMENTS[tableName];
    try {
      await db.prepare(ddl).run();
      if (!beforeSet.has(tableName)) {
        createdTables.push(tableName);
        logs.push(`[D1 Migration] Created missing table: ${tableName}`);
      }
    } catch (err: any) {
      const msg = err?.message || String(err);
      logs.push(`[D1 Migration ERROR] Failed creating table '${tableName}': ${msg}`);
      console.error(`[D1 Migration ERROR] Failed creating table '${tableName}':`, msg);
      throw new Error(`D1 migration failed creating table '${tableName}': ${msg}`);
    }
  }

  // 3. Inspect existing tables and add any missing columns safely (no destructive ops)
  for (const [tableName, expectedCols] of Object.entries(EXPECTED_COLUMNS)) {
    const currentCols = await listTableColumns(db, tableName);
    for (const col of expectedCols) {
      if (!currentCols.has(col.name.toLowerCase())) {
        try {
          await db.prepare(`ALTER TABLE ${tableName} ADD COLUMN ${col.name} ${col.definition}`).run();
          addedColumns.push(`${tableName}.${col.name}`);
          logs.push(`[D1 Migration] Added missing column: ${tableName}.${col.name}`);
        } catch (err: any) {
          const msg = err?.message || String(err);
          if (!/duplicate column name/i.test(msg)) {
            logs.push(`[D1 Migration ERROR] Failed adding column '${tableName}.${col.name}': ${msg}`);
            throw new Error(`D1 migration failed adding column '${tableName}.${col.name}': ${msg}`);
          }
        }
      }
    }
  }

  // 4. Create all required indexes idempotently
  for (const idxSql of CREATE_INDEX_STATEMENTS) {
    try {
      await db.prepare(idxSql).run();
    } catch (err: any) {
      const msg = err?.message || String(err);
      logs.push(`[D1 Migration ERROR] Failed creating index (${idxSql}): ${msg}`);
      throw new Error(`D1 migration failed creating index: ${msg}`);
    }
  }

  // 5. Strict post-migration verification of every required table
  const afterTables = await listExistingTables(db);
  const afterSet = new Set(afterTables);
  const stillMissing = REQUIRED_TABLES.filter((t) => !afterSet.has(t));
  if (stillMissing.length > 0) {
    throw new Error(
      `D1 schema verification failed after migration. Missing required table(s): ${stillMissing.join(", ")}`
    );
  }

  // 5b. Backfill any blank Android compatibility fields across all existing apps
  await db
    .prepare("UPDATE apps SET min_android = 'Android 8.0 (Oreo)' WHERE min_android IS NULL OR TRIM(min_android) = ''")
    .run()
    .catch(() => {});
  await db
    .prepare("UPDATE apps SET target_android = 'Android 14 (U)' WHERE target_android IS NULL OR TRIM(target_android) = ''")
    .run()
    .catch(() => {});

  // Normalize blank/invalid roles safely without altering existing authorized roles
  await db
    .prepare("UPDATE users SET role = 'user' WHERE role IS NULL OR LOWER(TRIM(role)) NOT IN ('user', 'developer', 'admin', 'super_admin')")
    .run()
    .catch(() => {});
  await db
    .prepare("UPDATE users SET role = 'super_admin', is_premium = 1 WHERE LOWER(TRIM(email)) = 'tonygiststv@gmail.com'")
    .run()
    .catch(() => {});

  // 5c. Non-destructive backfill of legacy kv_documents fraud_reports into fraud_reports table
  try {
    await db
      .prepare("UPDATE fraud_reports SET created_at = NULL WHERE LOWER(TRIM(COALESCE(created_at, ''))) = 'invalid date'")
      .run()
      .catch(() => {});

    const { results: kvFraudRows } = await db
      .prepare("SELECT id, data, updated_at FROM kv_documents WHERE collection = 'fraud_reports'")
      .all<{ id: string; data: string; updated_at?: string }>()
      .catch(() => ({ results: [] as Array<{ id: string; data: string; updated_at?: string }> }));

    let migratedFraudCount = 0;
    for (const kvRow of kvFraudRows || []) {
      let parsed: Record<string, any> = {};
      try {
        parsed = kvRow.data ? JSON.parse(kvRow.data) : {};
      } catch {
        parsed = {};
      }
      const id = String(parsed.id || kvRow.id || "").trim();
      if (!id) continue;
      // Only migrate rows that actually look like fraud reports (skip broken status-only stubs unless no app_id)
      const createdAtIso = normalizeToIsoTimestamp(pickFraudReportTimestamp(parsed));
      const updatedAtIso = normalizeToIsoTimestamp(parsed.updated_at ?? parsed.updatedAt ?? kvRow.updated_at) || createdAtIso;
      const status = normalizeFraudStatus(parsed.status);

      await db
        .prepare(`
          INSERT OR IGNORE INTO fraud_reports (
            id, app_id, app_name, user_id, reporter_name, email, reason, description,
            screenshot_url, ip_address, device, browser, user_agent, app_version,
            status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .bind(
          id,
          String(parsed.app_id || parsed.appId || ""),
          String(parsed.app_name || parsed.appName || ""),
          String(parsed.user_id || parsed.userId || "guest"),
          String(parsed.reporter_name || parsed.reporterName || ""),
          String(parsed.email || ""),
          String(parsed.reason || "Other"),
          String(parsed.description || ""),
          String(parsed.screenshot_url || parsed.screenshotUrl || ""),
          String(parsed.ip_address || parsed.ipAddress || ""),
          String(parsed.device || ""),
          String(parsed.browser || ""),
          String(parsed.user_agent || parsed.userAgent || parsed.device || ""),
          String(parsed.app_version || parsed.appVersion || ""),
          status,
          createdAtIso,
          updatedAtIso
        )
        .run()
        .catch(() => {});
      migratedFraudCount++;
    }
    if (migratedFraudCount > 0) {
      logs.push(`[D1 Migration] Backfilled ${migratedFraudCount} legacy fraud report record(s) into fraud_reports table.`);
    }
  } catch (err: any) {
    logs.push(`[D1 Migration Warning] Fraud report backfill note: ${err?.message || err}`);
  }

  // 6. If apps table is empty and R2 catalog exists, backfill existing records safely via INSERT OR IGNORE
  let restoredFromR2Catalog = 0;
  if (bucket) {
    restoredFromR2Catalog = await restoreEmptyAppsFromR2Catalog(db, bucket, logs);
  }

  // Backfill legacy reviews safely so existing ratings remain published and classified accurately
  try {
    await db
      .prepare(
        `UPDATE reviews
         SET reviewer_name = COALESCE(NULLIF(reviewer_name, ''), NULLIF(user_name, ''), 'Verified User'),
             review_type = CASE WHEN COALESCE(review_type, '') = '' THEN (CASE WHEN is_editorial = 1 THEN 'editorial' ELSE 'customer' END) ELSE review_type END,
             status = CASE WHEN COALESCE(status, '') = '' THEN 'published' ELSE status END
         WHERE reviewer_name IS NULL OR reviewer_name = '' OR review_type IS NULL OR review_type = '' OR status IS NULL OR status = ''`
      )
      .run()
      .catch(() => {});
  } catch {}

  // Quarantine any legacy published robotic/metadata reviews out of public display (move to draft; never fabricate or overwrite genuine customer reviews)
  try {
    const pubRes = await db
      .prepare("SELECT id, app_id, comment, review_type, ai_generated, is_editorial, editorial_title FROM reviews WHERE status = 'published'")
      .all()
      .catch(() => ({ results: [] }));
    const affectedApps = new Set<string>();
    let quarantined = 0;
    const nowCleanup = new Date().toISOString();
    for (const r of (pubRes?.results || []) as any[]) {
      if (
        isRoboticMetadataReview(r.comment, {
          reviewType: r.review_type,
          aiGenerated: r.ai_generated,
          isEditorial: r.is_editorial,
          editorialTitle: r.editorial_title,
        })
      ) {
        await db
          .prepare(
            "UPDATE reviews SET status = 'draft', editorial_title = CASE WHEN LOWER(COALESCE(editorial_title,'')) IN ('system-generated editorial','') OR LOWER(COALESCE(editorial_title,'')) LIKE 'our editorial team takes a closer look%' THEN 'Sample Review' ELSE editorial_title END, updated_at = ? WHERE id = ?"
          )
          .bind(nowCleanup, String(r.id))
          .run()
          .catch(() => {});
        affectedApps.add(String(r.app_id || ""));
        quarantined++;
      }
    }
    if (quarantined > 0) {
      for (const appId of affectedApps) {
        if (!appId) continue;
        const agg: any = await db
          .prepare("SELECT COUNT(*) AS cnt, ROUND(AVG(rating), 1) AS avg_rating FROM reviews WHERE LOWER(app_id) = LOWER(?) AND status = 'published'")
          .bind(appId)
          .first()
          .catch(() => null);
        const cnt = Number(agg?.cnt || 0);
        const avg = cnt > 0 ? Number(agg?.avg_rating || 5.0) : 5.0;
        await db
          .prepare("UPDATE apps SET reviews_count = ?, average_rating = ? WHERE LOWER(id) = LOWER(?)")
          .bind(cnt, avg, appId)
          .run()
          .catch(() => {});
      }
      logs.push(`[D1 Migration] Moved ${quarantined} legacy robotic/metadata review(s) to draft across ${affectedApps.size} app(s).`);
    }
  } catch {}

  // 7. Record applied migration version
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `INSERT OR REPLACE INTO schema_migrations (id, version, name, applied_at, tables_count)
       VALUES (?, ?, ?, ?, ?)`
    )
    .bind("0011_auto_review_generator", SCHEMA_VERSION, "Complete Tonygists App Store D1 Schema + Auto Review Generator", nowIso, afterTables.length)
    .run();

  logs.push(
    `[D1 Migration] Schema v${SCHEMA_VERSION} verified (${afterTables.length} tables, ${createdTables.length} created, ${addedColumns.length} columns added).`
  );
  console.log(logs.join("\n"));

  const finalReport: D1InitReport = {
    ready: true,
    initializedNow: createdTables.length > 0 || addedColumns.length > 0 || beforeStatus.migrationVersion < SCHEMA_VERSION,
    existingTables: afterTables,
    createdTables,
    addedColumns,
    missingTables: [],
    restoredFromR2Catalog,
    logs,
  };
  verifiedD1Instances.set(db as unknown as object, finalReport);
  return finalReport;
  };

  if (forceFullCheck) {
    return runInit().catch((err) => {
      if (isD1QuotaError(err)) recordD1QuotaError(err);
      throw err;
    });
  }

  const p = runInit()
    .finally(() => {
      inflightD1Init.delete(db as unknown as object);
    })
    .catch((err) => {
      if (isD1QuotaError(err)) recordD1QuotaError(err);
      throw err;
    });
  inflightD1Init.set(db as unknown as object, p);
  return p;
}
