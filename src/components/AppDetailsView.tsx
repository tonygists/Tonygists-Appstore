/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { 
  ArrowLeft, 
  Download, 
  Star, 
  Info, 
  ShieldCheck, 
  ShieldAlert,
  Clock, 
  Database, 
  Smartphone, 
  Globe, 
  Mail, 
  AlertTriangle, 
  Heart, 
  BookmarkCheck,
  CheckCircle,
  Share2,
  Lock,
  Pause,
  Play,
  Trash2,
  ExternalLink,
  RefreshCw,
  Image as ImageIcon,
  Copy,
  X,
  Sparkles,
  Loader2,
  Check
} from "lucide-react";
import { AppDetails, AppCategory, UserProfile, normalizeStoreCategory } from "../types";
import { toggleWishlist, recordDownload, isValidPermanentImageUrl, toPermanentHttpsUrl, submitFraudReport, uploadFileToLocalServer, db, getInitialReleaseDate, getLastUpdatedDate, formatDateString } from "../firebase";
import { useDownload } from "../context/DownloadContext";
import ReviewSection from "./ReviewSection";
import AppIcon from "./AppIcon";
import { motion, AnimatePresence } from "motion/react";

interface AppDetailsViewProps {
  app: AppDetails;
  allApps: AppDetails[];
  userProfile: UserProfile | null;
  onBack: () => void;
  onSelectApp: (appId: string) => void;
  onUpdateProfile: (updatedProfile: UserProfile) => void;
  onPurchaseRequest?: (app: any) => void;
  exchangeRate?: number;
}

