/**
 * @license
 * SPDX-License-Identifier: Apache-2.5
 * Tonygists App Store - Privacy-Compliant Real-Time Analytics & Telemetry Engine
 * Features:
 * - Full client-side telemetry (Device, OS, Browser, Screen, Language, Referrer, URL, Title, Visitor & Session IDs)
 * - Cloudflare R2 backup & sync
 * - Duplicate download avoidance
 * - Asynchronous & non-blocking execution (Beacon / Keepalive)
 * - Failsafe: Never prevents page visits or app downloads
 */

import { AnalyticsEvent, AnalyticsEventType } from "../types";

let isInitialized = false;
let heartbeatTimer: any = null;
let lastTrackedPath: string = "";
let lastTrackedTime: number = 0;

// Download deduplication cache: `${visitorId}_${appId}` -> timestamp
const recentDownloadsMap = new Map<string, number>();
const DOWNLOAD_DEDUP_WINDOW_MS = 25 * 1000; // 25 seconds debounce window for accidental rapid double clicks

/**
 * Generates or retrieves a persistent anonymous visitor ID formatted as TG-XXXXX
 * Consistent with requirements (e.g. "Visitor #TG-10482")
 */
export function getVisitorId(): string {
  if (typeof window === "undefined") return "TG-00000";
  try {
    let vid = localStorage.getItem("tg_visitor_id");
    if (!vid || !vid.startsWith("TG-")) {
      // Generate clean 5-digit id
      const num = Math.floor(10000 + Math.random() * 90000);
      vid = `TG-${num}`;
      localStorage.setItem("tg_visitor_id", vid);
    }
    return vid;
  } catch {
    return "TG-10482";
  }
}

/**
 * Generates or retrieves session ID for current browser tab
 */
export function getSessionId(): string {
  if (typeof window === "undefined") return "ses_server";
  try {
    let sid = sessionStorage.getItem("tg_session_id");
    if (!sid) {
      sid = `ses_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 8)}`;
      sessionStorage.setItem("tg_session_id", sid);
    }
    return sid;
  } catch {
    return `ses_anon_${Date.now()}`;
  }
}

/**
 * Intelligent Client Device, Hardware Manufacturer, OS, and Browser Parser
 */
