/**
 * Shared Server/Worker Download Tracking, Device/Geo Detection & Email Alert Utilities
 * Pure Web-standard TypeScript — works in Cloudflare Workers, Express/Node.js, and tests.
 * Never invents missing device or location info; falls back honestly to "Unknown" / "Unavailable".
 */

export const DEFAULT_DOWNLOAD_ALERT_RECIPIENT = "tonygiststv@tonygistsmail.name.ng";
export const DOWNLOAD_ALERT_SUBJECT = "Tonygists App Store – New App Download Activity";

export type DownloadEventStage =
  | "clicked"
  | "started"
  | "link_opened"
  | "completed"
  | "failed";

export interface DownloadNotificationSettings {
  enabled: boolean;
  recipientEmail: string;
  notifyOnClick: boolean;
  notifyOnStarted: boolean;
  notifyOnLinkOpened: boolean;
  notifyOnCompleted: boolean;
  notifyOnFailed: boolean;
  retentionDays: number;
  maskIpInExports: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_DOWNLOAD_NOTIFICATION_SETTINGS: DownloadNotificationSettings = {
  enabled: true,
  recipientEmail: DEFAULT_DOWNLOAD_ALERT_RECIPIENT,
  notifyOnClick: true,
  notifyOnStarted: false,
  notifyOnLinkOpened: false,
  notifyOnCompleted: false,
  notifyOnFailed: true,
  retentionDays: 90,
  maskIpInExports: false,
};

export interface ParsedDeviceInfo {
  deviceType: string; // e.g. "Android", "iPhone", "iPad", "Windows", "Mac", "Tablet", "Linux", "Smart TV", "Unknown"
  deviceCategory: "Mobile" | "Tablet" | "Desktop" | "TV" | "Unknown";
  deviceBrand: string;
  deviceModel: string;
  os: string;
  osVersion: string;
  browser: string;
  browserVersion: string;
}

export interface RequestVisitorMetadata {
  ipAddress: string;
  countryCode: string;
  country: string;
  region: string;
  city: string;
  referrer: string;
  userAgent: string;
  device: ParsedDeviceInfo;
}

export interface DownloadActivityRecord {
  id: string;
  sessionId?: string;
  appId: string;
  appName: string;
  appCategory: string;
  packageName?: string;
  version?: string;
  userId?: string;
  userEmail?: string;
  visitorType: "registered" | "guest";
  ipAddress: string;
  countryCode: string;
  country: string;
  region: string;
  city: string;
  deviceType: string;
  deviceCategory?: string;
  deviceBrand: string;
  deviceModel: string;
  os: string;
  osVersion: string;
  browser: string;
  browserVersion: string;
  userAgent: string;
  referrer: string;
  downloadType: "internal_r2" | "external_link" | "local";
  status: DownloadEventStage;
  eventStage: DownloadEventStage;
  activityDate: string;
  activityTime: string;
  bytesTransferred?: number;
  fileSizeBytes?: number;
  errorMessage?: string;
  emailStatus?: "pending" | "sent" | "failed" | "skipped";
  isSuspicious?: boolean;
  suspiciousReason?: string;
  createdAt: string;
  completedAt?: string | null;
  updatedAt?: string;
}

const REGION_DISPLAY = (() => {
  try {
    if (typeof Intl !== "undefined" && typeof (Intl as any).DisplayNames === "function") {
      return new Intl.DisplayNames(["en"], { type: "region" });
    }
  } catch {}
  return null;
})();

export function resolveCountryName(countryCode?: string | null): string {
  const code = String(countryCode || "").trim().toUpperCase();
  if (!code || code === "XX" || code === "T1" || code === "ZZ" || code.length !== 2) {
    return "Unknown";
  }
  try {
    const resolved = REGION_DISPLAY?.of(code);
    if (resolved && resolved.toUpperCase() !== code) return resolved;
  } catch {}
  return code;
}

/**
 * Parses a raw User-Agent string strictly without fabricating hardware models or OS versions.
 */
export function parseServerUserAgent(uaRaw?: string | null): ParsedDeviceInfo {
  const ua = String(uaRaw || "").trim();
  if (!ua) {
    return {
      deviceType: "Unknown",
      deviceCategory: "Unknown",
      deviceBrand: "Unknown",
      deviceModel: "Unavailable",
      os: "Unknown",
      osVersion: "",
      browser: "Unknown",
      browserVersion: "",
    };
  }

  // OS & OS Version
  let os = "Unknown";
  let osVersion = "";
  const androidMatch = ua.match(/Android\s+([0-9]+(?:\.[0-9]+){0,2})/i);
  const iosMatch = ua.match(/(?:iPhone|iPad|iPod).*?OS\s+([0-9_]+)/i);
  const winMatch = ua.match(/Windows NT\s+([0-9.]+)/i);
  const macMatch = ua.match(/Mac OS X\s+([0-9_]+)/i);
  const chromeOsMatch = ua.match(/CrOS\s+[^\s]+\s+([0-9.]+)/i);

  if (androidMatch) {
    os = "Android";
    osVersion = androidMatch[1] || "";
  } else if (iosMatch) {
    os = /iPad/i.test(ua) ? "iPadOS" : "iOS";
    osVersion = (iosMatch[1] || "").replace(/_/g, ".");
  } else if (/Windows/i.test(ua)) {
    os = "Windows";
    const ntMap: Record<string, string> = {
      "10.0": "10/11",
      "6.3": "8.1",
      "6.2": "8",
      "6.1": "7",
    };
    osVersion = winMatch ? (ntMap[winMatch[1]] || winMatch[1]) : "";
  } else if (macMatch) {
    os = "macOS";
    osVersion = (macMatch[1] || "").replace(/_/g, ".");
  } else if (chromeOsMatch) {
    os = "ChromeOS";
    osVersion = chromeOsMatch[1] || "";
  } else if (/Linux/i.test(ua)) {
    os = "Linux";
  }

  // Browser & Version (check specific Chromium derivatives before Chrome/Safari)
  let browser = "Unknown";
  let browserVersion = "";
  const edgeMatch = ua.match(/EdgA?\/([0-9.]+)/i);
  const operaMatch = ua.match(/(?:OPR|Opera)\/([0-9.]+)/i);
  const samsungMatch = ua.match(/SamsungBrowser\/([0-9.]+)/i);
  const firefoxMatch = ua.match(/(?:Firefox|FxiOS)\/([0-9.]+)/i);
  const chromeMatch = ua.match(/(?:Chrome|CriOS)\/([0-9.]+)/i);
  const safariMatch = ua.match(/Version\/([0-9.]+).*Safari/i);

  if (edgeMatch) {
    browser = "Edge";
    browserVersion = edgeMatch[1] || "";
  } else if (operaMatch) {
    browser = "Opera";
    browserVersion = operaMatch[1] || "";
  } else if (samsungMatch) {
    browser = "Samsung Internet";
    browserVersion = samsungMatch[1] || "";
  } else if (firefoxMatch) {
    browser = "Firefox";
    browserVersion = firefoxMatch[1] || "";
  } else if (chromeMatch && !/Edg/i.test(ua)) {
    browser = "Chrome";
    browserVersion = chromeMatch[1] || "";
  } else if (safariMatch) {
    browser = "Safari";
    browserVersion = safariMatch[1] || "";
  } else if (/bot|crawler|spider|curl|wget/i.test(ua)) {
    browser = /curl/i.test(ua) ? "curl" : /wget/i.test(ua) ? "wget" : "Automated Client";
  }

  // Device Type, Category, Brand & Model
  let deviceType = "Unknown";
  let deviceCategory: ParsedDeviceInfo["deviceCategory"] = "Unknown";
  let deviceBrand = "Unknown";
  let deviceModel = "Unavailable";

  if (/smart-tv|googletv|appletv|hbbtv|tizen|webos|netcast/i.test(ua)) {
    deviceType = "Smart TV";
    deviceCategory = "TV";
  } else if (/iPad/i.test(ua)) {
    deviceType = "Tablet";
    deviceCategory = "Tablet";
    deviceBrand = "Apple";
    deviceModel = "iPad";
  } else if (/iPhone/i.test(ua)) {
    deviceType = "iPhone";
    deviceCategory = "Mobile";
    deviceBrand = "Apple";
    deviceModel = "iPhone";
  } else if (/Android/i.test(ua)) {
    const isMobile = /Mobile/i.test(ua);
    deviceType = isMobile ? "Android" : "Tablet";
    deviceCategory = isMobile ? "Mobile" : "Tablet";

    // Parse Android model from "; <Model> Build/" or "; <Model>)"
    const buildModelMatch = ua.match(/Android\s+[0-9.]+;\s*([^;)]+?)\s+Build\//i);
    const rawModel = buildModelMatch ? buildModelMatch[1].trim() : "";
    if (rawModel && rawModel.toUpperCase() !== "K") {
      deviceModel = rawModel.slice(0, 60);
    }

    if (/SM-[A-Za-z0-9]+|SAMSUNG/i.test(ua)) {
      deviceBrand = "Samsung";
      if (deviceModel === "Unavailable") {
        const sm = ua.match(/SM-[A-Za-z0-9]+/i);
        if (sm) deviceModel = sm[0];
      }
    } else if (/TECNO/i.test(ua)) {
      deviceBrand = "TECNO";
    } else if (/Infinix/i.test(ua)) {
      deviceBrand = "Infinix";
    } else if (/itel/i.test(ua)) {
      deviceBrand = "itel";
    } else if (/Redmi|POCO|Mi\s|Xiaomi/i.test(ua)) {
      deviceBrand = "Xiaomi";
    } else if (/Pixel/i.test(ua)) {
      deviceBrand = "Google";
    } else if (/HUAWEI|HONOR/i.test(ua)) {
      deviceBrand = /HONOR/i.test(ua) ? "HONOR" : "Huawei";
    } else if (/OPPO|CPH\d+/i.test(ua)) {
      deviceBrand = "OPPO";
    } else if (/vivo|V\d{4}/i.test(ua)) {
      deviceBrand = "vivo";
    } else if (/OnePlus/i.test(ua)) {
      deviceBrand = "OnePlus";
    } else if (/Motorola|moto\s/i.test(ua)) {
      deviceBrand = "Motorola";
    } else if (/Nokia/i.test(ua)) {
      deviceBrand = "Nokia";
    } else if (/realme|RMX\d+/i.test(ua)) {
      deviceBrand = "realme";
    }
  } else if (/Windows/i.test(ua)) {
    deviceType = "Windows";
    deviceCategory = "Desktop";
    deviceBrand = "PC";
    deviceModel = "Windows PC";
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    deviceType = "Mac";
    deviceCategory = "Desktop";
    deviceBrand = "Apple";
    deviceModel = "Mac";
  } else if (/CrOS/i.test(ua)) {
    deviceType = "Chromebook";
    deviceCategory = "Desktop";
    deviceBrand = "Google";
    deviceModel = "Chromebook";
  } else if (/Linux/i.test(ua)) {
    deviceType = "Linux";
    deviceCategory = "Desktop";
    deviceModel = "Linux Desktop";
  }

  return {
    deviceType,
    deviceCategory,
    deviceBrand,
    deviceModel,
    os,
    osVersion,
    browser,
    browserVersion,
  };
}

function getHeaderCaseInsensitive(headers: any, name: string): string {
  if (!headers) return "";
  if (typeof headers.get === "function") {
    return String(headers.get(name) || "").trim();
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      return Array.isArray(v) ? String(v[0] || "").trim() : String(v || "").trim();
    }
  }
  return "";
}

