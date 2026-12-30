/**
 * Shared Download Monitoring, Email Notification & Ad Event Service
 * Pure Web-standard TypeScript compatible with both Cloudflare D1 (Worker) and better-sqlite3 (Express).
 */

import {
  DEFAULT_DOWNLOAD_ALERT_RECIPIENT,
  DEFAULT_DOWNLOAD_NOTIFICATION_SETTINGS,
  DownloadActivityRecord,
  DownloadEventStage,
  DownloadNotificationSettings,
  RequestVisitorMetadata,
  escapeCsvCell,
  formatActivityDateAndTime,
  formatBrowserSummary,
  formatDeviceSummary,
  formatDownloadAlertEmail,
  formatLocationSummary,
  formatOsSummary,
  formatStageLabel,
  maskIpAddress,
  sanitizeDownloadNotificationSettings,
  shouldNotifyForStage,
} from "./downloadTracking";
import {
  buildTransactionalEmailHtml,
  resolveResendConfig,
  sendResendEmail,
} from "./emailService";

export interface MonitoringDbAdapter {
  all(sql: string, params?: any[]): Promise<any[]>;
  first(sql: string, params?: any[]): Promise<any | null>;
  run(sql: string, params?: any[]): Promise<void>;
}

const SETTINGS_COLLECTION = "settings";
const SETTINGS_ID = "download_notifications";

export function createD1MonitoringAdapter(db: any): MonitoringDbAdapter {
  return {
    async all(sql, params = []) {
      const stmt = params.length > 0 ? db.prepare(sql).bind(...params) : db.prepare(sql);
      const res = await stmt.all();
      return Array.isArray(res?.results) ? res.results : [];
    },
    async first(sql, params = []) {
      const stmt = params.length > 0 ? db.prepare(sql).bind(...params) : db.prepare(sql);
      return (await stmt.first()) || null;
    },
    async run(sql, params = []) {
      const stmt = params.length > 0 ? db.prepare(sql).bind(...params) : db.prepare(sql);
      await stmt.run();
    },
  };
}

export function createSqliteMonitoringAdapter(sqliteDb: any): MonitoringDbAdapter {
  return {
    async all(sql, params = []) {
      return sqliteDb.prepare(sql).all(...params);
    },
    async first(sql, params = []) {
      return sqliteDb.prepare(sql).get(...params) || null;
    },
    async run(sql, params = []) {
      sqliteDb.prepare(sql).run(...params);
    },
  };
}

