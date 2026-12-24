import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Plus,
  Edit3,
  Trash2,
  Eye,
  Globe,
  Mail,
  PhoneCall,
  Upload,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  PauseCircle,
  PlayCircle,
  Copy,
  Monitor,
  Smartphone,
  Search,
  Calendar,
  Sparkles,
  Image as ImageIcon,
  X,
  Info,
  ArrowLeft,
} from "lucide-react";
import type {
  PopupActionType,
  PopupDisplayFrequency,
  PopupEffectiveStatus,
  PopupStatus,
  UserProfile,
  WebsitePopup,
} from "../types";
import { getClientAuthHeaders } from "../firebase";
import { formatLagosDateTime } from "../lib/dateFormat";
import {
  DEFAULT_POPUP_BANNER_URL,
  DEFAULT_POPUP_DRAFT,
  POPUP_DISPLAY_FREQUENCY_OPTIONS,
  POPUP_FONT_FAMILIES,
  sanitizeButtonDestination,
  sanitizePopupImageUrl,
} from "../lib/popupConfig";
import { computeEffectivePopupStatus } from "../lib/popupService";
import { PromoPopupModalCard } from "./PromoPopupModalCard";

interface PopupManagementProps {
  currentUserProfile?: UserProfile | null;
  onStatusMessage?: (ok: boolean, message: string) => void;
}

type FilterStatus = "all" | PopupEffectiveStatus;

interface PopupFormState {
  title: string;
  businessName: string;
  headline: string;
  description: string;
  bannerImage: string;
  bannerImageKey: string;
  logo: string;
  logoKey: string;
  buttonText: string;
  buttonActionType: PopupActionType;
  buttonDestination: string;
  emailSubject: string;
  popupStatus: PopupStatus;
  displayDelay: number;
  displayFrequency: PopupDisplayFrequency;
  startDateLocal: string;
  endDateLocal: string;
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
}

function isoToLocalDateTimeInput(iso?: string | null): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localDateTimeInputToIso(localVal: string): string | null {
  const clean = String(localVal || "").trim();
  if (!clean) return null;
  const ms = Date.parse(clean);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function createInitialFormState(source?: WebsitePopup | null): PopupFormState {
  if (!source) {
    return {
      title: DEFAULT_POPUP_DRAFT.title,
      businessName: DEFAULT_POPUP_DRAFT.businessName,
      headline: DEFAULT_POPUP_DRAFT.headline,
      description: DEFAULT_POPUP_DRAFT.description,
      bannerImage: DEFAULT_POPUP_DRAFT.bannerImage,
      bannerImageKey: "",
      logo: "",
      logoKey: "",
      buttonText: DEFAULT_POPUP_DRAFT.buttonText,
      buttonActionType: DEFAULT_POPUP_DRAFT.buttonActionType,
      buttonDestination: DEFAULT_POPUP_DRAFT.buttonDestination,
      emailSubject: DEFAULT_POPUP_DRAFT.emailSubject,
      popupStatus: "draft",
      displayDelay: DEFAULT_POPUP_DRAFT.displayDelay,
      displayFrequency: DEFAULT_POPUP_DRAFT.displayFrequency,
      startDateLocal: "",
      endDateLocal: "",
      backgroundColor: DEFAULT_POPUP_DRAFT.backgroundColor,
      buttonColor: DEFAULT_POPUP_DRAFT.buttonColor,
      buttonTextColor: DEFAULT_POPUP_DRAFT.buttonTextColor,
      textColor: DEFAULT_POPUP_DRAFT.textColor,
      fontFamily: DEFAULT_POPUP_DRAFT.fontFamily,
      borderRadius: DEFAULT_POPUP_DRAFT.borderRadius,
      popupWidth: DEFAULT_POPUP_DRAFT.popupWidth,
      popupMaxHeight: DEFAULT_POPUP_DRAFT.popupMaxHeight,
      overlayOpacity: DEFAULT_POPUP_DRAFT.overlayOpacity,
      showBusinessHeader: DEFAULT_POPUP_DRAFT.showBusinessHeader,
      openInNewTab: DEFAULT_POPUP_DRAFT.openInNewTab,
      closeOnBackdrop: DEFAULT_POPUP_DRAFT.closeOnBackdrop,
      closeOnEscape: DEFAULT_POPUP_DRAFT.closeOnEscape,
    };
  }

  return {
    title: source.title,
    businessName: source.businessName,
    headline: source.headline,
    description: source.description,
    bannerImage: source.bannerImage || DEFAULT_POPUP_BANNER_URL,
    bannerImageKey: source.bannerImageKey || "",
    logo: source.logo || "",
    logoKey: source.logoKey || "",
    buttonText: source.buttonText,
    buttonActionType: source.buttonActionType,
    buttonDestination: source.buttonDestination,
    emailSubject: source.emailSubject || "",
    popupStatus: source.popupStatus,
    displayDelay: source.displayDelay,
    displayFrequency: source.displayFrequency,
    startDateLocal: isoToLocalDateTimeInput(source.startDate),
    endDateLocal: isoToLocalDateTimeInput(source.endDate),
    backgroundColor: source.backgroundColor,
    buttonColor: source.buttonColor,
    buttonTextColor: source.buttonTextColor,
    textColor: source.textColor,
    fontFamily: source.fontFamily,
    borderRadius: source.borderRadius,
    popupWidth: source.popupWidth,
    popupMaxHeight: source.popupMaxHeight,
    overlayOpacity: source.overlayOpacity,
    showBusinessHeader: source.showBusinessHeader,
    openInNewTab: source.openInNewTab,
    closeOnBackdrop: source.closeOnBackdrop,
    closeOnEscape: source.closeOnEscape,
  };
}

function broadcastPopupSyncSignal() {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent("tonygists:popup-updated"));
  } catch {}
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel("tonygists-popups");
      ch.postMessage({ type: "refresh", ts: Date.now() });
      ch.close();
    }
  } catch {}
}