function sanitizeIp(raw: string): string {
  const cleaned = String(raw || "").split(",")[0].trim().replace(/^::ffff:/i, "");
  if (!cleaned) return "Unavailable";
  // Basic IPv4 / IPv6 sanity check so untrusted garbage is never persisted as an IP
  if (/^[0-9a-fA-F.:]{3,45}$/.test(cleaned)) {
    return cleaned;
  }
  return "Unavailable";
}

function sanitizeReferrer(raw: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "Unavailable";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString().slice(0, 300);
    }
  } catch {
    if (trimmed.startsWith("/")) {
      return trimmed.slice(0, 300);
    }
  }
  return "Unavailable";
}

/**
 * Extracts visitor IP, geolocation, device, OS, and browser strictly from trusted Cloudflare
 * headers/request.cf metadata and direct socket remote address (never trusts spoofed client headers).
 */
export function extractTrustedRequestMetadata(opts: {
  headers: any;
  cf?: Record<string, any> | null;
  socketRemoteAddress?: string | null;
  fallbackReferrer?: string | null;
}): RequestVisitorMetadata {
  const { headers, cf, socketRemoteAddress, fallbackReferrer } = opts;

  // Trusted Cloudflare IP header first; otherwise Node direct socket address.
  // We intentionally ignore arbitrary visitor-supplied X-Client-IP / X-Originating-IP headers.
  const cfIp = getHeaderCaseInsensitive(headers, "cf-connecting-ip");
  const rawIp = cfIp || String(socketRemoteAddress || "").trim();
  const ipAddress = sanitizeIp(rawIp);

  // Country strictly from Cloudflare metadata / CF-IPCountry header
  const rawCountryCode = String(
    cf?.country || getHeaderCaseInsensitive(headers, "cf-ipcountry") || ""
  ).trim().toUpperCase();
  const countryCode = rawCountryCode && rawCountryCode !== "XX" && rawCountryCode !== "T1" && rawCountryCode.length === 2
    ? rawCountryCode
    : "";
  const country = resolveCountryName(countryCode);

  const rawRegion = String(
    cf?.region ||
    cf?.regionCode ||
    getHeaderCaseInsensitive(headers, "cf-region") ||
    getHeaderCaseInsensitive(headers, "cf-region-code") ||
    ""
  ).trim();
  const region = rawRegion ? rawRegion.slice(0, 100) : "Unavailable";

  const rawCity = String(
    cf?.city ||
    getHeaderCaseInsensitive(headers, "cf-ipcity") ||
    ""
  ).trim();
  const city = rawCity ? rawCity.slice(0, 100) : "Unavailable";

  const userAgent = getHeaderCaseInsensitive(headers, "user-agent").slice(0, 500);
  const referrer = sanitizeReferrer(
    getHeaderCaseInsensitive(headers, "referer") || String(fallbackReferrer || "")
  );

  return {
    ipAddress,
    countryCode: countryCode || "XX",
    country,
    region,
    city,
    referrer,
    userAgent,
    device: parseServerUserAgent(userAgent),
  };
}

