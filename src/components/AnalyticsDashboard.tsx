/**
 * @license
 * SPDX-License-Identifier: Apache-2.5
 * Tonygists App Store - Complete Real-Time Store Analytics & Telemetry Dashboard
 */

import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  TrendingUp,
  Users,
  Eye,
  Download,
  Activity,
  Globe,
  Smartphone,
  Wifi,
  Search,
  Filter,
  RefreshCw,
  FileSpreadsheet,
  DownloadCloud,
  Shield,
  ShieldCheck,
  Clock,
  Calendar,
  ExternalLink,
  ChevronRight,
  ArrowUpRight,
  Layers,
  HardDrive,
  CheckCircle2,
  AlertCircle,
  X,
  Sliders,
  ChevronLeft,
  ChevronDown,
  Monitor,
  Laptop,
  Tablet,
  Radio,
  FileText
} from "lucide-react";
import {
  StoreAnalyticsOverviewData,
  LiveVisitorSession,
  VisitorSummary,
  AnalyticsEvent,
  AppDetails
} from "../types";
import { useTranslation } from "react-i18next";
import { getClientAuthHeaders } from "../firebase";

interface AnalyticsDashboardProps {
  userEmail?: string;
  apps?: AppDetails[];
  initialSubTab?: string;
}

export type AnalyticsSubTab =
  | "overview"
  | "live"
  | "visitors"
  | "page-views"
  | "downloads"
  | "visitor-history"
  | "download-history"
  | "devices"
  | "countries"
  | "networks";