export function parseClientTelemetry(): {
  deviceType: "Mobile" | "Desktop" | "Tablet" | "TV" | "Unknown";
  deviceManufacturer?: string;
  deviceModel?: string;
  operatingSystem: string;
  operatingSystemVersion?: string;
  browser: string;
  browserVersion?: string;
  screenResolution: string;
  language: string;
} {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      deviceType: "Desktop",
      operatingSystem: "Unknown",
      browser: "Unknown",
      screenResolution: "1920x1080",
      language: "en"
    };
  }

  const ua = navigator.userAgent || "";
  const screenResolution = `${window.screen?.width || 0}x${window.screen?.height || 0}`;
  const language = navigator.language || (navigator as any).userLanguage || "en";

  // 1. Device Type
  let deviceType: "Mobile" | "Desktop" | "Tablet" | "TV" | "Unknown" = "Desktop";
  if (/smart-tv|googletv|appletv|hbbtv|pov_tv|netcast.tv/i.test(ua)) {
    deviceType = "TV";
  } else if (/iPad|tablet|(android(?!.*mobile))/i.test(ua)) {
    deviceType = "Tablet";
  } else if (/Mobile|Android|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    deviceType = "Mobile";
  }

  // 2. Hardware Manufacturer & Model
  let deviceManufacturer = "Generic";
  let deviceModel = "";

  if (/iPhone/i.test(ua)) {
    deviceManufacturer = "Apple";
    deviceModel = "iPhone";
  } else if (/iPad/i.test(ua)) {
    deviceManufacturer = "Apple";
    deviceModel = "iPad";
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    deviceManufacturer = "Apple";
    deviceModel = "Mac";
  } else if (/SM-[A-Za-z0-9]+/i.test(ua)) {
    deviceManufacturer = "Samsung";
    const match = ua.match(/SM-[A-Za-z0-9]+/i);
    deviceModel = match ? match[0] : "Galaxy";
  } else if (/SAMSUNG/i.test(ua)) {
    deviceManufacturer = "Samsung";
    deviceModel = "Galaxy";
  } else if (/TECNO/i.test(ua)) {
    deviceManufacturer = "Tecno";
    const match = ua.match(/TECNO\s+([A-Za-z0-9_-]+)/i);
    deviceModel = match ? `Tecno ${match[1]}` : "Tecno Mobile";
  } else if (/Infinix/i.test(ua)) {
    deviceManufacturer = "Infinix";
    const match = ua.match(/Infinix\s+([A-Za-z0-9_-]+)/i);
    deviceModel = match ? `Infinix ${match[1]}` : "Infinix Hot/Note";
  } else if (/Redmi|POCO|Mi\s/i.test(ua)) {
    deviceManufacturer = "Xiaomi";
    const match = ua.match(/(Redmi[A-Za-z0-9_\s]+|POCO[A-Za-z0-9_\s]+)/i);
    deviceModel = match ? match[0].trim() : "Redmi";
  } else if (/Pixel/i.test(ua)) {
    deviceManufacturer = "Google";
    const match = ua.match(/Pixel\s?[0-9a-zA-Z\s]+/i);
    deviceModel = match ? match[0].trim() : "Pixel";
  } else if (/HUAWEI|HONOR/i.test(ua)) {
    deviceManufacturer = "Huawei";
    deviceModel = "Huawei Phone";
  } else if (/OPPO/i.test(ua)) {
    deviceManufacturer = "Oppo";
    deviceModel = "Oppo";
  } else if (/vivo/i.test(ua)) {
    deviceManufacturer = "Vivo";
    deviceModel = "Vivo";
  } else if (/Windows/i.test(ua)) {
    deviceManufacturer = "PC";
    deviceModel = "Desktop/Laptop";
  }

  // 3. Operating System & Version
  let operatingSystem = "Unknown";
  let operatingSystemVersion = "";

  if (/Android\s([0-9.]+)/i.test(ua)) {
    operatingSystem = "Android";
    const match = ua.match(/Android\s([0-9.]+)/i);
    if (match) operatingSystemVersion = match[1];
  } else if (/iPhone OS\s([0-9_]+)/i.test(ua)) {
    operatingSystem = "iOS";
    const match = ua.match(/iPhone OS\s([0-9_]+)/i);
    if (match) operatingSystemVersion = match[1].replace(/_/g, ".");
  } else if (/Windows NT 10.0/i.test(ua)) {
    operatingSystem = "Windows";
    operatingSystemVersion = "10/11";
  } else if (/Windows NT/i.test(ua)) {
    operatingSystem = "Windows";
    operatingSystemVersion = "NT";
  } else if (/Mac OS X\s([0-9_]+)/i.test(ua)) {
    operatingSystem = "macOS";
    const match = ua.match(/Mac OS X\s([0-9_]+)/i);
    if (match) operatingSystemVersion = match[1].replace(/_/g, ".");
  } else if (/CrOS/i.test(ua)) {
    operatingSystem = "Chrome OS";
  } else if (/Linux/i.test(ua)) {
    operatingSystem = "Linux";
  }

  // 4. Browser & Version
  let browser = "Other";
  let browserVersion = "";

  if (/SamsungBrowser\/([0-9.]+)/i.test(ua)) {
    browser = "Samsung Internet";
    const match = ua.match(/SamsungBrowser\/([0-9.]+)/i);
    if (match) browserVersion = match[1];
  } else if (/Edg\/([0-9.]+)/i.test(ua)) {
    browser = "Edge";
    const match = ua.match(/Edg\/([0-9.]+)/i);
    if (match) browserVersion = match[1];
  } else if (/OPR\/([0-9.]+)|Opera\/([0-9.]+)/i.test(ua)) {
    browser = "Opera";
    const match = ua.match(/(?:OPR|Opera)\/([0-9.]+)/i);
    if (match) browserVersion = match[1];
  } else if (/Chrome\/([0-9.]+)/i.test(ua) && !/Edg|OPR|SamsungBrowser/i.test(ua)) {
    browser = "Chrome";
    const match = ua.match(/Chrome\/([0-9.]+)/i);
    if (match) browserVersion = match[1];
  } else if (/Firefox\/([0-9.]+)/i.test(ua)) {
    browser = "Firefox";
    const match = ua.match(/Firefox\/([0-9.]+)/i);
    if (match) browserVersion = match[1];
  } else if (/Safari\/([0-9.]+)/i.test(ua) && !/Chrome|CriOS/i.test(ua)) {
    browser = "Safari";
    const match = ua.match(/Version\/([0-9.]+)/i);
    if (match) browserVersion = match[1];
  } else if (/UCBrowser\/([0-9.]+)/i.test(ua)) {
    browser = "UC Browser";
    const match = ua.match(/UCBrowser\/([0-9.]+)/i);
    if (match) browserVersion = match[1];
  }

  return {
    deviceType,
    deviceManufacturer,
    deviceModel: deviceModel || deviceType,
    operatingSystem,
    operatingSystemVersion,
    browser,
    browserVersion,
    screenResolution,
    language
  };
}

