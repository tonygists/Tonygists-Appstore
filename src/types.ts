/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface AboutInfoItem {
  id: string;
  label: string;
  value: string;
  isLink?: boolean;
  linkUrl?: string;
}

export interface SecurityPointItem {
  id: string;
  text: string;
}

export interface PrivacyPolicySection {
  id: string;
  title: string;
  content: string;
}

export interface AboutInfoSettings {
  aboutTitle: string;
  aboutItems: AboutInfoItem[];
  securityTitle: string;
  securityPoints: SecurityPointItem[];
  pwaTitle: string;
  pwaDescription: string;
  pwaBadgeText: string;
  showPublicSeoLinks?: boolean;
  customSeoPageUrl?: string;
  customSeoPageTitle?: string;
  showPublicPrivacyPolicy?: boolean;
  customPrivacyPolicyUrl?: string;
  customPrivacyPolicyTitle?: string;
  privacyPolicyEffectiveDate?: string;
  privacyPolicyLastUpdated?: string;
  privacyPolicyIntro?: string;
  privacyPolicyCommitment?: string;
  privacyPolicySections?: PrivacyPolicySection[];
}

export interface AppMediaItem {
  id: string;
  appId: string;
  type: "screenshot" | "feature_graphic" | "icon" | "promo_banner";
  storagePath: string;
  url: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  createdAt: string;
}

export interface AppReleaseItem {
  id?: string;
  appId?: string;
  versionName: string;
  versionCode: number;
  apkStoragePath: string;
  apkDownloadUrl: string;
  apkSize: string;
  fileSizeBytes?: number;
  sha256?: string;
  releaseDate: string;
  whatsNew?: string;
  changelog?: string;
  targetAndroid?: string;
  minAndroid?: string;
}

export interface AppDetails {
  id: string;
  name: string;
  developer: string;
  verifiedDeveloper: boolean;
  category: AppCategory;
  version: string;
  lastUpdated: string;
  initialReleaseDate?: string;
  apkSize: string;
  minAndroid: string;
  targetAndroid: string;
  downloadsCount: number;
  downloadRequestsCount?: number;
  completedDownloadsCount?: number;
  failedDownloadsCount?: number;
  averageRating: number;
  reviewsCount: number;
  price: number;
  isFree: boolean;
  screenshots: string[];
  promoBanner: string;
  featureGraphic: string;
  shortDescription: string;
  description: string;
  keyFeatures: string[];
  changelog: string;
  permissionsRequired: string[];
  dataSafety: string[];
  privacyPolicy: string;
  termsConditions: string;
  developerEmail?: string;
  uploadedBy?: string;
  ownerId?: string;
  createdBy?: string;
  contactEmail: string;
  websiteLink: string;
  published: boolean;
  status?: string;
  visibility?: string;
  publishedAt?: any;
  moreAppsFromDeveloper?: string[]; // App IDs
  createdAt: string;
  updatedAt?: string;
  packageName?: string;
  versionCode?: number;
  versionName?: string;
  targetSdk?: string;
  minSdk?: string;
  appLabel?: string;
  isManuallyEdited?: boolean;
  googleDriveFileId?: string;
  apkUrl?: string;
  apkStoragePath?: string;
  apkSource?: "internal" | "external" | "r2" | string;
  apkFileName?: string;
  icon?: string;
  iconUrl?: string;
  iconStoragePath?: string;
  featureGraphicStoragePath?: string;
  promoBannerStoragePath?: string;
  mediaItems?: AppMediaItem[];
  releaseItems?: AppReleaseItem[];
  slug?: string;
  isFeatured?: boolean;
  playStoreStatus?: "Not Published" | "Pending Review" | "Published to Internal" | "Published to Production" | "Published";
  playStoreUrl?: string;
  playStoreTrack?: "internal" | "alpha" | "beta" | "production";
  playStorePublishedAt?: string;
  priceCurrency?: "USD" | "NGN";
  tags?: string[];
  forceUpdateLastUpdated?: boolean;
  apkObjectKey?: string;
  storageType?: string;
  isWebApk?: boolean;
  apkSha256?: string;
  [key: string]: any;
}

export interface PlayStoreSettings {
  serviceAccountJson: string;
  developerAccountId: string;
  packageNamePrefix: string;
  defaultTrack: "internal" | "alpha" | "beta" | "production";
  autoPublishNewApps: boolean;
  contactEmail: string;
}