export function formatActivityDateAndTime(isoTimestamp: string): { date: string; time: string } {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) {
    return { date: "Unavailable", time: "Unavailable" };
  }
  try {
    const date = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Lagos",
      year: "numeric",
      month: "short",
      day: "2-digit",
    }).format(d);
    const time = new Intl.DateTimeFormat("en-US", {
      timeZone: "Africa/Lagos",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }).format(d) + " WAT";
    return { date, time };
  } catch {
    return {
      date: d.toISOString().slice(0, 10),
      time: d.toISOString().slice(11, 19) + " UTC",
    };
  }
}

export function formatStageLabel(stage: DownloadEventStage | string): string {
  switch (stage) {
    case "clicked":
      return "Clicked";
    case "started":
      return "Download Started";
    case "link_opened":
      return "Download link opened";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    default:
      return String(stage || "Clicked");
  }
}

export function formatDeviceSummary(rec: {
  deviceType?: string;
  deviceBrand?: string;
  deviceModel?: string;
}): string {
  const dtype = rec.deviceType && rec.deviceType !== "Unknown" ? rec.deviceType : "Unknown";
  const parts: string[] = [dtype];
  const brand = rec.deviceBrand && rec.deviceBrand !== "Unknown" ? rec.deviceBrand : "";
  const model = rec.deviceModel && rec.deviceModel !== "Unavailable" ? rec.deviceModel : "";
  if (brand && model && !model.toLowerCase().includes(brand.toLowerCase())) {
    parts.push(`(${brand} ${model})`);
  } else if (model && model.toLowerCase() !== dtype.toLowerCase()) {
    parts.push(`(${model})`);
  } else if (brand && brand.toLowerCase() !== dtype.toLowerCase()) {
    parts.push(`(${brand})`);
  }
  return parts.join(" ");
}

