import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CopyPlus,
  Edit2,
  Eye,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Monitor,
  Palette,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Sparkles,
  Star,
  Tablet,
  Trash2,
  Upload,
  X,
  AlertCircle,
  Code2,
} from "lucide-react";
import type {
  CountdownCategory,
  CountdownEvent,
  CountdownGradientPreset,
  CountdownThemeMode,
  UserProfile,
} from "../types";
import { getClientAuthHeaders } from "../firebase";
import { hasUserPermission, isProtectedOwnerEmail } from "../lib/permissions";
import {
  CATEGORY_DEFAULT_PRESETS,
  COUNTDOWN_CATEGORIES,
  COUNTDOWN_GRADIENT_PRESETS,
  normalizeAllowedDomains,
  resolveCountdownBackgroundStyle,
} from "../lib/countdownPresets";

interface CountdownManagerProps {
  currentUserProfile?: UserProfile | null;
  onStatusMessage?: (ok: boolean, message: string) => void;
}

interface CountdownFormState {
  id: string | null;
  title: string;
  description: string;
  category: CountdownCategory;
  targetDateLocal: string;
  timezone: string;
  completionMessage: string;
  theme: CountdownThemeMode;
  gradientPreset: CountdownGradientPreset;
  customGradient: string;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  backgroundImageUrl: string;
  backgroundImageKey: string;
  showBranding: boolean;
  brandingText: string;
  brandingUrl: string;
  allowedDomainsText: string;
  isActive: boolean;
  published: boolean;
  isDefault: boolean;
  scheduledPublishLocal: string;
}

const TIMEZONE_OPTIONS = [
  "UTC",
  "Africa/Lagos",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Dubai",
  "Asia/Tokyo",
];

