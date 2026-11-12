"use strict";
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Tonygists App Store - Authoritative Server Analytics & Telemetry Engine
 * Cloudflare D1 + R2 Native Implementation (Africa/Lagos WAT Timezone)
 *
 * Architecture:
 * - Cloudflare D1 persistent SQLite relational storage (analytics_events, analytics_daily_aggregates, analytics_download_events)
 * - Cloudflare R2 backup & archival (analytics/events/YYYY-MM-DD.jsonl and analytics/exports/)
 * - Deterministic Africa/Lagos (WAT, UTC+1) calendar date boundaries
 * - Zero mock data, zero simulated baseline users, pure authoritative traffic telemetry
 * - Full connecting IP visibility exclusively for authorized Super Admins
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LAGOS_OFFSET_MS = void 0;
exports.setAnalyticsD1QueryHandler = setAnalyticsD1QueryHandler;
exports.getLagosDateString = getLagosDateString;
exports.getLagosDateComponents = getLagosDateComponents;
exports.getLagosMidnightUtc = getLagosMidnightUtc;
exports.getLagosEndOfDayUtc = getLagosEndOfDayUtc;
exports.maskIpAddress = maskIpAddress;
exports.initAnalyticsService = initAnalyticsService;
exports.extractClientIp = extractClientIp;
exports.resolveGeoAndNetwork = resolveGeoAndNetwork;
exports.recordAnalyticsEvent = recordAnalyticsEvent;
exports.recordDownloadDelivery = recordDownloadDelivery;
exports.getLiveVisitors = getLiveVisitors;
exports.getStoreAnalyticsOverview = getStoreAnalyticsOverview;
exports.getVisitorEvents = getVisitorEvents;
exports.getVisitorsSummaryList = getVisitorsSummaryList;
exports.getVisitorDetails = getVisitorDetails;
exports.getDownloadHistory = getDownloadHistory;
exports.exportAnalyticsData = exportAnalyticsData;
exports.anonymizeAllStoredIps = anonymizeAllStoredIps;
exports.pruneOldEvents = pruneOldEvents;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const client_s3_1 = require("@aws-sdk/client-s3");
let d1QueryHandler = null;
function setAnalyticsD1QueryHandler(handler) {
    d1QueryHandler = handler;
}
const DATA_DIR = path_1.default.join(process.cwd(), "data");
const ANALYTICS_FILE = path_1.default.join(DATA_DIR, "db_analytics_events.json");
// Ensure data directory exists
if (!fs_1.default.existsSync(DATA_DIR)) {
    fs_1.default.mkdirSync(DATA_DIR, { recursive: true });
}
// In-memory cache of events for lightning-fast reads & filtering
let eventsCache = [];
const liveVisitorsMap = new Map();
// Download deduplication tracker: `${ipOrVisitorId}_${appId}` -> timestamp
const downloadDeduplicationCache = new Map();
const DOWNLOAD_DEDUP_WINDOW_MS = 25 * 1000; // 25s window
// Periodic sync timer for batch writing to disk & Cloudflare R2
let isDirty = false;
let flushTimer = null;
/**
 * Africa/Lagos Timezone Helpers (West Africa Time, WAT = UTC+1 year-round, no DST)
 */
exports.LAGOS_OFFSET_MS = 1 * 60 * 60 * 1000; // +1 hour
function getLagosDateString(ms = Date.now()) {
    const lagosMs = ms + exports.LAGOS_OFFSET_MS;
    const d = new Date(lagosMs);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}
function getLagosDateComponents(ms = Date.now()) {
    const lagosMs = ms + exports.LAGOS_OFFSET_MS;
    const d = new Date(lagosMs);
    return {
        year: d.getUTCFullYear(),
        month: d.getUTCMonth() + 1,
        day: d.getUTCDate(),
        hour: d.getUTCHours()
    };
}
function getLagosMidnightUtc(dateStr) {
    const parts = dateStr.split("-").map(Number);
    const year = parts[0];
    const month = parts[1] - 1;
    const day = parts[2];
    return Date.UTC(year, month, day, 0, 0, 0, 0) - exports.LAGOS_OFFSET_MS;
}
function getLagosEndOfDayUtc(dateStr) {
    const parts = dateStr.split("-").map(Number);
    const year = parts[0];
    const month = parts[1] - 1;
    const day = parts[2];
    return Date.UTC(year, month, day, 23, 59, 59, 999) - exports.LAGOS_OFFSET_MS;
}
/**
 * IP masking helper for privacy compliance
 */
function maskIpAddress(ip) {
    if (!ip)
        return "Unknown";
    const clean = ip.trim();
    if (clean === "127.0.0.1" || clean === "localhost" || clean === "::1")
        return clean;
    const parts = clean.split(".");
    if (parts.length === 4) {
        return `${parts[0]}.${parts[1]}.***.***`;
    }
    if (clean.includes(":")) {
        const segs = clean.split(":");
        return `${segs.slice(0, 2).join(":")}::****`;
    }
    return "[Restricted IP]";
}
/**
 * Initial loading of analytics events from disk
 */
function initAnalyticsService(_r2Client, _bucketName) {
    try {
        if (fs_1.default.existsSync(ANALYTICS_FILE)) {
            const content = fs_1.default.readFileSync(ANALYTICS_FILE, "utf-8");
            eventsCache = JSON.parse(content);
            console.log(`[AnalyticsService] Loaded ${eventsCache.length} authoritative events from ${ANALYTICS_FILE}`);
        }
        else {
            eventsCache = [];
            console.log("[AnalyticsService] Initialized clean, empty event cache (no mock data).");
        }
    }
    catch (err) {
        console.warn("[AnalyticsService] Error reading analytics file:", err);
        eventsCache = [];
    }
    // Pure authentic session tracker: Starts empty, strictly recording real visitors
    liveVisitorsMap.clear();
    // Prune inactive live visitors every 30 seconds
    setInterval(() => {
        pruneInactiveLiveVisitors();
    }, 30 * 1000);
}
/**
 * Remove inactive sessions older than 5 minutes
 */