export function formatOsSummary(os?: string, osVersion?: string): string {
  const base = os && os !== "Unknown" ? os : "Unknown";
  if (base === "Unknown") return "Unknown";
  return osVersion ? `${base} ${osVersion}` : base;
}

export function formatBrowserSummary(browser?: string, browserVersion?: string): string {
  const base = browser && browser !== "Unknown" ? browser : "Unknown";
  if (base === "Unknown") return "Unknown";
  return browserVersion ? `${base} ${browserVersion}` : base;
}

export function formatLocationSummary(region?: string, city?: string): string {
  const parts = [city, region].filter((p) => p && p !== "Unavailable" && p !== "Unknown");
  return parts.length > 0 ? parts.join(", ") : "Unavailable";
}

/**
 * Formats the exact administrator download alert email required by Tonygists App Store.
 */
export function formatDownloadAlertEmail(record: DownloadActivityRecord): {
  subject: string;
  text: string;
  title: string;
  subtitle: string;
} {
  const deviceInfo = formatDeviceSummary(record);
  const osInfo = formatOsSummary(record.os, record.osVersion);
  const browserInfo = formatBrowserSummary(record.browser, record.browserVersion);
  const locationInfo = formatLocationSummary(record.region, record.city);
  const activityLabel = formatStageLabel(record.eventStage || record.status);
  const dt = record.activityDate && record.activityTime
    ? { date: record.activityDate, time: record.activityTime }
    : formatActivityDateAndTime(record.createdAt);

  const lines = [
    "TONYGISTS APP STORE ADMINISTRATION",
    "",
    "A visitor has interacted with an app download button.",
    "",
    `App Name: ${record.appName || record.appId}`,
    `App ID: ${record.appId}`,
    `App Category: ${record.appCategory || "Unavailable"}`,
    `Visitor: ${record.visitorType === "registered" ? `Registered User${record.userEmail ? ` (${record.userEmail})` : ""}` : "Guest"}`,
    `Device: ${deviceInfo}`,
    `Operating System: ${osInfo}`,
    `Country: ${record.country || "Unknown"}`,
    `Region/City: ${locationInfo}`,
    `IP Address: ${record.ipAddress || "Unavailable"}`,
    `Browser: ${browserInfo}`,
    `Referring Page: ${record.referrer || "Unavailable"}`,
    `Activity: ${activityLabel}`,
    `Date: ${dt.date}`,
    `Time: ${dt.time}`,
    `Activity ID: ${record.id}`,
    ...(record.errorMessage ? [`Error Detail: ${record.errorMessage}`] : []),
    ...(record.isSuspicious ? [`Notice: Flagged for repeated activity (${record.suspiciousReason || "High frequency"})`] : []),
    "",
    "Note: IP-based country, region, and city values are approximate and not an exact physical address.",
    "",
    "Please log in to your Tonygists App Store administration dashboard to view the complete activity details.",
  ];

  return {
    subject: DOWNLOAD_ALERT_SUBJECT,
    title: "TONYGISTS APP STORE ADMINISTRATION",
    subtitle: `${activityLabel} • ${record.appName || record.appId} (${record.id})`,
    text: lines.join("\n"),
  };
}