export async function ensureDownloadMonitoringTables(db: MonitoringDbAdapter): Promise<void> {
  const createStatements = [
    `CREATE TABLE IF NOT EXISTS download_email_notifications (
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
    `CREATE TABLE IF NOT EXISTS html_ad_events (
      id TEXT PRIMARY KEY,
      ad_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      visitor_id TEXT,
      device_type TEXT,
      country TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS kv_documents (
      collection TEXT NOT NULL,
      id TEXT NOT NULL,
      data TEXT NOT NULL,
      updated_at TEXT,
      PRIMARY KEY (collection, id)
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_dl_email_notif_dedup ON download_email_notifications(activity_id, recipient_email)`,
    `CREATE INDEX IF NOT EXISTS idx_dl_email_notif_status ON download_email_notifications(status)`,
    `CREATE INDEX IF NOT EXISTS idx_html_ad_events_ad ON html_ad_events(ad_id, event_type)`,
  ];
  for (const sql of createStatements) {
    try {
      await db.run(sql);
    } catch {}
  }

  const downloadColumns: Array<[string, string]> = [
    ["app_category", "TEXT"],
    ["user_email", "TEXT"],
    ["visitor_type", "TEXT DEFAULT 'guest'"],
    ["country_code", "TEXT"],
    ["region", "TEXT"],
    ["city", "TEXT"],
    ["device_type", "TEXT"],
    ["device_brand", "TEXT"],
    ["device_model", "TEXT"],
    ["os", "TEXT"],
    ["os_version", "TEXT"],
    ["browser", "TEXT"],
    ["browser_version", "TEXT"],
    ["referrer", "TEXT"],
    ["download_type", "TEXT DEFAULT 'internal_r2'"],
    ["event_stage", "TEXT DEFAULT 'clicked'"],
    ["activity_date", "TEXT"],
    ["activity_time", "TEXT"],
    ["email_status", "TEXT DEFAULT 'pending'"],
    ["is_suspicious", "INTEGER DEFAULT 0"],
    ["suspicious_reason", "TEXT"],
    ["updated_at", "TEXT"],
  ];
  for (const [colName, colDef] of downloadColumns) {
    try {
      await db.run(`ALTER TABLE downloads ADD COLUMN ${colName} ${colDef}`);
    } catch {}
  }

  const htmlColumns: Array<[string, string]> = [
    ["device_target", "TEXT DEFAULT 'all'"],
    ["start_date", "TEXT"],
    ["expiry_date", "TEXT"],
    ["impressions_count", "INTEGER DEFAULT 0"],
    ["clicks_count", "INTEGER DEFAULT 0"],
  ];
  for (const [colName, colDef] of htmlColumns) {
    try {
      await db.run(`ALTER TABLE html_blocks ADD COLUMN ${colName} ${colDef}`);
    } catch {}
  }
}

export async function getDownloadNotificationSettings(
  db: MonitoringDbAdapter,
  env?: Record<string, any> | null
): Promise<DownloadNotificationSettings> {
  const envDefault = String(env?.DOWNLOAD_ALERT_EMAIL || DEFAULT_DOWNLOAD_ALERT_RECIPIENT).trim();
  try {
    const row = await db.first(
      "SELECT data FROM kv_documents WHERE collection = ? AND id = ? LIMIT 1",
      [SETTINGS_COLLECTION, SETTINGS_ID]
    );
    if (row?.data) {
      const parsed = JSON.parse(row.data);
      return sanitizeDownloadNotificationSettings({
        ...DEFAULT_DOWNLOAD_NOTIFICATION_SETTINGS,
        recipientEmail: envDefault,
        ...parsed,
      });
    }
  } catch {}
  return sanitizeDownloadNotificationSettings({
    ...DEFAULT_DOWNLOAD_NOTIFICATION_SETTINGS,
    recipientEmail: envDefault,
  });
}

export async function saveDownloadNotificationSettings(
  db: MonitoringDbAdapter,
  incoming: any,
  updatedBy: string
): Promise<DownloadNotificationSettings> {
  const clean = sanitizeDownloadNotificationSettings(incoming, updatedBy);
  await db.run(
    `INSERT INTO kv_documents (collection, id, data, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    [SETTINGS_COLLECTION, SETTINGS_ID, JSON.stringify(clean), clean.updatedAt]
  );
  return clean;
}

export function mapDownloadRowToActivity(row: any): DownloadActivityRecord {
  const createdAt = String(row.created_at || row.completed_at || new Date().toISOString());
  const dt = formatActivityDateAndTime(createdAt);
  const rawStage = String(row.event_stage || row.status || "clicked").toLowerCase();
  const validStage: DownloadEventStage =
    rawStage === "started" ||
    rawStage === "link_opened" ||
    rawStage === "completed" ||
    rawStage === "failed"
      ? rawStage
      : "clicked";
  const hasUser = Boolean(row.user_id || row.user_email);
  return {
    id: String(row.id || ""),
    sessionId: String(row.session_id || row.id || ""),
    appId: String(row.app_id || ""),
    appName: String(row.app_name || row.app_id || ""),
    appCategory: String(row.app_category || "Unavailable"),
    packageName: String(row.package_name || ""),
    version: String(row.version || ""),
    userId: String(row.user_id || ""),
    userEmail: String(row.user_email || ""),
    visitorType: row.visitor_type === "registered" || hasUser ? "registered" : "guest",
    ipAddress: String(row.ip_address || "Unavailable"),
    countryCode: String(row.country_code || "XX"),
    country: String(row.country || "Unknown"),
    region: String(row.region || "Unavailable"),
    city: String(row.city || "Unavailable"),
    deviceType: String(row.device_type || "Unknown"),
    deviceBrand: String(row.device_brand || "Unknown"),
    deviceModel: String(row.device_model || "Unavailable"),
    os: String(row.os || "Unknown"),
    osVersion: String(row.os_version || ""),
    browser: String(row.browser || "Unknown"),
    browserVersion: String(row.browser_version || ""),
    userAgent: String(row.user_agent || ""),
    referrer: String(row.referrer || "Unavailable"),
    downloadType:
      row.download_type === "external_link" || row.download_type === "local"
        ? row.download_type
        : "internal_r2",
    status: validStage,
    eventStage: validStage,
    activityDate: String(row.activity_date || dt.date),
    activityTime: String(row.activity_time || dt.time),
    bytesTransferred: Number(row.bytes_transferred || 0),
    fileSizeBytes: Number(row.file_size_bytes || 0),
    errorMessage: String(row.error_message || ""),
    emailStatus: (["pending", "sent", "failed", "skipped"].includes(String(row.email_status))
      ? row.email_status
      : "skipped") as DownloadActivityRecord["emailStatus"],
    isSuspicious: Boolean(row.is_suspicious),
    suspiciousReason: String(row.suspicious_reason || ""),
    createdAt,
    completedAt: row.completed_at || null,
    updatedAt: row.updated_at || createdAt,
  };
}

/**
 * Records a download activity event accurately distinguishing:
 *   - clicked (button click)
 *   - started (server started preparing/redirecting verified APK)
 *   - link_opened (external link opened — completion cannot be verified)
 *   - completed (verified file transfer completed)
 *   - failed (binary missing / blocked / error)
 */
export async function recordDownloadActivity(params: {
  db: MonitoringDbAdapter;
  env?: Record<string, any> | null;
  app: {
    id: string;
    name?: string;
    category?: string;
    packageName?: string;
    version?: string;
  };
  visitor: RequestVisitorMetadata;
  stage: DownloadEventStage;
  downloadType: "internal_r2" | "external_link" | "local";
  sessionId?: string;
  userId?: string;
  userEmail?: string;
  errorMessage?: string;
  bytesTransferred?: number;
  fileSizeBytes?: number;
  sendEmail?: boolean;
}): Promise<{
  activity: DownloadActivityRecord;
  deduplicated: boolean;
  emailResult?: { status: "sent" | "failed" | "skipped"; errorMessage?: string | null; resendEmailId?: string | null };
}> {
  const { db, env, app, visitor, stage, downloadType } = params;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const dt = formatActivityDateAndTime(nowIso);
  const cleanSession = String(params.sessionId || "").trim() || `act_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;

  // Check if same session+app+stage already recorded (prevents duplicates on retries)
  const existingExact = await db.first(
    `SELECT * FROM downloads WHERE LOWER(app_id) = LOWER(?) AND session_id = ? AND event_stage = ? LIMIT 1`,
    [app.id, cleanSession, stage]
  ).catch(() => null);
  if (existingExact) {
    return { activity: mapDownloadRowToActivity(existingExact), deduplicated: true };
  }

  // Flag suspicious repeated activity: >= 5 records from same IP for same app in 10 minutes
  let isSuspicious = false;
  let suspiciousReason = "";
  if (visitor.ipAddress && visitor.ipAddress !== "Unavailable") {
    const tenMinAgoIso = new Date(nowMs - 10 * 60_000).toISOString();
    const recentRow = await db.first(
      `SELECT COUNT(*) as cnt FROM downloads
       WHERE LOWER(app_id) = LOWER(?) AND ip_address = ? AND created_at >= ?`,
      [app.id, visitor.ipAddress, tenMinAgoIso]
    ).catch(() => null);
    const recentCnt = Number(recentRow?.cnt || 0);
    if (recentCnt >= 4) {
      isSuspicious = true;
      suspiciousReason = `${recentCnt + 1} download events from same IP in 10 min`;
    }
  }

  const activityId = `act_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;
  const visitorType: "registered" | "guest" =
    params.userId || params.userEmail ? "registered" : "guest";
  const completedAt = stage === "completed" ? nowIso : null;

  const settings = await getDownloadNotificationSettings(db, env);
  const willNotify = params.sendEmail !== false && shouldNotifyForStage(settings, stage);
  const initialEmailStatus = willNotify ? "pending" : "skipped";

  await db.run(
    `INSERT INTO downloads (
      id, app_id, app_name, app_category, package_name, version,
      user_id, user_email, visitor_type,
      ip_address, country_code, country, region, city,
      device_type, device_brand, device_model,
      os, os_version, browser, browser_version, user_agent, referrer,
      download_type, status, event_stage, activity_date, activity_time,
      bytes_transferred, file_size_bytes, session_id, error_message,
      email_status, is_suspicious, suspicious_reason,
      created_at, completed_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      activityId,
      app.id,
      app.name || app.id,
      app.category || "Unavailable",
      app.packageName || "",
      app.version || "",
      params.userId || "",
      params.userEmail || "",
      visitorType,
      visitor.ipAddress,
      visitor.countryCode,
      visitor.country,
      visitor.region,
      visitor.city,
      visitor.device.deviceType,
      visitor.device.deviceBrand,
      visitor.device.deviceModel,
      visitor.device.os,
      visitor.device.osVersion,
      visitor.device.browser,
      visitor.device.browserVersion,
      visitor.userAgent,
      visitor.referrer,
      downloadType,
      stage,
      stage,
      dt.date,
      dt.time,
      Number(params.bytesTransferred || 0),
      Number(params.fileSizeBytes || 0),
      cleanSession,
      String(params.errorMessage || ""),
      initialEmailStatus,
      isSuspicious ? 1 : 0,
      suspiciousReason,
      nowIso,
      completedAt,
      nowIso,
    ]
  );

  const activity: DownloadActivityRecord = {
    id: activityId,
    sessionId: cleanSession,
    appId: app.id,
    appName: app.name || app.id,
    appCategory: app.category || "Unavailable",
    packageName: app.packageName || "",
    version: app.version || "",
    userId: params.userId || "",
    userEmail: params.userEmail || "",
    visitorType,
    ipAddress: visitor.ipAddress,
    countryCode: visitor.countryCode,
    country: visitor.country,
    region: visitor.region,
    city: visitor.city,
    deviceType: visitor.device.deviceType,
    deviceCategory: visitor.device.deviceCategory,
    deviceBrand: visitor.device.deviceBrand,
    deviceModel: visitor.device.deviceModel,
    os: visitor.device.os,
    osVersion: visitor.device.osVersion,
    browser: visitor.device.browser,
    browserVersion: visitor.device.browserVersion,
    userAgent: visitor.userAgent,
    referrer: visitor.referrer,
    downloadType,
    status: stage,
    eventStage: stage,
    activityDate: dt.date,
    activityTime: dt.time,
    bytesTransferred: Number(params.bytesTransferred || 0),
    fileSizeBytes: Number(params.fileSizeBytes || 0),
    errorMessage: String(params.errorMessage || ""),
    emailStatus: initialEmailStatus,
    isSuspicious,
    suspiciousReason,
    createdAt: nowIso,
    completedAt,
    updatedAt: nowIso,
  };

  if (!willNotify) {
    return { activity, deduplicated: false, emailResult: { status: "skipped" } };
  }

  const emailResult = await dispatchDownloadAlertEmail({ db, env, activity, recipientEmail: settings.recipientEmail });
  activity.emailStatus = emailResult.status;
  return { activity, deduplicated: false, emailResult };
}

/**
 * Dispatches a deduplicated admin alert email via Resend and stores delivery status.
 */
export async function dispatchDownloadAlertEmail(params: {
  db: MonitoringDbAdapter;
  env?: Record<string, any> | null;
  activity: DownloadActivityRecord;
  recipientEmail?: string;
  forceRetryNotificationId?: string;
}): Promise<{
  status: "sent" | "failed" | "skipped";
  notificationId: string;
  resendEmailId?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}> {
  const { db, env, activity } = params;
  const recipient = String(params.recipientEmail || env?.DOWNLOAD_ALERT_EMAIL || DEFAULT_DOWNLOAD_ALERT_RECIPIENT)
    .trim()
    .toLowerCase();
  const formatted = formatDownloadAlertEmail(activity);
  const nowIso = new Date().toISOString();

  // Check existing notification record for deduplication
  let existing = params.forceRetryNotificationId
    ? await db.first("SELECT * FROM download_email_notifications WHERE id = ? LIMIT 1", [params.forceRetryNotificationId]).catch(() => null)
    : await db.first(
        "SELECT * FROM download_email_notifications WHERE activity_id = ? AND recipient_email = ? LIMIT 1",
        [activity.id, recipient]
      ).catch(() => null);

  if (existing && existing.status === "sent" && !params.forceRetryNotificationId) {
    return {
      status: "sent",
      notificationId: String(existing.id),
      resendEmailId: existing.resend_email_id || null,
    };
  }

  const notifId = existing?.id
    ? String(existing.id)
    : `dlmail_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const nextAttempts = Number(existing?.attempts || 0) + 1;

  if (!existing) {
    try {
      await db.run(
        `INSERT INTO download_email_notifications (
          id, activity_id, app_id, app_name, recipient_email, subject, status, attempts, created_at, last_attempt_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
        [notifId, activity.id, activity.appId, activity.appName, recipient, formatted.subject, nowIso, nowIso]
      );
    } catch {
      // Unique index race — already inserted by concurrent worker
      const raced = await db.first(
        "SELECT * FROM download_email_notifications WHERE activity_id = ? AND recipient_email = ? LIMIT 1",
        [activity.id, recipient]
      ).catch(() => null);
      if (raced && raced.status === "sent") {
        return { status: "sent", notificationId: String(raced.id), resendEmailId: raced.resend_email_id || null };
      }
    }
  }

  const config = resolveResendConfig(env || undefined);
  const sendRes = await sendResendEmail({
    config,
    to: recipient,
    subject: formatted.subject,
    text: formatted.text,
    html: buildTransactionalEmailHtml({
      title: formatted.title,
      subtitle: formatted.subtitle,
      bodyText: formatted.text,
      footerText: "Tonygists App Store • Automated Download Monitoring Alert",
    }),
    idempotencyKey: `tg-dl-alert-${activity.id}-${recipient}`,
    timeoutMs: 12000,
  });

  const finalStatus: "sent" | "failed" = sendRes.ok ? "sent" : "failed";
  const sentAt = sendRes.ok ? new Date().toISOString() : null;

  await db.run(
    `UPDATE download_email_notifications
     SET status = ?, attempts = ?, resend_email_id = ?, error_code = ?, error_message = ?, last_attempt_at = ?, sent_at = COALESCE(?, sent_at)
     WHERE id = ?`,
    [
      finalStatus,
      nextAttempts,
      sendRes.resendEmailId || null,
      sendRes.errorCode || null,
      sendRes.errorMessage || null,
      new Date().toISOString(),
      sentAt,
      notifId,
    ]
  ).catch(() => {});

  await db.run(
    "UPDATE downloads SET email_status = ?, updated_at = ? WHERE id = ?",
    [finalStatus, new Date().toISOString(), activity.id]
  ).catch(() => {});

  // Mirror into general email_logs if available
  try {
    await db.run(
      `INSERT INTO email_logs (id, category, reference_id, recipient_email, sender_email, subject, status, resend_email_id, error_code, error_message, created_at)
       VALUES (?, 'download_alert', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `elog_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        activity.id,
        recipient,
        config.senderAddress,
        formatted.subject,
        sendRes.ok ? "Sent" : "Failed",
        sendRes.resendEmailId || null,
        sendRes.errorCode || null,
        sendRes.errorMessage || null,
        new Date().toISOString(),
      ]
    );
  } catch {}

  return {
    status: finalStatus,
    notificationId: notifId,
    resendEmailId: sendRes.resendEmailId || null,
    errorCode: sendRes.errorCode || null,
    errorMessage: sendRes.errorMessage || null,
  };
}

export interface MonitoringQueryFilters {
  search?: string;
  appId?: string;
  country?: string;
  device?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  suspiciousOnly?: boolean;
  page?: number;
  offset?: number;
  limit?: number;
}

function buildDownloadsWhereClause(filters: MonitoringQueryFilters): { whereSql: string; params: any[] } {
  const where: string[] = [];
  const params: any[] = [];
  if (filters.search && filters.search.trim()) {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    where.push("(LOWER(COALESCE(app_name, '')) LIKE ? OR LOWER(COALESCE(app_id, '')) LIKE ? OR LOWER(COALESCE(ip_address, '')) LIKE ? OR LOWER(COALESCE(user_email, '')) LIKE ? OR LOWER(COALESCE(city, '')) LIKE ? OR LOWER(COALESCE(id, '')) LIKE ?)");
    params.push(q, q, q, q, q, q);
  }
  if (filters.appId && filters.appId !== "all") {
    where.push("LOWER(app_id) = LOWER(?)");
    params.push(filters.appId);
  }
  if (filters.country && filters.country !== "all") {
    where.push("LOWER(COALESCE(country, 'Unknown')) = LOWER(?)");
    params.push(filters.country);
  }
  if (filters.device && filters.device !== "all") {
    where.push("LOWER(COALESCE(device_type, 'Unknown')) = LOWER(?)");
    params.push(filters.device);
  }
  if (filters.status && filters.status !== "all") {
    where.push("LOWER(COALESCE(event_stage, status, 'clicked')) = LOWER(?)");
    params.push(filters.status);
  }
  if (filters.dateFrom) {
    where.push("created_at >= ?");
    params.push(`${filters.dateFrom}T00:00:00.000Z`);
  }
  if (filters.dateTo) {
    where.push("created_at <= ?");
    params.push(`${filters.dateTo}T23:59:59.999Z`);
  }
  if (filters.suspiciousOnly) {
    where.push("is_suspicious = 1");
  }
  return { whereSql: where.length > 0 ? `WHERE ${where.join(" AND ")}` : "", params };
}

export async function queryDownloadMonitoringData(
  db: MonitoringDbAdapter,
  filters: MonitoringQueryFilters
): Promise<any> {
  const limit = Math.min(200, Math.max(5, Number(filters.limit || 30)));
  const offset =
    typeof filters.offset === "number" && Number.isFinite(filters.offset) && filters.offset >= 0
      ? Math.floor(filters.offset)
      : (Math.max(1, Number(filters.page || 1)) - 1) * limit;
  const page = Math.floor(offset / limit) + 1;

  const { whereSql, params } = buildDownloadsWhereClause(filters);

  const [filteredRows, totalRow, allSummaryRows, filterOptionsRows, emailStatsRows] = await Promise.all([
    db.all(`SELECT * FROM downloads ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...params, limit, offset]).catch(() => []),
    db.first(`SELECT COUNT(*) as total FROM downloads ${whereSql}`, params).catch(() => ({ total: 0 })),
    db.all(
      `SELECT app_id, app_name, country, country_code, device_type, event_stage, status, is_suspicious, ip_address, created_at
       FROM downloads ORDER BY created_at DESC LIMIT 5000`
    ).catch(() => []),
    db.all(
      `SELECT DISTINCT COALESCE(NULLIF(country, ''), 'Unknown') as country FROM downloads ORDER BY country ASC LIMIT 200`
    ).catch(() => []),
    db.all(
      `SELECT LOWER(COALESCE(status, 'pending')) as status, COUNT(*) as cnt FROM download_email_notifications GROUP BY LOWER(COALESCE(status, 'pending'))`
    ).catch(() => []),
  ]);

  let emailsSentCount = 0;
  let emailsFailedCount = 0;
  for (const row of emailStatsRows || []) {
    if (row.status === "sent") emailsSentCount = Number(row.cnt || 0);
    else if (row.status === "failed") emailsFailedCount = Number(row.cnt || 0);
  }

  // Compute time boundaries in Africa/Lagos (UTC+1)
  const lagosOffsetMs = 3600_000;
  const nowLagos = new Date(Date.now() + lagosOffsetMs);
  const todayStartMs = Date.UTC(nowLagos.getUTCFullYear(), nowLagos.getUTCMonth(), nowLagos.getUTCDate()) - lagosOffsetMs;
  const weekStartMs = todayStartMs - 6 * 86_400_000;
  const monthStartMs = Date.UTC(nowLagos.getUTCFullYear(), nowLagos.getUTCMonth(), 1) - lagosOffsetMs;

  let totalClicks = 0;
  let totalStarted = 0;
  let totalLinkOpened = 0;
  let totalCompleted = 0;
  let totalFailed = 0;
  let downloadsToday = 0;
  let downloadsThisWeek = 0;
  let downloadsThisMonth = 0;
  let suspiciousCount = 0;

  const appCounts = new Map<string, { appId: string; appName: string; clicks: number; completed: number; count: number }>();
  const countryCounts = new Map<string, { country: string; countryCode: string; count: number }>();
  const deviceCounts = new Map<string, number>();
  const dailyMap = new Map<string, { date: string; clicks: number; completed: number; failed: number; total: number }>();
  const monthlyMap = new Map<string, { month: string; clicks: number; completed: number; failed: number; total: number }>();

  for (const r of allSummaryRows) {
    const stage = String(r.event_stage || r.status || "clicked").toLowerCase();
    if (stage === "clicked") totalClicks++;
    else if (stage === "started") totalStarted++;
    else if (stage === "link_opened") totalLinkOpened++;
    else if (stage === "completed") totalCompleted++;
    else if (stage === "failed") totalFailed++;

    if (Number(r.is_suspicious || 0) === 1) suspiciousCount++;

    const tsMs = r.created_at ? new Date(r.created_at).getTime() : 0;
    if (tsMs >= todayStartMs) downloadsToday++;
    if (tsMs >= weekStartMs) downloadsThisWeek++;
    if (tsMs >= monthStartMs) downloadsThisMonth++;

    const aid = String(r.app_id || "unknown");
    const appEntry = appCounts.get(aid) || { appId: aid, appName: String(r.app_name || aid), clicks: 0, completed: 0, count: 0 };
    appEntry.count++;
    if (stage === "clicked") appEntry.clicks++;
    if (stage === "completed") appEntry.completed++;
    appCounts.set(aid, appEntry);

    const country = String(r.country || "Unknown") || "Unknown";
    const countryCode = String(r.country_code || "XX").toUpperCase();
    const cEntry = countryCounts.get(country) || { country, countryCode, count: 0 };
    cEntry.count++;
    if ((!cEntry.countryCode || cEntry.countryCode === "XX") && countryCode && countryCode !== "XX") {
      cEntry.countryCode = countryCode;
    }
    countryCounts.set(country, cEntry);

    const device = String(r.device_type || "Unknown") || "Unknown";
    deviceCounts.set(device, (deviceCounts.get(device) || 0) + 1);

    if (tsMs > 0) {
      const lagosDay = new Date(tsMs + lagosOffsetMs).toISOString().slice(0, 10);
      const dayEntry = dailyMap.get(lagosDay) || { date: lagosDay, clicks: 0, completed: 0, failed: 0, total: 0 };
      dayEntry.total++;
      if (stage === "clicked") dayEntry.clicks++;
      if (stage === "completed") dayEntry.completed++;
      if (stage === "failed") dayEntry.failed++;
      dailyMap.set(lagosDay, dayEntry);

      const monthKey = lagosDay.slice(0, 7);
      const monthEntry = monthlyMap.get(monthKey) || { month: monthKey, clicks: 0, completed: 0, failed: 0, total: 0 };
      monthEntry.total++;
      if (stage === "clicked") monthEntry.clicks++;
      if (stage === "completed") monthEntry.completed++;
      if (stage === "failed") monthEntry.failed++;
      monthlyMap.set(monthKey, monthEntry);
    }
  }

  const totalAll = Math.max(allSummaryRows.length, 1);
  const topCountries = Array.from(countryCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 12)
    .map((entry) => ({
      country: entry.country,
      countryCode: entry.countryCode,
      count: entry.count,
      percentage: Math.round((entry.count / totalAll) * 100),
    }));

  const topDevices = Array.from(deviceCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([deviceType, count]) => ({ deviceType, count, percentage: Math.round((count / totalAll) * 100) }));

  const topApps = Array.from(appCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);

  const availableDevices = Array.from(deviceCounts.keys()).sort();
  const availableCountries = (filterOptionsRows || []).map((r: any) => String(r.country || "Unknown"));

  const total = Number(totalRow?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return {
    success: true,
    summary: {
      totalEvents: allSummaryRows.length,
      totalClicks,
      totalStarted,
      totalLinkOpened,
      totalCompleted,
      totalFailed,
      downloadsToday,
      downloadsThisWeek,
      downloadsThisMonth,
      suspiciousCount,
      emailsSentCount,
      emailsFailedCount,
    },
    dailyBreakdown: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-30),
    monthlyBreakdown: Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month)).slice(-12),
    topApps,
    topCountries,
    topDevices,
    activities: (filteredRows || []).map(mapDownloadRowToActivity),
    pagination: { total, limit, offset, page, totalPages },
    filterOptions: {
      countries: availableCountries,
      devices: availableDevices,
    },
  };
}

export function mapNotificationLogRow(row: any) {
  return {
    ...row,
    attempt_count: Number(row?.attempts ?? row?.attempt_count ?? 0),
    provider_message_id: row?.resend_email_id ?? row?.provider_message_id ?? null,
    body_text: row?.body_text || "",
  };
}

export async function exportDownloadActivitiesCsv(
  db: MonitoringDbAdapter,
  filters: MonitoringQueryFilters,
  opts?: { maskIp?: boolean; excelBom?: boolean }
): Promise<string> {
  const { whereSql, params } = buildDownloadsWhereClause(filters);
  const rows = await db.all(
    `SELECT * FROM downloads ${whereSql} ORDER BY created_at DESC LIMIT 5000`,
    params
  ).catch(() => []);

  const headers = [
    "Activity ID",
    "Visitor",
    "User Email",
    "App Name",
    "App ID",
    "App Category",
    "Device",
    "OS",
    "Country",
    "Region/State",
    "City",
    "IP Address",
    "Browser",
    "Referring Page",
    "Activity Status",
    "Download Type",
    "Email Alert Status",
    "Flagged Suspicious",
    "Date",
    "Time",
    "ISO Timestamp",
  ];

  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const raw of rows) {
    const rec = mapDownloadRowToActivity(raw);
    const ipVal = opts?.maskIp ? maskIpAddress(rec.ipAddress) : rec.ipAddress;
    const rowValues = [
      rec.id,
      rec.visitorType === "registered" ? "Registered User" : "Guest",
      rec.userEmail || "",
      rec.appName,
      rec.appId,
      rec.appCategory,
      formatDeviceSummary(rec),
      formatOsSummary(rec.os, rec.osVersion),
      rec.country,
      rec.region,
      rec.city,
      ipVal,
      formatBrowserSummary(rec.browser, rec.browserVersion),
      rec.referrer,
      formatStageLabel(rec.eventStage),
      rec.downloadType === "external_link" ? "External Link" : "Internal APK",
      rec.emailStatus || "skipped",
      rec.isSuspicious ? `Yes (${rec.suspiciousReason})` : "No",
      rec.activityDate,
      rec.activityTime,
      rec.createdAt,
    ];
    lines.push(rowValues.map(escapeCsvCell).join(","));
  }
  const csv = lines.join("\r\n");
  return opts?.excelBom ? `\uFEFF${csv}` : csv;
}

export async function recordHtmlAdEvent(params: {
  db: MonitoringDbAdapter;
  adId: string;
  eventType: "impression" | "click";
  visitor: RequestVisitorMetadata;
  visitorId?: string;
}): Promise<{ ok: boolean; impressionsCount?: number; clicksCount?: number }> {
  const { db, adId, eventType, visitor } = params;
  const eventId = `ad_${eventType}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const nowIso = new Date().toISOString();

  await db.run(
    `INSERT INTO html_ad_events (id, ad_id, event_type, visitor_id, device_type, country, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      eventId,
      adId,
      eventType,
      String(params.visitorId || "").slice(0, 64),
      visitor.device.deviceType,
      visitor.country,
      nowIso,
    ]
  ).catch(() => {});

  if (eventType === "impression") {
    await db.run(
      "UPDATE html_blocks SET impressions_count = COALESCE(impressions_count, 0) + 1 WHERE id = ?",
      [adId]
    ).catch(() => {});
  } else {
    await db.run(
      "UPDATE html_blocks SET clicks_count = COALESCE(clicks_count, 0) + 1 WHERE id = ?",
      [adId]
    ).catch(() => {});
  }

  const updated = await db.first(
    "SELECT impressions_count, clicks_count FROM html_blocks WHERE id = ? LIMIT 1",
    [adId]
  ).catch(() => null);
  return {
    ok: true,
    impressionsCount: Number(updated?.impressions_count || 0),
    clicksCount: Number(updated?.clicks_count || 0),
  };
}