export const AppCategory = {
  PRODUCTIVITY: "Productivity",
  EDUCATION: "Education and Learning",
  ENTERTAINMENT: "Entertainment",
  SOCIAL: "Communication and Social",
  FINANCE: "Business and Finance",
  SECURITY: "Security and Privacy",
  UTILITIES: "Utilities and Tools",
  GAMES: "Games",
  MEDIA: "Media and Music",
  PHOTOGRAPHY: "Photography and Creativity",
  HEALTH: "Health and Lifestyle",
  AI: "Artificial Intelligence",
} as const;

export type AppCategory = (typeof AppCategory)[keyof typeof AppCategory] | string;

export function normalizeStoreCategory(rawCategory?: string | null): AppCategory {
  const val = String(rawCategory || "").trim();
  if (!val) return AppCategory.UTILITIES;
  const lower = val.toLowerCase();
  if (lower === "productivity") return AppCategory.PRODUCTIVITY;
  if (lower === "education" || lower === "education and learning" || lower === "learning") return AppCategory.EDUCATION;
  if (lower === "entertainment") return AppCategory.ENTERTAINMENT;
  if (
    lower === "social & communication" ||
    lower === "communication and social" ||
    lower === "communication" ||
    lower === "social"
  ) {
    return AppCategory.SOCIAL;
  }
  if (lower === "finance" || lower === "business" || lower === "business and finance") return AppCategory.FINANCE;
  if (lower === "security" || lower === "privacy" || lower === "security and privacy") return AppCategory.SECURITY;
  if (lower === "utilities" || lower === "tools" || lower === "utilities and tools") return AppCategory.UTILITIES;
  if (lower === "games" || lower === "game") return AppCategory.GAMES;
  if (lower === "media" || lower === "music" || lower === "media and music" || lower === "audio") return AppCategory.MEDIA;
  if (lower === "photography" || lower === "creativity" || lower === "photography and creativity") {
    return AppCategory.PHOTOGRAPHY;
  }
  if (lower === "health" || lower === "lifestyle" || lower === "health and lifestyle") return AppCategory.HEALTH;
  if (lower === "ai" || lower === "artificial intelligence") return AppCategory.AI;
  return val;
}

export interface AdminPrivileges {
  canPublishApps: boolean;
  canEditOtherApps: boolean; // if false, can only edit apps uploaded by themselves
  canDeleteApps: boolean;
  canManageUsers: boolean;
  canManageCoupons: boolean;
  canBroadcastNotifications: boolean;
  canManagePaymentApis?: boolean;
  canManageAboutSection: boolean;
  canManagePlayStore: boolean;
  canManageStorageCleanup?: boolean;
}

export type ApkVersionStatus = "uploading" | "uploaded" | "published" | "archived" | "failed" | "Current" | "Backup" | string;

export interface ApkVersionRecord {
  id: string;
  appId: string;
  appName: string;
  packageName?: string;
  versionName: string;
  versionCode: number;
  storagePath: string;
  downloadUrl: string;
  fileSize: string;
  fileSizeBytes?: number;
  uploadedAt: string;
  uploadedBy?: string;
  uploaderEmail?: string;
  status: ApkVersionStatus;
  isCurrent: boolean;
  isBackup?: boolean;
  categoryTag?: "Current" | "Backup" | "Old" | "Abandoned" | "Unreferenced";
  whatsNew?: string;
  changelog?: string;
  minAndroid?: string;
  targetAndroid?: string;
  sha256?: string;
}

export interface StorageRetentionSettings {
  keepCurrentApk: true; // Always ON: only current/new/updated APK is retained
  keepPreviousApk: boolean; // Default false: all old APKs are deleted automatically
  automaticOldApkCleanup: boolean; // Default true: automated purge on APK upload or update
  deleteFailedUploadsAfterHours: number; // e.g. 24 hours
  deleteOldApksOlderThanDays: number; // e.g. 0 or 30 days
  retentionMaxOldVersionsToKeep: number; // e.g. 0: only new/updated APK remains
  updatedAt?: string;
  updatedBy?: string;
}

