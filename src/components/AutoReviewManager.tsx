import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  Sparkles,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Edit3,
  Trash2,
  Search,
  Layers,
  Users,
  BarChart3,
  History,
  Settings,
  FileText,
  ShieldCheck,
  MessageSquare,
  AlertCircle,
  Loader2,
  Plus,
  Save,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  CheckSquare,
  Square,
  Send,
  X,
  UserPlus,
  Calendar,
} from "lucide-react";
import { AppDetails, Review } from "../types";
import { getClientAuthHeaders, notifyReviewsChanged } from "../firebase";
import {
  REVIEW_LANGUAGES,
  REVIEW_PRESET_COUNTS,
  REVIEW_WRITING_STYLES,
  DEFAULT_AUTO_REVIEW_SETTINGS,
  type AppReviewStats,
  type AutoReviewSettings,
  type ReviewGenerationJob,
  type ReviewWritingStyle,
  type ReviewerNameRecord,
} from "../lib/autoReviewConfig";

type SubSection =
  | "generator"
  | "management"
  | "bulk-delete"
  | "drafts"
  | "editorial"
  | "customer"
  | "names"
  | "bulk"
  | "analytics"
  | "history"
  | "settings";

interface ProviderStatus {
  configured: boolean;
  localEngineAvailable?: boolean;
  geminiConfigured: boolean;
  workersAiConfigured: boolean;
  queueConfigured: boolean;
  turnstileConfigured: boolean;
  activeProviderLabel: string;
  missingNotes: string[];
}

interface SearchableAppItem {
  id: string;
  name: string;
  category: string;
  developer?: string;
  version?: string;
  apkFileSize?: string;
}

interface OverviewTotals {
  totalPublished: number;
  totalAiEditorial: number;
  totalSystemEditorial?: number;
  totalOfficialEditorial: number;
  totalCustomer: number;
  totalPending: number;
  totalDrafts: number;
  totalRejected: number;
  averageRating: number;
  uniqueReviewerNames: number;
}

interface AutoReviewManagerProps {
  apps: AppDetails[];
  canModerate: boolean;
  canManageSettings: boolean;
  onReviewsChanged?: (appId?: string) => void;
  focusTrigger?: number;
}

async function apiFetch<T = any>(url: string, init?: RequestInit): Promise<T> {
  const authHeaders = await getClientAuthHeaders();
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...authHeaders,
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({ success: false, message: `HTTP ${res.status}` }));
  if (!res.ok || data?.success === false) {
    throw new Error(data?.message || data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

const SUB_TABS: Array<{ id: SubSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "generator", label: "Auto Generator", icon: Sparkles },
  { id: "management", label: "All Reviews", icon: Layers },
  { id: "bulk-delete", label: "Bulk Delete", icon: Trash2 },
  { id: "drafts", label: "Drafts", icon: FileText },
  { id: "editorial", label: "Editorial", icon: ShieldCheck },
  { id: "customer", label: "Customer", icon: MessageSquare },
  { id: "names", label: "Reviewer Names", icon: Users },
  { id: "bulk", label: "Bulk Generate", icon: Send },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "history", label: "History", icon: History },
  { id: "settings", label: "Settings", icon: Settings },
];