/**
 * Traffic source detector
 */
export function detectTrafficSource(): string {
  if (typeof document === "undefined" || !document.referrer) return "Direct";
  const ref = document.referrer.toLowerCase();
  try {
    const refUrl = new URL(ref);
    if (typeof window !== "undefined" && refUrl.hostname === window.location.hostname) {
      return "Direct (Internal)";
    }
  } catch {}
  if (ref.includes("google.")) return "Google Search";
  if (ref.includes("bing.") || ref.includes("yahoo.") || ref.includes("duckduckgo.") || ref.includes("ecosia.")) return "Search Engine";
  if (ref.includes("facebook.") || ref.includes("twitter.") || ref.includes("x.com") || ref.includes("instagram.") || ref.includes("linkedin.") || ref.includes("tiktok.") || ref.includes("t.co")) return "Social Media";
  if (ref.includes("tonygists.")) return "Tonygists Media Network";
  return "Referral";
}

/**
 * Get authenticated user identifier if available and disclosed
 */
function getCurrentAuthUser(): { userId?: string; userEmail?: string } {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem("current_user_profile");
    if (raw) {
      const p = JSON.parse(raw);
      if (p && (p.uid || p.email)) {
        return { userId: p.uid, userEmail: p.email };
      }
    }
    const uid = localStorage.getItem("current_uid");
    if (uid) return { userId: uid };
  } catch {}
  return {};
}

/**
 * Sends an asynchronous analytics event payload via sendBeacon or non-blocking fetch
 * Guaranteed non-blocking and safe against network drops
 */