export interface StorageCleanupScanItem {
  id: string;
  fileKey: string;
  storagePath: string;
  fileName: string;
  appId?: string;
  appName?: string;
  versionName?: string;
  versionCode?: number;
  sizeBytes: number;
  sizeFormatted: string;
  category: "Current" | "Backup" | "Old" | "Abandoned" | "Unreferenced";
  isProtected: boolean;
  safeToDelete: boolean;
  protectionReason?: string;
  lastModified?: string;
  uploadedAt?: string;
  source: "firestore_apk_version" | "firestore_uploaded_file" | "disk_upload" | "firebase_storage";
}

export interface StorageCleanupScanResult {
  totalApkStorageBytes: number;
  totalApkStorageFormatted: string;
  totalStorageFormatted?: string;
  totalApkFilesCount: number;
  totalApkFiles?: number;
  currentApksCount: number;
  previousApksCount: number;
  backupApksCount?: number;
  oldApksCount: number;
  eligibleOldApksCount?: number;
  abandonedCount: number;
  abandonedUploadsCount?: number;
  unreferencedCount: number;
  recoverableStorageBytes: number;
  recoverableStorageFormatted: string;
  reclaimableStorageFormatted?: string;
  largestFiles: StorageCleanupScanItem[];
  oldestFiles: StorageCleanupScanItem[];
  allFiles: StorageCleanupScanItem[];
  items?: StorageCleanupScanItem[];
  scannedAt: string;
}

export interface StorageCleanupAuditLog {
  id: string;
  deletedFilePath: string;
  appId?: string;
  appName?: string;
  version?: string;
  versionName?: string;
  fileSize: string;
  fileSizeBytes: number;
  deletedBy: string;
  deletedByEmail: string;
  deletionTimestamp: string;
  deletionReason: string;
  cleanupType: "automatic_post_publish" | "manual_admin_cleanup" | "scheduled_abandoned_cleanup" | "single_apk_delete";
  status: "success" | "failed";
}

export interface UserProfile {
  uid: string;
  id?: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: "admin" | "user" | "super_admin" | "developer";
  adminPrivileges?: AdminPrivileges;
  permissions?: {
    publishApps?: boolean;
    editOtherDevelopersApps?: boolean;
    deleteApps?: boolean;
    manageUsersRoles?: boolean;
    generateCoupons?: boolean;
    broadcastPushNotifications?: boolean;
    editAbout?: boolean;
    managePlayStoreSeo?: boolean;
    [key: string]: boolean | undefined;
  };
  wishlist: string[]; // array of app IDs
  downloads: string[]; // array of app IDs
  emailVerified?: boolean;
  isPremium?: boolean;
  verifiedDeveloper?: boolean;
  developerName?: string;
  bio?: string;
  website?: string;
  createdAt?: string;
  updatedAt?: string;
  premiumSince?: string;
  purchases: {
    appId: string;
    purchaseId: string;
    purchaseDate: string;
    pricePaid: number;
    currency: "NGN" | "USD";
    paymentGateway: string;
    couponCode?: string;
    owned?: boolean;
    downloadAllowed?: boolean;
  }[];
}

export interface Review {
  id: string;
  appId: string;
  userId: string;
  userName: string;
  reviewerName?: string;
  userPhoto?: string;
  userEmail?: string;
  rating: number;
  comment: string;
  createdAt: string;
  updatedAt?: string;
  helpfulCount?: number;
  helpfulUsers?: string[];
  isEditorial?: boolean;
  editorialTitle?: string;
  reviewType?: "customer" | "editorial" | "ai_editorial" | "system_editorial";
  aiGenerated?: boolean;
  isRoboticLegacy?: boolean;
  status?: "draft" | "pending" | "published" | "rejected";
  writingStyle?: string;
  language?: string;
  commentHash?: string;
  generationJobId?: string;
  approvedAt?: string | null;
  approvedBy?: string | null;
}

export interface Coupon {
  id?: string;
  code: string;
  discountPercent: number; // e.g. 50 for 50% off, 100 for free promo
  isActive: boolean;
  maxUses?: number;
  usedCount: number;
}

export interface SalesRecord {
  id: string;
  appId: string;
  appName: string;
  userId: string;
  userEmail: string;
  pricePaid: number;
  currency: "NGN" | "USD";
  purchaseDate: string;
  paymentGateway: string;
  couponCode?: string;
}

export interface DownloadRecord {
  id: string;
  appId: string;
  appName: string;
  userId?: string;
  downloadDate: string;
  ipAddress?: string;
  country?: string;
  userAgent?: string;
  status?: "requested" | "completed" | "failed" | string;
  version?: string;
  packageName?: string;
}