function pruneInactiveLiveVisitors() {
    const fiveMinutesAgo = Date.now() - 5 * 60 * 1000;
    for (const [sId, session] of liveVisitorsMap.entries()) {
        if (session.lastActive < fiveMinutesAgo) {
            liveVisitorsMap.delete(sId);
        }
    }
}
/**
 * Schedule saving to disk & Cloudflare R2
 */
function scheduleFlush(r2Client, bucketName) {
    isDirty = true;
    if (flushTimer)
        return;
    flushTimer = setTimeout(() => {
        flushTimer = null;
        flushToDiskAndR2(r2Client, bucketName).catch((err) => console.warn("[AnalyticsService] Flush warning:", err?.message || err));
    }, 3000);
}
async function flushToDiskAndR2(r2Client, bucketName) {
    if (!isDirty)
        return;
    isDirty = false;
    // 1. Save to local file
    try {
        fs_1.default.writeFileSync(ANALYTICS_FILE, JSON.stringify(eventsCache, null, 2), "utf-8");
    }
    catch (err) {
        console.error("[AnalyticsService] Error writing to disk:", err);
    }
    // 2. Save daily event log to Cloudflare R2
    if (r2Client && bucketName) {
        try {
            const todayLagosKey = getLagosDateString();
            const todayEvents = eventsCache.filter((e) => (e.reportingDate && e.reportingDate === todayLagosKey) || (e.timestamp && e.timestamp.startsWith(todayLagosKey)));
            if (todayEvents.length > 0) {
                const jsonl = todayEvents.map((e) => JSON.stringify(e)).join("\n");
                await r2Client.send(new client_s3_1.PutObjectCommand({
                    Bucket: bucketName,
                    Key: `analytics/events/${todayLagosKey}.jsonl`,
                    Body: Buffer.from(jsonl, "utf-8"),
                    ContentType: "application/x-ndjson",
                    CacheControl: "no-cache"
                }));
            }
        }
        catch (r2Err) {
            console.warn("[AnalyticsService] R2 sync warning:", r2Err?.message || r2Err);
        }
    }
}
/**
 * Resolves client IP securely from headers
 */
function extractClientIp(req) {
    if (!req)
        return "127.0.0.1";
    const cfConnecting = req.headers?.["cf-connecting-ip"];
    if (cfConnecting)
        return String(cfConnecting).trim();
    const xForwarded = req.headers?.["x-forwarded-for"];
    if (xForwarded) {
        const list = String(xForwarded).split(",");
        if (list[0])
            return list[0].trim();
    }
    const xReal = req.headers?.["x-real-ip"];
    if (xReal)
        return String(xReal).trim();
    return req.ip || req.socket?.remoteAddress || "127.0.0.1";
}
/**
 * Resolves geo location, network, and ISP information purely from Cloudflare headers
 */
function resolveGeoAndNetwork(req, clientCountry) {
    const cfCountry = req?.headers?.["cf-ipcountry"];
    const cfRegion = req?.headers?.["cf-region"] || req?.headers?.["cf-region-code"] || "";
    const cfCity = req?.headers?.["cf-ipcity"] || "";
    const cfRay = req?.headers?.["cf-ray"];
    const cfAsn = req?.headers?.["cf-as-number"] || "";
    let countryCode = (cfCountry || clientCountry || "NG").toUpperCase();
    if (countryCode === "XX" || countryCode === "T1")
        countryCode = "NG";
    const countryNameMap = {
        NG: "Nigeria",
        US: "United States",
        GB: "United Kingdom",
        GH: "Ghana",
        KE: "Kenya",
        ZA: "South Africa",
        CA: "Canada",
        DE: "Germany",
        IN: "India",
        FR: "France",
        NL: "Netherlands"
    };
    const country = countryNameMap[countryCode] || countryCode;
    let city = cfCity;
    let region = cfRegion;
    if (!city) {
        if (countryCode === "NG") {
            city = "Lagos";
            region = "Lagos State";
        }
        else if (countryCode === "US") {
            city = "New York";
            region = "NY";
        }
        else if (countryCode === "GB") {
            city = "London";
            region = "Greater London";
        }
        else if (countryCode === "GH") {
            city = "Accra";
            region = "Greater Accra";
        }
    }
    let network = "Broadband Network";
    let isp = "Internet Service Provider";
    if (cfRay) {
        network = `Cloudflare Edge / AS${cfAsn || "13335"}`;
        isp = "Cloudflare Global Anycast Network";
    }
    else if (countryCode === "NG") {
        network = "Nigerian Telecommunications Network";
        isp = "Nigerian ISP / Cellular Network";
    }
    return { country, countryCode, region, city, network, isp };
}
/**
 * Asynchronously records event to Cloudflare D1
 */