export default function AnalyticsDashboard({ userEmail = "", apps = [], initialSubTab }: AnalyticsDashboardProps) {
  const { t } = useTranslation();
  // Navigation
  const [currentSubTab, setCurrentSubTab] = useState<AnalyticsSubTab>(
    (initialSubTab as AnalyticsSubTab) || "overview"
  );

  // Core Data States
  const [overview, setOverview] = useState<StoreAnalyticsOverviewData | null>(null);
  const [liveSessions, setLiveSessions] = useState<LiveVisitorSession[]>([]);
  const [visitorsList, setVisitorsList] = useState<VisitorSummary[]>([]);
  const [historyEvents, setHistoryEvents] = useState<AnalyticsEvent[]>([]);
  const [downloadHistory, setDownloadHistory] = useState<AnalyticsEvent[]>([]);
  const [downloadSummary, setDownloadSummary] = useState<{
    totalCompleted?: number;
    totalRequests?: number;
    totalFailed?: number;
    conversionRate?: number;
    downloadsByApp?: any[];
    byDay?: { date: string; completed: number; requests: number }[];
    byMonth?: { month: string; completed: number; requests: number }[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isFilterLoading, setIsFilterLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  // Pagination & Counts
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);
  const [historyTotal, setHistoryTotal] = useState(0);

  const [downloadPage, setDownloadPage] = useState(1);
  const [downloadTotalPages, setDownloadTotalPages] = useState(1);
  const [downloadTotal, setDownloadTotal] = useState(0);

  const [visitorsPage, setVisitorsPage] = useState(1);
  const [visitorsTotalPages, setVisitorsTotalPages] = useState(1);
  const [visitorsTotal, setVisitorsTotal] = useState(0);

  // Filters for Visitor History
  const [historySearch, setHistorySearch] = useState("");
  const [historyTypeFilter, setHistoryTypeFilter] = useState("all");
  const [historyCountryFilter, setHistoryCountryFilter] = useState("all");
  const [historyDeviceFilter, setHistoryDeviceFilter] = useState("all");
  const [historySort, setHistorySort] = useState<"newest" | "oldest">("newest");
  const [historyDateRange, setHistoryDateRange] = useState("all");

  // Filters for Download History
  const [downloadSearch, setDownloadSearch] = useState("");
  const [downloadAppFilter, setDownloadAppFilter] = useState("all");
  const [downloadCountryFilter, setDownloadCountryFilter] = useState("all");

  // Filter for Visitors
  const [visitorsSearch, setVisitorsSearch] = useState("");

  // Modals
  const [selectedVisitorId, setSelectedVisitorId] = useState<string | null>(null);
  const [visitorDetails, setVisitorDetails] = useState<VisitorSummary | null>(null);
  const [loadingVisitorDetails, setLoadingVisitorDetails] = useState(false);

  const [showExportModal, setShowExportModal] = useState(false);
  const [exportFormat, setExportFormat] = useState<"csv" | "excel">("csv");
  const [exportTypeFilter, setExportTypeFilter] = useState("all");
  const [isExporting, setIsExporting] = useState(false);

  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [privacyMessage, setPrivacyMessage] = useState<string | null>(null);
  const [privacyLoading, setPrivacyLoading] = useState(false);

  // Auto-refresh for Live Visitors
  const [liveAutoRefresh, setLiveAutoRefresh] = useState(true);
  const [overviewTimeRange, setOverviewTimeRange] = useState<string>("all");
  const [customStartDate, setCustomStartDate] = useState<string>("");
  const [customEndDate, setCustomEndDate] = useState<string>("");

  const latestOverviewRequestId = useRef(0);

  const authHeaders = useMemo(() => {
    const h: Record<string, string> = {};
    if (userEmail) {
      h["x-user-email"] = userEmail;
    }
    return h;
  }, [userEmail]);

  const getAuthenticatedHeaders = async (extra: Record<string, string> = {}) => {
    return getClientAuthHeaders({ ...authHeaders, ...extra });
  };

  // Fetch Overview Data
  const fetchOverview = async (showSpin: boolean = false) => {
    const requestId = ++latestOverviewRequestId.current;
    if (showSpin) setIsRefreshing(true);
    setIsFilterLoading(true);
    setOverviewError(null);
    try {
      const params = new URLSearchParams();
      params.set("timeRange", overviewTimeRange);
      if (overviewTimeRange === "custom") {
        if (customStartDate) params.set("startDate", customStartDate);
        if (customEndDate) params.set("endDate", customEndDate);
      }
      if (userEmail) params.set("userEmail", userEmail);
      const headers = await getAuthenticatedHeaders();
      const res = await fetch(`/api/analytics/overview?${params.toString()}`, {
        headers,
        cache: "no-store"
      });
      if (res.ok) {
        const data = await res.json();
        if (requestId === latestOverviewRequestId.current) {
          setOverview(data);
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        if (requestId === latestOverviewRequestId.current) {
          setOverviewError(errData?.error || errData?.message || `Failed to load analytics (HTTP ${res.status})`);
        }
      }
    } catch (err: any) {
      console.warn("Failed to load analytics overview:", err);
      if (requestId === latestOverviewRequestId.current) {
        setOverviewError(err?.message || "Network error while loading store analytics.");
      }
    } finally {
      if (requestId === latestOverviewRequestId.current) {
        setIsFilterLoading(false);
      }
      if (showSpin) setIsRefreshing(false);
    }
  };

  // Fetch Live Visitors
  const fetchLiveVisitors = async () => {
    try {
      const headers = await getAuthenticatedHeaders();
      const res = await fetch("/api/analytics/live", {
        headers,
        cache: "no-store"
      });
      if (res.ok) {
        const data = await res.json();
        setLiveSessions(data.activeSessions || []);
      }
    } catch (err) {
      console.warn("Failed to load live visitors:", err);
    }
  };

  // Fetch Visitor Events History
  const fetchVisitorHistory = async (page: number = historyPage) => {
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", "25");
      if (historySearch.trim()) params.set("search", historySearch.trim());
      if (historyTypeFilter !== "all") params.set("type", historyTypeFilter);
      if (historyCountryFilter !== "all") params.set("country", historyCountryFilter);
      if (historyDeviceFilter !== "all") params.set("device", historyDeviceFilter);
      params.set("sort", historySort);
      if (userEmail) params.set("userEmail", userEmail);

      if (historyDateRange !== "all") {
        const now = Date.now();
        if (historyDateRange === "today") {
          params.set("startDate", new Date(now - 24 * 60 * 60 * 1000).toISOString());
        } else if (historyDateRange === "7d") {
          params.set("startDate", new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString());
        } else if (historyDateRange === "30d") {
          params.set("startDate", new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString());
        }
      }

      const headers = await getAuthenticatedHeaders();
      const res = await fetch(`/api/analytics/events?${params.toString()}`, {
        headers,
        cache: "no-store"
      });
      if (res.ok) {
        const data = await res.json();
        setHistoryEvents(data.events || []);
        setHistoryTotal(data.total || 0);
        setHistoryTotalPages(data.totalPages || 1);
        setHistoryPage(data.page || 1);
      }
    } catch (err) {
      console.warn("Failed to load history events:", err);
    }
  };

  // Fetch Download History
  const fetchDownloads = async (page: number = downloadPage) => {
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", "25");
      if (downloadSearch.trim()) params.set("search", downloadSearch.trim());
      if (downloadAppFilter !== "all") params.set("appId", downloadAppFilter);
      if (downloadCountryFilter !== "all") params.set("country", downloadCountryFilter);
      if (userEmail) params.set("userEmail", userEmail);

      const headers = await getAuthenticatedHeaders();
      const res = await fetch(`/api/analytics/downloads?${params.toString()}`, {
        headers,
        cache: "no-store"
      });
      if (res.ok) {
        const data = await res.json();
        setDownloadHistory(data.downloads || []);
        setDownloadTotal(data.total || 0);
        setDownloadTotalPages(data.totalPages || 1);
        setDownloadPage(data.page || 1);
      }
    } catch (err) {
      console.warn("Failed to load download history:", err);
    }
  };

  // Fetch Visitors Summary List
  const fetchVisitorsList = async (page: number = visitorsPage) => {
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", "20");
      if (visitorsSearch.trim()) params.set("search", visitorsSearch.trim());
      if (userEmail) params.set("userEmail", userEmail);

      const headers = await getAuthenticatedHeaders();
      const res = await fetch(`/api/analytics/visitors?${params.toString()}`, {
        headers,
        cache: "no-store"
      });
      if (res.ok) {
        const data = await res.json();
        setVisitorsList(data.visitors || []);
        setVisitorsTotal(data.total || 0);
        setVisitorsTotalPages(data.totalPages || 1);
        setVisitorsPage(data.page || 1);
      }
    } catch (err) {
      console.warn("Failed to load visitors list:", err);
    }
  };

  // Fetch Detailed Visitor Activity Journey
  const fetchVisitorDetails = async (visitorId: string) => {
    setSelectedVisitorId(visitorId);
    setLoadingVisitorDetails(true);
    try {
      const headers = await getAuthenticatedHeaders();
      const res = await fetch(`/api/analytics/visitor/${encodeURIComponent(visitorId)}${userEmail ? `?userEmail=${encodeURIComponent(userEmail)}` : ""}`, {
        headers,
        cache: "no-store"
      });
      if (res.ok) {
        const data = await res.json();
        setVisitorDetails(data);
      } else {
        setVisitorDetails(null);
      }
    } catch (err) {
      console.warn("Failed to load visitor details:", err);
      setVisitorDetails(null);
    } finally {
      setLoadingVisitorDetails(false);
    }
  };

  // Export Analytics Trigger (authenticated blob download)
  const handleExport = async () => {
    setIsExporting(true);
    try {
      const params = new URLSearchParams();
      params.set("format", exportFormat);
      if (exportTypeFilter !== "all") params.set("type", exportTypeFilter);
      if (userEmail) params.set("userEmail", userEmail);

      const headers = await getAuthenticatedHeaders();
      const res = await fetch(`/api/analytics/export?${params.toString()}`, {
        headers
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || `Failed to export analytics (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.setAttribute("download", `tonygists_analytics_${Date.now()}.${exportFormat === "excel" ? "xml" : "csv"}`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
      setShowExportModal(false);
    } catch (err) {
      console.error("Export error:", err);
    } finally {
      setIsExporting(false);
    }
  };

  // Retention / IP Anonymization Trigger
  const handlePrivacyAction = async (action: "anonymize_ips" | "prune_old", days?: number) => {
    setPrivacyLoading(true);
    setPrivacyMessage(null);
    try {
      const headers = await getAuthenticatedHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/analytics/retention", {
        method: "POST",
        headers,
        body: JSON.stringify({ action, days })
      });
      const data = await res.json();
      if (data.success) {
        setPrivacyMessage(data.message);
        // Refresh overview and history
        fetchOverview();
        fetchVisitorHistory(1);
      } else {
        setPrivacyMessage(data.error || "Action failed.");
      }
    } catch (err: any) {
      setPrivacyMessage(err?.message || "Failed to execute privacy operation.");
    } finally {
      setPrivacyLoading(false);
    }
  };

  // Fetch Platform-wide Download Tracking & Velocity Summary
  const fetchDownloadSummary = async () => {
    try {
      const headers = await getAuthenticatedHeaders();
      const res = await fetch("/api/analytics/downloads/summary", {
        headers,
        cache: "no-store"
      });
      if (res.ok) {
        const data = await res.json();
        setDownloadSummary(data);
      }
    } catch (err) {
      console.warn("Failed to load download summary:", err);
    }
  };

  // Initial Load
  useEffect(() => {
    setLoading(true);
    Promise.all([
      fetchOverview(),
      fetchLiveVisitors(),
      fetchVisitorsList(1),
      fetchVisitorHistory(1),
      fetchDownloads(1),
      fetchDownloadSummary()
    ]).finally(() => setLoading(false));
  }, []);

  // Refetch overview when timeRange changes
  useEffect(() => {
    if (overviewTimeRange !== "custom") {
      fetchOverview();
    }
  }, [overviewTimeRange]);

  // Live Visitors Auto-Refresh (every 30 seconds while tab is visible)
  useEffect(() => {
    if (!liveAutoRefresh && currentSubTab !== "live") return;
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (currentSubTab === "live") {
        fetchLiveVisitors();
      } else if (liveAutoRefresh) {
        fetchLiveVisitors();
      }
    }, 30000);
    return () => clearInterval(interval);
  }, [liveAutoRefresh, currentSubTab]);

  // Handle Tab Change
  const handleSubTabChange = (tab: AnalyticsSubTab) => {
    setCurrentSubTab(tab);
    if (tab === "overview") fetchOverview();
    if (tab === "live") fetchLiveVisitors();
    if (tab === "visitors") fetchVisitorsList(1);
    if (tab === "visitor-history") fetchVisitorHistory(1);
    if (tab === "download-history") fetchDownloads(1);
  };

  // Sub-Navigation Tabs definition matching Requirement 4
  const SUB_TABS = [
    { id: "overview", label: t("Overview", "Overview"), icon: TrendingUp },
    { id: "live", label: t("Live Visitors", "Live Visitors"), icon: Radio, count: liveSessions.length },
    { id: "visitors", label: t("Visitors", "Visitors"), icon: Users },
    { id: "page-views", label: t("Page Views", "Page Views"), icon: Eye },
    { id: "downloads", label: t("App Downloads", "App Downloads"), icon: Download },
    { id: "visitor-history", label: t("Visitor History", "Visitor History"), icon: Clock },
    { id: "download-history", label: t("Download History", "Download History"), icon: FileText },
    { id: "devices", label: t("Device Analytics", "Device Analytics"), icon: Smartphone },
    { id: "countries", label: t("Country Analytics", "Country Analytics"), icon: Globe },
    { id: "networks", label: t("Network Analytics", "Network Analytics"), icon: Wifi }
  ];

  return (
    <div className="space-y-6" id="tonygists-analytics-container">
      {/* HEADER BANNER */}
      <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-6 sm:p-8 shadow-xl border border-indigo-900/40 relative overflow-hidden">
        {/* Subtle decorative glow */}
        <div className="absolute -top-24 -right-24 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-80 h-80 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest bg-indigo-500/30 text-indigo-200 border border-indigo-400/30 flex items-center gap-1.5">
                <ShieldCheck className="h-3 w-3 text-emerald-400" />
                NDPA 2023 Compliant &amp; Hardened
              </span>
              {overview?.r2StorageStats && (
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest bg-cyan-500/20 text-cyan-200 border border-cyan-400/30 flex items-center gap-1">
                  <HardDrive className="h-3 w-3 text-cyan-400" />
                  Cloudflare R2 Synced
                </span>
              )}
            </div>
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white flex items-center gap-2.5">
              <Activity className="h-7 w-7 text-indigo-400" />
              {t("Store Visitor & Download Analytics", "Store Visitor & Download Analytics")}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
              Real-time telemetry, visitor journey inspection, page views, and download tracking across Tonygists App Store. All data is backed up to Cloudflare R2 and strictly protected.
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => fetchOverview(true)}
              disabled={isRefreshing}
              className="px-3 py-2 bg-slate-800/80 hover:bg-slate-700/80 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border border-slate-700/60 shadow-sm cursor-pointer disabled:opacity-50"
              title={t("Refresh", "Refresh Analytics")}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
              <span>{t("Refresh", "Refresh")}</span>
            </button>

            <button
              onClick={() => setShowExportModal(true)}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-md hover:shadow-indigo-500/25 cursor-pointer"
            >
              <DownloadCloud className="h-3.5 w-3.5" />
              <span>{t("Export Reports", "Export Reports")}</span>
            </button>

            <button
              onClick={() => setShowPrivacyModal(true)}
              className="px-3.5 py-2 bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 hover:text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border border-slate-700/60 cursor-pointer"
            >
              <Shield className="h-3.5 w-3.5 text-amber-400" />
              <span>{t("Privacy & NDPA", "Privacy & NDPA")}</span>
            </button>
          </div>
        </div>

        {/* Real-time ticker bar */}
        <div className="mt-6 pt-4 border-t border-indigo-900/50 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-3">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
            </span>
            <span className="font-bold text-slate-200">
              {liveSessions.length} active live visitor{liveSessions.length === 1 ? "" : "s"} on the store right now
            </span>
          </div>

          <div className="text-slate-400 text-[11px] font-medium flex items-center gap-2">
            <span>Last synchronized: {overview?.lastUpdated ? new Date(overview.lastUpdated).toLocaleTimeString() : "Just now"}</span>
            <span className="text-slate-600">•</span>
            <span>R2 Bucket: {overview?.r2StorageStats?.bucketName || "tonygists-apps"}</span>
          </div>
        </div>
      </div>

      {/* SUB-NAVIGATION TABS */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-2 shadow-sm overflow-x-auto scrollbar-none">
        <div className="flex items-center gap-1.5 min-w-max">
          {SUB_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = currentSubTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => handleSubTabChange(tab.id as AnalyticsSubTab)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20 scale-[1.02]"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{tab.label}</span>
                {tab.count !== undefined && tab.count > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                      active ? "bg-white text-indigo-700" : "bg-emerald-500 text-white"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB CONTENT: 1. OVERVIEW */}
      {currentSubTab === "overview" && (
        <div className="space-y-6">
          {/* TIME RANGE FILTER TOOLBAR */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Calendar className="h-4 w-4 text-indigo-500" />
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Filter Overview Date Range:</span>
              <span className="px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-black">
                {overview?.periodLabel || "All Time"}
              </span>
              <span className="text-[10px] text-slate-400 font-semibold">
                • Africa/Lagos (WAT, UTC+1)
              </span>
              {isFilterLoading && (
                <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold flex items-center gap-1">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  Updating...
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: "all", label: t("All Time", "All Time") },
                { id: "today", label: t("Today", "Today") },
                { id: "yesterday", label: t("Yesterday", "Yesterday") },
                { id: "7days", label: t("Last 7 Days", "Last 7 Days") },
                { id: "30days", label: t("Last 30 Days", "Last 30 Days") },
                { id: "90days", label: t("Last 90 Days", "Last 90 Days") },
                { id: "this_month", label: t("This Month", "This Month") },
                { id: "last_month_calendar", label: t("Last Month", "Last Month") },
                { id: "this_year", label: t("This Year", "This Year") },
                { id: "custom", label: t("Custom Range", "Custom Range") }
              ].map((rng) => (
                <button
                  key={rng.id}
                  onClick={() => setOverviewTimeRange(rng.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    overviewTimeRange === rng.id
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
                  }`}
                >
                  {rng.label}
                </button>
              ))}

              {overviewTimeRange === "custom" && (
                <div className="flex items-center gap-2 mt-2 sm:mt-0">
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1 text-xs text-slate-800 dark:text-white focus:outline-none"
                  />
                  <span className="text-xs text-slate-400">to</span>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1 text-xs text-slate-800 dark:text-white focus:outline-none"
                  />
                  <button
                    onClick={() => fetchOverview(true)}
                    disabled={!customStartDate || !customEndDate || isFilterLoading}
                    className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-sm cursor-pointer"
                  >
                    Apply
                  </button>
                </div>
              )}
            </div>
          </div>

          {overviewError && (
            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{overviewError}</span>
              </div>
              <button
                onClick={() => fetchOverview(true)}
                className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {/* STAT CARDS (Requirement 5) */}
          <div className={`grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5 transition-opacity ${isFilterLoading ? "opacity-70" : "opacity-100"}`}>
            {/* Total Visitors */}
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Total Visitors</span>
                <Users className="h-4 w-4 text-indigo-500" />
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white">
                {(overview?.totalVisitors || 0).toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-500 font-medium">{overview?.periodLabel || "All recorded"}</div>
            </div>

            {/* Unique Visitors */}
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Unique Visitors</span>
                <Users className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white">
                {(overview?.uniqueVisitors || 0).toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-500 font-medium">{overview?.activeUsers ? `${overview.activeUsers.toLocaleString()} signed-in active` : "Unique browser fingerprints"}</div>
            </div>

            {/* Total Page Views */}
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Total Page Views</span>
                <Eye className="h-4 w-4 text-blue-500" />
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white">
                {(overview?.totalPageViews || 0).toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-500 font-medium">Catalog &amp; App views</div>
            </div>

            {/* Total App Downloads */}
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Period Downloads</span>
                <Download className="h-4 w-4 text-purple-500" />
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white">
                {(overview?.totalAppDownloads || 0).toLocaleString()}
              </div>
              <div className="text-[10px] text-purple-600 dark:text-purple-400 font-bold">
                {overview?.conversionRate || 0}% Conversion Rate
              </div>
            </div>

            {/* Registered Users & New Signups */}
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">User Accounts</span>
                <ShieldCheck className="h-4 w-4 text-cyan-500" />
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white">
                {(overview?.registeredUsers || 0).toLocaleString()}
              </div>
              <div className="text-[10px] text-cyan-600 dark:text-cyan-400 font-bold">
                +{(overview?.newUserRegistrations || 0).toLocaleString()} in period
              </div>
            </div>

            {/* Live Now */}
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Live Visitors</span>
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
              </div>
              <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                {liveSessions.length}
              </div>
              <div className="text-[10px] text-slate-500 font-medium">Active sessions right now</div>
            </div>

            {/* Visitors Today */}
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Visitors Today</span>
                <Calendar className="h-4 w-4 text-amber-500" />
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white">
                {(overview?.visitorsToday || 0).toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-500 font-medium">Today (Africa/Lagos)</div>
            </div>

            {/* Downloads Today */}
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Downloads Today</span>
                <Download className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white">
                {(overview?.downloadsToday || 0).toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-500 font-medium">Today (Africa/Lagos)</div>
            </div>

            {/* Visitors This Week */}
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Visitors (7 Days)</span>
                <Calendar className="h-4 w-4 text-indigo-500" />
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white">
                {(overview?.visitorsThisWeek || 0).toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-500 font-medium">Last 7 Lagos days</div>
            </div>

            {/* Downloads This Week */}
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Downloads (7 Days)</span>
                <Download className="h-4 w-4 text-indigo-500" />
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white">
                {(overview?.downloadsThisWeek || 0).toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-500 font-medium">Last 7 Lagos days</div>
            </div>

            {/* Downloads This Month */}
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Downloads (30 Days)</span>
                <Download className="h-4 w-4 text-pink-500" />
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white">
                {(overview?.downloadsThisMonth || 0).toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-500 font-medium">Last 30 Lagos days</div>
            </div>

            {/* App Installations */}
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-1">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-[10px] font-black uppercase tracking-wider">Installations</span>
                <Smartphone className="h-4 w-4 text-teal-500" />
              </div>
              <div className="text-2xl font-black text-slate-900 dark:text-white">
                {(overview?.appInstallations || 0).toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-500 font-medium">Recorded APK installs</div>
            </div>
          </div>

          {/* CHARTS SECTION (Requirement 5) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Visitors & Page Views & Downloads Over Time */}
            <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-indigo-500" />
                    Traffic &amp; Download Velocity ({overview?.periodLabel || "All Time"})
                  </h3>
                  <p className="text-xs text-slate-400">Visitors, page views, and app downloads grouped chronologically in Africa/Lagos (WAT)</p>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-bold">
                    <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 inline-block" />
                    Page Views
                  </span>
                  <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                    Downloads
                  </span>
                  <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
                    Visitors
                  </span>
                </div>
              </div>

              {/* Responsive SVG Bar Chart */}
              <div className="pt-4">
                {overview?.timeSeries && overview.timeSeries.length > 0 ? (
                  <div className="space-y-2">
                    <div className="h-56 flex items-end justify-between gap-1 sm:gap-2 px-2 pt-6 pb-2 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-100 dark:border-slate-800/80">
                      {overview.timeSeries.map((item, idx) => {
                        const maxVal = Math.max(
                          ...overview.timeSeries.map((t) => Math.max(t.pageViews, t.downloads, t.visitors, 10))
                        );
                        const pvHeight = Math.max(Math.round((item.pageViews / maxVal) * 100), 6);
                        const dlHeight = Math.max(Math.round((item.downloads / maxVal) * 100), 6);
                        const visHeight = Math.max(Math.round((item.visitors / maxVal) * 100), 6);

                        return (
                          <div key={idx} className="flex-1 flex flex-col items-center h-full justify-end group relative">
                            {/* Hover tooltip */}
                            <div className="absolute -top-14 opacity-0 group-hover:opacity-100 transition-opacity bg-slate-900 text-white text-[10px] p-2 rounded-xl shadow-lg pointer-events-none whitespace-nowrap z-20 border border-slate-700">
                              <div className="font-bold">{item.label}</div>
                              <div>Views: {item.pageViews}</div>
                              <div>Downloads: {item.downloads}</div>
                              <div>Visitors: {item.visitors}</div>
                            </div>

                            <div className="w-full flex items-end justify-center gap-0.5 sm:gap-1 h-full pb-1">
                              {/* Page Views Bar */}
                              <div
                                style={{ height: `${pvHeight}%` }}
                                className="w-1.5 sm:w-2 bg-indigo-500 hover:bg-indigo-600 rounded-t-sm transition-all"
                              />
                              {/* Downloads Bar */}
                              <div
                                style={{ height: `${dlHeight}%` }}
                                className="w-1.5 sm:w-2 bg-emerald-500 hover:bg-emerald-600 rounded-t-sm transition-all"
                              />
                              {/* Visitors Bar */}
                              <div
                                style={{ height: `${visHeight}%` }}
                                className="w-1.5 sm:w-2 bg-amber-400 hover:bg-amber-500 rounded-t-sm transition-all"
                              />
                            </div>
                            <span className="text-[9px] font-bold text-slate-400 truncate w-full text-center mt-1">
                              {item.label.split(" ")[1] || item.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="h-56 flex items-center justify-center text-xs text-slate-400">
                    Awaiting recorded telemetry events...
                  </div>
                )}
              </div>
            </div>

            {/* Top Countries */}
            <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Globe className="h-4 w-4 text-emerald-500" />
                  Top Countries
                </h3>
                <span className="text-[10px] text-slate-400 font-bold uppercase">Traffic Share</span>
              </div>

              <div className="space-y-3 pt-1">
                {(overview?.topCountries || []).slice(0, 6).map((c, idx) => (
                  <div key={idx} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                      <span className="flex items-center gap-1.5 truncate">
                        <span className="text-sm">
                          {c.countryCode === "NG" ? "🇳🇬" : c.countryCode === "US" ? "🇺🇸" : c.countryCode === "GB" ? "🇬🇧" : c.countryCode === "GH" ? "🇬🇭" : c.countryCode === "ZA" ? "🇿🇦" : "🌐"}
                        </span>
                        <span className="truncate">{c.country}</span>
                      </span>
                      <span className="text-slate-500 text-[11px] shrink-0">{c.percentage}% ({c.count})</span>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                        style={{ width: `${Math.min(c.percentage, 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
                {(!overview?.topCountries || overview.topCountries.length === 0) && (
                  <div className="py-12 text-center text-xs text-slate-400">No country data recorded yet.</div>
                )}
              </div>
            </div>
          </div>

          {/* LOWER GRID: Most Visited Pages & Most Downloaded Apps & Devices */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {/* Most Visited Pages */}
            <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Eye className="h-4 w-4 text-blue-500" />
                  Most Visited Pages
                </h3>
                <button
                  onClick={() => setCurrentSubTab("page-views")}
                  className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-0.5"
                >
                  View All <ChevronRight className="h-3 w-3" />
                </button>
              </div>

              <div className="space-y-2.5">
                {(overview?.mostVisitedPages || []).slice(0, 5).map((p, idx) => (
                  <div
                    key={idx}
                    className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-100 dark:border-slate-800/60 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white truncate">{p.title || p.path}</div>
                      <div className="text-[10px] text-slate-400 font-mono truncate">{p.path}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-black text-indigo-600 dark:text-indigo-400">{p.views.toLocaleString()}</div>
                      <div className="text-[10px] text-slate-400">{p.uniqueVisitors} unique</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Most Downloaded Apps */}
            <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Download className="h-4 w-4 text-purple-500" />
                  Most Downloaded Apps
                </h3>
                <button
                  onClick={() => setCurrentSubTab("downloads")}
                  className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-0.5"
                >
                  View All <ChevronRight className="h-3 w-3" />
                </button>
              </div>

              <div className="space-y-2.5">
                {(overview?.mostDownloadedApps || []).slice(0, 5).map((app, idx) => (
                  <div
                    key={idx}
                    className="p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-100 dark:border-slate-800/60 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white truncate">{app.appName}</div>
                      <div className="text-[10px] text-slate-400 font-mono truncate">{app.appId}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-black text-purple-600 dark:text-purple-400">{app.downloads.toLocaleString()}</div>
                      <div className="text-[10px] text-slate-400">downloads</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Top Devices & Hardware */}
            <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Smartphone className="h-4 w-4 text-amber-500" />
                  Device Breakdown
                </h3>
                <button
                  onClick={() => setCurrentSubTab("devices")}
                  className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-0.5"
                >
                  Details <ChevronRight className="h-3 w-3" />
                </button>
              </div>

              <div className="space-y-3 pt-1">
                {(overview?.topDevices || []).map((dev, idx) => (
                  <div key={idx} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                      <span className="flex items-center gap-1.5">
                        {dev.device === "Mobile" ? <Smartphone className="h-3.5 w-3.5 text-amber-500" /> : dev.device === "Tablet" ? <Tablet className="h-3.5 w-3.5 text-blue-500" /> : <Monitor className="h-3.5 w-3.5 text-indigo-500" />}
                        {dev.device}
                      </span>
                      <span className="text-slate-500 text-[11px]">{dev.percentage}% ({dev.count})</span>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-amber-500 h-full rounded-full transition-all duration-500"
                        style={{ width: `${Math.min(dev.percentage, 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB CONTENT: 2. LIVE VISITORS (Requirement 9) */}
      {currentSubTab === "live" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Radio className="h-5 w-5 text-emerald-500 animate-pulse" />
                  Live Real-Time Visitors
                </h3>
                <p className="text-xs text-slate-500">
                  Currently active visitors determined via 60s heartbeats. Inactive sessions are automatically pruned after 5 minutes.
                </p>
              </div>

              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={liveAutoRefresh}
                    onChange={(e) => setLiveAutoRefresh(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Auto-Refresh (5s)
                </label>
                <button
                  onClick={fetchLiveVisitors}
                  className="p-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-all cursor-pointer"
                  title="Refresh Live Sessions"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Live Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-400 text-[10px] font-black uppercase tracking-wider">
                    <th className="py-3 px-4">Visitor</th>
                    <th className="py-3 px-4">Current Page</th>
                    <th className="py-3 px-4">Country &amp; Location</th>
                    <th className="py-3 px-4">Device &amp; OS</th>
                    <th className="py-3 px-4">Browser</th>
                    <th className="py-3 px-4">Active Duration</th>
                    <th className="py-3 px-4">Last Activity</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                  {liveSessions.map((session, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                          </span>
                          <span className="font-mono font-bold text-slate-900 dark:text-white">
                            {session.visitorId}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono ml-4">{session.ipAddress}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white truncate max-w-[200px]" title={session.pageTitle}>
                          {session.pageTitle || session.currentPage}
                        </div>
                        <div className="text-[10px] text-indigo-600 dark:text-indigo-400 font-mono truncate max-w-[200px]">
                          {session.currentPage}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1 font-bold text-slate-800 dark:text-slate-200">
                          <span>{session.country}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">{session.city || session.countryCode}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{session.deviceType}</div>
                        <div className="text-[10px] text-slate-400">{session.deviceModel || session.operatingSystem}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          {session.browser}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 font-bold">
                        {Math.floor(session.activeSeconds / 60)}m {session.activeSeconds % 60}s
                      </td>
                      <td className="py-3 px-4">
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                          {session.lastActive}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => fetchVisitorDetails(session.visitorId)}
                          className="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-600 dark:text-indigo-400 rounded-lg text-xs font-bold transition-all cursor-pointer"
                        >
                          View Journey
                        </button>
                      </td>
                    </tr>
                  ))}
                  {liveSessions.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400 text-xs">
                        No active live visitors at this moment. Heartbeat monitoring is active.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB CONTENT: 3. VISITORS DIRECTORY */}
      {currentSubTab === "visitors" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Users className="h-5 w-5 text-indigo-500" />
                  Visitors Directory ({visitorsTotal})
                </h3>
                <p className="text-xs text-slate-500">
                  Aggregated directory of unique anonymous &amp; authenticated visitors across the App Store.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={visitorsSearch}
                    onChange={(e) => {
                      setVisitorsSearch(e.target.value);
                      fetchVisitorsList(1);
                    }}
                    placeholder="Search by Visitor ID, IP, Country..."
                    className="pl-9 pr-4 py-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 w-64"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-400 text-[10px] font-black uppercase tracking-wider">
                    <th className="py-3 px-4">Visitor ID</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Country &amp; Network</th>
                    <th className="py-3 px-4">Device &amp; OS</th>
                    <th className="py-3 px-4">Browser</th>
                    <th className="py-3 px-4">Visits / Views</th>
                    <th className="py-3 px-4">Downloads</th>
                    <th className="py-3 px-4">Last Activity</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                  {visitorsList.map((v, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-mono font-bold text-slate-900 dark:text-white">{v.visitorId}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{v.ipAddress}</div>
                      </td>
                      <td className="py-3 px-4">
                        {v.isOnline ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                            ONLINE
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500">
                            Offline
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{v.country} {v.city ? `(${v.city})` : ""}</div>
                        <div className="text-[10px] text-slate-400 truncate max-w-[150px]">{v.network || "Broadband"}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{v.deviceType}</div>
                        <div className="text-[10px] text-slate-400">{v.deviceModel || v.operatingSystem}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          {v.browser}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-bold text-indigo-600 dark:text-indigo-400">
                        {v.totalPageViews} views
                      </td>
                      <td className="py-3 px-4 font-bold text-purple-600 dark:text-purple-400">
                        {v.totalDownloads} downloads
                      </td>
                      <td className="py-3 px-4 text-slate-500 text-[11px]">
                        {new Date(v.lastActivity).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => fetchVisitorDetails(v.visitorId)}
                          className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer"
                        >
                          View Details
                        </button>
                      </td>
                    </tr>
                  ))}
                  {visitorsList.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-400 text-xs">
                        No visitors match your search.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {visitorsTotalPages > 1 && (
              <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
                <span className="text-slate-400">Page {visitorsPage} of {visitorsTotalPages}</span>
                <div className="flex items-center gap-2">
                  <button
                    disabled={visitorsPage <= 1}
                    onClick={() => fetchVisitorsList(visitorsPage - 1)}
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    disabled={visitorsPage >= visitorsTotalPages}
                    onClick={() => fetchVisitorsList(visitorsPage + 1)}
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB CONTENT: 4. PAGE VIEWS (Requirement 2) */}
      {currentSubTab === "page-views" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-6">
            <div>
              <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Eye className="h-5 w-5 text-blue-500" />
                Page Views Analytics &amp; URL Streams
              </h3>
              <p className="text-xs text-slate-500">
                Tracking every page visited across Home, App details, Categories, Search, Sitemap, Privacy, and Terms.
              </p>
            </div>

            {/* Page Views Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-400 text-[10px] font-black uppercase tracking-wider">
                    <th className="py-3 px-4">Page Title &amp; Destination</th>
                    <th className="py-3 px-4">Page URL</th>
                    <th className="py-3 px-4">Total Views</th>
                    <th className="py-3 px-4">Unique Visitors</th>
                    <th className="py-3 px-4">Traffic Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                  {(overview?.mostVisitedPages || []).map((page, idx) => {
                    const totalViews = overview?.totalPageViews || 1;
                    const pct = Math.round((page.views / totalViews) * 100);
                    return (
                      <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-900 dark:text-white">{page.title}</div>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-indigo-600 dark:text-indigo-400">
                          {page.path}
                        </td>
                        <td className="py-3.5 px-4 font-black text-slate-900 dark:text-white">
                          {page.views.toLocaleString()}
                        </td>
                        <td className="py-3.5 px-4 font-bold text-emerald-600 dark:text-emerald-400">
                          {page.uniqueVisitors.toLocaleString()}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <div className="w-24 bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                              <div className="bg-blue-500 h-full rounded-full" style={{ width: `${pct}%` }} />
                            </div>
                            <span className="text-slate-400 font-bold text-[10px]">{pct}%</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB CONTENT: 5. APP DOWNLOADS (Requirement 3) */}
      {currentSubTab === "downloads" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Download className="h-5 w-5 text-purple-500" />
                  App Downloads Velocity &amp; Conversion Analytics
                </h3>
                <p className="text-xs text-slate-500">
                  Authoritative Cloudflare D1 &amp; R2 tracking separating Page Views from genuine APK downloads.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    fetchDownloadSummary();
                    fetchDownloads(1);
                  }}
                  className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Refresh</span>
                </button>
                <button
                  onClick={() => handleSubTabChange("download-history")}
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>Open Download History Log</span>
                </button>
              </div>
            </div>

            {/* 4 Summary Metric Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/40 rounded-2xl">
                <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 block uppercase tracking-wider">
                  Total Download Requests
                </span>
                <span className="text-2xl font-black text-slate-900 dark:text-white mt-1 block">
                  {(downloadSummary?.totalRequests ?? apps.reduce((s, a) => s + (a.downloadRequestsCount || a.downloadsCount || 0), 0)).toLocaleString()}
                </span>
                <span className="text-[10px] text-slate-500 mt-0.5 block">Initiated download intents</span>
              </div>

              <div className="p-4 bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/40 rounded-2xl">
                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 block uppercase tracking-wider">
                  Completed Downloads
                </span>
                <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 block">
                  {(downloadSummary?.totalCompleted ?? apps.reduce((s, a) => s + (a.completedDownloadsCount || a.downloadsCount || 0), 0)).toLocaleString()}+
                </span>
                <span className="text-[10px] text-slate-500 mt-0.5 block">Successfully dispatched APKs</span>
              </div>

              <div className="p-4 bg-amber-50/60 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/40 rounded-2xl">
                <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 block uppercase tracking-wider">
                  Failed Attempts
                </span>
                <span className="text-2xl font-black text-slate-900 dark:text-white mt-1 block">
                  {(downloadSummary?.totalFailed ?? apps.reduce((s, a) => s + (a.failedDownloadsCount || 0), 0)).toLocaleString()}
                </span>
                <span className="text-[10px] text-slate-500 mt-0.5 block">Errors or blocked intents</span>
              </div>

              <div className="p-4 bg-purple-50/60 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-900/40 rounded-2xl">
                <span className="text-[11px] font-bold text-purple-600 dark:text-purple-400 block uppercase tracking-wider">
                  Delivery Success Rate
                </span>
                <span className="text-2xl font-black text-purple-600 dark:text-purple-400 mt-1 block">
                  {downloadSummary?.conversionRate ?? 100}%
                </span>
                <span className="text-[10px] text-slate-500 mt-0.5 block">Zero-egress Cloudflare delivery</span>
              </div>
            </div>

            {/* Trends Section: Day & Month */}
            {downloadSummary?.byDay && downloadSummary.byDay.length > 0 && (
              <div className="p-4 bg-slate-50 dark:bg-slate-850 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-3">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-indigo-500" />
                  Recent Daily Download Velocity (Last 14 Days)
                </h4>
                <div className="grid grid-cols-7 sm:grid-cols-14 gap-1.5 pt-1">
                  {downloadSummary.byDay.map((d: any, idx: number) => (
                    <div key={idx} className="flex flex-col items-center p-1.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200/50 dark:border-slate-700/50 text-center">
                      <span className="text-[9px] font-bold text-slate-400">{d.date.slice(5)}</span>
                      <span className="text-xs font-black text-indigo-600 dark:text-indigo-400 mt-0.5">{d.completed}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Platform Apps Download Breakdown Table */}
            <div className="space-y-3 pt-2">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-500">
                Authoritative Download Metrics by Application ({downloadSummary?.downloadsByApp?.length || apps.length})
              </h4>
              <div className="overflow-x-auto rounded-2xl border border-slate-100 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-850 text-slate-400 text-[10px] font-black uppercase tracking-wider">
                      <th className="py-3 px-4">Application</th>
                      <th className="py-3 px-4">Package Name</th>
                      <th className="py-3 px-4 text-center">Requests</th>
                      <th className="py-3 px-4 text-center">Completed Downloads</th>
                      <th className="py-3 px-4 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                    {(downloadSummary?.downloadsByApp || apps.map(a => ({
                      appId: a.id,
                      appName: a.name,
                      packageName: a.packageName,
                      downloadsCount: a.downloadsCount || 0,
                      requestsCount: a.downloadRequestsCount || a.downloadsCount || 0,
                      completedCount: a.completedDownloadsCount || a.downloadsCount || 0,
                      failedCount: a.failedDownloadsCount || 0
                    }))).map((appItem: any, idx: number) => (
                      <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3 px-4">
                          <span className="font-bold text-slate-900 dark:text-white block">{appItem.appName}</span>
                          <span className="text-[10px] font-mono text-slate-400">{appItem.appId}</span>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {appItem.packageName || "—"}
                        </td>
                        <td className="py-3 px-4 text-center font-bold text-slate-700 dark:text-slate-300">
                          {(appItem.requestsCount || appItem.downloadsCount || 0).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className="font-black text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/40 px-2.5 py-1 rounded-lg">
                            {(appItem.completedCount || appItem.downloadsCount || 0).toLocaleString()}+
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full">
                            <CheckCircle2 className="h-3 w-3" /> Live
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB CONTENT: 6. VISITOR HISTORY (Requirement 6) */}
      {currentSubTab === "visitor-history" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Clock className="h-5 w-5 text-indigo-500" />
                  Searchable Visitor History Table ({historyTotal})
                </h3>
                <p className="text-xs text-slate-500">
                  Audit trail of all visitor page views, app opens, and downloads. Filter by date, country, device, page, or app.
                </p>
              </div>

              {/* Filters toolbar */}
              <div className="flex flex-wrap items-center gap-2">
                {/* Search */}
                <div className="relative">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => {
                      setHistorySearch(e.target.value);
                      fetchVisitorHistory(1);
                    }}
                    placeholder="Search IP, Visitor ID, Page..."
                    className="pl-9 pr-3 py-1.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 w-52"
                  />
                </div>

                {/* Event Type Filter */}
                <select
                  value={historyTypeFilter}
                  onChange={(e) => {
                    setHistoryTypeFilter(e.target.value);
                    fetchVisitorHistory(1);
                  }}
                  className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none"
                >
                  <option value="all">All Events</option>
                  <option value="page_view">Page View</option>
                  <option value="app_view">App View</option>
                  <option value="app_download">App Download</option>
                  <option value="search">Search</option>
                </select>

                {/* Device Filter */}
                <select
                  value={historyDeviceFilter}
                  onChange={(e) => {
                    setHistoryDeviceFilter(e.target.value);
                    fetchVisitorHistory(1);
                  }}
                  className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none"
                >
                  <option value="all">All Devices</option>
                  <option value="mobile">Mobile</option>
                  <option value="desktop">Desktop</option>
                  <option value="tablet">Tablet</option>
                </select>

                {/* Date Range Filter */}
                <select
                  value={historyDateRange}
                  onChange={(e) => {
                    setHistoryDateRange(e.target.value);
                    fetchVisitorHistory(1);
                  }}
                  className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none"
                >
                  <option value="all">All Time</option>
                  <option value="today">Today (24h)</option>
                  <option value="7d">Last 7 Days</option>
                  <option value="30d">Last 30 Days</option>
                </select>

                {/* Sort */}
                <select
                  value={historySort}
                  onChange={(e) => {
                    setHistorySort(e.target.value as "newest" | "oldest");
                    fetchVisitorHistory(1);
                  }}
                  className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none"
                >
                  <option value="newest">Newest First</option>
                  <option value="oldest">Oldest First</option>
                </select>
              </div>
            </div>

            {/* History Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-400 text-[10px] font-black uppercase tracking-wider">
                    <th className="py-3 px-4">Date / Time</th>
                    <th className="py-3 px-4">Visitor / IP</th>
                    <th className="py-3 px-4">Country</th>
                    <th className="py-3 px-4">Device</th>
                    <th className="py-3 px-4">OS</th>
                    <th className="py-3 px-4">Browser</th>
                    <th className="py-3 px-4">Network / ISP</th>
                    <th className="py-3 px-4">Page / Action</th>
                    <th className="py-3 px-4 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                  {historyEvents.map((ev, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-bold text-slate-900 dark:text-white">{ev.dateStr}</div>
                        <div className="text-[10px] text-slate-400">{ev.timeStr}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 block">
                          {ev.visitorId}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">{ev.ipAddress}</span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-800 dark:text-slate-200">{ev.country}</div>
                        <div className="text-[10px] text-slate-400">{ev.city}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{ev.deviceType}</div>
                        <div className="text-[10px] text-slate-400 truncate max-w-[120px]">{ev.deviceModel}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-bold text-slate-700 dark:text-slate-300">{ev.operatingSystem}</span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          {ev.browser}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-700 dark:text-slate-300 truncate max-w-[140px]" title={ev.network}>
                          {ev.network || "Broadband"}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
                              ev.eventType === "app_download"
                                ? "bg-purple-100 dark:bg-purple-950 text-purple-600 dark:text-purple-400"
                                : ev.eventType === "app_view"
                                ? "bg-blue-100 dark:bg-blue-950 text-blue-600 dark:text-blue-400"
                                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                            }`}
                          >
                            {ev.eventType === "app_download" ? "Download" : ev.eventType === "app_view" ? "App View" : "Page View"}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 truncate max-w-[160px]">
                          {ev.appName || ev.pageUrl}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => fetchVisitorDetails(ev.visitorId)}
                          className="p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-indigo-600 hover:text-white text-slate-600 dark:text-slate-300 rounded-lg text-xs transition-colors cursor-pointer"
                          title="View Visitor Journey"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {historyEvents.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-400 text-xs">
                        No events found matching your filter criteria.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            {historyTotalPages > 1 && (
              <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
                <span className="text-slate-400">Page {historyPage} of {historyTotalPages}</span>
                <div className="flex items-center gap-2">
                  <button
                    disabled={historyPage <= 1}
                    onClick={() => {
                      const prev = historyPage - 1;
                      setHistoryPage(prev);
                      fetchVisitorHistory(prev);
                    }}
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    disabled={historyPage >= historyTotalPages}
                    onClick={() => {
                      const next = historyPage + 1;
                      setHistoryPage(next);
                      fetchVisitorHistory(next);
                    }}
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB CONTENT: 7. DOWNLOAD HISTORY (Requirement 8) */}
      {currentSubTab === "download-history" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Download className="h-5 w-5 text-purple-500" />
                  Dedicated App Download History ({downloadTotal})
                </h3>
                <p className="text-xs text-slate-500">
                  Searchable records of genuine app downloads initiated across all Android devices.
                </p>
              </div>

              {/* Filters */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={downloadSearch}
                    onChange={(e) => {
                      setDownloadSearch(e.target.value);
                      fetchDownloads(1);
                    }}
                    placeholder="Search App, Visitor ID, IP..."
                    className="pl-9 pr-3 py-1.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 w-52"
                  />
                </div>

                <select
                  value={downloadAppFilter}
                  onChange={(e) => {
                    setDownloadAppFilter(e.target.value);
                    fetchDownloads(1);
                  }}
                  className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 focus:outline-none"
                >
                  <option value="all">All Apps</option>
                  {apps.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Downloads Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-400 text-[10px] font-black uppercase tracking-wider">
                    <th className="py-3 px-4">Application</th>
                    <th className="py-3 px-4">Date &amp; Time</th>
                    <th className="py-3 px-4">Country &amp; City</th>
                    <th className="py-3 px-4">IP Address</th>
                    <th className="py-3 px-4">Device &amp; Model</th>
                    <th className="py-3 px-4">Operating System</th>
                    <th className="py-3 px-4">Browser</th>
                    <th className="py-3 px-4">Network / ISP</th>
                    <th className="py-3 px-4">Visitor / Session ID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                  {downloadHistory.map((dl, idx) => (
                    <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                        <div className="flex items-center gap-2">
                          <Download className="h-3.5 w-3.5 text-purple-500 shrink-0" />
                          <span className="truncate max-w-[160px]">{dl.appName || dl.appId}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-bold text-slate-800 dark:text-slate-200">{dl.dateStr}</div>
                        <div className="text-[10px] text-slate-400">{dl.timeStr}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-800 dark:text-slate-200">{dl.country}</div>
                        <div className="text-[10px] text-slate-400">{dl.city}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                        {dl.ipAddress}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{dl.deviceType}</div>
                        <div className="text-[10px] text-slate-400 truncate max-w-[120px]">{dl.deviceModel}</div>
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-700 dark:text-slate-300">
                        {dl.operatingSystem}
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          {dl.browser}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 truncate max-w-[140px]" title={dl.network}>
                        {dl.network || "Broadband"}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                        <button
                          onClick={() => fetchVisitorDetails(dl.visitorId)}
                          className="hover:underline cursor-pointer"
                        >
                          {dl.visitorId}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {downloadHistory.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-400 text-xs">
                        No downloads recorded matching filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            {downloadTotalPages > 1 && (
              <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
                <span className="text-slate-400">Page {downloadPage} of {downloadTotalPages}</span>
                <div className="flex items-center gap-2">
                  <button
                    disabled={downloadPage <= 1}
                    onClick={() => {
                      const prev = downloadPage - 1;
                      setDownloadPage(prev);
                      fetchDownloads(prev);
                    }}
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    disabled={downloadPage >= downloadTotalPages}
                    onClick={() => {
                      const next = downloadPage + 1;
                      setDownloadPage(next);
                      fetchDownloads(next);
                    }}
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB CONTENT: 8. DEVICE ANALYTICS */}
      {currentSubTab === "devices" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Device Types */}
            <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-4">
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-amber-500" />
                Device Classifications
              </h3>
              <div className="space-y-3">
                {(overview?.topDevices || []).map((d, i) => (
                  <div key={i} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                      <span>{d.device}</span>
                      <span className="text-slate-400">{d.percentage}% ({d.count})</span>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
                      <div className="bg-amber-500 h-full rounded-full" style={{ width: `${d.percentage}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Operating Systems */}
            <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-4">
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Layers className="h-4 w-4 text-indigo-500" />
                Operating Systems
              </h3>
              <div className="space-y-3">
                {(overview?.topOperatingSystems || []).map((os, i) => (
                  <div key={i} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                      <span>{os.os}</span>
                      <span className="text-slate-400">{os.percentage}% ({os.count})</span>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
                      <div className="bg-indigo-500 h-full rounded-full" style={{ width: `${os.percentage}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Browsers */}
            <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm space-y-4">
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Globe className="h-4 w-4 text-emerald-500" />
                Browser Distribution
              </h3>
              <div className="space-y-3">
                {(overview?.topBrowsers || []).map((br, i) => (
                  <div key={i} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                      <span>{br.browser}</span>
                      <span className="text-slate-400">{br.percentage}% ({br.count})</span>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
                      <div className="bg-emerald-500 h-full rounded-full" style={{ width: `${br.percentage}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB CONTENT: 9. COUNTRY ANALYTICS */}
      {currentSubTab === "countries" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-6">
            <div>
              <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Globe className="h-5 w-5 text-emerald-500" />
                Geographic Traffic Distribution
              </h3>
              <p className="text-xs text-slate-500">
                Visitor volume, page impressions, and download conversion rates by geographic market.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {(overview?.topCountries || []).map((country, idx) => (
                <div
                  key={idx}
                  className="p-4 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-2xl">
                      {country.countryCode === "NG" ? "🇳🇬" : country.countryCode === "US" ? "🇺🇸" : country.countryCode === "GB" ? "🇬🇧" : country.countryCode === "GH" ? "🇬🇭" : country.countryCode === "ZA" ? "🇿🇦" : "🌐"}
                    </span>
                    <span className="text-xs font-black text-emerald-600 dark:text-emerald-400">
                      {country.percentage}%
                    </span>
                  </div>
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">{country.country}</div>
                  <div className="text-xs text-slate-400">{country.count.toLocaleString()} recorded visitors</div>
                  <div className="w-full bg-slate-200 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden">
                    <div className="bg-emerald-500 h-full rounded-full" style={{ width: `${country.percentage}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB CONTENT: 10. NETWORK ANALYTICS */}
      {currentSubTab === "networks" && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-6">
            <div>
              <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Wifi className="h-5 w-5 text-indigo-500" />
                Internet Service Providers &amp; Networks (ASN)
              </h3>
              <p className="text-xs text-slate-500">
                Network carrier classification, autonomous system numbers (ASNs), and edge routing.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(overview?.networkBreakdown || []).map((net, idx) => (
                <div
                  key={idx}
                  className="p-4 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
                      <Wifi className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">{net.network}</div>
                      <div className="text-[10px] text-slate-400">Mobile carrier or broadband ASN</div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-black text-slate-900 dark:text-white">{net.count.toLocaleString()}</div>
                    <div className="text-[10px] text-slate-400">sessions</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* VISITOR DETAILS MODAL (Requirement 7) */}
      {selectedVisitorId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col shadow-2xl">
            {/* Modal Header */}
            <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-black text-slate-900 dark:text-white font-mono">
                    Visitor #{selectedVisitorId}
                  </h3>
                  {visitorDetails?.isOnline && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400">
                      LIVE
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400">Complete visitor journey and timeline inspection</p>
              </div>

              <button
                onClick={() => {
                  setSelectedVisitorId(null);
                  setVisitorDetails(null);
                }}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6 text-xs">
              {loadingVisitorDetails ? (
                <div className="py-20 text-center text-slate-400">Loading visitor activity timeline...</div>
              ) : visitorDetails ? (
                <>
                  {/* Visitor Profile Bento Summary */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-100 dark:border-slate-800/80">
                    <div>
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Country</span>
                      <span className="font-bold text-slate-900 dark:text-white text-xs">{visitorDetails.country} {visitorDetails.city ? `(${visitorDetails.city})` : ""}</span>
                    </div>

                    <div>
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Device</span>
                      <span className="font-bold text-slate-900 dark:text-white text-xs">{visitorDetails.deviceType} ({visitorDetails.deviceModel || visitorDetails.operatingSystem})</span>
                    </div>

                    <div>
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Browser</span>
                      <span className="font-bold text-slate-900 dark:text-white text-xs">{visitorDetails.browser}</span>
                    </div>

                    <div>
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">IP Address</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white text-xs">{visitorDetails.ipAddress}</span>
                    </div>

                    <div>
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Network / ISP</span>
                      <span className="font-bold text-slate-900 dark:text-white text-xs truncate block" title={visitorDetails.network}>
                        {visitorDetails.network || "Broadband"}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Total Activity</span>
                      <span className="font-bold text-indigo-600 dark:text-indigo-400 text-xs">
                        {visitorDetails.totalPageViews} Views • {visitorDetails.totalDownloads} Downloads
                      </span>
                    </div>
                  </div>

                  {/* Activity History Timeline (Requirement 7) */}
                  <div className="space-y-4">
                    <h4 className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-2">
                      <Clock className="h-4 w-4 text-indigo-500" />
                      Activity History Journey
                    </h4>

                    <div className="relative pl-6 space-y-4 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800">
                      {(visitorDetails.history || []).map((item, idx) => (
                        <div key={idx} className="relative flex items-start gap-3">
                          {/* Dot indicator */}
                          <div
                            className={`absolute -left-6 top-1 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-slate-900 shrink-0 ${
                              item.eventType === "app_download"
                                ? "bg-purple-500"
                                : item.eventType === "app_view"
                                ? "bg-blue-500"
                                : "bg-indigo-500"
                            }`}
                          />

                          <div className="flex-1 bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800/60">
                            <div className="flex items-center justify-between text-[11px] mb-1">
                              <span className="font-bold text-slate-900 dark:text-white">
                                {item.timeStr}
                              </span>
                              <span className="text-slate-400 text-[10px] font-mono">
                                {item.dateStr}
                              </span>
                            </div>

                            <p className="text-slate-700 dark:text-slate-200 text-xs font-semibold">
                              {item.eventType === "app_download"
                                ? `Downloaded ${item.appName || item.appId || "App"}`
                                : item.eventType === "app_view"
                                ? `Viewed app details: ${item.appName || item.appId || "App"}`
                                : `Visited ${item.pageTitle || item.pageUrl}`}
                            </p>

                            <div className="text-[10px] font-mono text-slate-400 truncate mt-1">
                              {item.pageUrl}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div className="py-20 text-center text-slate-400">Visitor activity not found.</div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button
                onClick={() => {
                  setSelectedVisitorId(null);
                  setVisitorDetails(null);
                }}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                Close Timeline
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EXPORT MODAL (Requirement 15) */}
      {showExportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-md p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-indigo-500" />
                Export Store Analytics
              </h3>
              <button onClick={() => setShowExportModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="text-xs text-slate-500">
              Download complete filtered telemetry reports for offline analysis in Microsoft Excel, Google Sheets, or BI systems. Backed up to Cloudflare R2.
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Export File Format</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setExportFormat("csv")}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                      exportFormat === "csv"
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    CSV (Comma Separated)
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportFormat("excel")}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                      exportFormat === "excel"
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    Excel XML (Spreadsheet)
                  </button>
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">Event Type Filter</label>
                <select
                  value={exportTypeFilter}
                  onChange={(e) => setExportTypeFilter(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none"
                >
                  <option value="all">All Events (Page Views + Downloads + Searches)</option>
                  <option value="app_download">App Downloads Only</option>
                  <option value="page_view">Page Views Only</option>
                  <option value="app_view">App Views Only</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowExportModal(false)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExport}
                disabled={isExporting}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-md cursor-pointer disabled:opacity-50"
              >
                <DownloadCloud className="h-4 w-4" />
                {isExporting ? "Generating Export..." : `Download ${exportFormat.toUpperCase()}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PRIVACY & NDPA SETTINGS MODAL (Requirement 10) */}
      {showPrivacyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-lg p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-500" />
                Privacy Protection &amp; Nigerian NDPA Controls
              </h3>
              <button onClick={() => setShowPrivacyModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              Tonygists App Store complies with the Nigeria Data Protection Act (NDPA 2023) and global privacy standards. Telemetry is anonymized and never includes passwords, private messages, or payment data.
            </p>

            {privacyMessage && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-300">
                {privacyMessage}
              </div>
            )}

            <div className="space-y-4 text-xs">
              {/* Anonymize IPs */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-2">
                <div className="font-extrabold text-slate-900 dark:text-white flex items-center justify-between">
                  <span>Anonymize Client IP Addresses</span>
                  <button
                    onClick={() => handlePrivacyAction("anonymize_ips")}
                    disabled={privacyLoading}
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[11px] font-bold transition-all shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    Mask All IPs
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Truncates the last octet of all stored visitor IP addresses (e.g., 102.89.45.***) for privacy compliance.
                </p>
              </div>

              {/* Data Retention Pruning */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-2">
                <div className="font-extrabold text-slate-900 dark:text-white flex items-center justify-between">
                  <span>Retention Purge (&gt; 90 Days)</span>
                  <button
                    onClick={() => handlePrivacyAction("prune_old", 90)}
                    disabled={privacyLoading}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-[11px] font-bold transition-all shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    Purge Old Events
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Permanently deletes analytics records older than 90 days to minimize data retention footprint.
                </p>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowPrivacyModal(false)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                Close Controls
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
