import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Filter,
  Globe,
  Laptop,
  Mail,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Smartphone,
  Trash2,
  UserCheck,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { AppDetails } from "../types";
import { getClientAuthHeaders } from "../firebase";
import {
  DEFAULT_DOWNLOAD_NOTIFICATION_SETTINGS,
  DownloadActivityRecord,
  DownloadNotificationSettings,
  formatActivityDateAndTime,
  formatBrowserSummary,
  formatDeviceSummary,
  formatLocationSummary,
  formatOsSummary,
  formatStageLabel,
} from "../lib/downloadTracking";

interface DownloadMonitoringPanelProps {
  userEmail: string;
  isSuperAdmin: boolean;
  apps: AppDetails[];
}

interface MonitoringSummary {
  totalClicks: number;
  totalStarted: number;
  totalLinkOpened: number;
  totalCompleted: number;
  totalFailed: number;
  downloadsToday: number;
  downloadsThisWeek: number;
  downloadsThisMonth: number;
  suspiciousCount: number;
  emailsSentCount: number;
  emailsFailedCount: number;
}

interface MonitoringResponse {
  success: boolean;
  summary: MonitoringSummary;
  dailyBreakdown: Array<{ date: string; total: number; clicks: number; completed: number; failed: number }>;
  monthlyBreakdown: Array<{ month: string; total: number; clicks: number; completed: number; failed: number }>;
  topApps: Array<{ appId: string; appName: string; count: number }>;
  topCountries: Array<{ country: string; countryCode: string; count: number }>;
  topDevices: Array<{ deviceType: string; count: number }>;
  activities: DownloadActivityRecord[];
  pagination: { total: number; limit: number; offset: number };
  filterOptions: { countries: string[]; devices: string[] };
}

interface NotificationLogRecord {
  id: string;
  activity_id: string;
  app_id: string;
  app_name: string;
  recipient_email: string;
  subject: string;
  body_text: string;
  status: "sent" | "failed" | "skipped" | "pending";
  provider_message_id?: string | null;
  error_message?: string | null;
  attempt_count: number;
  created_at: string;
  sent_at?: string | null;
}

function getStageBadgeClass(stage: string): string {
  switch (stage) {
    case "completed":
      return "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800";
    case "started":
      return "bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800";
    case "link_opened":
      return "bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800";
    case "failed":
      return "bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800";
    default:
      return "bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800";
  }
}