export function sanitizeDownloadNotificationSettings(
  raw: any,
  updatedBy?: string
): DownloadNotificationSettings {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const candidateEmail = String(raw?.recipientEmail || DEFAULT_DOWNLOAD_ALERT_RECIPIENT).trim().toLowerCase();
  const recipientEmail = emailRegex.test(candidateEmail)
    ? candidateEmail
    : DEFAULT_DOWNLOAD_ALERT_RECIPIENT;
  const retentionNum = Math.round(Number(raw?.retentionDays));
  const retentionDays = Number.isFinite(retentionNum)
    ? Math.min(365, Math.max(7, retentionNum))
    : 90;

  return {
    enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : true,
    recipientEmail,
    notifyOnClick: raw?.notifyOnClick !== undefined ? Boolean(raw.notifyOnClick) : true,
    notifyOnStarted: Boolean(raw?.notifyOnStarted),
    notifyOnLinkOpened: Boolean(raw?.notifyOnLinkOpened),
    notifyOnCompleted: Boolean(raw?.notifyOnCompleted),
    notifyOnFailed: raw?.notifyOnFailed !== undefined ? Boolean(raw.notifyOnFailed) : true,
    retentionDays,
    maskIpInExports: Boolean(raw?.maskIpInExports),
    updatedAt: new Date().toISOString(),
    ...(updatedBy ? { updatedBy } : raw?.updatedBy ? { updatedBy: String(raw.updatedBy) } : {}),
  };
}