function toDatetimeLocalValue(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultFutureDatetimeLocal(daysAhead = 7): string {
  const d = new Date(Date.now() + daysAhead * 86400000);
  d.setMinutes(0, 0, 0);
  return toDatetimeLocalValue(d.toISOString());
}

function fromDatetimeLocalValue(localVal: string): string | null {
  const clean = String(localVal || "").trim();
  if (!clean) return null;
  const d = new Date(clean);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function createEmptyFormState(): CountdownFormState {
  return {
    id: null,
    title: "Major App Release Launch",
    description: "Counting down to our next major release on Tonygists Store.",
    category: "Product launches",
    targetDateLocal: defaultFutureDatetimeLocal(14),
    timezone: "Africa/Lagos",
    completionMessage: "It is live! Explore the new release on Tonygists Store now.",
    theme: "dark",
    gradientPreset: "blue-purple",
    customGradient: "",
    backgroundColor: "#0f172a",
    textColor: "#ffffff",
    accentColor: "#38bdf8",
    backgroundImageUrl: "",
    backgroundImageKey: "",
    showBranding: true,
    brandingText: "Powered by Tonygists",
    brandingUrl: "https://appstore.tonygists.name.ng",
    allowedDomainsText: "*",
    isActive: true,
    published: false,
    isDefault: false,
    scheduledPublishLocal: "",
  };
}

function formStateFromEvent(ev: CountdownEvent): CountdownFormState {
  return {
    id: ev.id,
    title: ev.title,
    description: ev.description,
    category: ev.category,
    targetDateLocal: toDatetimeLocalValue(ev.targetDate),
    timezone: ev.timezone || "UTC",
    completionMessage: ev.completionMessage || "The countdown has ended!",
    theme: ev.theme || "dark",
    gradientPreset: ev.gradientPreset || "blue-purple",
    customGradient: ev.customGradient || "",
    backgroundColor: ev.backgroundColor || "#0f172a",
    textColor: ev.textColor || "#ffffff",
    accentColor: ev.accentColor || "#fbbf24",
    backgroundImageUrl: ev.backgroundImageUrl || "",
    backgroundImageKey: ev.backgroundImageKey || "",
    showBranding: ev.showBranding !== false,
    brandingText: ev.brandingText || "Powered by Tonygists",
    brandingUrl: ev.brandingUrl || "https://appstore.tonygists.name.ng",
    allowedDomainsText: (ev.allowedDomains || ["*"]).join(", "),
    isActive: ev.isActive,
    published: ev.published,
    isDefault: ev.isDefault,
    scheduledPublishLocal: toDatetimeLocalValue(ev.scheduledPublishAt || ""),
  };
}

function getCountdownStatusBadge(ev: CountdownEvent): { label: string; className: string } {
  const now = Date.now();
  const targetMs = Date.parse(ev.targetDate || "");
  if (!ev.published) {
    return {
      label: "Draft",
      className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    };
  }
  if (!ev.isActive) {
    return {
      label: "Paused",
      className: "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
    };
  }
  if (ev.scheduledPublishAt && Date.parse(ev.scheduledPublishAt) > now) {
    return {
      label: "Scheduled",
      className: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300",
    };
  }
  if (Number.isFinite(targetMs) && targetMs <= now) {
    return {
      label: "Completed",
      className: "bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300",
    };
  }
  return {
    label: "Live",
    className: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  };
}

export default function CountdownManager({
  currentUserProfile,
  onStatusMessage,
}: CountdownManagerProps) {
  const [countdowns, setCountdowns] = useState<CountdownEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingBg, setUploadingBg] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const [form, setForm] = useState<CountdownFormState>(() => createEmptyFormState());
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [previewCompleted, setPreviewCompleted] = useState(false);
  const [tickNow, setTickNow] = useState(() => Date.now());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CountdownEvent | null>(null);
  const [sandboxEmbedEventId, setSandboxEmbedEventId] = useState<string | null>(null);

  const [embedOrigin, setEmbedOrigin] = useState<string>(() =>
    typeof window !== "undefined" ? window.location.origin : "https://appstore.tonygists.name.ng"
  );

  const bgFileInputRef = useRef<HTMLInputElement | null>(null);

  const isSuperAdmin =
    isProtectedOwnerEmail(currentUserProfile?.email) ||
    currentUserProfile?.role === "super_admin";
  const canView = isSuperAdmin || hasUserPermission(currentUserProfile, "countdowns.view");
  const canCreate = isSuperAdmin || hasUserPermission(currentUserProfile, "countdowns.create");
  const canEdit = isSuperAdmin || hasUserPermission(currentUserProfile, "countdowns.edit");
  const canDelete = isSuperAdmin || hasUserPermission(currentUserProfile, "countdowns.delete");
  const canPublish = isSuperAdmin || hasUserPermission(currentUserProfile, "countdowns.publish");
  const canConfigure = isSuperAdmin || hasUserPermission(currentUserProfile, "countdowns.configure");

  const notify = (ok: boolean, msg: string) => {
    if (ok) {
      setSuccessBanner(msg);
      setErrorBanner(null);
    } else {
      setErrorBanner(msg);
      setSuccessBanner(null);
    }
    onStatusMessage?.(ok, msg);
  };

  const fetchCountdowns = async () => {
    setLoading(true);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch("/api/admin/countdowns", { headers });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        notify(false, data?.message || "Failed to load countdown events.");
      } else {
        const list: CountdownEvent[] = Array.isArray(data.countdowns) ? data.countdowns : [];
        setCountdowns(list);
        if (list.length > 0 && !form.id) {
          // Keep current draft if user already typed; otherwise do not overwrite
        }
      }
    } catch (err: any) {
      notify(false, err?.message || "Network error loading countdown events.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (canView) {
      fetchCountdowns();
    } else {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    const id = setInterval(() => setTickNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const filteredCountdowns = useMemo(() => {
    return countdowns.filter((ev) => {
      if (categoryFilter !== "ALL" && ev.category !== categoryFilter) return false;
      if (statusFilter !== "ALL") {
        const badge = getCountdownStatusBadge(ev).label.toLowerCase();
        if (badge !== statusFilter.toLowerCase()) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${ev.title} ${ev.description} ${ev.category} ${ev.allowedDomains.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [countdowns, categoryFilter, statusFilter, searchQuery]);

  const stats = useMemo(() => {
    const total = countdowns.length;
    const live = countdowns.filter((ev) => getCountdownStatusBadge(ev).label === "Live").length;
    const scheduled = countdowns.filter((ev) => getCountdownStatusBadge(ev).label === "Scheduled").length;
    const defaultEv = countdowns.find((ev) => ev.isDefault) || null;
    return { total, live, scheduled, defaultEv };
  }, [countdowns]);

  const handleStartNew = () => {
    setForm(createEmptyFormState());
    setPreviewCompleted(false);
    setErrorBanner(null);
  };

  const handleSelectEvent = (ev: CountdownEvent) => {
    setForm(formStateFromEvent(ev));
    setPreviewCompleted(false);
    setErrorBanner(null);
  };

  const handleApplyCategoryStarter = (category: CountdownCategory) => {
    const starter = CATEGORY_DEFAULT_PRESETS[category];
    if (!starter) {
      setForm((prev) => ({ ...prev, category }));
      return;
    }
    const presetMeta =
      COUNTDOWN_GRADIENT_PRESETS.find((p) => p.id === starter.gradientPreset) ||
      COUNTDOWN_GRADIENT_PRESETS[0];
    setForm((prev) => ({
      ...prev,
      category,
      gradientPreset: starter.gradientPreset,
      theme: starter.theme,
      textColor: starter.theme === "light" ? "#0f172a" : "#ffffff",
      accentColor:
        starter.theme === "light"
          ? presetMeta.defaultAccentLight
          : presetMeta.defaultAccentDark,
      completionMessage: starter.completionMessage,
      title: prev.id ? prev.title : starter.sampleTitle,
      description: prev.id ? prev.description : starter.sampleDescription,
    }));
  };

  const handleBgUpload = async (file: File) => {
    if (!canConfigure && !canCreate && !canEdit) {
      notify(false, "You lack permission to upload countdown background images.");
      return;
    }
    setUploadingBg(true);
    try {
      const headers = await getClientAuthHeaders();
      const fd = new FormData();
      fd.append("file", file);
      fd.append("eventId", form.id || "draft");
      const res = await fetch("/api/admin/countdowns/upload-bg", {
        method: "POST",
        headers,
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        notify(false, data?.message || "Failed to upload background image.");
        return;
      }
      setForm((prev) => ({
        ...prev,
        backgroundImageUrl: data.url || "",
        backgroundImageKey: data.storagePath || "",
      }));
      notify(true, "Background image uploaded to Cloudflare R2.");
    } catch (err: any) {
      notify(false, err?.message || "Failed to upload image.");
    } finally {
      setUploadingBg(false);
    }
  };

  const emitCountdownUpdated = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("tonygists:countdown-updated"));
    }
  };

  const handleSave = async (e?: React.FormEvent | null, forcePublish = false) => {
    if (e) e.preventDefault();
    if (!form.id && !canCreate) {
      notify(false, "Permission denied: missing Create Countdowns privilege.");
      return;
    }
    if (form.id && !canEdit && !canConfigure && !canPublish) {
      notify(false, "Permission denied: missing Edit Countdowns privilege.");
      return;
    }
    if (forcePublish && !canPublish) {
      notify(false, "Permission denied: missing Publish & Activate Countdowns privilege.");
      return;
    }
    const targetIso = fromDatetimeLocalValue(form.targetDateLocal);
    if (!targetIso) {
      notify(false, "Please select a valid target date and time.");
      return;
    }
    const scheduledIso = form.scheduledPublishLocal
      ? fromDatetimeLocalValue(form.scheduledPublishLocal)
      : null;
    if (form.scheduledPublishLocal && !scheduledIso) {
      notify(false, "Please enter a valid scheduled publication date and time.");
      return;
    }

    setSaving(true);
    try {
      const headers = await getClientAuthHeaders();
      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        category: form.category,
        targetDate: targetIso,
        timezone: form.timezone,
        completionMessage: form.completionMessage.trim(),
        theme: form.theme,
        gradientPreset: form.gradientPreset,
        customGradient: form.customGradient.trim(),
        backgroundColor: form.backgroundColor,
        textColor: form.textColor,
        accentColor: form.accentColor,
        backgroundImageUrl: form.backgroundImageUrl.trim(),
        backgroundImageKey: form.backgroundImageKey.trim(),
        showBranding: form.showBranding,
        brandingText: form.brandingText.trim() || "Powered by Tonygists",
        brandingUrl: form.brandingUrl.trim() || "https://appstore.tonygists.name.ng",
        allowedDomains: normalizeAllowedDomains(form.allowedDomainsText),
        isActive: forcePublish ? true : form.isActive,
        published: forcePublish ? true : form.published,
        isDefault: form.isDefault,
        scheduledPublishAt: scheduledIso,
      };

      const url = form.id
        ? `/api/admin/countdowns/${encodeURIComponent(form.id)}`
        : "/api/admin/countdowns";
      const res = await fetch(url, {
        method: form.id ? "PUT" : "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data?.success || !data.countdown) {
        notify(false, data?.message || "Failed to save countdown event.");
        return;
      }

      const saved: CountdownEvent = data.countdown;
      setForm(formStateFromEvent(saved));
      await fetchCountdowns();
      emitCountdownUpdated();
      notify(
        true,
        forcePublish
          ? `Countdown "${saved.title}" saved and published live to the Store homepage.`
          : data.message || `Countdown "${saved.title}" saved.`
      );
    } catch (err: any) {
      notify(false, err?.message || "Network error saving countdown event.");
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (ev: CountdownEvent) => {
    if (!canCreate) {
      notify(false, "Permission denied: missing Create Countdowns privilege.");
      return;
    }
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/admin/countdowns/${encodeURIComponent(ev.id)}/duplicate`, {
        method: "POST",
        headers,
      });
      const data = await res.json();
      if (!res.ok || !data?.success || !data.countdown) {
        notify(false, data?.message || "Failed to duplicate countdown.");
        return;
      }
      await fetchCountdowns();
      setForm(formStateFromEvent(data.countdown));
      notify(true, data.message || `Duplicated "${ev.title}".`);
    } catch (err: any) {
      notify(false, err?.message || "Failed to duplicate countdown.");
    }
  };

  const handleTogglePublish = async (ev: CountdownEvent, nextPublished: boolean, nextActive: boolean) => {
    if (!canPublish) {
      notify(false, "Permission denied: missing Publish & Activate Countdowns privilege.");
      return;
    }
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/admin/countdowns/${encodeURIComponent(ev.id)}/publish`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ published: nextPublished, isActive: nextActive }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        notify(false, data?.message || "Failed to update publication status.");
        return;
      }
      await fetchCountdowns();
      emitCountdownUpdated();
      if (form.id === ev.id && data.countdown) {
        setForm(formStateFromEvent(data.countdown));
      }
      notify(
        true,
        nextPublished
          ? nextActive
            ? `"${ev.title}" is now live on the Store homepage and widgets.`
            : `"${ev.title}" is paused.`
          : `"${ev.title}" moved to draft.`
      );
    } catch (err: any) {
      notify(false, err?.message || "Error updating publication status.");
    }
  };

  const handleSetDefault = async (ev: CountdownEvent) => {
    if (!canPublish) {
      notify(false, "Permission denied: missing Publish & Activate Countdowns privilege.");
      return;
    }
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/admin/countdowns/${encodeURIComponent(ev.id)}/set-default`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ isDefault: !ev.isDefault }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        notify(false, data?.message || "Failed to update default active countdown.");
        return;
      }
      await fetchCountdowns();
      emitCountdownUpdated();
      if (form.id === ev.id && data.countdown) {
        setForm(formStateFromEvent(data.countdown));
      }
      notify(
        true,
        !ev.isDefault
          ? `"${ev.title}" is now the Default Active Countdown.`
          : `Cleared default status from "${ev.title}".`
      );
    } catch (err: any) {
      notify(false, err?.message || "Error updating default countdown.");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canDelete) return;
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/admin/countdowns/${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
        headers,
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        notify(false, data?.message || "Failed to delete countdown.");
        return;
      }
      if (form.id === deleteTarget.id) {
        setForm(createEmptyFormState());
      }
      setDeleteTarget(null);
      await fetchCountdowns();
      emitCountdownUpdated();
      notify(true, data.message || "Countdown deleted.");
    } catch (err: any) {
      notify(false, err?.message || "Error deleting countdown.");
    }
  };

  const buildEmbedSnippet = (eventId?: string | null) => {
    const cleanOrigin = embedOrigin.replace(/\/$/, "") || "https://appstore.tonygists.name.ng";
    const idAttr = eventId ? `\n        data-event-id="${eventId}"` : `\n        data-event-id="active"`;
    return `<div id="tonygists-countdown"></div>\n<script src="${cleanOrigin}/countdown-widget.js"${idAttr}\n        defer></script>`;
  };

  const copyText = (key: string, text: string) => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedId(key);
        setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2500);
      })
      .catch(() => {
        notify(false, "Could not copy to clipboard.");
      });
  };

  // Live Preview countdown math
  const previewTargetMs = useMemo(() => {
    const iso = fromDatetimeLocalValue(form.targetDateLocal);
    return iso ? Date.parse(iso) : NaN;
  }, [form.targetDateLocal]);

  const previewTimeLeft = useMemo(() => {
    if (previewCompleted || !Number.isFinite(previewTargetMs) || previewTargetMs <= tickNow) {
      return { completed: true, days: "0", hours: "00", minutes: "00", seconds: "00" };
    }
    const totalSec = Math.floor((previewTargetMs - tickNow) / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;
    return {
      completed: false,
      days: String(days),
      hours: String(hours).padStart(2, "0"),
      minutes: String(minutes).padStart(2, "0"),
      seconds: String(seconds).padStart(2, "0"),
    };
  }, [previewTargetMs, tickNow, previewCompleted]);

  const previewVisual = useMemo(
    () =>
      resolveCountdownBackgroundStyle({
        theme: form.theme,
        gradientPreset: form.gradientPreset,
        customGradient: form.customGradient,
        backgroundColor: form.backgroundColor,
        textColor: form.textColor,
        accentColor: form.accentColor,
      }),
    [
      form.theme,
      form.gradientPreset,
      form.customGradient,
      form.backgroundColor,
      form.textColor,
      form.accentColor,
    ]
  );

  const previewFormattedDate = useMemo(() => {
    const iso = fromDatetimeLocalValue(form.targetDateLocal);
    if (!iso) return "Select target date";
    try {
      return new Intl.DateTimeFormat(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  }, [form.targetDateLocal]);

  if (!canView) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-2">
        <Clock className="h-8 w-8 text-slate-400 mx-auto" />
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          Countdown Manager Access Restricted
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Your account requires the View Countdowns permission to open this module.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6" id="countdown-manager-root">
      {/* Header & Summary Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <Clock className="h-5 w-5" />
              </div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                Tonygists Smart Countdown Manager
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
              Create, style, schedule, and publish responsive countdown timers that automatically update across all websites and subdomains without changing your embed snippet.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={fetchCountdowns}
              disabled={loading}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            {canCreate && (
              <button
                type="button"
                onClick={handleStartNew}
                id="btn-new-countdown"
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>New Countdown</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5 pt-5 border-t border-slate-100 dark:border-slate-800">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 px-4 py-3">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Total Events</div>
            <div className="text-xl font-black text-slate-900 dark:text-white tabular-nums mt-0.5">
              {stats.total}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 px-4 py-3">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Live Published</div>
            <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
              {stats.live}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 px-4 py-3">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Scheduled</div>
            <div className="text-xl font-black text-indigo-600 dark:text-indigo-400 tabular-nums mt-0.5">
              {stats.scheduled}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 px-4 py-3">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Default Active</div>
            <div className="text-xs font-bold text-slate-900 dark:text-white truncate mt-1.5">
              {stats.defaultEv ? stats.defaultEv.title : "Auto (Latest Live)"}
            </div>
          </div>
        </div>

        {/* Store Homepage Reflection Status */}
        {!loading && stats.total > 0 && stats.live === 0 && (
          <div className="mt-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              No countdown is currently live on the Tonygists Store homepage because existing events are still Draft, Paused, or Scheduled. Click Publish on an event to show it on the homepage.
            </span>
          </div>
        )}
      </div>

      {/* Inline Feedback Banners */}
      {errorBanner && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
          <button type="button" onClick={() => setErrorBanner(null)} className="p-1 cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {successBanner && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{successBanner}</span>
          </div>
          <button type="button" onClick={() => setSuccessBanner(null)} className="p-1 cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Split Grid: Saved Events List + Editor / Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Column: Event Directory */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Countdown Events ({filteredCountdowns.length})
            </h3>
            <button
              type="button"
              onClick={() => copyText("global-active", buildEmbedSnippet("active"))}
              className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              {copiedId === "global-active" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedId === "global-active" ? "Copied Default Embed" : "Copy Global Default Snippet"}</span>
            </button>
          </div>

          <div className="space-y-2.5">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, category, or domain..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">All Categories</option>
                {COUNTDOWN_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">All Statuses</option>
                <option value="live">Live</option>
                <option value="scheduled">Scheduled</option>
                <option value="draft">Draft</option>
                <option value="paused">Paused</option>
                <option value="completed">Completed</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-500" />
              <span>Loading countdown events...</span>
            </div>
          ) : filteredCountdowns.length === 0 ? (
            <div className="py-10 px-4 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 space-y-2">
              <Clock className="h-6 w-6 text-slate-400 mx-auto" />
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                No countdown events match your filter
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Create a countdown on the right or adjust your search filters.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[780px] overflow-y-auto pr-1">
              {filteredCountdowns.map((ev) => {
                const badge = getCountdownStatusBadge(ev);
                const selected = form.id === ev.id;
                const visual = resolveCountdownBackgroundStyle(ev);
                return (
                  <div
                    key={ev.id}
                    className={`rounded-xl p-3.5 transition-all cursor-pointer border ${
                      selected
                        ? "border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/25"
                        : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-950/40"
                    }`}
                    onClick={() => handleSelectEvent(ev)}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className="h-10 w-10 rounded-lg shrink-0 flex items-center justify-center text-xs font-black shadow-sm"
                        style={{ background: visual.background, color: visual.textColor }}
                      >
                        {ev.title.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {ev.title}
                          </h4>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${badge.className}`}>
                            {badge.label}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{ev.category}</span>
                          <span>•</span>
                          <span className="tabular-nums">
                            {new Date(ev.targetDate).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })}
                          </span>
                          {ev.isDefault && (
                            <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-bold">
                              <Star className="h-3 w-3 fill-current" />
                              Default
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-1 truncate">
                          Sites: {ev.allowedDomains.includes("*") ? "All Websites & Subdomains (*)" : ev.allowedDomains.join(", ")}
                        </div>
                      </div>
                    </div>

                    {/* Row Quick Actions */}
                    <div
                      className="flex flex-wrap items-center gap-1.5 mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectEvent(ev)}
                        className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Edit2 className="h-3 w-3" />
                        <span>Edit</span>
                      </button>

                      {canCreate && (
                        <button
                          type="button"
                          onClick={() => handleDuplicate(ev)}
                          className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <CopyPlus className="h-3 w-3" />
                          <span>Duplicate</span>
                        </button>
                      )}

                      {canPublish && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              handleTogglePublish(ev, !ev.published, !ev.published ? true : ev.isActive)
                            }
                            className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                              ev.published
                                ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                                : "bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300"
                            }`}
                          >
                            {ev.published ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                            <span>{ev.published ? "Unpublish" : "Publish"}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSetDefault(ev)}
                            className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                              ev.isDefault
                                ? "bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300"
                                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                            }`}
                          >
                            <Star className={`h-3 w-3 ${ev.isDefault ? "fill-current" : ""}`} />
                            <span>{ev.isDefault ? "Default" : "Set Default"}</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => copyText(ev.id, buildEmbedSnippet(ev.id))}
                        className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        {copiedId === ev.id ? <Check className="h-3 w-3 text-emerald-500" /> : <Code2 className="h-3 w-3" />}
                        <span>{copiedId === ev.id ? "Copied" : "Embed"}</span>
                      </button>

                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(ev)}
                          className="ml-auto px-2 py-1 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Live Interactive Preview + Editor Form + Embed Code */}
        <div className="xl:col-span-7 space-y-6">
          {/* LIVE PREVIEW PANEL */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Eye className="h-4 w-4 text-indigo-500" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Live Countdown Preview
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewCompleted((v) => !v)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                    previewCompleted
                      ? "bg-purple-50 dark:bg-purple-950/40 border-purple-300 dark:border-purple-800 text-purple-700 dark:text-purple-300"
                      : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {previewCompleted ? "Viewing Completion State" : "Preview Completion Message"}
                </button>

                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5">
                  {[
                    { id: "desktop", icon: Monitor, label: "Desktop" },
                    { id: "tablet", icon: Tablet, label: "Tablet" },
                    { id: "mobile", icon: Smartphone, label: "Mobile" },
                  ].map((d) => {
                    const DevIcon = d.icon;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        title={d.label}
                        onClick={() => setPreviewDevice(d.id as any)}
                        className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                          previewDevice === d.id
                            ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs"
                            : "text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        }`}
                      >
                        <DevIcon className="h-3.5 w-3.5" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-slate-100 dark:bg-slate-950/70 p-3 sm:p-5 flex justify-center overflow-hidden">
              <div
                className="w-full transition-all duration-300"
                style={{
                  maxWidth:
                    previewDevice === "mobile"
                      ? "360px"
                      : previewDevice === "tablet"
                        ? "540px"
                        : "100%",
                }}
              >
                <div
                  className={`relative rounded-2xl overflow-hidden shadow-xl transition-all ${
                    previewDevice === "mobile" ? "p-4" : "p-6 sm:p-7"
                  }`}
                  style={{
                    background: previewVisual.background,
                    color: previewVisual.textColor,
                  }}
                >
                  {form.backgroundImageUrl && (
                    <>
                      <img
                        src={form.backgroundImageUrl}
                        alt=""
                        className="absolute inset-0 w-full h-full object-cover opacity-30 pointer-events-none"
                      />
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{
                          background: previewVisual.isLight
                            ? "linear-gradient(180deg, rgba(255,255,255,0.34), rgba(255,255,255,0.52))"
                            : "linear-gradient(180deg, rgba(2,6,23,0.22), rgba(2,6,23,0.46))",
                        }}
                      />
                    </>
                  )}

                  <div className="relative z-10 flex flex-col gap-4 text-center items-center">
                    {form.category && (
                      <span
                        className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider"
                        style={{
                          background: previewVisual.isLight
                            ? "rgba(15,23,42,0.08)"
                            : "rgba(255,255,255,0.16)",
                          color: previewVisual.accentColor,
                        }}
                      >
                        {form.category}
                      </span>
                    )}

                    <div className="space-y-1.5 max-w-xl">
                      <h4 className="text-xl sm:text-2xl font-extrabold tracking-tight leading-tight">
                        {form.title || "Event Title"}
                      </h4>
                      {form.description && (
                        <p className="text-xs sm:text-sm opacity-90 leading-relaxed">
                          {form.description}
                        </p>
                      )}
                    </div>

                    {previewTimeLeft.completed ? (
                      <div
                        className="w-full max-w-lg rounded-2xl px-5 py-4 font-extrabold text-base sm:text-lg"
                        style={{
                          background: previewVisual.isLight
                            ? "rgba(255,255,255,0.78)"
                            : "rgba(2,6,23,0.36)",
                          border: previewVisual.isLight
                            ? "1px solid rgba(15,23,42,0.12)"
                            : "1px solid rgba(255,255,255,0.2)",
                          color: previewVisual.accentColor,
                        }}
                      >
                        {form.completionMessage || "The countdown has ended!"}
                      </div>
                    ) : (
                      <div
                        className={`grid gap-2.5 sm:gap-3 w-full max-w-lg ${
                          previewDevice === "mobile" ? "grid-cols-2" : "grid-cols-4"
                        }`}
                      >
                        {[
                          { label: "Days", value: previewTimeLeft.days },
                          { label: "Hours", value: previewTimeLeft.hours },
                          { label: "Minutes", value: previewTimeLeft.minutes },
                          { label: "Seconds", value: previewTimeLeft.seconds },
                        ].map((unit) => (
                          <div
                            key={unit.label}
                            className="rounded-2xl py-3 px-2 flex flex-col items-center justify-center backdrop-blur-md"
                            style={{
                              background: previewVisual.isLight
                                ? "rgba(255,255,255,0.75)"
                                : "rgba(2,6,23,0.32)",
                              border: previewVisual.isLight
                                ? "1px solid rgba(15,23,42,0.1)"
                                : "1px solid rgba(255,255,255,0.18)",
                            }}
                          >
                            <span
                              className="text-2xl sm:text-3xl font-black tabular-nums leading-none"
                              style={{ color: previewVisual.accentColor }}
                            >
                              {unit.value}
                            </span>
                            <span className="mt-1.5 text-[10px] font-bold uppercase tracking-widest opacity-80">
                              {unit.label}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-center gap-3 text-xs opacity-90">
                      <span className="font-semibold">{previewFormattedDate}</span>
                      {form.showBranding && (
                        <span
                          className="px-2.5 py-0.5 rounded-full font-bold text-[11px]"
                          style={{
                            background: previewVisual.isLight
                              ? "rgba(15,23,42,0.06)"
                              : "rgba(255,255,255,0.14)",
                          }}
                        >
                          {form.brandingText || "Powered by Tonygists"}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* EDITOR FORM */}
          <form
            onSubmit={handleSave}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {form.id ? `Editing: ${form.title}` : "Create New Countdown Event"}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Changes sync dynamically to all embedded HTML widgets.
                </p>
              </div>
              {form.id && canCreate && (
                <button
                  type="button"
                  onClick={handleStartNew}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  + Switch to New Event
                </button>
              )}
            </div>

            {/* Section 1: Event Details & Category */}
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    Event Category
                  </label>
                  <select
                    value={form.category}
                    disabled={form.id ? !canEdit : !canCreate}
                    onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-white"
                  >
                    {COUNTDOWN_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={!canConfigure && !canCreate}
                    onClick={() => handleApplyCategoryStarter(form.category)}
                    className="w-full px-3 py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 text-xs font-bold hover:bg-indigo-100 dark:hover:bg-indigo-950/50 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Apply "{form.category}" Preset Colors & Message</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Event Title <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  disabled={form.id ? !canEdit : !canCreate}
                  value={form.title}
                  onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="e.g., Christmas Celebration 2026"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-semibold text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Event Description
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  disabled={form.id ? !canEdit : !canCreate}
                  value={form.description}
                  onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Describe the celebration, conference, launch, or special programme..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    Target Date & Time <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="datetime-local"
                    required
                    disabled={form.id ? !canEdit : !canCreate}
                    value={form.targetDateLocal}
                    onChange={(e) => setForm((prev) => ({ ...prev, targetDateLocal: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    Display Timezone
                  </label>
                  <select
                    value={form.timezone}
                    disabled={form.id ? !canEdit : !canCreate}
                    onChange={(e) => setForm((prev) => ({ ...prev, timezone: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-white"
                  >
                    {TIMEZONE_OPTIONS.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Completion Message (Shown when timer reaches zero)
                </label>
                <input
                  type="text"
                  maxLength={500}
                  disabled={form.id ? !canEdit : !canCreate}
                  value={form.completionMessage}
                  onChange={(e) => setForm((prev) => ({ ...prev, completionMessage: e.target.value }))}
                  placeholder="The event is now live!"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            {/* Section 2: Theme, Gradients, Colors & Background Image */}
            <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Palette className="h-4 w-4 text-indigo-500" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Theme, Colors & Background
                  </h4>
                </div>
                <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950">
                  {(["dark", "light"] as CountdownThemeMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      disabled={!canConfigure && !canCreate}
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          theme: mode,
                          textColor: mode === "light" ? "#0f172a" : "#ffffff",
                        }))
                      }
                      className={`px-3 py-1 rounded-lg text-xs font-bold capitalize transition-colors cursor-pointer ${
                        form.theme === mode
                          ? "bg-indigo-600 text-white"
                          : "text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                {COUNTDOWN_GRADIENT_PRESETS.map((preset) => {
                  const active = form.gradientPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={!canConfigure && !canCreate}
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          gradientPreset: preset.id,
                          accentColor:
                            prev.theme === "light"
                              ? preset.defaultAccentLight
                              : preset.defaultAccentDark,
                        }))
                      }
                      className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                        active
                          ? "border-indigo-500 ring-2 ring-indigo-500/20 bg-indigo-50/40 dark:bg-indigo-950/30"
                          : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                      }`}
                    >
                      <div className="h-6 rounded-lg mb-2 flex overflow-hidden">
                        {preset.swatches.map((hex) => (
                          <span key={hex} className="flex-1 h-full" style={{ backgroundColor: hex }} />
                        ))}
                      </div>
                      <div className="text-[11px] font-bold text-slate-900 dark:text-white truncate">
                        {preset.label}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    Text Color
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      disabled={!canConfigure && !canCreate}
                      value={form.textColor}
                      onChange={(e) => setForm((prev) => ({ ...prev, textColor: e.target.value }))}
                      className="h-9 w-11 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                    />
                    <input
                      type="text"
                      disabled={!canConfigure && !canCreate}
                      value={form.textColor}
                      onChange={(e) => setForm((prev) => ({ ...prev, textColor: e.target.value }))}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono text-slate-800 dark:text-slate-200"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    Digit & Accent Color
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      disabled={!canConfigure && !canCreate}
                      value={form.accentColor}
                      onChange={(e) => setForm((prev) => ({ ...prev, accentColor: e.target.value }))}
                      className="h-9 w-11 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                    />
                    <input
                      type="text"
                      disabled={!canConfigure && !canCreate}
                      value={form.accentColor}
                      onChange={(e) => setForm((prev) => ({ ...prev, accentColor: e.target.value }))}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono text-slate-800 dark:text-slate-200"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    Custom Base Color
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      disabled={!canConfigure && !canCreate}
                      value={form.backgroundColor}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, backgroundColor: e.target.value }))
                      }
                      className="h-9 w-11 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                    />
                    <input
                      type="text"
                      disabled={!canConfigure && !canCreate}
                      value={form.backgroundColor}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, backgroundColor: e.target.value }))
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono text-slate-800 dark:text-slate-200"
                    />
                  </div>
                </div>
              </div>

              {/* Background Image Upload */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Background Image (Optional, Stored in Cloudflare R2)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    disabled={!canConfigure && !canCreate}
                    value={form.backgroundImageUrl}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, backgroundImageUrl: e.target.value }))
                    }
                    placeholder="/uploads/countdowns/... or https://..."
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    ref={bgFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleBgUpload(f);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingBg || (!canConfigure && !canCreate)}
                    onClick={() => bgFileInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                  >
                    {uploadingBg ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    <span>{uploadingBg ? "Uploading..." : "Upload Image"}</span>
                  </button>
                  {form.backgroundImageUrl && (
                    <button
                      type="button"
                      disabled={!canConfigure && !canCreate}
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          backgroundImageUrl: "",
                          backgroundImageKey: "",
                        }))
                      }
                      className="px-3 py-2 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-bold cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Branding Toggle */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <label className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canConfigure && !canCreate}
                    checked={form.showBranding}
                    onChange={(e) => setForm((prev) => ({ ...prev, showBranding: e.target.checked }))}
                    className="h-4 w-4 accent-indigo-600"
                  />
                  <div>
                    <span className="text-xs font-bold text-slate-900 dark:text-white block">
                      Show Tonygists Branding
                    </span>
                    <span className="text-[11px] text-slate-500 block">
                      Display attribution badge in the widget footer
                    </span>
                  </div>
                </label>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    Branding Label
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    disabled={!form.showBranding || (!canConfigure && !canCreate)}
                    value={form.brandingText}
                    onChange={(e) => setForm((prev) => ({ ...prev, brandingText: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white disabled:opacity-50"
                  />
                </div>
              </div>
            </div>

            {/* Section 3: Publication, Scheduling & Target Domains */}
            <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-indigo-500" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Publication, Scheduling & Target Websites
                </h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canPublish}
                    checked={form.published}
                    onChange={(e) => setForm((prev) => ({ ...prev, published: e.target.checked }))}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  <div>
                    <span className="text-xs font-bold text-slate-900 dark:text-white block">
                      Published
                    </span>
                    <span className="text-[10px] text-slate-500 block">Visible to widgets</span>
                  </div>
                </label>

                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canPublish}
                    checked={form.isActive}
                    onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                    className="h-4 w-4 accent-indigo-600"
                  />
                  <div>
                    <span className="text-xs font-bold text-slate-900 dark:text-white block">
                      Active
                    </span>
                    <span className="text-[10px] text-slate-500 block">Pause/unpause live</span>
                  </div>
                </label>

                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canPublish}
                    checked={form.isDefault}
                    onChange={(e) => setForm((prev) => ({ ...prev, isDefault: e.target.checked }))}
                    className="h-4 w-4 accent-amber-500"
                  />
                  <div>
                    <span className="text-xs font-bold text-slate-900 dark:text-white block">
                      Default Event
                    </span>
                    <span className="text-[10px] text-slate-500 block">Used when ID is active</span>
                  </div>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    Schedule Publication (Optional)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="datetime-local"
                      disabled={!canPublish}
                      value={form.scheduledPublishLocal}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, scheduledPublishLocal: e.target.value }))
                      }
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                    />
                    {form.scheduledPublishLocal && canPublish && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({ ...prev, scheduledPublishLocal: "" }))
                        }
                        className="px-2.5 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Now
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    Allowed Websites & Subdomains (comma-separated)
                  </label>
                  <input
                    type="text"
                    disabled={!canConfigure && !canCreate}
                    value={form.allowedDomainsText}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, allowedDomainsText: e.target.value }))
                    }
                    placeholder="*, *.tonygists.name.ng, appstore.tonygists.name.ng"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {[
                      { label: "All Sites (*)", value: "*" },
                      { label: "*.tonygists.name.ng", value: "*.tonygists.name.ng" },
                      { label: "appstore.tonygists.name.ng", value: "appstore.tonygists.name.ng" },
                    ].map((chip) => (
                      <button
                        key={chip.value}
                        type="button"
                        disabled={!canConfigure && !canCreate}
                        onClick={() =>
                          setForm((prev) => ({ ...prev, allowedDomainsText: chip.value }))
                        }
                        className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
              {form.id && canCreate && (
                <button
                  type="button"
                  onClick={() => {
                    const current = countdowns.find((c) => c.id === form.id);
                    if (current) handleDuplicate(current);
                  }}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                >
                  <CopyPlus className="h-4 w-4" />
                  <span>Duplicate</span>
                </button>
              )}

              <button
                type="submit"
                disabled={saving || (form.id ? !canEdit && !canConfigure && !canPublish : !canCreate)}
                id="btn-save-countdown"
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{form.id ? "Save Changes" : "Create Countdown Event"}</span>
                  </>
                )}
              </button>

              {canPublish && !form.published && (
                <button
                  type="button"
                  disabled={saving || (form.id ? !canEdit && !canConfigure && !canPublish : !canCreate)}
                  onClick={() => handleSave(null, true)}
                  id="btn-save-publish-countdown"
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Play className="h-4 w-4" />
                  <span>Save &amp; Publish to Homepage</span>
                </button>
              )}
            </div>
          </form>

          {/* EMBED CODE GENERATOR */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Code2 className="h-4 w-4 text-indigo-500" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Embeddable HTML Widget Code
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEmbedOrigin("https://appstore.tonygists.name.ng")}
                  className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Use Production Domain
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                  Widget Host Domain
                </label>
                <input
                  type="text"
                  value={embedOrigin}
                  onChange={(e) => setEmbedOrigin(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-white"
                />
              </div>
              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={() => copyText("embed-box", buildEmbedSnippet(form.id || "active"))}
                  className="flex-1 px-4 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedId === "embed-box" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  <span>{copiedId === "embed-box" ? "HTML Snippet Copied" : "Copy Embed HTML"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSandboxEmbedEventId(form.id || "active")}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Test Live Widget</span>
                </button>
              </div>
            </div>

            <pre className="p-4 rounded-xl bg-slate-950 text-emerald-400 text-xs font-mono overflow-x-auto border border-slate-800 select-all">
              {buildEmbedSnippet(form.id || "active")}
            </pre>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {form.id
                ? `This snippet pins "${form.title}" (${form.id}). Replace data-event-id with "active" to always show whichever event is set as Default.`
                : `Select an existing countdown to generate its dedicated ID snippet, or embed data-event-id="active" to automatically display your Default Active Countdown.`}
            </p>
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Delete Countdown Event
              </h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Are you sure you want to permanently delete <strong>{deleteTarget.title}</strong>? Any embedded websites referencing this ID will stop displaying it immediately.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Isolated Live Widget Test Modal */}
      {sandboxEmbedEventId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 max-w-2xl w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Isolated External Embed Simulation
                </h3>
                <p className="text-[11px] text-slate-500">
                  Executing live /countdown-widget.js inside an independent HTML document with aggressive host CSS.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSandboxEmbedEventId(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <iframe
              title="Countdown Embed Isolation Sandbox"
              sandbox="allow-scripts allow-same-origin allow-popups"
              className="w-full h-96 rounded-xl border border-slate-200 dark:border-slate-700 bg-white"
              srcDoc={`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;padding:16px;font-family:Georgia,serif;background:#f8fafc;color:#111;} h2{color:red !important;font-size:12px !important;}</style></head><body>${buildEmbedSnippet(sandboxEmbedEventId)}</body></html>`}
            />
          </div>
        </div>
      )}
    </div>
  );
}