function getStatusBadgeMeta(status: PopupEffectiveStatus): {
  label: string;
  classes: string;
} {
  switch (status) {
    case "published":
      return {
        label: "Published",
        classes:
          "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70",
      };
    case "scheduled":
      return {
        label: "Scheduled",
        classes:
          "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70",
      };
    case "expired":
      return {
        label: "Expired",
        classes:
          "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70",
      };
    case "disabled":
      return {
        label: "Disabled",
        classes:
          "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
      };
    case "draft":
    default:
      return {
        label: "Draft",
        classes:
          "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70",
      };
  }
}

export default function PopupManagement({ onStatusMessage }: PopupManagementProps) {
  const [popups, setPopups] = useState<WebsitePopup[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);

  const [mode, setMode] = useState<"list" | "editor">("list");
  const [editingPopup, setEditingPopup] = useState<WebsitePopup | null>(null);
  const [form, setForm] = useState<PopupFormState>(() => createInitialFormState(null));

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<FilterStatus>("all");

  const [localBannerMsg, setLocalBannerMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [previewPopup, setPreviewPopup] = useState<WebsitePopup | null>(null);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [liveSplitDevice, setLiveSplitDevice] = useState<"desktop" | "mobile">("desktop");
  const [deleteTarget, setDeleteTarget] = useState<WebsitePopup | null>(null);
  const [showInstallGuide, setShowInstallGuide] = useState(false);

  const notify = useCallback(
    (ok: boolean, text: string) => {
      setLocalBannerMsg({ ok, text });
      if (onStatusMessage) onStatusMessage(ok, text);
    },
    [onStatusMessage]
  );

  const fetchPopups = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch("/api/admin/popups", {
        method: "GET",
        headers,
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || "Failed to load website popups.");
      }
      setPopups(Array.isArray(data.popups) ? data.popups : []);
    } catch (err: any) {
      notify(false, err?.message || "Could not load popups from database.");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    fetchPopups();
  }, [fetchPopups]);

  const enrichedPopups = useMemo(() => {
    const nowMs = Date.now();
    return popups.map((p) => ({
      ...p,
      effectiveStatus: computeEffectivePopupStatus(p, nowMs),
    }));
  }, [popups]);

  const stats = useMemo(() => {
    let published = 0;
    let draftOrScheduled = 0;
    let disabledOrExpired = 0;
    for (const p of enrichedPopups) {
      const eff = p.effectiveStatus || "draft";
      if (eff === "published") published++;
      else if (eff === "draft" || eff === "scheduled") draftOrScheduled++;
      else disabledOrExpired++;
    }
    return {
      total: enrichedPopups.length,
      published,
      draftOrScheduled,
      disabledOrExpired,
    };
  }, [enrichedPopups]);

  const filteredPopups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedPopups.filter((p) => {
      const eff = p.effectiveStatus || "draft";
      if (statusFilter !== "all" && eff !== statusFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.headline.toLowerCase().includes(q) ||
        p.businessName.toLowerCase().includes(q) ||
        p.buttonDestination.toLowerCase().includes(q)
      );
    });
  }, [enrichedPopups, searchQuery, statusFilter]);

  const liveFormPopupPreview: WebsitePopup = useMemo(() => {
    const nowIso = new Date().toISOString();
    return {
      id: editingPopup?.id || "preview_draft",
      title: form.title || "Untitled Popup",
      businessName: form.businessName || "Tonygists App Store",
      headline: form.headline || "Special Announcement",
      description: form.description,
      bannerImage: sanitizePopupImageUrl(form.bannerImage) || DEFAULT_POPUP_BANNER_URL,
      bannerImageKey: form.bannerImageKey,
      logo: sanitizePopupImageUrl(form.logo),
      logoKey: form.logoKey,
      buttonText: form.buttonText || "Learn More",
      buttonActionType: form.buttonActionType,
      buttonDestination: form.buttonDestination || "https://appstore.tonygists.name.ng",
      emailSubject: form.emailSubject,
      popupStatus: form.popupStatus,
      displayDelay: form.displayDelay,
      displayFrequency: form.displayFrequency,
      startDate: localDateTimeInputToIso(form.startDateLocal),
      endDate: localDateTimeInputToIso(form.endDateLocal),
      backgroundColor: form.backgroundColor,
      buttonColor: form.buttonColor,
      buttonTextColor: form.buttonTextColor,
      textColor: form.textColor,
      fontFamily: form.fontFamily,
      borderRadius: form.borderRadius,
      popupWidth: form.popupWidth,
      popupMaxHeight: form.popupMaxHeight,
      overlayOpacity: form.overlayOpacity,
      showBusinessHeader: form.showBusinessHeader,
      openInNewTab: form.openInNewTab,
      closeOnBackdrop: form.closeOnBackdrop,
      closeOnEscape: form.closeOnEscape,
      createdAt: editingPopup?.createdAt || nowIso,
      updatedAt: nowIso,
      version: editingPopup?.version || 1,
    };
  }, [editingPopup, form]);

  const openCreateEditor = () => {
    setEditingPopup(null);
    setForm(createInitialFormState(null));
    setLocalBannerMsg(null);
    setMode("editor");
  };

  const openEditEditor = (popup: WebsitePopup) => {
    setEditingPopup(popup);
    setForm(createInitialFormState(popup));
    setLocalBannerMsg(null);
    setMode("editor");
  };

  const handleImageUpload = async (file: File | null, kind: "banner" | "logo") => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      notify(false, "Image exceeds 5 MB maximum upload limit.");
      return;
    }

    if (kind === "banner") setUploadingBanner(true);
    else setUploadingLogo(true);
    setLocalBannerMsg(null);

    try {
      const headers = await getClientAuthHeaders();
      const formData = new FormData();
      formData.append("file", file);
      formData.append("kind", kind);
      formData.append("popupId", editingPopup?.id || "draft");

      const res = await fetch("/api/admin/popups/upload-image", {
        method: "POST",
        headers,
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.url) {
        throw new Error(data?.message || "Failed to upload image.");
      }

      if (kind === "banner") {
        setForm((prev) => ({
          ...prev,
          bannerImage: data.url,
          bannerImageKey: data.storagePath || "",
        }));
      } else {
        setForm((prev) => ({
          ...prev,
          logo: data.url,
          logoKey: data.storagePath || "",
        }));
      }
      notify(true, `${kind === "banner" ? "Promotional banner" : "Business logo"} uploaded to cloud storage.`);
    } catch (err: any) {
      notify(false, err?.message || "Image upload failed.");
    } finally {
      if (kind === "banner") setUploadingBanner(false);
      else setUploadingLogo(false);
    }
  };

  const handleSaveForm = async (targetStatus: PopupStatus) => {
    if (!form.title.trim()) {
      notify(false, "Please enter a popup title.");
      return;
    }
    if (!form.headline.trim()) {
      notify(false, "Please enter a promotional headline.");
      return;
    }
    if (!form.buttonText.trim()) {
      notify(false, "Please enter CTA button text.");
      return;
    }

    const destCheck = sanitizeButtonDestination(form.buttonActionType, form.buttonDestination);
    if (!destCheck.valid) {
      notify(false, destCheck.error || "Please enter a valid CTA button destination.");
      return;
    }

    const startIso = localDateTimeInputToIso(form.startDateLocal);
    const endIso = localDateTimeInputToIso(form.endDateLocal);
    if (startIso && endIso && Date.parse(endIso) <= Date.parse(startIso)) {
      notify(false, "Expiration date must be after the start date.");
      return;
    }

    setSaving(true);
    setLocalBannerMsg(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const payload = {
        title: form.title.trim(),
        businessName: form.businessName.trim() || "Tonygists App Store",
        headline: form.headline.trim(),
        description: form.description.trim(),
        bannerImage: form.bannerImage.trim() || DEFAULT_POPUP_BANNER_URL,
        bannerImageKey: form.bannerImageKey,
        logo: form.logo.trim(),
        logoKey: form.logoKey,
        buttonText: form.buttonText.trim(),
        buttonActionType: form.buttonActionType,
        buttonDestination: destCheck.sanitized,
        emailSubject: form.emailSubject.trim(),
        popupStatus: targetStatus,
        displayDelay: Number(form.displayDelay) || 0,
        displayFrequency: form.displayFrequency,
        startDate: startIso,
        endDate: endIso,
        backgroundColor: form.backgroundColor,
        buttonColor: form.buttonColor,
        buttonTextColor: form.buttonTextColor,
        textColor: form.textColor,
        fontFamily: form.fontFamily,
        borderRadius: Number(form.borderRadius) || 0,
        popupWidth: Number(form.popupWidth) || 560,
        popupMaxHeight: Number(form.popupMaxHeight) || 90,
        overlayOpacity: Number(form.overlayOpacity) || 68,
        showBusinessHeader: form.showBusinessHeader,
        openInNewTab: form.openInNewTab,
        closeOnBackdrop: form.closeOnBackdrop,
        closeOnEscape: form.closeOnEscape,
      };

      const isEdit = Boolean(editingPopup?.id);
      const url = isEdit
        ? `/api/admin/popups/${encodeURIComponent(editingPopup!.id)}`
        : "/api/admin/popups";
      const res = await fetch(url, {
        method: isEdit ? "PUT" : "POST",
        headers,
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || "Failed to save popup.");
      }

      broadcastPopupSyncSignal();
      await fetchPopups();
      setMode("list");
      setEditingPopup(null);
      notify(
        true,
        data?.message ||
          (targetStatus === "published"
            ? "Popup saved and published live to the public website."
            : targetStatus === "disabled"
              ? "Popup saved and disabled."
              : "Popup saved as draft.")
      );
    } catch (err: any) {
      notify(false, err?.message || "Error saving popup to database.");
    } finally {
      setSaving(false);
    }
  };

  const handlePublishOrDisable = async (popup: WebsitePopup, action: "publish" | "disable") => {
    setBusyRowId(popup.id);
    setLocalBannerMsg(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch(`/api/admin/popups/${encodeURIComponent(popup.id)}/${action}`, {
        method: "POST",
        headers,
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || `Failed to ${action} popup.`);
      }
      broadcastPopupSyncSignal();
      await fetchPopups();
      notify(true, data?.message || `Popup ${action === "publish" ? "published" : "disabled"}.`);
    } catch (err: any) {
      notify(false, err?.message || `Could not ${action} popup.`);
    } finally {
      setBusyRowId(null);
    }
  };

  const handleDuplicate = async (popup: WebsitePopup) => {
    setBusyRowId(popup.id);
    setLocalBannerMsg(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch(`/api/admin/popups/${encodeURIComponent(popup.id)}/duplicate`, {
        method: "POST",
        headers,
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || "Failed to duplicate popup.");
      }
      await fetchPopups();
      notify(true, data?.message || `Duplicated "${popup.title}".`);
    } catch (err: any) {
      notify(false, err?.message || "Could not duplicate popup.");
    } finally {
      setBusyRowId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setBusyRowId(target.id);
    setLocalBannerMsg(null);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/admin/popups/${encodeURIComponent(target.id)}`, {
        method: "DELETE",
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || "Failed to delete popup.");
      }
      setDeleteTarget(null);
      broadcastPopupSyncSignal();
      await fetchPopups();
      notify(true, data?.message || `Popup "${target.title}" deleted.`);
    } catch (err: any) {
      notify(false, err?.message || "Could not delete popup.");
    } finally {
      setBusyRowId(null);
    }
  };

  return (
    <div className="space-y-6" id="popup-management-module">
      {/* Top Action Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Popup Management
            </h2>
            <span className="px-2.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 text-[11px] font-bold">
              Live Database Sync
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Create, schedule, preview, and publish responsive promotional popups displayed live on the public website.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {mode === "editor" ? (
            <button
              type="button"
              onClick={() => {
                setMode("list");
                setEditingPopup(null);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Popups
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setShowInstallGuide((prev) => !prev)}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Info className="w-4 h-4 text-indigo-500" />
                Live Sync Guide
              </button>
              <button
                type="button"
                onClick={fetchPopups}
                disabled={loading}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={openCreateEditor}
                id="create-popup-btn"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Create Popup
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {localBannerMsg && (
        <div
          className={`rounded-xl px-4 py-3 border text-xs font-semibold flex items-center justify-between gap-3 ${
            localBannerMsg.ok
              ? "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800/70 dark:text-emerald-300"
              : "bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800/70 dark:text-rose-300"
          }`}
        >
          <div className="flex items-center gap-2">
            {localBannerMsg.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{localBannerMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setLocalBannerMsg(null)}
            aria-label="Dismiss notification"
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Optional Live Sync & Architecture Guide */}
      {showInstallGuide && mode === "list" && (
        <div className="bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-900 dark:text-white text-sm">
              How Automatic Public Website Synchronization Works
            </h3>
            <button
              type="button"
              onClick={() => setShowInstallGuide(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-1">
              <p className="font-bold text-slate-900 dark:text-white">1. Persistent Cloud Storage</p>
              <p>
                Every popup configuration is saved in the <code className="font-mono text-[11px]">website_popups</code> database table and uploaded banners/logos are stored in R2 under <code className="font-mono text-[11px]">/uploads/popups/</code>.
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-1">
              <p className="font-bold text-slate-900 dark:text-white">2. Zero-Redeploy Updates</p>
              <p>
                When you publish, edit, disable, or delete a popup, the public endpoint <code className="font-mono text-[11px]">/api/popups/public/active</code> reflects the change immediately with <code className="font-mono text-[11px]">no-store</code> headers and live polling.
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-1">
              <p className="font-bold text-slate-900 dark:text-white">3. Schedule & Visitor Rules</p>
              <p>
                Only popups with status <strong>Published</strong> inside their optional start/expiration window are sent to visitors. Draft, disabled, scheduled, and expired campaigns stay hidden.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* LISTING DASHBOARD VIEW */}
      {mode === "list" && (
        <div className="space-y-5">
          {/* Summary Stats Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Total Popups
              </span>
              <p className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {stats.total}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Live Published
              </span>
              <p className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {stats.published}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                Drafts & Scheduled
              </span>
              <p className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {stats.draftOrScheduled}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Disabled & Expired
              </span>
              <p className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {stats.disabledOrExpired}
              </p>
            </div>
          </div>

          {/* Search & Status Filter Toolbar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by popup name, headline, or CTA destination..."
                aria-label="Search popups"
                className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(["all", "published", "draft", "scheduled", "expired", "disabled"] as FilterStatus[]).map(
                (st) => {
                  const active = statusFilter === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize transition-colors cursor-pointer ${
                        active
                          ? "bg-indigo-600 text-white"
                          : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {st}
                    </button>
                  );
                }
              )}
            </div>
          </div>

          {/* Popups Table / Empty State */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            {loading && popups.length === 0 ? (
              <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
                Loading promotional popups...
              </div>
            ) : filteredPopups.length === 0 ? (
              <div className="py-16 px-6 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
                  <Sparkles className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {popups.length === 0 ? "No promotional popups created yet" : "No popups match your filter"}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {popups.length === 0
                    ? "Create your first responsive promotional popup to showcase announcements, seasonal offers, or direct contact CTAs to visitors."
                    : "Try clearing the search term or selecting All statuses."}
                </p>
                {popups.length === 0 && (
                  <button
                    type="button"
                    onClick={openCreateEditor}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Create First Popup
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-3.5 px-4">Popup & Headline</th>
                      <th className="py-3.5 px-3">Status</th>
                      <th className="py-3.5 px-3">Start Date</th>
                      <th className="py-3.5 px-3">Expiration Date</th>
                      <th className="py-3.5 px-3">Last Updated</th>
                      <th className="py-3.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {filteredPopups.map((popup) => {
                      const effStatus = popup.effectiveStatus || "draft";
                      const badge = getStatusBadgeMeta(effStatus);
                      const isBusy = busyRowId === popup.id;
                      const isPublishedState = popup.popupStatus === "published";

                      return (
                        <tr
                          key={popup.id}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                        >
                          <td className="py-3.5 px-4 min-w-[260px]">
                            <div className="flex items-center gap-3">
                              <div className="w-20 h-12 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0">
                                <img
                                  src={sanitizePopupImageUrl(popup.bannerImage) || DEFAULT_POPUP_BANNER_URL}
                                  alt={popup.title}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 dark:text-white truncate">
                                  {popup.title}
                                </div>
                                <div className="text-slate-500 dark:text-slate-400 truncate max-w-xs">
                                  {popup.headline}
                                </div>
                                <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                                  <span className="inline-flex items-center gap-1 capitalize">
                                    {popup.buttonActionType === "email" ? (
                                      <Mail className="w-3 h-3" />
                                    ) : popup.buttonActionType === "phone" ? (
                                      <PhoneCall className="w-3 h-3" />
                                    ) : (
                                      <Globe className="w-3 h-3" />
                                    )}
                                    {popup.buttonText}
                                  </span>
                                  <span>•</span>
                                  <span>{popup.displayDelay}s delay</span>
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-[11px] font-bold ${badge.classes}`}
                            >
                              {badge.label}
                            </span>
                          </td>

                          <td className="py-3.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                            {popup.startDate ? formatLagosDateTime(popup.startDate) : "Immediate"}
                          </td>

                          <td className="py-3.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300 tabular-nums">
                            {popup.endDate ? formatLagosDateTime(popup.endDate) : "No expiration"}
                          </td>

                          <td className="py-3.5 px-3 whitespace-nowrap text-slate-500 dark:text-slate-400 tabular-nums">
                            <div>{formatLagosDateTime(popup.updatedAt)}</div>
                            {popup.updatedBy ? (
                              <div className="text-[10px] text-slate-400 truncate max-w-[140px]">
                                {popup.updatedBy}
                              </div>
                            ) : null}
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditEditor(popup)}
                                disabled={isBusy}
                                title="Edit Popup"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                Edit
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setPreviewDevice("desktop");
                                  setPreviewPopup(popup);
                                }}
                                disabled={isBusy}
                                title="Preview Popup"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Preview
                              </button>

                              {isPublishedState ? (
                                <button
                                  type="button"
                                  onClick={() => handlePublishOrDisable(popup, "disable")}
                                  disabled={isBusy}
                                  title="Disable Popup"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-950/70 text-amber-700 dark:text-amber-300 font-semibold cursor-pointer"
                                >
                                  <PauseCircle className="w-3.5 h-3.5" />
                                  Disable
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handlePublishOrDisable(popup, "publish")}
                                  disabled={isBusy}
                                  title="Publish Popup"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 font-semibold cursor-pointer"
                                >
                                  <PlayCircle className="w-3.5 h-3.5" />
                                  Publish
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handleDuplicate(popup)}
                                disabled={isBusy}
                                title="Duplicate Popup"
                                aria-label={`Duplicate ${popup.title}`}
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                onClick={() => setDeleteTarget(popup)}
                                disabled={isBusy}
                                title="Delete Popup"
                                aria-label={`Delete ${popup.title}`}
                                className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CREATE / EDIT POPUP EDITOR VIEW */}
      {mode === "editor" && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Form Controls (7 columns on xl) */}
          <div className="xl:col-span-7 space-y-5">
            {/* Section 1: Identity & Copy */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Content & Promotional Messaging
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="popup-title-input"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Popup Title (Admin Label) *
                  </label>
                  <input
                    id="popup-title-input"
                    type="text"
                    maxLength={140}
                    value={form.title}
                    onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder="e.g. Holiday Flash Promotion"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="popup-business-input"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Business Name
                  </label>
                  <input
                    id="popup-business-input"
                    type="text"
                    maxLength={120}
                    value={form.businessName}
                    onChange={(e) => setForm((p) => ({ ...p, businessName: e.target.value }))}
                    placeholder="Tonygists App Store"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="popup-headline-input"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Promotional Headline *
                </label>
                <input
                  id="popup-headline-input"
                  type="text"
                  maxLength={200}
                  value={form.headline}
                  onChange={(e) => setForm((p) => ({ ...p, headline: e.target.value }))}
                  placeholder="Enter the bold headline shown to visitors"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label
                  htmlFor="popup-description-input"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Promotional Description
                </label>
                <textarea
                  id="popup-description-input"
                  rows={3}
                  maxLength={1000}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Supporting offer text displayed below the headline..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.showBusinessHeader}
                  onChange={(e) => setForm((p) => ({ ...p, showBusinessHeader: e.target.checked }))}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Show Business Name & Logo Header above Headline
              </label>
            </div>

            {/* Section 2: Banner & Logo Uploads */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Promotional Banner & Logo Media
              </h3>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="popup-banner-url"
                    className="text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Promotional Banner Image
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        bannerImage: DEFAULT_POPUP_BANNER_URL,
                        bannerImageKey: "",
                      }))
                    }
                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    Use Default Festive Banner
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="popup-banner-url"
                    type="text"
                    value={form.bannerImage}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        bannerImage: e.target.value,
                        bannerImageKey: "",
                      }))
                    }
                    placeholder="/assets/promo-popup-banner.jpg or https://..."
                    className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />

                  <label className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-bold cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingBanner ? "Uploading..." : "Upload Banner"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                      className="hidden"
                      disabled={uploadingBanner}
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        e.target.value = "";
                        handleImageUpload(f, "banner");
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="popup-logo-url"
                    className="text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Business Logo (Optional)
                  </label>
                  {form.logo && (
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, logo: "", logoKey: "" }))}
                      className="text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                    >
                      Remove Logo
                    </button>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="popup-logo-url"
                    type="text"
                    value={form.logo}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        logo: e.target.value,
                        logoKey: "",
                      }))
                    }
                    placeholder="https://... or upload logo image"
                    className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />

                  <label className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0">
                    <ImageIcon className="w-3.5 h-3.5" />
                    {uploadingLogo ? "Uploading..." : "Upload Logo"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                      className="hidden"
                      disabled={uploadingLogo}
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        e.target.value = "";
                        handleImageUpload(f, "logo");
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>

            {/* Section 3: CTA Button Configuration */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Call-To-Action (CTA) Destination
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="popup-cta-text"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    CTA Button Text *
                  </label>
                  <input
                    id="popup-cta-text"
                    type="text"
                    maxLength={60}
                    value={form.buttonText}
                    onChange={(e) => setForm((p) => ({ ...p, buttonText: e.target.value }))}
                    placeholder="Explore Featured Apps"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="popup-action-type"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Button Action Type
                  </label>
                  <select
                    id="popup-action-type"
                    value={form.buttonActionType}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        buttonActionType: e.target.value as PopupActionType,
                      }))
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="website">Website URL</option>
                    <option value="email">Email Address</option>
                    <option value="phone">Phone Number</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="popup-destination-input"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {form.buttonActionType === "email"
                    ? "Destination Email Address *"
                    : form.buttonActionType === "phone"
                      ? "Destination Telephone Number *"
                      : "Destination Website URL *"}
                </label>
                <input
                  id="popup-destination-input"
                  type="text"
                  value={form.buttonDestination}
                  onChange={(e) => setForm((p) => ({ ...p, buttonDestination: e.target.value }))}
                  placeholder={
                    form.buttonActionType === "email"
                      ? "support@tonygists.name.ng"
                      : form.buttonActionType === "phone"
                        ? "+2348000000000"
                        : "https://appstore.tonygists.name.ng"
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              {form.buttonActionType === "email" && (
                <div>
                  <label
                    htmlFor="popup-email-subject"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Pre-filled Email Subject (Optional)
                  </label>
                  <input
                    id="popup-email-subject"
                    type="text"
                    maxLength={160}
                    value={form.emailSubject}
                    onChange={(e) => setForm((p) => ({ ...p, emailSubject: e.target.value }))}
                    placeholder="Promotional Offer Inquiry"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              {form.buttonActionType === "website" && (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.openInNewTab}
                    onChange={(e) => setForm((p) => ({ ...p, openInNewTab: e.target.checked }))}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Open website link in a new browser tab
                </label>
              )}
            </div>

            {/* Section 4: Styling & Layout Dimensions */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Visual Styling & Dimensions
              </h3>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { key: "backgroundColor" as const, label: "Card Background", id: "pop-col-bg" },
                  { key: "textColor" as const, label: "Text Color", id: "pop-col-text" },
                  { key: "buttonColor" as const, label: "Button Color", id: "pop-col-btn" },
                  { key: "buttonTextColor" as const, label: "Button Text", id: "pop-col-btntxt" },
                ].map((item) => (
                  <div key={item.key}>
                    <label
                      htmlFor={item.id}
                      className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                    >
                      {item.label}
                    </label>
                    <div className="flex items-center gap-1.5 border border-slate-200 dark:border-slate-700 rounded-xl px-2 py-1.5 bg-slate-50 dark:bg-slate-950">
                      <input
                        id={item.id}
                        type="color"
                        value={form[item.key]}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, [item.key]: e.target.value }))
                        }
                        className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent p-0"
                      />
                      <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 uppercase">
                        {form[item.key]}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="popup-font-select"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Font Family
                  </label>
                  <select
                    id="popup-font-select"
                    value={form.fontFamily}
                    onChange={(e) => setForm((p) => ({ ...p, fontFamily: e.target.value }))}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  >
                    {POPUP_FONT_FAMILIES.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="popup-radius-input"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Border Radius ({form.borderRadius}px)
                  </label>
                  <input
                    id="popup-radius-input"
                    type="range"
                    min={0}
                    max={48}
                    value={form.borderRadius}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, borderRadius: Number(e.target.value) }))
                    }
                    className="w-full accent-indigo-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="popup-width-input"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Desktop Width (px)
                  </label>
                  <input
                    id="popup-width-input"
                    type="number"
                    min={300}
                    max={880}
                    value={form.popupWidth}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, popupWidth: Number(e.target.value) }))
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="popup-height-input"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Max Height (vh %)
                  </label>
                  <input
                    id="popup-height-input"
                    type="number"
                    min={40}
                    max={96}
                    value={form.popupMaxHeight}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, popupMaxHeight: Number(e.target.value) }))
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="popup-overlay-input"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Backdrop Opacity ({form.overlayOpacity}%)
                  </label>
                  <input
                    id="popup-overlay-input"
                    type="range"
                    min={10}
                    max={95}
                    value={form.overlayOpacity}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, overlayOpacity: Number(e.target.value) }))
                    }
                    className="w-full accent-indigo-600 mt-2"
                  />
                </div>
              </div>
            </div>

            {/* Section 5: Display Timing & Scheduling */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-indigo-500" />
                Display Delay, Frequency & Schedule
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="popup-delay-input"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Display Delay (Seconds)
                  </label>
                  <input
                    id="popup-delay-input"
                    type="number"
                    min={0}
                    max={120}
                    value={form.displayDelay}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, displayDelay: Number(e.target.value) }))
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="popup-frequency-select"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Display Frequency
                  </label>
                  <select
                    id="popup-frequency-select"
                    value={form.displayFrequency}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        displayFrequency: e.target.value as PopupDisplayFrequency,
                      }))
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  >
                    {POPUP_DISPLAY_FREQUENCY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="popup-start-date"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Start Date & Time (Optional)
                  </label>
                  <input
                    id="popup-start-date"
                    type="datetime-local"
                    value={form.startDateLocal}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, startDateLocal: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label
                    htmlFor="popup-end-date"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Expiration Date & Time (Optional)
                  </label>
                  <input
                    id="popup-end-date"
                    type="datetime-local"
                    value={form.endDateLocal}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, endDateLocal: e.target.value }))
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.closeOnBackdrop}
                    onChange={(e) => setForm((p) => ({ ...p, closeOnBackdrop: e.target.checked }))}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Close when clicking backdrop overlay
                </label>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.closeOnEscape}
                    onChange={(e) => setForm((p) => ({ ...p, closeOnEscape: e.target.checked }))}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Close when pressing Escape key
                </label>
              </div>
            </div>

            {/* Editor Footer Action Bar */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewDevice(liveSplitDevice);
                    setPreviewPopup(liveFormPopupPreview);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Eye className="w-4 h-4" />
                  Fullscreen Preview
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {editingPopup && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveForm("disabled")}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <PauseCircle className="w-4 h-4" />
                    Save & Disable
                  </button>
                )}

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveForm("draft")}
                  id="popup-save-draft-btn"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {saving ? "Saving..." : "Save as Draft"}
                </button>

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveForm("published")}
                  id="popup-publish-btn"
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  <PlayCircle className="w-4 h-4" />
                  {saving ? "Publishing..." : editingPopup ? "Update & Publish" : "Publish Popup"}
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Live Interactive Preview Panel */}
          <div className="xl:col-span-5 xl:sticky xl:top-6 space-y-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    Live Responsive Preview
                  </h4>
                  <p className="text-[11px] text-slate-400">
                    Updates instantly as you customize copy, media, and styling.
                  </p>
                </div>

                <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-1 bg-slate-50 dark:bg-slate-950">
                  <button
                    type="button"
                    onClick={() => setLiveSplitDevice("desktop")}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      liveSplitDevice === "desktop"
                        ? "bg-indigo-600 text-white"
                        : "text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    Desktop
                  </button>
                  <button
                    type="button"
                    onClick={() => setLiveSplitDevice("mobile")}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                      liveSplitDevice === "mobile"
                        ? "bg-indigo-600 text-white"
                        : "text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    Mobile
                  </button>
                </div>
              </div>

              <PromoPopupModalCard
                popup={liveFormPopupPreview}
                isOpen={true}
                isPreview={true}
                previewMode={liveSplitDevice}
                onClose={() => {}}
                onCtaClick={() => {}}
              />
            </div>
          </div>
        </div>
      )}

      {/* FULLSCREEN PREVIEW MODAL (Desktop & Mobile Modes) */}
      {previewPopup && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/80 backdrop-blur-sm flex flex-col p-4 sm:p-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Popup Preview Mode"
        >
          <div className="max-w-4xl w-full mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 mb-4 flex flex-wrap items-center justify-between gap-3 shadow-xl">
            <div className="flex items-center gap-2.5">
              <Eye className="w-4 h-4 text-indigo-500" />
              <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                Preview: {previewPopup.title}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-1 bg-slate-50 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setPreviewDevice("desktop")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    previewDevice === "desktop"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  Desktop View
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice("mobile")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    previewDevice === "mobile"
                      ? "bg-indigo-600 text-white"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  Mobile View
                </button>
              </div>

              <button
                type="button"
                onClick={() => setPreviewPopup(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-bold cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>

          <div className="max-w-4xl w-full mx-auto flex-1 flex items-center justify-center">
            <PromoPopupModalCard
              popup={previewPopup}
              isOpen={true}
              isPreview={true}
              previewMode={previewDevice}
              onClose={() => setPreviewPopup(null)}
            />
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[140] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Popup Deletion"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Delete Promotional Popup?
                </h4>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Are you sure you want to permanently delete <strong>{deleteTarget.title}</strong>? If this popup is currently live on the public website, it will be removed immediately.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={busyRowId === deleteTarget.id}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={busyRowId === deleteTarget.id}
                id="confirm-delete-popup-btn"
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {busyRowId === deleteTarget.id ? "Deleting..." : "Delete Popup"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