export interface SystemNotification {
  id: string;
  title: string;
  message: string;
  body?: string;
  type?: string;
  target_app?: string;
  target_user?: string;
  appId?: string;
  createdAt?: string;
  created_at: string;
  is_read?: boolean;
  is_archived?: boolean;
  isReadBy?: string[];
  read_by?: string[];
  deleted_by?: string[];
  archived_by?: string[];
}

export interface FraudReport {
  id: string;
  app_id: string;
  app_name?: string;
  user_id?: string;
  reporter_name?: string;
  email?: string;
  reason: "Malware" | "Fake App" | "Copyright Violation" | "Spam" | "Offensive Content" | "Scam/Fraud" | "Other" | string;
  description: string;
  screenshot_url?: string;
  ip_address?: string;
  device?: string;
  browser?: string;
  user_agent?: string;
  status: "Pending" | "Reviewing" | "Resolved" | "Rejected";
  created_at?: string | null;
  createdAt?: string | null;
  submitted_at?: string | null;
  updated_at?: string | null;
  updatedAt?: string | null;
  app_version?: string;
  email_count?: number;
}

export interface FraudReportEmailLog {
  id: string;
  report_id: string;
  app_id?: string;
  recipient_email: string;
  sender_email: string;
  subject: string;
  message: string;
  status: "Sent" | "Failed";
  resend_email_id?: string | null;
  error_message?: string | null;
  admin_id?: string | null;
  admin_email?: string | null;
  sent_at: string;
}

export interface StoreNotification {
  id: string;
  title: string;
  message: string;
  type: string;
  target_app?: string;
  target_user?: string;
  is_read?: boolean;
  is_archived?: boolean;
  created_at: string;
  read_by?: string[];
  deleted_by?: string[];
  archived_by?: string[];
}

export interface UserNotification {
  notification_id: string;
  user_id: string;
  is_read: boolean;
  is_deleted?: boolean;
  is_archived?: boolean;
}

export interface PremiumPlan {
  id: string;
  name: string;
  price: number;
  currency: "NGN" | "USD";
  duration: string; // e.g. "lifetime" | "1_year" | "6_months" | "3_months" | "1_month" | "custom"
  durationLabel: string; // e.g. "Lifetime Access", "1 Year", "1 Month"
  description?: string;
  features?: string[];
  isPopular?: boolean;
  isActive?: boolean;
}

export interface PaymentGatewaySettings {
  isLiveMode: boolean;
  stripePublicKey: string;
  stripeSecretKey: string;
  paypalClientId: string;
  paypalSecret: string;
  paystackPublicKey: string;
  paystackSecretKey: string;
  flutterwavePublicKey: string;
  flutterwaveEncryptionKey: string;
  bankAccounts?: Array<{
    id: string;
    bankName: string;
    accountName: string;
    accountNumber: string;
  }>;
  baseCurrency?: string;
  localCurrency?: string;
  exchangeRate?: number;
  premiumPrice?: number;
  premiumPlans?: PremiumPlan[];
}

export interface PremiumRequest {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  amount: number;
  amountUsd?: number;
  paymentGateway: "bank_transfer" | "paystack";
  bankAccountDetails?: string;
  reference: string;
  status: "pending" | "approved" | "rejected" | "revoked";
  createdAt: string;
  updatedAt?: string;
}