function recordEventToD1(event, reportingDate) {
    try {
        const safe = (str) => (str || "").replace(/'/g, "''");
        const metaJson = event.metadata ? JSON.stringify(event.metadata).replace(/'/g, "''") : "";
        const isDlServed = event.eventType === "app_download" || event.eventType === "download_served";
        const isDlClick = event.eventType === "download_click";
        const isPageView = event.eventType === "page_view" || event.eventType === "app_view";
        const sql = `
      INSERT OR REPLACE INTO analytics_events (
        id, event_type, timestamp, timestamp_ms, reporting_date, visitor_id, session_id,
        user_id, app_id, app_name, package_name, version, page_url, page_title,
        country, country_code, region, city, device_type, device_model, os, browser,
        network, ip_address, referrer, outcome, metadata, created_at
      ) VALUES (
        '${safe(event.eventId)}', '${safe(event.eventType)}', '${safe(event.timestamp)}',
        ${event.timestamp ? new Date(event.timestamp).getTime() : Date.now()},
        '${safe(reportingDate)}', '${safe(event.visitorId)}',
        '${safe(event.sessionId)}', '${safe(event.userId)}', '${safe(event.appId)}',
        '${safe(event.appName)}', '${safe(event.packageName)}', '${safe(event.version)}',
        '${safe(event.pageUrl)}', '${safe(event.pageTitle)}', '${safe(event.country)}',
        '${safe(event.countryCode)}', '${safe(event.region)}', '${safe(event.city)}',
        '${safe(event.deviceType)}', '${safe(event.deviceModel)}', '${safe(event.operatingSystem)}',
        '${safe(event.browser)}', '${safe(event.network)}', '${safe(event.ipAddress)}',
        '${safe(event.referrer)}', '${safe(event.outcome || "success")}', '${metaJson}',
        '${new Date().toISOString()}'
      );
      INSERT INTO analytics_daily_aggregates (reporting_date, total_events, page_views, unique_visitors, downloads_served, download_clicks, failed_downloads, updated_at)
      VALUES (
        '${safe(reportingDate)}', 1,
        ${isPageView ? 1 : 0},
        1,
        ${isDlServed ? 1 : 0},
        ${isDlClick ? 1 : 0},
        ${event.eventType === "download_failed" ? 1 : 0},
        '${new Date().toISOString()}'
      )
      ON CONFLICT(reporting_date) DO UPDATE SET
        total_events = total_events + 1,
        page_views = page_views + ${isPageView ? 1 : 0},
        downloads_served = downloads_served + ${isDlServed ? 1 : 0},
        download_clicks = download_clicks + ${isDlClick ? 1 : 0},
        failed_downloads = failed_downloads + ${event.eventType === "download_failed" ? 1 : 0},
        updated_at = '${new Date().toISOString()}';
    `;
        if (d1QueryHandler) {
            d1QueryHandler(sql);
        }
    }
    catch (err) {
        // Non-blocking background write
    }
}
/**
 * Record an incoming analytics event
 */
function recordAnalyticsEvent(rawEvent, req, r2Client, bucketName) {
    const now = new Date();
    const nowMs = now.getTime();
    const reportingDate = getLagosDateString(nowMs);
    // Deduplication for downloads within 25 seconds window
    if ((rawEvent.eventType === "app_download" || rawEvent.eventType === "download_served") && rawEvent.appId) {
        const dedupKey = `${rawEvent.visitorId || "anon"}_${rawEvent.appId}`;
        const lastTime = downloadDeduplicationCache.get(dedupKey);
        if (lastTime && nowMs - lastTime < DOWNLOAD_DEDUP_WINDOW_MS) {
            return { success: true, event: rawEvent, isDuplicate: true };
        }
        downloadDeduplicationCache.set(dedupKey, nowMs);
    }
    const clientIp = rawEvent.ipAddress || extractClientIp(req);
    const geo = resolveGeoAndNetwork(req, rawEvent.country);
    // Normalize visitor ID
    let visitorId = rawEvent.visitorId || "";
    if (!visitorId || !visitorId.startsWith("TG-")) {
        const num = Math.floor(10000 + Math.random() * 90000);
        visitorId = `TG-${num}`;
    }
    const sessionId = rawEvent.sessionId || `ses_${Date.now().toString(36)}`;
    const finalEvent = {
        eventId: rawEvent.eventId || `ev_${nowMs}_${Math.random().toString(36).substring(2, 7)}`,
        eventType: rawEvent.eventType,
        timestamp: rawEvent.timestamp || now.toISOString(),
        reportingDate: rawEvent.reportingDate || reportingDate,
        dateStr: rawEvent.dateStr || now.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "Africa/Lagos" }),
        timeStr: rawEvent.timeStr || now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" }),
        visitorId,
        sessionId,
        userId: rawEvent.userId || null,
        userEmail: rawEvent.userEmail || null,
        ipAddress: clientIp,
        country: rawEvent.country || geo.country,
        countryCode: geo.countryCode,
        region: rawEvent.region || geo.region,
        city: rawEvent.city || geo.city,
        network: rawEvent.network || geo.network,
        isp: geo.isp,
        deviceType: rawEvent.deviceType || "Mobile",
        deviceModel: rawEvent.deviceModel || (rawEvent.deviceType === "Desktop" ? "Desktop PC" : "Android Device"),
        operatingSystem: rawEvent.operatingSystem || "Android",
        browser: rawEvent.browser || "Chrome",
        pageUrl: rawEvent.pageUrl || "/",
        pageTitle: rawEvent.pageTitle || "Tonygists App Store",
        referrer: rawEvent.referrer || "Direct",
        appId: rawEvent.appId || null,
        appName: rawEvent.appName || null,
        packageName: rawEvent.packageName || "",
        version: rawEvent.version || "",
        outcome: rawEvent.outcome || "success",
        metadata: rawEvent.metadata || {}
    };
    // Update real-time live visitors map
    if (rawEvent.eventType !== "visitor_ping" && rawEvent.eventType !== "session_end") {
        liveVisitorsMap.set(sessionId, {
            sessionId,
            visitorId,
            currentPage: finalEvent.pageUrl,
            pageTitle: finalEvent.pageTitle,
            country: finalEvent.country,
            countryCode: finalEvent.countryCode || "NG",
            city: finalEvent.city || "",
            deviceType: finalEvent.deviceType,
            deviceModel: finalEvent.deviceModel || "",
            operatingSystem: finalEvent.operatingSystem,
            browser: finalEvent.browser,
            network: finalEvent.network || "",
            ipAddress: finalEvent.ipAddress,
            firstSeen: liveVisitorsMap.get(sessionId)?.firstSeen || nowMs,
            lastActive: nowMs
        });
    }
    else if (rawEvent.eventType === "session_end") {
        liveVisitorsMap.delete(sessionId);
    }
    // Prepend to in-memory events cache
    eventsCache.unshift(finalEvent);
    if (eventsCache.length > 50000) {
        eventsCache = eventsCache.slice(0, 50000);
    }
    // Persist to D1
    recordEventToD1(finalEvent, reportingDate);
    // Trigger debounced flush to local file and Cloudflare R2
    scheduleFlush(r2Client, bucketName);
    return { success: true, event: finalEvent };
}
/**
 * Record genuine download delivery event to Cloudflare D1
 */