export default function AppDetailsView({
  app,
  allApps,
  userProfile,
  onBack,
  onSelectApp,
  onUpdateProfile,
  exchangeRate = 1400
}: AppDetailsViewProps) {
  const { t } = useTranslation();
  const {
    downloads,
    getAppStatus,
    startDownload,
    downloadApkDirectly,
    pauseDownload,
    resumeDownload,
    cancelDownload,
    launchInstaller,
    uninstallApp,
    launchInstalledApp,
    refreshAppState,
  } = useDownload();

  const [liveApp, setLiveApp] = useState<AppDetails | null>(null);
  const displayApp: AppDetails = liveApp && liveApp.id === app.id ? liveApp : app;

  const pickNonBlank = (...vals: unknown[]): string => {
    for (const v of vals) {
      if (typeof v === "string" && v.trim().length > 0) return v.trim();
    }
    return "";
  };

  const resolvedMinAndroid =
    pickNonBlank(
      displayApp.minAndroid,
      (displayApp as any).min_android,
      (displayApp as any).minSdk,
      app.minAndroid,
      (app as any).min_android
    ) || "Android 8.0 (Oreo)";

  const resolvedTargetAndroid =
    pickNonBlank(
      displayApp.targetAndroid,
      (displayApp as any).target_android,
      (displayApp as any).targetSdk,
      app.targetAndroid,
      (app as any).target_android
    ) || "Android 14 (U)";

  const dlItem = downloads[displayApp.id];
  const appStatus = getAppStatus(displayApp);

  const [localDownloadsCount, setLocalDownloadsCount] = useState(displayApp.downloadsCount || 0);
  const [wishlistNotice, setWishlistNotice] = useState<string | null>(null);

  useEffect(() => {
    setLiveApp(null);
    let cancelled = false;
    fetch(`/api/apps/${encodeURIComponent(app.id)}?t=${Date.now()}`, {
      cache: "no-store",
      headers: { "Cache-Control": "no-cache, no-store, must-revalidate", "Pragma": "no-cache" }
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const fresh = data.app || (data.id ? data : null);
        if (fresh && fresh.id) {
          setLiveApp((prev) => ({ ...app, ...(prev || {}), ...fresh }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [app.id]);

  useEffect(() => {
    setLocalDownloadsCount(prev => Math.max(prev, displayApp.downloadsCount || 0));
  }, [displayApp.id, displayApp.downloadsCount]);

  useEffect(() => {
    const handleDownloadUpdated = (e: any) => {
      if (e.detail && (e.detail.appId === app.id || e.detail.appId === (app as any).slug || e.detail.appId === (app as any).packageName)) {
        if (typeof e.detail.downloadsCount === "number") {
          setLocalDownloadsCount(prev => Math.max(prev, e.detail.downloadsCount));
        }
      }
    };
    window.addEventListener("tonygists_download_updated", handleDownloadUpdated);
    return () => window.removeEventListener("tonygists_download_updated", handleDownloadUpdated);
  }, [app.id, (app as any).slug, (app as any).packageName]);

  const handleStartDownload = async () => {
    await startDownload(app);
  };

  const handleDirectDownload = async () => {
    await downloadApkDirectly(app);
  };

  // Launch Error Modal State
  const [launchErrorDialog, setLaunchErrorDialog] = useState<{
    title: string;
    message: string;
    error?: string;
    packageName: string;
  } | null>(null);

  // Automatically refresh device installation status on mount and when window regains focus
  useEffect(() => {
    refreshAppState(app.id);

    const handleFocus = () => {
      refreshAppState(app.id);
    };
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [app.id]);

  const handleLaunchApp = (targetApp: AppDetails) => {
    setLaunchErrorDialog(null);
    const result = launchInstalledApp(targetApp);
    if (!result.success) {
      setLaunchErrorDialog({
        title: "Unable to Open Application",
        message: result.message || "Unable to open app. This application has no launcher activity.",
        error: result.error,
        packageName: result.packageName
      });
    }
  };

  const [reportSubmitted, setReportSubmitted] = useState(false);
  const [showReportForm, setShowReportForm] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [failedImageUrls, setFailedImageUrls] = useState<Set<string>>(new Set());

  // Fraud Report Form Fields
  const [reporterName, setReporterName] = useState("");
  const [reporterEmail, setReporterEmail] = useState("");
  const [reportReason, setReportReason] = useState<string>("Malware");
  const [reportDescription, setReportDescription] = useState("");
  const [reportScreenshot, setReportScreenshot] = useState<File | null>(null);
  const [reportScreenshotPreview, setReportScreenshotPreview] = useState<string>("");
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [submittedReportId, setSubmittedReportId] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);

  // Accordion details toggle states
  const [showPermissions, setShowPermissions] = useState(false);
  const [showDataSafety, setShowDataSafety] = useState(false);

  useEffect(() => {
    // Reset state on app ID change
    setReportSubmitted(false);
    setShowReportForm(false);
    setFailedImageUrls(new Set());
    setReportDescription("");
    setReportScreenshot(null);
    setReportScreenshotPreview("");
    setReportError(null);
  }, [app.id]);

  const handleImageError = (url: string) => {
    if (!url) return;
    console.warn("[Screenshot Error] Failed to load image from URL:", url);
    setFailedImageUrls((prev) => {
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  const rawScreenshotsList: string[] = (() => {
    if (Array.isArray(app.screenshots) && app.screenshots.length > 0) return app.screenshots;
    if (Array.isArray((app as any).screenshotUrls) && (app as any).screenshotUrls.length > 0) return (app as any).screenshotUrls;
    if (Array.isArray((app as any).screenshotsUrls) && (app as any).screenshotsUrls.length > 0) return (app as any).screenshotsUrls;
    if (typeof (app as any).screenshot === "string" && (app as any).screenshot) return [(app as any).screenshot];
    return [];
  })();

  const allScreenshots = rawScreenshotsList
    .filter((s) => typeof s === "string" && s.trim().length > 0)
    .map(toPermanentHttpsUrl)
    .filter(isValidPermanentImageUrl);

  const validScreenshots = allScreenshots.filter((url) => !failedImageUrls.has(url));

  const isPurchased = true;
  const canDownload = true;
  const isWishlisted = userProfile?.wishlist?.includes(app.id) ?? false;

  async function handleWishlistToggle() {
    if (!userProfile) {
      setWishlistNotice(t("Please sign in to manage your wishlist.", "Please sign in to manage your wishlist."));
      setTimeout(() => setWishlistNotice(null), 4000);
      return;
    }
    try {
      const updated = await toggleWishlist(userProfile.uid, displayApp.id, isWishlisted);
      if (updated) {
        onUpdateProfile(updated);
      }
    } catch (e) {
      console.error(e);
    }
  }

  const [showShareFallbackModal, setShowShareFallbackModal] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);

  async function handleShare() {
    const shareSlug = (app as any).slug || app.id;
    const origin = typeof window !== "undefined" && window.location?.origin ? window.location.origin : "https://appstore.tonygists.name.ng";
    const shareUrl = `${origin}/app/${shareSlug}`;
    const shareTitle = `${app.name} on Tonygists App Store`;
    const shareText = `Check out ${app.name} on Tonygists App Store:\n${shareUrl}`;

    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl
        });
      } catch (err: any) {
        if (err.name !== "AbortError") {
          console.warn("Native share failed or unhandled error, showing fallback modal:", err);
          setShowShareFallbackModal(true);
        }
      }
    } else {
      setShowShareFallbackModal(true);
    }
  }

  const handleScreenshotFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setReportScreenshot(file);
      setReportScreenshotPreview(URL.createObjectURL(file));
    }
  };

  async function handleReportSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!reportDescription.trim()) return;

    // Rate limiting check
    const lastTime = localStorage.getItem("last_fraud_report_time");
    if (lastTime && Date.now() - parseInt(lastTime, 10) < 60000) {
      setReportError("Please wait a minute before submitting another report.");
      return;
    }

    setReportSubmitting(true);
    setReportError(null);

    try {
      let uploadedScreenshotUrl = "";
      if (reportScreenshot) {
        try {
          uploadedScreenshotUrl = await uploadFileToLocalServer(reportScreenshot);
        } catch (uploadErr) {
          console.warn("Screenshot upload fallback to preview URL:", uploadErr);
        }
      }

      let clientIp = "127.0.0.1";
      try {
        const ipRes = await fetch("https://api.ipify.org?format=json").then(r => r.json()).catch(() => null);
        if (ipRes && ipRes.ip) clientIp = ipRes.ip;
      } catch {}

      const reportData = await submitFraudReport({
        app_id: app.id,
        app_name: app.name,
        reporter_name: reporterName.trim() || (userProfile?.displayName || "Anonymous"),
        email: reporterEmail.trim() || (userProfile?.email || ""),
        reason: reportReason as any,
        description: reportDescription.trim(),
        screenshot_url: uploadedScreenshotUrl || reportScreenshotPreview,
        user_id: userProfile?.uid || "guest",
        ip_address: clientIp,
        device: navigator.platform || navigator.userAgent || "Web Device",
        browser: navigator.vendor || navigator.userAgent || "Web Browser",
        user_agent: navigator.userAgent || "",
        app_version: app.version || "1.0.0"
      });

      localStorage.setItem("last_fraud_report_time", Date.now().toString());
      setSubmittedReportId(reportData.id);
      setReportSubmitted(true);
      setReportDescription("");
      setReportScreenshot(null);
      setReportScreenshotPreview("");
    } catch (err: any) {
      console.error("Failed to submit fraud report:", err);
      setReportError(err?.message || "Failed to submit report. Please try again.");
    } finally {
      setReportSubmitting(false);
    }
  }

  // Filter Related, Similar and developer apps
  const devApps = allApps.filter((a) => a.developer === app.developer && a.id !== app.id);
  const similarApps = allApps.filter((a) => a.category === app.category && a.id !== app.id);
  const relatedApps = allApps.filter((a) => a.id !== app.id && !devApps.includes(a) && !similarApps.includes(a)).slice(0, 3);

  return (
    <div className="w-full max-w-6xl mx-auto my-4 px-3 sm:px-6 space-y-8 animate-fade-in overflow-hidden" id="app-details-root">
      {/* Navigation & Utilities Bar */}
      <div className="flex items-center justify-between" id="details-nav-bar">
        <button
          onClick={onBack}
          className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors bg-slate-100 dark:bg-slate-800 px-4 py-2 rounded-xl"
          id="back-to-listing-btn"
        >
          <ArrowLeft className="h-4 w-4" />
          {t("Back to Catalog", "Back to Catalog")}
        </button>

        <div className="flex gap-2" id="utility-buttons">
          <button
            onClick={handleWishlistToggle}
            className={`p-2.5 rounded-xl border transition-all ${
              isWishlisted
                ? "bg-indigo-50 border-indigo-200 dark:bg-indigo-950/40 dark:border-indigo-900 text-indigo-600"
                : "bg-white border-slate-200 dark:bg-slate-900 dark:border-slate-800 text-slate-500 hover:text-indigo-500 hover:bg-slate-50 dark:hover:bg-slate-800"
            }`}
            id="wishlist-toggle-btn"
            title={isWishlisted ? t("Remove from wishlist", "Remove from wishlist") : t("Add to wishlist", "Add to wishlist")}
          >
            <Heart className={`h-5 w-5 ${isWishlisted ? "fill-current" : ""}`} />
          </button>

          <button
            onClick={handleShare}
            className="p-2.5 rounded-xl bg-white border border-slate-200 dark:bg-slate-900 dark:border-slate-800 text-slate-500 hover:text-indigo-500 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            id="share-btn"
            title={t("Copy Store link", "Copy Store link")}
          >
            <Share2 className="h-5 w-5" />
          </button>
          {isCopied && <span className="absolute right-10 top-16 text-xs bg-indigo-600 text-white px-2 py-1 rounded">{t("Link Copied!", "Link Copied!")}</span>}
        </div>
      </div>

      {wishlistNotice && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center justify-between">
          <span>{wishlistNotice}</span>
          <button onClick={() => setWishlistNotice(null)} className="text-amber-600 hover:underline ml-3">{t("Dismiss", "Dismiss")}</button>
        </div>
      )}

      {/* Feature Graphic / Hero Promotional Banner */}
      <div className="relative h-48 sm:h-72 w-full rounded-3xl overflow-hidden shadow-sm" id="promo-hero-banner">
        {(() => {
          const heroBanner = app.promoBanner || app.featureGraphic || (app as any).featureGraphicUrl || (app as any).featureGraphicStoragePath || (app as any).bannerUrl || (allScreenshots.length > 0 ? allScreenshots[0] : "");
          return heroBanner ? (
            <img
              src={toPermanentHttpsUrl(heroBanner)}
              alt={app.name}
              loading="eager"
              decoding="async"
              onError={(e) => {
                const target = e.currentTarget;
                const src = target.src || "";
                if (src.includes(".jpg") && !src.includes(".png")) {
                  target.src = src.replace(/\.jpe?g/i, ".png");
                } else if (src.includes(".png") && !src.includes(".jpg")) {
                  target.src = src.replace(/\.png/i, ".jpg");
                } else if (!src.includes(`apps/${app.id}/banner.jpg`)) {
                  target.src = `https://download.tonygists.name.ng/apps/${app.id}/banner.jpg`;
                }
              }}
              className="h-full w-full object-cover filter brightness-[0.7] dark:brightness-[0.55]"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-r from-slate-800 to-indigo-950" />
          );
        })()}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent" />
        <div className="absolute bottom-6 left-6 right-6 flex flex-col sm:flex-row items-start sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <span className="text-[10px] font-black tracking-widest text-indigo-400 bg-indigo-950/60 border border-indigo-900/60 px-2.5 py-1 rounded-full uppercase">
              {t("Featured Graphic", "Featured Graphic")}
            </span>
            <p className="text-sm font-semibold text-slate-200">{app.shortDescription}</p>
          </div>
        </div>
      </div>

      {/* Play Store App Information Grid */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start" id="app-profile-grid">
        
        {/* Profile Card left */}
        <div className="col-span-1 md:col-span-8 space-y-8">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6" id="app-profile-main-card">
            {/* App Icon */}
            <AppIcon app={app} size="xl" className="rounded-3xl shadow-md" />

            {/* App Title metadata */}
            <div className="flex-1 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                  {t(normalizeStoreCategory(displayApp.category), normalizeStoreCategory(displayApp.category))}
                </span>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400">
                  {displayApp.isFree !== false ? t("Free APK", "Free APK") : `$${displayApp.price || 0}`}
                </span>
              </div>

              <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white leading-tight" id="details-app-title">
                {app.name}
              </h2>

              <p className="text-sm text-slate-500 dark:text-gray-400 font-semibold flex items-center gap-1.5 flex-wrap" id="details-app-dev">
                <span>{app.developer || "Tonygists"}</span>
                {app.verifiedDeveloper && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 font-bold px-2 py-0.5 rounded-full">
                    <ShieldCheck className="h-3 w-3" /> {t("Verified Publisher", "Verified Publisher")}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Quick Specifications Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 bg-slate-50 dark:bg-slate-800/40 rounded-2xl text-center" id="specs-strip">
            <div className="border-r border-slate-200/50 dark:border-slate-700/50 py-1">
              <span className="text-xs text-slate-400 dark:text-slate-500 font-bold block">{t("Reviews", "Reviews")}</span>
              <span className="text-base font-black text-slate-800 dark:text-slate-200 flex items-center justify-center gap-0.5 mt-1">
                {Number(displayApp.reviewsCount || 0) > 0 ? (
                  <>
                    {displayApp.averageRating} <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                  </>
                ) : (
                  <span className="text-xs text-slate-500">{t("No reviews yet", "No reviews yet")}</span>
                )}
              </span>
            </div>
            <div className="sm:border-r border-slate-200/50 dark:border-slate-700/50 py-1">
              <span className="text-xs text-slate-400 dark:text-slate-500 font-bold block">{t("Downloads", "Downloads")}</span>
              <span className="text-base font-black text-slate-800 dark:text-slate-200 block mt-1">
                {localDownloadsCount.toLocaleString()}
              </span>
            </div>
            <div className="border-r border-slate-200/50 dark:border-slate-700/50 py-1">
              <span className="text-xs text-slate-400 dark:text-slate-500 font-bold block">{t("File Size", "File Size")}</span>
              <span className="text-base font-black text-slate-800 dark:text-slate-200 block mt-1">
                {pickNonBlank(displayApp.apkSize, (displayApp as any).apkFileSize, (displayApp as any).fileSize) || t("Not specified", "Not specified")}
              </span>
            </div>
            <div className="py-1">
              <span className="text-xs text-slate-400 dark:text-slate-500 font-bold block">{t("Version", "Version")}</span>
              <span className="text-base font-black text-slate-800 dark:text-slate-200 block mt-1">
                {displayApp.version}
              </span>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mt-1">
                {t("Last Updated", "Last Updated")}: <strong className="text-violet-700 dark:text-violet-400 font-bold">{getLastUpdatedDate(displayApp)}</strong>
              </span>
            </div>
          </div>

          {/* Transparent Security & Integrity Status + Download CTA */}
          {(() => {
            const releaseSha = displayApp.apkSha256 || displayApp.releaseItems?.find((r) => r.sha256)?.sha256 || "";
            const hasChecksum = Boolean(releaseSha && releaseSha.trim().length > 0);
            return (
              <div className="space-y-3">
                <div className="p-5 bg-gradient-to-r from-violet-50 to-purple-50 dark:from-violet-950/30 dark:to-purple-950/20 rounded-2xl border border-violet-200/60 dark:border-violet-900/40 flex flex-col md:flex-row items-center justify-between gap-4" id="main-install-banner">
                  <div className="space-y-1.5 text-center md:text-left">
                    <div className="flex flex-wrap items-center justify-center md:justify-start gap-1.5">
                      <span className="text-[10px] font-black text-violet-700 dark:text-violet-300 bg-white/80 dark:bg-slate-900/70 px-2 py-0.5 rounded-full border border-violet-200/60 dark:border-violet-800/60 uppercase tracking-wider">
                        {t("Publisher Provided", "Publisher Provided")}
                      </span>
                      {hasChecksum && (
                        <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full border border-emerald-200/60 dark:border-emerald-800/60 uppercase tracking-wider">
                          {t("SHA-256 Checksum Available", "SHA-256 Checksum Available")}
                        </span>
                      )}
                      {displayApp.verifiedDeveloper && (
                        <span className="text-[10px] font-black text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-full border border-amber-200/60 dark:border-amber-800/60 uppercase tracking-wider">
                          {t("Verified Developer Profile", "Verified Developer Profile")}
                        </span>
                      )}
                    </div>
                    <h4 className="text-sm font-extrabold text-slate-950 dark:text-white">
                      {appStatus === "open"
                        ? t("Application is registered on your device.", "Application is registered on your device.")
                        : appStatus === "failed"
                        ? t("Download unavailable — tap Retry below.", "Download unavailable — tap Retry below.")
                        : `${t("Android APK v", "Android APK v")}${displayApp.version || "1.0.0"} • ${resolvedMinAndroid}+`}
                    </h4>
                    {hasChecksum && (
                      <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 break-all">
                        SHA-256: {releaseSha.slice(0, 24)}...
                      </p>
                    )}
                  </div>

            {/* Dynamic Play Store style controls */}
             <div className="w-full md:w-auto flex flex-col sm:flex-row items-center gap-3" id="download-actions-dashboard">
                   {appStatus === "downloading" && dlItem && (
                     <div className="w-full sm:w-64 space-y-2 bg-slate-100/50 dark:bg-neutral-900/40 p-3 rounded-xl border border-slate-200/20">
                       <div className="flex justify-between items-center text-xs">
                         <span className="font-extrabold text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                           <span className="h-2 w-2 bg-indigo-500 rounded-full animate-ping" />
                           {t("Downloading", "Downloading")} ({dlItem.progress}%)
                         </span>
                         <span className="text-[10px] font-mono text-slate-500">{dlItem.speed}</span>
                       </div>
                       <div className="h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                         <div className="h-full bg-indigo-600 dark:bg-[#D0BCFF] transition-all duration-300" style={{ width: `${dlItem.progress}%` }} />
                       </div>
                       <div className="flex justify-between items-center text-[10px] text-slate-400">
                         <span>{dlItem.timeRemaining || dlItem.speed}</span>
                         <div className="flex gap-2">
                           <button
                             onClick={() => pauseDownload(app.id)}
                             className="px-2 py-0.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 rounded text-slate-700 dark:text-slate-300 font-bold transition-all"
                           >
                             {t("Pause", "Pause")}
                           </button>
                           <button
                             onClick={() => cancelDownload(app.id)}
                             className="px-2 py-0.5 bg-rose-50 dark:bg-rose-950/20 hover:bg-rose-100 text-rose-600 rounded font-bold transition-all"
                           >
                             {t("Cancel", "Cancel")}
                           </button>
                         </div>
                       </div>
                     </div>
                   )}

                   {appStatus === "paused" && dlItem && (
                     <div className="w-full sm:w-64 space-y-2 bg-slate-100/50 dark:bg-neutral-900/40 p-3 rounded-xl border border-slate-200/20">
                       <div className="flex justify-between items-center text-xs">
                         <span className="font-bold text-amber-600 dark:text-amber-400">
                           {t("Paused", "Paused")} ({dlItem.progress}%)
                         </span>
                         <span className="text-[10px] font-mono text-slate-500">{t("Waiting", "Waiting")}</span>
                       </div>
                       <div className="h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                         <div className="h-full bg-amber-500 transition-all duration-300" style={{ width: `${dlItem.progress}%` }} />
                       </div>
                       <div className="flex justify-end gap-2 text-[10px]">
                         <button
                           onClick={() => resumeDownload(app.id)}
                           className="px-2 py-0.5 bg-indigo-600 text-white hover:bg-indigo-700 rounded font-bold transition-all"
                         >
                           {t("Resume", "Resume")}
                         </button>
                         <button
                           onClick={() => cancelDownload(app.id)}
                           className="px-2 py-0.5 bg-rose-50 dark:bg-rose-950/20 hover:bg-rose-100 text-rose-600 rounded font-bold transition-all"
                         >
                           {t("Cancel", "Cancel")}
                         </button>
                       </div>
                     </div>
                   )}

                   {appStatus === "verifying" && (
                     <button
                       disabled
                       className="w-full sm:w-auto px-6 py-3 bg-purple-600/90 text-white rounded-xl text-sm font-black transition-all flex items-center justify-center gap-2 animate-pulse"
                     >
                       <ShieldAlert className="h-4 w-4 animate-spin" /> {t("Verifying SHA-256...", "Verifying SHA-256...")}
                     </button>
                   )}

                   {appStatus === "installing" && (
                     <button
                       onClick={() => launchInstaller(app.id)}
                       className="w-full sm:w-auto px-6 py-3 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-sm font-black transition-all flex items-center justify-center gap-2 animate-pulse"
                     >
                       <RefreshCw className="h-4 w-4 animate-spin" /> {t("Staging Package...", "Staging Package...")}
                     </button>
                   )}

                   {appStatus === "completed" && (
                     <div className="flex items-center gap-2 w-full sm:w-auto">
                       <button
                         onClick={() => launchInstaller(app.id)}
                         className="w-full sm:w-auto px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-black transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-95"
                         id="install-package-modal-btn"
                       >
                         <Smartphone className="h-4 w-4" /> {t("Install on Device", "Install on Device")}
                       </button>
                       <button
                         onClick={() => handleDirectDownload()}
                         className="p-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/60 dark:hover:bg-slate-800 rounded-xl text-slate-700 dark:text-slate-200 transition-colors"
                         title={t("Save APK File", "Save APK File")}
                         id="save-apk-file-btn"
                       >
                         <Download className="h-4 w-4" />
                       </button>
                     </div>
                   )}

                   {appStatus === "open" && (
                     <div className="flex items-center gap-2 w-full sm:w-auto">
                       <button
                         onClick={() => handleLaunchApp(app)}
                         className="flex-1 sm:flex-none px-8 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-black shadow-lg shadow-emerald-500/10 transition-all flex items-center justify-center gap-2 active:scale-95"
                         id="open-app-launch-btn"
                       >
                         <Play className="h-4 w-4 fill-current" /> {t("Open App", "Open App")}
                       </button>
                       <button
                         onClick={() => uninstallApp(app.id)}
                         className="p-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/60 dark:hover:bg-slate-800 rounded-xl text-slate-500 hover:text-rose-500 transition-colors"
                         title="Uninstall Application"
                         id="uninstall-app-btn"
                       >
                         <Trash2 className="h-4 w-4" />
                       </button>
                     </div>
                   )}

                   {appStatus === "failed" && (
                     <div className="flex flex-col sm:flex-row items-center gap-2 w-full sm:w-auto">
                       <span className="text-xs font-bold text-rose-600 dark:text-rose-400">
                         {dlItem?.timeRemaining || "Download failed."}
                       </span>
                       <button
                         onClick={() => handleStartDownload()}
                         className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                         id="retry-apk-download-btn"
                       >
                         <RefreshCw className="h-3.5 w-3.5" /> {t("Retry Download", "Retry Download")}
                       </button>
                     </div>
                   )}

                   {(appStatus === "install" || appStatus === "update") && (
                     <div className="flex items-center gap-2 w-full sm:w-auto">
                       <button
                         onClick={() => handleStartDownload()}
                         className="w-full sm:w-auto px-8 py-3 bg-violet-700 hover:bg-violet-800 text-white rounded-xl text-sm font-bold shadow-lg shadow-violet-600/20 transition-all flex items-center justify-center gap-2 active:scale-95 cursor-pointer"
                         id="apk-download-btn"
                       >
                         <Download className="h-4 w-4" /> {appStatus === "update" ? t("Update APK", "Update APK") : t("Download APK", "Download APK")}
                       </button>
                       <button
                         onClick={() => handleDirectDownload()}
                         className="p-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/60 dark:hover:bg-slate-800 rounded-xl text-slate-500 hover:text-violet-700 dark:hover:text-violet-400 transition-colors cursor-pointer"
                         title={t("Direct Download File", "Direct Download File")}
                         id="direct-apk-download-btn"
                       >
                         <ExternalLink className="h-4 w-4" />
                       </button>
                     </div>
                   )}
             </div>
          </div>

          {/* Transparent Android APK Install Guidance */}
          <div className="px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 flex items-start gap-2.5" id="android-install-guidance">
            <Info className="h-4 w-4 text-violet-600 dark:text-violet-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong>Android Installation Guide:</strong> Because this APK is downloaded directly outside Google Play, Android may ask you to allow <em>&ldquo;Install unknown apps&rdquo;</em> for your browser or file manager. Always review requested permissions below before installing.
            </p>
          </div>
              </div>
            );
          })()}

          {/* Interactive Screen Shots Gallery */}
          <div className="space-y-3" id="screenshot-carousel-gallery">
            <h4 className="text-sm font-bold text-slate-950 dark:text-white">{t("App Screenshots", "App Screenshots")}</h4>
            
            {allScreenshots.length > 0 ? (
              <div 
                className="flex gap-4 overflow-x-auto pb-4 scrollbar-thin scrollbar-thumb-slate-250 dark:scrollbar-thumb-slate-850" 
                id="carousel-canvas"
              >
                {allScreenshots.map((s, idx) => {
                  const isFailed = failedImageUrls.has(s);
                  const validIndex = validScreenshots.indexOf(s);
                  return (
                    <div
                      key={`${s}-${idx}`}
                      onClick={() => {
                        if (!isFailed && validIndex >= 0) {
                          setLightboxIndex(validIndex);
                        }
                      }}
                      className={`relative shrink-0 rounded-2xl overflow-hidden h-72 sm:h-[400px] w-48 sm:w-64 bg-slate-50 dark:bg-slate-900 border border-slate-150 dark:border-slate-800 shadow-sm flex items-center justify-center ${
                        isFailed ? "cursor-default" : "hover:shadow-md cursor-zoom-in group transition-all duration-300 hover:scale-[1.01] hover:border-indigo-500/50"
                      }`}
                    >
                      {isFailed ? (
                        <div className="flex flex-col items-center justify-center p-4 text-center space-y-2 text-slate-400">
                          <ImageIcon className="h-8 w-8 text-slate-400 opacity-60" />
                          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                            {t("Screenshot unavailable", "Screenshot unavailable")}
                          </span>
                        </div>
                      ) : (
                        <>
                          {/* Blurred background underlay to fill spaces beautifully without cropping */}
                          <div 
                            className="absolute inset-0 bg-cover bg-center filter blur-xl opacity-20 select-none pointer-events-none"
                            style={{ backgroundImage: `url(${s})` }}
                          />
                          <img 
                            src={s} 
                            alt={`${app.name} screenshot ${idx + 1}`} 
                            onError={(e) => {
                              const target = e.currentTarget;
                              const currentSrc = target.src || "";
                              if (currentSrc.includes(".jpg") && !currentSrc.includes(".png")) {
                                target.src = currentSrc.replace(/\.jpe?g/i, ".png");
                              } else if (currentSrc.includes(".png") && !currentSrc.includes(".jpg")) {
                                target.src = currentSrc.replace(/\.png/i, ".jpg");
                              } else {
                                handleImageError(s);
                              }
                            }}
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-contain relative z-10" 
                          />
                          <div className="absolute inset-0 bg-black/10 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center z-20">
                            <span className="bg-black/60 backdrop-blur-md text-white text-[10px] px-2.5 py-1.5 rounded-full font-bold">
                              {t("View Full Screen", "View Full Screen")}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-slate-50 dark:bg-slate-800/20 border border-slate-100 dark:border-slate-800/60 rounded-3xl p-8 text-center text-slate-400 dark:text-slate-500 space-y-2">
                <ImageIcon className="h-10 w-10 mx-auto stroke-1 opacity-50" />
                <p className="text-xs font-semibold">{t("Screenshot unavailable", "Screenshot unavailable")}</p>
              </div>
            )}
          </div>

          {/* Exhaustive Description and details */}
          <div className="space-y-4" id="long-description-text">
            <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                {t("Product Overview", "Product Overview")}
              </h3>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line font-medium break-words overflow-hidden">
              {app.description}
            </p>
          </div>

          {/* Key Features */}
          <div className="space-y-4" id="key-features-bullets">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white pb-1.5 border-b border-slate-100 dark:border-slate-800">
              {t("Key Features Checklist", "Key Features Checklist")}
            </h3>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3" id="features-list">
              {(app.keyFeatures || []).map((f, index) => (
                <li key={index} className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400 font-semibold" id={`feature-item-${index}`}>
                  <CheckCircle className="h-4 w-4 text-indigo-500 shrink-0 mt-0.5" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* What's New / Changelog */}
          <div className="space-y-4" id="changelog-release">
            <div className="bg-slate-50 dark:bg-slate-800/30 p-5 rounded-2xl border border-slate-100 dark:border-slate-800/50 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-indigo-500" />
                  {t("What's New in Version", "What's New in Version")} {app.version}
                </h3>
                {app.versionCode && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-200/60 dark:bg-slate-700/60 text-slate-600 dark:text-slate-300 font-bold">
                    Build #{app.versionCode}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
                {t("Released", "Released")}{" "}
                {(() => {
                  const matchedRel = app.releaseItems?.find(
                    (r) => r.versionName === app.version || r.versionCode === app.versionCode
                  );
                  return matchedRel?.releaseDate || app.lastUpdated;
                })()}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed font-semibold font-mono bg-white dark:bg-slate-900/60 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
                {app.changelog || "• Version release update."}
              </p>
            </div>

            {/* Version History list if multiple releases exist */}
            {app.releaseItems && app.releaseItems.length > 1 && (
              <div className="space-y-2 pt-1">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t("Version History", "Version History")}</h4>
                <div className="space-y-2">
                  {app.releaseItems
                    .slice()
                    .sort((a, b) => (b.versionCode || 0) - (a.versionCode || 0))
                    .map((rel) => (
                      <div key={rel.id || rel.versionName} className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 space-y-1 text-xs">
                        <div className="flex items-center justify-between font-bold">
                          <span className="text-indigo-600 dark:text-indigo-400 font-mono">v{rel.versionName} {rel.versionCode ? `(#${rel.versionCode})` : ""}</span>
                          <span className="text-[10px] text-slate-400 font-normal">{rel.releaseDate}</span>
                        </div>
                        {(rel.whatsNew || rel.changelog) && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-pre-line font-mono">{rel.whatsNew || rel.changelog}</p>
                        )}
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>

          {/* Permissions Accordion dropdown */}
          <div className="space-y-3" id="accordion-section">
            {/* Permissions */}
            <div className="border border-slate-100 dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-slate-900" id="accordion-permissions">
              <button
                onClick={() => setShowPermissions(!showPermissions)}
                className="w-full px-5 py-4 flex items-center justify-between text-left text-sm font-bold text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors"
                id="btn-permissions-toggle"
              >
                <span className="flex items-center gap-2">
                  <Smartphone className="h-4 w-4 text-indigo-500" />
                  {t("Required Manifest Permissions", "Required Manifest Permissions")}
                </span>
                <Info className={`h-4 w-4 transition-transform text-slate-400 ${showPermissions ? "rotate-180" : ""}`} />
              </button>

              <AnimatePresence>
                {showPermissions && (
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: "auto" }}
                    exit={{ height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="px-5 pb-5 pt-1 space-y-2 text-xs text-slate-500 border-t border-slate-50 dark:border-slate-850 font-mono" id="permissions-body">
                      {(app.permissionsRequired || []).map((p, idx) => (
                        <div key={idx} className="bg-slate-50 dark:bg-slate-800/40 p-2 rounded-lg border border-slate-100/50 dark:border-slate-800">
                          {p}
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Data Safety */}
            <div className="border border-slate-100 dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-slate-900" id="accordion-datasafety">
              <button
                onClick={() => setShowDataSafety(!showDataSafety)}
                className="w-full px-5 py-4 flex items-center justify-between text-left text-sm font-bold text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors"
                id="btn-datasafety-toggle"
              >
                <span className="flex items-center gap-2">
                  <Database className="h-4 w-4 text-indigo-500" />
                  {t("Data Safety & Encryption", "Data Safety & Encryption")}
                </span>
                <Info className={`h-4 w-4 transition-transform text-slate-400 ${showDataSafety ? "rotate-180" : ""}`} />
              </button>

              <AnimatePresence>
                {showDataSafety && (
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: "auto" }}
                    exit={{ height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="px-5 pb-5 pt-1 space-y-2 text-xs text-slate-500 border-t border-slate-50 dark:border-slate-850" id="datasafety-body">
                      {(app.dataSafety || []).map((d, idx) => (
                        <div key={idx} className="bg-slate-50 dark:bg-slate-800/40 p-2.5 rounded-lg border border-slate-100/50 dark:border-slate-800 flex items-start gap-2 text-slate-600 dark:text-slate-400 font-semibold">
                          <CheckCircle className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span>{d}</span>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Interactive Ratings and Reviews segment */}
          <ReviewSection
            app={app}
            currentUserId={userProfile?.uid}
            currentUserName={userProfile?.displayName}
            currentUserEmail={userProfile?.email}
            currentUserPhoto={userProfile?.photoURL}
            currentUserRole={userProfile?.role}
            onRatingChanged={() => {}}
          />
        </div>

        {/* Sidebar Specifications details right */}
        <div className="col-span-1 md:col-span-4 space-y-6" id="details-sidebar">
          {/* Metadata Specs box */}
          <div className="bg-slate-50 dark:bg-slate-800/25 p-5 rounded-3xl border border-slate-100 dark:border-slate-800/60 space-y-4" id="specs-metadata-box">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t("Application Specifications", "Application Specifications")}</h3>
            
            <div className="space-y-3 text-xs" id="specs-list">
              <div className="flex justify-between items-start border-b border-slate-200/40 dark:border-slate-700/40 pb-2 gap-2">
                <span className="text-slate-400 shrink-0">{t("Android Package Name", "Android Package Name")}</span>
                <strong className="text-slate-700 dark:text-slate-300 text-right font-mono text-[10px] break-all max-w-[65%]">{pickNonBlank(displayApp.packageName) || `com.tonygists.${displayApp.id.replace(/-/g, "")}`}</strong>
              </div>
              <div className="flex justify-between border-b border-slate-200/40 dark:border-slate-700/40 pb-2">
                <span className="text-slate-400">{t("Initial Release Date", "Initial Release Date")}</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-right font-bold">{getInitialReleaseDate(displayApp)}</strong>
              </div>
              <div className="flex justify-between border-b border-slate-200/40 dark:border-slate-700/40 pb-2">
                <span className="text-slate-400">{t("Last Updated", "Last Updated")}</span>
                <strong className="text-indigo-600 dark:text-indigo-400 text-right font-bold">{getLastUpdatedDate(displayApp)}</strong>
              </div>
              <div className="flex justify-between border-b border-slate-200/40 dark:border-slate-700/40 pb-2">
                <span className="text-slate-400">{t("Version Name", "Version Name")}</span>
                <strong className="text-slate-700 dark:text-slate-300 text-right font-mono font-semibold">{displayApp.version}</strong>
              </div>
              <div className="flex justify-between border-b border-slate-200/40 dark:border-slate-700/40 pb-2">
                <span className="text-slate-400">{t("Release Version Code", "Release Version Code")}</span>
                <strong className="text-slate-700 dark:text-slate-300 text-right font-mono">{displayApp.versionCode || 1}</strong>
              </div>
              <div className="flex justify-between border-b border-slate-200/40 dark:border-slate-700/40 pb-2">
                <span className="text-slate-400">{t("Min Android Required", "Min Android Required")}</span>
                <strong className="text-slate-700 dark:text-slate-300 text-right" id="spec-min-android-value">{resolvedMinAndroid}</strong>
              </div>
              <div className="flex justify-between border-b border-slate-200/40 dark:border-slate-700/40 pb-2">
                <span className="text-slate-400">{t("Target Android Version", "Target Android Version")}</span>
                <strong className="text-slate-700 dark:text-slate-300 text-right" id="spec-target-android-value">{resolvedTargetAndroid}</strong>
              </div>
              <div className="flex justify-between border-b border-slate-200/40 dark:border-slate-700/40 pb-2">
                <span className="text-slate-400">{t("APK Bundle Size", "APK Bundle Size")}</span>
                <strong className="text-slate-700 dark:text-slate-300 text-right">{pickNonBlank(displayApp.apkSize, (displayApp as any).apkFileSize, (displayApp as any).fileSize) || t("Not specified", "Not specified")}</strong>
              </div>
              <div className="flex justify-between border-b border-slate-200/40 dark:border-slate-700/40 pb-2">
                <span className="text-slate-400">{t("Distribution Model", "Distribution Model")}</span>
                <strong className="text-slate-700 dark:text-slate-300 text-right">
                  {displayApp.isFree !== false ? t("Free Download", "Free Download") : t("Paid License", "Paid License")}
                </strong>
              </div>
              {(displayApp.apkSha256 || displayApp.releaseItems?.find((r) => r.sha256)?.sha256) && (
                <div className="flex justify-between items-start border-b border-slate-200/40 dark:border-slate-700/40 pb-2 gap-2">
                  <span className="text-slate-400 shrink-0">SHA-256</span>
                  <strong className="text-emerald-700 dark:text-emerald-400 text-right font-mono text-[10px] break-all max-w-[68%]">
                    {displayApp.apkSha256 || displayApp.releaseItems?.find((r) => r.sha256)?.sha256}
                  </strong>
                </div>
              )}
              <div className="flex justify-between pb-1">
                <span className="text-slate-400">{t("Pricing Tier", "Pricing Tier")}</span>
                <strong className="text-slate-700 dark:text-slate-300 text-right">
                  {displayApp.isFree !== false ? t("Free", "Free") : `$${displayApp.price || 0}`}
                </strong>
              </div>
            </div>
          </div>

          {/* Contact Developer */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-100 dark:border-slate-800 space-y-3" id="dev-contact-box">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t("Developer Contact & Privacy", "Developer Contact & Privacy")}</h3>
            
            <div className="space-y-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300" id="dev-contacts">
              {displayApp.websiteLink && (
                <a href={displayApp.websiteLink} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2.5 hover:text-violet-700 dark:hover:text-violet-400 transition-colors" id="dev-web-link">
                  <Globe className="h-4 w-4 text-violet-600 dark:text-violet-400 shrink-0" />
                  <span>{t("Visit Developer Website", "Visit Developer Website")}</span>
                </a>
              )}
              <a href={`mailto:${displayApp.contactEmail || "tonygists@gmail.com"}`} className="flex items-center gap-2.5 hover:text-violet-700 dark:hover:text-violet-400 transition-colors" id="dev-mail-link">
                <Mail className="h-4 w-4 text-violet-600 dark:text-violet-400 shrink-0" />
                <span className="truncate">{t("Email Support", "Email Support")} - {displayApp.contactEmail || "tonygists@gmail.com"}</span>
              </a>
              <a href={displayApp.privacyPolicy || "/privacy"} target={displayApp.privacyPolicy ? "_blank" : undefined} rel={displayApp.privacyPolicy ? "noopener noreferrer" : undefined} className="flex items-center gap-2.5 hover:text-violet-700 dark:hover:text-violet-400 transition-colors" id="dev-privacy-link">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{t("App Privacy Policy", "App Privacy Policy")}</span>
              </a>
            </div>
          </div>

          {/* Report Abuse / App */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-100 dark:border-slate-800 space-y-4" id="report-abuse-box">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
              <span>{t("Store Quality Controls", "Store Quality Controls")}</span>
              <span className="text-[10px] text-rose-500 font-bold">{t("Fraud Protection", "Fraud Protection")}</span>
            </h3>
            
            {reportSubmitted ? (
              <div className="p-4 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/50 rounded-2xl space-y-2 text-xs font-medium animate-fade-in" id="report-success-msg">
                <div className="flex items-center gap-2 font-black text-emerald-700 dark:text-emerald-300">
                  <CheckCircle className="h-4 w-4 shrink-0" />
                  {t("Thank you. Your report has been submitted successfully.", "Thank you. Your report has been submitted successfully.")}
                </div>
                {submittedReportId && (
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">
                    {t("Report Reference ID", "Report Reference ID")}: <strong>{submittedReportId}</strong>
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => { setReportSubmitted(false); setShowReportForm(false); }}
                  className="mt-2 text-[10px] font-bold underline cursor-pointer hover:opacity-80 block"
                >
                  {t("Submit another report or close", "Submit another report or close")}
                </button>
              </div>
            ) : showReportForm ? (
              <form onSubmit={handleReportSubmit} className="space-y-3" id="report-form">
                {reportError && (
                  <div className="p-2.5 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-semibold rounded-xl border border-rose-200 dark:border-rose-900">
                    {reportError}
                  </div>
                )}

                {/* App Name (auto-filled, read-only) */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {t("Target App", "Target App")}
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={app.name}
                    className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold cursor-not-allowed"
                    id="report-app-name-input"
                  />
                  <input type="hidden" value={app.id} id="report-app-id-hidden" />
                </div>

                {/* Reporter Name & Email (Optional) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                      {t("Reporter Name (Optional)", "Reporter Name (Optional)")}
                    </label>
                    <input
                      type="text"
                      value={reporterName}
                      onChange={(e) => setReporterName(e.target.value)}
                      placeholder="Your Name"
                      className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      id="report-reporter-name"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                      {t("Email (Optional)", "Email (Optional)")}
                    </label>
                    <input
                      type="email"
                      value={reporterEmail}
                      onChange={(e) => setReporterEmail(e.target.value)}
                      placeholder="your@email.com"
                      className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      id="report-reporter-email"
                    />
                  </div>
                </div>

                {/* Reason Dropdown */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {t("Reason for Report", "Reason for Report")} <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={reportReason}
                    onChange={(e) => setReportReason(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500 font-semibold"
                    id="report-reason-dropdown"
                  >
                    <option value="Malware">{t("Malware", "Malware")}</option>
                    <option value="Fake App">{t("Fake App", "Fake App")}</option>
                    <option value="Copyright Violation">{t("Copyright Violation", "Copyright Violation")}</option>
                    <option value="Spam">{t("Spam", "Spam")}</option>
                    <option value="Offensive Content">{t("Offensive Content", "Offensive Content")}</option>
                    <option value="Scam/Fraud">{t("Scam / Fraud", "Scam / Fraud")}</option>
                    <option value="Other">{t("Other", "Other")}</option>
                  </select>
                </div>

                {/* Description (required) */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {t("Description & Details", "Description & Details")} <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    required
                    value={reportDescription}
                    onChange={(e) => setReportDescription(e.target.value)}
                    placeholder="Provide specific details about the issue or violation observed..."
                    rows={3}
                    className="w-full text-xs p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    id="report-description-input"
                  />
                </div>

                {/* Screenshot Upload (Optional) */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    {t("Screenshot Proof (Optional)", "Screenshot Proof (Optional)")}
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleScreenshotFileChange}
                    className="w-full text-xs text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-300 hover:file:bg-slate-200 cursor-pointer"
                    id="report-screenshot-upload"
                  />
                  {reportScreenshotPreview && (
                    <div className="mt-2 relative w-20 h-20 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
                      <img src={reportScreenshotPreview} alt="Screenshot preview" className="w-full h-full object-cover" />
                    </div>
                  )}
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={reportSubmitting}
                    className="flex-1 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-md shadow-rose-500/20 disabled:opacity-50 cursor-pointer transition-all flex items-center justify-center gap-1.5"
                    id="report-submit-btn"
                  >
                    {reportSubmitting ? t("Submitting Report...", "Submitting Report...") : t("Submit Fraud Report", "Submit Fraud Report")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowReportForm(false)}
                    className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-xs text-slate-600 dark:text-slate-300 font-bold transition-all cursor-pointer"
                    id="report-cancel-btn"
                  >
                    {t("Cancel", "Cancel")}
                  </button>
                </div>
              </form>
            ) : (
              <button
                onClick={() => setShowReportForm(true)}
                className="w-full py-2.5 rounded-xl border border-dashed border-rose-200 hover:border-rose-300 dark:border-rose-900/50 dark:hover:border-rose-900 text-rose-500 hover:bg-rose-50/50 dark:hover:bg-rose-950/10 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                id="btn-report-abuse"
              >
                <AlertTriangle className="h-4 w-4" /> {t("Report Fraud or Abuse", "Report Fraud or Abuse")}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Recommended Similar or more Apps horizontal shelf scrolls */}
      <div className="space-y-6 pt-4 border-t border-slate-100 dark:border-slate-800" id="recommended-apps-shelves">
        {/* Developer items */}
        {devApps.length > 0 && (
          <div className="space-y-3" id="shelf-developer">
            <h3 className="text-md font-extrabold text-slate-950 dark:text-white">{t("More Apps from", "More Apps from")} {app.developer}</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4" id="developer-apps-grid">
              {devApps.map((a) => (
                <a
                  key={a.id}
                  href={`/app/${encodeURIComponent(String(a.slug || a.id))}`}
                  onClick={(e) => {
                    if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      onSelectApp(a.id);
                    }
                  }}
                  className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800/60 hover:border-indigo-200 dark:hover:border-indigo-900 shadow-sm hover:shadow-md cursor-pointer transition-all hover:-translate-y-1 flex flex-col gap-3 no-underline"
                  id={`shelf-dev-app-${a.id}`}
                >
                  <AppIcon app={a} className="h-14 w-14 rounded-xl object-cover border border-slate-100 dark:border-slate-800" />
                  <div>
                    <h5 className="text-xs font-black text-slate-900 dark:text-white line-clamp-1">{a.name}</h5>
                    <span className="text-[10px] text-slate-400 font-bold block mt-0.5">{t(a.category, a.category)}</span>
                  </div>
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Similar items */}
        {similarApps.length > 0 && (
          <div className="space-y-3" id="shelf-similar">
            <h3 className="text-md font-extrabold text-slate-950 dark:text-white">{t("Similar Apps You Might Enjoy", "Similar Apps You Might Enjoy")}</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4" id="similar-apps-grid">
              {similarApps.slice(0, 4).map((a) => (
                <a
                  key={a.id}
                  href={`/app/${encodeURIComponent(String(a.slug || a.id))}`}
                  onClick={(e) => {
                    if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      onSelectApp(a.id);
                    }
                  }}
                  className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800/60 hover:border-indigo-200 dark:hover:border-indigo-900 shadow-sm hover:shadow-md cursor-pointer transition-all hover:-translate-y-1 flex flex-col gap-3 no-underline"
                  id={`shelf-similar-app-${a.id}`}
                >
                  <AppIcon app={a} className="h-14 w-14 rounded-xl object-cover border border-slate-100 dark:border-slate-800" />
                  <div>
                    <h5 className="text-xs font-black text-slate-900 dark:text-white line-clamp-1">{a.name}</h5>
                    <span className="text-[10px] text-slate-400 font-bold block mt-0.5">{t(a.category, a.category)}</span>
                  </div>
                </a>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* LIGHTBOX FOR SCREENSHOTS */}
      {lightboxIndex !== null && validScreenshots.length > 0 && (
        <div 
          className="fixed inset-0 z-[100] flex flex-col justify-between bg-black/95 backdrop-blur-md p-4 animate-fade-in"
          id="screenshot-lightbox"
        >
          {/* Top Bar with actions */}
          <div className="flex items-center justify-between text-white p-2">
            <span className="text-xs font-mono text-slate-400">
              Screenshot {Math.min(lightboxIndex, validScreenshots.length - 1) + 1} of {validScreenshots.length}
            </span>
            <button
              onClick={() => setLightboxIndex(null)}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 transition-all text-white font-black text-xs"
              id="close-lightbox"
            >
              ✕ Close
            </button>
          </div>

          {/* Main content with Prev/Image/Next */}
          <div className="flex-1 flex items-center justify-between relative max-w-5xl mx-auto w-full gap-4">
            {/* Prev Button */}
            <button
              onClick={() => setLightboxIndex((prev) => (prev !== null ? (prev - 1 + validScreenshots.length) % validScreenshots.length : null))}
              className="p-3 sm:p-4 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors disabled:opacity-50 text-xl font-bold"
              id="prev-screenshot"
            >
              ◀
            </button>

            {/* Image */}
            <div className="flex-1 flex items-center justify-center max-h-[85vh] overflow-hidden p-2">
              {validScreenshots[Math.min(lightboxIndex, validScreenshots.length - 1)] && (
                <img
                  src={validScreenshots[Math.min(lightboxIndex, validScreenshots.length - 1)]}
                  alt={`Screenshot preview ${lightboxIndex + 1}`}
                  onError={() => handleImageError(validScreenshots[Math.min(lightboxIndex, validScreenshots.length - 1)])}
                  className="max-w-full max-h-[75vh] object-contain rounded-xl shadow-2xl border border-white/10"
                />
              )}
            </div>

            {/* Next Button */}
            <button
              onClick={() => setLightboxIndex((prev) => (prev !== null ? (prev + 1) % validScreenshots.length : null))}
              className="p-3 sm:p-4 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors disabled:opacity-50 text-xl font-bold"
              id="next-screenshot"
            >
              ▶
            </button>
          </div>

          {/* Bottom Row: thumbnails or simple indicator */}
          <div className="flex justify-center gap-2 overflow-x-auto pb-4 max-w-2xl mx-auto w-full px-4">
            {validScreenshots.map((s, idx) => (
              <button
                key={`lightbox-thumb-${idx}-${s}`}
                onClick={() => setLightboxIndex(idx)}
                className={`h-10 w-16 rounded-md overflow-hidden border-2 shrink-0 transition-all ${
                  lightboxIndex === idx ? "border-indigo-500 scale-105" : "border-transparent opacity-60 hover:opacity-100"
                }`}
              >
                <img 
                  src={s} 
                  onError={() => handleImageError(s)}
                  className="h-full w-full object-cover" 
                />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Share Fallback Dialog */}
      {showShareFallbackModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" id="share-fallback-modal">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Share2 className="h-4 w-4 text-indigo-500" />
                {t("Share Application", "Share Application")}
              </h3>
              <button
                onClick={() => setShowShareFallbackModal(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-2xl text-amber-800 dark:text-amber-300 text-xs font-semibold">
              {t("Sharing is not available on this device.", "Sharing is not available on this device.")}
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {t("You can copy the direct link below to share", "You can copy the direct link below to share")} <strong>{app.name}</strong>:
            </p>

            <div className="p-2.5 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs font-mono text-slate-700 dark:text-slate-300 truncate select-all">
              {`${typeof window !== "undefined" && window.location?.origin ? window.location.origin : "https://appstore.tonygists.name.ng"}/app/${(app as any).slug || app.id}`}
            </div>

            <div className="flex gap-2 pt-1">
              <button
                onClick={() => {
                  const shareSlug = (app as any).slug || app.id;
                  const origin = typeof window !== "undefined" && window.location?.origin ? window.location.origin : "https://appstore.tonygists.name.ng";
                  const shareUrl = `${origin}/app/${shareSlug}`;
                  navigator.clipboard.writeText(shareUrl);
                  setShareCopied(true);
                  setTimeout(() => setShareCopied(false), 2500);
                }}
                className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
                id="fallback-copy-btn"
              >
                <Copy className="h-4 w-4" />
                {shareCopied ? t("Link Copied!", "Link Copied!") : t("Copy Link", "Copy Link")}
              </button>
              <button
                onClick={() => setShowShareFallbackModal(false)}
                className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                {t("Close", "Close")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Application Launch Error Dialog Modal */}
      {launchErrorDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-fade-in" id="launch-error-modal">
          <div className="w-full max-w-md bg-white dark:bg-[#1C1B1F] text-slate-900 dark:text-[#E6E1E5] rounded-3xl p-6 shadow-2xl border border-slate-200 dark:border-neutral-800 space-y-5">
            <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
              <div className="p-2.5 bg-rose-50 dark:bg-rose-950/40 rounded-2xl">
                <AlertTriangle className="h-6 w-6 shrink-0 text-rose-500" />
              </div>
              <h3 className="text-lg font-black tracking-tight">{launchErrorDialog.title}</h3>
            </div>

            <div className="space-y-3 text-sm text-slate-650 dark:text-neutral-300">
              <p className="font-semibold leading-relaxed">{launchErrorDialog.message}</p>
              <div className="bg-slate-100 dark:bg-neutral-900 p-3.5 rounded-2xl space-y-1 font-mono text-xs text-slate-600 dark:text-neutral-400 border border-slate-200/60 dark:border-neutral-800">
                <div className="flex justify-between">
                  <span className="text-slate-400 dark:text-neutral-500">Package Name:</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">{launchErrorDialog.packageName}</span>
                </div>
                {launchErrorDialog.error && (
                  <div className="text-rose-500 dark:text-rose-400 font-sans text-[11px] mt-2 pt-2 border-t border-slate-200 dark:border-neutral-800">
                    <span className="font-bold">Log Exception: </span>
                    {launchErrorDialog.error}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-1">
              <button
                onClick={() => setLaunchErrorDialog(null)}
                className="px-4 py-2.5 text-xs font-extrabold text-slate-500 dark:text-neutral-400 hover:bg-slate-100 dark:hover:bg-neutral-800 rounded-full transition-colors cursor-pointer"
              >
                Dismiss
              </button>
              <button
                onClick={() => {
                  setLaunchErrorDialog(null);
                  handleLaunchApp(app);
                }}
                className="px-5 py-2.5 text-xs font-black bg-indigo-600 dark:bg-[#D0BCFF] text-white dark:text-[#381E72] rounded-full hover:bg-indigo-700 dark:hover:bg-[#EADDFF] transition-all flex items-center gap-1.5 shadow-md cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