export interface PendingPayment {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  appId?: string; // If present, it's an app purchase; if null, it's a Premium Upgrade
  appName?: string;
  amount: number; // in NGN
  amountUsd?: number; // in USD
  paymentGateway: "bank_transfer";
  bankAccountDetails?: string;
  reference: string;
  receiptUrl: string;
  status: "pending" | "approved" | "rejected";
  remarks?: string;
  adminRemark?: string;
  isPremiumUpgrade?: boolean;
  senderName?: string;
  senderNotes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface HtmlBlockAuditLog {
  action: string;
  performed_by: string;
  timestamp: string;
}

export interface HtmlBlock {
  id: string;
  title: string;
  name?: string;
  html_code: string;
  htmlContent?: string;
  placement:
    | "top_of_dashboard"
    | "below_welcome"
    | "between_listings"
    | "sidebar"
    | "dedicated_section"
    | "header"
    | "top_of_page"
    | "homepage"
    | "between_content"
    | "footer"
    | "custom_page"
    | string;
  placementLocation?: string;
  status: "active" | "inactive" | "paused" | string;
  published: boolean;
  visibility?: "published" | "draft" | string;
  device_target?: "all" | "desktop" | "mobile" | string;
  deviceTarget?: "all" | "desktop" | "mobile" | string;
  start_date?: string | null;
  startDate?: string | null;
  expiry_date?: string | null;
  expiryDate?: string | null;
  impressions_count?: number;
  impressionsCount?: number;
  clicks_count?: number;
  clicksCount?: number;
  created_by: string;
  created_at: string;
  updated_at: string;
  published_at?: string | null;
  audit_logs?: HtmlBlockAuditLog[];
}

export interface AppSummary {
  id: string; // matches appId
  appId: string;
  appName: string;
  summary: string;
  source: "ai" | "smart_fallback" | "manual" | "description_fallback";
  isAiGenerated: boolean;
  model?: string;
  appVersion?: string;
  characterCount?: number;
  outdated?: boolean;
  createdAt: string;
  updatedAt: string;
  lastGeneratedBy?: string;
}

export interface AiErrorLog {
  id: string;
  appId: string;
  appName: string;
  userId?: string;
  userEmail?: string;
  errorType: "QUOTA_EXCEEDED" | "RATE_LIMIT" | "API_ERROR" | "TIMEOUT" | "MODEL_NOT_FOUND" | "CONFIG_ERROR" | "NETWORK_ERROR" | "SERVICE_DISABLED" | string;
  errorMessage: string;
  rawError?: string;
  model?: string;
  timestamp: string;
  promptPreview?: string;
}

export interface AiSummarySettings {
  enabled: boolean;
  model: string;
  showBadge: boolean;
  enableSmartFallback: boolean;
  maxSummaryTokens?: number;
  lastUpdated?: string;
  updatedBy?: string;
}

export type AnalyticsEventType = 
  | "page_view" 
  | "app_view" 
  | "app_download"
  | "app_install"
  | "download_click"
  | "download_served"
  | "download_failed"
  | "search" 
  | "session_start" 
  | "session_end" 
  | "registration"
  | "login"
  | "visitor_ping";

export interface AnalyticsEvent {
  eventId: string;
  eventType: AnalyticsEventType;
  timestamp: string; // ISO 8601
  dateStr: string;   // e.g. "Aug 28, 2026"
  timeStr: string;   // e.g. "8:30 PM"
  visitorId: string; // formatted e.g. "TG-10482"
  sessionId: string;
  userId?: string | null;
  userEmail?: string | null;
  ipAddress: string;
  country: string;
  countryCode?: string;
  region?: string;
  city?: string;
  network?: string;
  isp?: string;
  deviceType: "Mobile" | "Desktop" | "Tablet" | "TV" | "Unknown";
  deviceManufacturer?: string;
  deviceModel?: string;
  operatingSystem: string;
  operatingSystemVersion?: string;
  browser: string;
  browserVersion?: string;
  screenResolution?: string;
  language?: string;
  referrer?: string;
  pageUrl: string;
  pageTitle: string;
  appId?: string | null;
  appName?: string | null;
  packageName?: string;
  version?: string;
  outcome?: string;
  reportingDate?: string;
  userAgent?: string;
  metadata?: Record<string, any>;
}

export interface LiveVisitorSession {
  sessionId: string;
  visitorId: string;
  currentPage: string;
  pageTitle: string;
  country: string;
  countryCode?: string;
  city?: string;
  deviceType: string;
  deviceModel?: string;
  operatingSystem: string;
  browser: string;
  ipAddress: string;
  firstSeen: string;
  lastActive: string;
  activeSeconds: number;
}

export interface VisitorSummary {
  visitorId: string;
  firstVisit: string;
  lastActivity: string;
  totalVisits: number;
  totalPageViews: number;
  totalDownloads: number;
  country: string;
  countryCode?: string;
  city?: string;
  deviceType: string;
  deviceModel?: string;
  operatingSystem: string;
  browser: string;
  network?: string;
  ipAddress: string;
  pageUrl?: string;
  isOnline: boolean;
  history?: AnalyticsEvent[];
}

export interface StoreAnalyticsOverviewData {
  totalVisitors: number;
  uniqueVisitors: number;
  totalPageViews: number;
  totalAppDownloads: number;
  registeredUsers?: number;
  newUserRegistrations?: number;
  activeUsers?: number;
  appInstallations?: number;
  visitorsToday: number;
  downloadsToday: number;
  visitorsThisWeek: number;
  downloadsThisWeek: number;
  visitorsThisMonth: number;
  downloadsThisMonth: number;
  conversionRate: number; // percentage (downloads / visitors)
  realtimeActiveVisitors: number;
  periodLabel?: string;
  timeRange?: string;
  startDate?: string;
  endDate?: string;
  timezone?: string;
  timeSeries: {
    date: string;
    label: string;
    visitors: number;
    pageViews: number;
    downloads: number;
  }[];
  chartData?: {
    date: string;
    label: string;
    visitors: number;
    pageViews: number;
    downloads: number;
  }[];
  topCountries: { country: string; countryCode: string; count: number; percentage: number }[];
  topDevices: { device: string; count: number; percentage: number }[];
  topOperatingSystems: { os: string; count: number; percentage: number }[];
  topBrowsers: { browser: string; count: number; percentage: number }[];
  mostVisitedPages: { path: string; title: string; views: number; uniqueVisitors: number }[];
  mostDownloadedApps: { appId: string; appName: string; downloads: number; icon?: string }[];
  networkBreakdown: { network: string; count: number }[];
  r2StorageStats?: {
    totalObjects: number;
    totalSizeBytes: number;
    totalSizeFormatted: string;
    apksCount: number;
    mediaCount: number;
    estimatedBandwidthFormatted: string;
    bucketName: string;
    lastSynced: string;
  };
  lastUpdated: string;
}

export type CountdownCategory =
  | "Christmas"
  | "New Year"
  | "Easter"
  | "Birthdays"
  | "Wedding anniversaries"
  | "Church programmes"
  | "Conferences"
  | "Product launches"
  | "School examinations"
  | "Special occasions"
  | "Custom events"
  | string;

export type CountdownThemeMode = "dark" | "light";

export type CountdownGradientPreset =
  | "blue-purple"
  | "purple-pink"
  | "pink-orange"
  | "orange-gold"
  | "blue-gold"
  | "aurora-spectrum"
  | "custom";

export interface CountdownEvent {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: CountdownCategory;
  targetDate: string; // ISO 8601 UTC timestamp
  timezone: string;
  completionMessage: string;
  theme: CountdownThemeMode;
  gradientPreset: CountdownGradientPreset;
  customGradient?: string;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  backgroundImageUrl?: string;
  backgroundImageKey?: string;
  showBranding: boolean;
  brandingText: string;
  brandingUrl: string;
  allowedDomains: string[]; // e.g. ["*"] or ["appstore.tonygists.name.ng", "*.tonygists.name.ng"]
  isActive: boolean;
  published: boolean;
  isDefault: boolean;
  scheduledPublishAt?: string | null;
  createdBy?: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string | null;
  version: number;
}

export type PopupActionType = "website" | "email" | "phone";

export type PopupStatus = "published" | "draft" | "disabled";

export type PopupEffectiveStatus = PopupStatus | "expired" | "scheduled";

export type PopupDisplayFrequency = "once_per_session" | "once_per_visitor" | "every_visit";

export interface WebsitePopup {
  id: string;
  title: string;
  businessName: string;
  headline: string;
  description: string;
  bannerImage: string;
  bannerImageKey?: string;
  logo: string;
  logoKey?: string;
  buttonText: string;
  buttonActionType: PopupActionType;
  buttonDestination: string;
  emailSubject: string;
  popupStatus: PopupStatus;
  effectiveStatus?: PopupEffectiveStatus;
  displayDelay: number; // seconds
  displayFrequency: PopupDisplayFrequency;
  startDate?: string | null;
  endDate?: string | null;
  backgroundColor: string;
  buttonColor: string;
  buttonTextColor: string;
  textColor: string;
  fontFamily: string;
  borderRadius: number;
  popupWidth: number;
  popupMaxHeight: number;
  overlayOpacity: number;
  showBusinessHeader: boolean;
  openInNewTab: boolean;
  closeOnBackdrop: boolean;
  closeOnEscape: boolean;
  createdBy?: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string | null;
  version: number;
}