export default function AutoReviewManager({
  apps,
  canModerate,
  canManageSettings,
  onReviewsChanged,
  focusTrigger,
}: AutoReviewManagerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [section, setSection] = useState<SubSection>("generator");
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const showBanner = useCallback((ok: boolean, text: string) => {
    setBanner({ ok, text });
    setTimeout(() => {
      setBanner((prev) => (prev?.text === text ? null : prev));
    }, 6500);
  }, []);

  // Overview / Analytics / Provider Readiness
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [totals, setTotals] = useState<OverviewTotals>({
    totalPublished: 0,
    totalAiEditorial: 0,
    totalSystemEditorial: 0,
    totalOfficialEditorial: 0,
    totalCustomer: 0,
    totalPending: 0,
    totalDrafts: 0,
    totalRejected: 0,
    averageRating: 0,
    uniqueReviewerNames: 0,
  });
  const [perAppStats, setPerAppStats] = useState<AppReviewStats[]>([]);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const [jobs, setJobs] = useState<ReviewGenerationJob[]>([]);
  const [settings, setSettings] = useState<AutoReviewSettings>({ ...DEFAULT_AUTO_REVIEW_SETTINGS });
  const [savingSettings, setSavingSettings] = useState(false);

  // Single Generator form + Search Application
  const [genAppId, setGenAppId] = useState<string>("");
  const [selectedAppMeta, setSelectedAppMeta] = useState<SearchableAppItem | null>(null);
  const [appSearchText, setAppSearchText] = useState("");
  const [appSearchResults, setAppSearchResults] = useState<SearchableAppItem[]>([]);
  const [appSearchOpen, setAppSearchOpen] = useState(false);
  const [appSearching, setAppSearching] = useState(false);
  const [appSearchTotalInStore, setAppSearchTotalInStore] = useState<number>(0);
  const [appSearchSearched, setAppSearchSearched] = useState(false);
  const [genCount, setGenCount] = useState<number>(5);
  const [genCustomCount, setGenCustomCount] = useState<string>("");
  const [genStyle, setGenStyle] = useState<ReviewWritingStyle>("Professional");
  const [genLanguage, setGenLanguage] = useState<string>("English");
  const [genMinRating, setGenMinRating] = useState<number>(3);
  const [genMaxRating, setGenMaxRating] = useState<number>(5);
  const [generating, setGenerating] = useState(false);
  const [genProgressNote, setGenProgressNote] = useState("");
  const [latestGenerated, setLatestGenerated] = useState<Review[]>([]);

  // Review List / Management / Drafts / Editorial / Customer
  const [reviews, setReviews] = useState<Review[]>([]);
  const [reviewsTotal, setReviewsTotal] = useState(0);
  const [reviewsPage, setReviewsPage] = useState(1);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterAppId, setFilterAppId] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterType, setFilterType] = useState("all");
  const [filterRating, setFilterRating] = useState("all");
  const [filterDate, setFilterDate] = useState("");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "highest" | "lowest" | "helpful">("newest");
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [editingReview, setEditingReview] = useState<Review | null>(null);
  const [editName, setEditName] = useState("");
  const [editComment, setEditComment] = useState("");
  const [editRating, setEditRating] = useState(4);
  const [editStatus, setEditStatus] = useState<"draft" | "pending" | "published" | "rejected">("draft");
  const [savingEdit, setSavingEdit] = useState(false);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [regeneratingNameId, setRegeneratingNameId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);
  const [showDeleteAllCategoryModal, setShowDeleteAllCategoryModal] = useState(false);
  const [deleteAllAckChecked, setDeleteAllAckChecked] = useState(false);
  const [showCleanupRoboticModal, setShowCleanupRoboticModal] = useState(false);
  const [cleaningRobotic, setCleaningRobotic] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const bulkBusyRef = useRef(false);
  const deletingIdRef = useRef<string | null>(null);

  // Reviewer Names
  const [namesList, setNamesList] = useState<ReviewerNameRecord[]>([]);
  const [namesTotal, setNamesTotal] = useState(0);
  const [namesSearch, setNamesSearch] = useState("");
  const [loadingNames, setLoadingNames] = useState(false);
  const [manualName, setManualName] = useState("");
  const [batchNameCount, setBatchNameCount] = useState(10);
  const [editingNameId, setEditingNameId] = useState<string | null>(null);
  const [editingNameVal, setEditingNameVal] = useState("");

  // Bulk Generation
  const [bulkAppIds, setBulkAppIds] = useState<Record<string, boolean>>({});
  const [bulkPerApp, setBulkPerApp] = useState<number>(3);
  const [bulkStyle, setBulkStyle] = useState<ReviewWritingStyle>("Balanced");
  const [bulkLanguage, setBulkLanguage] = useState<string>("English");
  const [startingBulk, setStartingBulk] = useState(false);
  const [activeBulkJob, setActiveBulkJob] = useState<ReviewGenerationJob | null>(null);

  const appNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of apps) m.set(a.id.toLowerCase(), a.name);
    for (const a of appSearchResults) m.set(a.id.toLowerCase(), a.name);
    for (const s of perAppStats) {
      if (s.appId && s.appName && !m.has(s.appId.toLowerCase())) {
        m.set(s.appId.toLowerCase(), s.appName);
      }
    }
    if (selectedAppMeta) m.set(selectedAppMeta.id.toLowerCase(), selectedAppMeta.name);
    return m;
  }, [apps, appSearchResults, perAppStats, selectedAppMeta]);

  // Dynamically combine apps catalog + DB review stats (never hardcode app names)
  const appCategoriesWithCounts = useMemo(() => {
    const countMap = new Map<string, { id: string; name: string; total: number; published: number }>();
    for (const a of apps) {
      countMap.set(a.id.toLowerCase(), { id: a.id, name: a.name, total: 0, published: 0 });
    }
    for (const s of perAppStats) {
      const key = String(s.appId || "").toLowerCase();
      if (!key) continue;
      const total =
        Number(s.totalPublished || 0) +
        Number(s.totalDrafts || 0) +
        Number(s.totalPending || 0) +
        Number(s.totalRejected || 0);
      const existing = countMap.get(key);
      if (existing) {
        existing.total = total;
        existing.published = Number(s.totalPublished || 0);
      } else {
        countMap.set(key, {
          id: s.appId,
          name: s.appName || appNameMap.get(key) || s.appId,
          total,
          published: Number(s.totalPublished || 0),
        });
      }
    }
    return Array.from(countMap.values()).sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      return a.name.localeCompare(b.name);
    });
  }, [apps, perAppStats, appNameMap]);

  const totalAllAppsReviews = useMemo(
    () => appCategoriesWithCounts.reduce((sum, item) => sum + item.total, 0),
    [appCategoriesWithCounts]
  );

  const selectedCategoryInfo = useMemo(() => {
    if (filterAppId === "all") return null;
    return appCategoriesWithCounts.find((a) => a.id.toLowerCase() === filterAppId.toLowerCase()) || {
      id: filterAppId,
      name: appNameMap.get(filterAppId.toLowerCase()) || filterAppId,
      total: reviewsTotal,
      published: 0,
    };
  }, [filterAppId, appCategoriesWithCounts, appNameMap, reviewsTotal]);

  const localFilterApps = useCallback(
    (q: string): SearchableAppItem[] => {
      const needle = q.trim().toLowerCase();
      return apps
        .filter((a) => {
          if (!needle) return true;
          const hay = `${a.name} ${a.id} ${a.category || ""} ${a.developer || ""} ${a.shortDescription || ""} ${(a.tags || []).join(" ")}`.toLowerCase();
          return hay.includes(needle);
        })
        .slice(0, 60)
        .map((a) => ({
          id: a.id,
          name: a.name,
          category: a.category || "Utilities and Tools",
          developer: a.developer || "",
          version: a.version || "",
          apkFileSize: a.apkSize || "",
        }));
    },
    [apps]
  );

  const searchAppsBackend = useCallback(
    async (q: string) => {
      setAppSearching(true);
      setAppSearchSearched(true);
      try {
        const params = new URLSearchParams({ limit: "60" });
        if (q.trim()) params.set("search", q.trim());
        const data = await apiFetch<any>(`/api/admin/reviews/apps?${params.toString()}`);
        if (Array.isArray(data.apps)) {
          setAppSearchResults(data.apps);
          setAppSearchTotalInStore(Number(data.totalInStore || data.total || data.apps.length));
          return;
        }
      } catch {
        // Fallback smoothly to catalog props if offline
        const local = localFilterApps(q);
        setAppSearchResults(local);
        setAppSearchTotalInStore(apps.length);
      } finally {
        setAppSearching(false);
      }
    },
    [apps.length, localFilterApps]
  );

  useEffect(() => {
    if (!appSearchOpen) return;
    const handle = setTimeout(() => {
      searchAppsBackend(appSearchText);
    }, 220);
    return () => clearTimeout(handle);
  }, [appSearchText, appSearchOpen, searchAppsBackend]);

  useEffect(() => {
    if (!genAppId && apps.length > 0) {
      const first = apps[0];
      setGenAppId(first.id);
      setSelectedAppMeta({
        id: first.id,
        name: first.name,
        category: first.category || "Utilities and Tools",
        developer: first.developer || "",
        version: first.version || "",
        apkFileSize: first.apkSize || "",
      });
    }
  }, [apps, genAppId]);

  // Initial app selection handled above with metadata

  useEffect(() => {
    if (focusTrigger && focusTrigger > 0) {
      setSection("generator");
      rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [focusTrigger]);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const data = await apiFetch<any>("/api/admin/reviews/overview");
      setTotals(data.totals || totals);
      setPerAppStats(Array.isArray(data.perAppStats) ? data.perAppStats : []);
      setProviderStatus(data.providerStatus || null);
      setJobs(Array.isArray(data.recentJobs) ? data.recentJobs : []);
      if (data.settings) {
        setSettings(data.settings);
        setGenStyle(data.settings.defaultWritingStyle || "Professional");
        setGenLanguage(data.settings.defaultLanguage || "English");
        setGenMinRating(Number(data.settings.minRating || 3));
        setGenMaxRating(Number(data.settings.maxRating || 5));
        setBulkStyle(data.settings.defaultWritingStyle || "Balanced");
        setBulkLanguage(data.settings.defaultLanguage || "English");
      }
    } catch (err: any) {
      showBanner(false, err?.message || "Failed to load review overview.");
    } finally {
      setLoadingOverview(false);
    }
  }, [showBanner]);

  const loadReviews = useCallback(
    async (opts?: { page?: number; forceSection?: SubSection; reset?: boolean }) => {
      const activeSec = opts?.forceSection || section;
      if (!["management", "bulk-delete", "drafts", "editorial", "customer"].includes(activeSec)) return;
      setLoadingReviews(true);
      try {
        const params = new URLSearchParams();
        params.set("page", String(opts?.page ?? reviewsPage));
        params.set("limit", "20");
        params.set("sort", opts?.reset ? "newest" : sortBy);
        const effSearch = opts?.reset ? "" : searchQuery.trim();
        const effApp = opts?.reset ? "all" : filterAppId;
        const effRating = opts?.reset ? "all" : filterRating;
        const effStatus = opts?.reset ? "all" : filterStatus;
        const effType = opts?.reset ? "all" : filterType;
        const effDate = opts?.reset ? "" : filterDate.trim();

        if (effSearch) params.set("search", effSearch);
        if (effApp !== "all") params.set("appId", effApp);
        if (effRating !== "all") params.set("rating", effRating);
        if (effDate) params.set("date", effDate);

        if (activeSec === "drafts") {
          params.set("status", "draft");
        } else if (activeSec === "editorial") {
          params.set("status", "published");
          params.set("reviewType", "editorial_all");
        } else if (activeSec === "customer") {
          params.set("reviewType", "customer");
          if (effStatus !== "all") params.set("status", effStatus);
        } else {
          if (effStatus !== "all") params.set("status", effStatus);
          if (effType !== "all") params.set("reviewType", effType);
        }

        const data = await apiFetch<any>(`/api/admin/reviews?${params.toString()}`);
        setReviews(Array.isArray(data.reviews) ? data.reviews : []);
        setReviewsTotal(Number(data.total || 0));
        setSelectedIds({});
      } catch (err: any) {
        showBanner(false, err?.message || "Failed to load reviews.");
      } finally {
        setLoadingReviews(false);
      }
    },
    [section, reviewsPage, sortBy, searchQuery, filterAppId, filterStatus, filterType, filterRating, filterDate, showBanner]
  );

  const loadNames = useCallback(async () => {
    setLoadingNames(true);
    try {
      const params = new URLSearchParams({ limit: "60" });
      if (namesSearch.trim()) params.set("search", namesSearch.trim());
      const data = await apiFetch<any>(`/api/admin/reviews/names?${params.toString()}`);
      setNamesList(Array.isArray(data.names) ? data.names : []);
      setNamesTotal(Number(data.total || 0));
    } catch (err: any) {
      showBanner(false, err?.message || "Failed to load reviewer names.");
    } finally {
      setLoadingNames(false);
    }
  }, [namesSearch, showBanner]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (["management", "bulk-delete", "drafts", "editorial", "customer"].includes(section)) {
      loadReviews();
    } else if (section === "names") {
      loadNames();
    }
  }, [section, reviewsPage, sortBy, filterAppId, filterStatus, filterType, filterRating, filterDate]);

  // Poll active bulk job progress while queued or processing
  useEffect(() => {
    if (!activeBulkJob || !["queued", "processing"].includes(activeBulkJob.status)) return;
    const timer = setInterval(async () => {
      try {
        const data = await apiFetch<any>(`/api/admin/reviews/jobs/${encodeURIComponent(activeBulkJob.id)}`);
        if (data?.job) {
          setActiveBulkJob(data.job);
          if (!["queued", "processing"].includes(data.job.status)) {
            loadOverview();
            showBanner(
              data.job.status !== "failed",
              `Bulk job ${data.job.status}: ${data.job.generatedCount} generated, ${data.job.failedCount} failed across ${data.job.appsProcessed}/${data.job.appsTotal} apps.`
            );
          }
        }
      } catch {}
    }, 2500);
    return () => clearInterval(timer);
  }, [activeBulkJob, loadOverview, showBanner]);

  const effectiveGenCount = useMemo(() => {
    const maxCap = settings.maxDraftsPerAppRequest || 100;
    const custom = parseInt(genCustomCount, 10);
    if (!isNaN(custom) && custom > 0) return Math.min(custom, maxCap);
    return Math.min(genCount, maxCap);
  }, [genCount, genCustomCount, settings.maxDraftsPerAppRequest]);

  async function handleGenerateSingle(e: React.FormEvent) {
    e.preventDefault();
    if (!genAppId) {
      showBanner(false, "Please search and select an application first.");
      return;
    }
    setGenerating(true);
    setGenProgressNote(`Generating ${effectiveGenCount} editorial draft${effectiveGenCount === 1 ? "" : "s"} for ${selectedAppMeta?.name || genAppId}...`);
    try {
      const data = await apiFetch<any>("/api/admin/reviews/generate", {
        method: "POST",
        body: JSON.stringify({
          appId: genAppId,
          count: effectiveGenCount,
          writingStyle: genStyle,
          language: genLanguage,
          minRating: genMinRating,
          maxRating: genMaxRating,
        }),
      });
      const created: Review[] = Array.isArray(data.drafts)
        ? data.drafts
        : Array.isArray(data.reviews)
          ? data.reviews
          : [];
      const failedCount = Number(data.job?.failedCount || 0);
      const usedProvider = String(data.provider || data.job?.provider || "local_engine");
      const engineLabel = usedProvider === "local_engine" ? "Built-in Editorial Engine" : usedProvider;
      setLatestGenerated(created);
      showBanner(
        true,
        `Saved ${created.length} system editorial draft${created.length === 1 ? "" : "s"}${failedCount > 0 ? ` (${failedCount} skipped as duplicates)` : ""} via ${engineLabel}. Review and approve before publishing.`
      );
      loadOverview();
    } catch (err: any) {
      showBanner(false, err?.message || "Failed to generate review drafts.");
    } finally {
      setGenerating(false);
      setGenProgressNote("");
    }
  }

  async function handleQuickStatus(rev: Review, status: "published" | "draft" | "rejected") {
    try {
      await apiFetch(`/api/admin/reviews/${encodeURIComponent(rev.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      setLatestGenerated((prev) => prev.map((r) => (r.id === rev.id ? { ...r, status } : r)));
      showBanner(true, `Review moved to ${status}.`);
      notifyReviewsChanged([rev.appId]);
      loadOverview();
      loadReviews();
      onReviewsChanged?.(rev.appId);
    } catch (err: any) {
      showBanner(false, err?.message || "Status update failed.");
    }
  }

  async function handleDeleteReview(rev: Review) {
    if (deletingIdRef.current) return;
    deletingIdRef.current = rev.id;
    setDeletingId(rev.id);
    try {
      await apiFetch(`/api/admin/reviews/${encodeURIComponent(rev.id)}`, { method: "DELETE" });
      setConfirmDeleteId(null);
      const nextPage = reviews.length <= 1 && reviewsPage > 1 ? reviewsPage - 1 : reviewsPage;
      setReviews((prev) => prev.filter((r) => r.id !== rev.id));
      setReviewsTotal((t) => Math.max(0, t - 1));
      setSelectedIds((prev) => {
        const next = { ...prev };
        delete next[rev.id];
        return next;
      });
      setLatestGenerated((prev) => prev.filter((r) => r.id !== rev.id));
      if (nextPage !== reviewsPage) setReviewsPage(nextPage);
      showBanner(true, "Review permanently deleted from database.");
      notifyReviewsChanged([rev.appId]);
      loadOverview();
      loadReviews({ page: nextPage });
      onReviewsChanged?.(rev.appId);
    } catch (err: any) {
      showBanner(false, err?.message || "Database delete failed. Review was not removed.");
    } finally {
      deletingIdRef.current = null;
      setDeletingId(null);
    }
  }

  async function handleRegenerateReview(rev: Review) {
    setRegeneratingId(rev.id);
    try {
      const data = await apiFetch<any>(`/api/admin/reviews/${encodeURIComponent(rev.id)}/regenerate`, {
        method: "POST",
        body: JSON.stringify({ writingStyle: rev.writingStyle || genStyle, language: rev.language || genLanguage }),
      });
      if (data.review) {
        setLatestGenerated((prev) => prev.map((r) => (r.id === rev.id ? data.review : r)));
        setReviews((prev) => prev.map((r) => (r.id === rev.id ? data.review : r)));
      }
      showBanner(true, "Editorial draft text regenerated.");
    } catch (err: any) {
      showBanner(false, err?.message || "Regeneration failed.");
    } finally {
      setRegeneratingId(null);
    }
  }

  async function handleRegenerateReviewerName(rev: Review) {
    setRegeneratingNameId(rev.id);
    try {
      const data = await apiFetch<any>(`/api/admin/reviews/${encodeURIComponent(rev.id)}/regenerate-name`, {
        method: "POST",
      });
      if (data.review) {
        setLatestGenerated((prev) => prev.map((r) => (r.id === rev.id ? data.review : r)));
        setReviews((prev) => prev.map((r) => (r.id === rev.id ? data.review : r)));
      }
      showBanner(true, `Assigned new unique name: ${data.displayName || "Updated"}.`);
      loadOverview();
    } catch (err: any) {
      showBanner(false, err?.message || "Name regeneration failed.");
    } finally {
      setRegeneratingNameId(null);
    }
  }

  function startEdit(rev: Review) {
    setEditingReview(rev);
    setEditName(rev.reviewerName || rev.userName || "");
    setEditComment(rev.comment || "");
    setEditRating(rev.rating || 4);
    setEditStatus((rev.status as any) || "draft");
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingReview) return;
    setSavingEdit(true);
    try {
      const data = await apiFetch<any>(`/api/admin/reviews/${encodeURIComponent(editingReview.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          reviewerName: editName.trim(),
          comment: editComment.trim(),
          rating: editRating,
          status: editStatus,
        }),
      });
      if (data.review) {
        setLatestGenerated((prev) => prev.map((r) => (r.id === editingReview.id ? data.review : r)));
        setReviews((prev) => prev.map((r) => (r.id === editingReview.id ? data.review : r)));
      }
      setEditingReview(null);
      showBanner(true, "Review updated successfully.");
      loadOverview();
      onReviewsChanged?.(editingReview.appId);
    } catch (err: any) {
      showBanner(false, err?.message || "Failed to update review.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleBulkAction(action: "publish" | "draft" | "reject" | "delete") {
    if (action === "delete") {
      const ids = Object.keys(selectedIds).filter((id) => selectedIds[id]);
      if (ids.length === 0 || bulkBusyRef.current) return;
      setShowBulkDeleteConfirm(true);
      return;
    }
    const ids = Object.keys(selectedIds).filter((id) => selectedIds[id]);
    if (ids.length === 0 || bulkBusyRef.current) return;
    bulkBusyRef.current = true;
    setBulkBusy(true);
    try {
      const data = await apiFetch<any>("/api/admin/reviews/bulk-action", {
        method: "POST",
        body: JSON.stringify({ ids, action }),
      });
      const updatedCount = Number(data?.updatedCount ?? ids.length);
      const affectedAppIds: string[] = Array.isArray(data?.affectedAppIds) ? data.affectedAppIds : [];
      const failedCount = Array.isArray(data?.failedItems) ? data.failedItems.length : 0;
      showBanner(
        failedCount === 0,
        data?.message || `Applied "${action}" to ${updatedCount} review(s).`
      );
      notifyReviewsChanged(affectedAppIds);
      loadOverview();
      loadReviews();
      onReviewsChanged?.();
    } catch (err: any) {
      showBanner(false, err?.message || "Bulk action failed.");
    } finally {
      bulkBusyRef.current = false;
      setBulkBusy(false);
    }
  }

  async function handleConfirmBulkDelete() {
    const ids = Object.keys(selectedIds).filter((id) => selectedIds[id]);
    if (ids.length === 0 || bulkBusyRef.current) {
      setShowBulkDeleteConfirm(false);
      return;
    }
    bulkBusyRef.current = true;
    setBulkBusy(true);
    try {
      const payload: Record<string, any> = { ids, action: "delete" };
      if (filterAppId && filterAppId !== "all") payload.appId = filterAppId;
      const data = await apiFetch<any>("/api/admin/reviews/bulk-delete", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const deletedIds: string[] = Array.isArray(data?.deletedIds) ? data.deletedIds : [];
      const failedItems: Array<{ id: string; reason: string }> = Array.isArray(data?.failedItems) ? data.failedItems : [];
      const missingIds: string[] = Array.isArray(data?.missingIds) ? data.missingIds : [];
      const affectedAppIds: string[] = Array.isArray(data?.affectedAppIds) ? data.affectedAppIds : [];

      const removedSet = new Set<string>([...deletedIds, ...missingIds]);
      const deletedOnPage = reviews.filter((r) => removedSet.has(r.id)).length;
      const nextPage = deletedOnPage >= reviews.length && reviewsPage > 1
        ? Math.max(1, reviewsPage - 1)
        : reviewsPage;

      setReviews((prev) => prev.filter((r) => !removedSet.has(r.id)));
      setLatestGenerated((prev) => prev.filter((r) => !removedSet.has(r.id)));
      setReviewsTotal((t) => Math.max(0, t - deletedOnPage));

      // Keep only failed IDs selected so the admin can inspect or retry them
      const nextSelected: Record<string, boolean> = {};
      for (const f of failedItems) {
        if (f?.id) nextSelected[f.id] = true;
      }
      setSelectedIds(nextSelected);
      setShowBulkDeleteConfirm(false);

      if (nextPage !== reviewsPage) setReviewsPage(nextPage);

      if (failedItems.length > 0) {
        showBanner(
          false,
          `Deleted ${deletedIds.length} review(s), but ${failedItems.length} failed (${failedItems[0].reason}). Failed items remain selected.`
        );
      } else {
        showBanner(
          true,
          data?.message || `Permanently deleted ${deletedIds.length} review(s) from database.`
        );
      }

      if (deletedIds.length > 0) {
        notifyReviewsChanged(affectedAppIds);
      }
      await Promise.all([loadOverview(), loadReviews({ page: nextPage })]);
      onReviewsChanged?.();
    } catch (err: any) {
      setShowBulkDeleteConfirm(false);
      showBanner(
        false,
        err?.message || "Bulk delete failed. No reviews were removed from the screen."
      );
    } finally {
      bulkBusyRef.current = false;
      setBulkBusy(false);
    }
  }

  async function handleConfirmDeleteAllInCategory() {
    if (!filterAppId || filterAppId === "all" || bulkBusyRef.current) {
      setShowDeleteAllCategoryModal(false);
      return;
    }
    const targetAppId = filterAppId;
    const targetAppName = selectedCategoryInfo?.name || appNameMap.get(targetAppId.toLowerCase()) || targetAppId;
    bulkBusyRef.current = true;
    setBulkBusy(true);
    try {
      const data = await apiFetch<any>("/api/admin/reviews/delete-by-app", {
        method: "POST",
        body: JSON.stringify({ appId: targetAppId }),
      });
      const deletedIds: string[] = Array.isArray(data?.deletedIds) ? data.deletedIds : [];
      const failedItems: Array<{ id: string; reason: string }> = Array.isArray(data?.failedItems) ? data.failedItems : [];
      const deletedSet = new Set<string>(deletedIds);

      setReviews((prev) => prev.filter((r) => !deletedSet.has(r.id)));
      setLatestGenerated((prev) => prev.filter((r) => !deletedSet.has(r.id)));
      setSelectedIds({});
      setReviewsPage(1);
      setShowDeleteAllCategoryModal(false);
      setDeleteAllAckChecked(false);

      if (failedItems.length > 0) {
        showBanner(
          false,
          `Deleted ${deletedIds.length} review(s) from ${targetAppName}, but ${failedItems.length} failed (${failedItems[0].reason}).`
        );
      } else {
        showBanner(
          true,
          data?.message || `Permanently deleted all ${deletedIds.length} review(s) from ${targetAppName}.`
        );
      }

      if (deletedIds.length > 0) {
        notifyReviewsChanged([targetAppId]);
      }
      await Promise.all([loadOverview(), loadReviews({ page: 1 })]);
      onReviewsChanged?.(targetAppId);
    } catch (err: any) {
      setShowDeleteAllCategoryModal(false);
      setDeleteAllAckChecked(false);
      showBanner(
        false,
        err?.message || `Failed to delete reviews for ${targetAppName}.`
      );
    } finally {
      bulkBusyRef.current = false;
      setBulkBusy(false);
    }
  }

  async function handleAddManualName(e: React.FormEvent) {
    e.preventDefault();
    if (!manualName.trim()) return;
    try {
      await apiFetch("/api/admin/reviews/names", {
        method: "POST",
        body: JSON.stringify({ displayName: manualName.trim() }),
      });
      setManualName("");
      showBanner(true, "Reviewer name added.");
      loadNames();
      loadOverview();
    } catch (err: any) {
      showBanner(false, err?.message || "Could not add reviewer name.");
    }
  }

  async function handleGenerateNames() {
    try {
      const data = await apiFetch<any>("/api/admin/reviews/names/generate", {
        method: "POST",
        body: JSON.stringify({ count: batchNameCount }),
      });
      showBanner(true, `Generated ${(data.names || []).length} unique reviewer names.`);
      loadNames();
      loadOverview();
    } catch (err: any) {
      showBanner(false, err?.message || "Failed to generate names.");
    }
  }

  async function handleSaveNameEdit(id: string) {
    try {
      await apiFetch(`/api/admin/reviews/names/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ displayName: editingNameVal.trim() }),
      });
      setEditingNameId(null);
      showBanner(true, "Reviewer name updated.");
      loadNames();
    } catch (err: any) {
      showBanner(false, err?.message || "Could not update reviewer name.");
    }
  }

  async function handleDeleteName(id: string) {
    try {
      await apiFetch(`/api/admin/reviews/names/${encodeURIComponent(id)}`, { method: "DELETE" });
      showBanner(true, "Reviewer name removed.");
      loadNames();
      loadOverview();
    } catch (err: any) {
      showBanner(false, err?.message || "Delete failed.");
    }
  }

  async function handleStartBulk(e: React.FormEvent) {
    e.preventDefault();
    const targetAppIds = Object.keys(bulkAppIds).filter((id) => bulkAppIds[id]);
    if (targetAppIds.length === 0) {
      showBanner(false, "Select at least one application for bulk generation.");
      return;
    }
    setStartingBulk(true);
    try {
      const data = await apiFetch<any>("/api/admin/reviews/bulk-generate", {
        method: "POST",
        body: JSON.stringify({
          mode: "selected",
          appIds: targetAppIds,
          countPerApp: bulkPerApp,
          writingStyle: bulkStyle,
          language: bulkLanguage,
        }),
      });
      if (data.job) {
        setActiveBulkJob(data.job);
        showBanner(
          true,
          data.queued
            ? `Bulk job queued across ${targetAppIds.length} app(s). Tracking live progress below.`
            : `Bulk job finished (${data.job.status}): ${data.job.generatedCount} generated, ${data.job.failedCount} failed.`
        );
      }
      loadOverview();
    } catch (err: any) {
      showBanner(false, err?.message || "Bulk generation failed.");
    } finally {
      setStartingBulk(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const data = await apiFetch<any>("/api/admin/reviews/settings", {
        method: "POST",
        body: JSON.stringify(settings),
      });
      if (data.settings) setSettings(data.settings);
      showBanner(true, "Auto review system settings saved.");
    } catch (err: any) {
      showBanner(false, err?.message || "Failed to save settings.");
    } finally {
      setSavingSettings(false);
    }
  }

  const selectedIdsList = useMemo(
    () => Object.keys(selectedIds).filter((id) => selectedIds[id]),
    [selectedIds]
  );
  const selectedCount = selectedIdsList.length;
  const allVisibleSelected =
    reviews.length > 0 && reviews.every((r) => Boolean(selectedIds[r.id]));
  const totalPages = Math.max(1, Math.ceil(reviewsTotal / 20));
  const bulkSelectedCount = Object.values(bulkAppIds).filter(Boolean).length;

  function handleToggleSelectAllVisible() {
    if (reviews.length === 0 || bulkBusy) return;
    if (allVisibleSelected) {
      setSelectedIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const r of reviews) next[r.id] = true;
      setSelectedIds(next);
    }
  }

  return (
    <div
      ref={rootRef}
      id="auto-review-generator-workspace"
      className="bg-slate-50/70 dark:bg-slate-950/40 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200/70 dark:border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Sparkles className="h-4 w-4 text-violet-600 dark:text-violet-400" />
            <h4 className="text-sm font-black text-slate-900 dark:text-white tracking-tight">
              Auto Review Generator &amp; Review Management
            </h4>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60">
              {providerStatus?.activeProviderLabel || "Built-in Engine Ready (No API Key)"}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Generates short, natural everyday-English <span className="font-semibold">sample</span> review drafts without any API key or metadata summaries. Generated drafts stay in <span className="font-semibold">draft</span> status and are clearly labeled as <span className="font-semibold">Sample Review</span> — never presented as verified customer reviews.
          </p>
        </div>

        <div className="self-start sm:self-auto flex flex-wrap items-center gap-2">
          {canModerate && (
            <button
              type="button"
              id="btn-cleanup-robotic-reviews"
              disabled={cleaningRobotic}
              onClick={() => setShowCleanupRoboticModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer min-h-[40px] disabled:opacity-50"
            >
              {cleaningRobotic ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AlertCircle className="h-3.5 w-3.5" />}
              Clean Up Old Robotic Reviews
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              loadOverview();
              if (["management", "drafts", "editorial", "customer", "bulk-delete"].includes(section)) loadReviews();
              if (section === "names") loadNames();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer min-h-[40px]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingOverview ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {[
          { label: "Published", value: totals.totalPublished, cls: "text-emerald-600 dark:text-emerald-400" },
          { label: "System Ed.", value: Number(totals.totalSystemEditorial || 0), cls: "text-indigo-600 dark:text-indigo-400" },
          { label: "AI Editorial", value: totals.totalAiEditorial, cls: "text-violet-600 dark:text-violet-400" },
          { label: "Customer", value: totals.totalCustomer, cls: "text-sky-600 dark:text-sky-400" },
          { label: "Draft / Pending", value: totals.totalDrafts + totals.totalPending, cls: "text-amber-600 dark:text-amber-400" },
          { label: "Unique Names", value: totals.uniqueReviewerNames, cls: "text-slate-700 dark:text-slate-200" },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-xl px-3 py-2.5"
          >
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{kpi.label}</div>
            <div className={`text-lg font-black tabular-nums ${kpi.cls}`}>{kpi.value}</div>
          </div>
        ))}
      </div>

      {/* Status Banner */}
      {banner && (
        <div
          className={`flex items-start gap-2 p-3 rounded-xl border text-xs font-semibold ${
            banner.ok
              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
              : "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
          }`}
        >
          {banner.ok ? <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" /> : <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />}
          <span className="flex-1">{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="opacity-70 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Sub-navigation (scrollable on mobile) */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {SUB_TABS.filter((tab) => tab.id !== "bulk-delete" || canModerate).map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSection(tab.id);
                setSelectedIds({});
                setReviewsPage(1);
              }}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                active
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
              {tab.id === "drafts" && totals.totalDrafts > 0 && (
                <span className={`px-1.5 rounded-full text-[9px] font-black ${active ? "bg-white/25 text-white" : "bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300"}`}>
                  {totals.totalDrafts}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* SECTION 1: AUTO REVIEW GENERATOR */}
      {section === "generator" && (
        <div className="space-y-4">
          <form
            onSubmit={handleGenerateSingle}
            className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4"
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Mobile-First Search Application Picker */}
              <div className="space-y-2 lg:col-span-6">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[10px] font-bold uppercase text-slate-500">
                    Search Application
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const nextOpen = !appSearchOpen;
                      setAppSearchOpen(nextOpen);
                      if (nextOpen) searchAppsBackend(appSearchText);
                    }}
                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    {appSearchOpen ? "Hide List" : `Browse All (${apps.length})`}
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={appSearchText}
                      onFocus={() => setAppSearchOpen(true)}
                      onChange={(e) => {
                        setAppSearchText(e.target.value);
                        setAppSearchOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          setAppSearchOpen(true);
                          searchAppsBackend(appSearchText);
                        }
                      }}
                      placeholder="Search by app name, category, or keyword..."
                      className="w-full min-h-[42px] pl-9 pr-9 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    {appSearchText && (
                      <button
                        type="button"
                        onClick={() => {
                          setAppSearchText("");
                          searchAppsBackend("");
                        }}
                        aria-label="Clear app search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAppSearchOpen(true);
                        searchAppsBackend(appSearchText);
                      }}
                      className="flex-1 sm:flex-none min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                    >
                      {appSearching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                      Search
                    </button>
                    {(appSearchText || appSearchOpen) && (
                      <button
                        type="button"
                        onClick={() => {
                          setAppSearchText("");
                          setAppSearchOpen(false);
                        }}
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                {/* Selected Application Card */}
                {selectedAppMeta && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/60">
                    <div className="min-w-0">
                      <div className="text-xs font-black text-indigo-900 dark:text-indigo-100 truncate">
                        Selected: {selectedAppMeta.name}
                      </div>
                      <div className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80 truncate">
                        {selectedAppMeta.category}
                        {selectedAppMeta.version ? ` · v${selectedAppMeta.version}` : ""}
                        {selectedAppMeta.apkFileSize ? ` · ${selectedAppMeta.apkFileSize}` : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAppSearchOpen(true);
                        searchAppsBackend(appSearchText);
                      }}
                      className="shrink-0 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 cursor-pointer"
                    >
                      Change
                    </button>
                  </div>
                )}

                {/* Search Results / Live Suggestions */}
                {appSearchOpen && (
                  <div className="border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 shadow-lg max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {appSearching ? (
                      <div className="p-4 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Searching database...
                      </div>
                    ) : appSearchResults.length === 0 && appSearchSearched ? (
                      <div className="p-4 text-center text-xs text-slate-500">
                        No applications matched &ldquo;{appSearchText}&rdquo;. Try a different name or category.
                      </div>
                    ) : (
                      <>
                        <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-50 dark:bg-slate-900">
                          {appSearchResults.length} match{appSearchResults.length === 1 ? "" : "es"}
                          {appSearchTotalInStore > 0 ? ` of ${appSearchTotalInStore} apps` : ""}
                        </div>
                        {appSearchResults.map((item) => {
                          const isSelected = genAppId === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                setGenAppId(item.id);
                                setSelectedAppMeta(item);
                                setAppSearchOpen(false);
                              }}
                              className={`w-full text-left px-3.5 py-3 flex items-center justify-between gap-2 transition-colors cursor-pointer min-h-[44px] ${
                                isSelected
                                  ? "bg-indigo-50 dark:bg-indigo-950/40"
                                  : "hover:bg-slate-50 dark:hover:bg-slate-900"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                  {item.name}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {item.category}
                                  {item.version ? ` · v${item.version}` : ""}
                                </div>
                              </div>
                              {isSelected && (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                              )}
                            </button>
                          );
                        })}
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1.5 lg:col-span-3">
                <label className="text-[10px] font-bold uppercase text-slate-500">Writing Style</label>
                <select
                  value={genStyle}
                  onChange={(e) => setGenStyle(e.target.value as ReviewWritingStyle)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                >
                  {REVIEW_WRITING_STYLES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 lg:col-span-3">
                <label className="text-[10px] font-bold uppercase text-slate-500">Language</label>
                <select
                  value={genLanguage}
                  onChange={(e) => setGenLanguage(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                >
                  {REVIEW_LANGUAGES.map((l) => (
                    <option key={l} value={l}>{l}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold uppercase text-slate-500">Number of Drafts</label>
                <div className="flex flex-wrap gap-1.5">
                  {REVIEW_PRESET_COUNTS.map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => {
                        setGenCount(cnt);
                        setGenCustomCount("");
                      }}
                      className={`min-h-[40px] min-w-[44px] px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        !genCustomCount && genCount === cnt
                          ? "bg-violet-600 text-white border-violet-600"
                          : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={settings.maxDraftsPerAppRequest || 100}
                    placeholder="Custom"
                    value={genCustomCount}
                    onChange={(e) => setGenCustomCount(e.target.value)}
                    className="w-24 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3 flex-wrap justify-between md:justify-end">
                <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <span className="text-[10px] font-bold uppercase text-slate-500">Stars:</span>
                  <select
                    value={genMinRating}
                    onChange={(e) => setGenMinRating(Math.min(Number(e.target.value), genMaxRating))}
                    className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                  >
                    {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}★</option>)}
                  </select>
                  <span>to</span>
                  <select
                    value={genMaxRating}
                    onChange={(e) => setGenMaxRating(Math.max(Number(e.target.value), genMinRating))}
                    className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                  >
                    {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}★</option>)}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={generating || !genAppId}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold shadow-sm transition-all disabled:opacity-50 cursor-pointer"
                >
                  {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  {generating ? `Generating ${effectiveGenCount}...` : `Generate ${effectiveGenCount} Draft${effectiveGenCount === 1 ? "" : "s"}`}
                </button>
              </div>
            </div>

            {generating && (
              <div className="space-y-1.5 pt-1">
                <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full w-2/3 bg-violet-600 animate-pulse rounded-full" />
                </div>
                <p className="text-[11px] font-semibold text-violet-700 dark:text-violet-300">
                  {genProgressNote || "Saving unique editorial drafts to database..."}
                </p>
              </div>
            )}
          </form>

          {latestGenerated.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h5 className="text-xs font-black uppercase tracking-wider text-slate-500">
                  Generated Drafts ({latestGenerated.length})
                </h5>
                <button
                  type="button"
                  onClick={() => setSection("drafts")}
                  className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Open Draft Queue →
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {latestGenerated.map((rev) => (
                  <ReviewCard
                    key={rev.id}
                    rev={rev}
                    appName={appNameMap.get(rev.appId.toLowerCase()) || rev.appId}
                    canModerate={canModerate}
                    regenerating={regeneratingId === rev.id}
                    regeneratingName={regeneratingNameId === rev.id}
                    deleting={deletingId === rev.id}
                    confirmDelete={confirmDeleteId === rev.id}
                    onEdit={() => startEdit(rev)}
                    onRegenerate={() => handleRegenerateReview(rev)}
                    onRegenerateName={() => handleRegenerateReviewerName(rev)}
                    onStatus={(s) => handleQuickStatus(rev, s)}
                    onAskDelete={() => setConfirmDeleteId(rev.id)}
                    onCancelDelete={() => setConfirmDeleteId(null)}
                    onConfirmDelete={() => handleDeleteReview(rev)}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTIONS 2, 2b, 3, 4, 5: REVIEW LISTS & BULK DELETE BY APP CATEGORY */}
      {["management", "bulk-delete", "drafts", "editorial", "customer"].includes(section) && (
        <div className="space-y-4">
          {/* App Category Selector Panel (dynamically loaded from database apps + live review counts) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  {section === "bulk-delete" ? (
                    <Trash2 className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                  ) : (
                    <Layers className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  )}
                  <h5 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                    {section === "bulk-delete" ? "Bulk Delete by App Category" : "Filter by App Category"}
                  </h5>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Choose an app to view, select, or delete only its reviews without affecting any other app.
                </p>
              </div>
              {canModerate && filterAppId !== "all" && (selectedCategoryInfo?.total || reviewsTotal) > 0 && (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => {
                    setDeleteAllAckChecked(false);
                    setShowDeleteAllCategoryModal(true);
                  }}
                  id="delete-all-in-category-btn"
                  className="self-start sm:self-auto shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white dark:hover:bg-rose-600 dark:hover:text-white text-xs font-bold transition-colors disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete All Reviews in This Category ({selectedCategoryInfo?.total || reviewsTotal})
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => {
                  setFilterAppId("all");
                  setSelectedIds({});
                  setReviewsPage(1);
                }}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer disabled:opacity-50 ${
                  filterAppId === "all"
                    ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                    : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400"
                }`}
              >
                All Apps <span className="opacity-80 tabular-nums">({totalAllAppsReviews})</span>
              </button>
              {appCategoriesWithCounts.map((item) => {
                const isActive = filterAppId.toLowerCase() === item.id.toLowerCase();
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => {
                      setFilterAppId(item.id);
                      setSelectedIds({});
                      setReviewsPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all cursor-pointer disabled:opacity-50 ${
                      isActive
                        ? section === "bulk-delete"
                          ? "bg-rose-600 text-white border-rose-600 shadow-xs"
                          : "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                        : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400"
                    }`}
                  >
                    {item.name} <span className="opacity-80 tabular-nums">({item.total})</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Filters & Backend Search */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <div className="relative sm:col-span-2">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      setReviewsPage(1);
                      loadReviews({ page: 1 });
                    }
                  }}
                  placeholder="Search app, reviewer, comment, or ID..."
                  className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <select
                value={filterAppId}
                onChange={(e) => {
                  setFilterAppId(e.target.value);
                  setSelectedIds({});
                  setReviewsPage(1);
                }}
                aria-label="Filter reviews by app category"
                id="auto-reviews-app-category-select"
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
              >
                <option value="all">All Apps ({totalAllAppsReviews})</option>
                {appCategoriesWithCounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.total})</option>
                ))}
              </select>

              <select
                value={filterRating}
                onChange={(e) => { setFilterRating(e.target.value); setReviewsPage(1); }}
                className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
              >
                <option value="all">All Ratings</option>
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={String(n)}>{n} Star{n === 1 ? "" : "s"}</option>
                ))}
              </select>

              {(section === "management" || section === "bulk-delete" || section === "customer") && (
                <select
                  value={filterStatus}
                  onChange={(e) => { setFilterStatus(e.target.value); setReviewsPage(1); }}
                  className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                >
                  <option value="all">All Statuses</option>
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                  <option value="pending">Pending</option>
                  <option value="rejected">Rejected</option>
                </select>
              )}

              {(section === "management" || section === "bulk-delete") && (
                <select
                  value={filterType}
                  onChange={(e) => { setFilterType(e.target.value); setReviewsPage(1); }}
                  className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                >
                  <option value="all">All Types</option>
                  <option value="system_editorial">Sample Review</option>
                  <option value="ai_editorial">AI Sample Review</option>
                  <option value="editorial">Official Editorial</option>
                  <option value="customer">Customer</option>
                </select>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="relative sm:w-44">
                <Calendar className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={filterDate}
                  onChange={(e) => { setFilterDate(e.target.value); setReviewsPage(1); }}
                  aria-label="Filter by review date"
                  className="w-full min-h-[40px] pl-8 pr-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="min-h-[40px] sm:w-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
              >
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
                <option value="highest">Highest Rating</option>
                <option value="lowest">Lowest Rating</option>
                <option value="helpful">Most Helpful</option>
              </select>

              <div className="flex gap-2 sm:ml-auto">
                <button
                  type="button"
                  onClick={() => { setReviewsPage(1); loadReviews({ page: 1 }); }}
                  className="flex-1 sm:flex-none min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 cursor-pointer"
                >
                  <Search className="h-3.5 w-3.5" /> Search
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setFilterAppId("all");
                    setFilterStatus("all");
                    setFilterType("all");
                    setFilterRating("all");
                    setFilterDate("");
                    setSortBy("newest");
                    setReviewsPage(1);
                    loadReviews({ page: 1, reset: true });
                  }}
                  className="flex-1 sm:flex-none min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Reset
                </button>
              </div>
            </div>
          </div>

          {/* Selection & Bulk Delete Toolbar */}
          {canModerate && reviews.length > 0 && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs transition-colors ${
                selectedCount > 0
                  ? "bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800"
                  : "bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800"
              }`}
            >
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={handleToggleSelectAllVisible}
                  className="inline-flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 disabled:opacity-50 cursor-pointer min-h-[32px]"
                  id="auto-reviews-select-all-btn"
                >
                  {allVisibleSelected ? (
                    <CheckSquare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  ) : (
                    <Square className="h-4 w-4 text-slate-400" />
                  )}
                  <span>{allVisibleSelected ? "Deselect All" : `Select All (${reviews.length})`}</span>
                </button>
                {selectedCount > 0 && (
                  <>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[11px] font-black">
                      {selectedCount} selected
                    </span>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => setSelectedIds({})}
                      className="text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer disabled:opacity-50"
                    >
                      Clear
                    </button>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {selectedCount > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => handleBulkAction("publish")}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-50 cursor-pointer"
                    >
                      Publish
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => handleBulkAction("draft")}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold disabled:opacity-50 cursor-pointer"
                    >
                      Move to Draft
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => handleBulkAction("reject")}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-600 hover:bg-slate-700 text-white font-bold disabled:opacity-50 cursor-pointer"
                    >
                      Reject
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={selectedCount === 0 || bulkBusy}
                  onClick={() => handleBulkAction("delete")}
                  id="auto-reviews-bulk-delete-btn"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  {bulkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                  Bulk Delete{selectedCount > 0 ? ` (${selectedCount})` : ""}
                </button>
              </div>
            </div>
          )}

          {loadingReviews ? (
            <div className="py-12 text-center text-xs text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin mx-auto mb-2" />
              Loading reviews...
            </div>
          ) : reviews.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
              No reviews match the current filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {reviews.map((rev) => (
                <ReviewCard
                  key={rev.id}
                  rev={rev}
                  appName={appNameMap.get(rev.appId.toLowerCase()) || rev.appId}
                  canModerate={canModerate}
                  selected={Boolean(selectedIds[rev.id])}
                  onToggleSelect={() => setSelectedIds((p) => ({ ...p, [rev.id]: !p[rev.id] }))}
                  regenerating={regeneratingId === rev.id}
                  regeneratingName={regeneratingNameId === rev.id}
                  deleting={deletingId === rev.id}
                  confirmDelete={confirmDeleteId === rev.id}
                  onEdit={() => startEdit(rev)}
                  onRegenerate={() => handleRegenerateReview(rev)}
                  onRegenerateName={() => handleRegenerateReviewerName(rev)}
                  onStatus={(s) => handleQuickStatus(rev, s)}
                  onAskDelete={() => setConfirmDeleteId(rev.id)}
                  onCancelDelete={() => setConfirmDeleteId(null)}
                  onConfirmDelete={() => handleDeleteReview(rev)}
                />
              ))}
            </div>
          )}

          {/* Pagination */}
          {reviewsTotal > 20 && (
            <div className="flex items-center justify-between text-xs text-slate-500 pt-2">
              <span>Showing page {reviewsPage} of {totalPages} ({reviewsTotal} total)</span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={reviewsPage <= 1}
                  onClick={() => setReviewsPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={reviewsPage >= totalPages}
                  onClick={() => setReviewsPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 6: REVIEWER NAME MANAGEMENT */}
      {section === "names" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            <form onSubmit={handleAddManualName} className="flex gap-2">
              <input
                type="text"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder="Add unique reviewer name..."
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
              <button type="submit" className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer">
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </form>
            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                max={100}
                value={batchNameCount}
                onChange={(e) => setBatchNameCount(Math.max(1, Math.min(100, Number(e.target.value) || 10)))}
                className="w-20 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={handleGenerateNames}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-violet-600 text-white text-xs font-bold cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" /> Auto-Generate Unique Names
              </button>
            </div>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={namesSearch}
              onChange={(e) => setNamesSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && loadNames()}
              placeholder="Search registry..."
              className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
            />
            <button type="button" onClick={loadNames} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold cursor-pointer">
              Search
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 text-[11px] font-bold text-slate-500">
              {namesTotal} unique registered display names
            </div>
            {loadingNames ? (
              <div className="p-8 text-center text-xs text-slate-400">Loading names...</div>
            ) : namesList.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">No reviewer names registered yet.</div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
                {namesList.map((n) => (
                  <div key={n.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
                    {editingNameId === n.id ? (
                      <div className="flex items-center gap-2 flex-1">
                        <input
                          value={editingNameVal}
                          onChange={(e) => setEditingNameVal(e.target.value)}
                          className="flex-1 rounded-lg border border-indigo-400 px-2 py-1 text-xs bg-white dark:bg-slate-950"
                        />
                        <button type="button" onClick={() => handleSaveNameEdit(n.id)} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">Save</button>
                        <button type="button" onClick={() => setEditingNameId(null)} className="px-2 py-1 text-slate-500 cursor-pointer">Cancel</button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-bold text-slate-900 dark:text-white truncate">{n.displayName}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 uppercase">{n.source}</span>
                        </div>
                        {canModerate && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => { setEditingNameId(n.id); setEditingNameVal(n.displayName); }}
                              className="p-1.5 text-slate-400 hover:text-indigo-600 cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteName(n.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 7: BULK GENERATION */}
      {section === "bulk" && (
        <form onSubmit={handleStartBulk} className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Select Applications ({bulkSelectedCount} / {apps.length} selected)
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    apps.forEach((a) => { next[a.id] = true; });
                    setBulkAppIds(next);
                  }}
                  className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => setBulkAppIds({})}
                  className="text-[11px] font-bold text-slate-500 hover:underline cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-1">
              {apps.map((a) => {
                const checked = Boolean(bulkAppIds[a.id]);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setBulkAppIds((p) => ({ ...p, [a.id]: !p[a.id] }))}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left text-xs transition-all cursor-pointer ${
                      checked
                        ? "bg-indigo-50 dark:bg-indigo-950/40 border-indigo-400 text-indigo-800 dark:text-indigo-200 font-bold"
                        : "bg-slate-50/70 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {checked ? <CheckSquare className="h-3.5 w-3.5 shrink-0 text-indigo-600" /> : <Square className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                    <span className="truncate">{a.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-slate-500">Drafts per App</label>
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={bulkPerApp}
                  onChange={(e) => setBulkPerApp(Math.max(1, Math.min(25, Number(e.target.value) || 3)))}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-slate-500">Writing Style</label>
                <select
                  value={bulkStyle}
                  onChange={(e) => setBulkStyle(e.target.value as ReviewWritingStyle)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  {REVIEW_WRITING_STYLES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-slate-500">Language</label>
                <select
                  value={bulkLanguage}
                  onChange={(e) => setBulkLanguage(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  {REVIEW_LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-slate-500">
                Total target drafts: <strong className="text-slate-900 dark:text-white">{bulkSelectedCount * bulkPerApp}</strong>
              </span>
              <button
                type="submit"
                disabled={startingBulk || bulkSelectedCount === 0}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {startingBulk ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {startingBulk ? "Processing Bulk Job..." : "Start Bulk Generation"}
              </button>
            </div>
          </div>

          {activeBulkJob && (
            <div className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-900 dark:text-white">Job {activeBulkJob.id}</span>
                <span className="uppercase font-black text-[10px] px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300">
                  {activeBulkJob.status}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 transition-all"
                  style={{
                    width: `${activeBulkJob.appsTotal > 0 ? Math.min(100, Math.round((activeBulkJob.appsProcessed / activeBulkJob.appsTotal) * 100)) : 0}%`,
                  }}
                />
              </div>
              <div className="flex flex-wrap gap-4 text-[11px] text-slate-600 dark:text-slate-300">
                <span>Apps: <strong>{activeBulkJob.appsProcessed}/{activeBulkJob.appsTotal}</strong></span>
                <span>Generated: <strong className="text-emerald-600">{activeBulkJob.generatedCount}</strong></span>
                <span>Failed: <strong className="text-rose-600">{activeBulkJob.failedCount}</strong></span>
              </div>
              {activeBulkJob.errorSummary && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400">{activeBulkJob.errorSummary}</p>
              )}
            </div>
          )}
        </form>
      )}

      {/* SECTION 8: REVIEW ANALYTICS */}
      {section === "analytics" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[680px]">
            <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Application</th>
                <th className="px-3 py-3 text-right">Published</th>
                <th className="px-3 py-3 text-right">System Ed.</th>
                <th className="px-3 py-3 text-right">AI Editorial</th>
                <th className="px-3 py-3 text-right">Official Ed.</th>
                <th className="px-3 py-3 text-right">Customer</th>
                <th className="px-3 py-3 text-right">Draft/Pend.</th>
                <th className="px-3 py-3 text-right">Rejected</th>
                <th className="px-4 py-3 text-right">Avg Rating</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {perAppStats.map((s) => (
                <tr key={s.appId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                  <td className="px-4 py-2.5 font-bold text-slate-900 dark:text-white">
                    {s.appName || appNameMap.get(s.appId.toLowerCase()) || s.appId}
                  </td>
                  <td className="px-3 py-2.5 text-right font-bold text-emerald-600 tabular-nums">{s.totalPublished}</td>
                  <td className="px-3 py-2.5 text-right text-indigo-600 tabular-nums">{Number(s.totalSystemEditorial || 0)}</td>
                  <td className="px-3 py-2.5 text-right text-violet-600 tabular-nums">{s.totalAiEditorial}</td>
                  <td className="px-3 py-2.5 text-right text-amber-600 tabular-nums">{s.totalOfficialEditorial}</td>
                  <td className="px-3 py-2.5 text-right text-sky-600 tabular-nums">{s.totalCustomer}</td>
                  <td className="px-3 py-2.5 text-right text-slate-500 tabular-nums">{s.totalDrafts + s.totalPending}</td>
                  <td className="px-3 py-2.5 text-right text-rose-500 tabular-nums">{s.totalRejected}</td>
                  <td className="px-4 py-2.5 text-right font-bold tabular-nums">{s.totalPublished > 0 ? s.averageRating.toFixed(1) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* SECTION 9: GENERATION HISTORY */}
      {section === "history" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-x-auto">
          {jobs.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">No generation jobs recorded yet.</div>
          ) : (
            <table className="w-full text-left text-xs min-w-[680px]">
              <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Job</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3">Style / Lang</th>
                  <th className="px-3 py-3">Progress</th>
                  <th className="px-3 py-3">Provider</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {jobs.map((j) => (
                  <tr key={j.id}>
                    <td className="px-4 py-2.5 font-mono text-[11px]">{j.id}</td>
                    <td className="px-3 py-2.5 uppercase text-[10px] font-bold">{j.jobType}</td>
                    <td className="px-3 py-2.5">{j.writingStyle} · {j.language}</td>
                    <td className="px-3 py-2.5 tabular-nums">
                      {j.generatedCount} ok / {j.failedCount} fail ({j.appsProcessed}/{j.appsTotal} apps)
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-slate-500">{j.provider || "—"}</td>
                    <td className="px-3 py-2.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        j.status === "completed" ? "bg-emerald-100 text-emerald-700"
                        : j.status === "failed" ? "bg-rose-100 text-rose-700"
                        : "bg-amber-100 text-amber-700"
                      }`}>
                        {j.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-[11px] text-slate-500">{new Date(j.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* SECTION 10: SYSTEM SETTINGS (no API key fields) */}
      {section === "settings" && (
        <div className="space-y-4">
          {providerStatus && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 space-y-2">
              <div className="text-xs font-black uppercase tracking-wider text-slate-500">Server Integration Readiness</div>
              <div className="flex flex-wrap gap-2 text-[11px]">
                <span className="px-2.5 py-1 rounded-lg font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                  Built-in Engine: Ready (Default)
                </span>
                <span className={`px-2.5 py-1 rounded-lg font-bold ${providerStatus.workersAiConfigured ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-slate-100 text-slate-500 dark:bg-slate-800"}`}>
                  Workers AI: {providerStatus.workersAiConfigured ? "Bound (Optional)" : "Optional"}
                </span>
                <span className={`px-2.5 py-1 rounded-lg font-bold ${providerStatus.geminiConfigured ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-slate-100 text-slate-500 dark:bg-slate-800"}`}>
                  Gemini API: {providerStatus.geminiConfigured ? "Ready (Optional)" : "Optional"}
                </span>
                <span className={`px-2.5 py-1 rounded-lg font-bold ${providerStatus.queueConfigured ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-slate-100 text-slate-500 dark:bg-slate-800"}`}>
                  Review Queue: {providerStatus.queueConfigured ? "Bound" : "Inline Fallback"}
                </span>
                <span className={`px-2.5 py-1 rounded-lg font-bold ${providerStatus.turnstileConfigured ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-slate-100 text-slate-500 dark:bg-slate-800"}`}>
                  Turnstile: {providerStatus.turnstileConfigured ? "Configured" : "Optional"}
                </span>
              </div>
              {providerStatus.missingNotes.length > 0 && (
                <ul className="text-[11px] text-slate-500 space-y-0.5 pt-1">
                  {providerStatus.missingNotes.map((n, i) => <li key={i}>• {n}</li>)}
                </ul>
              )}
            </div>
          )}

          <form
            onSubmit={handleSaveSettings}
            className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-4"
          >
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-500">Default Writing Style</label>
              <select
                value={settings.defaultWritingStyle}
                onChange={(e) => setSettings((s) => ({ ...s, defaultWritingStyle: e.target.value as ReviewWritingStyle }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
              >
                {REVIEW_WRITING_STYLES.map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-500">Default Language</label>
              <select
                value={settings.defaultLanguage}
                onChange={(e) => setSettings((s) => ({ ...s, defaultLanguage: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
              >
                {REVIEW_LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-500">Max Drafts per Request</label>
              <input
                type="number"
                min={1}
                max={200}
                value={settings.maxDraftsPerAppRequest}
                onChange={(e) => setSettings((s) => ({ ...s, maxDraftsPerAppRequest: Number(e.target.value) || 100 }))}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-500">Rate Limit (Requests / Min)</label>
              <input
                type="number"
                min={1}
                max={120}
                value={settings.rateLimitPerMinute}
                onChange={(e) => setSettings((s) => ({ ...s, rateLimitPerMinute: Number(e.target.value) || 30 }))}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-500">Draft Generation Engine</label>
              <select
                value={settings.preferredProvider || "local"}
                onChange={(e) => setSettings((s) => ({ ...s, preferredProvider: e.target.value as AutoReviewSettings["preferredProvider"] }))}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <option value="local">Built-in Local Engine (Default — No API Key)</option>
                <option value="workers_ai">Cloudflare Workers AI (Optional, Local Fallback)</option>
                <option value="gemini">Gemini API (Optional, Local Fallback)</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-500">Editorial Disclosure Label</label>
              <input
                type="text"
                value={settings.aiDisclosureLabel}
                onChange={(e) => setSettings((s) => ({ ...s, aiDisclosureLabel: e.target.value }))}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </div>
            <label className="sm:col-span-2 flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={settings.turnstileEnabledForPublic}
                onChange={(e) => setSettings((s) => ({ ...s, turnstileEnabledForPublic: e.target.checked }))}
                className="rounded border-slate-300 text-indigo-600 h-4 w-4"
              />
              Require Cloudflare Turnstile token on public customer review submissions (when secret key is configured)
            </label>
            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={savingSettings || !canManageSettings}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                {savingSettings ? "Saving..." : "Save Settings"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT MODAL */}
      {editingReview && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h5 className="text-sm font-black text-slate-900 dark:text-white">Edit Review</h5>
              <button type="button" onClick={() => setEditingReview(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-slate-500">Reviewer Name</label>
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold uppercase text-slate-500">Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as any)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  <option value="draft">Draft</option>
                  <option value="pending">Pending</option>
                  <option value="published">Published</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-500">Rating</label>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setEditRating(s)}
                    className={`text-lg cursor-pointer ${s <= editRating ? "text-amber-500" : "text-slate-300"}`}
                  >
                    ★
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-slate-500">Review Comment</label>
              <textarea
                rows={4}
                value={editComment}
                onChange={(e) => setEditComment(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingReview(null)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500 cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={savingEdit} className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold disabled:opacity-50 cursor-pointer">
                {savingEdit ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        </div>
      )}
      {/* BULK DELETE CONFIRMATION MODAL */}
      {showBulkDeleteConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-delete-reviews-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400">
                  <Trash2 className="h-5 w-5" />
                </div>
                <div>
                  <h5 id="bulk-delete-reviews-title" className="text-sm font-black text-slate-900 dark:text-white">
                    Confirm Bulk Delete
                  </h5>
                  <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                    {selectedCount} review{selectedCount === 1 ? "" : "s"} selected for permanent deletion
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setShowBulkDeleteConfirm(false)}
                className="text-slate-400 hover:text-slate-600 disabled:opacity-40 cursor-pointer"
                aria-label="Close confirmation dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Are you sure you want to permanently delete{" "}
              <strong className="text-slate-900 dark:text-white">{selectedCount}</strong>{" "}
              review{selectedCount === 1 ? "" : "s"} from{" "}
              <strong className="text-slate-900 dark:text-white">
                {selectedCategoryInfo ? selectedCategoryInfo.name : "All Apps"}
              </strong>
              ? This action cannot be undone and immediately updates the public Tonygists App Store.
            </p>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setShowBulkDeleteConfirm(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={handleConfirmBulkDelete}
                id="confirm-bulk-delete-reviews-btn"
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {bulkBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {bulkBusy ? "Deleting..." : `Delete ${selectedCount} Review${selectedCount === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE ALL REVIEWS IN THIS CATEGORY CONFIRMATION MODAL */}
      {showDeleteAllCategoryModal && selectedCategoryInfo && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-all-category-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-800 p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400">
                  <AlertCircle className="h-5 w-5" />
                </div>
                <div>
                  <h5 id="delete-all-category-title" className="text-sm font-black text-slate-900 dark:text-white">
                    Delete All Reviews in This Category
                  </h5>
                  <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                    {selectedCategoryInfo.name} · {selectedCategoryInfo.total || reviewsTotal} review{(selectedCategoryInfo.total || reviewsTotal) === 1 ? "" : "s"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => {
                  setShowDeleteAllCategoryModal(false);
                  setDeleteAllAckChecked(false);
                }}
                className="text-slate-400 hover:text-slate-600 disabled:opacity-40 cursor-pointer"
                aria-label="Close confirmation dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Are you sure you want to permanently delete all{" "}
              <strong className="text-slate-900 dark:text-white">{selectedCategoryInfo.total || reviewsTotal}</strong>{" "}
              review{(selectedCategoryInfo.total || reviewsTotal) === 1 ? "" : "s"} from{" "}
              <strong className="text-slate-900 dark:text-white">{selectedCategoryInfo.name}</strong>?
              Reviews belonging to other apps will <strong className="text-slate-900 dark:text-white">not</strong> be affected.
            </p>

            <label className="flex items-start gap-2 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-800/60 p-3 text-[11px] text-rose-800 dark:text-rose-200 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={deleteAllAckChecked}
                disabled={bulkBusy}
                onChange={(e) => setDeleteAllAckChecked(e.target.checked)}
                className="mt-0.5 rounded border-rose-400 text-rose-600 h-4 w-4"
              />
              <span>
                I understand this will permanently delete every review for {selectedCategoryInfo.name} and record an audit log.
              </span>
            </label>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => {
                  setShowDeleteAllCategoryModal(false);
                  setDeleteAllAckChecked(false);
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkBusy || !deleteAllAckChecked}
                onClick={handleConfirmDeleteAllInCategory}
                id="confirm-delete-all-category-btn"
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                {bulkBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {bulkBusy ? "Deleting..." : `Delete All ${selectedCategoryInfo.name} Reviews`}
              </button>
            </div>
          </div>
        </div>
      )}
      {showCleanupRoboticModal && (
        <div
          className="fixed inset-0 z-[9999] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cleanup-robotic-title"
          id="cleanup-robotic-modal"
        >
          <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/70 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="h-9 w-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <AlertCircle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h5 id="cleanup-robotic-title" className="text-sm font-black text-slate-900 dark:text-white">
                  Remove Old Robotic Reviews from Public Pages?
                </h5>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  This scans every app in the store and moves published metadata-based or robotic write-ups out of public display into <span className="font-bold">Draft</span> so you can review or delete them.
                </p>
                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  Genuine customer reviews remain 100% untouched.
                </p>
              </div>
            </div>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={cleaningRobotic}
                onClick={() => setShowCleanupRoboticModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                id="confirm-cleanup-robotic-btn"
                disabled={cleaningRobotic}
                onClick={async () => {
                  if (cleaningRobotic) return;
                  setCleaningRobotic(true);
                  try {
                    const data = await apiFetch<any>("/api/admin/reviews/cleanup-robotic", {
                      method: "POST",
                      body: JSON.stringify({ appId: "all" }),
                    });
                    try { localStorage.removeItem("admin_reviews_cache"); } catch {}
                    setShowCleanupRoboticModal(false);
                    showBanner(true, data.message || "Robotic review cleanup completed.");
                    notifyReviewsChanged(Array.isArray(data.affectedAppIds) ? data.affectedAppIds : []);
                    onAppModified?.();
                    loadOverview();
                    loadReviews();
                  } catch (err: any) {
                    showBanner(false, err?.message || "Failed to clean up robotic reviews.");
                  } finally {
                    setCleaningRobotic(false);
                  }
                }}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {cleaningRobotic && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {cleaningRobotic ? "Cleaning..." : "Move Robotic Reviews to Draft"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface ReviewCardProps {
  rev: Review;
  appName: string;
  canModerate: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
  regenerating: boolean;
  regeneratingName: boolean;
  deleting?: boolean;
  confirmDelete: boolean;
  onEdit: () => void;
  onRegenerate: () => void;
  onRegenerateName: () => void;
  onStatus: (status: "published" | "draft" | "rejected") => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
}

function ReviewCard({
  rev,
  appName,
  canModerate,
  selected,
  onToggleSelect,
  regenerating,
  regeneratingName,
  deleting,
  confirmDelete,
  onEdit,
  onRegenerate,
  onRegenerateName,
  onStatus,
  onAskDelete,
  onCancelDelete,
  onConfirmDelete,
}: ReviewCardProps) {
  const isSystemEd = rev.reviewType === "system_editorial" && !rev.aiGenerated;
  const isAi = !isSystemEd && Boolean(rev.aiGenerated || rev.reviewType === "ai_editorial");
  const isEd = !isSystemEd && !isAi && Boolean(rev.isEditorial || rev.reviewType === "editorial");
  const isGenerated = isSystemEd || isAi;
  const status = rev.status || "published";

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 flex flex-col justify-between gap-3">
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            {onToggleSelect && canModerate && (
              <button type="button" onClick={onToggleSelect} className="mt-0.5 text-slate-400 hover:text-indigo-600 cursor-pointer">
                {selected ? <CheckSquare className="h-4 w-4 text-indigo-600" /> : <Square className="h-4 w-4" />}
              </button>
            )}
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{rev.reviewerName || rev.userName}</div>
              <div className="text-[10px] text-slate-400 truncate">{appName}</div>
            </div>
          </div>
          <span className={`shrink-0 text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
            status === "published" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
            : status === "rejected" ? "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
            : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
          }`}>
            {status}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-amber-500">{"★".repeat(Math.round(rev.rating || 4))}{"☆".repeat(5 - Math.round(rev.rating || 4))}</span>
          {isSystemEd ? (
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/60">
              Sample Review
            </span>
          ) : isAi ? (
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 border border-violet-200/60 dark:border-violet-800/60">
              Sample Review (AI)
            </span>
          ) : isEd ? (
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300">
              Official Editorial
            </span>
          ) : (
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300">
              Customer
            </span>
          )}
          {rev.isRoboticLegacy && (
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/60">
              Legacy Robotic Text
            </span>
          )}
          {rev.writingStyle && <span className="text-[9px] text-slate-400">{rev.writingStyle}</span>}
          {rev.language && rev.language !== "English" && <span className="text-[9px] text-slate-400">· {rev.language}</span>}
        </div>

        <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">{rev.comment}</p>
      </div>

      {canModerate && (
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-[10px] font-bold">
          {status !== "published" && (
            <button type="button" onClick={() => onStatus("published")} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white cursor-pointer">
              <CheckCircle2 className="h-3 w-3" /> Publish
            </button>
          )}
          {status !== "rejected" && (
            <button type="button" onClick={() => onStatus("rejected")} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer">
              <XCircle className="h-3 w-3" /> Reject
            </button>
          )}
          <button type="button" onClick={onEdit} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer">
            <Edit3 className="h-3 w-3" /> Edit
          </button>
          {isGenerated && (
            <>
              <button type="button" disabled={regenerating} onClick={onRegenerate} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 disabled:opacity-50 cursor-pointer">
                {regenerating ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />} Retry
              </button>
              <button type="button" disabled={regeneratingName} onClick={onRegenerateName} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 disabled:opacity-50 cursor-pointer" title="Assign a new unique display name">
                {regeneratingName ? <Loader2 className="h-3 w-3 animate-spin" /> : <UserPlus className="h-3 w-3" />} New Name
              </button>
            </>
          )}
          {confirmDelete ? (
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                disabled={deleting}
                onClick={onConfirmDelete}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 text-white disabled:opacity-50 cursor-pointer"
              >
                {deleting && <Loader2 className="h-3 w-3 animate-spin" />}
                {deleting ? "Deleting..." : "Confirm"}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={onCancelDelete}
                className="px-2 py-1.5 text-slate-500 disabled:opacity-50 cursor-pointer"
              >
                No
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={deleting}
              onClick={onAskDelete}
              className="ml-auto p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg disabled:opacity-50 cursor-pointer"
              title="Delete"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