export default function DownloadMonitoringPanel({
  userEmail,
  isSuperAdmin,
  apps,
}: DownloadMonitoringPanelProps) {
  const [subTab, setSubTab] = useState<"overview" | "activity" | "notifications" | "settings">("overview");
  const [chartMode, setChartMode] = useState<"daily" | "monthly">("daily");

  const [monitoringData, setMonitoringData] = useState<MonitoringResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [appIdFilter, setAppIdFilter] = useState("");
  const [countryFilter, setCountryFilter] = useState("");
  const [deviceFilter, setDeviceFilter] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [suspiciousOnly, setSuspiciousOnly] = useState(false);
  const [pageOffset, setPageOffset] = useState(0);
  const PAGE_LIMIT = 30;

  const [selectedActivity, setSelectedActivity] = useState<DownloadActivityRecord | null>(null);
  const [isExporting, setIsExporting] = useState<"csv" | "excel" | null>(null);

  // Email notification logs
  const [notificationLogs, setNotificationLogs] = useState<NotificationLogRecord[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [retryingLogId, setRetryingLogId] = useState<string | null>(null);

  // Settings & retention
  const [settings, setSettings] = useState<DownloadNotificationSettings>(DEFAULT_DOWNLOAD_NOTIFICATION_SETTINGS);
  const [isLoadingSettings, setIsLoadingSettings] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [showPurgeConfirm, setShowPurgeConfirm] = useState(false);
  const [isPurging, setIsPurging] = useState(false);

  const buildFilterParams = useCallback(() => {
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set("search", searchQuery.trim());
    if (appIdFilter) params.set("appId", appIdFilter);
    if (countryFilter) params.set("country", countryFilter);
    if (deviceFilter) params.set("deviceType", deviceFilter);
    if (stageFilter) params.set("stage", stageFilter);
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    if (suspiciousOnly) params.set("suspiciousOnly", "true");
    return params;
  }, [searchQuery, appIdFilter, countryFilter, deviceFilter, stageFilter, dateFrom, dateTo, suspiciousOnly]);

  const loadMonitoringData = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const headers = await getClientAuthHeaders();
      const params = buildFilterParams();
      params.set("limit", String(PAGE_LIMIT));
      params.set("offset", String(pageOffset));
      const res = await fetch(`/api/admin/downloads/monitoring?${params.toString()}`, {
        headers,
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || `Failed to load download monitoring (HTTP ${res.status})`);
      }
      setMonitoringData(data);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to load download monitoring metrics.");
    } finally {
      setIsLoading(false);
    }
  }, [buildFilterParams, pageOffset]);

  const loadNotificationLogs = useCallback(async () => {
    setIsLoadingLogs(true);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/admin/downloads/notifications?limit=100`, {
        headers,
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setNotificationLogs(Array.isArray(data.notifications) ? data.notifications : []);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to load email notification logs.");
    } finally {
      setIsLoadingLogs(false);
    }
  }, []);

  const loadSettings = useCallback(async () => {
    setIsLoadingSettings(true);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/admin/downloads/settings`, {
        headers,
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data.settings) {
        setSettings(data.settings);
      }
    } catch {} finally {
      setIsLoadingSettings(false);
    }
  }, []);

  useEffect(() => {
    loadMonitoringData();
  }, [loadMonitoringData]);

  useEffect(() => {
    if (subTab === "notifications") {
      loadNotificationLogs();
    } else if (subTab === "settings") {
      loadSettings();
    }
  }, [subTab, loadNotificationLogs, loadSettings]);

  useEffect(() => {
    if (!selectedActivity) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedActivity(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedActivity]);

  const handleResetFilters = () => {
    setSearchQuery("");
    setAppIdFilter("");
    setCountryFilter("");
    setDeviceFilter("");
    setStageFilter("");
    setDateFrom("");
    setDateTo("");
    setSuspiciousOnly(false);
    setPageOffset(0);
  };

  const handleExport = async (format: "csv" | "excel") => {
    setIsExporting(format);
    setErrorMsg(null);
    try {
      const headers = await getClientAuthHeaders();
      const params = buildFilterParams();
      params.set("format", format);
      const res = await fetch(`/api/admin/downloads/export?${params.toString()}`, {
        headers,
        cache: "no-store",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.message || `Export failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `tonygists-download-activity-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setSuccessMsg(`Exported ${format.toUpperCase()} download activity report.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to export download activity.");
    } finally {
      setIsExporting(null);
    }
  };

  const handleRetryEmail = async (logId: string) => {
    setRetryingLogId(logId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch(`/api/admin/downloads/notifications/${encodeURIComponent(logId)}/retry`, {
        method: "POST",
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || "Email alert delivery failed during retry.");
      }
      setSuccessMsg("Email notification sent successfully.");
      await loadNotificationLogs();
      await loadMonitoringData();
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to retry email alert.");
      await loadNotificationLogs();
    } finally {
      setRetryingLogId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      setErrorMsg("Only Super Administrators can update download alert and retention settings.");
      return;
    }
    setIsSavingSettings(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch(`/api/admin/downloads/settings`, {
        method: "PUT",
        headers,
        body: JSON.stringify(settings),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || `Failed to save settings (HTTP ${res.status})`);
      }
      setSettings(data.settings || settings);
      setSuccessMsg("Download alert and retention settings updated.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to save download settings.");
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleRetentionPurge = async () => {
    if (!isSuperAdmin) return;
    setIsPurging(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch(`/api/admin/downloads/retention-purge`, {
        method: "POST",
        headers,
        body: JSON.stringify({ retentionDays: settings.retentionDays }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || "Retention purge failed.");
      }
      setShowPurgeConfirm(false);
      setSuccessMsg(
        `Retention purge completed: removed ${data.deletedActivities || 0} old download records and ${data.deletedNotifications || 0} alert logs.`
      );
      await loadMonitoringData();
    } catch (err: any) {
      setErrorMsg(err?.message || "Retention purge failed.");
    } finally {
      setIsPurging(false);
    }
  };

  const summary = monitoringData?.summary;
  const activities = monitoringData?.activities || [];
  const totalRows = monitoringData?.pagination?.total || 0;
  const series = chartMode === "daily"
    ? (monitoringData?.dailyBreakdown || [])
    : (monitoringData?.monthlyBreakdown || []);
  const maxChartValue = Math.max(1, ...series.map((d) => d.total || 0));

  return (
    <div className="space-y-6 animate-fade-in" id="download-monitoring-panel">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-black uppercase tracking-widest border border-indigo-200/60 dark:border-indigo-800/60">
              <Activity className="h-3.5 w-3.5" />
              Real-Time Server Telemetry
            </div>
            <h2 className="text-xl font-black text-slate-950 dark:text-white tracking-tight">
              APP DOWNLOAD MONITORING
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Authenticated admin view of APK download clicks, visitor devices, approximate IP geolocation, suspicious frequency flags, and administrator email alerts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => loadMonitoringData()}
              disabled={isLoading}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => handleExport("csv")}
              disabled={isExporting !== null}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {isExporting === "csv" ? "Exporting..." : "Export CSV"}
            </button>
            <button
              type="button"
              onClick={() => handleExport("excel")}
              disabled={isExporting !== null}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {isExporting === "excel" ? "Exporting..." : "Export Excel"}
            </button>
          </div>
        </div>

        {/* Sub-Navigation Pills */}
        <div className="flex flex-wrap gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">
          {[
            { id: "overview", label: "Summary & Breakdowns", icon: BarChart3 },
            { id: "activity", label: `Visitor Activity (${totalRows})`, icon: Users },
            { id: "notifications", label: "Email Alerts Log", icon: Mail },
            { id: "settings", label: "Alert & Retention Settings", icon: Settings },
          ].map((tabItem) => {
            const Icon = tabItem.icon;
            const active = subTab === tabItem.id;
            return (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => setSubTab(tabItem.id as any)}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${
                  active
                    ? "bg-slate-950 text-white dark:bg-white dark:text-slate-950 shadow-sm"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tabItem.label}
              </button>
            );
          })}
        </div>

        {/* Privacy Notice */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 flex items-start gap-2.5 text-[11px] text-slate-600 dark:text-slate-300">
          <Shield className="h-4 w-4 text-indigo-500 shrink-0 mt-0.5" />
          <div>
            <strong>Privacy &amp; Accuracy Notice:</strong> IP addresses, countries, regions, and cities are captured strictly from trusted server/Cloudflare request metadata when a download button is clicked. Geolocation values are approximate and no GPS coordinates are collected. Status reflects honest download stages (Clicked, Download Started, Download link opened, Verified Completed, or Failed).
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 text-xs font-bold flex items-center justify-between">
          <span className="flex items-center gap-2">
            <XCircle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {successMsg}
          </span>
          <button type="button" onClick={() => setSuccessMsg(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* 9 KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { label: "Total Clicks", val: summary?.totalClicks ?? 0, sub: `${summary?.totalLinkOpened ?? 0} External Link`, tone: "text-slate-900 dark:text-white" },
          { label: "Download Started", val: summary?.totalStarted ?? 0, sub: `${summary?.totalCompleted ?? 0} Verified Complete`, tone: "text-indigo-600 dark:text-indigo-400" },
          { label: "Failed Downloads", val: summary?.totalFailed ?? 0, sub: "Blocked / Error", tone: "text-rose-600 dark:text-rose-400" },
          { label: "Today (WAT)", val: summary?.downloadsToday ?? 0, sub: `${summary?.downloadsThisWeek ?? 0} This Week`, tone: "text-emerald-600 dark:text-emerald-400" },
          { label: "This Month", val: summary?.downloadsThisMonth ?? 0, sub: `${summary?.suspiciousCount ?? 0} Suspicious Flagged`, tone: "text-amber-600 dark:text-amber-400" },
        ].map((card) => (
          <div
            key={card.label}
            className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 shadow-xs space-y-1"
          >
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
              {card.label}
            </span>
            <span className={`text-2xl font-black block ${card.tone}`}>{card.val.toLocaleString()}</span>
            <span className="text-[11px] text-slate-500 font-semibold block">{card.sub}</span>
          </div>
        ))}
      </div>

      {/* Email status strip */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-black uppercase text-slate-400 block">External Link Opened</span>
            <span className="text-lg font-black text-sky-600 dark:text-sky-400">{(summary?.totalLinkOpened ?? 0).toLocaleString()}</span>
          </div>
          <ExternalLink className="h-5 w-5 text-sky-500" />
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-black uppercase text-slate-400 block">Verified Completed</span>
            <span className="text-lg font-black text-emerald-600 dark:text-emerald-400">{(summary?.totalCompleted ?? 0).toLocaleString()}</span>
          </div>
          <CheckCircle2 className="h-5 w-5 text-emerald-500" />
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-black uppercase text-slate-400 block">Alerts Sent / Failed</span>
            <span className="text-lg font-black text-slate-900 dark:text-white">
              {summary?.emailsSentCount ?? 0} <span className="text-xs font-bold text-rose-500">/ {summary?.emailsFailedCount ?? 0}</span>
            </span>
          </div>
          <Mail className="h-5 w-5 text-indigo-500" />
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-black uppercase text-slate-400 block">Suspicious Activity</span>
            <span className="text-lg font-black text-amber-600 dark:text-amber-400">{(summary?.suspiciousCount ?? 0).toLocaleString()}</span>
          </div>
          <ShieldAlert className="h-5 w-5 text-amber-500" />
        </div>
      </div>

      {/* TAB 1: OVERVIEW & BREAKDOWNS */}
      {subTab === "overview" && (
        <div className="space-y-6">
          {/* Daily / Monthly Trend */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  {chartMode === "daily" ? "Daily Download Activity (Last 30 Days)" : "Monthly Download Activity (Last 12 Months)"}
                </h3>
                <p className="text-[11px] text-slate-500">Click volume recorded by server endpoint across all apps.</p>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setChartMode("daily")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                    chartMode === "daily" ? "bg-indigo-600 text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  Daily (30d)
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode("monthly")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                    chartMode === "monthly" ? "bg-indigo-600 text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  Monthly (12m)
                </button>
              </div>
            </div>

            {series.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">No download records recorded yet for the selected period.</p>
            ) : (
              <div className="flex items-end gap-1.5 h-44 pt-4 overflow-x-auto">
                {series.map((bucket: any) => {
                  const label = chartMode === "daily" ? bucket.date : bucket.month;
                  const pct = Math.max(6, Math.round(((bucket.total || 0) / maxChartValue) * 100));
                  return (
                    <div
                      key={label}
                      className="flex-1 min-w-[22px] flex flex-col items-center gap-1 group"
                      title={`${label}: ${bucket.total} total (${bucket.completed || 0} completed, ${bucket.failed || 0} failed)`}
                    >
                      <span className="text-[10px] font-black text-slate-600 dark:text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity">
                        {bucket.total}
                      </span>
                      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-t-lg h-32 flex items-end overflow-hidden">
                        <div
                          className="w-full bg-gradient-to-t from-indigo-600 to-violet-500 rounded-t-lg transition-all"
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                      <span className="text-[9px] font-mono text-slate-400 truncate max-w-full">
                        {String(label).slice(-5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Breakdowns Grid: Top Apps, Top Countries, Top Devices */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Top Downloaded Apps */}
            <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-5 space-y-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Download className="h-4 w-4 text-indigo-500" />
                Top Downloaded Apps
              </h3>
              {(monitoringData?.topApps || []).length === 0 ? (
                <p className="text-xs text-slate-400 py-4">No download activity recorded yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {monitoringData!.topApps.map((item) => (
                    <div key={item.appId} className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      <div className="min-w-0">
                        <span className="font-extrabold text-slate-900 dark:text-white block truncate">{item.appName}</span>
                        <span className="text-[10px] font-mono text-slate-400 block truncate">{item.appId}</span>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-black shrink-0">
                        {item.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Top Countries */}
            <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-5 space-y-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Globe className="h-4 w-4 text-emerald-500" />
                Downloads by Country
              </h3>
              {(monitoringData?.topCountries || []).length === 0 ? (
                <p className="text-xs text-slate-400 py-4">No country telemetry recorded yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {monitoringData!.topCountries.map((item) => (
                    <div key={`${item.countryCode}-${item.country}`} className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      <span className="font-bold text-slate-800 dark:text-slate-200 truncate">
                        {item.country} {item.countryCode && item.countryCode !== "XX" ? `(${item.countryCode})` : ""}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-black shrink-0">
                        {item.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Top Devices */}
            <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-5 space-y-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Smartphone className="h-4 w-4 text-violet-500" />
                Downloads by Device Type
              </h3>
              {(monitoringData?.topDevices || []).length === 0 ? (
                <p className="text-xs text-slate-400 py-4">No device telemetry recorded yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {monitoringData!.topDevices.map((item) => (
                    <div key={item.deviceType} className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                      <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        {item.deviceType === "Windows" || item.deviceType === "Mac" ? <Laptop className="h-3.5 w-3.5 text-slate-400" /> : <Smartphone className="h-3.5 w-3.5 text-slate-400" />}
                        {item.deviceType}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300 font-black shrink-0">
                        {item.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: VISITOR ACTIVITY TABLE & FILTERS */}
      {(subTab === "activity" || subTab === "overview") && (
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Filter className="h-4 w-4 text-indigo-500" />
                Individual Download Activity Log
              </h3>
              <p className="text-[11px] text-slate-500">
                Filter by application, country, device, status stage, date range, or suspicious click alerts.
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline self-start sm:self-auto cursor-pointer"
            >
              Reset Filters
            </button>
          </div>

          {/* Filters Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); setPageOffset(0); }}
                placeholder="Search app, email, IP, city, ID..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
              />
            </div>

            <select
              value={appIdFilter}
              onChange={(e) => { setAppIdFilter(e.target.value); setPageOffset(0); }}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
            >
              <option value="">All Applications</option>
              {apps.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>

            <select
              value={countryFilter}
              onChange={(e) => { setCountryFilter(e.target.value); setPageOffset(0); }}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
            >
              <option value="">All Countries</option>
              {(monitoringData?.filterOptions?.countries || []).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>

            <select
              value={deviceFilter}
              onChange={(e) => { setDeviceFilter(e.target.value); setPageOffset(0); }}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
            >
              <option value="">All Devices</option>
              {(monitoringData?.filterOptions?.devices || []).map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>

            <select
              value={stageFilter}
              onChange={(e) => { setStageFilter(e.target.value); setPageOffset(0); }}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
            >
              <option value="">All Download Stages</option>
              <option value="clicked">Clicked</option>
              <option value="started">Download Started</option>
              <option value="link_opened">Download link opened</option>
              <option value="completed">Verified Completed</option>
              <option value="failed">Failed</option>
            </select>

            <input
              type="date"
              value={dateFrom}
              onChange={(e) => { setDateFrom(e.target.value); setPageOffset(0); }}
              aria-label="Filter from date"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
            />

            <input
              type="date"
              value={dateTo}
              onChange={(e) => { setDateTo(e.target.value); setPageOffset(0); }}
              aria-label="Filter to date"
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
            />

            <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={suspiciousOnly}
                onChange={(e) => { setSuspiciousOnly(e.target.checked); setPageOffset(0); }}
                className="rounded text-amber-600 focus:ring-amber-500"
              />
              <span>Suspicious Activity Only</span>
            </label>
          </div>

          {/* Activity Table */}
          {activities.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-xs text-slate-500">
              {isLoading ? "Loading download monitoring events..." : "No download activity records match the active filters."}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-100 dark:border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 text-[10px] font-black uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800">
                    <th className="py-3 px-3">Visitor</th>
                    <th className="py-3 px-3">App</th>
                    <th className="py-3 px-3">Device / OS / Browser</th>
                    <th className="py-3 px-3">Country / Region / City</th>
                    <th className="py-3 px-3">IP Address</th>
                    <th className="py-3 px-3">Activity</th>
                    <th className="py-3 px-3">Date &amp; Time</th>
                    <th className="py-3 px-3">Email Alert</th>
                    <th className="py-3 px-3 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {activities.map((rec) => {
                    const dt = rec.activityDate && rec.activityTime
                      ? { date: rec.activityDate, time: rec.activityTime }
                      : formatActivityDateAndTime(rec.createdAt);
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-3">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black ${
                            rec.visitorType === "registered"
                              ? "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                          }`}>
                            {rec.visitorType === "registered" ? <UserCheck className="h-3 w-3" /> : null}
                            {rec.visitorType === "registered" ? "Registered User" : "Guest"}
                          </span>
                          {rec.userEmail && (
                            <span className="block text-[10px] text-slate-500 mt-0.5 truncate max-w-[140px]">
                              {rec.userEmail}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-extrabold text-slate-900 dark:text-white block">{rec.appName}</span>
                          <span className="text-[10px] text-slate-400 font-mono block">{rec.appId} • {rec.appCategory}</span>
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-bold text-slate-800 dark:text-slate-200 block">{formatDeviceSummary(rec)}</span>
                          <span className="text-[10px] text-slate-500 block">
                            {formatOsSummary(rec.os, rec.osVersion)} • {formatBrowserSummary(rec.browser, rec.browserVersion)}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-bold text-slate-800 dark:text-slate-200 block">{rec.country}</span>
                          <span className="text-[10px] text-slate-500 block">{formatLocationSummary(rec.region, rec.city)}</span>
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {rec.ipAddress || "Unavailable"}
                          {rec.isSuspicious && (
                            <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 text-[9px] font-black">
                              <AlertTriangle className="h-2.5 w-2.5" /> Suspicious
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black border ${getStageBadgeClass(rec.eventStage || rec.status)}`}>
                            {formatStageLabel(rec.eventStage || rec.status)}
                          </span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="font-bold text-slate-800 dark:text-slate-200 block">{dt.date}</span>
                          <span className="text-[10px] text-slate-400 block">{dt.time}</span>
                        </td>
                        <td className="py-3 px-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            rec.emailStatus === "sent"
                              ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300"
                              : rec.emailStatus === "failed"
                              ? "bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                          }`}>
                            {rec.emailStatus || "pending"}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedActivity(rec)}
                            className="p-1.5 rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 cursor-pointer"
                            title="Inspect Full Activity Record"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {totalRows > PAGE_LIMIT && (
            <div className="flex items-center justify-between pt-2 text-xs font-bold text-slate-500">
              <span>
                Showing {pageOffset + 1} - {Math.min(pageOffset + PAGE_LIMIT, totalRows)} of {totalRows}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pageOffset === 0}
                  onClick={() => setPageOffset((p) => Math.max(0, p - PAGE_LIMIT))}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pageOffset + PAGE_LIMIT >= totalRows}
                  onClick={() => setPageOffset((p) => p + PAGE_LIMIT)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: EMAIL NOTIFICATIONS LOG */}
      {subTab === "notifications" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Mail className="h-4 w-4 text-indigo-500" />
                Administrator Email Notification Log
              </h3>
              <p className="text-[11px] text-slate-500">
                Audit log of download alert emails dispatched via Resend to {settings.recipientEmail}.
              </p>
            </div>
            <button
              type="button"
              onClick={loadNotificationLogs}
              disabled={isLoadingLogs}
              className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoadingLogs ? "animate-spin" : ""}`} />
              Refresh Logs
            </button>
          </div>

          {notificationLogs.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
              No email notification logs recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-100 dark:border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 text-[10px] font-black uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800">
                    <th className="py-3 px-3">App / Activity ID</th>
                    <th className="py-3 px-3">Recipient</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Attempts</th>
                    <th className="py-3 px-3">Detail / Message ID</th>
                    <th className="py-3 px-3">Timestamp</th>
                    <th className="py-3 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {notificationLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-3 px-3">
                        <span className="font-bold text-slate-900 dark:text-white block">{log.app_name || log.app_id}</span>
                        <span className="text-[10px] font-mono text-slate-400 block">{log.activity_id}</span>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px]">{log.recipient_email}</td>
                      <td className="py-3 px-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                          log.status === "sent"
                            ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300"
                            : log.status === "failed"
                            ? "bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                        }`}>
                          {log.status}
                        </span>
                      </td>
                      <td className="py-3 px-3">{log.attempt_count}</td>
                      <td className="py-3 px-3 max-w-xs truncate text-[11px] text-slate-500" title={log.error_message || log.provider_message_id || ""}>
                        {log.error_message || log.provider_message_id || "—"}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-slate-500 whitespace-nowrap">
                        {new Date(log.sent_at || log.created_at).toLocaleString()}
                      </td>
                      <td className="py-3 px-3 text-right">
                        {log.status !== "sent" && (
                          <button
                            type="button"
                            onClick={() => handleRetryEmail(log.id)}
                            disabled={retryingLogId === log.id}
                            className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {retryingLogId === log.id ? "Retrying..." : "Retry"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: ALERT & RETENTION SETTINGS */}
      {subTab === "settings" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 space-y-6 max-w-3xl">
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Settings className="h-4 w-4 text-indigo-500" />
              Download Email Alert &amp; Data Retention Settings
            </h3>
            <p className="text-[11px] text-slate-500">
              {isSuperAdmin
                ? `Signed in as Super Admin (${userEmail}). Configure automatic alerts and retention policy below.`
                : "Read-only preview. Only Super Administrators can modify notification recipients and retention settings."}
            </p>
          </div>

          {isLoadingSettings ? (
            <div className="py-8 text-xs text-slate-400">Loading settings...</div>
          ) : (
            <form onSubmit={handleSaveSettings} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-extrabold uppercase text-slate-500 mb-1">
                    Alert Recipient Email
                  </label>
                  <input
                    type="email"
                    required
                    disabled={!isSuperAdmin}
                    value={settings.recipientEmail}
                    onChange={(e) => setSettings((s) => ({ ...s, recipientEmail: e.target.value }))}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold uppercase text-slate-500 mb-1">
                    Log Retention Window (Days)
                  </label>
                  <input
                    type="number"
                    min={7}
                    max={365}
                    disabled={!isSuperAdmin}
                    value={settings.retentionDays}
                    onChange={(e) => setSettings((s) => ({ ...s, retentionDays: Number(e.target.value) || 90 }))}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold disabled:opacity-60"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-100 dark:border-slate-800">
                {[
                  { key: "enabled", label: "Enable Automatic Email Alerts" },
                  { key: "notifyOnClick", label: "Notify on Download Button Click" },
                  { key: "notifyOnLinkOpened", label: "Notify on External Link Opened" },
                  { key: "notifyOnStarted", label: "Notify on APK Stream Started" },
                  { key: "notifyOnFailed", label: "Notify on Failed Download" },
                  { key: "notifyOnCompleted", label: "Notify on Verified Completion" },
                  { key: "maskIpInExports", label: "Mask IP Addresses in CSV Exports" },
                ].map((toggle) => (
                  <label key={toggle.key} className="flex items-center gap-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!isSuperAdmin}
                      checked={Boolean((settings as any)[toggle.key])}
                      onChange={(e) => setSettings((s) => ({ ...s, [toggle.key]: e.target.checked }))}
                      className="rounded text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>{toggle.label}</span>
                  </label>
                ))}
              </div>

              {isSuperAdmin && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="submit"
                    disabled={isSavingSettings}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                  >
                    {isSavingSettings ? "Saving..." : "Save Alert Settings"}
                  </button>

                  {!showPurgeConfirm ? (
                    <button
                      type="button"
                      onClick={() => setShowPurgeConfirm(true)}
                      className="px-4 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Purge Records Older Than {settings.retentionDays} Days
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-rose-600">Confirm permanent purge?</span>
                      <button
                        type="button"
                        onClick={handleRetentionPurge}
                        disabled={isPurging}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-black cursor-pointer"
                      >
                        {isPurging ? "Purging..." : "Yes, Purge"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowPurgeConfirm(false)}
                        className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-xs font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              )}
            </form>
          )}
        </div>
      )}

      {/* DETAIL MODAL */}
      {selectedActivity && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dl-activity-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedActivity(null);
          }}
          className="fixed inset-0 z-[100] flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/65 backdrop-blur-sm"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl max-w-xl w-full max-h-[calc(100dvh-1.25rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden shadow-2xl">
            {/* Sticky Header with Prominent Close Button */}
            <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="min-w-0">
                <h4 id="dl-activity-modal-title" className="text-sm font-black text-slate-900 dark:text-white truncate">
                  Download Activity Record
                </h4>
                <p className="text-[11px] font-mono text-slate-400 truncate">{selectedActivity.id}</p>
              </div>
              <button
                type="button"
                aria-label="Close activity details"
                onClick={() => setSelectedActivity(null)}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                <X className="h-4 w-4" />
                <span>Close</span>
              </button>
            </div>

            {/* Scrollable Body Fitting Mobile & Desktop Screens */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 sm:px-6 sm:py-4 space-y-2.5">
              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  { label: "App Name", value: selectedActivity.appName, full: false },
                  { label: "App ID", value: selectedActivity.appId, full: false },
                  { label: "Category", value: selectedActivity.appCategory, full: false },
                  {
                    label: "Visitor",
                    value:
                      selectedActivity.visitorType === "registered"
                        ? `Registered (${selectedActivity.userEmail || selectedActivity.userId || ""})`
                        : "Guest",
                    full: false,
                  },
                  { label: "Device", value: formatDeviceSummary(selectedActivity), full: false },
                  { label: "Operating System", value: formatOsSummary(selectedActivity.os, selectedActivity.osVersion), full: false },
                  { label: "Browser", value: formatBrowserSummary(selectedActivity.browser, selectedActivity.browserVersion), full: false },
                  { label: "Country", value: selectedActivity.country, full: false },
                  { label: "Region / City", value: formatLocationSummary(selectedActivity.region, selectedActivity.city), full: false },
                  { label: "IP Address", value: selectedActivity.ipAddress, full: false },
                  { label: "Activity Status", value: formatStageLabel(selectedActivity.eventStage || selectedActivity.status), full: false },
                  { label: "Email Status", value: selectedActivity.emailStatus || "pending", full: false },
                  { label: "Recorded At", value: `${selectedActivity.activityDate || ""} ${selectedActivity.activityTime || selectedActivity.createdAt}`.trim(), full: true },
                  { label: "Referring Page", value: selectedActivity.referrer || "Unavailable", full: true },
                ].map((item) => (
                  <div
                    key={item.label}
                    className={`p-2 sm:p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 ${item.full ? "col-span-2" : ""}`}
                  >
                    <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wide text-slate-400 block leading-tight">
                      {item.label}
                    </span>
                    <span className="text-[11px] sm:text-xs font-bold text-slate-900 dark:text-white break-words block mt-0.5 leading-snug">
                      {item.value || "Unavailable"}
                    </span>
                  </div>
                ))}
              </div>

              {selectedActivity.isSuspicious && (
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-xs font-semibold">
                  Suspicious Activity: {selectedActivity.suspiciousReason || "High-frequency repeated download activity detected"}
                </div>
              )}

              {selectedActivity.errorMessage && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                  Error: {selectedActivity.errorMessage}
                </div>
              )}
            </div>

            {/* Sticky Footer Close Action */}
            <div className="shrink-0 flex justify-end px-4 py-3 sm:px-6 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setSelectedActivity(null)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-black cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