export async function sendAnalyticsEvent(payload: Partial<AnalyticsEvent> & { eventType: AnalyticsEventType }): Promise<void> {
  try {
    const telemetry = parseClientTelemetry();
    const visitorId = getVisitorId();
    const sessionId = getSessionId();
    const { userId, userEmail } = getCurrentAuthUser();
    const now = new Date();

    const fullPayload: AnalyticsEvent = {
      eventId: `ev_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: now.toISOString(),
      dateStr: now.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
      timeStr: now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }),
      visitorId,
      sessionId,
      userId: payload.userId || userId || null,
      userEmail: payload.userEmail || userEmail || null,
      ipAddress: "", // Populated securely by server headers
      country: "",   // Populated securely by server headers (CF-IPCountry)
      deviceType: telemetry.deviceType,
      deviceManufacturer: telemetry.deviceManufacturer,
      deviceModel: telemetry.deviceModel,
      operatingSystem: telemetry.operatingSystem,
      operatingSystemVersion: telemetry.operatingSystemVersion,
      browser: telemetry.browser,
      browserVersion: telemetry.browserVersion,
      screenResolution: telemetry.screenResolution,
      language: telemetry.language,
      referrer: document.referrer || "Direct",
      pageUrl: typeof window !== "undefined" ? window.location.href : "/",
      pageTitle: typeof document !== "undefined" ? (document.title || "Tonygists App Store") : "Tonygists App Store",
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
      ...payload
    };

    const jsonStr = JSON.stringify(fullPayload);

    // Use sendBeacon when available for zero unload overhead
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([jsonStr], { type: "application/json" });
      const queued = navigator.sendBeacon("/api/analytics/track", blob);
      if (!queued) {
        // Fallback to fetch if sendBeacon buffer is full
        fetch("/api/analytics/track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: jsonStr,
          keepalive: true
        }).catch(() => {});
      }
    } else {
      fetch("/api/analytics/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: jsonStr,
        keepalive: true
      }).catch(() => {});
    }
  } catch (err) {
    // Analytics telemetry must never throw or disrupt visitor experience
    console.debug("[Analytics Tracker] Event dispatch caught internally:", err);
  }
}

/**
 * Records Page View Event
 */
export function trackR2PageView(path?: string, pageTitle?: string): void {
  const currentPath = path || (typeof window !== "undefined" ? window.location.pathname : "/");
  const now = Date.now();

  // Avoid recording identical page_view multiple times in rapid 1-second succession
  if (currentPath === lastTrackedPath && (now - lastTrackedTime < 1000)) {
    return;
  }
  lastTrackedPath = currentPath;
  lastTrackedTime = now;

  sendAnalyticsEvent({
    eventType: "page_view",
    pageUrl: typeof window !== "undefined" ? window.location.href : currentPath,
    pageTitle: pageTitle || (typeof document !== "undefined" ? document.title : "Tonygists App Store")
  });
}

/**
 * Records App Details View Event
 */
export function trackR2AppView(appId: string, appName?: string): void {
  if (!appId) return;
  sendAnalyticsEvent({
    eventType: "app_view",
    appId,
    appName: appName || appId,
    pageTitle: `${appName || appId} - Tonygists App Store`
  });
}

/**
 * Records App Download Event with duplicate avoidance
 */
export function trackR2Download(appId: string, appName?: string): boolean {
  if (!appId) return false;
  const vid = getVisitorId();
  const dedupKey = `${vid}_${appId}`;
  const now = Date.now();
  const lastDownloadTime = recentDownloadsMap.get(dedupKey);

  // If user clicked or refreshed within deduplication window, avoid counting duplicate
  if (lastDownloadTime && (now - lastDownloadTime < DOWNLOAD_DEDUP_WINDOW_MS)) {
    console.debug(`[Analytics Download] Duplicate download suppressed for ${appId} within ${DOWNLOAD_DEDUP_WINDOW_MS / 1000}s`);
    return false;
  }

  recentDownloadsMap.set(dedupKey, now);

  sendAnalyticsEvent({
    eventType: "app_download",
    appId,
    appName: appName || appId,
    pageTitle: `Downloading ${appName || appId} - Tonygists App Store`
  });

  return true;
}

/**
 * Records in-store search events
 */
export function trackR2Search(query: string, resultCount?: number): void {
  if (!query || query.trim().length === 0) return;
  sendAnalyticsEvent({
    eventType: "search",
    metadata: {
      searchQuery: query.trim(),
      resultCount: resultCount ?? 0
    }
  });
}

/**
 * Report error / crash directly to telemetry
 */
export function reportR2Error(message: string, stack?: string, url?: string): void {
  try {
    fetch("/api/analytics/error", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        stack,
        url: url || (typeof window !== "undefined" ? window.location.href : ""),
        userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
        visitorId: getVisitorId(),
        sessionId: getSessionId()
      }),
      keepalive: true
    }).catch(() => {});
  } catch {}
}

/**
 * Initialize global tracker and real-time visitor heartbeat (every 60s while visible)
 */
export function initR2AnalyticsTracker(): () => void {
  if (typeof window === "undefined" || isInitialized) {
    return () => {};
  }
  if (typeof navigator !== "undefined" && /bot|crawler|spider|headlesschrome|lighthouse|pagespeed/i.test(navigator.userAgent || "")) {
    return () => {};
  }
  isInitialized = true;

  // Session start
  sendAnalyticsEvent({ eventType: "session_start" });

  // Initial page view
  trackR2PageView();

  // Heartbeat ping every 5 minutes while tab is active (reduces D1 writes by 80%)
  heartbeatTimer = setInterval(() => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      sendAnalyticsEvent({
        eventType: "visitor_ping",
        pageUrl: window.location.href,
        pageTitle: document.title
      });
    }
  }, 5 * 60 * 1000);

  // Unhandled error listeners
  const errorHandler = (event: ErrorEvent) => {
    reportR2Error(event.message, event.error?.stack, event.filename);
  };

  const rejectionHandler = (event: PromiseRejectionEvent) => {
    reportR2Error(event.reason?.message || String(event.reason), event.reason?.stack);
  };

  window.addEventListener("error", errorHandler);
  window.addEventListener("unhandledrejection", rejectionHandler);

  return () => {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    window.removeEventListener("error", errorHandler);
    window.removeEventListener("unhandledrejection", rejectionHandler);
    isInitialized = false;
  };
}