export function shouldNotifyForStage(
  settings: DownloadNotificationSettings,
  stage: DownloadEventStage
): boolean {
  if (!settings.enabled) return false;
  switch (stage) {
    case "clicked":
      return settings.notifyOnClick;
    case "started":
      return settings.notifyOnStarted;
    case "link_opened":
      return settings.notifyOnLinkOpened;
    case "completed":
      return settings.notifyOnCompleted;
    case "failed":
      return settings.notifyOnFailed;
    default:
      return false;
  }
}

export function maskIpAddress(ip?: string): string {
  const clean = String(ip || "").trim();
  if (!clean || clean === "Unavailable" || clean === "Unknown") return "Unavailable";
  if (clean.includes(".")) {
    const parts = clean.split(".");
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.xxx`;
  }
  if (clean.includes(":")) {
    const parts = clean.split(":");
    return `${parts.slice(0, 3).join(":")}:xxxx`;
  }
  return "Masked";
}

export function escapeCsvCell(value: unknown): string {
  let str = String(value ?? "");
  // Guard against spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Simple in-memory sliding-window rate limiter safe for both Node and Workers.
 */
const rateLimitBuckets = new Map<string, number[]>();

export function checkSlidingRateLimit(
  key: string,
  maxEvents: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const cutoff = now - windowMs;
  const list = (rateLimitBuckets.get(key) || []).filter((t) => t > cutoff);
  if (list.length >= maxEvents) {
    rateLimitBuckets.set(key, list);
    return false;
  }
  list.push(now);
  rateLimitBuckets.set(key, list);
  // Periodic pruning
  if (rateLimitBuckets.size > 5000) {
    for (const [k, ts] of rateLimitBuckets.entries()) {
      const fresh = ts.filter((t) => t > cutoff);
      if (fresh.length === 0) rateLimitBuckets.delete(k);
      else rateLimitBuckets.set(k, fresh);
    }
  }
  return true;
}