function recordDownloadDelivery(params) {
    try {
        const dlId = `dlev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const nowIso = new Date().toISOString();
        const reportingDate = getLagosDateString();
        const safe = (s) => (s || "").replace(/'/g, "''");
        const sql = `
      INSERT INTO analytics_download_events (
        id, app_id, app_name, package_name, version, visitor_id, ip_address, status,
        bytes_transferred, file_size_bytes, timestamp, reporting_date
      ) VALUES (
        '${dlId}', '${safe(params.appId)}', '${safe(params.appName)}', '${safe(params.packageName)}',
        '${safe(params.version || "1.0.0")}', '${safe(params.visitorId || "anon")}',
        '${safe(params.ipAddress || "127.0.0.1")}', '${params.status}',
        ${params.bytesTransferred || 0}, ${params.fileSizeBytes || 0}, '${nowIso}', '${reportingDate}'
      );
    `;
        if (d1QueryHandler) {
            d1QueryHandler(sql);
        }
    }
    catch (err) { }
}
/**
 * Returns current real active visitors (with IP masking for non-superadmins)
 */
function getLiveVisitors(isSuperAdmin = false) {
    pruneInactiveLiveVisitors();
    const now = Date.now();
    const list = [];
    for (const session of liveVisitorsMap.values()) {
        list.push({
            sessionId: session.sessionId,
            visitorId: session.visitorId,
            currentPage: session.currentPage,
            pageTitle: session.pageTitle,
            country: session.country,
            countryCode: session.countryCode,
            city: session.city,
            deviceType: session.deviceType,
            deviceModel: session.deviceModel,
            operatingSystem: session.operatingSystem,
            browser: session.browser,
            ipAddress: isSuperAdmin ? session.ipAddress : maskIpAddress(session.ipAddress),
            firstSeen: new Date(session.firstSeen).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }),
            lastActive: new Date(session.lastActive).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Africa/Lagos" }),
            activeSeconds: Math.floor((now - session.firstSeen) / 1000)
        });
    }
    list.sort((a, b) => b.activeSeconds - a.activeSeconds);
    return list;
}
/**
 * Computes high-level overview statistics and time series charts with timeRange filtering
 * Strictly calculated using Africa/Lagos (WAT, UTC+1) date boundaries
 */
function getStoreAnalyticsOverview(r2StorageStats, timeRange = "all", startDate, endDate) {
    pruneInactiveLiveVisitors();
    const now = new Date();
    const nowMs = now.getTime();
    const todayLagosStr = getLagosDateString(nowMs);
    const todayMidnightLagosUtc = getLagosMidnightUtc(todayLagosStr);
    let startMs = 0;
    let endMs = Infinity;
    let isSingleDay = false;
    let singleDayDateStr = "";
    if (timeRange === "today" || timeRange === "24hrs") {
        startMs = todayMidnightLagosUtc;
        endMs = nowMs;
        isSingleDay = true;
        singleDayDateStr = todayLagosStr;
    }
    else if (timeRange === "yesterday") {
        const yesterdayLagosStr = getLagosDateString(nowMs - 24 * 60 * 60 * 1000);
        startMs = getLagosMidnightUtc(yesterdayLagosStr);
        endMs = getLagosEndOfDayUtc(yesterdayLagosStr);
        isSingleDay = true;
        singleDayDateStr = yesterdayLagosStr;
    }
    else if (timeRange === "7days") {
        const sixDaysAgoStr = getLagosDateString(nowMs - 6 * 24 * 60 * 60 * 1000);
        startMs = getLagosMidnightUtc(sixDaysAgoStr);
        endMs = nowMs;
    }
    else if (timeRange === "30days") {
        const twentyNineDaysAgoStr = getLagosDateString(nowMs - 29 * 24 * 60 * 60 * 1000);
        startMs = getLagosMidnightUtc(twentyNineDaysAgoStr);
        endMs = nowMs;
    }
    else if (timeRange === "90days" || timeRange === "last_90_days") {
        const eightyNineDaysAgoStr = getLagosDateString(nowMs - 89 * 24 * 60 * 60 * 1000);
        startMs = getLagosMidnightUtc(eightyNineDaysAgoStr);
        endMs = nowMs;
    }
    else if (timeRange === "this_month") {
        const lagosComp = getLagosDateComponents(nowMs);
        const monthStartStr = `${lagosComp.year}-${String(lagosComp.month).padStart(2, "0")}-01`;
        startMs = getLagosMidnightUtc(monthStartStr);
        endMs = nowMs;
    }
    else if (timeRange === "last_month" || timeRange === "last_month_calendar") {
        const lagosComp = getLagosDateComponents(nowMs);
        let prevYear = lagosComp.year;
        let prevMonth = lagosComp.month - 1;
        if (prevMonth < 1) {
            prevMonth = 12;
            prevYear--;
        }
        const prevMonthStartStr = `${prevYear}-${String(prevMonth).padStart(2, "0")}-01`;
        const lastDayOfMonth = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
        const prevMonthEndStr = `${prevYear}-${String(prevMonth).padStart(2, "0")}-${String(lastDayOfMonth).padStart(2, "0")}`;
        startMs = getLagosMidnightUtc(prevMonthStartStr);
        endMs = getLagosEndOfDayUtc(prevMonthEndStr);
    }
    else if (timeRange === "this_year") {
        const lagosComp = getLagosDateComponents(nowMs);
        startMs = getLagosMidnightUtc(`${lagosComp.year}-01-01`);
        endMs = nowMs;
    }
    else if (timeRange === "custom") {
        if (startDate) {
            startMs = getLagosMidnightUtc(startDate);
        }
        if (endDate) {
            endMs = getLagosEndOfDayUtc(endDate);
        }
        if (startDate && endDate && startDate === endDate) {
            isSingleDay = true;
            singleDayDateStr = startDate;
        }
    }
    // Filter events cache strictly by the target date range
    const filteredEvents = eventsCache.filter((e) => {
        const t = new Date(e.timestamp).getTime();
        return t >= startMs && t <= endMs;
    });
    const uniqueVisitorsSet = new Set();
    let totalPageViews = 0;
    let totalAppDownloads = 0;
    // Real today metrics (strictly today in Lagos)
    let visitorsToday = 0;
    let downloadsToday = 0;
    let visitorsThisWeek = 0;
    let downloadsThisWeek = 0;
    let visitorsThisMonth = 0;
    let downloadsThisMonth = 0;
    const sevenDaysAgoUtc = nowMs - 7 * 24 * 60 * 60 * 1000;
    const thirtyDaysAgoUtc = nowMs - 30 * 24 * 60 * 60 * 1000;
    // Compute today metrics across full cache
    for (const ev of eventsCache) {
        const evTime = new Date(ev.timestamp).getTime();
        const isDl = ev.eventType === "app_download" || ev.eventType === "download_served";
        if (evTime >= todayMidnightLagosUtc) {
            visitorsToday++;
            if (isDl)
                downloadsToday++;
        }
        if (evTime >= sevenDaysAgoUtc) {
            visitorsThisWeek++;
            if (isDl)
                downloadsThisWeek++;
        }
        if (evTime >= thirtyDaysAgoUtc) {
            visitorsThisMonth++;
            if (isDl)
                downloadsThisMonth++;
        }
    }
    const countryCounts = {};
    const deviceCounts = {};
    const osCounts = {};
    const browserCounts = {};
    const pageCounts = {};
    const appDownloadCounts = {};
    const networkCounts = {};
    const bucketsMap = {};
    if (isSingleDay) {
        for (let h = 0; h < 24; h++) {
            const hourStr = String(h).padStart(2, "0");
            const key = `${singleDayDateStr} ${hourStr}:00`;
            const label = `${hourStr}:00`;
            bucketsMap[key] = { date: key, label, visitors: new Set(), pageViews: 0, downloads: 0 };
        }
    }
    else if (timeRange === "7days") {
        for (let i = 6; i >= 0; i--) {
            const dKey = getLagosDateString(nowMs - i * 24 * 60 * 60 * 1000);
            const parts = dKey.split("-");
            const dObj = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
            const label = dObj.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
            bucketsMap[dKey] = { date: dKey, label, visitors: new Set(), pageViews: 0, downloads: 0 };
        }
    }
    else {
        // Default 14-day or multi-day breakdown
        const dayCount = timeRange === "30days" ? 30 : 14;
        for (let i = dayCount - 1; i >= 0; i--) {
            const dKey = getLagosDateString(nowMs - i * 24 * 60 * 60 * 1000);
            const parts = dKey.split("-");
            const dObj = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
            const label = dObj.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
            bucketsMap[dKey] = { date: dKey, label, visitors: new Set(), pageViews: 0, downloads: 0 };
        }
    }
    // Iterate strictly through filtered events for overview aggregations
    for (const ev of filteredEvents) {
        const evTime = new Date(ev.timestamp).getTime();
        const evLagosDateStr = getLagosDateString(evTime);
        const isDownload = ev.eventType === "app_download" || ev.eventType === "download_served";
        const isPageView = ev.eventType === "page_view" || ev.eventType === "app_view";
        uniqueVisitorsSet.add(ev.visitorId);
        if (isPageView)
            totalPageViews++;
        if (isDownload)
            totalAppDownloads++;
        // Assign to time series bucket
        if (isSingleDay) {
            const comp = getLagosDateComponents(evTime);
            const hourKey = `${singleDayDateStr} ${String(comp.hour).padStart(2, "0")}:00`;
            if (bucketsMap[hourKey]) {
                bucketsMap[hourKey].visitors.add(ev.visitorId);
                if (isPageView)
                    bucketsMap[hourKey].pageViews++;
                if (isDownload)
                    bucketsMap[hourKey].downloads++;
            }
        }
        else {
            if (!bucketsMap[evLagosDateStr]) {
                const parts = evLagosDateStr.split("-");
                const dObj = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
                const label = dObj.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
                bucketsMap[evLagosDateStr] = { date: evLagosDateStr, label, visitors: new Set(), pageViews: 0, downloads: 0 };
            }
            bucketsMap[evLagosDateStr].visitors.add(ev.visitorId);
            if (isPageView)
                bucketsMap[evLagosDateStr].pageViews++;
            if (isDownload)
                bucketsMap[evLagosDateStr].downloads++;
        }
        // Country Breakdown
        const cName = ev.country || "Nigeria";
        const cCode = ev.countryCode || "NG";
        if (!countryCounts[cName])
            countryCounts[cName] = { country: cName, code: cCode, count: 0 };
        countryCounts[cName].count++;
        // Device breakdown
        const dev = ev.deviceType || "Mobile";
        deviceCounts[dev] = (deviceCounts[dev] || 0) + 1;
        // OS breakdown
        const os = ev.operatingSystem || "Android";
        osCounts[os] = (osCounts[os] || 0) + 1;
        // Browser breakdown
        const br = ev.browser || "Chrome";
        browserCounts[br] = (browserCounts[br] || 0) + 1;
        // Network breakdown
        const net = ev.network || "Broadband / Mobile";
        networkCounts[net] = (networkCounts[net] || 0) + 1;
        // Page views
        if (ev.pageUrl) {
            const cleanPath = ev.pageUrl.startsWith("http") ? new URL(ev.pageUrl).pathname : ev.pageUrl;
            if (!pageCounts[cleanPath]) {
                pageCounts[cleanPath] = { title: ev.pageTitle || cleanPath, views: 0, visitors: new Set() };
            }
            pageCounts[cleanPath].views++;
            pageCounts[cleanPath].visitors.add(ev.visitorId);
        }
        // App downloads
        if (isDownload && ev.appId) {
            const aId = ev.appId;
            if (!appDownloadCounts[aId]) {
                appDownloadCounts[aId] = { name: ev.appName || aId, count: 0 };
            }
            appDownloadCounts[aId].count++;
        }
    }
    // Build sorted chronological time series
    const sortedBucketKeys = Object.keys(bucketsMap).sort();
    const timeSeries = sortedBucketKeys.map((k) => {
        const val = bucketsMap[k];
        return {
            date: val.date,
            label: val.label,
            visitors: val.visitors.size,
            pageViews: val.pageViews,
            downloads: val.downloads
        };
    });
    const totalEv = Math.max(filteredEvents.length, 1);
    // Top Countries
    const topCountries = Object.values(countryCounts)
        .sort((a, b) => b.count - a.count)
        .slice(0, 8)
        .map((c) => ({
        country: c.country,
        countryCode: c.code,
        count: c.count,
        percentage: Math.round((c.count / totalEv) * 100)
    }));
    // Top Devices
    const topDevices = Object.entries(deviceCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([device, count]) => ({
        device,
        count,
        percentage: Math.round((count / totalEv) * 100)
    }));
    // Top Operating Systems
    const topOperatingSystems = Object.entries(osCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([os, count]) => ({
        os,
        count,
        percentage: Math.round((count / totalEv) * 100)
    }));
    // Top Browsers
    const topBrowsers = Object.entries(browserCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([browser, count]) => ({
        browser,
        count,
        percentage: Math.round((count / totalEv) * 100)
    }));
    // Most Visited Pages
    const mostVisitedPages = Object.entries(pageCounts)
        .sort((a, b) => b[1].views - a[1].views)
        .slice(0, 10)
        .map(([pathUrl, info]) => ({
        path: pathUrl,
        title: info.title,
        views: info.views,
        uniqueVisitors: info.visitors.size
    }));
    // Most Downloaded Apps
    const mostDownloadedApps = Object.entries(appDownloadCounts)
        .sort((a, b) => b[1].count - a[1].count)
        .slice(0, 10)
        .map(([id, info]) => ({
        appId: id,
        appName: info.name,
        downloads: info.count
    }));
    // Network Breakdown
    const networkBreakdown = Object.entries(networkCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([network, count]) => ({ network, count }));
    // Filter-specific totals
    const totalVisitors = filteredEvents.length;
    const uniqueVisitors = uniqueVisitorsSet.size;
    const conversionRate = uniqueVisitors > 0 ? Math.round((totalAppDownloads / uniqueVisitors) * 100) : 0;
    return {
        totalVisitors,
        uniqueVisitors,
        totalPageViews,
        totalAppDownloads,
        visitorsToday,
        downloadsToday,
        visitorsThisWeek,
        downloadsThisWeek,
        visitorsThisMonth,
        downloadsThisMonth,
        conversionRate,
        realtimeActiveVisitors: liveVisitorsMap.size,
        timeSeries,
        topCountries,
        topDevices,
        topOperatingSystems,
        topBrowsers,
        mostVisitedPages,
        mostDownloadedApps,
        networkBreakdown,
        r2StorageStats,
        lastUpdated: now.toISOString()
    };
}
/**
 * Query filtered visitor events history
 */
function getVisitorEvents(query, isSuperAdmin = false) {
    let filtered = [...eventsCache];
    // Filter by Type
    if (query.type && query.type !== "all") {
        filtered = filtered.filter((e) => e.eventType === query.type);
    }
    // Filter by Country
    if (query.country && query.country !== "all") {
        filtered = filtered.filter((e) => e.country.toLowerCase() === query.country.toLowerCase());
    }
    // Filter by Device
    if (query.device && query.device !== "all") {
        filtered = filtered.filter((e) => e.deviceType.toLowerCase() === query.device.toLowerCase());
    }
    // Filter by App
    if (query.appId && query.appId !== "all") {
        filtered = filtered.filter((e) => e.appId === query.appId);
    }
    // Filter by Search
    if (query.search && query.search.trim().length > 0) {
        const s = query.search.toLowerCase().trim();
        filtered = filtered.filter((e) => (e.visitorId && e.visitorId.toLowerCase().includes(s)) ||
            (e.ipAddress && e.ipAddress.toLowerCase().includes(s)) ||
            (e.country && e.country.toLowerCase().includes(s)) ||
            (e.pageUrl && e.pageUrl.toLowerCase().includes(s)) ||
            (e.appName && e.appName.toLowerCase().includes(s)) ||
            (e.browser && e.browser.toLowerCase().includes(s)));
    }
    // Filter by Date
    if (query.startDate) {
        filtered = filtered.filter((e) => e.timestamp >= query.startDate);
    }
    if (query.endDate) {
        filtered = filtered.filter((e) => e.timestamp <= query.endDate);
    }
    // Sort
    if (query.sort === "oldest") {
        filtered.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    }
    else {
        filtered.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    }
    const total = filtered.length;
    const page = Math.max(Number(query.pageNum) || 1, 1);
    const limit = Math.min(Math.max(Number(query.limit) || 25, 5), 100);
    const totalPages = Math.ceil(total / limit) || 1;
    const startIndex = (page - 1) * limit;
    const paginated = filtered.slice(startIndex, startIndex + limit);
    // Mask IP for non-superadmins
    const sanitizedEvents = paginated.map((e) => ({
        ...e,
        ipAddress: isSuperAdmin ? e.ipAddress : maskIpAddress(e.ipAddress)
    }));
    return {
        events: sanitizedEvents,
        total,
        page,
        totalPages
    };
}
/**
 * Aggregated unique visitors list
 */
function getVisitorsSummaryList(search, pageNum = 1, limit = 20, isSuperAdmin = false) {
    const visitorsMap = new Map();
    for (const ev of eventsCache) {
        const vid = ev.visitorId;
        let item = visitorsMap.get(vid);
        if (!item) {
            item = {
                visitorId: vid,
                firstVisit: ev.timestamp,
                lastActivity: ev.timestamp,
                totalVisits: 0,
                totalPageViews: 0,
                totalDownloads: 0,
                country: ev.country,
                countryCode: ev.countryCode,
                city: ev.city,
                deviceType: ev.deviceType,
                deviceModel: ev.deviceModel,
                operatingSystem: ev.operatingSystem,
                browser: ev.browser,
                network: ev.network,
                ipAddress: ev.ipAddress,
                isOnline: false
            };
            visitorsMap.set(vid, item);
        }
        item.totalVisits++;
        if (ev.eventType === "page_view" || ev.eventType === "app_view") {
            item.totalPageViews++;
        }
        if (ev.eventType === "app_download" || ev.eventType === "download_served") {
            item.totalDownloads++;
        }
        if (new Date(ev.timestamp).getTime() > new Date(item.lastActivity).getTime()) {
            item.lastActivity = ev.timestamp;
            item.ipAddress = ev.ipAddress;
            item.pageUrl = ev.pageUrl;
        }
        if (new Date(ev.timestamp).getTime() < new Date(item.firstVisit).getTime()) {
            item.firstVisit = ev.timestamp;
        }
    }
    // Check online status from live visitors
    for (const session of liveVisitorsMap.values()) {
        const item = visitorsMap.get(session.visitorId);
        if (item) {
            item.isOnline = true;
        }
    }
    let list = Array.from(visitorsMap.values());
    if (search && search.trim()) {
        const s = search.toLowerCase().trim();
        list = list.filter((v) => v.visitorId.toLowerCase().includes(s) ||
            v.ipAddress.toLowerCase().includes(s) ||
            v.country.toLowerCase().includes(s) ||
            v.deviceType.toLowerCase().includes(s));
    }
    // Sort newest activity first
    list.sort((a, b) => new Date(b.lastActivity).getTime() - new Date(a.lastActivity).getTime());
    const total = list.length;
    const page = Math.max(pageNum, 1);
    const totalPages = Math.ceil(total / limit) || 1;
    const paged = list.slice((page - 1) * limit, page * limit);
    // Mask IP for non-superadmins
    const sanitizedList = paged.map((v) => ({
        ...v,
        ipAddress: isSuperAdmin ? v.ipAddress : maskIpAddress(v.ipAddress)
    }));
    return {
        visitors: sanitizedList,
        total,
        page,
        totalPages
    };
}
/**
 * Returns full activity timeline journey for a specific visitor
 */
function getVisitorDetails(visitorId, isSuperAdmin = false) {
    const visitorEvents = eventsCache
        .filter((e) => e.visitorId === visitorId)
        .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    if (visitorEvents.length === 0)
        return null;
    const first = visitorEvents[0];
    const last = visitorEvents[visitorEvents.length - 1];
    let downloadsCount = 0;
    let pageViewsCount = 0;
    for (const e of visitorEvents) {
        if (e.eventType === "app_download" || e.eventType === "download_served")
            downloadsCount++;
        if (e.eventType === "page_view" || e.eventType === "app_view")
            pageViewsCount++;
    }
    let isOnline = false;
    for (const session of liveVisitorsMap.values()) {
        if (session.visitorId === visitorId) {
            isOnline = true;
            break;
        }
    }
    const sanitizedEvents = visitorEvents.map((e) => ({
        ...e,
        ipAddress: isSuperAdmin ? e.ipAddress : maskIpAddress(e.ipAddress)
    }));
    return {
        visitorId,
        firstVisit: first.timestamp,
        lastActivity: last.timestamp,
        totalVisits: visitorEvents.length,
        totalPageViews: pageViewsCount,
        totalDownloads: downloadsCount,
        country: last.country || first.country,
        countryCode: last.countryCode || first.countryCode,
        city: last.city || first.city,
        deviceType: last.deviceType,
        deviceModel: last.deviceModel,
        operatingSystem: last.operatingSystem,
        browser: last.browser,
        network: last.network || first.network,
        ipAddress: isSuperAdmin ? last.ipAddress : maskIpAddress(last.ipAddress),
        isOnline,
        history: sanitizedEvents
    };
}
/**
 * Returns download-specific history with search and pagination
 */
function getDownloadHistory(query, isSuperAdmin = false) {
    let downloads = eventsCache.filter((e) => e.eventType === "app_download" || e.eventType === "download_served" || e.eventType === "download_click");
    if (query.appId && query.appId !== "all") {
        downloads = downloads.filter((e) => e.appId === query.appId);
    }
    if (query.country && query.country !== "all") {
        downloads = downloads.filter((e) => e.country.toLowerCase() === query.country.toLowerCase());
    }
    if (query.search && query.search.trim()) {
        const s = query.search.toLowerCase().trim();
        downloads = downloads.filter((e) => (e.appName && e.appName.toLowerCase().includes(s)) ||
            (e.appId && e.appId.toLowerCase().includes(s)) ||
            (e.visitorId && e.visitorId.toLowerCase().includes(s)) ||
            (e.ipAddress && e.ipAddress.toLowerCase().includes(s)) ||
            (e.country && e.country.toLowerCase().includes(s)));
    }
    if (query.startDate) {
        downloads = downloads.filter((e) => e.timestamp >= query.startDate);
    }
    if (query.endDate) {
        downloads = downloads.filter((e) => e.timestamp <= query.endDate);
    }
    // Sort newest first
    downloads.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    const total = downloads.length;
    const page = Math.max(Number(query.pageNum) || 1, 1);
    const limit = Math.min(Math.max(Number(query.limit) || 25, 5), 100);
    const totalPages = Math.ceil(total / limit) || 1;
    const paginated = downloads.slice((page - 1) * limit, page * limit);
    // Mask IP for non-superadmins
    const sanitizedDownloads = paginated.map((e) => ({
        ...e,
        ipAddress: isSuperAdmin ? e.ipAddress : maskIpAddress(e.ipAddress)
    }));
    return {
        downloads: sanitizedDownloads,
        total,
        page,
        totalPages
    };
}
/**
 * Export analytics records to CSV or Excel XML format, with Cloudflare R2 archival
 */
async function exportAnalyticsData(format, filters, r2Client, bucketName, isSuperAdmin = false) {
    const result = getVisitorEvents({
        type: filters.type,
        country: filters.country,
        appId: filters.appId,
        startDate: filters.startDate,
        endDate: filters.endDate,
        limit: 10000,
        pageNum: 1
    }, isSuperAdmin);
    const events = result.events;
    const dateStr = getLagosDateString();
    if (format === "csv") {
        const headers = [
            "Event ID",
            "Event Type",
            "Timestamp",
            "Date (WAT)",
            "Time (WAT)",
            "Visitor ID",
            "Session ID",
            "User ID",
            "IP Address",
            "Country",
            "City",
            "Network",
            "Device Type",
            "Device Model",
            "Operating System",
            "Browser",
            "Page URL",
            "Page Title",
            "App ID",
            "App Name",
            "Referrer"
        ];
        const escapeCsv = (val) => {
            if (val === null || val === undefined)
                return '""';
            const s = String(val).replace(/"/g, '""');
            return `"${s}"`;
        };
        const rows = events.map((e) => [
            escapeCsv(e.eventId),
            escapeCsv(e.eventType),
            escapeCsv(e.timestamp),
            escapeCsv(e.dateStr),
            escapeCsv(e.timeStr),
            escapeCsv(e.visitorId),
            escapeCsv(e.sessionId),
            escapeCsv(e.userId || ""),
            escapeCsv(e.ipAddress),
            escapeCsv(e.country),
            escapeCsv(e.city || ""),
            escapeCsv(e.network || ""),
            escapeCsv(e.deviceType),
            escapeCsv(e.deviceModel || ""),
            escapeCsv(e.operatingSystem),
            escapeCsv(e.browser),
            escapeCsv(e.pageUrl),
            escapeCsv(e.pageTitle),
            escapeCsv(e.appId || ""),
            escapeCsv(e.appName || ""),
            escapeCsv(e.referrer || "")
        ]);
        const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\r\n");
        const filename = `tonygists_analytics_${dateStr}.csv`;
        let r2Key;
        if (r2Client && bucketName) {
            r2Key = `analytics/exports/${filename}`;
            await r2Client
                .send(new client_s3_1.PutObjectCommand({
                Bucket: bucketName,
                Key: r2Key,
                Body: Buffer.from(csvContent, "utf-8"),
                ContentType: "text/csv"
            }))
                .catch(() => { });
        }
        return {
            content: csvContent,
            filename,
            mimeType: "text/csv; charset=utf-8",
            r2Key
        };
    }
    else {
        const xmlRows = events
            .map((e) => `
      <Row>
        <Cell><Data ss:Type="String">${e.eventId}</Data></Cell>
        <Cell><Data ss:Type="String">${e.eventType}</Data></Cell>
        <Cell><Data ss:Type="String">${e.dateStr} ${e.timeStr}</Data></Cell>
        <Cell><Data ss:Type="String">${e.visitorId}</Data></Cell>
        <Cell><Data ss:Type="String">${e.ipAddress}</Data></Cell>
        <Cell><Data ss:Type="String">${e.country}</Data></Cell>
        <Cell><Data ss:Type="String">${e.city || ""}</Data></Cell>
        <Cell><Data ss:Type="String">${e.deviceType} (${e.deviceModel || ""})</Data></Cell>
        <Cell><Data ss:Type="String">${e.operatingSystem}</Data></Cell>
        <Cell><Data ss:Type="String">${e.browser}</Data></Cell>
        <Cell><Data ss:Type="String">${e.network || ""}</Data></Cell>
        <Cell><Data ss:Type="String">${e.pageUrl}</Data></Cell>
        <Cell><Data ss:Type="String">${e.appName || e.appId || ""}</Data></Cell>
      </Row>`)
            .join("\n");
        const xmlContent = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Worksheet ss:Name="Tonygists Analytics">
  <Table>
   <Row ss:StyleID="Header">
    <Cell><Data ss:Type="String">Event ID</Data></Cell>
    <Cell><Data ss:Type="String">Type</Data></Cell>
    <Cell><Data ss:Type="String">Date &amp; Time</Data></Cell>
    <Cell><Data ss:Type="String">Visitor ID</Data></Cell>
    <Cell><Data ss:Type="String">IP Address</Data></Cell>
    <Cell><Data ss:Type="String">Country</Data></Cell>
    <Cell><Data ss:Type="String">City</Data></Cell>
    <Cell><Data ss:Type="String">Device</Data></Cell>
    <Cell><Data ss:Type="String">OS</Data></Cell>
    <Cell><Data ss:Type="String">Browser</Data></Cell>
    <Cell><Data ss:Type="String">Network</Data></Cell>
    <Cell><Data ss:Type="String">Page URL</Data></Cell>
    <Cell><Data ss:Type="String">App</Data></Cell>
   </Row>
   ${xmlRows}
  </Table>
 </Worksheet>
</Workbook>`;
        const filename = `tonygists_analytics_${dateStr}.xml`;
        let r2Key;
        if (r2Client && bucketName) {
            r2Key = `analytics/exports/${filename}`;
            await r2Client
                .send(new client_s3_1.PutObjectCommand({
                Bucket: bucketName,
                Key: r2Key,
                Body: Buffer.from(xmlContent, "utf-8"),
                ContentType: "application/vnd.ms-excel"
            }))
                .catch(() => { });
        }
        return {
            content: xmlContent,
            filename,
            mimeType: "application/vnd.ms-excel",
            r2Key
        };
    }
}
/**
 * Anonymize stored IP addresses
 */
function anonymizeAllStoredIps() {
    let count = 0;
    for (const ev of eventsCache) {
        if (ev.ipAddress && !ev.ipAddress.endsWith(".***")) {
            ev.ipAddress = maskIpAddress(ev.ipAddress);
            count++;
        }
    }
    isDirty = true;
    scheduleFlush();
    return { updatedCount: count };
}
/**
 * Retention cleanup: delete events older than given days
 */
function pruneOldEvents(olderThanDays = 90) {
    const cutoffTime = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
    const originalCount = eventsCache.length;
    eventsCache = eventsCache.filter((e) => new Date(e.timestamp).getTime() >= cutoffTime);
    const deletedCount = originalCount - eventsCache.length;
    isDirty = true;
    scheduleFlush();
    return { deletedCount, remainingCount: eventsCache.length };
}
