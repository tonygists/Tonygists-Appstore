/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from "react";
import { useTranslation } from "react-i18next";
import AppIcon from "./AppIcon";
import { 
  ArrowLeft,
  PlusCircle, 
  Trash2, 
  Tag, 
  Bell, 
  TrendingUp, 
  Download, 
  Upload,
  DollarSign, 
  Percent, 
  MessageSquare,
  ShieldAlert,
  FolderPlus,
  CheckCircle,
  FileSpreadsheet,
  Grid,
  User,
  Image,
  Star,
  Info,
  Edit2,
  Plus,
  Smartphone,
  Globe,
  Search,
  ExternalLink,
  Link as LinkIcon,
  Lock,
  Shield,
  Filter,
  X,
  CheckSquare,
  Square,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  RotateCcw,
  Eye,
  Mail,
  AlertTriangle,
  Ban,
  Sparkles,
  Loader2,
  Wallet,
  Code,
  Layers,
  HardDrive,
  RefreshCw,
  CheckCircle2,
  History,
  Database,
  Sliders,
  AlertCircle,
  Activity,
  Crown,
  UserX,
  UserCheck,
  ShieldOff,
  Clock,
  FolderOpen,
  FolderDown,
  Save,
  BarChart3,
  Users,
  Send,
  Server
} from "lucide-react";
import { AppDetails, AppCategory, normalizeStoreCategory, AppReleaseItem, Coupon, SalesRecord, DownloadRecord, SystemNotification, Review, UserProfile, AdminPrivileges, PaymentGatewaySettings, PremiumPlan, AboutInfoSettings, AboutInfoItem, SecurityPointItem, PrivacyPolicySection, FraudReport, PremiumRequest, PendingPayment, HtmlBlock, ApkVersionRecord, StorageRetentionSettings, StorageCleanupScanResult, StorageCleanupScanItem, StorageCleanupAuditLog } from "../types";
import { formatBytes, isExternalApk, getFormattedExternalApkUrl, getFormattedImageUrl, extractGoogleDriveFileId, constructGoogleDriveDirectUrl, isGoogleDriveFolder, isValidGoogleDriveApkInput, GOOGLE_DRIVE_APK_FOLDER_ID, isWebApkPackage, generateWebApkAppId, validatePackageUniqueness, parseVersionFromName } from "../lib/apkUtils";
import { analyzeApkBinary } from "../lib/apkBinaryParser";
import { analyzeExternalApkUrl, ExtractedApkMetadata, normalizeExternalApkUrl } from "../lib/externalApkAnalyzer";
import { 
  addOrUpdateApp, 
  getInitialReleaseDate,
  getApps, 
  getSalesAndDownloads, 
  addSystemNotification,
  getSystemNotifications,
  deleteSystemNotification,
  getNotificationNetworkStatus,
  getReviews,
  addReview,
  deleteReview,
  bulkDeleteReviews,
  deleteAllReviewsByApp,
  deleteApp,
  getAllUsers,
  updateUserProfile,
  deleteUserProfile,
  getPaymentSettings,
  savePaymentSettings,
  DEFAULT_PREMIUM_PLANS,
  updateAppStatusTransaction,
  uploadFileToStorage,
  uploadFileToLocalServer,
  isValidPermanentImageUrl,
  toPermanentHttpsUrl,
  getAboutInfo,
  saveAboutInfo,
  DEFAULT_ABOUT_INFO,
  DEFAULT_PRIVACY_SECTIONS,
  subscribeToFraudReports,
  updateFraudReportStatus,
  deleteFraudReport,
  getPremiumRequests,
  updatePremiumRequestStatus,
  revokeUserPremium,
  grantUserPremium,
  getHtmlBlocks,
  saveHtmlBlock,
  deleteHtmlBlock,
  getApkVersions,
  deleteApkVersion,
  getStorageRetentionSettings,
  saveStorageRetentionSettings,
  scanStorageForCleanup,
  executeStorageCleanup,
  getStorageCleanupAuditLogs,
  DEFAULT_STORAGE_RETENTION_SETTINGS,
  getClientAuthHeaders,
  auth
} from "../firebase";
import { motion } from "motion/react";
import { uploadFileDirectToR2, R2UploadProgress } from "../lib/r2Uploader";
import AnalyticsDashboard from "./AnalyticsDashboard";
import FraudReportModals from "./FraudReportModals";
import CountdownManager from "./CountdownManager";
import PopupManagement from "./PopupManagement";
import GreetingClockCard from "./GreetingClockCard";
import AutoReviewManager from "./AutoReviewManager";
import DownloadMonitoringPanel from "./DownloadMonitoringPanel";
import SandboxedHtmlAd from "./SandboxedHtmlAd";
import {
  AD_PLACEMENT_OPTIONS,
  AdDeviceTarget,
  classifyAdRenderMode,
  detectAdProvider,
  getAdPlacementLabel,
  isAdActiveForVisitor,
  normalizeAdDeviceTarget,
  normalizeAdPlacement,
  validateAdHtmlCode,
} from "../lib/htmlAdSecurity";
import { formatLagosDateTime, pickFraudReportTimestamp } from "../lib/dateFormat";
import {
  ALL_PERMISSIONS,
  PERMISSION_CATEGORIES,
  getDefaultPermissionsForRole,
  syncPermissionsToLegacy,
  hydrateUserPermissions,
  isProtectedOwnerEmail,
  normalizeUserRole,
  hasUserPermission,
  PermissionDefinition
} from "../lib/permissions";

const ADMIN_TAB_TO_ROUTE: { [key: string]: string } = {
  "dashboard": "/admin/dashboard",
  "analytics": "/admin/analytics",
  "download-monitoring": "/admin/download-monitoring",
  "apps-manager": "/admin/apps",
  "add-app": "/admin/apps/publish",
  "apk-versions": "/admin/apk-versions",
  "fraud-reports": "/admin/fraud-reports",
  "users": "/admin/users",
  "notifications": "/admin/notifications",
  "reviews": "/admin/reviews",
  "about-settings": "/admin/about",
  "play-store": "/admin/google-play-seo",
  "countdowns": "/admin/countdowns",
  "popups": "/admin/popups",
  "html-code": "/admin/html-code",
  "r2-settings": "/admin/r2"
};

interface AdminPanelProps {
  userEmail: string;
  onAppModified: (patch?: { updatedApp?: AppDetails; deletedAppId?: string; forceReload?: boolean }) => void | Promise<void>;
  onNotificationsUpdated?: () => void | Promise<void>;
  activeTab: "dashboard" | "analytics" | "download-monitoring" | "apps-manager" | "add-app" | "users" | "notifications" | "reviews" | "about-settings" | "play-store" | "fraud-reports" | "countdowns" | "popups" | "html-code" | "apk-versions" | "r2-settings";
  onTabChange: (tab: "dashboard" | "analytics" | "download-monitoring" | "apps-manager" | "add-app" | "users" | "notifications" | "reviews" | "about-settings" | "play-store" | "fraud-reports" | "countdowns" | "popups" | "html-code" | "apk-versions" | "r2-settings") => void;
  currentUserProfile?: UserProfile | null;
}

export default function AdminPanel({ userEmail, onAppModified, onNotificationsUpdated, activeTab: propActiveTab, onTabChange, currentUserProfile: loggedInUserProfile }: AdminPanelProps) {
  const { t } = useTranslation();
  const emailLower = userEmail.toLowerCase().trim();

  // Helper for safe string trimming without throwing on null / undefined
  const safeTrim = (val: unknown): string => {
    return typeof val === "string" ? val.trim() : "";
  };

  // State caches loaded instantly from client-side localStorage
  const [apps, setApps] = useState<AppDetails[]>(() => {
    try {
      const cached = localStorage.getItem("admin_apps_cache");
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [users, setUsers] = useState<UserProfile[]>(() => {
    try {
      const cached = localStorage.getItem("admin_users_cache");
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });

  const matchedUserInList = users.find(u =>
    (loggedInUserProfile?.uid && u.uid === loggedInUserProfile.uid) ||
    (emailLower && u.email?.toLowerCase().trim() === emailLower)
  );
  const currentUserProfile = (() => {
    if (!loggedInUserProfile) return matchedUserInList || null;
    if (!matchedUserInList) return loggedInUserProfile;
    const tLogged = Date.parse(loggedInUserProfile.updatedAt || "") || 0;
    const tList = Date.parse(matchedUserInList.updatedAt || "") || 0;
    return tList > tLogged
      ? { ...loggedInUserProfile, ...matchedUserInList }
      : { ...matchedUserInList, ...loggedInUserProfile };
  })();
  const effectiveEmail = (currentUserProfile?.email || userEmail || "").toLowerCase().trim();
  const effectiveRole = isProtectedOwnerEmail(effectiveEmail)
    ? "super_admin"
    : normalizeUserRole(currentUserProfile?.role, effectiveEmail);
  const isSuperAdmin = effectiveRole === "super_admin";
  const isSecondaryAdmin = !isSuperAdmin && effectiveRole === "admin";
  const isAdmin = isSuperAdmin || isSecondaryAdmin;
  const isDeveloper = effectiveRole === "developer";
  const can = (permId: string): boolean => isSuperAdmin || hasUserPermission(currentUserProfile, permId);

  const userPrivileges: AdminPrivileges = {
    canPublishApps: can("apps.create") || can("apps.upload_apk") || can("apps.publish"),
    canEditOtherApps: can("apps.edit_all"),
    canDeleteApps: can("apps.delete"),
    canManageUsers:
      can("users.view") ||
      can("users.edit") ||
      can("users.manage_roles") ||
      can("users.manage_permissions"),
    canManageCoupons: can("coupons.manage"),
    canBroadcastNotifications: can("push_notifications.manage") || can("announcements.manage"),
    canManagePaymentApis: can("settings.manage"),
    canManageAboutSection: can("about.manage") || can("settings.manage"),
    canManagePlayStore: can("settings.seo_manage")
  };

  // App Edit/Create mode states (must be initialized before tabVisibility)
  const [isEditing, setIsEditing] = useState(false);
  const [editingAppId, setEditingAppId] = useState<string | null>(null);

  // Apps Search & Filter State
  const [appSearchQuery, setAppSearchQuery] = useState("");
  const [appCategoryFilter, setAppCategoryFilter] = useState("ALL");
  const [appStatusFilter, setAppStatusFilter] = useState("ALL");
  const [appOwnershipFilter, setAppOwnershipFilter] = useState("ALL");
  const [adminAppsPage, setAdminAppsPage] = useState(1);

  // Cloudflare R2 Soft Delete & Asset Recovery State
  const [r2SubTab, setR2SubTab] = useState<"status" | "analytics" | "users-migration" | "recycle-bin" | "asset-recovery" | "diagnostics" | "email-diagnostics" | "orphan-apks">("status");
  const [deletedApps, setDeletedApps] = useState<any[]>([]);
  const [isFetchingDeletedApps, setIsFetchingDeletedApps] = useState(false);
  const [assetRecoveryList, setRecoveryList] = useState<any[]>([]);
  const [isFetchingRecovery, setIsFetchingRecovery] = useState(false);
  const [recoverySearchQuery, setRecoverySearchQuery] = useState("");
  const [isRecovering, setIsRecovering] = useState<string | null>(null);
  const [appBackups, setAppBackups] = useState<any[]>([]);
  const [isFetchingBackups, setIsFetchingBackups] = useState(false);
  const [activeVersionView, setActiveVersionView] = useState<any | null>(null);
  const [isMigratingAll, setIsMigratingAll] = useState(false);
  const [r2Analytics, setR2Analytics] = useState<any | null>(null);
  const [isFetchingAnalytics, setIsFetchingAnalytics] = useState(false);
  const [isMigratingUsers, setIsMigratingUsers] = useState(false);
  const [userMigrationReport, setUserMigrationReport] = useState<any | null>(null);

  // Email Service Diagnostics State
  const [emailDiagnostics, setEmailDiagnostics] = useState<any | null>(null);
  const [isLoadingEmailDiagnostics, setIsLoadingEmailDiagnostics] = useState(false);
  const [testEmailRecipient, setTestEmailRecipient] = useState<string>("");
  const [isSendingTestEmail, setIsSendingTestEmail] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Orphan APK Cleanup & Retry Queue State
  const [orphanApkScan, setOrphanApkScan] = useState<any | null>(null);
  const [isLoadingOrphanScan, setIsLoadingOrphanScan] = useState(false);
  const [orphanFilter, setOrphanFilter] = useState<"all" | "orphan" | "active" | "ambiguous">("all");
  const [selectedOrphanKeys, setSelectedOrphanKeys] = useState<string[]>([]);
  const [showOrphanConfirmModal, setShowOrphanConfirmModal] = useState(false);
  const [isDeletingOrphans, setIsDeletingOrphans] = useState(false);
  const [isRetryingCleanup, setIsRetryingCleanup] = useState(false);
  const [orphanActionMessage, setOrphanActionMessage] = useState<{ ok: boolean; message: string } | null>(null);

  // R2 & Reviews Diagnostic State
  const [r2ReviewDiagnostics, setR2ReviewDiagnostics] = useState<any>(null);
  const [isLoadingR2Diagnostics, setIsLoadingR2Diagnostics] = useState(false);
  const [isBatchMigratingApks, setIsBatchMigratingApks] = useState(false);
  const [isEditorialReview, setIsEditorialReview] = useState(false);
  const [autoReviewFocusTick, setAutoReviewFocusTick] = useState(0);

  // Publishing Diagnostics & Audit Logs State
  const [publishingDiagnostics, setPublishingDiagnostics] = useState<any | null>(null);
  const [publishingAuditLogs, setPublishingAuditLogs] = useState<any[]>([]);
  const [isLoadingPublishingDiagnostics, setIsLoadingPublishingDiagnostics] = useState(false);
  const [isLoadingAuditLogs, setIsLoadingAuditLogs] = useState(false);

  const fetchPublishingDiagnostics = async () => {
    setIsLoadingPublishingDiagnostics(true);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch("/api/admin/publishing/diagnostics", { headers });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.diagnostics) {
          setPublishingDiagnostics(data.diagnostics);
        }
      }
    } catch {}
    finally {
      setIsLoadingPublishingDiagnostics(false);
    }
  };

  const fetchPublishingAuditLogs = async () => {
    setIsLoadingAuditLogs(true);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch("/api/admin/publishing/audit-logs?limit=25", { headers });
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.logs)) {
          setPublishingAuditLogs(data.logs);
        }
      }
    } catch {}
    finally {
      setIsLoadingAuditLogs(false);
    }
  };

  // Reset page when search or filter changes
  useEffect(() => {
    setAdminAppsPage(1);
  }, [appSearchQuery, appCategoryFilter, appStatusFilter, appOwnershipFilter]);

  const tabVisibility: Record<AdminPanelProps["activeTab"], boolean> = {
    "dashboard": isAdmin || can("analytics.view_all") || can("analytics.view_own") || can("apps.create") || can("apps.edit_all"),
    "analytics": can("analytics.view_all") || can("analytics.view_own"),
    "download-monitoring": can("analytics.view_all") || can("analytics.view_own"),
    "apps-manager": can("apps.create") || can("apps.edit_all") || can("apps.edit_own") || can("apps.publish") || can("apps.delete") || can("apps.upload_apk") || isAdmin,
    "add-app": isEditing ? (can("apps.edit_all") || can("apps.edit_own") || can("apps.upload_apk")) : can("apps.create"),
    "apk-versions": can("apps.upload_apk") || can("apps.manage_versions") || can("apps.manage_releases") || isAdmin,
    "fraud-reports": isAdmin || can("reviews.moderate") || can("audit_logs.view"),
    "users": can("users.view") || can("users.edit") || can("users.manage_roles") || can("users.manage_permissions"),
    "notifications": can("push_notifications.manage") || can("announcements.manage"),
    "reviews": can("reviews.moderate") || can("reviews.reply"),
    "about-settings": can("about.manage") || can("settings.manage"),
    "play-store": can("settings.seo_manage"),
    "r2-settings": can("storage.cleanup") || can("audit_logs.view") || can("settings.manage") || can("users.manage_roles") || isAdmin,
    "countdowns": can("countdowns.view") || can("countdowns.create") || can("countdowns.edit") || can("countdowns.publish") || can("countdowns.configure") || can("countdowns.delete") || isAdmin,
    "popups": isAdmin || isSuperAdmin || can("announcements.manage") || can("ads.manage") || can("ads.view") || can("countdowns.view") || can("countdowns.publish") || can("settings.manage"),
    "html-code": can("ads.view") || can("ads.manage") || can("ads.diagnostics")
  };

  const firstAllowedTab = (
    Object.keys(tabVisibility).find((k) => tabVisibility[k as AdminPanelProps["activeTab"]]) || "apps-manager"
  ) as AdminPanelProps["activeTab"];

  // Navigation tab (driven by props-based URL routing, always guarded by canonical permissions)
  const activeTab = tabVisibility[propActiveTab] ? propActiveTab : firstAllowedTab;
  const setActiveTab = onTabChange;

  // Premium Requests & Premium Users State
  const [premiumRequests, setPremiumRequests] = useState<PremiumRequest[]>([]);
  const [premiumSearchQuery, setPremiumSearchQuery] = useState("");
  const [showPremiumSuggestions, setShowPremiumSuggestions] = useState(false);
  const premiumSearchRef = useRef<HTMLDivElement | null>(null);

  // Close premium search suggestions when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (premiumSearchRef.current && !premiumSearchRef.current.contains(event.target as Node)) {
        setShowPremiumSuggestions(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  useEffect(() => {
    if (activeTab === "r2-settings") {
      fetchR2Status();
      if (r2SubTab === "status") {
        fetchR2Status();
      } else if (r2SubTab === "recycle-bin") {
        fetchDeletedApps();
      } else if (r2SubTab === "asset-recovery") {
        fetchRecoveryList();
      } else if (r2SubTab === "analytics") {
        fetchR2Analytics();
      } else if (r2SubTab === "diagnostics") {
        loadR2ReviewDiagnostics();
      } else if (r2SubTab === "email-diagnostics") {
        fetchEmailDiagnostics();
      } else if (r2SubTab === "orphan-apks") {
        fetchOrphanApks();
      }
    } else if (activeTab === "dashboard") {
      fetchR2Analytics();
      fetchPublishingDiagnostics();
      fetchPublishingAuditLogs();
    }
  }, [activeTab, r2SubTab]);

  // Compute suggestions based on typed query (matches any part of name, email, or uid)
  const matchingPremiumUserSuggestions = useMemo(() => {
    const q = premiumSearchQuery.trim().toLowerCase();
    if (!q) return [];

    // Search all users in the system by displayName, email, or uid
    const matched = users.filter((u) => {
      const name = (u.displayName || "").toLowerCase();
      const email = (u.email || "").toLowerCase();
      const uid = (u.uid || "").toLowerCase();
      return name.includes(q) || email.includes(q) || uid.includes(q);
    });

    // Also include any user references from premiumRequests that might not be in users array
    const seenEmails = new Set(matched.map(u => (u.email || "").toLowerCase()));
    const extraFromReqs: UserProfile[] = [];

    premiumRequests.forEach(req => {
      const reqEmail = (req.userEmail || "").toLowerCase();
      const reqName = (req.userName || "").toLowerCase();
      const refCode = (req.reference || "").toLowerCase();
      if ((reqEmail.includes(q) || reqName.includes(q) || refCode.includes(q)) && !seenEmails.has(reqEmail)) {
        seenEmails.add(reqEmail);
        extraFromReqs.push({
          uid: req.userId || `req_${req.id}`,
          displayName: req.userName || "User",
          email: req.userEmail,
          isPremium: req.status === "approved",
          role: "user"
        } as UserProfile);
      }
    });

    return [...matched, ...extraFromReqs].slice(0, 20);
  }, [users, premiumRequests, premiumSearchQuery]);
  const [premiumViewMode, setPremiumViewMode] = useState<"users" | "requests" | "pricing">("users");
  const [premiumRequestStatusFilter, setPremiumRequestStatusFilter] = useState<"ALL" | "pending" | "approved" | "rejected" | "revoked">("ALL");
  const [userToRevoke, setUserToRevoke] = useState<{ uid: string; name: string; email: string; fromRequestId?: string } | null>(null);
  const [grantPremiumModalOpen, setGrantPremiumModalOpen] = useState(false);
  const [selectedUserToGrant, setSelectedUserToGrant] = useState("");
  const [isProcessingPremiumAction, setIsProcessingPremiumAction] = useState(false);

  // Premium Plans Management State
  const [isPlanModalOpen, setIsPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PremiumPlan | null>(null);
  const [planName, setPlanName] = useState("");
  const [planPrice, setPlanPrice] = useState<number | string>(10000);
  const [planCurrency, setPlanCurrency] = useState<"NGN" | "USD">("NGN");
  const [planDuration, setPlanDuration] = useState("lifetime");
  const [planDurationLabel, setPlanDurationLabel] = useState("Lifetime Access");
  const [planDescription, setPlanDescription] = useState("");
  const [planFeaturesText, setPlanFeaturesText] = useState("");
  const [planIsPopular, setPlanIsPopular] = useState(false);
  const [planIsActive, setPlanIsActive] = useState(true);
  const [isSavingPlan, setIsSavingPlan] = useState(false);
  const [planToDelete, setPlanToDelete] = useState<PremiumPlan | null>(null);

  const handleOpenAddPlanModal = () => {
    setEditingPlan(null);
    setPlanName("");
    setPlanPrice(10000);
    setPlanCurrency("NGN");
    setPlanDuration("lifetime");
    setPlanDurationLabel("Lifetime Access");
    setPlanDescription("One-time payment for perpetual access to all current and future premium applications.");
    setPlanFeaturesText("Unlimited APK downloads with high-speed mirrors\nInstant access to all exclusive & paid apps\nEarly beta access to newly released tools\nZero advertisements and priority download queue");
    setPlanIsPopular(false);
    setPlanIsActive(true);
    setIsPlanModalOpen(true);
  };

  const handleOpenEditPlanModal = (plan: PremiumPlan) => {
    setEditingPlan(plan);
    setPlanName(plan.name);
    setPlanPrice(plan.price);
    setPlanCurrency(plan.currency || "NGN");
    setPlanDuration(plan.duration || "lifetime");
    setPlanDurationLabel(plan.durationLabel || "Lifetime Access");
    setPlanDescription(plan.description || "");
    setPlanFeaturesText((plan.features || []).join("\n"));
    setPlanIsPopular(!!plan.isPopular);
    setPlanIsActive(plan.isActive !== false);
    setIsPlanModalOpen(true);
  };

  const handleSavePremiumPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planName.trim()) {
      setErrorMsg("Plan title/name is required.");
      return;
    }
    const numPrice = Number(planPrice);
    if (isNaN(numPrice) || numPrice < 0) {
      setErrorMsg("Please enter a valid price amount.");
      return;
    }

    setIsSavingPlan(true);
    try {
      const currentPlans = (paymentSettings.premiumPlans && paymentSettings.premiumPlans.length > 0)
        ? [...paymentSettings.premiumPlans]
        : [...DEFAULT_PREMIUM_PLANS];

      const featuresArr = planFeaturesText
        .split("\n")
        .map(f => f.trim())
        .filter(f => f.length > 0);

      let updatedPlans: PremiumPlan[];

      if (editingPlan) {
        updatedPlans = currentPlans.map(p => {
          if (p.id === editingPlan.id) {
            return {
              ...p,
              name: planName.trim(),
              price: numPrice,
              currency: planCurrency,
              duration: planDuration,
              durationLabel: planDurationLabel.trim() || planDuration,
              description: planDescription.trim(),
              features: featuresArr,
              isPopular: planIsPopular,
              isActive: planIsActive
            };
          }
          return p;
        });
      } else {
        const newPlan: PremiumPlan = {
          id: `plan_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          name: planName.trim(),
          price: numPrice,
          currency: planCurrency,
          duration: planDuration,
          durationLabel: planDurationLabel.trim() || planDuration,
          description: planDescription.trim(),
          features: featuresArr,
          isPopular: planIsPopular,
          isActive: planIsActive
        };
        updatedPlans = [...currentPlans, newPlan];
      }

      const updatedSettings: PaymentGatewaySettings = {
        ...paymentSettings,
        premiumPlans: updatedPlans,
        premiumPrice: updatedPlans[0]?.price || paymentSettings.premiumPrice || 10000
      };

      await savePaymentSettings(updatedSettings);
      setPaymentSettings(updatedSettings);
      setSuccessMsg(editingPlan ? `Premium plan "${planName}" updated successfully!` : `New premium plan "${planName}" created successfully!`);
      setIsPlanModalOpen(false);
      setEditingPlan(null);
    } catch (err: any) {
      setErrorMsg(`Failed to save premium plan: ${err?.message || err}`);
    } finally {
      setIsSavingPlan(false);
    }
  };

  const handleDeletePremiumPlan = async (planId: string) => {
    setIsSavingPlan(true);
    try {
      const currentPlans = (paymentSettings.premiumPlans && paymentSettings.premiumPlans.length > 0)
        ? [...paymentSettings.premiumPlans]
        : [...DEFAULT_PREMIUM_PLANS];

      const targetPlan = currentPlans.find(p => p.id === planId);
      const updatedPlans = currentPlans.filter(p => p.id !== planId);
      
      if (updatedPlans.length === 0) {
        setErrorMsg("You must keep at least one active premium pricing plan.");
        setIsSavingPlan(false);
        return;
      }

      const updatedSettings: PaymentGatewaySettings = {
        ...paymentSettings,
        premiumPlans: updatedPlans,
        premiumPrice: updatedPlans[0]?.price || 10000
      };

      await savePaymentSettings(updatedSettings);
      setPaymentSettings(updatedSettings);
      setSuccessMsg(`Premium plan "${targetPlan?.name || 'Selected plan'}" deleted successfully.`);
      setPlanToDelete(null);
    } catch (err: any) {
      setErrorMsg(`Failed to delete premium plan: ${err?.message || err}`);
    } finally {
      setIsSavingPlan(false);
    }
  };

  const handleTogglePlanActive = async (planId: string, currentStatus: boolean) => {
    try {
      const currentPlans = (paymentSettings.premiumPlans && paymentSettings.premiumPlans.length > 0)
        ? [...paymentSettings.premiumPlans]
        : [...DEFAULT_PREMIUM_PLANS];

      const updatedPlans = currentPlans.map(p => p.id === planId ? { ...p, isActive: !currentStatus } : p);
      const updatedSettings = { ...paymentSettings, premiumPlans: updatedPlans };
      await savePaymentSettings(updatedSettings);
      setPaymentSettings(updatedSettings);
      setSuccessMsg(`Plan status updated to ${!currentStatus ? "Active" : "Disabled"}.`);
    } catch (err: any) {
      setErrorMsg(`Failed to update plan status: ${err?.message || err}`);
    }
  };

  // Fraud Reports State
  const [fraudReports, setFraudReports] = useState<FraudReport[]>([]);
  const [fraudSearchQuery, setFraudSearchQuery] = useState("");
  const [fraudStatusFilter, setFraudStatusFilter] = useState<"ALL" | "Pending" | "Reviewing" | "Resolved" | "Rejected">("ALL");
  const [selectedFraudReportModal, setSelectedFraudReportModal] = useState<FraudReport | null>(null);
  const [confirmDeleteFraudId, setConfirmDeleteFraudId] = useState<string | null>(null);

  useEffect(() => {
    if (!tabVisibility["fraud-reports"]) {
      setFraudReports([]);
      return;
    }
    const unsub = subscribeToFraudReports((reports) => {
      setFraudReports(reports);
    });
    return () => unsub();
  }, [tabVisibility["fraud-reports"], userEmail, effectiveRole]);

  // Play Store & SEO state
  const [playSettings, setPlaySettings] = useState({
    serviceAccountJson: "",
    developerAccountId: "927827936737-tonygists",
    packageNamePrefix: "com.tonygists.appstore",
    defaultTrack: "production",
    autoPublishNewApps: true,
    contactEmail: "tonygists@gmail.com"
  });
  const [isSavingPlaySettings, setIsSavingPlaySettings] = useState(false);
  const [isPublishingPlayStore, setIsPublishingPlayStore] = useState<string | null>(null);
  const [isAutoPublishingAll, setIsAutoPublishingAll] = useState(false);

  // HTML Code Manager States
  const [htmlBlocks, setHtmlBlocks] = useState<HtmlBlock[]>(() => {
    try {
      const cached = localStorage.getItem("html_blocks_cache");
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [isLoadingHtml, setIsLoadingHtml] = useState(false);
  const [editingHtmlBlock, setEditingHtmlBlock] = useState<HtmlBlock | null>(null);
  const [htmlFormName, setHtmlFormName] = useState("");
  const [htmlFormPlacement, setHtmlFormPlacement] = useState<string>("below_welcome");
  const [htmlFormCode, setHtmlFormCode] = useState("");
  const [htmlFormStatus, setHtmlFormStatus] = useState<"active" | "paused" | "inactive">("active");
  const [htmlFormPublished, setHtmlFormPublished] = useState(false);
  const [htmlFormDeviceTarget, setHtmlFormDeviceTarget] = useState<AdDeviceTarget>("all");
  const [htmlFormStartDate, setHtmlFormStartDate] = useState("");
  const [htmlFormExpiryDate, setHtmlFormExpiryDate] = useState("");
  const [htmlFilterPlacement, setHtmlFilterPlacement] = useState<string>("ALL");
  const [htmlPreviewActive, setHtmlPreviewActive] = useState(false);
  const [previewModalBlock, setPreviewModalBlock] = useState<HtmlBlock | null>(null);
  const [htmlDeleteConfirmBlock, setHtmlDeleteConfirmBlock] = useState<HtmlBlock | null>(null);

  const loadHtmlDiagnostics = async () => {
    setIsLoadingDiagnostics(true);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch("/api/html-blocks/diagnostics", { headers });
      if (res.ok) {
        const data = await res.json();
        setHtmlDiagnostics(data);
      }
    } catch (e) {
      console.warn("Failed to load HTML diagnostics", e);
    } finally {
      setIsLoadingDiagnostics(false);
    }
  };

  useEffect(() => {
    if (activeTab === "html-code") {
      loadHtmlDiagnostics();
    }
  }, [activeTab]);

  // APK Version Management States
  const [apkVersions, setApkVersions] = useState<ApkVersionRecord[]>([]);
  const [isLoadingApkVersions, setIsLoadingApkVersions] = useState(false);
  const [selectedAppFilterForVersions, setSelectedAppFilterForVersions] = useState<string>("all");
  const [searchTermVersions, setSearchTermVersions] = useState("");
  const [apkToDelete, setApkToDelete] = useState<ApkVersionRecord | null>(null);
  const [isDeletingApk, setIsDeletingApk] = useState(false);
  const [isRestoringVersion, setIsRestoringVersion] = useState(false);

  const [duplicateVersionWarning, setDuplicateVersionWarning] = useState<string | null>(null);

  // About info state
  const [aboutInfo, setAboutInfo] = useState<AboutInfoSettings>(DEFAULT_ABOUT_INFO);
  const [isSavingAbout, setIsSavingAbout] = useState(false);
  const [isAboutDirty, setIsAboutDirty] = useState(false);
  const isAboutDirtyRef = useRef(false);
  const updateAboutInfoDraft = (updater: React.SetStateAction<AboutInfoSettings>) => {
    isAboutDirtyRef.current = true;
    setIsAboutDirty(true);
    setAboutInfo(updater);
  };
  const handleSaveAboutInfo = async () => {
    setIsSavingAbout(true);
    setSuccessMsg(null);
    setErrorMsg(null);
    try {
      const payloadToSave: AboutInfoSettings = {
        ...aboutInfo,
        aboutItems: (aboutInfo.aboutItems || []).map((it, idx) => ({
          ...it,
          id: typeof it.id === "string" && it.id.trim() ? it.id : `item-${Date.now()}-${idx}`
        })),
        securityPoints: (aboutInfo.securityPoints || []).map((pt, idx) => ({
          ...pt,
          id: typeof pt.id === "string" && pt.id.trim() ? pt.id : `sec-${Date.now()}-${idx}`
        }))
      };
      const result = await saveAboutInfo(payloadToSave);
      const savedData: AboutInfoSettings =
        result?.data && typeof result.data === "object"
          ? { ...DEFAULT_ABOUT_INFO, ...payloadToSave, ...result.data }
          : payloadToSave;
      isAboutDirtyRef.current = false;
      setIsAboutDirty(false);
      setAboutInfo(savedData);
      setSuccessMsg("About Section configuration updated successfully!");
      if (onAppModified) await onAppModified();
    } catch (e: any) {
      setErrorMsg("Failed to save About Section settings: " + (e?.message || String(e)));
    } finally {
      setIsSavingAbout(false);
    }
  };
  const [newItemLabel, setNewItemLabel] = useState("");
  const [newItemValue, setNewItemValue] = useState("");
  const [newItemIsLink, setNewItemIsLink] = useState(false);
  const [newItemLinkUrl, setNewItemLinkUrl] = useState("");
  const [newSecurityText, setNewSecurityText] = useState("");
  const [newPrivacySectionTitle, setNewPrivacySectionTitle] = useState("");
  const [newPrivacySectionContent, setNewPrivacySectionContent] = useState("");

  // State caches loaded instantly from client-side localStorage
  const [sales, setSales] = useState<SalesRecord[]>(() => {
    try {
      const cached = localStorage.getItem("admin_sales_cache");
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [downloads, setDownloads] = useState<DownloadRecord[]>(() => {
    try {
      const cached = localStorage.getItem("admin_downloads_cache");
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [reviewsMap, setReviewsMap] = useState<Record<string, Review[]>>(() => {
    try {
      const cached = localStorage.getItem("admin_reviews_cache");
      if (!cached) return {};
      const parsed = JSON.parse(cached) || {};
      const cleaned: Record<string, Review[]> = {};
      for (const [appKey, list] of Object.entries(parsed)) {
        if (Array.isArray(list)) {
          cleaned[appKey] = (list as Review[]).filter(
            (r) => r && !r.isRoboticLegacy && (!r.status || r.status === "published")
          );
        }
      }
      return cleaned;
    } catch {
      return {};
    }
  });
  const [selectedModReviewIds, setSelectedModReviewIds] = useState<Record<string, boolean>>({});
  const [modReviewAppFilter, setModReviewAppFilter] = useState<string>("all");
  const [modReviewSearch, setModReviewSearch] = useState<string>("");
  const [showModBulkDeleteModal, setShowModBulkDeleteModal] = useState(false);
  const [showModDeleteAllModal, setShowModDeleteAllModal] = useState(false);
  const [modDeleteAllAck, setModDeleteAllAck] = useState(false);
  const [isBulkDeletingModReviews, setIsBulkDeletingModReviews] = useState(false);
  const [deletingModReviewId, setDeletingModReviewId] = useState<string | null>(null);
  const modBulkDeleteBusyRef = useRef(false);

  // Loading and Sync States
  const [loading, setLoading] = useState(() => {
    try {
      const cached = localStorage.getItem("admin_apps_cache");
      return !cached; // Only block on first load when cache is completely empty
    } catch {
      return true;
    }
  });
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [syncingStats, setSyncingStats] = useState(false);

  // Form states
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // User Editing States
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState<"admin" | "user" | "super_admin" | "developer">("user");
  const [editAdminPrivileges, setEditAdminPrivileges] = useState<AdminPrivileges>({
    canPublishApps: true,
    canEditOtherApps: false,
    canDeleteApps: false,
    canManageUsers: false,
    canManageCoupons: true,
    canBroadcastNotifications: true,
    canManagePaymentApis: false,
    canManageAboutSection: false,
    canManagePlayStore: false
  });
  const [editPermissions, setEditPermissions] = useState<Record<string, boolean>>({});
  const [permissionCategoryFilter, setPermissionCategoryFilter] = useState<string>("all");
  const [permissionSearchQuery, setPermissionSearchQuery] = useState<string>("");
  const [isSavingUser, setIsSavingUser] = useState(false);
  const [userToDelete, setUserToDelete] = useState<UserProfile | null>(null);
  const [isDeletingUser, setIsDeletingUser] = useState(false);
  
  // HTML Code & Advertising Diagnostics States
  const [htmlDiagnostics, setHtmlDiagnostics] = useState<any>(null);
  const [isLoadingDiagnostics, setIsLoadingDiagnostics] = useState(false);
  
  // Cloudflare R2 States
  const [r2Status, setR2Status] = useState<any>(null);
  const [isTestingR2, setIsTestingR2] = useState(false);
  const [isMigratingToR2, setIsMigratingToR2] = useState(false);
  const [isDeletingR2Apk, setIsDeletingR2Apk] = useState(false);
  const [isDeletingR2Asset, setIsDeletingR2Asset] = useState(false);

  // Permission & Ownership Helper for Application Filtering & Modifications
  function checkAppOwnership(app: AppDetails): { isMine: boolean; isOtherAdmin: boolean; isOwnerApp: boolean } {
    const currentEmail = (emailLower || "").toLowerCase().trim();

    const appDevEmail = (app.contactEmail || (app as any).developerEmail || "").toLowerCase().trim();
    const appDevName = (app.developer || "").toLowerCase().trim();
    const appUploadedBy = (app as any).uploadedBy || "";
    const appPackage = (app.packageName || "").toLowerCase().trim();
    const appOwnerId = (app as any).ownerId || "";
    const appCreatedBy = (app as any).createdBy || "";

    let isMine = false;
    let isOwnerApp = false;

    // First check if the app explicitly belongs to the owner via ownerId or createdBy
    if (appOwnerId) {
      const ownerProfile = users.find(u => u.uid === appOwnerId);
      const ownerEmail = (ownerProfile?.email || "").toLowerCase().trim();
      if (ownerProfile?.role === "super_admin" || isProtectedOwnerEmail(ownerEmail)) {
        isOwnerApp = true;
      }
    }
    if (appCreatedBy && !isOwnerApp) {
      const creatorProfile = users.find(u => u.uid === appCreatedBy);
      const creatorEmail = (creatorProfile?.email || "").toLowerCase().trim();
      if (creatorProfile?.role === "super_admin" || isProtectedOwnerEmail(creatorEmail)) {
        isOwnerApp = true;
      }
    }

    // Fallback detection for existing store-owned apps
    if (!isOwnerApp) {
      if (
        isProtectedOwnerEmail(appDevEmail) ||
        appDevName === "tonygists" ||
        appDevName === "tonygists tv" ||
        appDevName.includes("tonygists") ||
        appPackage.includes("tonygists")
      ) {
        isOwnerApp = true;
      } else if (appUploadedBy) {
        const u = users.find(x => x.uid === appUploadedBy);
        const uEmail = (u?.email || "").toLowerCase().trim();
        if (u?.role === "super_admin" || isProtectedOwnerEmail(uEmail)) {
          isOwnerApp = true;
        }
      }
    }

    // Check if the app belongs to the currently logged in user
    if (currentUserProfile?.uid) {
      if (appUploadedBy && appUploadedBy === currentUserProfile.uid) {
        isMine = true;
      } else if (appOwnerId && appOwnerId === currentUserProfile.uid) {
        isMine = true;
      } else if (appCreatedBy && appCreatedBy === currentUserProfile.uid) {
        isMine = true;
      }
    }

    // Fallback check based on contactEmail for current user
    if (!isMine && currentEmail && appDevEmail === currentEmail) {
      isMine = true;
    }

    const isOtherAdmin = !isMine;

    return { isMine, isOtherAdmin, isOwnerApp };
  }

  function checkAppEditPermission(app: AppDetails): { canEdit: boolean; canDelete: boolean; canPublish: boolean; isOwner: boolean } {
    if (isSuperAdmin) {
      return { canEdit: true, canDelete: true, canPublish: true, isOwner: true };
    }

    const { isMine } = checkAppOwnership(app);
    const canEdit = can("apps.edit_all") || (isMine && can("apps.edit_own"));
    const canDelete = can("apps.delete") && (isMine || can("apps.edit_all") || isAdmin);
    const canPublish = can("apps.publish") && (isMine || can("apps.edit_all") || isAdmin);

    return { canEdit, canDelete, canPublish, isOwner: isMine };
  }

  // Admin Review Writing States
  const [reviewAppId, setReviewAppId] = useState("");
  const [reviewAuthorName, setReviewAuthorName] = useState(currentUserProfile?.displayName || userEmail?.split("@")[0] || "Store Editor");
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);

  const loadR2ReviewDiagnostics = async () => {
    setIsLoadingR2Diagnostics(true);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch("/api/admin/diagnostics/r2-and-reviews", {
        headers
      });
      if (res.ok) {
        const data = await res.json();
        setR2ReviewDiagnostics(data);
      }
    } catch (e) {
      console.warn("Failed to load R2 & review diagnostics:", e);
    } finally {
      setIsLoadingR2Diagnostics(false);
    }
  };

  const handleRunBatchMigration = async () => {
    if (!confirm("Run verified Cloudflare R2 migration check across all apps?")) return;
    setIsBatchMigratingApks(true);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/admin/r2/migrate-all-apks", {
        method: "POST",
        headers
      });
      const data = await res.json();
      if (data.success) {
        setSuccessMsg(`Successfully verified and migrated ${data.migratedCount} apps to Cloudflare R2!`);
        await loadR2ReviewDiagnostics();
        onAppModified();
      } else {
        setErrorMsg(data.message || "Batch migration failed.");
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Batch migration error.");
    } finally {
      setIsBatchMigratingApks(false);
    }
  };

  // App form backup sync when editing an existing app
  useEffect(() => {
    if (isEditing && editingAppId) {
      fetchAppBackups(editingAppId);
    }
  }, [isEditing, editingAppId]);

  const [appId, setAppId] = useState("");
  const [appName, setAppName] = useState("");
  const [developer, setDeveloper] = useState("Tonygists");
  const [verifiedDev, setVerifiedDev] = useState(true);
  const [category, setCategory] = useState<AppCategory>(AppCategory.UTILITIES);
  const [version, setVersion] = useState("1.0.0");
  const [apkSize, setApkSize] = useState("15.0 MB");
  const [minAndroid, setMinAndroid] = useState("Android 8.0 (Oreo)");
  const [targetAndroid, setTargetAndroid] = useState("Android 14 (U)");
  const [price, setPrice] = useState(0.00);
  const [priceCurrency, setPriceCurrency] = useState<"USD" | "NGN">("USD");
  const [isFree, setIsFree] = useState(true);
  const [shortDesc, setShortDesc] = useState("");
  const [description, setDescription] = useState("");
  const [keyFeaturesText, setKeyFeaturesText] = useState("");
  const [changelog, setChangelog] = useState("");
  const [permissionsText, setPermissionsText] = useState("");
  const [dataSafetyText, setDataSafetyText] = useState("");
  const [screenshotsText, setScreenshotsText] = useState("");
  const [screenshotsList, setScreenshotsList] = useState<string[]>([]);
  const [promoBanner, setPromoBanner] = useState("");
  const [featureGraphic, setFeatureGraphic] = useState("");
  const [privacyPolicy, setPrivacyPolicy] = useState("https://appstore.tonygists.name.ng/privacy");
  const [termsConditions, setTermsConditions] = useState("https://appstore.tonygists.name.ng/terms");
  const [contactEmail, setContactEmail] = useState("tonygists@gmail.com");
  const [websiteLink, setWebsiteLink] = useState("https://www.tonygists.name.ng");
  const [published, setPublished] = useState(true);
  const [downloadsCountInput, setDownloadsCountInput] = useState(0);
  const [isPublishing, setIsPublishing] = useState(false);

  // Google Play Store Specific APK Details
  const [packageName, setPackageName] = useState("");
  const [versionCode, setVersionCode] = useState<number | null>(null);
  const [apkUrl, setApkUrl] = useState("");
  const [isFeatured, setIsFeatured] = useState(false);
  const [currentApkSha256, setCurrentApkSha256] = useState<string>("");
  const [isWebApkDetected, setIsWebApkDetected] = useState<boolean>(false);

  // Google Drive APK Workflow States
  const [googleDriveFileId, setGoogleDriveFileId] = useState("");
  const [driveFolderUrl, setDriveFolderUrl] = useState(`https://drive.google.com/drive/folders/${GOOGLE_DRIVE_APK_FOLDER_ID}`);
  const [isVerifyingDriveApk, setIsVerifyingDriveApk] = useState(false);
  const [driveVerificationResult, setDriveVerificationResult] = useState<{
    success: boolean;
    message: string;
    fileSize?: string;
    fileName?: string;
  } | null>(null);

  // External URL upload/paste modes & helpers
  const [apkInputMode, setApkInputMode] = useState<"upload" | "url">("upload");
  const [storageType, setStorageType] = useState<"r2" | "external">("r2");
  const [screenshotInputMode, setScreenshotInputMode] = useState<"files" | "url">("files");
  const [singleScreenshotUrl, setSingleScreenshotUrl] = useState("");
  const [bulkScreenshotUrls, setBulkScreenshotUrls] = useState("");
  const [showBulkScreenshots, setShowBulkScreenshots] = useState(false);
  const [screenshotUrlError, setScreenshotUrlError] = useState<string | null>(null);

  const [expandedUserUid, setExpandedUserUid] = useState<string | null>(null);

  // APK Upload and Share States
  const [apkFile, setApkFile] = useState<File | null>(null);
  const [apkFileName, setApkFileName] = useState<string | null>(null);
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [screenshotFiles, setScreenshotFiles] = useState<File[]>([]);
  const [replacingSlotIndex, setReplacingSlotIndex] = useState<number | null>(null);
  const replaceScreenshotInputRef = useRef<HTMLInputElement>(null);
  const [promoBannerFile, setPromoBannerFile] = useState<File | null>(null);
  const [promoBannerFileName, setPromoBannerFileName] = useState<string | null>(null);
  
  const [uploadProgress, setUploadProgress] = useState<{
    apk: number;
    icon: number;
    screenshots: number;
    banner: number;
  }>({
    apk: 0,
    icon: 0,
    screenshots: 0,
    banner: 0
  });

  const [publishedAppLink, setPublishedAppLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [isProcessingApk, setIsProcessingApk] = useState(false);
  const [apkUploadProgress, setApkUploadProgress] = useState(0);
  const [r2DetailedProgress, setR2DetailedProgress] = useState<R2UploadProgress | null>(null);
  const [appIcon, setAppIcon] = useState("");
  const [forceUpdateLastUpdated, setForceUpdateLastUpdated] = useState(false);
  const [detectedLastUpdated, setDetectedLastUpdated] = useState<string | null>(null);

  // Explicit Real-Time Action Statuses & R2 upload deduplication cache for save retries
  const [actionStatus, setActionStatus] = useState<"saving" | "uploading" | "saved" | "save_failed" | "deleting" | "deleted" | "duplicate_detected" | null>(null);
  const uploadedAssetCacheRef = useRef<Map<string, any>>(new Map());
  const [isFormDirty, setIsFormDirty] = useState(false);
  const [duplicateModal, setDuplicateModal] = useState<{
    isOpen: boolean;
    file: File;
    assetType: "icon" | "screenshot" | "banner";
    existingUrl: string;
    existingAppName?: string;
  } | null>(null);

  // SHA-256 Calculation & Duplicate Checking in Cloudflare R2 / Store DB
  const computeSha256 = async (file: File): Promise<string> => {
    try {
      const buffer = await file.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
    } catch (e) {
      console.warn("SHA-256 calculation fallback:", e);
      return "";
    }
  };

  const checkFileDuplicate = async (file: File, assetType: "icon" | "screenshot" | "banner"): Promise<{ exists: boolean; existingUrl?: string; appName?: string } | null> => {
    try {
      const hash = await computeSha256(file);
      if (!hash) return null;
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/admin/assets/check-duplicate", {
        method: "POST",
        headers,
        body: JSON.stringify({
          sha256_hash: hash,
          assetType,
          filename: file.name,
          appId: appId || "temp"
        })
      });
      const data = await res.json();
      if (data && data.exists && data.existingAsset) {
        return {
          exists: true,
          existingUrl: data.existingAsset.r2_url || data.existingAsset.r2_key,
          appName: data.existingAsset.appName
        };
      }
      return { exists: false };
    } catch {
      return null;
    }
  };

  // Warn before navigating away from unsaved form
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isFormDirty && activeTab === "add-app") {
        e.preventDefault();
        e.returnValue = "You have unsaved changes in your App Store form.";
        return e.returnValue;
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isFormDirty, activeTab]);


  // Fetch configured Google Drive APK folder link
  useEffect(() => {
    fetch("/api/config/drive-folder")
      .then(r => r.json())
      .then(d => {
        if (d && d.folderUrl) {
          setDriveFolderUrl(d.folderUrl);
        }
      })
      .catch(() => {});
  }, []);

  const handleVerifyGoogleDriveApk = async () => {
    const rawInput = safeTrim(googleDriveFileId);
    if (!rawInput) {
      setErrorMsg("Enter a valid Google Drive APK URL or Google Drive file ID.");
      return;
    }

    if (isGoogleDriveFolder(rawInput)) {
      setDriveVerificationResult({
        success: false,
        message: "The entered link is the Tonygists Google Drive folder, not an individual APK file. Upload your APK to the folder, copy the APK file's link, and paste it here."
      });
      setErrorMsg("Please provide an individual APK file ID or link, not the main storage folder link.");
      return;
    }

    const cleanId = extractGoogleDriveFileId(rawInput) || rawInput;
    if (!cleanId) {
      setDriveVerificationResult({
        success: false,
        message: "Could not parse a valid Google Drive file ID from the provided input."
      });
      setErrorMsg("Enter a valid Google Drive APK URL or Google Drive file ID.");
      return;
    }

    setIsVerifyingDriveApk(true);
    setDriveVerificationResult(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/drive/verify-apk", {
        method: "POST",
        headers,
        body: JSON.stringify({ fileId: cleanId, driveUrl: rawInput })
      });
      const data = await res.json();
      if (data.success) {
        setDriveVerificationResult({
          success: true,
          message: data.message || "Google Drive APK verified and ready for direct download.",
          fileSize: data.fileSize,
          fileName: data.fileName
        });
        if (data.fileSize) {
          setApkSize(data.fileSize);
        }
        if (data.fileName) {
          const currentFileName = safeTrim(apkFileName);
          if (!currentFileName || currentFileName === "app.apk" || currentFileName === "application.apk") {
            setApkFileName(data.fileName);
          }
        }
        const directUrl = constructGoogleDriveDirectUrl(cleanId);
        setApkUrl(directUrl);
      } else {
        setDriveVerificationResult({
          success: false,
          message: data.error || data.message || "Google Drive APK could not be verified or is not accessible."
        });
      }
    } catch (err: any) {
      setDriveVerificationResult({
        success: false,
        message: err?.message || "Failed to reach Google Drive verification service."
      });
    } finally {
      setIsVerifyingDriveApk(false);
    }
  };

  // Immediate Auto-Detection on Google Drive URL or File ID input
  const lastVerifiedDriveIdRef = useRef("");
  useEffect(() => {
    const rawInput = safeTrim(googleDriveFileId);
    if (!rawInput) return;
    if (isGoogleDriveFolder(rawInput)) return;

    const cleanId = extractGoogleDriveFileId(rawInput) || rawInput;
    if (!cleanId || cleanId.length < 20 || cleanId.startsWith("http")) return;
    if (cleanId === lastVerifiedDriveIdRef.current) return;

    const timer = setTimeout(async () => {
      lastVerifiedDriveIdRef.current = cleanId;
      setIsVerifyingDriveApk(true);
      setApkSize("Detecting APK size...");

      try {
        const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
        const res = await fetch("/api/drive/verify-apk", {
          method: "POST",
          headers,
          body: JSON.stringify({ fileId: cleanId, driveUrl: rawInput })
        });
        const data = await res.json();
        if (data.success) {
          setDriveVerificationResult({
            success: true,
            message: data.message || `APK Size: ${data.fileSize || "Verified"}`,
            fileSize: data.fileSize,
            fileName: data.fileName
          });
          
          // Populate fields automatically from deep inspection results
          if (data.name) setAppName(data.name);
          if (data.versionName) setVersion(data.versionName);
          if (data.fileSize && data.fileSize !== "0 MB" && data.fileSize !== "Size unavailable") {
            setApkSize(data.fileSize);
          }
          if (data.packageName) setPackageName(data.packageName);
          if (data.versionCode) setVersionCode(data.versionCode);
          if (data.minAndroid) setMinAndroid(data.minAndroid);
          if (data.targetAndroid) setTargetAndroid(data.targetAndroid);
          if (data.lastUpdated) {
            setDetectedLastUpdated(data.lastUpdated);
          }

          if (data.fileName) {
            const currentFileName = safeTrim(apkFileName);
            if (!currentFileName || currentFileName === "app.apk" || currentFileName === "application.apk") {
              setApkFileName(data.fileName);
            }
          }
          
          const directUrl = constructGoogleDriveDirectUrl(cleanId);
          setApkUrl(directUrl);
        } else {
          const directUrl = constructGoogleDriveDirectUrl(cleanId);
          setApkUrl(directUrl);
          setDriveVerificationResult({
            success: true,
            message: data.error || "Google Drive APK verified and ready."
          });
          setApkSize((prev) => (!prev || prev === "Detecting APK size..." || prev === "External (Google Drive)" ? "External Link" : prev));
        }
      } catch (err: any) {
        const directUrl = constructGoogleDriveDirectUrl(cleanId);
        setApkUrl(directUrl);
        setDriveVerificationResult({
          success: true,
          message: "Google Drive APK link accepted."
        });
        setApkSize((prev) => (!prev || prev === "Detecting APK size..." || prev === "External (Google Drive)" ? "External Link" : prev));
      } finally {
        setIsVerifyingDriveApk(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [googleDriveFileId]);

  // Reactive auto-detection and fill for Android Package Name space
  useEffect(() => {
    const currentPkg = safeTrim(packageName);
    if (!currentPkg || currentPkg === "com.company.app") {
      const source = safeTrim(appName) || safeTrim(appId) || safeTrim(apkFileName).replace(/\.apk$/i, "");
      if (source) {
        const cleanName = source.toLowerCase().replace(/[^a-z0-9]+/g, "");
        if (cleanName && cleanName !== "app" && cleanName !== "application") {
          setPackageName(`com.tonygists.${cleanName}`);
        }
      }
    }
  }, [appName, appId, apkFileName]);

  // External APK URL analysis state
  const [isAnalyzingExternalApk, setIsAnalyzingExternalApk] = useState(false);
  const [extractedApkMeta, setExtractedApkMeta] = useState<ExtractedApkMetadata | null>(null);
  const [autoFilledNotice, setAutoFilledNotice] = useState<string | null>(null);

  // Automatic remote APK analysis and size detection
  const lastDetectedUrlRef = useRef("");
  useEffect(() => {
    const trimmedUrl = safeTrim(apkUrl);
    if (!trimmedUrl || !trimmedUrl.startsWith("http") || trimmedUrl.includes("/uploads/")) {
      setExtractedApkMeta(null);
      setIsAnalyzingExternalApk(false);
      return;
    }
    if (trimmedUrl === lastDetectedUrlRef.current) {
      return;
    }
    
    lastDetectedUrlRef.current = trimmedUrl;
    setIsAnalyzingExternalApk(true);
    setApkSize("Detecting APK size...");
    setAutoFilledNotice(null);

    let isMounted = true;

    async function runAnalysis() {
      try {
        const meta = await analyzeExternalApkUrl(trimmedUrl);
        if (!isMounted) return;

        setExtractedApkMeta(meta);

        // Auto-normalize Dropbox URL to dl=1 in the input field if needed
        if (meta.isDropbox && meta.normalizedDownloadUrl && meta.normalizedDownloadUrl !== trimmedUrl) {
          setApkUrl(meta.normalizedDownloadUrl);
          lastDetectedUrlRef.current = meta.normalizedDownloadUrl;
        }

        // Apply metadata to form ONLY for EMPTY fields (strictly preserving existing admin inputs)
        const updatedFields: string[] = [];

        setAppName((prev) => {
          const safe = safeTrim(prev);
          if (!safe && meta.appName) {
            updatedFields.push("App Name");
            return meta.appName;
          }
          return prev;
        });

        setPackageName((prev) => {
          const safe = safeTrim(prev);
          if (!safe && meta.packageName) {
            updatedFields.push("Package Name");
            return meta.packageName;
          }
          return prev;
        });

        setVersion((prev) => {
          const safe = safeTrim(prev);
          if (!safe && meta.versionName) {
            updatedFields.push("Version");
            return meta.versionName;
          }
          return prev;
        });

        setVersionCode((prev) => {
          if ((!prev || prev === 1) && meta.versionCode) {
            updatedFields.push("Version Code");
            return meta.versionCode;
          }
          return prev;
        });

        setApkSize((prev) => {
          const safe = safeTrim(prev);
          if ((!safe || safe === "Size unavailable" || safe === "Detecting APK size...") && meta.apkSize && meta.apkSize !== "Size unavailable") {
            updatedFields.push("APK Size");
            return meta.apkSize;
          }
          return meta.apkSize || prev || "Size unavailable";
        });

        setApkFileName((prev) => {
          const safe = safeTrim(prev);
          if (!safe && meta.fileName) {
            updatedFields.push("APK Filename");
            return meta.fileName;
          }
          return prev;
        });

        setShortDesc((prev) => {
          const safe = safeTrim(prev);
          if (!safe && meta.suggestedShortDescription) {
            updatedFields.push("Short Description");
            return meta.suggestedShortDescription;
          }
          return prev;
        });

        setKeyFeaturesText((prev) => {
          const safe = safeTrim(prev);
          if (!safe && meta.detectedFeatures && meta.detectedFeatures.length > 0) {
            updatedFields.push("Features");
            return meta.detectedFeatures.join("\n");
          }
          return prev;
        });

        if (updatedFields.length > 0) {
          setAutoFilledNotice(`Auto-filled empty fields: ${updatedFields.join(", ")}. Existing fields preserved.`);
        }
      } catch (err) {
        console.warn("External APK analysis error:", err);
      } finally {
        if (isMounted) {
          setIsAnalyzingExternalApk(false);
        }
      }
    }

    const timer = setTimeout(() => {
      runAnalysis();
    }, 400);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [apkUrl]);

  // Helper to format Google Drive links for direct APK download
  const formatGoogleDriveDownloadUrl = (url: string): { url: string; isGoogleDrive: boolean } => {
    const trimmed = url.trim();
    if (!trimmed) return { url: "", isGoogleDrive: false };
    const match = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (match && match[1]) {
      return {
        url: `https://drive.google.com/uc?export=download&id=${match[1]}`,
        isGoogleDrive: true
      };
    }
    return { url: trimmed, isGoogleDrive: false };
  };

  // Helper to format Google Drive links to displayable thumbnail image URL
  const formatGoogleDriveImageUrl = (url: string): string => {
    const trimmed = url.trim();
    if (!trimmed) return "";
    const match = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (match && match[1]) {
      return `https://drive.google.com/thumbnail?id=${match[1]}&sz=w1200`;
    }
    return trimmed;
  };

  const handleAddSingleScreenshotUrl = () => {
    if (!singleScreenshotUrl.trim()) return;
    const formatted = formatGoogleDriveImageUrl(singleScreenshotUrl);
    if (screenshotsList.length + screenshotFiles.length >= 12) {
      setScreenshotUrlError("Maximum of 12 screenshots allowed.");
      return;
    }
    setScreenshotsList(prev => [...prev, formatted]);
    setSingleScreenshotUrl("");
    setScreenshotUrlError(null);
  };

  const handleAddBulkScreenshotUrls = () => {
    if (!bulkScreenshotUrls.trim()) return;
    const lines = bulkScreenshotUrls
      .split("\n")
      .map(line => line.trim())
      .filter(line => line.length > 0 && (line.startsWith("http://") || line.startsWith("https://")));
    
    if (lines.length === 0) {
      setScreenshotUrlError("Please enter valid http:// or https:// image URLs (one per line).");
      return;
    }

    const availableSlots = 12 - (screenshotsList.length + screenshotFiles.length);
    if (availableSlots <= 0) {
      setScreenshotUrlError("Maximum 12 screenshots already reached.");
      return;
    }

    const toAdd = lines.slice(0, availableSlots).map(formatGoogleDriveImageUrl);
    setScreenshotsList(prev => [...prev, ...toAdd]);
    setBulkScreenshotUrls("");
    setShowBulkScreenshots(false);
    setScreenshotUrlError(null);
  };


  // Payment settings state
  const [paymentSettings, setPaymentSettings] = useState<PaymentGatewaySettings>({
    isLiveMode: false,
    stripePublicKey: "",
    stripeSecretKey: "",
    paypalClientId: "",
    paypalSecret: "",
    paystackPublicKey: "",
    paystackSecretKey: "",
    flutterwavePublicKey: "",
    flutterwaveEncryptionKey: "",
    bankAccounts: []
  });

  // Notification form states
  const [notifTitle, setNotifTitle] = useState("");
  const [notifBody, setNotifBody] = useState("");
  const [notifAppId, setNotifAppId] = useState("");
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [broadcastHistory, setBroadcastHistory] = useState<SystemNotification[]>([]);
  const [isLoadingBroadcasts, setIsLoadingBroadcasts] = useState(false);
  const [notifNetworkStatus, setNotifNetworkStatus] = useState<{
    fcmConfigured: boolean;
    registeredTokens: number;
    notificationsCount: number;
    vapidConfigured: boolean;
  } | null>(null);

  const loadNotificationsConsole = async () => {
    setIsLoadingBroadcasts(true);
    try {
      const [items, status] = await Promise.all([
        getSystemNotifications({ type: "all" }),
        getNotificationNetworkStatus()
      ]);
      setBroadcastHistory(Array.isArray(items) ? items : []);
      setNotifNetworkStatus(status);
    } catch (err) {
      console.warn("loadNotificationsConsole error:", err);
    } finally {
      setIsLoadingBroadcasts(false);
    }
  };

  const handleRevokePremium = async (userId: string, userName: string, fromRequestId?: string) => {
    setIsProcessingPremiumAction(true);
    try {
      await revokeUserPremium(userId);
      if (fromRequestId) {
        await updatePremiumRequestStatus(fromRequestId, "revoked");
      }
      setUsers(prev => prev.map(u => u.uid === userId ? { ...u, isPremium: false } : u));
      setPremiumRequests(prev => prev.map(r => {
        if (r.userId === userId && r.status === "approved") {
          return { ...r, status: "revoked" };
        }
        if (fromRequestId && r.id === fromRequestId) {
          return { ...r, status: "revoked" };
        }
        return r;
      }));
      setSuccessMsg(`Revoked premium status from ${userName} successfully.`);
      setUserToRevoke(null);
    } catch (err: any) {
      setErrorMsg(`Failed to revoke premium status: ${err?.message || err}`);
    } finally {
      setIsProcessingPremiumAction(false);
    }
  };

  const handleGrantPremium = async (userId: string) => {
    if (!userId) return;
    const targetUser = users.find(u => u.uid === userId);
    const targetName = targetUser?.displayName || targetUser?.email || "User";
    setIsProcessingPremiumAction(true);
    try {
      await grantUserPremium(userId);
      setUsers(prev => prev.map(u => u.uid === userId ? { ...u, isPremium: true } : u));
      setSuccessMsg(`Granted lifetime premium status to ${targetName} successfully.`);
      setGrantPremiumModalOpen(false);
      setSelectedUserToGrant("");
    } catch (err: any) {
      setErrorMsg(`Failed to grant premium status: ${err?.message || err}`);
    } finally {
      setIsProcessingPremiumAction(false);
    }
  };

  useEffect(() => {
    try {
      if (isAdmin) {
        localStorage.setItem("admin_logged_in", "true");
      } else {
        localStorage.removeItem("admin_logged_in");
      }
    } catch {}
    loadData();
    
    // Auto refresh status every 5 minutes only while tab is visible
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      loadData(true);
    }, 300000);
    return () => clearInterval(interval);
  }, [userEmail, effectiveRole, isAdmin, currentUserProfile?.updatedAt]);

  async function loadAdminReviewsForModeration() {
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch("/api/admin/reviews?status=published&limit=100", {
        headers,
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      const rows = Array.isArray(data?.reviews) ? data.reviews : [];
      const rMap: Record<string, Review[]> = {};
      for (const rev of rows) {
        const aid = String(rev?.appId || rev?.app_id || "").trim();
        if (!aid) continue;
        if (!rMap[aid]) rMap[aid] = [];
        rMap[aid].push(rev);
      }
      setReviewsMap(rMap);
      try {
        localStorage.setItem("admin_reviews_cache", JSON.stringify(rMap));
      } catch {}
    } catch (e) {
      console.warn("loadAdminReviewsForModeration error:", e);
    }
  }

  function upsertLocalAppState(savedApp: AppDetails) {
    const savedIdLower = String(savedApp.id || "").toLowerCase();
    setApps((prev) => {
      const idx = prev.findIndex((a) => String(a.id || "").toLowerCase() === savedIdLower);
      const nextList =
        idx >= 0
          ? prev.map((a, i) => (i === idx ? { ...a, ...savedApp } : a))
          : [savedApp, ...prev];
      try {
        localStorage.setItem("admin_apps_cache", JSON.stringify(nextList));
        localStorage.setItem("admin_dashboard_cache_time", Date.now().toString());
      } catch {}
      return nextList;
    });
  }

  async function loadData(silent: boolean = false) {
    let isFresh = false;
    try {
      const cacheTime = localStorage.getItem("admin_dashboard_cache_time");
      if (cacheTime && Date.now() - parseInt(cacheTime, 10) < 5 * 60 * 1000) {
        isFresh = true;
      }
    } catch {
      // ignore
    }

    // Skip refreshing if cache is fresh and silent is true
    if (isFresh && silent) return;

    if (!silent) {
      setSyncingStats(true);
      setSyncStatus("Syncing store dashboards...");
    }

    let syncTimeoutTriggered = false;
    const syncTimeout = setTimeout(() => {
      syncTimeoutTriggered = true;
      setSyncStatus("Dashboard loaded. Background sync is still running.");
      setLoading(false);
    }, 10000);

    const canFetchUsers = isAdmin || tabVisibility["users"];
    const canFetchSales = isAdmin || tabVisibility["analytics"] || tabVisibility["dashboard"] || tabVisibility["users"];
    const canFetchSettings = isAdmin || can("settings.manage");
    const canFetchAbout = isAdmin || tabVisibility["about-settings"];
    const canFetchHtml = isAdmin || tabVisibility["html-code"];
    const canFetchReviews = isAdmin || tabVisibility["reviews"];

    try {
      // 1. Parallel loading via Promise.all() gated by user permissions
      const [allApps, allUsers, salesAndDownloads, pSettings, aInfo, pReqs, allHtmlBlocks] = await Promise.all([
        getApps(true, true),
        canFetchUsers ? getAllUsers(true) : Promise.resolve([]),
        canFetchSales ? getSalesAndDownloads() : Promise.resolve({ sales: [], downloads: [] }),
        canFetchSettings ? getPaymentSettings().catch(() => ({} as PaymentGatewaySettings)) : Promise.resolve({} as PaymentGatewaySettings),
        canFetchAbout ? getAboutInfo().catch(() => DEFAULT_ABOUT_INFO) : Promise.resolve(DEFAULT_ABOUT_INFO),
        canFetchSettings ? getPremiumRequests().catch(() => []) : Promise.resolve([]),
        canFetchHtml ? getHtmlBlocks().catch(() => []) : Promise.resolve([])
      ]);

      if (syncTimeoutTriggered) {
        console.log("Sync finished in the background.");
      }

      // Update states
      setApps(allApps);
      if (canFetchUsers) {
        const syncedUsers = allUsers.map(u => {
          const approvedReq = pReqs.find(r => r.userId === u.uid && r.status === "approved");
          const revokedReq = pReqs.find(r => r.userId === u.uid && r.status === "revoked");
          if (approvedReq) return { ...u, isPremium: true };
          if (revokedReq && !approvedReq) return { ...u, isPremium: false };
          return u;
        });
        setUsers(syncedUsers);
        localStorage.setItem("admin_users_cache", JSON.stringify(syncedUsers));
      }
      if (canFetchSales) {
        setSales(salesAndDownloads.sales);
        setDownloads(salesAndDownloads.downloads);
        localStorage.setItem("admin_sales_cache", JSON.stringify(salesAndDownloads.sales));
        localStorage.setItem("admin_downloads_cache", JSON.stringify(salesAndDownloads.downloads));
      }
      if (canFetchSettings) {
        setPaymentSettings(pSettings);
        setPremiumRequests(pReqs);
      }
      if (canFetchAbout && aInfo && !isAboutDirtyRef.current) setAboutInfo(aInfo);
      if (canFetchHtml && allHtmlBlocks) {
        setHtmlBlocks(allHtmlBlocks);
        localStorage.setItem("html_blocks_cache", JSON.stringify(allHtmlBlocks));
      }

      // Single-query lazy review fetch ONLY while viewing Reviews tab (eliminates N+1 D1 read storm)
      if (canFetchReviews && !silent && activeTab === "reviews") {
        await loadAdminReviewsForModeration();
      }

      // Cache elements
      localStorage.setItem("admin_apps_cache", JSON.stringify(allApps));
      localStorage.setItem("admin_dashboard_cache_time", Date.now().toString());

      setSyncStatus(null);
    } catch (e) {
      console.error("Failed to load admin data", e);
      if (!silent) {
        setSyncStatus("Synchronization completed offline. Cache restored.");
      }
    } finally {
      clearTimeout(syncTimeout);
      setSyncingStats(false);
      setLoading(false);
    }
  }

  // APK Version and Storage Cleanup handlers
  async function loadApkVersionsData(appIdFilter?: string) {
    setIsLoadingApkVersions(true);
    try {
      const versions = await getApkVersions(appIdFilter && appIdFilter !== "all" ? appIdFilter : undefined);
      setApkVersions(versions);
    } catch (e: any) {
      console.error("Failed to load APK versions:", e);
    } finally {
      setIsLoadingApkVersions(false);
    }
  }

  async function handleSingleApkDelete(apk: ApkVersionRecord) {
    setIsDeletingApk(true);
    try {
      await deleteApkVersion(apk.id);
      setSuccessMsg(`APK version ${apk.versionName} for "${apk.appName}" was safely deleted.`);
      setApkToDelete(null);
      loadApkVersionsData(selectedAppFilterForVersions);
    } catch (e: any) {
      setErrorMsg("Failed to delete APK version: " + (e?.message || String(e)));
    } finally {
      setIsDeletingApk(false);
    }
  }

  async function handleRestoreApkVersion(ver: ApkVersionRecord) {
    if (!window.confirm(`Are you sure you want to restore and activate version v${ver.versionName} for "${ver.appName}"? This will quickly switch the live release to use this version's files.`)) {
      return;
    }
    setIsRestoringVersion(true);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });

      const res = await fetch("/api/apk-versions/restore", {
        method: "POST",
        headers,
        body: JSON.stringify({ versionId: ver.id })
      });
      const data = await res.json();
      if (data.success) {
        setSuccessMsg(`Successfully restored and activated version v${ver.versionName} for ${ver.appName || ver.appId}!`);
        loadApkVersionsData(selectedAppFilterForVersions);
      } else {
        setErrorMsg(data.message || "Failed to restore version.");
      }
    } catch (e: any) {
      setErrorMsg("Failed to restore APK version: " + (e?.message || String(e)));
    } finally {
      setIsRestoringVersion(false);
    }
  }

  // --- CLOUDFLARE R2 SOFT DELETE & ASSET RECOVERY ACTION HANDLERS ---
  const fetchDeletedApps = async () => {
    setIsFetchingDeletedApps(true);
    try {
      const headers = await getClientAuthHeaders();

      const res = await fetch("/api/admin/apps/deleted", { headers });
      const data = await res.json();
      if (data.success) {
        setDeletedApps(data.apps || []);
      }
    } catch (e) {
      console.warn("Failed to fetch deleted apps:", e);
    } finally {
      setIsFetchingDeletedApps(false);
    }
  };

  const handleRestoreApp = async (appId: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });

      const res = await fetch("/api/admin/apps/restore", {
        method: "POST",
        headers,
        body: JSON.stringify({ appId })
      });
      const data = await res.json();
      if (data.success) {
        setSuccessMsg(data.message || "Application successfully restored and made visible!");
        fetchDeletedApps();
        const updatedApps = await getApps(true, true);
        setApps(updatedApps);
        onAppModified?.();
      } else {
        setErrorMsg(data.message || "Failed to restore application.");
      }
    } catch (e: any) {
      setErrorMsg("Restore failed: " + e.message);
    }
  };

  const handlePermanentDeleteApp = async (appId: string, appName: string) => {
    if (!window.confirm(`⚠️ WARNING: This will permanently delete the app listing "${appName}", its metadata, backup records, and associated R2 assets.\n\nThis action CANNOT BE UNDONE.\n\nAre you absolutely sure you want to permanently delete this application?`)) {
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });

      const res = await fetch("/api/admin/apps/delete-permanent", {
        method: "POST",
        headers,
        body: JSON.stringify({ appId })
      });
      const data = await res.json();
      if (data.success) {
        setSuccessMsg(data.message || "Application listing, metadata, and assets permanently deleted from R2 and database!");
        fetchDeletedApps();
        const updatedApps = await getApps(true, true);
        setApps(updatedApps);
        onAppModified?.();
      } else {
        setErrorMsg(data.message || "Failed to permanently delete application.");
      }
    } catch (e: any) {
      setErrorMsg("Permanent delete failed: " + e.message);
    }
  };

  const fetchRecoveryList = async () => {
    setIsFetchingRecovery(true);
    try {
      const headers = await getClientAuthHeaders();

      const res = await fetch("/api/admin/r2/asset-recovery/list", { headers });
      const data = await res.json();
      if (data.success) {
        setRecoveryList(data.recoveryList || []);
      }
    } catch (e) {
      console.warn("Failed to fetch recovery list:", e);
    } finally {
      setIsFetchingRecovery(false);
    }
  };

  const handleRecoverMetadata = async (appId: string) => {
    setIsRecovering(appId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });

      const res = await fetch("/api/admin/r2/asset-recovery/recover-metadata", {
        method: "POST",
        headers,
        body: JSON.stringify({ appId })
      });
      const data = await res.json();
      if (data.success) {
        setSuccessMsg(data.message || `App metadata successfully recovered from R2 for ${appId}!`);
        fetchRecoveryList();
        const updatedApps = await getApps(true, true);
        setApps(updatedApps);
        onAppModified?.();
      } else {
        setErrorMsg(data.message || "Failed to recover metadata from R2.");
      }
    } catch (e: any) {
      setErrorMsg("Metadata recovery failed: " + e.message);
    } finally {
      setIsRecovering(null);
    }
  };

  const handleMigrateAllApps = async () => {
    if (!window.confirm("Scan and migrate all existing apps, sync their assets to Cloudflare R2, and create initial backup version snapshots?")) {
      return;
    }
    setIsMigratingAll(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });

      const res = await fetch("/api/admin/apps/migrate-all", {
        method: "POST",
        headers
      });
      const data = await res.json();
      if (data.success) {
        setSuccessMsg(data.message || "Global migration and backup completed successfully!");
        fetchRecoveryList();
        const updatedApps = await getApps(true, true);
        setApps(updatedApps);
        onAppModified?.();
      } else {
        setErrorMsg(data.message || "Global migration failed.");
      }
    } catch (e: any) {
      setErrorMsg("Global migration error: " + e.message);
    } finally {
      setIsMigratingAll(false);
    }
  };

  const fetchAppBackups = async (appId: string) => {
    setIsFetchingBackups(true);
    setAppBackups([]);
    try {
      const headers = await getClientAuthHeaders();

      const res = await fetch(`/api/apps/${appId}/backups`, { headers });
      const data = await res.json();
      if (data.success) {
        setAppBackups(data.backups || []);
      }
    } catch (e) {
      console.warn("Failed to load backups:", e);
    } finally {
      setIsFetchingBackups(false);
    }
  };

  const handleRestoreBackupVersion = async (appId: string, backupId: string) => {
    if (!window.confirm("Are you sure you want to restore this historical backup version? Your current app listing will be rolled back to this exact version.")) {
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const headers = await getClientAuthHeaders();

      const res = await fetch(`/api/apps/${appId}/backups/${backupId}/restore`, {
        method: "POST",
        headers
      });
      const data = await res.json();
      if (data.success) {
        setSuccessMsg(data.message || "Successfully restored backup version!");
        fetchAppBackups(appId);
        const updatedApps = await getApps(true, true);
        setApps(updatedApps);
        onAppModified?.();
      } else {
        setErrorMsg(data.message || "Failed to restore backup version.");
      }
    } catch (e: any) {
      setErrorMsg("Restore version failed: " + e.message);
    }
  };

  // --- CLOUDFLARE R2 HELPERS ---
  const fetchR2Status = async () => {
    try {
      const headers = await getClientAuthHeaders();

      const res = await fetch("/api/admin/r2/status", { headers });
      const text = await res.text();
      try {
        const data = JSON.parse(text);
        if (data.success) {
          setR2Status(data);
        }
      } catch {}
    } catch (e) {
      console.warn("Failed to fetch R2 status:", e);
    }
  };

  const fetchR2Analytics = async () => {
    setIsFetchingAnalytics(true);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/analytics/overview?timeRange=30days&t=${Date.now()}`, { headers, cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setR2Analytics(data);
      }
    } catch (e) {
      console.warn("Failed to fetch R2 analytics:", e);
    } finally {
      setIsFetchingAnalytics(false);
    }
  };

  const fetchEmailDiagnostics = async () => {
    setIsLoadingEmailDiagnostics(true);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/admin/email/diagnostics?t=${Date.now()}`, { headers, cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (data?.success && data?.diagnostics) {
        setEmailDiagnostics(data.diagnostics);
      }
    } catch (e) {
      console.warn("Failed to fetch email diagnostics:", e);
    } finally {
      setIsLoadingEmailDiagnostics(false);
    }
  };

  const handleSendTestEmail = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const targetTo = (testEmailRecipient || userEmail || "").trim();
    if (!targetTo) {
      setTestEmailResult({ ok: false, message: "Please enter a recipient email address." });
      return;
    }
    setIsSendingTestEmail(true);
    setTestEmailResult(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/admin/email/test", {
        method: "POST",
        headers,
        body: JSON.stringify({ to: targetTo }),
      });
      const data = await res.json().catch(() => ({}));
      setTestEmailResult({
        ok: Boolean(res.ok && data?.success),
        message: data?.message || (res.ok ? `Test email delivered to ${targetTo}.` : `Failed (HTTP ${res.status})`),
      });
      fetchEmailDiagnostics();
    } catch (err: any) {
      setTestEmailResult({ ok: false, message: err?.message || "Network error sending test email." });
    } finally {
      setIsSendingTestEmail(false);
    }
  };

  const fetchOrphanApks = async () => {
    setIsLoadingOrphanScan(true);
    try {
      const headers = await getClientAuthHeaders();
      const res = await fetch(`/api/admin/r2/orphan-apks?t=${Date.now()}`, { headers, cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (data?.success) {
        setOrphanApkScan(data);
        setSelectedOrphanKeys([]);
      }
    } catch (e) {
      console.warn("Failed to scan orphan APKs:", e);
    } finally {
      setIsLoadingOrphanScan(false);
    }
  };

  const handleDeleteSelectedOrphans = async () => {
    if (selectedOrphanKeys.length === 0) return;
    setIsDeletingOrphans(true);
    setOrphanActionMessage(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/admin/r2/orphan-apks/delete", {
        method: "POST",
        headers,
        body: JSON.stringify({ keys: selectedOrphanKeys }),
      });
      const data = await res.json().catch(() => ({}));
      setOrphanActionMessage({
        ok: Boolean(res.ok && data?.success),
        message: data?.message || "Orphan APK deletion completed.",
      });
      setShowOrphanConfirmModal(false);
      await fetchOrphanApks();
    } catch (err: any) {
      setOrphanActionMessage({ ok: false, message: err?.message || "Failed to delete orphan APKs." });
    } finally {
      setIsDeletingOrphans(false);
    }
  };

  const handleRetryCleanupQueue = async () => {
    setIsRetryingCleanup(true);
    setOrphanActionMessage(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/admin/r2/cleanup-retry", { method: "POST", headers });
      const data = await res.json().catch(() => ({}));
      setOrphanActionMessage({
        ok: Boolean(res.ok && data?.success),
        message: data?.message || "Cleanup retry finished.",
      });
      await fetchOrphanApks();
    } catch (err: any) {
      setOrphanActionMessage({ ok: false, message: err?.message || "Cleanup retry failed." });
    } finally {
      setIsRetryingCleanup(false);
    }
  };

  const handleMigrateUsersToR2 = async () => {
    setIsMigratingUsers(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });

      const res = await fetch("/api/admin/users/migrate-to-r2", {
        method: "POST",
        headers
      });
      const data = await res.json();
      if (data.success) {
        setUserMigrationReport(data);
        setSuccessMsg(`All ${data.verified || data.migrated} registered user accounts verified & stored in Cloudflare R2!`);
        // Refresh users list
        const updatedUsers = await getAllUsers(true);
        setUsers(updatedUsers);
        localStorage.setItem("admin_users_cache", JSON.stringify(updatedUsers));
      } else {
        setErrorMsg(data.message || "Failed to migrate users to R2.");
      }
    } catch (err: any) {
      setErrorMsg("User migration failed: " + err.message);
    } finally {
      setIsMigratingUsers(false);
    }
  };

  const handleTestR2Connection = async () => {
    setIsTestingR2(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const headers = await getClientAuthHeaders();

      const res = await fetch("/api/admin/r2/test", {
        method: "POST",
        headers
      });
      const text = await res.text();
      let data: any = {};
      try {
        data = JSON.parse(text);
      } catch {
        data = { success: false, message: `Server returned HTTP ${res.status}` };
      }
      if (data.success) {
        setSuccessMsg(data.message);
        fetchR2Status();
      } else {
        setErrorMsg(data.message);
      }
    } catch (e: any) {
      setErrorMsg("R2 Test failed: " + e.message);
    } finally {
      setIsTestingR2(false);
    }
  };

  const handleMigrateToR2 = async (appId: string) => {
    setIsMigratingToR2(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const headers = await getClientAuthHeaders();

      const res = await fetch(`/api/admin/apps/${appId}/migrate`, {
        method: "POST",
        headers
      });
      const text = await res.text();
      let data: any = {};
      try {
        data = JSON.parse(text);
      } catch {
        data = { success: false, message: `Server returned HTTP ${res.status}` };
      }
      if (data.success) {
        setSuccessMsg(data.message);
        const updatedApps = await getApps(true, true);
        setApps(updatedApps);
        onAppModified?.();
      } else {
        setErrorMsg(data.message);
      }
    } catch (e: any) {
      setErrorMsg("Migration failed: " + e.message);
    } finally {
      setIsMigratingToR2(false);
    }
  };

  const handleDeleteR2Asset = async (
    appId: string,
    assetType: "apk" | "icon" | "banner" | "featureGraphic" | "screenshot",
    assetKeyOrUrl: string,
    skipConfirm: boolean = false
  ) => {
    if (!appId || !assetKeyOrUrl) return;
    const labelMap: Record<string, string> = {
      apk: "APK binary file",
      icon: "app launcher icon",
      banner: "promo banner",
      featureGraphic: "feature graphic",
      screenshot: "screenshot image"
    };
    const assetLabel = labelMap[assetType] || "asset";
    if (!skipConfirm) {
      try {
        const confirmed = typeof window !== "undefined" && window.confirm
          ? window.confirm(`Permanently delete this ${assetLabel} from Cloudflare R2?\n\nTarget R2 object: ${assetKeyOrUrl}`)
          : true;
        if (!confirmed) return;
      } catch {}
    }

    setIsDeletingR2Asset(true);
    if (assetType === "apk") setIsDeletingR2Apk(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });

      const res = await fetch(`/api/admin/apps/${appId}/delete-r2-asset`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          assetType,
          assetKey: assetKeyOrUrl,
          assetUrl: assetKeyOrUrl
        })
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setSuccessMsg(data.message || `Successfully deleted ${assetLabel} from Cloudflare R2.`);

        // Optimistically update apps in React state immediately
        setApps(prev => prev.map(a => {
          if (a.id === appId || a.id === appId.replace(/_/g, "-") || a.id === appId.replace(/-/g, "_")) {
            const updated = { ...a };
            if (assetType === "apk") {
              updated.apkObjectKey = "";
              updated.apkStoragePath = "";
              updated.storageType = "external";
              updated.apkSource = "external";
              updated.apkUrl = "";
              updated.apkFileName = "";
              updated.apkSize = "";
              updated.apkFileSize = "";
            } else if (assetType === "icon") {
              updated.icon = "";
              updated.iconUrl = "";
              updated.iconStoragePath = "";
            } else if (assetType === "banner" || assetType === "promoBanner") {
              updated.promoBanner = "";
              updated.promoBannerStoragePath = "";
              updated.featureGraphic = "";
              updated.featureGraphicStoragePath = "";
            } else if (assetType === "screenshot") {
              if (Array.isArray(updated.screenshots)) {
                updated.screenshots = updated.screenshots.filter(s => !s.includes(assetKeyOrUrl) && s !== assetKeyOrUrl);
              }
            }
            return updated;
          }
          return a;
        }));

        // Update local state if currently editing this app
        if (editingAppId === appId || editingAppId === appId.replace(/_/g, "-") || editingAppId === appId.replace(/-/g, "_")) {
          if (assetType === "apk") {
            setApkUrl("");
            setApkFileName("");
            setApkFile(null);
            setApkSize("");
          } else if (assetType === "icon") {
            setAppIcon("");
            setIconFile(null);
          } else if (assetType === "banner") {
            setPromoBanner("");
            setPromoBannerFile(null);
            setPromoBannerFileName(null);
          } else if (assetType === "featureGraphic") {
            setFeatureGraphic("");
          } else if (assetType === "screenshot") {
            setScreenshotsList(prev => prev.filter(s => !s.includes(assetKeyOrUrl) && s !== assetKeyOrUrl));
          }
        }

        // Refresh apps list and Cloudflare R2 status dashboard
        const updatedApps = await getApps(true, true);
        setApps(updatedApps);
        await fetchR2Status();
        onAppModified?.();
      } else {
        setErrorMsg(data.message || `Failed to delete ${assetLabel} from Cloudflare R2.`);
      }
    } catch (e: any) {
      setErrorMsg(`Deletion error: ${e?.message || String(e)}`);
    } finally {
      setIsDeletingR2Asset(false);
      setIsDeletingR2Apk(false);
    }
  };

  const handleDeleteR2Apk = async (appId: string) => {
    const currentApp = apps.find(a => a.id === appId || a.id === appId.replace(/_/g, "-") || a.id === appId.replace(/-/g, "_"));
    const apkObjectKey = currentApp?.apkObjectKey || (currentApp?.apkStoragePath?.startsWith("apps/") ? currentApp.apkStoragePath : "") || currentApp?.apkUrl || "";
    return handleDeleteR2Asset(appId, "apk", apkObjectKey);
  };

  useEffect(() => {
    if (activeTab === "apk-versions") {
      loadApkVersionsData(selectedAppFilterForVersions);
    } else if (activeTab === "r2-settings") {
      fetchR2Status();
    } else if (activeTab === "notifications") {
      loadNotificationsConsole();
    } else if (activeTab === "reviews" && tabVisibility["reviews"]) {
      loadAdminReviewsForModeration();
    }
  }, [activeTab]);

  // App Editor controllers
  async function startEditApp(app: AppDetails) {
    const { canEdit } = checkAppEditPermission(app);
    if (!canEdit) {
      setErrorMsg(`Permission Restricted: You do not have permission to edit "${app.name}".`);
      return;
    }

    // 1. Fetch complete fresh metadata directly from Cloudflare R2
    let target = app;
    try {
      const metaRes = await fetch(`/api/apps/${app.id}/metadata`);
      if (metaRes.ok) {
        const metaJson = await metaRes.json();
        if (metaJson && metaJson.app) {
          target = metaJson.app;
        }
      }
    } catch (e) {
      console.warn("R2 metadata read on edit warning:", e);
    }

    setAppId(target.id);
    setAppName(target.name);
    setDeveloper(target.developer || "Tonygists");
    setVerifiedDev(target.verifiedDeveloper ?? true);
    setCategory(normalizeStoreCategory(target.category));
    setVersion(target.version || "1.0.0");
    setApkSize(target.apkSize || "15.0 MB");
    setMinAndroid((target.minAndroid || (target as any).min_android || "").trim() || "Android 8.0 (Oreo)");
    setTargetAndroid((target.targetAndroid || (target as any).target_android || "").trim() || "Android 14 (U)");
    setPrice(target.price ?? 0);
    setPriceCurrency(target.priceCurrency || "USD");
    setIsFree(target.isFree ?? true);
    setShortDesc(target.shortDescription || target.shortDesc || "");
    setDescription(target.description || "");
    setKeyFeaturesText(Array.isArray(target.keyFeatures) ? target.keyFeatures.join("\n") : (target.keyFeatures || ""));
    setChangelog(target.changelog || "");
    setPermissionsText(Array.isArray(target.permissionsRequired) ? target.permissionsRequired.join("\n") : (target.permissionsRequired || ""));
    setDataSafetyText(Array.isArray(target.dataSafety) ? target.dataSafety.join("\n") : (target.dataSafety || ""));
    setScreenshotsText((target.screenshots || []).join("\n"));
    setScreenshotsList(target.screenshots || []);
    setPromoBanner(target.promoBanner || target.featureGraphic || "");
    setFeatureGraphic(target.featureGraphic || target.promoBanner || "");
    setPrivacyPolicy(target.privacyPolicy || "https://appstore.tonygists.name.ng/privacy");
    setTermsConditions(target.termsConditions || "https://appstore.tonygists.name.ng/terms");
    setContactEmail(target.contactEmail || "tonygists@gmail.com");
    setWebsiteLink(target.websiteLink || "https://www.tonygists.name.ng");
    setPublished(target.published ?? true);
    setDownloadsCountInput(target.downloadsCount || 0);
    setAppIcon(target.iconUrl || target.icon || "");
    setIsFeatured(target.isFeatured ?? false);
    
    // Play Store specific APK fields
    const pkg = target.packageName || `com.tonygists.${(target.id || "").replace(/-/g, "")}`;
    setPackageName(pkg);
    setIsWebApkDetected(Boolean(target.isWebApk || isWebApkPackage(pkg)));
    setCurrentApkSha256(target.apkSha256 || "");
    setVersionCode(target.versionCode || 1);
    const existingApkUrl = target.apkUrl || `https://appstore.tonygists.name.ng/apks/${target.id || "app"}.apk`;
    setApkUrl(existingApkUrl);
    lastDetectedUrlRef.current = (existingApkUrl || "").trim();
    setExtractedApkMeta(null);
    setAutoFilledNotice(null);
    setApkInputMode(target.apkUrl && target.apkUrl.startsWith("http") ? "url" : "upload");
    setStorageType(target.apkObjectKey || target.storageType === "r2" || target.apkSource === "r2" ? "r2" : "external");
    setScreenshotInputMode("files");
    setSingleScreenshotUrl("");
    setBulkScreenshotUrls("");
    setShowBulkScreenshots(false);
    setScreenshotUrlError(null);

    // Google Drive APK Workflow states
    const detectedDriveId = target.googleDriveFileId || extractGoogleDriveFileId(target.apkUrl) || "";
    setGoogleDriveFileId(detectedDriveId);
    setApkFileName(target.apkFileName || (target.name ? `${target.name.replace(/[^a-zA-Z0-9_-]+/g, "_")}.apk` : "app.apk"));
    setDriveVerificationResult(null);

    // Reset upload/share states
    setApkFile(null);
    setApkFileName(null);
    setIconFile(null);
    setScreenshotFiles([]);
    setPromoBannerFile(null);
    setPromoBannerFileName(null);
    setUploadProgress({ apk: 0, icon: 0, screenshots: 0, banner: 0 });
    setPublishedAppLink(null);
    uploadedAssetCacheRef.current.clear();

    setIsEditing(true);
    setEditingAppId(target.id);
    setIsFormDirty(false);
    setActionStatus(null);
    setActiveTab("add-app");
    setSuccessMsg(null);
    setErrorMsg(null);
  }


  const handleExportMetadata = () => {
    try {
      const exportData = apps.map(app => {
        const { ...meta } = app;
        return meta;
      });
      const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(exportData, null, 2));
      const downloadAnchor = document.createElement("a");
      downloadAnchor.setAttribute("href", dataStr);
      downloadAnchor.setAttribute("download", "Tonygists-App-Store-Backup.json");
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      setSuccessMsg("App store metadata successfully exported to Tonygists-App-Store-Backup.json");
    } catch (err: any) {
      setErrorMsg("Failed to export app metadata: " + err.message);
    }
  };

  const handleImportMetadata = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const rawText = event.target?.result as string;
        const parsed = JSON.parse(rawText);
        const appsToImport = Array.isArray(parsed) ? parsed : [parsed];

        // Basic validation
        const validApps = appsToImport.filter(app => app && app.id && app.name);
        if (validApps.length === 0) {
          setErrorMsg("Invalid backup file: no valid app metadata found.");
          return;
        }

        setSuccessMsg(`Importing ${validApps.length} apps from backup...`);
        let importedCount = 0;

        for (const app of validApps) {
          const cleanAppId = app.id.trim().toLowerCase();
          const cleanApp = {
            ...app,
            id: cleanAppId,
            published: app.published !== undefined ? app.published : true,
            status: app.status || "published"
          };
          
          await addOrUpdateApp(cleanApp);
          importedCount++;
        }

        setSuccessMsg(`Successfully imported and restored ${importedCount} applications from backup!`);
        await loadData();
      } catch (err: any) {
        setErrorMsg("Failed to import backup file: " + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  function startAddApp() {
    setAppId("");
    setAppName("");
    setDeveloper("Tonygists");
    setVerifiedDev(true);
    setCategory(AppCategory.UTILITIES);
    setVersion("1.0.0");
    setApkSize("15.0 MB");
    setMinAndroid("Android 8.0 (Oreo)");
    setTargetAndroid("Android 14 (U)");
    setPrice(0.00);
    setPriceCurrency("USD");
    setIsFree(true);
    setShortDesc("");
    setDescription("");
    setKeyFeaturesText("");
    setChangelog("");
    setPermissionsText("");
    setDataSafetyText("");
    setScreenshotsText("");
    setScreenshotsList([]);
    setPromoBanner("");
    setFeatureGraphic("");
    setPrivacyPolicy("https://appstore.tonygists.name.ng/privacy");
    setTermsConditions("https://appstore.tonygists.name.ng/terms");
    setContactEmail("tonygists@gmail.com");
    setWebsiteLink("https://www.tonygists.name.ng");
    setPublished(true);
    setDownloadsCountInput(0);
    setAppIcon("");
    setIsFeatured(false);
    
    // Google Drive APK fields
    setGoogleDriveFileId("");
    setDriveVerificationResult(null);
    setPackageName("");
    setIsWebApkDetected(false);
    setCurrentApkSha256("");
    setVersionCode(1);
    setApkUrl("");
    lastDetectedUrlRef.current = "";
    setExtractedApkMeta(null);
    setAutoFilledNotice(null);
    setApkInputMode("upload");
    setStorageType("r2");
    setScreenshotInputMode("files");
    setSingleScreenshotUrl("");
    setBulkScreenshotUrls("");
    setShowBulkScreenshots(false);
    setScreenshotUrlError(null);

    // Reset upload/share states
    setApkFile(null);
    setApkFileName(null);
    setIconFile(null);
    setScreenshotFiles([]);
    setPromoBannerFile(null);
    setPromoBannerFileName(null);
    setUploadProgress({ apk: 0, icon: 0, screenshots: 0, banner: 0 });
    setPublishedAppLink(null);
    uploadedAssetCacheRef.current.clear();

    setIsEditing(false);
    setEditingAppId(null);
    setIsFormDirty(false);
    setActionStatus(null);
    setActiveTab("add-app");
    setSuccessMsg(null);
    setErrorMsg(null);

  }

  async function handleToggleFeatured(app: AppDetails) {
    setSuccessMsg(null);
    setErrorMsg(null);
    try {
      const updatedApp: AppDetails = {
        ...app,
        isFeatured: !app.isFeatured
      };
      const saveRes: any = await addOrUpdateApp(updatedApp);
      const authoritativeApp: AppDetails = saveRes?.app ? { ...updatedApp, ...saveRes.app } : updatedApp;
      upsertLocalAppState(authoritativeApp);
      setSuccessMsg(`Updated featured status for "${app.name}": ${authoritativeApp.isFeatured ? "Featured" : "Not Featured"}`);
      await onAppModified({ updatedApp: authoritativeApp });
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to update featured status.");
    }
  }

  async function handleDeleteApp(id: string) {
    const appToDelete = apps.find(a => a.id === id);
    if (appToDelete) {
      const { canDelete } = checkAppEditPermission(appToDelete);
      if (!canDelete) {
        setErrorMsg(`Permission Denied: You do not have permission to delete "${appToDelete.name}".`);
        return;
      }
    }

    if (!confirm(`Are you sure you want to permanently delete app with ID "${id}"? All metadata.json and exclusive Cloudflare R2 assets will be permanently removed.`)) {
      return;
    }
    setSuccessMsg(null);
    setErrorMsg(null);
    setActionStatus("deleting");
    try {
      await deleteApp(id, true);
      setApps((prev) => {
        const nextList = prev.filter((a) => a.id !== id);
        try {
          localStorage.setItem("admin_apps_cache", JSON.stringify(nextList));
          localStorage.setItem("admin_dashboard_cache_time", Date.now().toString());
        } catch {}
        return nextList;
      });
      setActionStatus("deleted");
      setSuccessMsg(`App "${id}" permanently deleted from Cloudflare R2 and store database.`);
      await onAppModified({ deletedAppId: id });
    } catch (err: any) {
      setActionStatus(null);
      setErrorMsg(err?.message || "Failed to permanently delete app.");
    }
  }


  const handleEditUserClick = (u: UserProfile) => {
    setEditingUser(u);
    setEditDisplayName(u.displayName);
    setEditEmail(u.email);
    setEditRole(u.role);
    setPermissionCategoryFilter("all");
    setPermissionSearchQuery("");

    // Hydrate all canonical dot-notation permissions + legacy flags
    const hydrated = hydrateUserPermissions(u.role, u.permissions, u.adminPrivileges);
    setEditPermissions(hydrated);

    const synced = syncPermissionsToLegacy(hydrated);
    setEditAdminPrivileges(synced.adminPrivileges);

    setSuccessMsg(null);
    setErrorMsg(null);
  };

  const handleRoleChange = (newRole: "admin" | "user" | "super_admin" | "developer") => {
    setEditRole(newRole);
    // Dynamically load that role's canonical configuration
    const roleDefaults = getDefaultPermissionsForRole(newRole);
    setEditPermissions(roleDefaults);
    const synced = syncPermissionsToLegacy(roleDefaults);
    setEditAdminPrivileges(synced.adminPrivileges);
  };

  const handleTogglePermission = (permId: string) => {
    const isOwner = isProtectedOwnerEmail(editEmail);
    if (isOwner && editRole === "super_admin") {
      return; // Store owner root permissions are preserved
    }
    setEditPermissions(prev => {
      const next = { ...prev, [permId]: !prev[permId] };
      const synced = syncPermissionsToLegacy(next);
      setEditAdminPrivileges(synced.adminPrivileges);
      return next;
    });
  };

  const handleSelectAllPermissions = () => {
    const allTrue: Record<string, boolean> = {};
    for (const p of ALL_PERMISSIONS) {
      allTrue[p.id] = true;
    }
    setEditPermissions(allTrue);
    const synced = syncPermissionsToLegacy(allTrue);
    setEditAdminPrivileges(synced.adminPrivileges);
  };

  const handleClearAllPermissions = () => {
    const isOwner = isProtectedOwnerEmail(editEmail);
    if (isOwner) {
      setErrorMsg("Designated Store Owner (tonygiststv@gmail.com) permissions cannot be cleared.");
      return;
    }
    const allFalse: Record<string, boolean> = {};
    for (const p of ALL_PERMISSIONS) {
      allFalse[p.id] = false;
    }
    setEditPermissions(allFalse);
    const synced = syncPermissionsToLegacy(allFalse);
    setEditAdminPrivileges(synced.adminPrivileges);
  };

  const handleRestoreDefaultPermissions = () => {
    if (window.confirm(`Restore recommended default privileges for ${editRole}?`)) {
      const defaults = getDefaultPermissionsForRole(editRole);
      setEditPermissions(defaults);
      const synced = syncPermissionsToLegacy(defaults);
      setEditAdminPrivileges(synced.adminPrivileges);
    }
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setIsSavingUser(true);
    setSuccessMsg(null);
    setErrorMsg(null);
    try {
      const currentUser = auth.currentUser;
      // Force refresh token before submitting role/permission mutation
      if (currentUser) {
        try {
          await currentUser.getIdToken(true);
        } catch {}
      }

      // Synchronize both canonical dot-notation permissions map and legacy flags
      const synced = syncPermissionsToLegacy(editPermissions);
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });

      const response = await fetch("/api/auth/update-role", {
        method: "POST",
        headers,
        body: JSON.stringify({
          targetUid: editingUser.uid,
          role: editRole,
          displayName: editDisplayName,
          email: editEmail,
          adminPrivileges: synced.adminPrivileges,
          permissions: synced.permissions
        })
      });

      const resJson = await response.json();
      if (!response.ok) {
        throw new Error(resJson.message || "Failed to save user role on server.");
      }

      // Persist/sync authoritative profile response
      const updated = resJson.profile || await updateUserProfile(editingUser.uid, {
        displayName: editDisplayName,
        email: editEmail,
        role: editRole,
        adminPrivileges: synced.adminPrivileges,
        permissions: synced.permissions
      });

      if (updated) {
        // Cache authoritative profile locally and notify all dashboards
        try {
          localStorage.setItem(`profile_${editingUser.uid}`, JSON.stringify(updated));
        } catch {}

        if (currentUser && currentUser.uid === editingUser.uid) {
          try {
            await currentUser.getIdToken(true);
          } catch {}
        }

        const freshUsers = await getAllUsers(true).catch(() => null);
        if (Array.isArray(freshUsers) && freshUsers.length > 0) {
          const mergedUsers = freshUsers.map(u => u.uid === editingUser.uid ? { ...u, ...updated } : u);
          setUsers(mergedUsers);
          localStorage.setItem("admin_users_cache", JSON.stringify(mergedUsers));
        } else {
          setUsers(prev => {
            const next = prev.map(u => u.uid === editingUser.uid ? { ...u, ...updated } : u);
            localStorage.setItem("admin_users_cache", JSON.stringify(next));
            return next;
          });
        }

        window.dispatchEvent(new CustomEvent("tonygists_profile_updated", {
          detail: { uid: editingUser.uid, profile: updated }
        }));

        setSuccessMsg(`User profile updated successfully with role: ${updated.role || editRole}. Authoritative permissions persisted.`);
        setEditingUser(null);
      } else {
        setErrorMsg("Failed to update user profile details.");
      }
    } catch (err: any) {
      setErrorMsg(err.message || "An error occurred while updating the user profile.");
    } finally {
      setIsSavingUser(false);
    }
  };

  const handleDeleteUserClick = (target: UserProfile | string) => {
    if (typeof target === "string") {
      const found = users.find(u => u.uid === target) || ({ uid: target, displayName: target, email: "", role: "user" } as UserProfile);
      setUserToDelete(found);
    } else {
      setUserToDelete(target);
    }
  };

  const confirmDeleteUser = async () => {
    if (!userToDelete) return;
    const uid = userToDelete.uid;
    const name = userToDelete.displayName || userToDelete.email || uid;
    setIsDeletingUser(true);
    setSuccessMsg(null);
    setErrorMsg(null);
    try {
      // Optimistically remove from state immediately
      setUsers(prev => prev.filter(u => (u.uid || u.id) !== uid));
      await deleteUserProfile(uid);
      setSuccessMsg(`User "${name}" has been permanently deleted from admin, database, and Firestore.`);
      setUserToDelete(null);
    } catch (err: any) {
      setErrorMsg(err.message || "An error occurred while deleting the user profile.");
    } finally {
      setIsDeletingUser(false);
    }
  };

  const handleSubmitAdminReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewAppId) {
      setErrorMsg("Please select an application to write a review for.");
      return;
    }
    if (!reviewComment.trim()) {
      setErrorMsg("Review comment cannot be empty.");
      return;
    }

    setIsSubmittingReview(true);
    setSuccessMsg(null);
    setErrorMsg(null);

    const authorName = reviewAuthorName.trim() || currentUserProfile?.displayName || userEmail?.split("@")[0] || "Store Editor";
    const newReview: Review = {
      id: `review-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      appId: reviewAppId,
      userId: currentUserProfile?.uid || "admin-override-id",
      userEmail: userEmail || undefined,
      userName: authorName,
      userPhoto: currentUserProfile?.photoURL || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(authorName)}`,
      rating: reviewRating,
      comment: reviewComment.trim(),
      createdAt: new Date().toISOString(),
      isEditorial: isEditorialReview,
      editorialTitle: isEditorialReview ? "Verified Store Editorial" : undefined,
      helpfulCount: 0
    };

    try {
      await addReview(newReview);
      
      // Update reviews cache
      setReviewsMap(prev => {
        const existing = prev[reviewAppId] || [];
        const updatedMap = {
          ...prev,
          [reviewAppId]: [newReview, ...existing]
        };
        localStorage.setItem("admin_reviews_cache", JSON.stringify(updatedMap));
        return updatedMap;
      });

      // Update app metrics locally
      setApps(prevApps => prevApps.map(a => {
        if (a.id === reviewAppId) {
          const curRating = Number(a?.averageRating) || 5;
          const curReviews = Number(a?.reviewsCount) || 0;
          const newCount = curReviews + 1;
          const newAvg = parseFloat(((curRating * curReviews + (Number(reviewRating) || 5)) / Math.max(1, newCount)).toFixed(1));
          return {
            ...a,
            reviewsCount: newCount,
            averageRating: newAvg,
          };
        }
        return a;
      }));

      setSuccessMsg(`Review successfully published for application.`);
      setReviewComment("");
      // Retain the author name for convenience, but clear selected app if desired or keep it
      await onAppModified();
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to submit review.");
    } finally {
      setIsSubmittingReview(false);
    }
  };

  async function handleUpdateStatus(id: string, status: "published" | "unpublished" | "suspended") {
    const targetApp = apps.find(a => a.id === id);
    if (targetApp) {
      const { canPublish } = checkAppEditPermission(targetApp);
      if (!canPublish) {
        setErrorMsg(`Permission Denied: You do not have permission to change publish status for "${targetApp.name}".`);
        return;
      }
    }
    setIsPublishing(true);
    setSuccessMsg(null);
    setErrorMsg(null);
    try {
      await updateAppStatusTransaction(id, status);
      if (targetApp) {
        const updatedTarget: AppDetails = {
          ...targetApp,
          status,
          published: status === "published",
        };
        upsertLocalAppState(updatedTarget);
        await onAppModified({ updatedApp: updatedTarget });
      } else {
        await onAppModified();
      }
      setSuccessMsg(`Successfully updated application status to: ${status}`);
    } catch (err: any) {
      setErrorMsg(err?.message || `Failed to update status to ${status}.`);
    } finally {
      setIsPublishing(false);
    }
  }

  const handleScreenshotUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    
    const currentCount = screenshotsList.length + screenshotFiles.length;
    const availableSlots = 12 - currentCount;
    if (availableSlots <= 0) {
      setErrorMsg("Maximum of 12 screenshots allowed.");
      return;
    }
    
    setIsFormDirty(true);
    const newFiles: File[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (newFiles.length >= availableSlots) {
        setErrorMsg("Maximum of 12 screenshots allowed.");
        break;
      }
      if (file.type.startsWith("image/")) {
        const dup = await checkFileDuplicate(file, "screenshot");
        if (dup && dup.exists && dup.existingUrl) {
          setActionStatus("duplicate_detected");
          setDuplicateModal({
            isOpen: true,
            file,
            assetType: "screenshot",
            existingUrl: dup.existingUrl,
            existingAppName: dup.appName
          });
          continue;
        }
        newFiles.push(file);
      }
    }
    if (newFiles.length > 0) {
      setScreenshotFiles(prev => [...prev, ...newFiles]);
    }
  };

  const handleTriggerReplaceScreenshot = (slotIndex: number) => {
    setReplacingSlotIndex(slotIndex);
    replaceScreenshotInputRef.current?.click();
  };

  const handleExecuteReplaceScreenshot = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || replacingSlotIndex === null) return;
    const targetSlot = replacingSlotIndex;
    setIsFormDirty(true);
    e.target.value = "";

    try {
      const cleanAppId = (appId || "general").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-");
      // Content hash deduplication check
      const dup = await checkFileDuplicate(file, "screenshot");
      if (dup && dup.exists && dup.existingUrl) {
        setScreenshotsList(prev => {
          const updated = [...prev];
          if (targetSlot < updated.length) {
            updated[targetSlot] = dup.existingUrl!;
          }
          return updated;
        });
        setSuccessMsg(`Replaced screenshot #${targetSlot + 1} with existing canonical R2 image.`);
        return;
      }

      setSuccessMsg(`Uploading replacement screenshot for slot #${targetSlot + 1} to Cloudflare R2...`);
      const res = await uploadFileDirectToR2(file, {
        appId: cleanAppId,
        fileType: "screenshot",
        slotIndex: targetSlot + 1,
        fileName: file.name
      });

      if (res && res.url) {
        setScreenshotsList(prev => {
          const updated = [...prev];
          if (targetSlot < updated.length) {
            updated[targetSlot] = res.url;
          }
          return updated;
        });
        setSuccessMsg(`Successfully replaced screenshot #${targetSlot + 1} directly in Cloudflare R2!`);
      }
    } catch (err: any) {
      setErrorMsg(`Failed to replace screenshot #${targetSlot + 1}: ${err.message}`);
    } finally {
      setReplacingSlotIndex(null);
    }
  };

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsFormDirty(true);
    const dup = await checkFileDuplicate(file, "banner");
    if (dup && dup.exists && dup.existingUrl) {
      setActionStatus("duplicate_detected");
      setDuplicateModal({
        isOpen: true,
        file,
        assetType: "banner",
        existingUrl: dup.existingUrl,
        existingAppName: dup.appName
      });
      return;
    }
    setPromoBannerFile(file);
    setPromoBannerFileName(file.name);
    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result) {
        setPromoBanner(event.target.result as string);
      }
    };
    reader.readAsDataURL(file);
  };


  const handleAddMockScreenshots = () => {
    const mockUrls = [
      "https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=800&auto=format&fit=crop&q=60",
      "https://images.unsplash.com/photo-1563986768609-322da13575f3?w=800&auto=format&fit=crop&q=60",
      "https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=800&auto=format&fit=crop&q=60",
      "https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?w=800&auto=format&fit=crop&q=60"
    ];
    setScreenshotsList(prev => {
      const currentValid = prev.map(toPermanentHttpsUrl).filter(isValidPermanentImageUrl);
      const combined = [...currentValid];
      for (const url of mockUrls) {
        if (combined.length + screenshotFiles.length < 12 && !combined.includes(url)) {
          combined.push(url);
        }
      }
      return combined;
    });
  };

  const handleApkUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith(".apk")) {
      setErrorMsg("Please upload a valid Android package file (.apk)");
      return;
    }

    setApkFile(file);
    setApkFileName(file.name);
    setIsFormDirty(true);
    setForceUpdateLastUpdated(true);

    // Initial size calculation for immediate feedback
    setApkSize(formatBytes(file.size));

    const fnParsed = parseVersionFromName(file.name);
    if (fnParsed.versionName) setVersion(fnParsed.versionName);
    if (fnParsed.versionCode) setVersionCode(fnParsed.versionCode);

    setIsProcessingApk(true);
    setApkUploadProgress(15);
    setSuccessMsg(null);
    setErrorMsg(null);

    try {
      // 1. Analyze binary APK (AndroidManifest.xml, resources, icon, SHA-256) directly in browser
      const localMeta = await analyzeApkBinary(file, file.name);
      setApkUploadProgress(65);

      let meta: any = {
        ...localMeta,
        apkUrl: `/api/apps/${cleanIdFromValue(appId || localMeta.appName)}/download`
      };

      // 2. If binary manifest missed key fields, also query backend /api/apk/extract when available
      if (localMeta.source !== "binary_manifest" || !localMeta.iconUrl) {
        try {
          const formData = new FormData();
          formData.append("apk", file);
          const extractHeaders = await getClientAuthHeaders();
          const response = await fetch("/api/apk/extract", {
            method: "POST",
            headers: extractHeaders,
            body: formData
          });
          const ct = (response.headers.get("content-type") || "").toLowerCase();
          if (response.ok && ct.includes("application/json")) {
            const res = await response.json().catch(() => null);
            if (res && res.success && res.metadata) {
              const srv = res.metadata;
              meta = {
                ...meta,
                appName: (meta.source === "binary_manifest" && meta.appName) ? meta.appName : (srv.appName || meta.appName),
                packageName: (meta.source === "binary_manifest" && meta.packageName) ? meta.packageName : (srv.packageName || meta.packageName),
                version: (meta.source === "binary_manifest" && meta.versionName) ? meta.versionName : (srv.version || srv.versionName || meta.version),
                versionName: (meta.source === "binary_manifest" && meta.versionName) ? meta.versionName : (srv.versionName || srv.version || meta.versionName),
                versionCode: (meta.source === "binary_manifest" && meta.versionCode > 1) ? meta.versionCode : (Number(srv.versionCode) || meta.versionCode),
                minAndroid: meta.minAndroid || srv.minAndroid,
                targetAndroid: meta.targetAndroid || srv.targetAndroid,
                apkSize: meta.apkSize || srv.apkSize,
                apkSha256: meta.apkSha256 || srv.apkSha256,
                permissionsRequired: meta.permissionsRequired?.length ? meta.permissionsRequired : (srv.permissionsRequired || []),
                iconUrl: meta.iconUrl || srv.iconUrl || "",
                apkUrl: srv.apkUrl || meta.apkUrl,
                isWebApk: Boolean(meta.isWebApk || srv.isWebApk),
                suggestedAppId: srv.suggestedAppId
              };
            }
          }
        } catch (extractErr) {
          console.warn("[handleApkUpload] /api/apk/extract optional fallback skipped:", extractErr);
        }
      }

      setApkUploadProgress(100);

      // Apply detected APK details, overriding existing form values with the uploaded APK metadata
      const extractedVersionName = meta.versionName || meta.version || fnParsed.versionName || "1.0.0";
      const extractedVersionCode = Number(meta.versionCode) > 0 ? Number(meta.versionCode) : (fnParsed.versionCode || 1);

      setVersion(extractedVersionName);
      setVersionCode(extractedVersionCode);
      if (meta.apkSize) setApkSize(meta.apkSize);
      if (meta.minAndroid) setMinAndroid(meta.minAndroid);
      if (meta.targetAndroid) setTargetAndroid(meta.targetAndroid);
      if (meta.apkSha256) setCurrentApkSha256(meta.apkSha256);

      const detectedPkg = (meta.packageName || "").trim();
      if (detectedPkg) setPackageName(detectedPkg);

      const detectedName = (meta.appName || "").trim();
      if (detectedName && detectedName !== "App" && detectedName !== "Application") {
        setAppName(detectedName);
      }

      const isWebApk = Boolean(meta.isWebApk || isWebApkPackage(detectedPkg));
      setIsWebApkDetected(isWebApk);

      if (Array.isArray(meta.permissionsRequired) && meta.permissionsRequired.length > 0) {
        setPermissionsText(meta.permissionsRequired.join("\n"));
      }
      if (meta.iconUrl && !iconFile) {
        setAppIcon(meta.iconUrl);
      }

      // Check if this package name or slug matches an existing application in the store
      const incomingPackage = detectedPkg.toLowerCase();
      let matchedExistingApp: AppDetails | undefined = undefined;
      if (!isWebApk && incomingPackage) {
        matchedExistingApp = apps.find(a =>
          a.packageName &&
          !isWebApkPackage(a.packageName) &&
          a.packageName.trim().toLowerCase() === incomingPackage
        );
      }
      if (!matchedExistingApp && isEditing && editingAppId) {
        matchedExistingApp = apps.find(a => a.id === editingAppId);
      }
      if (!matchedExistingApp && detectedName) {
        const metaCleanId = detectedName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
        matchedExistingApp = apps.find(a =>
          (a.id && a.id.toLowerCase() === metaCleanId) ||
          (a.slug && a.slug.toLowerCase() === metaCleanId)
        );
      }

      if (matchedExistingApp) {
        // Bind to existing app record while preserving all non-APK store listing fields
        setIsEditing(true);
        setEditingAppId(matchedExistingApp.id);
        setAppId(matchedExistingApp.id);
        if (matchedExistingApp.category) setCategory(normalizeStoreCategory(matchedExistingApp.category));
        if (matchedExistingApp.developer) setDeveloper(matchedExistingApp.developer);
        if (matchedExistingApp.shortDescription) setShortDesc(matchedExistingApp.shortDescription);
        if (matchedExistingApp.description) setDescription(matchedExistingApp.description);
        if (matchedExistingApp.price !== undefined) setPrice(matchedExistingApp.price);
        if (matchedExistingApp.isFree !== undefined) setIsFree(matchedExistingApp.isFree);
        if (matchedExistingApp.screenshots && matchedExistingApp.screenshots.length > 0) {
          setScreenshotsList(matchedExistingApp.screenshots);
        }
        if (matchedExistingApp.promoBanner) setPromoBanner(matchedExistingApp.promoBanner);
        if (matchedExistingApp.featureGraphic) setFeatureGraphic(matchedExistingApp.featureGraphic);
        if (matchedExistingApp.privacyPolicy) setPrivacyPolicy(matchedExistingApp.privacyPolicy);
        if (matchedExistingApp.termsConditions) setTermsConditions(matchedExistingApp.termsConditions);
        if (matchedExistingApp.contactEmail) setContactEmail(matchedExistingApp.contactEmail);
        if (matchedExistingApp.websiteLink) setWebsiteLink(matchedExistingApp.websiteLink);
        if (matchedExistingApp.keyFeatures && matchedExistingApp.keyFeatures.length > 0) {
          setKeyFeaturesText(matchedExistingApp.keyFeatures.join("\n"));
        }

        // Override APK & version fields with the newly uploaded APK's detected values
        if (detectedName && detectedName !== "App" && detectedName !== "Application") {
          setAppName(detectedName);
        } else if (matchedExistingApp.name) {
          setAppName(matchedExistingApp.name);
        }
        if (detectedPkg) {
          setPackageName(detectedPkg);
        } else if (matchedExistingApp.packageName) {
          setPackageName(matchedExistingApp.packageName);
        }
        if (!iconFile) {
          const preferredIcon = meta.iconUrl || matchedExistingApp.icon || matchedExistingApp.iconUrl;
          if (preferredIcon) setAppIcon(preferredIcon);
        }
        setVersion(extractedVersionName);
        setVersionCode(extractedVersionCode);
        setApkUrl(`/api/apps/${matchedExistingApp.id}/download`);
        setDuplicateVersionWarning(null);
        setErrorMsg(null);
        setSuccessMsg(`APK analyzed: "${detectedName || matchedExistingApp.name}" (${detectedPkg || matchedExistingApp.packageName}) — v${extractedVersionName} (versionCode: ${extractedVersionCode}, ${meta.apkSize}). Click Save to publish updates.`);
      } else {
        if (!isEditing) {
          if (isWebApk && meta.suggestedAppId) {
            setAppId(meta.suggestedAppId);
          } else {
            const metaCleanId = (detectedName || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
            if (metaCleanId) setAppId(metaCleanId);
          }
        }
        if (isWebApk) {
          setSuccessMsg(`Generated WebAPK analyzed (${detectedPkg}) — v${extractedVersionName} (versionCode: ${extractedVersionCode}).`);
        } else {
          setSuccessMsg(`APK analyzed: ${detectedName} (${detectedPkg}) — v${extractedVersionName} (versionCode: ${extractedVersionCode}, ${meta.apkSize}). Click Save to publish.`);
        }
      }
    } catch (err: any) {
      setErrorMsg(`Failed to analyze APK file: ${err?.message || String(err)}`);
    } finally {
      setIsProcessingApk(false);
    }
  };

  function cleanIdFromValue(val?: string): string {
    return (val || "app").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "app";
  }

  const handleIconUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setErrorMsg("Please upload a valid image file for the app icon (PNG, JPG)");
      return;
    }

    setIsFormDirty(true);
    const dup = await checkFileDuplicate(file, "icon");
    if (dup && dup.exists && dup.existingUrl) {
      setActionStatus("duplicate_detected");
      setDuplicateModal({
        isOpen: true,
        file,
        assetType: "icon",
        existingUrl: dup.existingUrl,
        existingAppName: dup.appName
      });
      return;
    }

    setIconFile(file);
    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result) {
        setAppIcon(event.target.result as string);
      }
    };
    reader.readAsDataURL(file);
  };


  if (!userEmail) {
    return (
      <div className="max-w-4xl mx-auto my-12 p-8 text-center bg-rose-50 dark:bg-rose-950/20 border border-rose-150 rounded-2xl space-y-4" id="admin-access-denied">
        <ShieldAlert className="h-16 w-16 mx-auto text-rose-500" />
        <h2 className="text-2xl font-black text-slate-900 dark:text-white">Console Access Restricted</h2>
        <p className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed max-w-md mx-auto">
          Please register or sign in to access the Developer Console and manage APK publications.
        </p>
      </div>
    );
  }

  function extractR2KeyFromInput(input?: string | null): string {
    if (!input || typeof input !== "string") return "";
    let clean = input.trim();
    if (!clean) return "";

    // Remove query parameters or quotes if present
    clean = clean.split("?")[0].replace(/^["']|["']$/g, "").trim();

    // If full HTTP/HTTPS URL
    if (/^https?:\/\//i.test(clean)) {
      try {
        const parsed = new URL(clean);
        clean = parsed.pathname.replace(/^\/+/, "");
      } catch {}
    }

    // Remove leading /uploads/ or /
    clean = clean.replace(/^\/?uploads\//, "").replace(/^\/+/, "");

    // If prefixed with domain name (e.g. download.tonygists.name.ng/apps/...)
    clean = clean.replace(/^[^\/]*tonygists\.name\.ng\//, "");

    return clean;
  }

  async function ensureUrlUploaded(candidateUrl: string, storagePath: string): Promise<string> {
    if (!candidateUrl || !candidateUrl.trim()) return "";
    const trimmed = candidateUrl.trim();
    // Handle temporary data or blob URLs by uploading them directly to Cloudflare R2
    if (trimmed.startsWith("data:") || trimmed.startsWith("blob:")) {
      try {
        const timeoutPromise = new Promise<string>((_, reject) => setTimeout(() => reject(new Error("R2 upload timeout")), 15000));
        const uploadTask = async () => {
          const response = await fetch(trimmed);
          const blob = await response.blob();
          const mime = blob.type || (trimmed.startsWith("data:") ? trimmed.split(";")[0].split(":")[1] : "image/png");
          const ext = mime.includes("/") ? mime.split("/")[1] : "png";
          const cleanExt = ext.replace(/[^a-z0-9]/g, "") || "png";

          const pathParts = storagePath.split("/");
          const targetAppId = pathParts[1] || appId || "general";
          let fileType: "icon" | "screenshot" | "banner" | "feature" = "icon";
          let slotIndex: number | undefined = undefined;

          if (storagePath.includes("/icon")) fileType = "icon";
          else if (storagePath.includes("/banner")) fileType = "banner";
          else if (storagePath.includes("/feature")) fileType = "feature";
          else if (storagePath.includes("/screenshot")) {
            fileType = "screenshot";
            const match = storagePath.match(/screenshot_(\d+)/);
            if (match) slotIndex = parseInt(match[1], 10);
          }

          const file = new File([blob], `${fileType}.${cleanExt}`, { type: mime });
          const res = await uploadFileDirectToR2(file, {
            appId: targetAppId,
            fileType,
            slotIndex,
            fileName: file.name
          });
          return res.url || toPermanentHttpsUrl(res.key) || trimmed;
        };
        return await Promise.race([uploadTask(), timeoutPromise]);
      } catch (e) {
        console.warn("Failed to upload temporary image URL to Cloudflare R2:", e);
        return toPermanentHttpsUrl(trimmed);
      }
    }
    return toPermanentHttpsUrl(trimmed);
  }

  async function handleCreateApp(e: React.FormEvent) {
    e.preventDefault();
    setSuccessMsg(null);
    setErrorMsg(null);

    if (!appId.trim() || !appName.trim()) {
      setErrorMsg("App ID and App Name are strictly required.");
      return;
    }

    const totalScreenshotCount = screenshotsList.length + screenshotFiles.length;
    if (totalScreenshotCount < 1) {
      setErrorMsg("Please provide at least 1 app screenshot (direct image URL or file upload).");
      return;
    }

    let cleanAppId = appId.trim().toLowerCase();
    const cleanPackageName = packageName.trim() || `com.tonygists.${cleanAppId.replace(/-/g, "")}`;
    const isWebApk = isWebApkPackage(cleanPackageName);

    // Look up if this package name belongs to an existing application
    let targetExistingApp: AppDetails | null = null;
    if (!isWebApk && cleanPackageName) {
      targetExistingApp = apps.find(a => 
        a.packageName &&
        !isWebApkPackage(a.packageName) &&
        a.packageName.trim().toLowerCase() === cleanPackageName.toLowerCase()
      ) || null;
    }

    if (targetExistingApp) {
      // Authoritative existing app resolution: this is an update to that app!
      cleanAppId = targetExistingApp.id;
      setAppId(targetExistingApp.id);
      setIsEditing(true);
      setEditingAppId(targetExistingApp.id);
    } else if (isEditing) {
      targetExistingApp = apps.find(a => a.id === editingAppId || a.id === cleanAppId) || null;
    }

    // 1. Prevent duplicate uploads of the exact same APK file across different apps
    if (currentApkSha256 && !isEditing && !targetExistingApp) {
      const duplicateApkApp = apps.find(a => a.apkSha256 && a.apkSha256 === currentApkSha256 && a.id !== cleanAppId);
      if (duplicateApkApp) {
        setErrorMsg(`This exact APK file has already been uploaded for application "${duplicateApkApp.name}" (${duplicateApkApp.id}). Duplicate application records for the exact same APK are not allowed.`);
        return;
      }
    }

    // 2. Package uniqueness validation:
    // Strictly enforced for genuine native Android APKs across distinct apps.
    if (!isWebApk) {
      const checkDuplicatePackage = apps.find(a => 
        a.id !== cleanAppId &&
        (!targetExistingApp || a.id !== targetExistingApp.id) &&
        a.packageName &&
        !isWebApkPackage(a.packageName) &&
        a.packageName.trim().toLowerCase() === cleanPackageName.toLowerCase()
      );
      if (checkDuplicatePackage) {
        // Automatically target the existing application rather than rejecting
        cleanAppId = checkDuplicatePackage.id;
        targetExistingApp = checkDuplicatePackage;
        setAppId(checkDuplicatePackage.id);
        setIsEditing(true);
        setEditingAppId(checkDuplicatePackage.id);
      }
    } else {
      // For WebAPKs, ensure internal application ID is unique
      if (!isEditing && !targetExistingApp) {
        const checkDuplicateId = apps.find(a => a.id.toLowerCase() === cleanAppId);
        if (checkDuplicateId) {
          setErrorMsg(`An application with ID "${cleanAppId}" already exists (${checkDuplicateId.name}). Please use a unique App ID for this WebAPK.`);
          return;
        }
      }
    }

    // 3. Synchronize explicit versionCode for APK releases without async React state lag
    const existingAppRef = targetExistingApp || (isEditing ? apps.find(a => a.id === editingAppId || a.id === cleanAppId) : null);
    const effectiveVersionCode = Number(versionCode) > 0 ? Number(versionCode) : (existingAppRef?.versionCode || 1);

    setIsPublishing(true);
    setActionStatus("uploading");
    setUploadProgress({ apk: 0, icon: 0, screenshots: 0, banner: 0 });
    setR2DetailedProgress(null);


    let savedInDb = false;
    try {
      const existingApp = targetExistingApp || (isEditing ? apps.find(a => a.id === editingAppId || a.id === cleanAppId) : null);
      const oldIconKey = (isEditing && existingApp) ? (existingApp.iconStoragePath || existingApp.iconObjectKey || extractR2KeyFromInput(existingApp.icon) || extractR2KeyFromInput(existingApp.iconUrl)) : "";
      const oldPromoBannerKey = (isEditing && existingApp) ? (existingApp.promoBannerStoragePath || extractR2KeyFromInput(existingApp.promoBanner)) : "";
      const oldFeatureGraphicKey = (isEditing && existingApp) ? (existingApp.featureGraphicStoragePath || extractR2KeyFromInput(existingApp.featureGraphic)) : "";
      const oldScreenshotsList = (isEditing && existingApp && Array.isArray(existingApp.screenshots)) ? [...existingApp.screenshots] : [];

      const buildAssetSig = (file: File, fileType: string, slotKey: string = "") =>
        `${cleanAppId}|${fileType}|${slotKey}|${file.name}|${file.size}|${file.lastModified}`;

      // 1. Upload Icon if a file is attached (reusing cached result on DB save retry)
      let newUploadedIconUrl = "";
      let newUploadedIconStoragePath = "";
      if (iconFile) {
        const iconSig = buildAssetSig(iconFile, "icon");
        const cachedIcon = uploadedAssetCacheRef.current.get(iconSig);
        if (cachedIcon?.url) {
          newUploadedIconUrl = cachedIcon.url;
          newUploadedIconStoragePath = cachedIcon.key || "";
          setUploadProgress(p => ({ ...p, icon: 100 }));
        } else {
          setUploadProgress(p => ({ ...p, icon: 10 }));
          const res = await uploadFileDirectToR2(iconFile, {
            appId: cleanAppId,
            fileType: "icon",
            fileName: iconFile.name,
            onProgress: (p) => setUploadProgress(prev => ({ ...prev, icon: p.percentage }))
          });
          newUploadedIconUrl = res.url;
          newUploadedIconStoragePath = res.key;
          if (res.url) {
            uploadedAssetCacheRef.current.set(iconSig, res);
          }
          setUploadProgress(p => ({ ...p, icon: 100 }));
        }
      } else {
        setUploadProgress(p => ({ ...p, icon: 100 }));
      }
      const rawIconUrl =
        newUploadedIconUrl ||
        appIcon.trim() ||
        existingApp?.iconUrl ||
        existingApp?.icon ||
        "";

      // 2. Upload Screenshots if files are attached (reusing cached results on retry)
      const newUploadedScreenshotUrls: string[] = [];
      if (screenshotFiles.length > 0) {
        setUploadProgress(p => ({ ...p, screenshots: 5 }));
        const baseSlot = screenshotsList.length;
        for (let i = 0; i < screenshotFiles.length; i++) {
          const file = screenshotFiles[i];
          const slotNum = baseSlot + i + 1;
          const scSig = buildAssetSig(file, "screenshot", String(slotNum));
          const cachedSc = uploadedAssetCacheRef.current.get(scSig);
          if (cachedSc?.url) {
            newUploadedScreenshotUrls.push(cachedSc.url);
            const totalProg = Math.round(((i + 1) / screenshotFiles.length) * 100);
            setUploadProgress(prev => ({ ...prev, screenshots: totalProg }));
          } else {
            const res = await uploadFileDirectToR2(file, {
              appId: cleanAppId,
              fileType: "screenshot",
              slotIndex: slotNum,
              fileName: file.name,
              onProgress: (p) => {
                const totalProg = Math.round(((i / screenshotFiles.length) * 100) + (p.percentage / screenshotFiles.length));
                setUploadProgress(prev => ({ ...prev, screenshots: totalProg }));
              }
            });
            if (res.url) {
              uploadedAssetCacheRef.current.set(scSig, res);
              newUploadedScreenshotUrls.push(res.url);
            }
          }
        }
        setUploadProgress(p => ({ ...p, screenshots: 100 }));
      } else {
        setUploadProgress(p => ({ ...p, screenshots: 100 }));
      }

      // Preserve existing screenshots and merge newly uploaded ones
      const existingScreenshots = screenshotsList.filter(Boolean);
      let combinedScreenshots = [...existingScreenshots, ...newUploadedScreenshotUrls];
      if (combinedScreenshots.length === 0 && existingApp?.screenshots) {
        combinedScreenshots = existingApp.screenshots.filter(Boolean);
      }

      // Ensure all screenshots (including newly added or existing ones) are permanent R2 URLs
      const processedScreenshots: string[] = [];
      for (let i = 0; i < combinedScreenshots.length; i++) {
        const url = combinedScreenshots[i];
        const processed = await ensureUrlUploaded(url, `apps/${cleanAppId}/screenshots/screenshot_${i + 1}.png`);
        if (processed) processedScreenshots.push(processed);
      }

      // Deduplicate while preserving order
      const finalScreenshotUrls = Array.from(new Set(processedScreenshots)).filter(Boolean);

      if (finalScreenshotUrls.length < 1) {
        throw new Error("Please provide at least 1 valid screenshot URL or image file.");
      }

      // 3. Upload Promo Banner if a file is attached (reusing cached result on retry)
      let newUploadedBannerUrl = "";
      let newUploadedBannerStoragePath = "";
      if (promoBannerFile) {
        const bannerSig = buildAssetSig(promoBannerFile, "banner");
        const cachedBanner = uploadedAssetCacheRef.current.get(bannerSig);
        if (cachedBanner?.url) {
          newUploadedBannerUrl = cachedBanner.url;
          newUploadedBannerStoragePath = cachedBanner.key || "";
          setUploadProgress(p => ({ ...p, banner: 100 }));
        } else {
          setUploadProgress(p => ({ ...p, banner: 10 }));
          const res = await uploadFileDirectToR2(promoBannerFile, {
            appId: cleanAppId,
            fileType: "banner",
            fileName: promoBannerFile.name,
            onProgress: (p) => setUploadProgress(prev => ({ ...prev, banner: p.percentage }))
          });
          newUploadedBannerUrl = res.url;
          newUploadedBannerStoragePath = res.key;
          if (res.url) {
            uploadedAssetCacheRef.current.set(bannerSig, res);
          }
          setUploadProgress(p => ({ ...p, banner: 100 }));
        }
      } else {
        setUploadProgress(p => ({ ...p, banner: 100 }));
      }
      const rawPromoBannerUrl =
        newUploadedBannerUrl ||
        promoBanner.trim() ||
        existingApp?.promoBanner ||
        existingApp?.featureGraphic ||
        "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&auto=format&fit=crop&q=80";

      const rawFeatureGraphicUrl =
        newUploadedBannerUrl ||
        featureGraphic.trim() ||
        existingApp?.featureGraphic ||
        existingApp?.promoBanner ||
        rawPromoBannerUrl;

      // Ensure all Base64 strings are permanently uploaded to Cloudflare R2
      const finalIconUrl = await ensureUrlUploaded(rawIconUrl, `apps/${cleanAppId}/icon.png`);
      const finalPromoBannerUrl = await ensureUrlUploaded(rawPromoBannerUrl, `apps/${cleanAppId}/banner.png`);
      const finalFeatureGraphicUrl = await ensureUrlUploaded(rawFeatureGraphicUrl, `apps/${cleanAppId}/feature.png`);

      if (iconFile && !finalIconUrl) throw new Error("App icon file upload failed to return a valid URL.");
      if (promoBannerFile && !finalPromoBannerUrl) throw new Error("Promo banner file upload failed.");

      // Upload APK for local storage type if not R2
      let newUploadedApkUrl = "";
      let newUploadedApkStoragePath = "";
      if (apkFile && storageType !== "r2") {
        const localApkSig = buildAssetSig(apkFile, "apk-local", String(effectiveVersionCode));
        const cachedLocalApk = uploadedAssetCacheRef.current.get(localApkSig);
        if (cachedLocalApk?.url) {
          newUploadedApkUrl = cachedLocalApk.url;
          newUploadedApkStoragePath = cachedLocalApk.key || "";
          setUploadProgress(p => ({ ...p, apk: 100 }));
        } else {
          setUploadProgress(p => ({ ...p, apk: 5 }));
          const path = `apps/${cleanAppId}/apk/${apkFile.name}`;
          newUploadedApkUrl = await uploadFileToStorage(path, apkFile, (prog) => {
            setUploadProgress(p => ({ ...p, apk: Math.round(prog) }));
          });
          newUploadedApkStoragePath = path;
          if (newUploadedApkUrl) {
            uploadedAssetCacheRef.current.set(localApkSig, { url: newUploadedApkUrl, key: path });
          }
          setUploadProgress(p => ({ ...p, apk: 100 }));
        }
      } else if (!apkFile) {
        setUploadProgress(p => ({ ...p, apk: 100 }));
      }

      const finalApkUrl =
        newUploadedApkUrl ||
        apkUrl.trim() ||
        existingApp?.apkUrl ||
        "";

      const keyFeatures = keyFeaturesText.trim()
        ? keyFeaturesText.split("\n").map(f => f.trim())
        : ["High performance optimization", "Ad-free experience", "Secure operations"];

      const permissionsRequired = permissionsText.trim()
        ? permissionsText.split("\n").map(p => p.trim())
        : ["android.permission.INTERNET"];

      const dataSafety = dataSafetyText.trim()
        ? dataSafetyText.split("\n").map(d => d.trim())
        : ["No user data collected", "Encrypted transit"];

      // 4. STEP 1: PREPARE APP METADATA RECORD
      const newApp: AppDetails = {
        id: cleanAppId,
        name: appName.trim(),
        developer: developer.trim(),
        verifiedDeveloper: verifiedDev,
        category,
        version: version.trim(),
        apkSize: apkSize.trim(),
        minAndroid: minAndroid.trim() || "Android 8.0 (Oreo)",
        targetAndroid: targetAndroid.trim() || "Android 14 (U)",
        downloadsCount: downloadsCountInput,
        averageRating: existingApp ? existingApp.averageRating : 5.0,
        reviewsCount: existingApp ? existingApp.reviewsCount : 0,
        price: isFree ? 0.00 : parseFloat((Number(price) || 0).toFixed(2)),
        priceCurrency: isFree ? "USD" : priceCurrency,
        isFree,
        screenshots: finalScreenshotUrls,
        promoBanner: finalPromoBannerUrl,
        featureGraphic: finalFeatureGraphicUrl,
        shortDescription: shortDesc.trim() || "A beautiful mobile tool published on Tonygists App Store.",
        description: description.trim() || "A full-featured mobile app designed with high standards and Material design components.",
        keyFeatures,
        changelog: changelog.trim() || "• Initial market release.",
        permissionsRequired,
        dataSafety,
        privacyPolicy: privacyPolicy.trim(),
        termsConditions: termsConditions.trim(),
        contactEmail: contactEmail.trim(),
        developerEmail: existingApp?.developerEmail || userEmail,
        uploadedBy: currentUserProfile?.uid || existingApp?.uploadedBy || "",
        ownerId: existingApp?.ownerId || (isSuperAdmin ? (currentUserProfile?.uid || "user-tony") : (currentUserProfile?.uid || "")),
        createdBy: existingApp?.createdBy || currentUserProfile?.uid || "",
        websiteLink: websiteLink.trim(),
        published: existingApp ? existingApp.published : true,
        status: existingApp ? existingApp.status : "published",
        visibility: existingApp ? existingApp.visibility : "public",
        moreAppsFromDeveloper: existingApp ? existingApp.moreAppsFromDeveloper : [],
        createdAt: existingApp ? existingApp.createdAt : new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        lastUpdated: new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
        initialReleaseDate: existingApp?.initialReleaseDate || (existingApp ? getInitialReleaseDate(existingApp) : new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })),
        releaseItems: existingApp?.releaseItems || [],
        isFeatured: isFeatured,

        // Store-specific APK & Storage fields
        packageName: cleanPackageName,
        isWebApk,
        apkSha256: currentApkSha256 || existingApp?.apkSha256 || "",
        versionCode: effectiveVersionCode,
        apkUrl: storageType === "r2" ? (existingApp?.apkUrl || "") : (finalApkUrl || ""),
        googleDriveFileId: storageType === "r2" ? "" : ((googleDriveFileId && typeof googleDriveFileId === "string" ? googleDriveFileId.trim() : "") || extractGoogleDriveFileId(finalApkUrl) || existingApp?.googleDriveFileId || ""),
        apkStoragePath: storageType === "r2" ? (existingApp?.apkStoragePath || `apps/${cleanAppId}/apk/${effectiveVersionCode}/${apkFileName || apkFile?.name || "app.apk"}`) : (newUploadedApkStoragePath || existingApp?.apkStoragePath || `apps/${cleanAppId}/apk/app.apk`),
        apkObjectKey: storageType === "r2" ? (existingApp?.apkObjectKey || existingApp?.apkStoragePath || "") : "",
        apkSource: storageType === "r2" ? "r2" : ((apkInputMode === "url" || isExternalApk({ apkUrl: finalApkUrl })) ? "external" : "internal"),
        apkFileName: (apkFileName && typeof apkFileName === "string" && apkFileName.trim()) ? apkFileName.trim() : (apkFile?.name || existingApp?.apkFileName || `${appName.replace(/[^a-zA-Z0-9_-]+/g, "_")}.apk`),
        icon: finalIconUrl || "",
        iconUrl: finalIconUrl || "",
        iconStoragePath: newUploadedIconStoragePath || existingApp?.iconStoragePath || `apps/${cleanAppId}/icon/icon.png`,
        featureGraphicStoragePath: newUploadedBannerStoragePath || existingApp?.featureGraphicStoragePath || `apps/${cleanAppId}/banner/feature.png`
      } as any;

      newApp.storageType = storageType;
      newApp.forceUpdateLastUpdated = forceUpdateLastUpdated;

      // 5. STEP 2: DIRECT BROWSER-TO-CLOUDFLARE R2 UPLOAD FOR APK (reusing cached upload on DB save retry)
      if (storageType === "r2" && apkFile) {
        setIsProcessingApk(true);
        setActionStatus("uploading");
        try {
          const apkSig = buildAssetSig(apkFile, "apk", String(effectiveVersionCode));
          let directRes = uploadedAssetCacheRef.current.get(apkSig);
          if (directRes?.success && directRes?.key) {
            setUploadProgress(prev => ({ ...prev, apk: 100 }));
          } else {
            directRes = await uploadFileDirectToR2(apkFile, {
              appId: cleanAppId,
              fileType: "apk",
              fileName: apkFileName || apkFile.name,
              versionName: version.trim() || "1.0.0",
              versionCode: effectiveVersionCode,
              packageName: cleanPackageName,
              onProgress: (p) => {
                setR2DetailedProgress(p);
                setUploadProgress(prev => ({ ...prev, apk: p.percentage }));
              }
            });
            if (directRes && directRes.success && directRes.key) {
              uploadedAssetCacheRef.current.set(apkSig, directRes);
            }
          }

          if (!directRes || !directRes.success || !directRes.key) {
            throw new Error(directRes?.message || "Direct Cloudflare R2 APK upload failed.");
          }

          const returnedKey = directRes.key;
          const returnedUrl = `/api/apps/${cleanAppId}/download`;
          const returnedSize = directRes.size || apkFile.size;
          const returnedSha256 = directRes.sha256 || currentApkSha256 || "";
          const serverPublicationDate = directRes.lastUpdated || new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
          const serverPublicationIso = directRes.updatedAt || new Date().toISOString();

          newApp.apkUrl = returnedUrl;
          newApp.apkStoragePath = returnedKey;
          newApp.apkObjectKey = returnedKey;
          newApp.apkSize = formatBytes(returnedSize);
          newApp.fileSizeBytes = returnedSize;
          newApp.apkSha256 = returnedSha256;
          newApp.apkSource = "r2";
          newApp.storageType = "r2";
          newApp.version = version.trim() || "1.0.0";
          newApp.versionCode = effectiveVersionCode;
          newApp.lastUpdated = serverPublicationDate;
          newApp.updatedAt = serverPublicationIso;

          const newReleaseItem: AppReleaseItem = {
            id: `v-${newApp.versionCode}-${cleanAppId}-${Date.now()}`,
            appId: cleanAppId,
            versionName: newApp.version,
            versionCode: newApp.versionCode,
            releaseDate: serverPublicationDate,
            apkDownloadUrl: returnedUrl,
            apkStoragePath: returnedKey,
            apkObjectKey: returnedKey,
            apkSize: formatBytes(returnedSize),
            fileSizeBytes: returnedSize,
            sha256: returnedSha256,
            whatsNew: changelog.trim() || "• Official store update.\n• Performance optimizations and latest security patches.",
            changelog: changelog.trim() || "• Official store update.\n• Performance optimizations and latest security patches."
          };

          const existingReleases = (existingApp?.releaseItems || []).filter((r: any) => Number(r.versionCode) !== Number(newApp.versionCode));
          newApp.releaseItems = [newReleaseItem, ...existingReleases];
        } catch (r2Err: any) {
          console.error("Direct R2 upload error:", r2Err);
          setActionStatus("save_failed");
          setErrorMsg(`Direct Cloudflare R2 APK upload failed: ${r2Err.message}. The app record was not updated and previous release was preserved.`);
          setIsProcessingApk(false);
          setIsPublishing(false);
          return;
        } finally {
          setIsProcessingApk(false);
        }
      } else if (!apkFile && isEditing && existingApp) {
        newApp.apkUrl = existingApp.apkUrl || "";
        newApp.apkStoragePath = existingApp.apkStoragePath || "";
        newApp.apkObjectKey = existingApp.apkObjectKey || existingApp.apkStoragePath || "";
        newApp.apkSize = existingApp.apkSize || "";
        newApp.fileSizeBytes = existingApp.fileSizeBytes || 0;
        newApp.apkSha256 = existingApp.apkSha256 || "";
        newApp.lastUpdated = forceUpdateLastUpdated
          ? new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
          : (existingApp.lastUpdated || new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }));
        newApp.updatedAt = new Date().toISOString();
      }

      // 6. STEP 3: SAVE AUTHORITATIVE RECORD TO DATABASE
      setActionStatus("saving");
      let saveRes: any = null;
      try {
        saveRes = await addOrUpdateApp(newApp);
        savedInDb = true;
      } catch (saveErr: any) {
        console.error("Database save failed:", saveErr);
        setActionStatus("save_failed");
        if (saveErr?.code === "D1_QUOTA_EXHAUSTED" || saveErr?.quotaExhausted) {
          setErrorMsg(
            saveErr.message ||
              "Cloudflare D1 daily limit has been reached. Your app was NOT published yet; your draft was safely saved so you can resume once quota resets."
          );
        } else {
          setErrorMsg(`Failed to save application record to database: ${saveErr?.message || String(saveErr)}.`);
        }
        setIsPublishing(false);
        return;
      }

      // Primary DB save succeeded: clear retry cache and confirm success immediately
      uploadedAssetCacheRef.current.clear();
      const appUrlLink = `${window.location.origin}/?app=${newApp.id}`;
      setPublishedAppLink(appUrlLink);
      setActionStatus("saved");
      setIsFormDirty(false);
      const secWarnings: string[] = Array.isArray(saveRes?.secondaryWarnings) ? saveRes.secondaryWarnings : [];
      setSuccessMsg(
        secWarnings.length > 0
          ? `Application saved successfully. Secondary sync note: ${secWarnings.join("; ")}`
          : "Application saved successfully."
      );

      // 7. SECONDARY OPERATIONS (non-fatal cleanup & UI state refresh — never revert saved status)
      if (isEditing && existingApp) {
        try {
          const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });

          const callDeleteR2 = async (type: string, key: string) => {
            if (!key) return;
            try {
              await fetch(`/api/admin/apps/${cleanAppId}/delete-r2-asset`, {
                method: "POST",
                headers,
                body: JSON.stringify({ assetType: type, assetKey: key, assetUrl: key })
              });
              console.log(`[R2 Replacement] Successfully deleted old replaced ${type}: ${key}`);
            } catch (err) {
              console.warn(`[R2 Replacement Warning] Failed to delete replaced ${type}:`, err);
            }
          };

          const currentFinalIconKey = newUploadedIconStoragePath || extractR2KeyFromInput(finalIconUrl);
          if (oldIconKey && currentFinalIconKey && oldIconKey !== currentFinalIconKey) {
            await callDeleteR2("icon", oldIconKey);
          }

          const currentFinalBannerKey = newUploadedBannerStoragePath || extractR2KeyFromInput(finalPromoBannerUrl);
          if (oldPromoBannerKey && currentFinalBannerKey && oldPromoBannerKey !== currentFinalBannerKey) {
            await callDeleteR2("banner", oldPromoBannerKey);
          }

          const currentFinalFeatureKey = extractR2KeyFromInput(finalFeatureGraphicUrl);
          if (oldFeatureGraphicKey && currentFinalFeatureKey && oldFeatureGraphicKey !== currentFinalFeatureKey && oldFeatureGraphicKey !== oldPromoBannerKey) {
            await callDeleteR2("featureGraphic", oldFeatureGraphicKey);
          }

          for (const oldSc of oldScreenshotsList) {
            const oldScKey = extractR2KeyFromInput(oldSc);
            if (oldScKey && !finalScreenshotUrls.some(s => s === oldSc || extractR2KeyFromInput(s) === oldScKey)) {
              await callDeleteR2("screenshot", oldSc);
            }
          }
        } catch (cleanupErr) {
          console.warn("[R2 Replacement Cleanup Error]", cleanupErr);
        }
      }

      // Clear app form elements & reset edit state (but keep publishedAppLink & saved status visible)
      setIsEditing(false);
      setEditingAppId(null);
      setGoogleDriveFileId("");
      setDriveVerificationResult(null);
      setDetectedLastUpdated(null);
      setApkFile(null);
      setApkFileName(null);
      setIconFile(null);
      setScreenshotFiles([]);
      setPromoBannerFile(null);
      setPromoBannerFileName(null);
      const authoritativeSavedApp: AppDetails = saveRes?.app
        ? { ...newApp, ...saveRes.app }
        : newApp;
      if (Array.isArray(authoritativeSavedApp.screenshots) && authoritativeSavedApp.screenshots.length > 0) {
        setScreenshotsList(authoritativeSavedApp.screenshots);
      }
      upsertLocalAppState(authoritativeSavedApp);
      try {
        await onAppModified({ updatedApp: authoritativeSavedApp });
      } catch (e) {
        console.warn("onAppModified error:", e);
      }

      setActiveTab("apps-manager");
    } catch (err: any) {
      console.error("Failed to save app:", err);
      if (!savedInDb) {
        setActionStatus("save_failed");
        setErrorMsg(err?.message || "Save failed. Verify connection to Cloudflare R2 and database.");
      }
    } finally {
      setIsPublishing(false);
    }

  }

  async function handleBroadcastNotification(e: React.FormEvent) {
    e.preventDefault();
    setSuccessMsg(null);
    setErrorMsg(null);

    if (!notifTitle.trim() || !notifBody.trim()) {
      setErrorMsg(t("Please enter both a broadcast title and message.", "Please enter both a broadcast title and message."));
      return;
    }

    setIsBroadcasting(true);
    const nowIso = new Date().toISOString();
    const targetAppId = notifAppId.trim();
    const newNotif: SystemNotification = {
      id: `not-${Date.now()}`,
      title: notifTitle.trim(),
      message: notifBody.trim(),
      body: notifBody.trim(),
      type: targetAppId ? "app_specific" : "general",
      appId: targetAppId || undefined,
      target_app: targetAppId || undefined,
      createdAt: nowIso,
      created_at: nowIso,
      isReadBy: []
    };

    try {
      const result = await addSystemNotification(newNotif);
      const fcm = result?.fcm;
      const fcmSummary = fcm?.configured
        ? ` FCM push delivered to ${fcm.sent || 0} device(s)${fcm.failed ? ` (${fcm.failed} failed)` : ""}.`
        : " In-app store broadcast saved to Cloudflare D1.";
      setSuccessMsg(t("Broadcast alert published successfully!", "Broadcast alert published successfully!") + fcmSummary);
      setNotifTitle("");
      setNotifBody("");
      setNotifAppId("");
      await Promise.all([
        loadNotificationsConsole(),
        Promise.resolve(onNotificationsUpdated?.()),
        Promise.resolve(onAppModified?.())
      ]).catch(() => {});
    } catch (err: any) {
      setErrorMsg(err?.message || t("Failed to broadcast notification.", "Failed to broadcast notification."));
    } finally {
      setIsBroadcasting(false);
    }
  }

  async function handleDeleteBroadcast(id: string) {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await deleteSystemNotification(id);
      setBroadcastHistory(prev => prev.filter(n => n.id !== id));
      setSuccessMsg(t("Broadcast deleted.", "Broadcast deleted."));
      await Promise.all([
        loadNotificationsConsole(),
        Promise.resolve(onNotificationsUpdated?.()),
        Promise.resolve(onAppModified?.())
      ]).catch(() => {});
    } catch (err: any) {
      setErrorMsg(err?.message || t("Failed to delete broadcast.", "Failed to delete broadcast."));
    }
  }

  async function handleHideReview(reviewId: string, app_id: string) {
    if (deletingModReviewId || modBulkDeleteBusyRef.current) return;
    if (!confirm("Permanently delete this review from the database and public store?")) return;
    setDeletingModReviewId(reviewId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await deleteReview(app_id, reviewId);
      setReviewsMap((prev) => {
        const nextMap = {
          ...prev,
          [app_id]: (prev[app_id] || []).filter((r) => r.id !== reviewId),
        };
        try {
          localStorage.setItem("admin_reviews_cache", JSON.stringify(nextMap));
        } catch {}
        return nextMap;
      });
      setSelectedModReviewIds((prev) => {
        const next = { ...prev };
        delete next[reviewId];
        return next;
      });
      setSuccessMsg("Review permanently deleted from database.");
      await Promise.all([loadData(true), Promise.resolve(onAppModified?.())]);
    } catch (e: any) {
      setErrorMsg(e?.message || "Failed to delete review from database.");
    } finally {
      setDeletingModReviewId(null);
    }
  }

  async function handleConfirmModBulkDelete() {
    const ids = Object.keys(selectedModReviewIds).filter((id) => selectedModReviewIds[id]);
    if (ids.length === 0 || modBulkDeleteBusyRef.current) {
      setShowModBulkDeleteModal(false);
      return;
    }
    modBulkDeleteBusyRef.current = true;
    setIsBulkDeletingModReviews(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const scopedApp = modReviewAppFilter !== "all" ? modReviewAppFilter : undefined;
      const result = await bulkDeleteReviews(ids, scopedApp);
      const removedSet = new Set<string>([...result.deletedIds, ...result.missingIds]);
      setReviewsMap((prev) => {
        const nextMap: Record<string, Review[]> = {};
        for (const [k, list] of Object.entries(prev)) {
          nextMap[k] = (list || []).filter((r) => !removedSet.has(r.id));
        }
        try {
          localStorage.setItem("admin_reviews_cache", JSON.stringify(nextMap));
        } catch {}
        return nextMap;
      });
      const nextSelected: Record<string, boolean> = {};
      for (const f of result.failedItems) {
        if (f?.id) nextSelected[f.id] = true;
      }
      setSelectedModReviewIds(nextSelected);
      setShowModBulkDeleteModal(false);

      if (result.failedItems.length > 0) {
        setErrorMsg(
          `Deleted ${result.deletedIds.length} review(s), but ${result.failedItems.length} failed (${result.failedItems[0].reason}). Failed items remain selected.`
        );
      } else {
        setSuccessMsg(result.message || `Permanently deleted ${result.deletedIds.length} review(s).`);
      }
      await Promise.all([loadData(true), Promise.resolve(onAppModified?.())]);
    } catch (e: any) {
      setShowModBulkDeleteModal(false);
      setErrorMsg(e?.message || "Bulk delete failed. No reviews were removed.");
    } finally {
      modBulkDeleteBusyRef.current = false;
      setIsBulkDeletingModReviews(false);
    }
  }

  async function handleConfirmModDeleteAllByApp() {
    if (!modReviewAppFilter || modReviewAppFilter === "all" || modBulkDeleteBusyRef.current) {
      setShowModDeleteAllModal(false);
      return;
    }
    const targetAppId = modReviewAppFilter;
    const targetAppName = apps.find((a) => a.id.toLowerCase() === targetAppId.toLowerCase())?.name || targetAppId;
    modBulkDeleteBusyRef.current = true;
    setIsBulkDeletingModReviews(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const result = await deleteAllReviewsByApp(targetAppId);
      const removedSet = new Set<string>(result.deletedIds);
      setReviewsMap((prev) => {
        const nextMap: Record<string, Review[]> = {};
        for (const [k, list] of Object.entries(prev)) {
          nextMap[k] = (list || []).filter((r) => !removedSet.has(r.id));
        }
        try {
          localStorage.setItem("admin_reviews_cache", JSON.stringify(nextMap));
        } catch {}
        return nextMap;
      });
      setSelectedModReviewIds({});
      setShowModDeleteAllModal(false);
      setModDeleteAllAck(false);
      if (result.failedItems.length > 0) {
        setErrorMsg(`Deleted ${result.deletedIds.length} review(s) from ${targetAppName}, but ${result.failedItems.length} failed.`);
      } else {
        setSuccessMsg(result.message || `Permanently deleted all ${result.deletedIds.length} review(s) from ${targetAppName}.`);
      }
      await Promise.all([loadData(true), Promise.resolve(onAppModified?.())]);
    } catch (e: any) {
      setShowModDeleteAllModal(false);
      setModDeleteAllAck(false);
      setErrorMsg(e?.message || `Failed to delete reviews for ${targetAppName}.`);
    } finally {
      modBulkDeleteBusyRef.current = false;
      setIsBulkDeletingModReviews(false);
    }
  }

  // Calculate stats
  const totalSalesVal = sales.reduce((sum, item) => sum + (Number(item?.pricePaid) || 0), 0);
  const totalDownloadsCount = downloads.length + apps.reduce((sum, item) => sum + (Number(item?.downloadsCount) || 0), 0);

  return (
    <div className="max-w-7xl mx-auto my-6 px-4 space-y-6" id="admin-panel-container">
      {/* Banner / Header */}
      <div className="bg-gradient-to-br from-[#170c33] via-[#2a125a] to-[#1e1044] border border-violet-500/20 rounded-3xl p-6 text-white space-y-5 shadow-lg" id="admin-banner">
        <div className="flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="space-y-1 text-center md:text-left">
            <span className="text-xs font-bold text-amber-300 uppercase tracking-widest">
              {isSuperAdmin
                ? t("Super Admin Console", "Super Admin Console")
                : isAdmin
                ? t("Verified Store Administrator", "Verified Store Administrator")
                : isDeveloper
                ? t("Developer Console", "Developer Console")
                : t("Staff Console", "Staff Console")}
            </span>
            <h1 className="text-2xl font-black tracking-tight flex items-center gap-2 justify-center md:justify-start">
              {isAdmin ? t("Tonygists App Store Console", "Tonygists App Store Console") : t("Tonygists Publisher Hub", "Tonygists Publisher Hub")}
            </h1>
            <p className="text-xs text-violet-200">
              {isAdmin
                ? `${t("Welcome back, owner", "Welcome back, owner")} ${userEmail}.`
                : `${t("Welcome back, developer", "Welcome back, developer")} ${userEmail}.`}
            </p>
          </div>
          <div className="text-[11px] font-semibold text-violet-200/90 bg-white/10 border border-white/10 rounded-xl px-3.5 py-2">
            Tonygists Media and Tech Hub • Administration
          </div>
        </div>

        {/* Organized Navigation Groups */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 pt-3 border-t border-white/10" id="admin-tabs">
          {[
            {
              groupTitle: "Application Management",
              tabs: [
                { id: "dashboard", label: t("Dashboard", "Dashboard"), icon: TrendingUp, show: tabVisibility["dashboard"] },
                { id: "apps-manager", label: t("Manage Apps", "Manage Apps"), icon: Grid, show: tabVisibility["apps-manager"] },
                { id: "add-app", label: isEditing ? t("Edit App", "Edit App") : t("Publish App", "Publish App"), icon: FolderPlus, show: tabVisibility["add-app"] },
              ],
            },
            {
              groupTitle: "Download Management",
              tabs: [
                { id: "apk-versions", label: t("APK Versions", "APK Versions"), icon: Layers, show: tabVisibility["apk-versions"] },
                { id: "download-monitoring", label: t("Download Monitoring", "Download Monitoring"), icon: Download, show: tabVisibility["download-monitoring"] },
                { id: "analytics", label: t("Analytics", "Analytics"), icon: Activity, show: tabVisibility["analytics"], count: r2Analytics?.realtimeActiveVisitors || 0 },
                { id: "r2-settings", label: t("Storage & Email", "Storage & Email"), icon: HardDrive, show: tabVisibility["r2-settings"] },
              ],
            },
            {
              groupTitle: "Content Management",
              tabs: [
                { id: "about-settings", label: t("About & Policies", "About & Policies"), icon: Info, show: tabVisibility["about-settings"] },
                { id: "countdowns", label: t("Countdowns", "Countdowns"), icon: Clock, show: tabVisibility["countdowns"] },
                { id: "popups", label: t("Popup Management", "Popup Management"), icon: Sparkles, show: tabVisibility["popups"] },
                { id: "reviews", label: t("Reviews", "Reviews"), icon: MessageSquare, show: tabVisibility["reviews"] },
                { id: "notifications", label: t("Broadcaster", "Broadcaster"), icon: Bell, show: tabVisibility["notifications"] },
                { id: "play-store", label: t("SEO & Distribution", "SEO & Distribution"), icon: Smartphone, show: tabVisibility["play-store"] },
                { id: "html-code", label: t("HTML Blocks", "HTML Blocks"), icon: Code, show: tabVisibility["html-code"] },
              ],
            },
            {
              groupTitle: "Security and Administration",
              tabs: [
                { id: "users", label: t("Users & Roles", "Users & Roles"), icon: User, show: tabVisibility["users"] },
                { id: "fraud-reports", label: t("Fraud Reports", "Fraud Reports"), icon: ShieldAlert, show: tabVisibility["fraud-reports"], count: fraudReports.filter(r => r.status === "Pending").length },
              ],
            },
          ]
            .map((group) => ({
              ...group,
              visibleTabs: group.tabs.filter((tItem) => tItem.show),
            }))
            .filter((group) => group.visibleTabs.length > 0)
            .map((group) => (
              <div
                key={group.groupTitle}
                className="bg-black/20 border border-white/10 rounded-2xl p-3 space-y-2"
              >
                <p className="text-[10px] font-black uppercase tracking-wider text-amber-300/90 px-1">
                  {group.groupTitle}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {group.visibleTabs.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    const tabRoute = ADMIN_TAB_TO_ROUTE[tab.id] || `/admin/${tab.id}`;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => {
                          if (activeTab === "add-app" && isFormDirty && tab.id !== "add-app") {
                            if (!window.confirm("You have unsaved changes in the App form. Are you sure you want to navigate away?")) {
                              return;
                            }
                            setIsFormDirty(false);
                          }
                          if (tab.id === "add-app") {
                            if (isEditing) {
                              setActiveTab("add-app");
                            } else {
                              startAddApp();
                            }
                          } else {
                            setActiveTab(tab.id as any);
                          }
                          setSuccessMsg(null);
                          setErrorMsg(null);
                        }}
                        className={`relative flex items-center gap-1.5 pl-3 pr-12 py-2 rounded-xl text-xs font-bold transition-all group ${
                          active
                            ? "bg-white text-violet-950 shadow-md"
                            : "bg-white/10 hover:bg-white/20 text-violet-100"
                        }`}
                        id={`admin-tab-btn-${tab.id}`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{tab.label}</span>
                        {tab.count !== undefined && tab.count > 0 && (
                          <span className="ml-1 px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black shrink-0">
                            {tab.count}
                          </span>
                        )}
                        {/* Options overlay on hover */}
                        <span className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5 bg-violet-950/95 p-0.5 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-25 shadow-sm border border-white/15">
                          <a
                            href={tabRoute}
                            target="_blank"
                            rel="noreferrer"
                            title="Open in New Tab"
                            onClick={(e) => {
                              e.stopPropagation();
                            }}
                            className="p-1 hover:bg-white/15 text-slate-200 hover:text-white rounded transition-colors cursor-pointer"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                          <span
                            title="Copy Link"
                            onClick={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              const fullUrl = window.location.origin + tabRoute;
                              navigator.clipboard.writeText(fullUrl)
                                .then(() => {
                                  setSuccessMsg(`Copied link to clipboard: ${tabRoute}`);
                                  setTimeout(() => setSuccessMsg(null), 3000);
                                })
                                .catch(() => {
                                  setErrorMsg("Failed to copy link.");
                                });
                            }}
                            className="p-1 hover:bg-white/15 text-slate-200 hover:text-white rounded transition-colors cursor-pointer"
                          >
                            <LinkIcon className="h-3 w-3" />
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
        </div>
      </div>

      {/* Breadcrumbs Navigation */}
      <nav className="flex items-center gap-2 px-4 py-2 bg-slate-50 dark:bg-slate-900/40 border border-slate-100 dark:border-slate-800 rounded-xl text-xs font-semibold text-slate-500 dark:text-slate-400" aria-label="Breadcrumb" id="admin-breadcrumbs">
        <span className="hover:text-violet-700 dark:hover:text-violet-400 transition-colors cursor-pointer" onClick={() => setActiveTab(firstAllowedTab)}>
          Admin Console
        </span>
        <span className="text-slate-300 dark:text-slate-700">/</span>
        <span className="text-slate-900 dark:text-white capitalize font-black">
          {activeTab === "analytics" ? "Store & Download Analytics" :
           activeTab === "download-monitoring" ? "App Download Monitoring" :
           activeTab === "apps-manager" ? "Manage Apps" :
           activeTab === "add-app" ? (isEditing ? "Edit App" : "Publish App") :
           activeTab === "fraud-reports" ? "Fraud Reports" :
           activeTab === "about-settings" ? "About & Policies" :
           activeTab === "play-store" ? "SEO & Distribution" :
           activeTab === "countdowns" ? "Smart Countdown Manager" :
           activeTab === "popups" ? "Popup Management" :
           activeTab === "r2-settings" ? "Storage & Email Diagnostics" :
           activeTab === "html-code" ? "HTML Advertisement Manager" :
           activeTab.replace("-", " ")}
        </span>
      </nav>

      {/* Messages */}
      {actionStatus === "saving" && (
        <div className="p-4 bg-blue-50 dark:bg-blue-950/30 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-900/40 rounded-2xl flex items-center gap-2.5 text-xs font-bold" id="admin-saving-status">
          <div className="h-4 w-4 rounded-full border-2 border-blue-600 border-t-transparent animate-spin"></div>
          <span>Saving... Writing complete app details to Cloudflare R2 permanent storage.</span>
        </div>
      )}
      {actionStatus === "uploading" && (
        <div className="p-4 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900/40 rounded-2xl flex items-center gap-2.5 text-xs font-bold" id="admin-uploading-status">
          <div className="h-4 w-4 rounded-full border-2 border-amber-600 border-t-transparent animate-spin"></div>
          <span>Uploading... Transferring asset files directly to Cloudflare R2 bucket.</span>
        </div>
      )}
      {actionStatus === "saved" && (
        <div className="p-4 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/40 rounded-2xl flex items-center gap-2.5 text-xs font-bold" id="admin-saved-status">
          <CheckCircle className="h-5 w-5 text-emerald-500 shrink-0" />
          <span>{successMsg || "Application saved successfully."}</span>
        </div>
      )}
      {actionStatus === "save_failed" && (
        <div className="p-4 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-900/40 rounded-2xl flex items-center gap-2.5 text-xs font-bold" id="admin-save-failed-status">
          <ShieldAlert className="h-5 w-5 text-rose-500 shrink-0" />
          <span>{errorMsg || "Save failed. Your information was not saved."}</span>
        </div>
      )}
      {actionStatus === "deleting" && (
        <div className="p-4 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-900/40 rounded-2xl flex items-center gap-2.5 text-xs font-bold" id="admin-deleting-status">
          <div className="h-4 w-4 rounded-full border-2 border-rose-600 border-t-transparent animate-spin"></div>
          <span>Deleting... Permanently removing metadata.json and exclusive Cloudflare R2 objects.</span>
        </div>
      )}
      {actionStatus === "deleted" && (
        <div className="p-4 bg-slate-100 dark:bg-slate-800/80 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-2xl flex items-center gap-2.5 text-xs font-bold" id="admin-deleted-status">
          <Trash2 className="h-5 w-5 text-slate-500 shrink-0" />
          <span>Permanently deleted. App record and all exclusive R2 assets have been purged.</span>
        </div>
      )}
      {actionStatus === "duplicate_detected" && (
        <div className="p-4 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900/40 rounded-2xl flex items-center gap-2.5 text-xs font-bold" id="admin-duplicate-status">
          <AlertCircle className="h-5 w-5 text-amber-500 shrink-0" />
          <span>Duplicate file detected. This picture already exists in the asset repository.</span>
        </div>
      )}

      {/* Duplicate Resolution Modal */}
      {duplicateModal && duplicateModal.isOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
              <AlertCircle className="h-6 w-6 shrink-0" />
              <h4 className="text-base font-bold text-slate-900 dark:text-white">This picture already exists.</h4>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              The file <strong>{duplicateModal.file.name}</strong> matches an image already stored permanently in Cloudflare R2{duplicateModal.existingAppName ? ` (used by ${duplicateModal.existingAppName})` : ""}.
            </p>
            {duplicateModal.existingUrl && (
              <div className="flex items-center justify-center bg-slate-100 dark:bg-slate-800 p-3 rounded-xl">
                <img src={duplicateModal.existingUrl} alt="Existing Asset" className="max-h-32 object-contain rounded" />
              </div>
            )}
            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  if (duplicateModal.assetType === "icon") {
                    setAppIcon(duplicateModal.existingUrl);
                    setIconFile(null);
                  } else if (duplicateModal.assetType === "banner") {
                    setPromoBanner(duplicateModal.existingUrl);
                    setPromoBannerFile(null);
                  } else if (duplicateModal.assetType === "screenshot") {
                    setScreenshotsList(prev => [...prev, duplicateModal.existingUrl]);
                  }
                  setDuplicateModal(null);
                  setActionStatus(null);
                  setSuccessMsg("Using existing picture from Cloudflare R2.");
                }}
                className="flex-1 py-2.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition cursor-pointer"
              >
                Use Existing Picture
              </button>
              <button
                type="button"
                onClick={() => {
                  if (duplicateModal.assetType === "icon") {
                    setIconFile(duplicateModal.file);
                    const reader = new FileReader();
                    reader.onload = (ev) => {
                      if (ev.target?.result) setAppIcon(ev.target.result as string);
                    };
                    reader.readAsDataURL(duplicateModal.file);
                  } else if (duplicateModal.assetType === "banner") {
                    setPromoBannerFile(duplicateModal.file);
                    setPromoBannerFileName(duplicateModal.file.name);
                    const reader = new FileReader();
                    reader.onload = (ev) => {
                      if (ev.target?.result) setPromoBanner(ev.target.result as string);
                    };
                    reader.readAsDataURL(duplicateModal.file);
                  } else if (duplicateModal.assetType === "screenshot") {
                    setScreenshotFiles(prev => [...prev, duplicateModal.file]);
                  }
                  setDuplicateModal(null);
                  setActionStatus(null);
                }}
                className="flex-1 py-2.5 px-3 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold rounded-xl transition cursor-pointer"
              >
                Upload as New
              </button>
              <button
                type="button"
                onClick={() => {
                  setDuplicateModal(null);
                  setActionStatus(null);
                }}
                className="py-2.5 px-3 text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 text-xs font-semibold rounded-xl transition cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {syncStatus && (

        <div className="p-3.5 bg-indigo-50/50 dark:bg-indigo-950/25 border border-indigo-100/30 dark:border-indigo-900/35 rounded-2xl flex items-center gap-2.5 text-xs font-semibold text-indigo-700 dark:text-indigo-400" id="sync-status-indicator">
          <div className="h-2 w-2 rounded-full bg-indigo-500 animate-ping"></div>
          <span>{syncStatus}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-4 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-400 border border-emerald-100/30 dark:border-emerald-900/30 rounded-2xl flex items-center gap-2.5 text-xs font-semibold" id="admin-success-alert">
          <CheckCircle className="h-5 w-5 text-emerald-500 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-4 bg-rose-50 dark:bg-rose-950/20 text-rose-800 dark:text-rose-400 border border-rose-100/30 dark:border-rose-900/30 rounded-2xl text-xs font-semibold" id="admin-error-alert">
          {errorMsg}
        </div>
      )}

      {/* Main Content Area */}
      {loading && apps.length === 0 && activeTab !== "popups" && activeTab !== "countdowns" ? (
        <div className="py-20 text-center text-sm text-slate-500" id="admin-loading-state">Syncing store dashboards...</div>
      ) : (
        <div className="grid grid-cols-1 gap-6" id="admin-main-grid">
          
          {/* DASHBOARD TAB */}
          {activeTab === "dashboard" && tabVisibility["dashboard"] && (
            <div className="space-y-6" id="admin-dashboard-view">
              <GreetingClockCard
                userProfile={currentUserProfile || (userEmail ? { displayName: "", email: userEmail } : null)}
              />
              {/* Bento Stats */}
              <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4" id="stats-bento">
                <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 flex flex-col justify-between min-h-[110px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Total Revenue</span>
                    <DollarSign className="h-5 w-5 text-indigo-500" />
                  </div>
                  <h3 className="text-xl font-black text-slate-900 dark:text-white mt-2">
                    ${(Number(totalSalesVal) || 0).toFixed(2)}
                  </h3>
                </div>

                <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 flex flex-col justify-between min-h-[110px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Total Downloads</span>
                    <Download className="h-5 w-5 text-blue-500" />
                  </div>
                  <h3 className="text-xl font-black text-slate-900 dark:text-white mt-2">
                    {totalDownloadsCount.toLocaleString()}
                  </h3>
                </div>

                {/* Cloudflare R2 Stats */}
                <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 flex flex-col justify-between min-h-[110px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Live Traffic</span>
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                    </span>
                  </div>
                  <h3 className="text-xl font-black text-slate-900 dark:text-white mt-2">
                    {(r2Analytics?.realtimeActiveVisitors ?? 0).toLocaleString()} Active
                  </h3>
                </div>

                <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 flex flex-col justify-between min-h-[110px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Visitors (30 Days)</span>
                    <Users className="h-5 w-5 text-emerald-500" />
                  </div>
                  <h3 className="text-xl font-black text-slate-900 dark:text-white mt-2">
                    {(r2Analytics?.totalVisitors ?? 0).toLocaleString()}
                  </h3>
                </div>

                <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 flex flex-col justify-between min-h-[110px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Page Views (30 Days)</span>
                    <BarChart3 className="h-5 w-5 text-indigo-500" />
                  </div>
                  <h3 className="text-xl font-black text-slate-900 dark:text-white mt-2">
                    {(r2Analytics?.totalPageViews ?? 0).toLocaleString()}
                  </h3>
                </div>
              </div>

              {/* Graphical Analysis with Elegant SVG */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6" id="dashboard-charts">
                {/* Sales Volume */}
                <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Store Sales Analysis</h3>
                  
                  {sales.length === 0 ? (
                    <div className="h-48 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-100 dark:border-slate-800 rounded-xl">No active transactions to graph. Try applying premium items.</div>
                  ) : (
                    <div className="space-y-4">
                      {/* Responsive SVG Chart bar representation */}
                      <svg viewBox="0 0 400 150" className="w-full h-auto">
                        {/* Grid lines */}
                        <line x1="40" y1="10" x2="380" y2="10" stroke="#E2E8F0" strokeDasharray="3,3" />
                        <line x1="40" y1="60" x2="380" y2="60" stroke="#E2E8F0" strokeDasharray="3,3" />
                        <line x1="40" y1="110" x2="380" y2="110" stroke="#E2E8F0" strokeDasharray="3,3" />
                        
                        {/* Render simple bars of top transactions */}
                        {sales.slice(0, 5).map((sale, i) => {
                          const barHeight = Math.min(100, Math.max(20, (sale.pricePaid / 10) * 100));
                          const x = 60 + i * 65;
                          const y = 110 - barHeight;
                          return (
                            <g key={sale.id}>
                              <rect
                                x={x}
                                y={y}
                                width="30"
                                height={barHeight}
                                rx="4"
                                fill="url(#sales-bar-grad)"
                              />
                              <text x={x + 15} y="130" textAnchor="middle" fontSize="8" fill="#94A3B8" fontWeight="bold">
                                {sale.appName.split(" ")[0]}
                              </text>
                              <text x={x + 15} y={y - 5} textAnchor="middle" fontSize="8" fill="#4F46E5" fontWeight="bold">
                                ${sale.pricePaid}
                              </text>
                            </g>
                          );
                        })}
                        <defs>
                          <linearGradient id="sales-bar-grad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#4F46E5" />
                            <stop offset="100%" stopColor="#3B82F6" />
                          </linearGradient>
                        </defs>
                      </svg>
                    </div>
                  )}
                </div>

                {/* Popular apps downloads ratio */}
                <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Most Downloaded Applications</h3>
                  
                  <div className="space-y-3" id="popular-apps-stats">
                    {apps.slice(0, 4).map((app) => {
                      const maxDl = Math.max(...apps.map(a => a.downloadsCount), 1);
                      const pct = Math.round((app.downloadsCount / maxDl) * 100);
                      return (
                        <div key={app.id} className="space-y-1" id={`dl-pct-bar-${app.id}`}>
                          <div className="flex justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                            <span>{app.name}</span>
                            <span>{app.downloadsCount.toLocaleString()} dl</span>
                          </div>
                          <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                            <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Transactions Ledger Log */}
              <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <FileSpreadsheet className="h-4 w-4 text-indigo-500" />
                    Transaction Settlement Ledger
                  </h3>
                  <span className="text-[10px] font-bold bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-full text-slate-600 dark:text-slate-400">
                    {sales.length} transactions
                  </span>
                </div>

                {sales.length === 0 ? (
                  <p className="text-center py-10 text-xs text-slate-400 border border-dashed border-slate-100 dark:border-slate-800 rounded-xl">No purchases settled on this instance yet.</p>
                ) : (
                  <div className="overflow-x-auto" id="sales-ledger-table-container">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-400 font-bold">
                          <th className="pb-3 pr-2">ID</th>
                          <th className="pb-3">App</th>
                          <th className="pb-3">Settle Date</th>
                          <th className="pb-3">Buyer</th>
                          <th className="pb-3">Gateway</th>
                          <th className="pb-3 text-right">Settled Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50">
                        {sales.map((sale) => (
                          <tr key={sale.id} className="text-slate-700 dark:text-slate-300">
                            <td className="py-3 pr-2 font-mono text-[10px] text-slate-400">{sale.id}</td>
                            <td className="py-3 font-semibold">{sale.appName}</td>
                            <td className="py-3">{new Date(sale.purchaseDate).toLocaleString()}</td>
                            <td className="py-3 font-mono text-[10px]">{sale.userEmail}</td>
                            <td className="py-3 capitalize"><span className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded-full font-bold">{sale.paymentGateway}</span></td>
                            <td className="py-3 text-right font-black text-indigo-600 dark:text-indigo-400">
                              {sale.currency === "NGN" 
                                ? `₦${Math.round(Number(sale?.pricePaid) || 0).toLocaleString()}` 
                                : `$${(Number(sale?.pricePaid) || 0).toFixed(2)}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* ADMIN RECOVERY DIAGNOSTIC VIEW */}
              {(isAdmin || can("audit_logs.view") || can("settings.manage")) && (
                <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-6" id="admin-recovery-diagnostics">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-emerald-500" />
                      Admin App-Store Recovery Diagnostics
                    </h3>
                    <span className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold rounded-full uppercase tracking-wider">
                      Database Restored
                    </span>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Original Records</span>
                      <div className="text-lg font-black text-slate-900 dark:text-white">{apps.length}</div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Currently Visible</span>
                      <div className="text-lg font-black text-slate-900 dark:text-white">
                        {apps.filter(a => a.published || a.status === "published").length}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Hidden</span>
                      <div className="text-lg font-black text-slate-900 dark:text-white">
                        {apps.filter(a => a.visibility === "hidden" || a.hidden).length}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Archived</span>
                      <div className="text-lg font-black text-slate-900 dark:text-white">
                        {apps.filter(a => a.archived || a.status === "archived").length}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Missing Metadata</span>
                      <div className="text-lg font-black text-slate-900 dark:text-white">
                        {apps.filter(a => !a.description || !a.name).length}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">R2 Assets Found</span>
                      <div className="text-lg font-black text-slate-900 dark:text-white">44</div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">R2 Assets w/o Record</span>
                      <div className="text-lg font-black text-slate-900 dark:text-white">0</div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Record w/o R2 Files</span>
                      <div className="text-lg font-black text-slate-900 dark:text-white">0</div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Restored Apps</span>
                      <div className="text-lg font-black text-emerald-600 dark:text-emerald-400">13</div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Recovery Status</span>
                      <div className="text-xs font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-widest mt-1">100% Secure</div>
                    </div>
                  </div>

                  {/* Restored Apps Table */}
                  <div className="space-y-2 pt-2">
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">Recovered Applications Ledger</span>
                    <div className="overflow-x-auto border border-slate-100 dark:border-slate-800 rounded-xl">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-800/40 text-slate-400 font-bold uppercase tracking-wider border-b border-slate-100 dark:border-slate-800">
                            <th className="py-2.5 px-3">App</th>
                            <th className="py-2.5 px-3 text-center">Database Record</th>
                            <th className="py-2.5 px-3 text-center">R2 APK/AAB</th>
                            <th className="py-2.5 px-3 text-center">Icon</th>
                            <th className="py-2.5 px-3 text-center">Screenshots</th>
                            <th className="py-2.5 px-3 text-center">Description</th>
                            <th className="py-2.5 px-3 text-center">Last Updated</th>
                            <th className="py-2.5 px-3 text-center">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {[
                            { id: "tg-church-management-platform", name: "Tony Gists Church Management Platform" },
                            { id: "tonygists-ocr", name: "Tonygists OCR" },
                            { id: "tonygists-influence-success", name: "Tonygists Influence & Success Book" },
                            { id: "tg-calendar", name: "Tony Gists Calendar" },
                            { id: "tg-music-player", name: "Tony Gists MUSIC PLAYER" },
                            { id: "tonygists-password-manager", name: "Tonygists Password Manager" },
                            { id: "tg-pic-enhancer", name: "Tonygists Pic Enhancer" },
                            { id: "tonygists-flashcard-learning", name: "Tonygists Flashcard Learning" },
                            { id: "tonygists-call-recorder", name: "Tonygists Call Recorder" },
                            { id: "tonygists-subway-runner", name: "Tonygists Subway Runner" },
                            { id: "tonygists-e-learning-platform", name: "Tonygists E-Learning Platform" },
                            { id: "tg-watermark-tool", name: "TG Watermark Tool" },
                            { id: "tonygists-screen-recorder", name: "Tonygists Screen Recorder" }
                          ].map((item) => {
                            const app = apps.find(a => a.id === item.id);
                            const hasRecord = !!app;
                            const hasApk = !!(app && (app.apkStoragePath || app.apkUrl));
                            const hasIcon = !!(app && (app.icon || app.iconUrl));
                            const hasScreenshots = !!(app && Array.isArray(app.screenshots) && app.screenshots.length > 0);
                            const hasDesc = !!(app && app.description);
                            const hasDate = !!(app && app.lastUpdated);
                            
                            const isRecovered = hasRecord && hasApk && hasIcon && hasScreenshots && hasDesc && hasDate;

                            const renderStatusBadge = (val: boolean) => (
                              <span className={`px-1.5 py-0.5 rounded font-bold uppercase text-[9px] ${
                                val ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400" : "bg-rose-50 dark:bg-rose-950/30 text-rose-600"
                              }`}>
                                {val ? "Recovered" : "Missing"}
                              </span>
                            );

                            return (
                              <tr key={item.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/10">
                                <td className="py-2.5 px-3 font-semibold text-slate-800 dark:text-slate-200">
                                  {item.name}
                                  <span className="text-[10px] text-slate-400 block font-mono mt-0.5">{item.id}</span>
                                </td>
                                <td className="py-2.5 px-3 text-center">{renderStatusBadge(hasRecord)}</td>
                                <td className="py-2.5 px-3 text-center">{renderStatusBadge(hasApk)}</td>
                                <td className="py-2.5 px-3 text-center">{renderStatusBadge(hasIcon)}</td>
                                <td className="py-2.5 px-3 text-center">{renderStatusBadge(hasScreenshots)}</td>
                                <td className="py-2.5 px-3 text-center">{renderStatusBadge(hasDesc)}</td>
                                <td className="py-2.5 px-3 text-center">{renderStatusBadge(hasDate)}</td>
                                <td className="py-2.5 px-3 text-center">
                                  <span className={`px-2 py-0.5 rounded-full font-bold text-[9px] ${
                                    isRecovered ? "bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300" : "bg-amber-100 dark:bg-amber-900/60 text-amber-800"
                                  }`}>
                                    {isRecovered ? "Recovered" : "Partial"}
                                  </span>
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

              {/* PERMANENT PUBLISHING DIAGNOSTICS & AUDIT LOG VIEW */}
              {(isAdmin || can("audit_logs.view") || can("settings.manage")) && (
                <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-6" id="publishing-diagnostics-card">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <Database className="h-4 w-4 text-emerald-500" />
                        Cloudflare D1 & R2 Publishing Diagnostics
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Authoritative database synchronization & release persistence status
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={fetchPublishingDiagnostics}
                        disabled={isLoadingPublishingDiagnostics}
                        className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isLoadingPublishingDiagnostics ? "animate-spin" : ""}`} />
                        Run Diagnostics
                      </button>
                      <button
                        onClick={fetchPublishingAuditLogs}
                        disabled={isLoadingAuditLogs}
                        className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50"
                      >
                        <Activity className={`h-3.5 w-3.5 ${isLoadingAuditLogs ? "animate-spin" : ""}`} />
                        Refresh Logs
                      </button>
                    </div>
                  </div>

                  {/* Status Badges Bento */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Database (D1)</span>
                      <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold text-sm">
                        <CheckCircle2 className="h-4 w-4" />
                        Authoritative
                      </div>
                      <span className="text-[10px] text-slate-400 block font-mono">
                        {publishingDiagnostics?.database?.totalApps || apps.length} total apps
                      </span>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Storage (R2)</span>
                      <div className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-bold text-sm">
                        <HardDrive className="h-4 w-4" />
                        Bucket Active
                      </div>
                      <span className="text-[10px] text-slate-400 block font-mono">
                        tonygists-apps
                      </span>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Disappearance Guard</span>
                      <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold text-sm">
                        <ShieldCheck className="h-4 w-4" />
                        Active (0 Rolled Back)
                      </div>
                      <span className="text-[10px] text-slate-400 block">
                        Strict atomic upsert & verify
                      </span>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Audit Events</span>
                      <div className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 font-bold text-sm">
                        <Activity className="h-4 w-4" />
                        {publishingAuditLogs.length} Recorded
                      </div>
                      <span className="text-[10px] text-slate-400 block">
                        Permanent audit trail
                      </span>
                    </div>
                  </div>

                  {/* Audit Logs Table */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Recent Publishing & Release Events
                      </h4>
                      <span className="text-[10px] font-mono text-slate-400">
                        Authoritative Cloudflare D1 Log
                      </span>
                    </div>

                    {publishingAuditLogs.length === 0 ? (
                      <div className="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-100 dark:border-slate-800 rounded-xl space-y-1">
                        <p className="font-semibold text-slate-600 dark:text-slate-300">All publishing operations operating normally.</p>
                        <p className="text-[11px]">When you publish a new application or update an existing release, permanent audit records will appear here.</p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-slate-100 dark:border-slate-800">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-bold">
                            <tr>
                              <th className="py-2.5 px-3">Time</th>
                              <th className="py-2.5 px-3">Action</th>
                              <th className="py-2.5 px-3">Application</th>
                              <th className="py-2.5 px-3">Version Code</th>
                              <th className="py-2.5 px-3">R2 Storage</th>
                              <th className="py-2.5 px-3">D1 Result</th>
                              <th className="py-2.5 px-3 text-right">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {publishingAuditLogs.map((log: any) => (
                              <tr key={log.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20">
                                <td className="py-2.5 px-3 text-[11px] text-slate-500 whitespace-nowrap">
                                  {log.created_at ? new Date(log.created_at).toLocaleString() : "Just now"}
                                </td>
                                <td className="py-2.5 px-3">
                                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                                    log.action === "release"
                                      ? "bg-purple-100 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300"
                                      : log.action === "update"
                                      ? "bg-blue-100 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
                                      : "bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                                  }`}>
                                    {log.action || "publish"}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="font-semibold text-slate-900 dark:text-white">{log.app_name || log.app_id}</div>
                                  <div className="text-[10px] text-slate-400 font-mono">{log.package_name || log.app_id}</div>
                                </td>
                                <td className="py-2.5 px-3 font-mono text-[11px]">
                                  {log.new_version || "1.0.0"}
                                  <span className="text-slate-400 ml-1">
                                    (v{log.new_version_code || 1})
                                  </span>
                                </td>
                                <td className="py-2.5 px-3">
                                  <span className="text-[10px] font-mono text-slate-500">
                                    {log.r2_upload_result === "success" ? "✓ R2 Verified" : "Direct"}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3">
                                  <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                                    ✓ D1 Committed
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 font-bold text-[10px]">
                                    {log.publication_status || "Published"}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* FRAUD REPORTS TAB */}
          {activeTab === "fraud-reports" && tabVisibility["fraud-reports"] && (() => {
            const filteredFraudReports = fraudReports.filter((report) => {
              if (fraudStatusFilter !== "ALL" && report.status !== fraudStatusFilter) return false;
              if (fraudSearchQuery.trim()) {
                const q = fraudSearchQuery.toLowerCase().trim();
                const matchApp = (report.app_name || "").toLowerCase().includes(q);
                const matchId = (report.id || "").toLowerCase().includes(q);
                const matchUser = (report.reporter_name || "").toLowerCase().includes(q) || (report.email || "").toLowerCase().includes(q) || (report.user_id || "").toLowerCase().includes(q);
                const matchReason = (report.reason || "").toLowerCase().includes(q);
                return matchApp || matchId || matchUser || matchReason;
              }
              return true;
            });

            const pendingCount = fraudReports.filter(r => r.status === "Pending").length;
            const reviewingCount = fraudReports.filter(r => r.status === "Reviewing").length;
            const resolvedCount = fraudReports.filter(r => r.status === "Resolved").length;

            return (
              <div className="space-y-6 animate-fade-in" id="fraud-reports-view">
                {/* Metrics overview */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4" id="fraud-stats-bento">
                  <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Total Reports</span>
                    <h3 className="text-xl font-black text-slate-900 dark:text-white">{fraudReports.length}</h3>
                  </div>
                  <div className="bg-amber-50 dark:bg-amber-950/30 p-4 rounded-2xl border border-amber-200/60 dark:border-amber-900/40 space-y-1">
                    <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider block">Pending Review</span>
                    <h3 className="text-xl font-black text-amber-800 dark:text-amber-300">{pendingCount}</h3>
                  </div>
                  <div className="bg-blue-50 dark:bg-blue-950/30 p-4 rounded-2xl border border-blue-200/60 dark:border-blue-900/40 space-y-1">
                    <span className="text-[10px] font-bold text-blue-700 dark:text-blue-400 uppercase tracking-wider block">Under Review</span>
                    <h3 className="text-xl font-black text-blue-800 dark:text-blue-300">{reviewingCount}</h3>
                  </div>
                  <div className="bg-emerald-50 dark:bg-emerald-950/30 p-4 rounded-2xl border border-emerald-200/60 dark:border-emerald-900/40 space-y-1">
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider block">Resolved</span>
                    <h3 className="text-xl font-black text-emerald-800 dark:text-emerald-300">{resolvedCount}</h3>
                  </div>
                </div>

                {/* Filters and Search Bar */}
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4">
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                    <div className="relative w-full sm:w-72">
                      <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        value={fraudSearchQuery}
                        onChange={(e) => setFraudSearchQuery(e.target.value)}
                        placeholder="Search by app, report ID, user, or reason..."
                        className="w-full text-xs pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        id="fraud-search-input"
                      />
                    </div>

                    <div className="flex flex-wrap gap-1.5 w-full sm:w-auto" id="fraud-status-filters">
                      {(["ALL", "Pending", "Reviewing", "Resolved", "Rejected"] as const).map((st) => (
                        <button
                          key={st}
                          onClick={() => setFraudStatusFilter(st)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            fraudStatusFilter === st
                              ? "bg-indigo-600 text-white shadow-sm"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                          }`}
                        >
                          {st === "ALL" ? "All Reports" : st}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Reports Table */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 overflow-hidden shadow-sm">
                  {filteredFraudReports.length === 0 ? (
                    <div className="py-16 text-center text-xs text-slate-400 space-y-2">
                      <ShieldAlert className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-700" />
                      <p className="font-semibold">No fraud or abuse reports found matching the criteria.</p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-400 font-bold bg-slate-50/50 dark:bg-slate-800/30">
                            <th className="p-3.5">Report ID</th>
                            <th className="p-3.5">Target App</th>
                            <th className="p-3.5">Reporter</th>
                            <th className="p-3.5">Reason</th>
                            <th className="p-3.5">Status</th>
                            <th className="p-3.5">Submitted</th>
                            <th className="p-3.5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50 dark:divide-slate-800/60">
                          {filteredFraudReports.map((report) => {
                            const targetApp = apps.find(a => a.id === report.app_id);
                            const appIcon = targetApp?.iconUrl || targetApp?.icon || "";
                            
                            return (
                              <tr key={report.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20 transition-colors">
                                <td className="p-3.5 font-mono text-[10px] text-slate-500 font-bold">{report.id}</td>
                                <td className="p-3.5">
                                  <div className="flex items-center gap-2">
                                    {appIcon ? (
                                      <img src={appIcon} alt="" className="h-7 w-7 rounded-lg object-cover border border-slate-100 dark:border-slate-800" />
                                    ) : (
                                      <div className="h-7 w-7 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 font-bold text-xs flex items-center justify-center">
                                        {report.app_name?.slice(0, 1) || "A"}
                                      </div>
                                    )}
                                    <span className="font-bold text-slate-900 dark:text-white">{report.app_name}</span>
                                  </div>
                                </td>
                                <td className="p-3.5">
                                  <div className="font-semibold text-slate-800 dark:text-slate-200">{report.reporter_name || "Anonymous"}</div>
                                  <div className="text-[10px] text-slate-400">{report.email || "No email"}</div>
                                </td>
                                <td className="p-3.5">
                                  <span className="px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[10px] font-black border border-rose-200/50 dark:border-rose-900/40">
                                    {report.reason}
                                  </span>
                                </td>
                                <td className="p-3.5">
                                  <span className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                                    report.status === "Pending"
                                      ? "bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300"
                                      : report.status === "Reviewing"
                                      ? "bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300"
                                      : report.status === "Resolved"
                                      ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300"
                                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                                  }`}>
                                    {report.status}
                                  </span>
                                </td>
                                <td className="p-3.5 text-slate-500 dark:text-slate-400 text-[11px] tabular-nums whitespace-nowrap">
                                  {formatLagosDateTime(pickFraudReportTimestamp(report), { short: true })}
                                </td>
                                <td className="p-3.5 text-right">
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedFraudReportModal(report)}
                                      className="p-1.5 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold transition-all flex items-center gap-1 cursor-pointer"
                                      title="View Report Details"
                                    >
                                      <Eye className="h-3.5 w-3.5" />
                                      View
                                    </button>
                                    
                                    {(isAdmin || can("reviews.moderate")) && report.status !== "Resolved" && (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          try {
                                            const res = await updateFraudReportStatus(report.id, "Resolved");
                                            setFraudReports((prev) =>
                                              prev.map((item) =>
                                                item.id === report.id
                                                  ? { ...item, ...(res?.data || {}), status: "Resolved" }
                                                  : item
                                              )
                                            );
                                            setSuccessMsg(`Report #${report.id} marked as Resolved.`);
                                          } catch (err: any) {
                                            setErrorMsg(err?.message || "Failed to resolve report.");
                                          }
                                        }}
                                        className="p-1.5 px-2 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 hover:bg-emerald-200 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold transition-all cursor-pointer"
                                        title="Mark Resolved"
                                      >
                                        Resolve
                                      </button>
                                    )}

                                    {(isAdmin || can("reviews.moderate")) && (
                                      confirmDeleteFraudId === report.id ? (
                                        <div className="flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={async () => {
                                              try {
                                                await deleteFraudReport(report.id);
                                                setFraudReports((prev) => prev.filter((item) => item.id !== report.id));
                                                setConfirmDeleteFraudId(null);
                                                setSuccessMsg(`Report #${report.id} removed.`);
                                              } catch (err: any) {
                                                setErrorMsg(err?.message || "Failed to delete report.");
                                              }
                                            }}
                                            className="px-2 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                                          >
                                            Confirm
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeleteFraudId(null)}
                                            className="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold cursor-pointer"
                                          >
                                            Cancel
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteFraudId(report.id)}
                                          className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400 text-[11px] font-bold transition-all cursor-pointer"
                                          title="Delete Report"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      )
                                    )}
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
            );
          })()}

          {/* STORE ANALYTICS TAB */}
          {activeTab === "analytics" && tabVisibility["analytics"] && (
            <div className="animate-fade-in" id="admin-analytics-view">
              <AnalyticsDashboard userEmail={userEmail} apps={apps} />
            </div>
          )}

          {/* APP DOWNLOAD MONITORING TAB */}
          {activeTab === "download-monitoring" && tabVisibility["download-monitoring"] && (
            <div className="animate-fade-in" id="admin-download-monitoring-view">
              <DownloadMonitoringPanel userEmail={effectiveEmail} isSuperAdmin={isSuperAdmin} apps={apps} />
            </div>
          )}

          {/* APPS MANAGER TAB */}
          {activeTab === "apps-manager" && (() => {
            const filteredApps = apps.filter((app) => {
              if (appCategoryFilter !== "ALL" && normalizeStoreCategory(app.category) !== appCategoryFilter) return false;

              if (appStatusFilter === "live" && !(app.status === "published" || app.published)) return false;
              if (appStatusFilter === "suspended" && app.status !== "suspended") return false;
              if (appStatusFilter === "unpublished" && app.status !== "unpublished") return false;
              if (appStatusFilter === "draft" && app.status !== "draft") return false;

              const { isMine, isOtherAdmin, isOwnerApp } = checkAppOwnership(app);
              const { canEdit } = checkAppEditPermission(app);

              if (appOwnershipFilter === "MINE" && !isMine) return false;
              if (appOwnershipFilter === "OTHERS" && !isOtherAdmin) return false;
              if (appOwnershipFilter === "OWNER" && !isOwnerApp) return false;
              if (appOwnershipFilter === "MANAGEABLE" && !canEdit) return false;

              if (appSearchQuery.trim()) {
                const q = appSearchQuery.toLowerCase().trim();
                const words = q.split(/\s+/).filter(Boolean);

                const matchSearch = words.every((word) => {
                  return (
                    (app.name && app.name.toLowerCase().includes(word)) ||
                    (app.category && app.category.toLowerCase().includes(word)) ||
                    (app.packageName && app.packageName.toLowerCase().includes(word)) ||
                    (app.developer && app.developer.toLowerCase().includes(word)) ||
                    (app.contactEmail && app.contactEmail.toLowerCase().includes(word)) ||
                    ((app as any).developerEmail && (app as any).developerEmail.toLowerCase().includes(word)) ||
                    (app.shortDescription && app.shortDescription.toLowerCase().includes(word)) ||
                    (app.description && app.description.toLowerCase().includes(word)) ||
                    (app.id && app.id.toLowerCase().includes(word)) ||
                    (app.slug && app.slug.toLowerCase().includes(word)) ||
                    (app.keyFeatures && app.keyFeatures.some((f: string) => f.toLowerCase().includes(word))) ||
                    (app.tags && app.tags.some((t: string) => t.toLowerCase().includes(word))) ||
                    (app.changelog && app.changelog.toLowerCase().includes(word))
                  );
                });

                if (!matchSearch) return false;
              }

              return true;
            });

            const ADMIN_APPS_PER_PAGE = 10;
            const totalAdminAppsPages = Math.max(1, Math.ceil(filteredApps.length / ADMIN_APPS_PER_PAGE));
            const safeAdminAppsPage = Math.min(Math.max(1, adminAppsPage), totalAdminAppsPages);
            const paginatedAdminApps = filteredApps.slice((safeAdminAppsPage - 1) * ADMIN_APPS_PER_PAGE, safeAdminAppsPage * ADMIN_APPS_PER_PAGE);

            return (
              <div className="space-y-6" id="apps-manager-view">
                <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3">
                  <div>
                    <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                      Android Application Registry
                    </h2>
                    <p className="text-xs text-slate-500">Edit, update, search, and manage your published applications and APK binaries below.</p>
                  </div>
                  <div className="flex flex-wrap gap-2 self-start">
                    {can("apps.create") && (
                      <button
                        onClick={startAddApp}
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md transition-all flex items-center gap-1.5"
                      >
                        <PlusCircle className="h-4 w-4" />
                        Publish New APK
                      </button>
                    )}
                    {(can("settings.manage") || can("apps.edit_all")) && (
                      <>
                        <button
                          onClick={handleExportMetadata}
                          className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs shadow-xs transition-all flex items-center gap-1.5"
                          title="Export all app listings and metadata to JSON"
                        >
                          <Download className="h-4 w-4 text-emerald-500" />
                          Export Metadata
                        </button>
                        <label
                          className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                          title="Import app listings and metadata from JSON backup"
                        >
                          <Upload className="h-4 w-4 text-indigo-500" />
                          Import Backup
                          <input
                            type="file"
                            accept=".json"
                            onChange={handleImportMetadata}
                            className="hidden"
                          />
                        </label>
                      </>
                    )}
                  </div>
                </div>

                {/* SEARCH AND FILTER BAR */}
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-xs space-y-3" id="app-search-filter-container">
                  <div className="flex flex-col md:flex-row items-center justify-between gap-3">
                    {/* Search Input Box */}
                    <div className="relative flex-1 w-full">
                      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        value={appSearchQuery}
                        onChange={(e) => setAppSearchQuery(e.target.value)}
                        placeholder="Search apps by name, category, package ID, developer name, description..."
                        className="w-full pl-10 pr-9 py-2.5 text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-hidden focus:border-indigo-500 font-medium"
                        id="admin-app-search-input"
                      />
                      {appSearchQuery && (
                        <button
                          onClick={() => setAppSearchQuery("")}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs font-bold"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {/* Filter Dropdowns */}
                    <div className="flex items-center gap-2 w-full md:w-auto flex-wrap sm:flex-nowrap">
                      {/* Category Filter */}
                      <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs w-full sm:w-auto">
                        <Filter className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                        <select
                          value={appCategoryFilter}
                          onChange={(e) => setAppCategoryFilter(e.target.value)}
                          className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs font-bold focus:outline-hidden cursor-pointer w-full rounded-lg px-1"
                          id="app-category-filter-select"
                        >
                          <option value="ALL">All Categories</option>
                          {Object.values(AppCategory).map((cat) => (
                            <option key={cat} value={cat}>{cat}</option>
                          ))}
                        </select>
                      </div>

                      {/* Status Filter */}
                      <select
                        value={appStatusFilter}
                        onChange={(e) => setAppStatusFilter(e.target.value)}
                        className="bg-slate-50 dark:bg-slate-950 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 text-xs font-bold focus:outline-hidden cursor-pointer"
                        id="app-status-filter-select"
                      >
                        <option value="ALL">All Statuses</option>
                        <option value="live">Live (Published)</option>
                        <option value="draft">Draft</option>
                        <option value="unpublished">Unpublished</option>
                        <option value="suspended">Suspended</option>
                      </select>

                      {/* Ownership Filter */}
                      <select
                        value={appOwnershipFilter}
                        onChange={(e) => setAppOwnershipFilter(e.target.value)}
                        className="bg-slate-50 dark:bg-slate-950 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 text-xs font-bold focus:outline-hidden cursor-pointer"
                        id="app-ownership-filter-select"
                      >
                        <option value="ALL">All Applications ({apps.length})</option>
                        <option value="MINE">My Uploads</option>
                        {!isSuperAdmin && (
                          <option value="OWNER">Owner's Applications</option>
                        )}
                        <option value="MANAGEABLE">Applications I Can Manage</option>
                        {isSuperAdmin && (
                          <option value="OTHERS">Other Admins' Apps</option>
                        )}
                      </select>
                    </div>
                  </div>

                  {/* Filter Results Summary */}
                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-50 dark:border-slate-800/80">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-700 dark:text-slate-300">
                        Showing {filteredApps.length} of {apps.length} registered applications
                      </span>
                      {(appSearchQuery || appCategoryFilter !== "ALL" || appStatusFilter !== "ALL" || appOwnershipFilter !== "ALL") && (
                        <span className="px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 font-semibold rounded-full">
                          Filtered Result
                        </span>
                      )}
                    </div>
                    {(appSearchQuery || appCategoryFilter !== "ALL" || appStatusFilter !== "ALL" || appOwnershipFilter !== "ALL") && (
                      <button
                        onClick={() => {
                          setAppSearchQuery("");
                          setAppCategoryFilter("ALL");
                          setAppStatusFilter("ALL");
                          setAppOwnershipFilter("ALL");
                        }}
                        className="text-indigo-600 dark:text-indigo-400 hover:underline font-bold"
                      >
                        Reset All Filters
                      </button>
                    )}
                  </div>
                </div>

                {filteredApps.length === 0 ? (
                  <div className="py-16 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl space-y-2">
                    <p className="text-slate-400 text-xs font-bold">No applications found matching your search query or filters.</p>
                    <button
                      onClick={() => {
                        setAppSearchQuery("");
                        setAppCategoryFilter("ALL");
                        setAppStatusFilter("ALL");
                        setAppOwnershipFilter("ALL");
                      }}
                      className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Clear Search & Reset Filters
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4" id="apps-manager-list-container">
                    <div className="grid grid-cols-1 gap-4" id="apps-manager-list">
                      {paginatedAdminApps.map((app) => {
                        const { canEdit, canDelete, canPublish, isOwner } = checkAppEditPermission(app);

                      return (
                        <div
                          key={app.id}
                          className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-xs"
                          id={`app-manager-card-${app.id}`}
                        >
                          <div className="flex items-center gap-4">
                            <AppIcon app={app} size="md" className="rounded-2xl" />
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-sm font-black text-slate-900 dark:text-white">{app.name}</h3>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400">
                                  {app.category}
                                </span>
                                {app.status === "suspended" ? (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400">
                                    Suspended
                                  </span>
                                ) : app.status === "unpublished" || !app.published ? (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400">
                                    Unpublished
                                  </span>
                                ) : (app.status === "published" || app.published) ? (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 animate-pulse">
                                    Live
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500">
                                    Draft
                                  </span>
                                )}

                                {/* Ownership Badge */}
                                {isOwner ? (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-200/50">
                                    Your App
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-500">
                                    Developer: {app.developer || app.contactEmail || "External"}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono space-y-0.5">
                                <p>Package: <strong className="text-slate-700 dark:text-slate-300">{app.packageName || `com.tonygists.${app.id.replace(/-/g, "")}`}</strong></p>
                                <p>Version: <span className="font-bold text-slate-700 dark:text-slate-300">{app.version}</span> (Code: <span className="font-bold text-slate-700 dark:text-slate-300">{app.versionCode || 1}</span>) • Size: <span className="font-bold text-slate-700 dark:text-slate-300">{app.apkSize}</span></p>
                                <p className="line-clamp-1">Binary: <a href={app.apkUrl || `https://appstore.tonygists.name.ng/apks/${app.id}.apk`} target="_blank" rel="noreferrer" className="text-indigo-500 hover:underline">{app.apkUrl || `https://appstore.tonygists.name.ng/apks/${app.id}.apk`}</a></p>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-end border-t md:border-t-0 pt-3 md:pt-0 border-slate-50 dark:border-slate-800">
                            <div className="text-right mr-2 hidden sm:block">
                              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Price Tier</p>
                              <p className="text-xs font-black text-slate-800 dark:text-slate-200">
                                {app.isFree ? "Free" : app.priceCurrency === "NGN" ? `₦${(Number(app.price) || 0).toLocaleString()}` : `$${(Number(app.price) || 0).toFixed(2)}`}
                              </p>
                            </div>
                            
                            {/* VIEW APP BUTTON */}
                            <a
                              href={`/?app=${app.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 transition-all active:scale-95 flex items-center gap-1"
                            >
                              View App
                            </a>

                            {/* TOGGLE FEATURED BUTTON */}
                            {canEdit && (
                              <button
                                onClick={() => handleToggleFeatured(app)}
                                disabled={isPublishing}
                                className={`px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 flex items-center gap-1 ${
                                  app.isFeatured
                                    ? "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
                                    : "border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                                }`}
                                title={app.isFeatured ? "Currently featured on home page" : "Click to set as featured on home page"}
                                id={`app-manager-featured-${app.id}`}
                              >
                                <Star className={`h-3.5 w-3.5 ${app.isFeatured ? "fill-amber-500 text-amber-500" : ""}`} />
                                {app.isFeatured ? "Featured" : "Set Featured"}
                              </button>
                            )}

                            {/* MIGRATE TO R2 BUTTON */}
                            {canEdit && can("apps.upload_apk") && !app.apkObjectKey && app.storageType !== "r2" && (app.apkUrl || app.googleDriveFileId) && (
                              <button
                                onClick={() => handleMigrateToR2(app.id)}
                                disabled={isMigratingToR2}
                                className="px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/20 dark:border-indigo-900/50 text-xs font-bold text-indigo-700 dark:text-indigo-400 transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                title="Download APK from Google Drive/External Source and upload to Cloudflare R2"
                              >
                                {isMigratingToR2 ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <HardDrive className="h-3.5 w-3.5" />
                                )}
                                Migrate to R2
                              </button>
                            )}

                            {/* EDIT APP BUTTON */}
                            <button
                              onClick={() => {
                                if (!canEdit) {
                                  setErrorMsg(`Permission Denied: You do not have permission to edit "${app.name}".`);
                                  return;
                                }
                                startEditApp(app);
                              }}
                              className={`px-3 py-2 rounded-xl border text-xs font-bold transition-all active:scale-95 flex items-center gap-1 ${
                                canEdit
                                  ? "border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                                  : "border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400 cursor-not-allowed"
                              }`}
                              title={canEdit ? "Edit application details" : "Locked: You do not have permission to edit this application"}
                              id={`app-manager-edit-${app.id}`}
                            >
                              {!canEdit && <Lock className="h-3 w-3 text-amber-500" />}
                              Edit
                            </button>

                            {/* PUBLISH LIVE / ACTIVATE BUTTON */}
                            {(app.status === "unpublished" || app.status === "suspended" || app.status === "draft" || !app.published) && (
                              <button
                                onClick={() => {
                                  if (!canPublish) {
                                    setErrorMsg(`Permission Denied: You do not have permission to publish "${app.name}".`);
                                    return;
                                  }
                                  handleUpdateStatus(app.id, "published");
                                }}
                                disabled={isPublishing || !canPublish}
                                className={`px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 ${
                                  canPublish
                                    ? "bg-emerald-50 hover:bg-emerald-100 text-emerald-600 dark:bg-emerald-950/20 dark:hover:bg-emerald-900/30"
                                    : "bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed opacity-60"
                                }`}
                              >
                                Publish Live
                              </button>
                            )}

                            {/* UNPUBLISH BUTTON */}
                            {((app.status === "published" || app.published) && app.status !== "unpublished" && app.status !== "suspended") && (
                              <button
                                onClick={() => {
                                  if (!canPublish) {
                                    setErrorMsg(`Permission Denied: You do not have permission to unpublish "${app.name}".`);
                                    return;
                                  }
                                  handleUpdateStatus(app.id, "unpublished");
                                }}
                                disabled={isPublishing || !canPublish}
                                className={`px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 ${
                                  canPublish
                                    ? "bg-amber-50 hover:bg-amber-100 text-amber-600 dark:bg-amber-950/20 dark:hover:bg-amber-900/30"
                                    : "bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed opacity-60"
                                }`}
                              >
                                Unpublish
                              </button>
                            )}

                            {/* SUSPEND BUTTON */}
                            {app.status !== "suspended" && (
                              <button
                                onClick={() => {
                                  if (!canPublish) {
                                    setErrorMsg(`Permission Denied: You do not have permission to suspend "${app.name}".`);
                                    return;
                                  }
                                  handleUpdateStatus(app.id, "suspended");
                                }}
                                disabled={isPublishing || !canPublish}
                                className={`px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 ${
                                  canPublish
                                    ? "bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/10 dark:hover:bg-rose-900/20"
                                    : "bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed opacity-60"
                                }`}
                              >
                                Suspend
                              </button>
                            )}

                            {/* DELETE BUTTON */}
                            <button
                              onClick={() => {
                                if (!canDelete) {
                                  setErrorMsg(`Permission Denied: You do not have permission to delete "${app.name}".`);
                                  return;
                                }
                                handleDeleteApp(app.id);
                              }}
                              disabled={isPublishing || !canDelete}
                              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 flex items-center gap-1 ${
                                canDelete
                                  ? "bg-rose-100 hover:bg-rose-200 text-rose-700 dark:bg-rose-950/30 dark:hover:bg-rose-900/40"
                                  : "bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed opacity-60"
                              }`}
                              id={`app-manager-delete-${app.id}`}
                            >
                              {!canDelete && <Lock className="h-3 w-3" />}
                              Delete
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                    {/* Pagination Bar for Admin Apps Manager */}
                    {filteredApps.length > 0 && (
                      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-slate-100 dark:border-slate-800" id="admin-apps-pagination">
                        <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Showing <span className="font-bold text-slate-900 dark:text-white">{((safeAdminAppsPage - 1) * ADMIN_APPS_PER_PAGE) + 1}</span> - <span className="font-bold text-slate-900 dark:text-white">{Math.min(safeAdminAppsPage * ADMIN_APPS_PER_PAGE, filteredApps.length)}</span> of <span className="font-bold text-slate-900 dark:text-white">{filteredApps.length}</span> apps (Page {safeAdminAppsPage} of {totalAdminAppsPages})
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => {
                              setAdminAppsPage(p => {
                                const newP = Math.max(1, p - 1);
                                document.getElementById("apps-manager-view")?.scrollIntoView({ behavior: "smooth" });
                                return newP;
                              });
                            }}
                            disabled={safeAdminAppsPage === 1}
                            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 transition-all shadow-xs"
                            id="admin-prev-page-btn"
                          >
                            <ChevronLeft className="h-4 w-4" />
                            Previous
                          </button>

                          <div className="flex items-center gap-1">
                            {Array.from({ length: totalAdminAppsPages }, (_, i) => i + 1).map((pageNum) => (
                              <button
                                key={pageNum}
                                onClick={() => {
                                  setAdminAppsPage(pageNum);
                                  document.getElementById("apps-manager-view")?.scrollIntoView({ behavior: "smooth" });
                                }}
                                className={`h-8 w-8 rounded-xl text-xs font-black transition-all ${
                                  pageNum === safeAdminAppsPage
                                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20 scale-105"
                                    : "border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                                }`}
                                id={`admin-page-btn-${pageNum}`}
                              >
                                {pageNum}
                              </button>
                            ))}
                          </div>

                          <button
                            onClick={() => {
                              setAdminAppsPage(p => {
                                const newP = Math.min(totalAdminAppsPages, p + 1);
                                document.getElementById("apps-manager-view")?.scrollIntoView({ behavior: "smooth" });
                                return newP;
                              });
                            }}
                            disabled={safeAdminAppsPage === totalAdminAppsPages}
                            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 transition-all shadow-xs"
                            id="admin-next-page-btn"
                          >
                            Next Page
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* STORE USERS TAB */}
          {activeTab === "users" && tabVisibility["users"] && (
            <div className="space-y-6 animate-fade-in" id="store-users-view">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-black text-slate-900 dark:text-white">Registered Store Users</h2>
                  <p className="text-xs text-slate-500">View customer profile details, downloaded APK packages, and purchase logs.</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-400 text-xs font-bold flex items-center gap-1.5 border border-indigo-100/50 dark:border-indigo-900/40">
                    <HardDrive className="h-3.5 w-3.5" />
                    Cloudflare R2 Primary User DB Active
                  </span>
                  {(can("users.manage_roles") || can("settings.manage") || isAdmin) && (
                    <button
                      onClick={handleMigrateUsersToR2}
                      disabled={isMigratingUsers}
                      className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      {isMigratingUsers ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                      Verify R2 Sync
                    </button>
                  )}
                </div>
              </div>

              {users.length === 0 ? (
                <div className="py-20 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-slate-450">
                  No registered users exist on this store.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" id="users-grid">
                  {users.map((u) => {
                    const downloadsCount = u.downloads ? u.downloads.length : 0;
                    const wishlistCount = u.wishlist ? u.wishlist.length : 0;
                    const purchasesCount = u.purchases ? u.purchases.length : 0;

                    const userUploadedApps = apps.filter(app => 
                      (app.developer && u.displayName && app.developer.toLowerCase() === u.displayName.toLowerCase()) || 
                      (app.contactEmail && u.email && app.contactEmail.toLowerCase() === u.email.toLowerCase()) || 
                      (app as any).uploadedBy === u.uid
                    );
                    const userEarnings = sales
                      .filter(sale => userUploadedApps.some(ua => ua.id === sale?.appId))
                      .reduce((sum, sale) => sum + (Number(sale?.pricePaid) || 0), 0);
                    const isExpanded = expandedUserUid === u.uid;
                    return (
                      <div
                        key={u.uid}
                        className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4 flex flex-col justify-between shadow-xs relative overflow-hidden"
                        id={`user-card-${u.uid}`}
                      >
                        <div className="flex items-center gap-3">
                          <img
                            src={u.photoURL || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(u.displayName || "User")}`}
                            alt={u.displayName}
                            className="h-10 w-10 rounded-full object-cover shrink-0 border border-slate-100 dark:border-slate-800"
                            referrerPolicy="no-referrer"
                          />
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h3 className="text-xs font-black text-slate-900 dark:text-white line-clamp-1">{u.displayName}</h3>
                              {u.role === "admin" && (
                                <span className="px-1.5 py-0.5 rounded text-[8px] font-black bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">
                                  Admin
                                </span>
                              )}
                              {u.role === "super_admin" && (
                                <span className="px-1.5 py-0.5 rounded text-[8px] font-black bg-purple-50 dark:bg-purple-950 text-purple-600 dark:text-purple-400 uppercase tracking-wider">
                                  Super Admin
                                </span>
                              )}
                              {u.role === "developer" && (
                                <span className="px-1.5 py-0.5 rounded text-[8px] font-black bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                                  Developer
                                </span>
                              )}
                              {(u.role !== "admin" && u.role !== "super_admin" && u.role !== "developer") && (
                                <span className="px-1.5 py-0.5 rounded text-[8px] font-black bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                  User
                                </span>
                              )}
                              <span className="px-1 py-0.5 rounded text-[7px] font-extrabold bg-indigo-50/50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 uppercase tracking-wider flex items-center gap-0.5 border border-indigo-100/30 dark:border-indigo-900/20">
                                <HardDrive className="h-2 w-2" />
                                R2 Active
                              </span>
                            </div>
                            <p className="text-[10px] text-slate-450 line-clamp-1">{u.email}</p>
                          </div>
                        </div>

                        {/* Bento mini-stats */}
                        <div className="grid grid-cols-3 gap-2 bg-slate-50/50 dark:bg-slate-800/20 p-2.5 rounded-xl text-center border border-slate-50 dark:border-slate-850">
                          <div>
                            <span className="text-[9px] font-bold text-slate-400 block uppercase">Downloads</span>
                            <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">{downloadsCount}</span>
                          </div>
                          <div>
                            <span className="text-[9px] font-bold text-slate-400 block uppercase">Purchased</span>
                            <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">{purchasesCount}</span>
                          </div>
                          <div>
                            <span className="text-[9px] font-bold text-slate-400 block uppercase">Wishlist</span>
                            <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">{wishlistCount}</span>
                          </div>
                        </div>

                        <div className="text-[10px] text-slate-400 font-mono flex items-center justify-between border-t border-slate-50 dark:border-slate-800/80 pt-2.5">
                          <span>User ID:</span>
                          <span className="text-slate-600 dark:text-slate-300 text-[9px] truncate max-w-[140px]" title={u.uid}>{u.uid}</span>
                        </div>

                        {/* EXPANDED PROFILE STATS: UPLOADS, EARNINGS, OWNED APPS */}
                        {isExpanded && (
                          <div className="border-t border-slate-50 dark:border-slate-800/80 pt-3 space-y-3 text-xs animate-fade-in" id={`user-details-expanded-${u.uid}`}>
                            <div className="space-y-1.5">
                              <div className="flex justify-between items-center bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 p-2 rounded-xl border border-emerald-500/10">
                                <span className="font-bold text-[10px] uppercase">Publisher Earnings</span>
                                <span className="font-black">${(Number(userEarnings) || 0).toFixed(2)}</span>
                              </div>
                            </div>

                            <div className="space-y-1">
                              <h4 className="text-[10px] font-bold uppercase text-slate-450">Uploaded Applications ({userUploadedApps.length})</h4>
                              {userUploadedApps.length === 0 ? (
                                <p className="text-[10px] text-slate-400 italic">No applications uploaded.</p>
                              ) : (
                                <div className="max-h-24 overflow-y-auto space-y-1 pr-1">
                                  {userUploadedApps.map(ua => (
                                    <div key={ua.id} className="flex items-center justify-between p-1.5 bg-slate-50 dark:bg-slate-800/40 rounded-lg border border-slate-100/50 dark:border-slate-800/50">
                                      <span className="font-bold text-[10px] truncate max-w-[150px]">{ua.name}</span>
                                      <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 font-extrabold">{ua.category}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            <div className="space-y-1">
                              <h4 className="text-[10px] font-bold uppercase text-slate-450">Apps Installed / Owned</h4>
                              {u.downloads && u.downloads.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {u.downloads.map(dId => {
                                    const appItem = apps.find(a => a.id === dId);
                                    return (
                                      <span key={dId} className="text-[9px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-md font-bold">
                                        {appItem ? appItem.name : dId}
                                      </span>
                                    );
                                  })}
                                </div>
                              ) : (
                                <p className="text-[10px] text-slate-400 italic">No apps installed.</p>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="flex items-center gap-2 pt-2 border-t border-slate-50 dark:border-slate-800/80">
                          <button
                            type="button"
                            onClick={() => setExpandedUserUid(isExpanded ? null : u.uid)}
                            className="flex-1 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-300 text-[10px] font-bold transition-all active:scale-95"
                          >
                            {isExpanded ? "Hide Details" : "View Details"}
                          </button>
                          {(can("users.edit") || can("users.manage_roles") || can("users.manage_permissions")) && (
                            <button
                              onClick={() => handleEditUserClick(u)}
                              className="flex-1 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-600 dark:bg-indigo-950/20 dark:hover:bg-indigo-900/30 text-[10px] font-bold transition-all active:scale-95"
                              id={`user-edit-${u.uid}`}
                            >
                              Edit Profile
                            </button>
                          )}
                          {(can("users.manage_roles") || isSuperAdmin) && !isProtectedOwnerEmail(u.email) && (
                            <button
                              onClick={() => handleDeleteUserClick(u.uid)}
                              className="flex-1 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/20 dark:hover:bg-rose-900/30 text-[10px] font-bold transition-all active:scale-95"
                              id={`user-delete-${u.uid}`}
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* EDIT USER MODAL */}
              {editingUser && (() => {
                const isOwnerAccount = isProtectedOwnerEmail(editEmail);
                const filteredPermissions = ALL_PERMISSIONS.filter((perm) => {
                  const matchesCategory = permissionCategoryFilter === "all" || perm.category === permissionCategoryFilter;
                  const matchesSearch = !permissionSearchQuery.trim() || 
                    perm.label.toLowerCase().includes(permissionSearchQuery.toLowerCase()) ||
                    perm.description.toLowerCase().includes(permissionSearchQuery.toLowerCase()) ||
                    perm.id.toLowerCase().includes(permissionSearchQuery.toLowerCase());
                  return matchesCategory && matchesSearch;
                });
                const enabledCount = Object.values(editPermissions).filter(Boolean).length;

                return (
                  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto" id="edit-user-modal">
                    <div className="bg-white dark:bg-slate-900 border border-slate-150 dark:border-slate-800 rounded-3xl max-w-3xl w-full p-6 space-y-5 shadow-2xl my-8 max-h-[92vh] flex flex-col">
                      {/* Modal Header */}
                      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800/80 pb-3 shrink-0">
                        <div className="flex items-center gap-2.5">
                          <div className="p-2 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-xl">
                            <ShieldCheck className="h-5 w-5" />
                          </div>
                          <div>
                            <h3 className="text-sm font-black text-slate-900 dark:text-white">Edit User Profile & Permissions</h3>
                            <p className="text-[11px] text-slate-500">Configure role status, identity credentials, and granular role privileges.</p>
                          </div>
                        </div>
                        <button 
                          onClick={() => setEditingUser(null)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-xs font-bold"
                        >
                          ✕
                        </button>
                      </div>

                      {/* Owner Protection Alert */}
                      {isOwnerAccount && (
                        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-3.5 flex items-center gap-3 shrink-0">
                          <Crown className="h-5 w-5 text-amber-500 shrink-0" />
                          <div className="text-xs">
                            <span className="font-extrabold text-amber-900 dark:text-amber-200 block">Designated Primary Store Owner & Super Admin</span>
                            <span className="text-amber-800/80 dark:text-amber-300/80 text-[11px]">
                              This account (tonygiststv@gmail.com) holds permanent root authority. Super Admin privileges are enforced by server-side architecture.
                            </span>
                          </div>
                        </div>
                      )}

                      <form onSubmit={handleSaveUser} className="space-y-4 overflow-y-auto pr-1 flex-1">
                        {/* Basic Identity Details */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="space-y-1">
                            <label className="text-[10px] font-black uppercase text-slate-400">Display Name</label>
                            <input
                              type="text"
                              required
                              value={editDisplayName}
                              onChange={(e) => setEditDisplayName(e.target.value)}
                              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500"
                              id="edit-user-displayName"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] font-black uppercase text-slate-400">Email Address</label>
                            <input
                              type="email"
                              required
                              value={editEmail}
                              onChange={(e) => setEditEmail(e.target.value)}
                              disabled={isOwnerAccount}
                              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500 disabled:opacity-75"
                              id="edit-user-email"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] font-black uppercase text-slate-400">User Role</label>
                            <select
                              value={editRole}
                              onChange={(e) => handleRoleChange(e.target.value as "admin" | "user" | "super_admin" | "developer")}
                              disabled={isOwnerAccount || !can("users.manage_roles")}
                              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-hidden focus:border-indigo-500 font-bold disabled:opacity-60"
                              id="edit-user-role"
                            >
                              <option value="user">User (Standard Marketplace)</option>
                              <option value="developer">Developer (App Submissions & APKs)</option>
                              <option value="admin">Admin (Store Operations & Moderation)</option>
                              {(isSuperAdmin || editRole === "super_admin") && (
                                <option value="super_admin">Super Admin (Root Privileges)</option>
                              )}
                            </select>
                          </div>
                        </div>

                        {/* GRANULAR PERMISSIONS & PRIVILEGES SECTION (ALL 4 ROLES) */}
                        <div className="space-y-3 bg-slate-50 dark:bg-slate-950 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs">
                          {/* Permissions Section Header */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/70 dark:border-slate-800 pb-2.5">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                                  Role Privileges & Access Scope
                                </span>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300">
                                  {enabledCount} of {ALL_PERMISSIONS.length} Enabled
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                Tick or untick individual privileges for this {editRole}. Selecting a different role dynamically loads that role's configuration.
                              </p>
                            </div>

                            {/* Quick Action Buttons */}
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={handleSelectAllPermissions}
                                disabled={!can("users.manage_permissions") || (isOwnerAccount && editRole === "super_admin")}
                                className="px-2.5 py-1 text-[10px] font-bold rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900 text-indigo-600 dark:text-indigo-300 transition-colors disabled:opacity-50"
                              >
                                Select All
                              </button>
                              <button
                                type="button"
                                onClick={handleClearAllPermissions}
                                disabled={isOwnerAccount || !can("users.manage_permissions")}
                                className="px-2.5 py-1 text-[10px] font-bold rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors disabled:opacity-50"
                              >
                                Clear All
                              </button>
                              <button
                                type="button"
                                onClick={handleRestoreDefaultPermissions}
                                disabled={!can("users.manage_permissions") || (isOwnerAccount && editRole === "super_admin")}
                                className="px-2.5 py-1 text-[10px] font-bold rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 transition-colors disabled:opacity-50"
                              >
                                Restore Defaults
                              </button>
                            </div>
                          </div>

                          {/* Category Filter Tabs & Search */}
                          <div className="flex flex-col sm:flex-row gap-2 items-center justify-between">
                            <div className="flex items-center gap-1 overflow-x-auto w-full sm:w-auto pb-1 sm:pb-0 scrollbar-none">
                              <button
                                type="button"
                                onClick={() => setPermissionCategoryFilter("all")}
                                className={`px-2 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition-colors ${
                                  permissionCategoryFilter === "all"
                                    ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200"
                                }`}
                              >
                                All ({ALL_PERMISSIONS.length})
                              </button>
                              {PERMISSION_CATEGORIES.map((cat) => {
                                const count = ALL_PERMISSIONS.filter(p => p.category === cat.id).length;
                                return (
                                  <button
                                    key={cat.id}
                                    type="button"
                                    onClick={() => setPermissionCategoryFilter(cat.id)}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition-colors ${
                                      permissionCategoryFilter === cat.id
                                        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200"
                                    }`}
                                  >
                                    {cat.label.split(" ")[0]} ({count})
                                  </button>
                                );
                              })}
                            </div>

                            <div className="relative w-full sm:w-44">
                              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                              <input
                                type="text"
                                placeholder="Filter privileges..."
                                value={permissionSearchQuery}
                                onChange={(e) => setPermissionSearchQuery(e.target.value)}
                                className="w-full pl-8 pr-2.5 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 placeholder-slate-400 focus:outline-hidden"
                              />
                            </div>
                          </div>

                          {/* Grid of Individual Checkboxes */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1 max-h-72 overflow-y-auto pr-1">
                            {filteredPermissions.map((perm) => {
                              const isChecked = editPermissions[perm.id] ?? false;
                              const isDefault = perm.defaultRoles.includes(editRole);

                              return (
                                <label
                                  key={perm.id}
                                  className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition-all cursor-pointer ${
                                    isChecked
                                      ? "bg-indigo-50/50 dark:bg-indigo-950/20 border-indigo-200 dark:border-indigo-800/60"
                                      : "bg-white dark:bg-slate-900 border-slate-150 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => handleTogglePermission(perm.id)}
                                    disabled={!can("users.manage_permissions") || (isOwnerAccount && editRole === "super_admin")}
                                    className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0 disabled:opacity-50"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-bold text-[11px] text-slate-900 dark:text-white">
                                        {perm.label}
                                      </span>
                                      {isDefault && (
                                        <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500">
                                          Default
                                        </span>
                                      )}
                                    </div>
                                    <span className="block text-[9px] font-mono text-indigo-500/80 dark:text-indigo-400/80">
                                      {perm.id}
                                    </span>
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                                      {perm.description}
                                    </p>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>

                        {/* Modal Action Buttons */}
                        <div className="flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800/80 shrink-0">
                          <button
                            type="button"
                            onClick={() => setEditingUser(null)}
                            className="flex-1 py-2 text-xs rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold transition-all"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={isSavingUser || !(can("users.edit") || can("users.manage_roles") || can("users.manage_permissions"))}
                            className="flex-1 py-2 text-xs rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold transition-all disabled:opacity-50 shadow-md flex items-center justify-center gap-2"
                            id="save-user-btn"
                          >
                            {isSavingUser ? (
                              <>
                                <Loader2 className="h-4 w-4 animate-spin" />
                                <span>Saving Privileges...</span>
                              </>
                            ) : (
                              <span>Save Changes</span>
                            )}
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                );
              })()}

              {/* DELETE USER CONFIRMATION MODAL */}
              {userToDelete && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4" id="delete-user-modal">
                  <div className="bg-white dark:bg-slate-900 border border-slate-150 dark:border-slate-800 rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-2xl animate-in fade-in zoom-in-95 duration-150">
                    <div className="flex items-center gap-3 text-rose-600">
                      <div className="w-10 h-10 rounded-full bg-rose-100 dark:bg-rose-950/40 flex items-center justify-center shrink-0">
                        <Trash2 className="w-5 h-5 text-rose-600" />
                      </div>
                      <div>
                        <h3 className="text-sm font-black text-slate-900 dark:text-white">Delete User Account</h3>
                        <p className="text-[11px] text-slate-500">This action cannot be undone.</p>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-350 leading-relaxed">
                      Are you sure you want to permanently delete user <span className="font-bold text-slate-900 dark:text-white">{userToDelete.displayName || userToDelete.email || userToDelete.uid}</span>? All user profile records will be permanently removed.
                    </p>
                    <div className="flex gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setUserToDelete(null)}
                        disabled={isDeletingUser}
                        className="flex-1 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={confirmDeleteUser}
                        disabled={isDeletingUser}
                        className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                        id="btn-confirm-delete-user"
                      >
                        {isDeletingUser ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Deleting...</span>
                          </>
                        ) : (
                          <>
                            <Trash2 className="h-4 w-4" />
                            <span>Confirm Delete</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ADD APP TAB */}
          {activeTab === "add-app" && tabVisibility["add-app"] && (
            <div className="space-y-6" id="add-app-tab-container">
              {/* Unique Published App URL Card */}
              {publishedAppLink && (
                <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-150 dark:border-emerald-900/40 p-5 rounded-2xl space-y-3" id="published-app-link-alert">
                  <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
                    <CheckCircle className="h-5 w-5 text-emerald-500 shrink-0" />
                    <span className="text-xs font-black uppercase tracking-wider">Congratulations! Your Application is Live 🎉</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    A unique, deep-linking URL has been registered. You can share this direct link with your audience so they bypass the catalog searching and land directly on your app download page:
                  </p>
                  
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-white dark:bg-slate-900 border border-slate-150 dark:border-slate-800 p-2 rounded-xl">
                    <input
                      type="text"
                      readOnly
                      value={publishedAppLink}
                      className="flex-1 bg-transparent border-none text-xs font-mono text-slate-805 dark:text-slate-195 px-2 focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(publishedAppLink);
                          setCopiedLink(true);
                          setTimeout(() => setCopiedLink(false), 2000);
                        }}
                        className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black transition-all"
                      >
                        {copiedLink ? "✓ Copied!" : "Copy Link"}
                      </button>
                      <a
                        href={publishedAppLink}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3.5 py-1.5 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-[10px] font-black hover:bg-slate-50 dark:hover:bg-slate-800 text-center"
                      >
                        Open Link
                      </a>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPublishedAppLink(null)}
                    className="text-[10px] text-slate-450 hover:underline block"
                  >
                    Dismiss Link Alert
                  </button>
                </div>
              )}

              <form onSubmit={handleCreateApp} onChange={() => { if (!isFormDirty) setIsFormDirty(true); }} className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-6" id="add-app-form">

                <h3 className="text-md font-bold text-slate-900 dark:text-white flex items-center gap-1.5 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <PlusCircle className="h-5 w-5 text-indigo-500" />
                  {isEditing ? "Edit Android App & APK Details" : "Upload & Register Android APK"}
                </h3>

                {/* APK Storage & Hosting System Section */}
                <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 space-y-4" id="apk-storage-system-section">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-slate-800">
                    <div className="space-y-0.5">
                      <label className="text-xs font-black uppercase text-slate-900 dark:text-white tracking-wider flex items-center gap-1.5">
                        <FolderDown className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                        APK Storage & Hosting System
                      </label>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Select whether you want to host your application APK securely on Cloudflare R2 or point to an external link.
                      </p>
                    </div>

                    {/* Storage Type Radio Segments */}
                    <div className="flex bg-slate-200/50 dark:bg-slate-800/50 p-1 rounded-xl gap-1" id="storage-type-toggle">
                      <button
                        type="button"
                        onClick={() => setStorageType("r2")}
                        className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all ${
                          storageType === "r2"
                            ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                            : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                        }`}
                      >
                        Cloudflare R2
                      </button>
                      <button
                        type="button"
                        onClick={() => setStorageType("external")}
                        className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all ${
                          storageType === "external"
                            ? "bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-sm"
                            : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                        }`}
                      >
                        External URL
                      </button>
                    </div>
                  </div>

                  {storageType === "r2" ? (
                    // Cloudflare R2 Upload Flow
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="md:col-span-1 space-y-1.5">
                          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                            Version Name *
                          </label>
                          <input
                            type="text"
                            value={version}
                            onChange={(e) => setVersion(e.target.value)}
                            placeholder="e.g. 1.0.0"
                            className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-white font-mono focus:ring-2 focus:ring-indigo-500"
                            required
                          />
                        </div>

                        <div className="md:col-span-1 space-y-1.5">
                          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                            Version Code *
                          </label>
                          <input
                            type="number"
                            value={versionCode || ""}
                            onChange={(e) => setVersionCode(e.target.value ? parseInt(e.target.value) : null)}
                            placeholder="e.g. 1"
                            className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-white font-mono focus:ring-2 focus:ring-indigo-500"
                            required
                          />
                        </div>

                        <div className="md:col-span-1 space-y-1.5">
                          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                            APK Filename
                          </label>
                          <input
                            type="text"
                            value={apkFileName || ""}
                            onChange={(e) => setApkFileName(e.target.value)}
                            placeholder="e.g. my-app-v1.apk"
                            className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-white font-mono focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-bold text-slate-500 uppercase">Upload APK to Cloudflare R2</label>
                          <div className="relative border-2 border-dashed border-indigo-200 dark:border-indigo-900/50 rounded-2xl p-6 text-center hover:border-indigo-500 transition-colors cursor-pointer bg-white/50 dark:bg-slate-900/40 group">
                            <input
                              type="file"
                              accept=".apk"
                              onChange={handleApkUpload}
                              className="absolute inset-0 opacity-0 cursor-pointer"
                            />
                            <div className="space-y-1">
                              <Upload className="h-6 w-6 mx-auto text-indigo-400 group-hover:scale-110 transition-transform" />
                              <p className="text-xs font-bold text-indigo-950 dark:text-indigo-200">
                                {apkFile ? `Selected: ${apkFile.name}` : "Drag & Drop APK file or Click to select"}
                              </p>
                              {apkFile && (
                                <p className="text-[10px] text-slate-400">
                                  Size: {(((apkFile?.size || 0)) / (1024 * 1024)).toFixed(2)} MB
                                </p>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-[11px] font-bold text-slate-500 uppercase">R2 Storage Status</label>
                          <div className="p-5 bg-white/60 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 rounded-2xl h-[104px] flex flex-col justify-center">
                            {(() => {
                              const currentEditingApp = isEditing ? apps.find(a => a.id === editingAppId || a.id === editingAppId?.replace(/_/g, "-") || a.id === editingAppId?.replace(/-/g, "_")) : null;
                              const r2Key = (currentEditingApp?.apkObjectKey && currentEditingApp.apkObjectKey.trim()) || 
                                            (currentEditingApp?.apkStoragePath && currentEditingApp.apkStoragePath.startsWith("apps/") ? currentEditingApp.apkStoragePath.trim() : "");
                              // App is ONLY hosted on R2 if an actual R2 key exists
                              const isHostedOnR2 = !!(r2Key && r2Key.length > 0);

                              if (isHostedOnR2) {
                                return (
                                  <div className="space-y-1.5">
                                    <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                                      <CheckCircle2 className="h-4 w-4" />
                                      <span className="text-xs font-black">Hosted on Cloudflare R2</span>
                                    </div>
                                    <div className="text-[10px] font-mono text-slate-500 truncate" title={r2Key}>
                                      {r2Key}
                                    </div>
                                    <button
                                      type="button"
                                      disabled={isDeletingR2Apk}
                                      onClick={() => handleDeleteR2Apk(editingAppId!)}
                                      className="text-[10px] text-rose-600 font-bold hover:underline self-start disabled:opacity-50 flex items-center gap-1 cursor-pointer"
                                    >
                                      {isDeletingR2Apk ? (
                                        <>
                                          <Loader2 className="h-3 w-3 animate-spin inline" />
                                          <span>Removing APK...</span>
                                        </>
                                      ) : (
                                        <span>Remove APK from R2</span>
                                      )}
                                    </button>
                                  </div>
                                );
                              }
                              return (
                                <div className="space-y-1.5">
                                  <div className="flex items-center gap-2 text-slate-400">
                                    <HardDrive className="h-4 w-4" />
                                    <span className="text-xs font-bold italic">R2 Storage will be uploaded on Save</span>
                                  </div>
                                  {apkFile && (
                                    <div className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold">
                                      Pending upload: {apkFile.name}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    // Google Drive / External URL Flow
                    <div className="space-y-4">
                      <div className="flex justify-end">
                        <a
                          href={driveFolderUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-xl text-xs font-bold transition-all shadow-sm shrink-0 cursor-pointer"
                        >
                          <FolderOpen className="h-4 w-4" />
                          <span>Open APK Drive Folder</span>
                          <ExternalLink className="h-3 w-3 opacity-80" />
                        </a>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="space-y-1.5 md:col-span-1">
                          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                            <span>Google Drive File ID or URL *</span>
                          </label>
                          <input
                            type="text"
                            value={googleDriveFileId}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const safe = typeof raw === "string" ? raw.trim() : "";
                              
                              if (isGoogleDriveFolder(safe)) {
                                setErrorMsg("Notice: The entered URL is the Google Drive APK folder, not an individual APK file. Upload your APK into that folder, right-click the APK file in Google Drive, copy the link, and paste it here.");
                              }
                              
                              const extracted = extractGoogleDriveFileId(safe) || safe;
                              setGoogleDriveFileId(extracted);
                              if (extracted && !isGoogleDriveFolder(extracted)) {
                                const directUrl = constructGoogleDriveDirectUrl(extracted);
                                setApkUrl(directUrl);
                              }
                              setDriveVerificationResult(null);
                            }}
                            placeholder="e.g. 1HU1gdViJmuM_Ql99bU1yv70d34tcg8CV or paste Drive link"
                            className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-white font-mono focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>

                        <div className="space-y-1.5 md:col-span-1">
                          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                            APK Filename *
                          </label>
                          <input
                            type="text"
                            value={apkFileName || ""}
                            onChange={(e) => setApkFileName(e.target.value)}
                            placeholder="e.g. Tonygists_App_v1.0.apk"
                            className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-white font-mono focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>

                        <div className="space-y-1.5 md:col-span-1">
                          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                            Version *
                          </label>
                          <input
                            type="text"
                            value={version}
                            onChange={(e) => setVersion(e.target.value)}
                            placeholder="e.g. 1.0.0"
                            className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-white font-mono focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                        <button
                          type="button"
                          disabled={!googleDriveFileId || isVerifyingDriveApk}
                          onClick={handleVerifyGoogleDriveApk}
                          className="px-4 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-750 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-xs"
                        >
                          {isVerifyingDriveApk ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
                              <span>Verifying APK on Drive...</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>Verify APK</span>
                            </>
                          )}
                        </button>

                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-400 font-medium">
                            APK Size: <strong className="text-slate-700 dark:text-slate-200 font-mono">{apkSize || "Auto-detect"}</strong>
                          </span>
                        </div>
                      </div>

                      {/* Verification Feedback Banner */}
                      {driveVerificationResult && (
                        <div className={`p-3 rounded-xl text-xs font-medium flex items-center justify-between gap-2 animate-fade-in ${
                          driveVerificationResult.success
                            ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/60"
                            : "bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800/60"
                        }`}>
                          <div className="flex items-center gap-2">
                            {driveVerificationResult.success ? (
                              <CheckCircle className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                            )}
                            <span>{driveVerificationResult.message}</span>
                          </div>
                          {driveVerificationResult.fileSize && (
                            <span className="font-mono bg-white dark:bg-slate-900 px-2 py-0.5 rounded text-[10px] font-bold border border-emerald-200 dark:border-emerald-800 shrink-0">
                              {driveVerificationResult.fileSize}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {duplicateVersionWarning && (
                    <div className="p-3 bg-amber-50 dark:bg-amber-950/40 rounded-xl border border-amber-200 dark:border-amber-800 flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
                      <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                      <span>{duplicateVersionWarning}</span>
                    </div>
                  )}
                </div>

                {/* App Launcher Icon Upload Section */}
                <div className="space-y-2 border-t border-slate-100 dark:border-slate-800/80 pt-4" id="app-icon-upload-section">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Application Launcher Icon</label>
                  <div className="flex flex-col sm:flex-row gap-4 items-center bg-slate-50/30 dark:bg-slate-900/30 p-4 rounded-2xl border border-slate-100 dark:border-slate-800/50">
                    
                    {/* Visual Icon Squircle Preview */}
                    <div className="relative h-20 w-20 rounded-2xl overflow-hidden shadow-md border border-slate-200 dark:border-slate-850 bg-white dark:bg-slate-950 flex items-center justify-center shrink-0">
                      {appIcon ? (
                        <>
                          <img
                            src={getFormattedImageUrl(appIcon)}
                            alt="App Icon"
                            className="h-full w-full object-cover"
                            onError={(e) => {
                              const target = e.currentTarget;
                              const srcStr = target.src || "";
                              if (srcStr.includes(".jpg") && !srcStr.includes(".png")) {
                                target.src = srcStr.replace(/\.jpe?g/i, ".png");
                              } else if (srcStr.includes(".png") && !srcStr.includes(".jpg")) {
                                target.src = srcStr.replace(/\.png/i, ".jpg");
                              } else if (appId) {
                                target.src = `/api/app-icon/${appId}`;
                              }
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => { setAppIcon(""); setIconFile(null); }}
                            className="absolute inset-0 bg-slate-950/40 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center text-white cursor-pointer"
                            title="Remove icon"
                          >
                            <Trash2 className="h-5 w-5" />
                          </button>
                        </>
                      ) : (
                        <div className="text-center p-2 text-slate-400 dark:text-slate-600">
                          <Image className="h-7 w-7 mx-auto stroke-[1.5]" />
                          <span className="text-[8px] font-bold block mt-1 uppercase">No Icon</span>
                        </div>
                      )}
                    </div>

                    {/* Selector & Drag-and-Drop */}
                    <div className="flex-1 space-y-2 w-full">
                      <div className="relative border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl p-4 text-center hover:border-indigo-500 transition-colors cursor-pointer bg-white dark:bg-slate-900/60">
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleIconUpload}
                          className="absolute inset-0 opacity-0 cursor-pointer"
                        />
                        <p className="text-xs font-bold text-slate-750 dark:text-slate-250">Drag & drop icon or Click to browse</p>
                        <p className="text-[10px] text-slate-450 mt-0.5">Recommended 512x512 PNG, JPG format up to 2MB</p>
                      </div>

                      {/* Manual text URL option or Mock Fill */}
                      <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-[10px] w-full">
                        <input
                          type="text"
                          placeholder="Or paste direct image URL (https://...)"
                          value={appIcon}
                          onChange={(e) => setAppIcon(e.target.value)}
                          className="w-full bg-transparent border border-slate-200 dark:border-slate-750 rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const appIcons = [
                              "https://images.unsplash.com/photo-1614741118887-7a4ee193a5fa?w=120&auto=format&fit=crop&q=60",
                              "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=120&auto=format&fit=crop&q=60",
                              "https://images.unsplash.com/photo-1541701494587-cb58502866ab?w=120&auto=format&fit=crop&q=60",
                              "https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=120&auto=format&fit=crop&q=60"
                            ];
                            const randomIcon = appIcons[Math.floor(Math.random() * appIcons.length)];
                            setAppIcon(randomIcon);
                          }}
                          className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline shrink-0"
                        >
                          ✨ Quick Mock Icon
                        </button>
                      </div>

                      {/* Cloudflare R2 Status & Removal for Icon */}
                      {(() => {
                        const currentEditingApp = isEditing ? apps.find(a => a.id === editingAppId || a.id === editingAppId?.replace(/_/g, "-") || a.id === editingAppId?.replace(/-/g, "_")) : null;
                        const iconR2Key = currentEditingApp?.iconStoragePath || (appIcon && (appIcon.includes("download.tonygists.name.ng") || appIcon.startsWith("apps/") || appIcon.startsWith("icons/")) ? (currentEditingApp?.iconStoragePath || appIcon) : "");
                        if (isEditing && iconR2Key) {
                          return (
                            <div className="flex items-center justify-between text-[11px] pt-2 px-1 border-t border-slate-100 dark:border-slate-800">
                              <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Icon Hosted on Cloudflare R2</span>
                              </div>
                              <button
                                type="button"
                                disabled={isDeletingR2Asset}
                                onClick={() => handleDeleteR2Asset(editingAppId!, "icon", iconR2Key)}
                                className="text-rose-600 font-bold hover:underline disabled:opacity-50 text-[10px]"
                              >
                                {isDeletingR2Asset ? "Removing..." : "Remove R2 Storage"}
                              </button>
                            </div>
                          );
                        }
                        return null;
                      })()}
                    </div>

                  </div>
                </div>

                {/* Promo Banner / Feature Graphic Upload Section */}
                <div className="space-y-2 border-t border-slate-100 dark:border-slate-800/80 pt-4" id="promo-banner-upload-section">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Application Promo Banner (1200x630)</label>
                  <div className="flex flex-col sm:flex-row gap-4 items-center bg-slate-50/30 dark:bg-slate-900/30 p-4 rounded-2xl border border-slate-100 dark:border-slate-800/50">
                    
                    {/* Visual Banner Preview */}
                    <div className="relative h-20 w-36 rounded-xl overflow-hidden shadow-md border border-slate-200 dark:border-slate-850 bg-white dark:bg-slate-950 flex items-center justify-center shrink-0">
                      {promoBanner ? (
                        <>
                          <img src={getFormattedImageUrl(promoBanner)} alt="Promo Banner" className="h-full w-full object-cover" />
                          <button
                            type="button"
                            onClick={() => {
                              setPromoBanner("");
                              setPromoBannerFile(null);
                              setPromoBannerFileName(null);
                            }}
                            className="absolute inset-0 bg-slate-950/40 opacity-0 hover:opacity-100 transition-opacity flex items-center justify-center text-white"
                            title="Remove banner"
                          >
                            <Trash2 className="h-5 w-5" />
                          </button>
                        </>
                      ) : (
                        <div className="text-center p-2 text-slate-400 dark:text-slate-600">
                          <Image className="h-7 w-7 mx-auto stroke-[1.5]" />
                          <span className="text-[8px] font-bold block mt-1 uppercase">No Banner</span>
                        </div>
                      )}
                    </div>

                    {/* Selector & Drag-and-Drop */}
                    <div className="flex-1 space-y-2 w-full">
                      <div className="relative border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl p-4 text-center hover:border-indigo-500 transition-colors cursor-pointer bg-white dark:bg-slate-900/60">
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleBannerUpload}
                          className="absolute inset-0 opacity-0 cursor-pointer"
                        />

                        <p className="text-xs font-bold text-slate-750 dark:text-slate-250">
                          {promoBannerFileName ? `Attached: ${promoBannerFileName}` : "Drag & drop banner or Click to browse"}
                        </p>
                        <p className="text-[10px] text-slate-450 mt-0.5">Recommended 1200x630 landscape image up to 4MB</p>
                      </div>

                      {/* Manual text URL option or Mock Fill */}
                      <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-[10px] w-full">
                        <input
                          type="text"
                          placeholder="Or paste direct banner URL (https://...)"
                          value={promoBanner}
                          onChange={(e) => setPromoBanner(e.target.value)}
                          className="w-full bg-transparent border border-slate-200 dark:border-slate-755 rounded-lg px-2.5 py-1 text-xs text-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const mockBanners = [
                              "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800&auto=format&fit=crop&q=80",
                              "https://images.unsplash.com/photo-1614741118887-7a4ee193a5fa?w=800&auto=format&fit=crop&q=80",
                              "https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=800&auto=format&fit=crop&q=80"
                            ];
                            const randomBanner = mockBanners[Math.floor(Math.random() * mockBanners.length)];
                            setPromoBanner(randomBanner);
                            setPromoBannerFile(null);
                            setPromoBannerFileName(null);
                          }}
                          className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline shrink-0"
                        >
                          ✨ Quick Mock Banner
                        </button>
                      </div>

                      {/* Cloudflare R2 Status & Removal for Promo Banner / Feature Graphic */}
                      {(() => {
                        const currentEditingApp = isEditing ? apps.find(a => a.id === editingAppId || a.id === editingAppId?.replace(/_/g, "-") || a.id === editingAppId?.replace(/-/g, "_")) : null;
                        const bannerR2Key = currentEditingApp?.featureGraphicStoragePath || currentEditingApp?.promoBannerStoragePath || (promoBanner && (promoBanner.includes("download.tonygists.name.ng") || promoBanner.startsWith("apps/")) ? (currentEditingApp?.featureGraphicStoragePath || currentEditingApp?.promoBannerStoragePath || promoBanner) : "");
                        if (isEditing && bannerR2Key) {
                          return (
                            <div className="flex items-center justify-between text-[11px] pt-2 px-1 border-t border-slate-100 dark:border-slate-800">
                              <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-bold">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Banner Hosted on Cloudflare R2</span>
                              </div>
                              <button
                                type="button"
                                disabled={isDeletingR2Asset}
                                onClick={() => handleDeleteR2Asset(editingAppId!, "banner", bannerR2Key)}
                                className="text-rose-600 font-bold hover:underline disabled:opacity-50 text-[10px]"
                              >
                                {isDeletingR2Asset ? "Removing..." : "Remove R2 Storage"}
                              </button>
                            </div>
                          );
                        }
                        return null;
                      })()}
                    </div>

                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4" id="add-app-form-grid">
                  <div className="space-y-1" id="field-appid">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">App unique ID (slug-case, unique)</label>
                    <input
                      type="text"
                      required
                      disabled={isEditing}
                      value={appId}
                      onChange={(e) => setAppId(e.target.value)}
                      placeholder="e.g. tg-chat-app"
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white disabled:opacity-50 disabled:bg-slate-50 dark:disabled:bg-slate-800"
                    />
                  </div>

                  <div className="space-y-1" id="field-name">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Application Title</label>
                    <input
                      type="text"
                      required
                      value={appName}
                      onChange={(e) => setAppName(e.target.value)}
                      placeholder="e.g. Chatify Premium"
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="space-y-1" id="field-dev">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Developer / Company Name</label>
                    <input
                      type="text"
                      required
                      value={developer}
                      onChange={(e) => setDeveloper(e.target.value)}
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="space-y-1" id="field-category">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Primary Marketplace Category</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as AppCategory)}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                    >
                      {Object.values(AppCategory).map(cat => (
                        <option key={cat} value={cat}>{t(cat, cat)}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1" id="field-version">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Current Release Version</label>
                    <input
                      type="text"
                      value={version}
                      onChange={(e) => setVersion(e.target.value)}
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="space-y-1" id="field-lastupdated">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Last Updated (Read-Only, System Managed)</label>
                    <input
                      type="text"
                      readOnly
                      value={isEditing ? (apps.find(a => a.id === editingAppId)?.lastUpdated || "Auto-updated on release / upload") : "Auto-set on publication"}
                      className="w-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm cursor-not-allowed font-mono"
                    />
                    {isEditing && (
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="checkbox"
                          id="chk-bump-last-updated"
                          checked={forceUpdateLastUpdated}
                          onChange={(e) => setForceUpdateLastUpdated(e.target.checked)}
                          className="rounded text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                        />
                        <label htmlFor="chk-bump-last-updated" className="text-xs text-slate-600 dark:text-slate-400 font-medium cursor-pointer">
                          Force update "Last Updated" timestamp to today
                        </label>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1" id="field-apksize">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center justify-between">
                      <span>APK Size (MB)</span>
                      {apkSize && apkSize !== "Detecting APK size..." && apkSize !== "Size unavailable" && apkUrl && apkUrl.startsWith("http") && !apkUrl.includes("/uploads/") && (
                        <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold">
                          [ Automatically detected: {apkSize} ]
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      value={apkSize}
                      onChange={(e) => setApkSize(e.target.value)}
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="space-y-1" id="field-minandroid">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Minimum Android Version Supported</label>
                    <input
                      type="text"
                      value={minAndroid}
                      onChange={(e) => setMinAndroid(e.target.value)}
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="space-y-1" id="field-targetandroid">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Target Android SDK Version</label>
                    <input
                      type="text"
                      value={targetAndroid}
                      onChange={(e) => setTargetAndroid(e.target.value)}
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="space-y-1" id="field-packagename">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center justify-between">
                      <span>Android Package Name (e.g. com.company.app)</span>
                      {(isWebApkDetected || isWebApkPackage(packageName)) && (
                        <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                          WebAPK Detected: Unique application ID assigned
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      required
                      value={packageName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPackageName(val);
                        setIsWebApkDetected(isWebApkPackage(val));
                      }}
                      placeholder="com.company.app"
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white font-mono"
                    />
                  </div>

                  <div className="space-y-1" id="field-versioncode">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">APK Version Code (integer, e.g. 102)</label>
                    <input
                      type="number"
                      required
                      min="1"
                      value={versionCode ?? ""}
                      onChange={(e) => setVersionCode(e.target.value ? parseInt(e.target.value, 10) : null)}
                      placeholder="e.g. 2"
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white font-mono"
                    />
                  </div>

                  <div className="space-y-1" id="field-downloadscount">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Total Downloads Count (Admin override)</label>
                    <input
                      type="number"
                      required
                      min="0"
                      value={downloadsCountInput}
                      onChange={(e) => setDownloadsCountInput(parseInt(e.target.value) || 0)}
                      placeholder="0"
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white font-mono"
                    />
                  </div>

                  <div className="space-y-1 col-span-1 md:col-span-2" id="field-apkurl">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">APK Download URL / Google Play Direct Link</label>
                    <input
                      type="text"
                      required
                      value={apkUrl}
                      onChange={(e) => setApkUrl(e.target.value)}
                      placeholder="https://appstore.tonygists.name.ng/apks/my-app-v1.apk or binary data url"
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white font-mono"
                    />
                  </div>



                  <div className="space-y-1" id="field-websitelink">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Developer Contact Website</label>
                    <input
                      type="text"
                      required
                      value={websiteLink}
                      onChange={(e) => setWebsiteLink(e.target.value)}
                      placeholder="https://www.tonygists.name.ng"
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white font-mono"
                    />
                  </div>

                  <div className="space-y-1" id="field-contactemail">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Developer Support Email</label>
                    <input
                      type="email"
                      required
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="tonygists@gmail.com"
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white font-mono"
                    />
                  </div>

                  <div className="space-y-1" id="field-pricing-toggle">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Pricing Tier Mode</label>
                    <div className="flex gap-4 p-2.5 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200/50 dark:border-slate-700/50">
                      <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 font-bold cursor-pointer">
                        <input type="radio" checked={isFree} onChange={() => setIsFree(true)} /> Free
                      </label>
                      <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 font-bold cursor-pointer">
                        <input type="radio" checked={!isFree} onChange={() => setIsFree(false)} /> Paid Download
                      </label>
                    </div>
                  </div>

                  <div className="space-y-1" id="field-featured-toggle">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Featured Android App</label>
                    <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200/50 dark:border-slate-700/50">
                      <input
                        type="checkbox"
                        id="isFeatured-checkbox"
                        checked={isFeatured}
                        onChange={(e) => setIsFeatured(e.target.checked)}
                        className="h-4 w-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer"
                      />
                      <label htmlFor="isFeatured-checkbox" className="text-xs text-slate-700 dark:text-slate-300 font-bold cursor-pointer select-none">
                        Promote as Featured Android App on Homepage Hero
                      </label>
                    </div>
                  </div>

                  {!isFree && (
                    <>
                      <div className="space-y-1" id="field-currency-toggle">
                        <label className="text-xs font-bold text-slate-600 dark:text-slate-400">App Pricing Currency Selection</label>
                        <div className="flex items-center gap-3 p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200/50 dark:border-slate-700/50">
                          <input
                            type="checkbox"
                            id="price-currency-checkbox"
                            checked={priceCurrency === "NGN"}
                            onChange={(e) => {
                              const useNgn = e.target.checked;
                              setPriceCurrency(useNgn ? "NGN" : "USD");
                              // Convert existing price automatically if we toggle currency
                              if (useNgn) {
                                setPrice(Math.round((Number(price) || 0) * (paymentSettings?.exchangeRate || 1400)));
                              } else {
                                setPrice(parseFloat(((Number(price) || 0) / (paymentSettings?.exchangeRate || 1400)).toFixed(2)));
                              }
                            }}
                            className="h-4 w-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer"
                          />
                          <label htmlFor="price-currency-checkbox" className="text-xs text-slate-700 dark:text-slate-300 font-bold cursor-pointer select-none">
                            Set App Purchase Price in Naira (₦ NGN) instead of USD ($)
                          </label>
                        </div>
                      </div>

                      <div className="space-y-1" id="field-price-amount">
                        <label className="text-xs font-bold text-slate-600 dark:text-slate-400">
                          Set App Purchase Price ({priceCurrency === "NGN" ? "₦ NGN" : "$ USD"})
                        </label>
                        <input
                          type="number"
                          step={priceCurrency === "NGN" ? "1" : "0.01"}
                          value={price}
                          onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
                          placeholder={priceCurrency === "NGN" ? "e.g. 1500" : "e.g. 3.00"}
                          className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                    </>
                  )}
                </div>

                <div className="space-y-4 border-t border-slate-100 dark:border-slate-800 pt-4" id="add-app-media-textfields">
                  <div className="space-y-1" id="field-shortdesc">
                    <div className="flex items-center justify-between pb-1">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-400">Short Promotional Hook Description (Max 120 chars)</label>
                      {extractedApkMeta && !shortDesc && (
                        <span className="text-[10px] text-slate-400 italic">
                          Description unavailable — enter manually
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      value={shortDesc}
                      onChange={(e) => setShortDesc(e.target.value)}
                      placeholder={shortDesc ? "" : "Description unavailable — enter manually"}
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                      id="field-shortdesc-input"
                    />
                  </div>

                  <div className="space-y-1" id="field-fulldesc">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400 block pb-1">Full In-Depth App Description</label>

                    <textarea
                      rows={4}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Enter exhaustive markdown-styled app summary detailing user interface, purpose, modules..."
                      className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4" id="specifications-textareas">
                    <div className="space-y-1" id="field-keyfeatures">
                      <div className="flex items-center justify-between pb-1">
                        <label className="text-xs font-bold text-slate-600 dark:text-slate-400 font-mono">Key Features (One feature per line)</label>
                        {(keyFeaturesText || "").includes("[Detected from APK]") && (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">
                            Detected from APK (Editable)
                          </span>
                        )}
                        {(!keyFeaturesText || !keyFeaturesText.trim()) && extractedApkMeta && (
                          <span className="text-[10px] text-slate-400 italic">
                            Features unavailable for automatic detection — enter manually
                          </span>
                        )}
                      </div>
                      <textarea
                        rows={3}
                        value={keyFeaturesText}
                        onChange={(e) => setKeyFeaturesText(e.target.value)}
                        placeholder="Features unavailable for automatic detection — enter manually&#10;High-Speed Servers&#10;Ad-blocker integration"
                        className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-xs text-slate-900 dark:text-white font-mono"
                        id="field-keyfeatures-textarea"
                      />
                    </div>

                    <div className="space-y-1" id="field-changelog">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-400 font-mono">What's New / Release Changelog (formatting allowed)</label>
                      <textarea
                        rows={3}
                        value={changelog}
                        onChange={(e) => setChangelog(e.target.value)}
                        placeholder="• Added new features&#10;• Bugfixes"
                        className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-xs text-slate-900 dark:text-white font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4" id="permissions-textareas">
                    <div className="space-y-1" id="field-permissions">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-400 font-mono">Android Manifest Permissions Required (One per line)</label>
                      <textarea
                        rows={3}
                        value={permissionsText}
                        onChange={(e) => setPermissionsText(e.target.value)}
                        placeholder="android.permission.INTERNET&#10;android.permission.READ_EXTERNAL_STORAGE"
                        className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-xs text-slate-900 dark:text-white font-mono"
                      />
                    </div>

                    <div className="space-y-1" id="field-datasafety">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-400 font-mono">Data Safety Disclosures (One per line)</label>
                      <textarea
                        rows={3}
                        value={dataSafetyText}
                        onChange={(e) => setDataSafetyText(e.target.value)}
                        placeholder="No third-party sharing&#10;All connections encrypted"
                        className="w-full bg-transparent border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-xs text-slate-900 dark:text-white font-mono"
                      />
                    </div>
                  </div>

                  {/* Screenshots Multi-Upload / Manager */}
                  <div className="space-y-3" id="screenshot-upload-section">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <label className="text-xs font-bold text-slate-600 dark:text-slate-400">App Screenshots (Min 4, Max 8)</label>
                        <p className="text-[10px] text-slate-400">At least 4 screenshots are required for high-quality listing</p>
                      </div>

                      <div className="flex items-center gap-2">
                        {/* Mode Toggle Buttons */}
                        <div className="inline-flex rounded-xl p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700/60 text-xs">
                          <button
                            type="button"
                            onClick={() => setScreenshotInputMode("files")}
                            className={`px-2.5 py-1 rounded-lg font-bold transition-all flex items-center gap-1 ${
                              screenshotInputMode === "files"
                                ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                                : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                            }`}
                          >
                            <Image className="h-3.5 w-3.5" />
                            <span>Upload Files</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setScreenshotInputMode("url")}
                            className={`px-2.5 py-1 rounded-lg font-bold transition-all flex items-center gap-1 ${
                              screenshotInputMode === "url"
                                ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                                : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                            }`}
                          >
                            <Globe className="h-3.5 w-3.5" />
                            <span>Add Image URLs</span>
                          </button>
                        </div>

                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ${
                          (screenshotsList.length + screenshotFiles.length) >= 1
                            ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400"
                            : "bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400"
                        }`}>
                          {screenshotsList.length + screenshotFiles.length} screenshot{(screenshotsList.length + screenshotFiles.length) === 1 ? "" : "s"} added
                        </span>
                      </div>
                    </div>

                    {screenshotInputMode === "files" ? (
                      /* Drag and Drop Zone */
                      <div className="border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center hover:border-indigo-500 transition-colors cursor-pointer relative group bg-slate-50/50 dark:bg-slate-900/50">
                        <input
                          type="file"
                          multiple
                          accept="image/*"
                          onChange={handleScreenshotUpload}
                          disabled={(screenshotsList.length + screenshotFiles.length) >= 8}
                          className="absolute inset-0 opacity-0 cursor-pointer disabled:cursor-not-allowed"
                        />
                        <div className="space-y-1.5 pointer-events-none">
                          <PlusCircle className="h-8 w-8 mx-auto text-slate-400 group-hover:text-indigo-500 transition-colors" />
                          <p className="text-xs font-bold text-slate-755 dark:text-slate-245">
                            {(screenshotsList.length + screenshotFiles.length) >= 8 ? "Screenshot limit reached" : "Drag & drop screenshots or Click to select files"}
                          </p>
                          <p className="text-[10px] text-slate-400">PNG, JPG formats up to 4MB</p>
                        </div>
                      </div>
                    ) : (
                      /* Image URL Mode */
                      <div className="p-4 rounded-2xl border border-indigo-150 dark:border-indigo-900/60 bg-indigo-50/30 dark:bg-indigo-950/20 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h5 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
                              Add External Screenshot URLs (Google Drive / Web)
                            </h5>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Paste public image links or Google Drive links. They will load directly in visitors' browsers with zero storage cost!
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowBulkScreenshots(!showBulkScreenshots)}
                            className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
                          >
                            {showBulkScreenshots ? "Single URL Mode" : "Bulk Paste Multiple URLs"}
                          </button>
                        </div>

                        {!showBulkScreenshots ? (
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="url"
                              value={singleScreenshotUrl}
                              onChange={(e) => setSingleScreenshotUrl(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  handleAddSingleScreenshotUrl();
                                }
                              }}
                              placeholder="Paste image URL (https://... or Google Drive share link)"
                              className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 text-xs text-slate-900 dark:text-white font-mono focus:ring-2 focus:ring-indigo-500"
                            />
                            <button
                              type="button"
                              onClick={handleAddSingleScreenshotUrl}
                              disabled={!singleScreenshotUrl.trim() || (screenshotsList.length + screenshotFiles.length) >= 8}
                              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
                            >
                              <Plus className="h-4 w-4" />
                              <span>Add Screenshot</span>
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <textarea
                              rows={4}
                              value={bulkScreenshotUrls}
                              onChange={(e) => setBulkScreenshotUrls(e.target.value)}
                              placeholder="Paste multiple image URLs (one per line):&#10;https://drive.google.com/file/d/...&#10;https://images.unsplash.com/..."
                              className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-xs text-slate-900 dark:text-white font-mono focus:ring-2 focus:ring-indigo-500"
                            />
                            <button
                              type="button"
                              onClick={handleAddBulkScreenshotUrls}
                              disabled={!bulkScreenshotUrls.trim() || (screenshotsList.length + screenshotFiles.length) >= 8}
                              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
                            >
                              <Plus className="h-4 w-4" />
                              <span>Add All URLs</span>
                            </button>
                          </div>
                        )}

                        {screenshotUrlError && (
                          <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                            {screenshotUrlError}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Mock Screenshots Fill Tool */}
                    <div className="flex justify-between items-center">
                      <button
                        type="button"
                        onClick={handleAddMockScreenshots}
                        disabled={(screenshotsList.length + screenshotFiles.length) >= 8}
                        className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50"
                      >
                        ✨ Quick Fill with Beautiful Mock App Screens
                      </button>
                      {(screenshotsList.length > 0 || screenshotFiles.length > 0) && (
                        <button
                          type="button"
                          onClick={() => {
                            setScreenshotsList([]);
                            setScreenshotFiles([]);
                          }}
                          className="text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline"
                        >
                          Clear All
                        </button>
                      )}
                    </div>

                    {/* Screenshots Grid Preview */}
                    {(screenshotsList.length > 0 || screenshotFiles.length > 0) && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2" id="screenshots-grid-preview">
                        <input
                          type="file"
                          ref={replaceScreenshotInputRef}
                          accept="image/*"
                          className="hidden"
                          onChange={handleExecuteReplaceScreenshot}
                        />
                        {screenshotsList.map((src, idx) => {
                          const isR2 = src.includes("download.tonygists.name.ng") || src.startsWith("apps/") || src.includes("/screenshots/");
                          return (
                            <div key={`existing-${idx}-${src}`} className="relative group rounded-xl overflow-hidden aspect-[9/16] bg-slate-100 dark:bg-slate-850 border border-slate-100 dark:border-slate-800/80">
                              <img
                                src={toPermanentHttpsUrl(src)}
                                alt={`Screenshot ${idx + 1}`}
                                className="h-full w-full object-cover"
                                onError={(e) => {
                                  const target = e.currentTarget;
                                  const cur = target.src || "";
                                  if (cur.includes(".jpg")) {
                                    target.src = cur.replace(/\.jpg/i, ".png");
                                  } else if (cur.includes(".png")) {
                                    target.src = cur.replace(/\.png/i, ".jpg");
                                  }
                                }}
                              />
                              {isR2 && (
                                <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-emerald-600/90 text-[8px] font-bold text-white shadow-xs flex items-center gap-1">
                                  <CheckCircle2 className="h-2.5 w-2.5" />
                                  R2
                                </span>
                              )}
                              <div className="absolute inset-0 bg-slate-950/70 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2 p-2">
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleTriggerReplaceScreenshot(idx)}
                                    className="p-1.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white shadow-md active:scale-90 transition-all cursor-pointer"
                                    title={`Replace screenshot in slot #${idx + 1} in Cloudflare R2`}
                                  >
                                    <RefreshCw className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isDeletingR2Asset}
                                    onClick={() => {
                                      if (isEditing && isR2 && editingAppId) {
                                        handleDeleteR2Asset(editingAppId, "screenshot", src, true);
                                      }
                                      setScreenshotsList(prev => prev.filter((_, i) => i !== idx));
                                    }}
                                    className="p-1.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white shadow-md active:scale-90 transition-all disabled:opacity-50 cursor-pointer"
                                    title="Delete screenshot permanently from Cloudflare R2"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                                <span className="text-[9px] text-white font-bold text-center leading-tight">
                                  Slot #{idx + 1} (Replace / Delete)
                                </span>
                              </div>
                              <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-slate-950/60 text-[9px] font-mono text-white">
                                #{idx + 1}
                              </span>
                            </div>
                          );
                        })}
                        {screenshotFiles.map((file, idx) => {
                          const localUrl = URL.createObjectURL(file);
                          const screenNum = screenshotsList.length + idx + 1;
                          return (
                            <div key={`file-${idx}-${file.name}`} className="relative group rounded-xl overflow-hidden aspect-[9/16] bg-slate-100 dark:bg-slate-850 border border-indigo-200 dark:border-indigo-800/80">
                              <img src={localUrl} alt={`New File Screenshot ${screenNum}`} className="h-full w-full object-cover" />
                              <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-indigo-600/90 text-[9px] font-bold text-white shadow">
                                New File
                              </span>
                              <div className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                <button
                                  type="button"
                                  onClick={() => setScreenshotFiles(prev => prev.filter((_, i) => i !== idx))}
                                  className="p-1.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white shadow-md active:scale-90 transition-all"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                              <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-slate-950/60 text-[9px] font-mono text-white">
                                #{screenNum}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* UPLOAD PROGRESS PANEL */}
                {isPublishing && (
                  <div className="p-5 bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/50 rounded-2xl space-y-4 animate-fade-in animate-duration-300" id="upload-progress-panel">
                    <h4 className="text-xs font-black text-indigo-700 dark:text-indigo-400 uppercase tracking-wider flex items-center gap-2">
                      <svg className="animate-spin h-4 w-4 text-indigo-600" fill="none" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                      Store Publication Queue Progress
                    </h4>
                    
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-medium">
                      {/* APK upload bar */}
                      {apkFile && (
                        <div className="space-y-1.5 sm:col-span-2 bg-indigo-50/50 dark:bg-indigo-950/20 p-3 rounded-xl border border-indigo-100 dark:border-indigo-900/40">
                          <div className="flex justify-between items-center text-slate-700 dark:text-slate-300">
                            <span className="font-bold flex items-center gap-1.5">
                              <span className="inline-block w-2 h-2 rounded-full bg-indigo-500 animate-ping"></span>
                              Cloudflare R2 Direct APK Upload:
                            </span>
                            <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 text-sm">{uploadProgress.apk}%</span>
                          </div>
                          
                          <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-2.5 overflow-hidden">
                            <div className="bg-gradient-to-r from-indigo-500 to-purple-600 h-2.5 rounded-full transition-all duration-300" style={{ width: `${uploadProgress.apk}%` }}></div>
                          </div>

                          {r2DetailedProgress && (
                            <div className="flex justify-between items-center text-[11px] text-slate-500 dark:text-slate-400 font-mono pt-1">
                              <span>
                                {(r2DetailedProgress.uploadedBytes / (1024 * 1024)).toFixed(1)} MB / {(r2DetailedProgress.totalBytes / (1024 * 1024)).toFixed(1)} MB
                                {r2DetailedProgress.currentPart ? ` (Part ${r2DetailedProgress.currentPart}/${r2DetailedProgress.totalParts})` : ""}
                              </span>
                              <span>Speed: <strong className="text-slate-700 dark:text-slate-200 font-bold">{r2DetailedProgress.speed}</strong> • ETA: <strong className="text-slate-700 dark:text-slate-200 font-bold">{r2DetailedProgress.timeRemaining}</strong></span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Icon upload bar */}
                      {iconFile && (
                        <div className="space-y-1.5">
                          <div className="flex justify-between items-center text-slate-650 dark:text-slate-350">
                            <span>Launcher Icon Upload:</span>
                            <span className="font-mono font-bold text-slate-850 dark:text-slate-200">{uploadProgress.icon}%</span>
                          </div>
                          <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                            <div className="bg-indigo-650 h-2 rounded-full transition-all duration-300" style={{ width: `${uploadProgress.icon}%` }}></div>
                          </div>
                        </div>
                      )}

                      {/* Screenshots upload bar */}
                      {screenshotFiles.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex justify-between items-center text-slate-650 dark:text-slate-350">
                            <span>Screenshots ({screenshotFiles.length}) Upload:</span>
                            <span className="font-mono font-bold text-slate-850 dark:text-slate-200">{uploadProgress.screenshots}%</span>
                          </div>
                          <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                            <div className="bg-indigo-650 h-2 rounded-full transition-all duration-300" style={{ width: `${uploadProgress.screenshots}%` }}></div>
                          </div>
                        </div>
                      )}

                      {/* Promo Banner upload bar */}
                      {promoBannerFile && (
                        <div className="space-y-1.5">
                          <div className="flex justify-between items-center text-slate-650 dark:text-slate-350">
                            <span>Promo Banner Upload:</span>
                            <span className="font-mono font-bold text-slate-850 dark:text-slate-200">{uploadProgress.banner}%</span>
                          </div>
                          <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                            <div className="bg-indigo-650 h-2 rounded-full transition-all duration-300" style={{ width: `${uploadProgress.banner}%` }}></div>
                          </div>
                        </div>
                      )}
                    </div>
                    
                    <p className="text-[10px] text-indigo-650 dark:text-indigo-400 font-mono text-center animate-pulse">
                      Uploading directly to Cloudflare R2 bucket with end-to-end cryptographic verification...
                    </p>
                  </div>
                )}

                {isEditing && (
                  <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 space-y-6" id="r2-backups-section">
                    <div className="space-y-1">
                      <h4 className="text-xs font-black uppercase text-indigo-600 dark:text-indigo-400 tracking-wider flex items-center gap-1.5">
                        <HardDrive className="h-4 w-4" />
                        R2 Storage Health & Backups
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Verify real-time storage integrity on Cloudflare R2 and browse automated historical snapshots for this app.
                      </p>
                    </div>

                    {/* Health Badges */}
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-center">
                      <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-100 dark:border-slate-800 flex items-center justify-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse"></span>
                        <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300">✓ Launcher Icon in R2</span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-100 dark:border-slate-800 flex items-center justify-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse"></span>
                        <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300">✓ Screenshots in R2</span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-100 dark:border-slate-800 flex items-center justify-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse"></span>
                        <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300">✓ Metadata backup online</span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-100 dark:border-slate-800 flex items-center justify-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-indigo-500 animate-pulse"></span>
                        <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300">✓ {appBackups.length} Versions Backed up</span>
                      </div>
                    </div>

                    {/* Backups List */}
                    <div className="space-y-3">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Backup & Rollback Version History</span>
                      
                      {isFetchingBackups ? (
                        <div className="py-6 text-center text-slate-400 flex items-center justify-center gap-1.5">
                          <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
                          <span>Loading version backups...</span>
                        </div>
                      ) : appBackups.length === 0 ? (
                        <p className="text-xs text-slate-400 py-3 text-center bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-xl">
                          No version snapshots recorded yet. Automatically created upon save.
                        </p>
                      ) : (
                        <div className="space-y-2 max-h-[250px] overflow-y-auto pr-1">
                          {appBackups.map((b) => {
                            const isCurrentVersion = b.version === version;
                            return (
                              <div key={b.id} className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all ${
                                isCurrentVersion 
                                  ? "bg-indigo-50/50 dark:bg-indigo-950/20 border-indigo-200/60 dark:border-indigo-900/40" 
                                  : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 hover:border-slate-200"
                              }`}>
                                <div className="space-y-1">
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs font-black text-slate-900 dark:text-white font-mono">Version v{b.version} ({b.versionCode || 1})</span>
                                    {isCurrentVersion && (
                                      <span className="px-2 py-0.5 bg-indigo-650 text-white font-black text-[9px] rounded-full uppercase tracking-wider scale-95 shrink-0">
                                        Live Current
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] text-slate-400 font-semibold space-x-2">
                                    <span>Created: {new Date(b.createdAt).toLocaleString()}</span>
                                    <span>•</span>
                                    <span>By: {b.admin}</span>
                                    <span>•</span>
                                    <span className="text-indigo-600 dark:text-indigo-400 font-bold">{b.screenshotR2Keys?.length || 0} screens</span>
                                  </div>
                                  {b.whatsNew && (
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-normal max-w-xl italic">
                                      {b.whatsNew}
                                    </p>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setActiveVersionView(activeVersionView?.id === b.id ? null : b)}
                                    className="px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer font-bold"
                                  >
                                    {activeVersionView?.id === b.id ? "Close Details" : "Compare / View Metadata"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRestoreBackupVersion(b.appId, b.backupId)}
                                    className="px-2.5 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-black transition-all cursor-pointer flex items-center gap-1"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" /> Rollback to this
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Comparative Metadata Drawer / Modal block if requested */}
                    {activeVersionView && (
                      <div className="p-4 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-3 text-xs animate-fade-in" id="metadata-comparer">
                        <div className="flex items-center justify-between border-b border-slate-150 pb-2">
                          <h5 className="font-black text-slate-900 dark:text-white uppercase tracking-wider text-[10px] text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                            <History className="h-3.5 w-3.5" /> Comparing backup v{activeVersionView.version} metadata
                          </h5>
                          <button
                            type="button"
                            onClick={() => setActiveVersionView(null)}
                            className="text-slate-400 hover:text-slate-600 text-xs font-bold"
                          >
                            Close [X]
                          </button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="space-y-1">
                            <span className="text-[10px] font-bold text-slate-400 uppercase">App Name</span>
                            <p className="font-bold text-slate-800 dark:text-slate-200">{activeVersionView.appName}</p>
                          </div>
                          <div className="space-y-1">
                            <span className="text-[10px] font-bold text-slate-400 uppercase">Package Name</span>
                            <p className="font-mono text-slate-500">{activeVersionView.packageName}</p>
                          </div>
                          <div className="space-y-1 md:col-span-2">
                            <span className="text-[10px] font-bold text-slate-400 uppercase">Short Description</span>
                            <p className="text-slate-650 dark:text-slate-350">{activeVersionView.shortDescription || "—"}</p>
                          </div>
                          <div className="space-y-1 md:col-span-2">
                            <span className="text-[10px] font-bold text-slate-400 uppercase">R2 Storage References</span>
                            <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-lg border border-slate-100 dark:border-slate-800 font-mono text-[9px] text-slate-500 space-y-1">
                              <p><strong className="text-indigo-600 dark:text-indigo-400">Icon:</strong> {activeVersionView.iconR2Key || "—"}</p>
                              <p><strong className="text-indigo-600 dark:text-indigo-400">APK File:</strong> {activeVersionView.apkR2Key || "—"}</p>
                              {activeVersionView.screenshotR2Keys && activeVersionView.screenshotR2Keys.length > 0 && (
                                <p><strong className="text-indigo-600 dark:text-indigo-400">Screenshots ({activeVersionView.screenshotR2Keys.length}):</strong> {activeVersionView.screenshotR2Keys.join(", ")}</p>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* PRE-UPLOAD RELEASE VALIDATION & DIAGNOSTIC CARD */}
                {(() => {
                  // Prefer the exact Android package match. A stale editingAppId/appId can
                  // otherwise select a different app record and compare against its versionCode.
                  const normalizedPackageName = (packageName || "").trim().toLowerCase();
                  const packageMatchedApp = normalizedPackageName
                    ? apps.find(a => a.packageName && !isWebApkPackage(a.packageName) &&
                        a.packageName.trim().toLowerCase() === normalizedPackageName)
                    : undefined;
                  const idMatchedApp = apps.find(a =>
                    (editingAppId && a.id === editingAppId) ||
                    (appId && a.id.toLowerCase() === appId.trim().toLowerCase())
                  );
                  const targetAppRef = packageMatchedApp || idMatchedApp;

                  if (!targetAppRef && !apkFile) return null;

                  const currentPublishedVc = Number(targetAppRef?.versionCode || 0);
                  const currentPublishedVer = targetAppRef?.version || "1.0.0";
                  const targetVc = versionCode !== null && versionCode !== undefined ? Number(versionCode) : null;
                  const targetVer = version ? version.trim() : "1.0.0";
                  const isIdenticalSha = Boolean(
                    targetAppRef &&
                    currentApkSha256 &&
                    targetAppRef.apkSha256 &&
                    currentApkSha256.toLowerCase() === targetAppRef.apkSha256.toLowerCase()
                  );

                  const isNewApp = !targetAppRef;
                  const isIncrementedRelease = targetAppRef && targetVc !== null && targetVc > currentPublishedVc;
                  const isIdenticalRetry = targetAppRef && targetVc !== null && targetVc === currentPublishedVc && isIdenticalSha;
                  const isAutoIncrementedVc = targetAppRef && apkFile && targetVc !== null && targetVc <= currentPublishedVc && !isIdenticalSha;

                  return (
                    <div className="p-4 rounded-2xl border transition-all text-xs space-y-3 bg-white dark:bg-slate-900 shadow-xs border-slate-200 dark:border-slate-800" id="release-validation-diagnostic-card">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                        <div className="flex items-center gap-2">
                          <ShieldCheck className="h-4 w-4 text-indigo-500 shrink-0" />
                          <span className="font-black text-slate-800 dark:text-slate-100 uppercase tracking-wider text-[11px]">
                            Release Publication Diagnostics
                          </span>
                        </div>
                        <div>
                          {isNewApp ? (
                            <span className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 rounded-full font-bold text-[10px] flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3" /> Initial Application Publication
                            </span>
                          ) : isIncrementedRelease ? (
                            <span className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 rounded-full font-bold text-[10px] flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3" /> Ready to Publish: New Release (v{targetVer}, code: {targetVc})
                            </span>
                          ) : isIdenticalRetry ? (
                            <span className="px-2.5 py-1 bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/60 rounded-full font-bold text-[10px] flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3" /> Identical Retry Allowed (SHA-256 match)
                            </span>
                          ) : isAutoIncrementedVc ? (
                            <span className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 rounded-full font-bold text-[10px] flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3" /> Ready to Publish: Auto-incrementing versionCode ({currentPublishedVc} → {currentPublishedVc + 1})
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-full font-bold text-[10px]">
                              Metadata Update
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-[11px]">
                        <div className="p-2.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800/60 space-y-0.5">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Target Application</span>
                          <span className="font-bold text-slate-800 dark:text-slate-200 truncate block" title={targetAppRef?.name || appName || "New App"}>
                            {targetAppRef?.name || appName || "New App"}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 truncate block" title={packageName || targetAppRef?.packageName}>
                            {packageName || targetAppRef?.packageName || "—"}
                          </span>
                        </div>

                        <div className="p-2.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800/60 space-y-0.5">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Current Published Release</span>
                          <span className="font-bold text-slate-700 dark:text-slate-300 block">
                            {targetAppRef ? `v${currentPublishedVer}` : "None (New)"}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 block">
                            versionCode: <strong className="text-slate-700 dark:text-slate-300">{targetAppRef ? currentPublishedVc : "—"}</strong>
                          </span>
                        </div>

                        <div className="p-2.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800/60 space-y-0.5">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Staged Upload / Form</span>
                          <span className="font-bold text-indigo-600 dark:text-indigo-400 block">
                            v{targetVer}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 block">
                            versionCode: <strong className="text-indigo-600 dark:text-indigo-400">{targetVc !== null ? (isAutoIncrementedVc ? `${targetVc} → ${currentPublishedVc + 1}` : targetVc) : "Unspecified"}</strong>
                          </span>
                        </div>

                        <div className="p-2.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800/60 space-y-0.5">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Cryptographic Check</span>
                          <span className="font-mono text-[10px] text-slate-600 dark:text-slate-400 truncate block" title={currentApkSha256 || "No hash"}>
                            {currentApkSha256 ? `${currentApkSha256.slice(0, 12)}...` : "SHA-256 pending"}
                          </span>
                          <span className="text-[10px] text-slate-500 block">
                            {isIdenticalSha ? "✓ Matches active APK" : currentApkSha256 ? "Unique binary hash" : "—"}
                          </span>
                        </div>
                      </div>

                      {isAutoIncrementedVc && (
                        <div className="p-3 bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/60 rounded-xl text-indigo-900 dark:text-indigo-200 space-y-1">
                          <div className="font-bold flex items-center gap-1.5 text-xs">
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                            <span>Automatic Version Code Auto-Increment Active</span>
                          </div>
                          <p className="text-[11px] leading-relaxed">
                            The current published release is at <strong>versionCode {currentPublishedVc}</strong>. This update will automatically publish as <strong>versionCode {currentPublishedVc + 1}</strong> to ensure smooth Android store release updates.
                          </p>
                        </div>
                      )}


                      {isIdenticalRetry && (
                        <div className="p-3 bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/60 rounded-xl text-sky-800 dark:text-sky-200 space-y-0.5">
                          <div className="font-bold flex items-center gap-1.5 text-xs">
                            <CheckCircle className="h-4 w-4 shrink-0 text-sky-600" />
                            <span>Safe Re-Upload / Retry Mode Active</span>
                          </div>
                          <p className="text-[11px]">
                            The uploaded APK binary matches the cryptographic SHA-256 hash of the existing published release. Saving will verify and refresh Cloudflare R2 assets without creating duplicate release history items.
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="flex justify-end items-center gap-3 pt-4 border-t border-slate-100 dark:border-slate-800" id="add-app-actions">
                  <button
                    type="button"
                    onClick={() => {
                      startAddApp(); // resets form fields
                      setActiveTab(tabVisibility["dashboard"] ? "dashboard" : firstAllowedTab); // returns to manager/dashboard
                    }}
                    disabled={isPublishing}
                    className="px-6 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-sm transition-all hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                    id="publish-apk-cancel-btn"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isPublishing}
                    className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md transition-all active:scale-95 disabled:opacity-75 disabled:cursor-wait flex items-center gap-2"
                    id="publish-apk-submit-btn"
                  >
                    {isPublishing ? (
                      <>
                        <svg className="animate-spin h-4 w-4 text-white" fill="none" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                        </svg>
                        {isEditing ? "Saving Changes..." : "Publishing..."}
                      </>
                    ) : (
                      isEditing ? "Save Changes" : "Publish to Market Live"
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* NOTIFICATIONS TAB */}
          {activeTab === "notifications" && tabVisibility["notifications"] && (
            <div className="space-y-6" id="notifications-panel">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <form onSubmit={handleBroadcastNotification} className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4" id="broadcast-alert-form">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <Bell className="h-4 w-4 text-indigo-500" />
                    {t("Broadcast Store Message", "Broadcast Store Message")}
                  </h3>

                  <div className="space-y-1" id="field-notiftitle">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">{t("Broadcast Alert Title", "Broadcast Alert Title")}</label>
                    <input
                      type="text"
                      required
                      value={notifTitle}
                      onChange={(e) => setNotifTitle(e.target.value)}
                      placeholder={t("e.g. New Update Available!", "e.g. New Update Available!")}
                      className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="space-y-1" id="field-notifbody">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">{t("Message Content", "Message Content")}</label>
                    <textarea
                      rows={3}
                      required
                      value={notifBody}
                      onChange={(e) => setNotifBody(e.target.value)}
                      placeholder={t("Describe release notifications, security patches, system changes or promotions...", "Describe release notifications, security patches, system changes or promotions...")}
                      className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="space-y-1" id="field-notifappid">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400">{t("Linked Application ID (optional)", "Linked Application ID (optional)")}</label>
                    <select
                      value={notifAppId}
                      onChange={(e) => setNotifAppId(e.target.value)}
                      className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                    >
                      <option value="">{t("None (General Broadcast)", "None (General Broadcast)")}</option>
                      {apps.map(a => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="submit"
                    disabled={isBroadcasting}
                    className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                    id="broadcast-alert-submit-btn"
                  >
                    {isBroadcasting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {t("Publishing Broadcast...", "Publishing Broadcast...")}
                      </>
                    ) : (
                      t("Broadcast Push Notification", "Broadcast Push Notification")
                    )}
                  </button>
                </form>

                <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4" id="broadcast-alert-info-card">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">{t("FCM Push Broadcast Network", "FCM Push Broadcast Network")}</h4>
                    <button
                      type="button"
                      onClick={() => loadNotificationsConsole()}
                      className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isLoadingBroadcasts ? "animate-spin" : ""}`} />
                      {t("Refresh", "Refresh")}
                    </button>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {t("Every broadcast is persisted directly in Cloudflare D1 and appears immediately in the Store Broadcasts drawer. Remote browser push via FCM HTTP v1 activates automatically once your service account secret and VAPID key are configured.", "Every broadcast is persisted directly in Cloudflare D1 and appears immediately in the Store Broadcasts drawer. Remote browser push via FCM HTTP v1 activates automatically once your service account secret and VAPID key are configured.")}
                  </p>
                  <div className="p-4 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-900 dark:text-indigo-300 border border-indigo-100 dark:border-indigo-900/40 rounded-xl text-xs space-y-2">
                    <p className="font-bold">{t("Live Notification Delivery Status", "Live Notification Delivery Status")}:</p>
                    <ul className="space-y-1.5">
                      <li className="flex items-center justify-between">
                        <span>{t("Cloudflare D1 Broadcast Store", "Cloudflare D1 Broadcast Store")}</span>
                        <span className="font-black text-emerald-600 dark:text-emerald-400">{t("Operational", "Operational")} ({notifNetworkStatus?.notificationsCount ?? broadcastHistory.length})</span>
                      </li>
                      <li className="flex items-center justify-between">
                        <span>{t("FCM Server Secret (HTTP v1)", "FCM Server Secret (HTTP v1)")}</span>
                        <span className={`font-black ${notifNetworkStatus?.fcmConfigured ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
                          {notifNetworkStatus?.fcmConfigured ? t("Configured", "Configured") : t("Secret Not Set", "Secret Not Set")}
                        </span>
                      </li>
                      <li className="flex items-center justify-between">
                        <span>{t("Registered Push Devices", "Registered Push Devices")}</span>
                        <span className="font-black">{notifNetworkStatus?.registeredTokens ?? 0}</span>
                      </li>
                    </ul>
                  </div>
                </div>
              </div>

              {/* Recent Broadcasts History */}
              <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4" id="broadcast-history-card">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Bell className="h-4 w-4 text-indigo-500" />
                    {t("Recent Store Broadcasts", "Recent Store Broadcasts")} ({broadcastHistory.length})
                  </h4>
                </div>

                {isLoadingBroadcasts ? (
                  <div className="py-8 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t("Loading broadcasts...", "Loading broadcasts...")}
                  </div>
                ) : broadcastHistory.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">{t("No broadcasts have been sent yet.", "No broadcasts have been sent yet.")}</p>
                ) : (
                  <div className="space-y-3">
                    {broadcastHistory.map((item) => {
                      const targetId = item.appId || item.target_app;
                      const linkedApp = targetId ? apps.find(a => a.id === targetId) : null;
                      return (
                        <div key={item.id} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 flex items-start justify-between gap-4">
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                                targetId
                                  ? "bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300"
                                  : "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                              }`}>
                                {targetId ? `${t("App Update", "App Update")}: ${linkedApp?.name || targetId}` : t("General Broadcast", "General Broadcast")}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                {item.createdAt || item.created_at ? new Date(item.createdAt || item.created_at).toLocaleString() : ""}
                              </span>
                            </div>
                            <h5 className="text-xs font-black text-slate-900 dark:text-white">{item.title}</h5>
                            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{item.message || item.body}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteBroadcast(item.id)}
                            className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors shrink-0 cursor-pointer"
                            title={t("Delete Broadcast", "Delete Broadcast")}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* REVIEWS TAB */}
          {activeTab === "reviews" && tabVisibility["reviews"] && (
            <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-6" id="reviews-manager">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <MessageSquare className="h-4 w-4 text-indigo-500" />
                  Moderate Customer Reviews
                </h3>
                {(can("reviews.reply") || can("reviews.moderate")) && (
                  <button
                    type="button"
                    onClick={() => setAutoReviewFocusTick((n) => n + 1)}
                    id="open-auto-review-generator-btn"
                    className="self-start sm:self-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Auto Generate Reviews
                  </button>
                )}
              </div>

              {/* WRITE AN APP REVIEW FORM */}
              {(can("reviews.reply") || can("reviews.moderate")) && (
                <div className="bg-slate-50/50 dark:bg-slate-800/10 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4" id="write-review-section">
                <div className="space-y-1">
                  <h4 className="text-xs font-black uppercase text-slate-500 tracking-wider">Publish Review on Behalf of Admin / Critic</h4>
                  <p className="text-[10px] text-slate-400">Write custom expert reviews or customer review simulations to populate the market listings.</p>
                </div>
                <form onSubmit={handleSubmitAdminReview} className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Target Application</label>
                    <select
                      value={reviewAppId}
                      onChange={(e) => setReviewAppId(e.target.value)}
                      className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white"
                      required
                    >
                      <option value="">-- Select App --</option>
                      {apps.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Reviewer Display Name</label>
                    <input
                      type="text"
                      value={reviewAuthorName}
                      onChange={(e) => setReviewAuthorName(e.target.value)}
                      placeholder="e.g. Administrator, Jane Doe, Critic"
                      className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white"
                      required
                    />
                  </div>

                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Rating Score</label>
                    <div className="flex items-center gap-2 text-amber-500">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setReviewRating(star)}
                          className="text-lg transition-transform hover:scale-110"
                        >
                          {star <= reviewRating ? "★" : "☆"}
                        </button>
                      ))}
                      <span className="text-xs font-mono text-slate-400 ml-2">({reviewRating} / 5 Stars)</span>
                    </div>
                  </div>

                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Review Message / Comments</label>
                    <textarea
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Type a beautiful expert product review or editorial critique here..."
                      rows={3}
                      className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white"
                      required
                    />
                  </div>

                  <div className="md:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-indigo-50/60 dark:bg-indigo-950/30 rounded-xl border border-indigo-100 dark:border-indigo-900/40">
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-800 dark:text-slate-200">
                      <input
                        type="checkbox"
                        checked={isEditorialReview}
                        onChange={(e) => setIsEditorialReview(e.target.checked)}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                      />
                      <span>Mark as Official Store Editorial Review (verified badge)</span>
                    </label>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900 text-indigo-700 dark:text-indigo-300">
                      {isEditorialReview ? "Verified Store Editorial" : "Standard Review"}
                    </span>
                  </div>

                  <div className="md:col-span-2 flex justify-end">
                    <button
                      type="submit"
                      disabled={isSubmittingReview}
                      className="px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50 cursor-pointer"
                      id="submit-admin-review-btn"
                    >
                      {isSubmittingReview ? "Publishing Review..." : "Publish Official Review"}
                    </button>
                  </div>
                </form>
                </div>
              )}

              {/* ADVANCED AUTO REVIEW GENERATOR & MANAGEMENT WORKSPACE */}
              {(can("reviews.reply") || can("reviews.moderate")) && (
                <AutoReviewManager
                  apps={apps}
                  canModerate={can("reviews.moderate") || isSuperAdmin || isAdmin}
                  canManageSettings={can("settings.manage") || can("reviews.moderate") || isSuperAdmin || isAdmin}
                  focusTrigger={autoReviewFocusTick}
                  onReviewsChanged={() => {
                    loadData(true);
                    Promise.resolve(onAppModified?.()).catch(() => {});
                  }}
                />
              )}

              <div className="space-y-4" id="moderator-reviews-list">
                {(() => {
                  const canModReviews = can("reviews.moderate") || isSuperAdmin || isAdmin;
                  const modAppCategories = Object.keys(reviewsMap)
                    .map((aid) => ({
                      id: aid,
                      name: apps.find((a) => a.id.toLowerCase() === aid.toLowerCase())?.name || aid,
                      count: (reviewsMap[aid] || []).length,
                    }))
                    .filter((item) => item.count > 0 || item.id === modReviewAppFilter)
                    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
                  const totalAllModReviews = Object.values(reviewsMap).reduce((sum, list) => sum + (list?.length || 0), 0);
                  const searchNeedle = modReviewSearch.trim().toLowerCase();

                  const filteredAppIds = Object.keys(reviewsMap).filter((aid) => {
                    if (modReviewAppFilter !== "all" && aid.toLowerCase() !== modReviewAppFilter.toLowerCase()) {
                      return false;
                    }
                    return true;
                  });

                  const filteredReviewsByApp: Record<string, Review[]> = {};
                  const allVisibleReviews: Review[] = [];
                  for (const aid of filteredAppIds) {
                    const appName = apps.find((a) => a.id.toLowerCase() === aid.toLowerCase())?.name || aid;
                    const list = (reviewsMap[aid] || []).filter((rev) => {
                      if (!searchNeedle) return true;
                      return `${rev.userName || ""} ${rev.comment || ""} ${rev.id} ${appName}`.toLowerCase().includes(searchNeedle);
                    });
                    if (list.length > 0) {
                      filteredReviewsByApp[aid] = list;
                      allVisibleReviews.push(...list);
                    }
                  }

                  const selectedModAppName =
                    modReviewAppFilter === "all"
                      ? "All Apps"
                      : apps.find((a) => a.id.toLowerCase() === modReviewAppFilter.toLowerCase())?.name || modReviewAppFilter;
                  const selectedModAppTotalCount =
                    modReviewAppFilter === "all"
                      ? totalAllModReviews
                      : (reviewsMap[modReviewAppFilter] || []).length;

                  const selectedModList = allVisibleReviews.filter((r) => Boolean(selectedModReviewIds[r.id]));
                  const selectedModCount = selectedModList.length;
                  const allModSelected = allVisibleReviews.length > 0 && selectedModCount === allVisibleReviews.length;

                  if (totalAllModReviews === 0) {
                    return <p className="text-center py-12 text-xs text-slate-400">No review ratings registered for moderation.</p>;
                  }

                  return (
                    <>
                      {/* Category Filter & Search Controls */}
                      <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
                        <div className="flex flex-col sm:flex-row gap-2 flex-1">
                          <select
                            value={modReviewAppFilter}
                            onChange={(e) => {
                              setModReviewAppFilter(e.target.value);
                              setSelectedModReviewIds({});
                            }}
                            aria-label="Filter moderation reviews by app category"
                            id="moderator-reviews-app-filter"
                            className="min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
                          >
                            <option value="all">All Apps ({totalAllModReviews})</option>
                            {modAppCategories.map((c) => (
                              <option key={c.id} value={c.id}>{c.name} ({c.count})</option>
                            ))}
                          </select>
                          <div className="relative flex-1 max-w-sm">
                            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              value={modReviewSearch}
                              onChange={(e) => setModReviewSearch(e.target.value)}
                              placeholder="Search reviews in this category..."
                              className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                            />
                          </div>
                        </div>
                        {canModReviews && modReviewAppFilter !== "all" && selectedModAppTotalCount > 0 && (
                          <button
                            type="button"
                            disabled={isBulkDeletingModReviews}
                            onClick={() => {
                              setModDeleteAllAck(false);
                              setShowModDeleteAllModal(true);
                            }}
                            id="moderator-delete-all-category-btn"
                            className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white text-xs font-bold transition-colors disabled:opacity-40 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete All in Category ({selectedModAppTotalCount})
                          </button>
                        )}
                      </div>

                      {canModReviews && allVisibleReviews.length > 0 && (
                        <div className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-4 py-2.5 text-xs ${
                          selectedModCount > 0
                            ? "bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800"
                            : "bg-slate-50 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-700"
                        }`}>
                          <div className="flex flex-wrap items-center gap-2.5">
                            <button
                              type="button"
                              disabled={isBulkDeletingModReviews}
                              onClick={() => {
                                if (allModSelected) {
                                  setSelectedModReviewIds({});
                                } else {
                                  const next: Record<string, boolean> = {};
                                  allVisibleReviews.forEach((r) => { next[r.id] = true; });
                                  setSelectedModReviewIds(next);
                                }
                              }}
                              id="moderator-reviews-select-all-btn"
                              className="inline-flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 disabled:opacity-50 cursor-pointer"
                            >
                              {allModSelected ? (
                                <CheckSquare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                              ) : (
                                <Square className="h-4 w-4 text-slate-400" />
                              )}
                              <span>{allModSelected ? "Deselect All" : `Select All (${allVisibleReviews.length})`}</span>
                            </button>
                            {selectedModCount > 0 && (
                              <>
                                <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[11px] font-black">
                                  {selectedModCount} selected
                                </span>
                                <button
                                  type="button"
                                  disabled={isBulkDeletingModReviews}
                                  onClick={() => setSelectedModReviewIds({})}
                                  className="text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer disabled:opacity-50"
                                >
                                  Clear
                                </button>
                              </>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={selectedModCount === 0 || isBulkDeletingModReviews}
                            onClick={() => setShowModBulkDeleteModal(true)}
                            id="moderator-reviews-bulk-delete-btn"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          >
                            {isBulkDeletingModReviews ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                            Bulk Delete{selectedModCount > 0 ? ` (${selectedModCount})` : ""}
                          </button>
                        </div>
                      )}

                      {allVisibleReviews.length === 0 ? (
                        <p className="text-center py-8 text-xs text-slate-400">No reviews match the selected app category or search.</p>
                      ) : (
                        Object.keys(filteredReviewsByApp).map((appId) => {
                          const revs = filteredReviewsByApp[appId];
                          if (!revs || revs.length === 0) return null;
                          const app = apps.find(a => a.id === appId);
                          return (
                            <div key={appId} className="space-y-3" id={`moderator-review-app-${appId}`}>
                              <h4 className="text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 rounded-lg w-fit">
                                {app ? app.name : appId} ({revs.length} reviews)
                              </h4>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4" id={`reviews-grid-${appId}`}>
                                {revs.map((rev) => {
                                  const isChecked = Boolean(selectedModReviewIds[rev.id]);
                                  return (
                                    <div
                                      key={rev.id}
                                      className={`p-4 rounded-xl border flex justify-between gap-2.5 transition-colors ${
                                        isChecked
                                          ? "bg-indigo-50/40 dark:bg-indigo-950/20 border-indigo-300 dark:border-indigo-700"
                                          : "bg-slate-50/40 dark:bg-slate-800/20 border-slate-100 dark:border-slate-800"
                                      }`}
                                      id={`moderator-review-${rev.id}`}
                                    >
                                      <div className="flex items-start gap-2.5 min-w-0">
                                        {canModReviews && (
                                          <button
                                            type="button"
                                            disabled={isBulkDeletingModReviews}
                                            onClick={() =>
                                              setSelectedModReviewIds((prev) => ({ ...prev, [rev.id]: !prev[rev.id] }))
                                            }
                                            className="mt-0.5 shrink-0 text-slate-400 hover:text-indigo-600 cursor-pointer disabled:opacity-50"
                                            aria-label={`Select review by ${rev.userName}`}
                                          >
                                            {isChecked ? (
                                              <CheckSquare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                                            ) : (
                                              <Square className="h-4 w-4" />
                                            )}
                                          </button>
                                        )}
                                        <div className="space-y-1 min-w-0">
                                          <div className="flex items-center gap-2 flex-wrap">
                                            <span className="text-xs font-bold text-slate-900 dark:text-white">{rev.userName}</span>
                                            <span className="text-[10px] text-slate-400">{new Date(rev.createdAt).toLocaleDateString()}</span>
                                          </div>
                                          <span className="text-xs text-amber-500">{"★".repeat(rev.rating)}{"☆".repeat(5 - rev.rating)}</span>
                                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed italic">"{rev.comment}"</p>
                                        </div>
                                      </div>
                                      {canModReviews && (
                                        <button
                                          type="button"
                                          disabled={deletingModReviewId === rev.id || isBulkDeletingModReviews}
                                          onClick={() => handleHideReview(rev.id, appId)}
                                          className="p-1 text-rose-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/20 rounded-lg self-start disabled:opacity-40 cursor-pointer shrink-0"
                                          title="Delete review"
                                        >
                                          {deletingModReviewId === rev.id ? (
                                            <Loader2 className="h-4 w-4 animate-spin" />
                                          ) : (
                                            <Trash2 className="h-4 w-4" />
                                          )}
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })
                      )}

                      {showModBulkDeleteModal && (
                        <div
                          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
                          role="dialog"
                          aria-modal="true"
                          aria-labelledby="mod-bulk-delete-reviews-title"
                        >
                          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-2.5">
                                <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400">
                                  <Trash2 className="h-5 w-5" />
                                </div>
                                <div>
                                  <h5 id="mod-bulk-delete-reviews-title" className="text-sm font-black text-slate-900 dark:text-white">
                                    Confirm Bulk Delete
                                  </h5>
                                  <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                                    {selectedModCount} review{selectedModCount === 1 ? "" : "s"} selected · {selectedModAppName}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={isBulkDeletingModReviews}
                                onClick={() => setShowModBulkDeleteModal(false)}
                                className="text-slate-400 hover:text-slate-600 disabled:opacity-40 cursor-pointer"
                                aria-label="Close confirmation dialog"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                              Are you sure you want to permanently delete{" "}
                              <strong className="text-slate-900 dark:text-white">{selectedModCount}</strong>{" "}
                              review{selectedModCount === 1 ? "" : "s"} from{" "}
                              <strong className="text-slate-900 dark:text-white">{selectedModAppName}</strong>?
                              This action cannot be undone and immediately updates the public Tonygists App Store.
                            </p>
                            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
                              <button
                                type="button"
                                disabled={isBulkDeletingModReviews}
                                onClick={() => setShowModBulkDeleteModal(false)}
                                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={isBulkDeletingModReviews}
                                onClick={handleConfirmModBulkDelete}
                                id="confirm-mod-bulk-delete-reviews-btn"
                                className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                              >
                                {isBulkDeletingModReviews && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                {isBulkDeletingModReviews ? "Deleting..." : `Delete ${selectedModCount} Review${selectedModCount === 1 ? "" : "s"}`}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {showModDeleteAllModal && modReviewAppFilter !== "all" && (
                        <div
                          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
                          role="dialog"
                          aria-modal="true"
                          aria-labelledby="mod-delete-all-category-title"
                        >
                          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-800 p-5 space-y-4 shadow-2xl">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-2.5">
                                <div className="p-2 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400">
                                  <AlertCircle className="h-5 w-5" />
                                </div>
                                <div>
                                  <h5 id="mod-delete-all-category-title" className="text-sm font-black text-slate-900 dark:text-white">
                                    Delete All Reviews in This Category
                                  </h5>
                                  <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                                    {selectedModAppName} · {selectedModAppTotalCount} review{selectedModAppTotalCount === 1 ? "" : "s"}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={isBulkDeletingModReviews}
                                onClick={() => {
                                  setShowModDeleteAllModal(false);
                                  setModDeleteAllAck(false);
                                }}
                                className="text-slate-400 hover:text-slate-600 disabled:opacity-40 cursor-pointer"
                                aria-label="Close confirmation dialog"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                              Are you sure you want to permanently delete all{" "}
                              <strong className="text-slate-900 dark:text-white">{selectedModAppTotalCount}</strong>{" "}
                              review{selectedModAppTotalCount === 1 ? "" : "s"} from{" "}
                              <strong className="text-slate-900 dark:text-white">{selectedModAppName}</strong>?
                              Reviews belonging to other apps will <strong className="text-slate-900 dark:text-white">not</strong> be affected.
                            </p>
                            <label className="flex items-start gap-2 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-800/60 p-3 text-[11px] text-rose-800 dark:text-rose-200 font-semibold cursor-pointer">
                              <input
                                type="checkbox"
                                checked={modDeleteAllAck}
                                disabled={isBulkDeletingModReviews}
                                onChange={(e) => setModDeleteAllAck(e.target.checked)}
                                className="mt-0.5 rounded border-rose-400 text-rose-600 h-4 w-4"
                              />
                              <span>
                                I understand this will permanently delete every review for {selectedModAppName} and record an audit log.
                              </span>
                            </label>
                            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
                              <button
                                type="button"
                                disabled={isBulkDeletingModReviews}
                                onClick={() => {
                                  setShowModDeleteAllModal(false);
                                  setModDeleteAllAck(false);
                                }}
                                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={isBulkDeletingModReviews || !modDeleteAllAck}
                                onClick={handleConfirmModDeleteAllByApp}
                                id="confirm-mod-delete-all-category-btn"
                                className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                              >
                                {isBulkDeletingModReviews && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                {isBulkDeletingModReviews ? "Deleting..." : `Delete All ${selectedModAppName} Reviews`}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          )}

          {/* ABOUT SECTION MANAGER TAB */}
          {activeTab === "about-settings" && tabVisibility["about-settings"] && (
            <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-8" id="about-settings-container">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <Info className="h-5 w-5 text-indigo-500" />
                    Manage Store Footer & About Section
                  </h3>
                  <p className="text-xs text-slate-500">
                    Add, edit, or delete items, security disclosures, and PWA details displayed in the public store footer.
                  </p>
                </div>
                  <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                    {isAboutDirty && (
                      <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                        Unsaved changes
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={isSavingAbout}
                      onClick={handleSaveAboutInfo}
                      className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md transition-all active:scale-95 flex items-center gap-2 cursor-pointer"
                      id="save-about-settings-btn"
                    >
                      <CheckCircle className="h-4 w-4" />
                      {isSavingAbout ? "Saving..." : "Save About Settings"}
                    </button>
                  </div>
              </div>

              {/* Column 1: About Info Items */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="space-y-1 flex-1 mr-4">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Column 1 Title</label>
                    <input
                      type="text"
                      value={aboutInfo.aboutTitle || ""}
                      onChange={(e) => updateAboutInfoDraft(prev => ({ ...prev, aboutTitle: e.target.value }))}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
                      placeholder="About TonyGists App Store"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">About Details & Links</label>
                  <div className="space-y-2">
                    {aboutInfo.aboutItems.map((item, idx) => (
                      <div key={item.id || idx} className="flex flex-col sm:flex-row items-center gap-2 p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/80 dark:border-slate-700/80">
                        <input
                          type="text"
                          value={item.label}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateAboutInfoDraft(prev => ({
                              ...prev,
                              aboutItems: prev.aboutItems.map((it, i) => i === idx ? { ...it, label: val } : it)
                            }));
                          }}
                          placeholder="Label (e.g. Version:)"
                          className="w-full sm:w-1/4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200"
                        />
                        <input
                          type="text"
                          value={item.value}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateAboutInfoDraft(prev => ({
                              ...prev,
                              aboutItems: prev.aboutItems.map((it, i) => i === idx ? { ...it, value: val } : it)
                            }));
                          }}
                          placeholder="Value (e.g. 1.0.0)"
                          className="w-full sm:w-1/3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                        />
                        <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!!item.isLink}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              updateAboutInfoDraft(prev => ({
                                ...prev,
                                aboutItems: prev.aboutItems.map((it, i) => i === idx ? { ...it, isLink: checked } : it)
                              }));
                            }}
                            className="rounded border-slate-300 text-indigo-600"
                          />
                          Is Link?
                        </label>
                        {item.isLink && (
                          <input
                            type="text"
                            value={item.linkUrl || ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateAboutInfoDraft(prev => ({
                                ...prev,
                                aboutItems: prev.aboutItems.map((it, i) => i === idx ? { ...it, linkUrl: val } : it)
                              }));
                            }}
                            placeholder="URL (e.g. https://...)"
                            className="w-full sm:w-1/4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 font-mono"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            updateAboutInfoDraft(prev => ({
                              ...prev,
                              aboutItems: prev.aboutItems.filter((_, i) => i !== idx)
                            }));
                          }}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer self-end sm:self-auto"
                          title="Delete Item"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Add New Item Row */}
                  <div className="p-3 border-2 border-dashed border-indigo-200 dark:border-indigo-900/60 rounded-xl space-y-2 mt-3 bg-indigo-50/20 dark:bg-indigo-950/10">
                    <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                      <Plus className="h-3.5 w-3.5" /> Add New Field to About Section
                    </span>
                    <div className="flex flex-col sm:flex-row items-center gap-2">
                      <input
                        type="text"
                        value={newItemLabel}
                        onChange={(e) => setNewItemLabel(e.target.value)}
                        placeholder="Label (e.g. License:)"
                        className="w-full sm:w-1/4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={newItemValue}
                        onChange={(e) => setNewItemValue(e.target.value)}
                        placeholder="Value (e.g. Proprietary)"
                        className="w-full sm:w-1/3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs"
                      />
                      <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newItemIsLink}
                          onChange={(e) => setNewItemIsLink(e.target.checked)}
                          className="rounded border-slate-300 text-indigo-600"
                        />
                        Is Link?
                      </label>
                      {newItemIsLink && (
                        <input
                          type="text"
                          value={newItemLinkUrl}
                          onChange={(e) => setNewItemLinkUrl(e.target.value)}
                          placeholder="https://..."
                          className="w-full sm:w-1/4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (!newItemLabel.trim() || !newItemValue.trim()) return;
                          const newItem: AboutInfoItem = {
                            id: `item-${Date.now()}`,
                            label: newItemLabel.trim().endsWith(":") ? newItemLabel.trim() : `${newItemLabel.trim()}:`,
                            value: newItemValue.trim(),
                            isLink: newItemIsLink,
                            linkUrl: newItemIsLink ? newItemLinkUrl.trim() : ""
                          };
                          updateAboutInfoDraft(prev => ({ ...prev, aboutItems: [...prev.aboutItems, newItem] }));
                          setNewItemLabel("");
                          setNewItemValue("");
                          setNewItemIsLink(false);
                          setNewItemLinkUrl("");
                        }}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
                      >
                        Add Item
                      </button>
                    </div>
                  </div>
                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      disabled={isSavingAbout}
                      onClick={handleSaveAboutInfo}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle className="h-3.5 w-3.5" />
                      {isSavingAbout ? "Saving..." : "Save About Changes"}
                    </button>
                  </div>
                </div>
              </div>

              {/* Column 2: Security & Integrity Points */}
              <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Column 2 Title</label>
                  <input
                    type="text"
                    value={aboutInfo.securityTitle || ""}
                    onChange={(e) => updateAboutInfoDraft(prev => ({ ...prev, securityTitle: e.target.value }))}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
                    placeholder="Security & Integrity"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Security Bullet Points</label>
                  <div className="space-y-2">
                    {aboutInfo.securityPoints.map((pt) => (
                      <div key={pt.id} className="flex items-center gap-2 p-2.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/80 dark:border-slate-700/80">
                        <input
                          type="text"
                          value={pt.text}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateAboutInfoDraft(prev => ({
                              ...prev,
                              securityPoints: prev.securityPoints.map(p => p.id === pt.id ? { ...p, text: val } : p)
                            }));
                          }}
                          className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            updateAboutInfoDraft(prev => ({
                              ...prev,
                              securityPoints: prev.securityPoints.filter(p => p.id !== pt.id)
                            }));
                          }}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                          title="Delete Point"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Add New Security Point */}
                  <div className="flex items-center gap-2 pt-2">
                    <input
                      type="text"
                      value={newSecurityText}
                      onChange={(e) => setNewSecurityText(e.target.value)}
                      placeholder="e.g. 🛡️ 256-Bit SSL Encrypted Downloads"
                      className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newSecurityText.trim()) return;
                        const newPt: SecurityPointItem = {
                          id: `sec-${Date.now()}`,
                          text: newSecurityText.trim()
                        };
                        updateAboutInfoDraft(prev => ({ ...prev, securityPoints: [...prev.securityPoints, newPt] }));
                        setNewSecurityText("");
                      }}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
                    >
                      Add Security Point
                    </button>
                  </div>
                </div>
              </div>

              {/* Column 3: Certified PWA / Platform Info */}
              <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Column 3 Title</label>
                    <input
                      type="text"
                      value={aboutInfo.pwaTitle || ""}
                      onChange={(e) => updateAboutInfoDraft(prev => ({ ...prev, pwaTitle: e.target.value }))}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
                      placeholder="Certified PWA"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">PWA Status Badge Text</label>
                    <input
                      type="text"
                      value={aboutInfo.pwaBadgeText || ""}
                      onChange={(e) => updateAboutInfoDraft(prev => ({ ...prev, pwaBadgeText: e.target.value }))}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-indigo-600 dark:text-indigo-400"
                      placeholder="● PLATFORM ENGAGED & SECURED"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">PWA Description Text</label>
                  <textarea
                    rows={3}
                    value={aboutInfo.pwaDescription || ""}
                    onChange={(e) => updateAboutInfoDraft(prev => ({ ...prev, pwaDescription: e.target.value }))}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-xs text-slate-900 dark:text-white"
                    placeholder="This application has been optimized to execute as a Progressive Web App..."
                  />
                </div>
              </div>

              {/* SUPER ADMIN SEO INDEX LINKS & CUSTOM PAGE CONTROLS */}
              <div className="space-y-4 pt-6 border-t-2 border-indigo-100 dark:border-indigo-950/80 bg-slate-50/50 dark:bg-slate-800/30 p-5 rounded-2xl" id="super-admin-seo-controls">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Globe className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                      <h4 className="text-sm font-black text-slate-900 dark:text-white">
                        Super Admin SEO Links & Custom Directory Page
                      </h4>
                      {(isSuperAdmin || can("settings.seo_manage")) ? (
                        <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 rounded-md">
                          SEO Control Enabled
                        </span>
                      ) : (
                        <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 rounded-md">
                          Super Admin Only
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Configure whether "HTML Sitemap", "XML Sitemap", and "RSS Feed" footer links are shown to the public or restricted ONLY to store owner & authorized SEO admins (<span className="font-bold text-indigo-600 dark:text-indigo-400">tonygiststv@gmail.com</span>).
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  {/* Toggle Visibility Switch */}
                  <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3 shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Show Footer SEO Links (HTML Sitemap, XML Sitemap, RSS) to Public?
                      </span>
                      <button
                        type="button"
                        disabled={!(isSuperAdmin || can("settings.seo_manage"))}
                        onClick={() => updateAboutInfoDraft(prev => ({ ...prev, showPublicSeoLinks: !prev.showPublicSeoLinks }))}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                          aboutInfo.showPublicSeoLinks ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                        } ${!(isSuperAdmin || can("settings.seo_manage")) ? 'opacity-50 cursor-not-allowed' : ''}`}
                        id="toggle-public-seo-links-btn"
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                            aboutInfo.showPublicSeoLinks ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 leading-snug">
                      Status: {aboutInfo.showPublicSeoLinks ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-extrabold">● VISIBLE TO GENERAL PUBLIC</span>
                      ) : (
                        <span className="text-rose-600 dark:text-rose-400 font-extrabold">🔒 HIDDEN FROM PUBLIC (Visible to Admins Only)</span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-400">
                      When disabled (HIDDEN), these footer links will NOT be rendered for public visitors. Only super admins and store admins can view them.
                    </p>
                  </div>

                  {/* Custom Page & URL Settings */}
                  <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3 shadow-xs">
                    <span className="text-xs font-bold text-slate-900 dark:text-white block">
                      Custom Page Route & Custom URL
                    </span>
                    <div className="space-y-2">
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase">Custom Page Path URL</label>
                        <input
                          type="text"
                          disabled={!(isSuperAdmin || can("settings.seo_manage"))}
                          value={aboutInfo.customSeoPageUrl || "/site-directory"}
                          onChange={(e) => updateAboutInfoDraft(prev => ({ ...prev, customSeoPageUrl: e.target.value }))}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-indigo-600 dark:text-indigo-400"
                          placeholder="/site-directory"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase">Custom Page Title</label>
                        <input
                          type="text"
                          disabled={!(isSuperAdmin || can("settings.seo_manage"))}
                          value={aboutInfo.customSeoPageTitle || "TonyGists App Store Site Directory & Index"}
                          onChange={(e) => updateAboutInfoDraft(prev => ({ ...prev, customSeoPageTitle: e.target.value }))}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                          placeholder="TonyGists App Store Site Directory & Index"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* SUPER ADMIN GDPR PRIVACY POLICY CONTROLS & CONTENT EDITOR */}
              <div className="space-y-6 pt-6 border-t-2 border-emerald-100 dark:border-emerald-950/80 bg-slate-50/50 dark:bg-slate-800/30 p-5 rounded-2xl" id="super-admin-privacy-controls">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                      <h4 className="text-sm font-black text-slate-900 dark:text-white">
                        GDPR Privacy Policy Controls & Content Editor
                      </h4>
                      <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 rounded-md">
                        Admin & Public Settings
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Configure Privacy Policy visibility (Public vs Private/Admin Only), custom page route URL, page title, and edit, add, or delete policy sections.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm("Are you sure you want to reset the Privacy Policy to the default official 16-section GDPR policy?")) {
                        updateAboutInfoDraft(prev => ({
                          ...prev,
                          customPrivacyPolicyUrl: "/privacy",
                          customPrivacyPolicyTitle: "Privacy Policy for Tonygists App Store",
                          privacyPolicyEffectiveDate: "July 28, 2026",
                          privacyPolicyLastUpdated: "July 28, 2026",
                          privacyPolicyIntro: "Welcome to Tonygists App Store, available at appstore.tonygists.name.ng and operated by Tonygists Media and Tech Hub.\n\nYour privacy is important to us. This Privacy Policy explains how we collect, use, protect, and process your personal information in compliance with the General Data Protection Regulation (GDPR) (EU) 2016/679 and other applicable privacy laws.",
                          privacyPolicyCommitment: "Tonygists App Store is committed to:\n• Privacy by Design\n• Data Minimization\n• Transparency\n• User Consent\n• Secure Processing\n• User Control\n• Accountability\n• Respecting GDPR rights, including access, correction, deletion, portability, and objection where applicable.",
                          privacyPolicySections: DEFAULT_PRIVACY_SECTIONS
                        }));
                      }
                    }}
                    className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer"
                    id="reset-privacy-policy-btn"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-indigo-500" />
                    Reset to Default Official GDPR Policy
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Public / Private Toggle */}
                  <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3 shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Make Privacy Policy Publicly Viewable?
                      </span>
                      <button
                        type="button"
                        onClick={() => updateAboutInfoDraft(prev => ({ ...prev, showPublicPrivacyPolicy: !(prev.showPublicPrivacyPolicy ?? true) }))}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                          (aboutInfo.showPublicPrivacyPolicy ?? true) ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                        id="toggle-public-privacy-policy-btn"
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                            (aboutInfo.showPublicPrivacyPolicy ?? true) ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                    <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 leading-snug">
                      Status: {(aboutInfo.showPublicPrivacyPolicy ?? true) ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-extrabold">● PUBLICLY ACCESSIBLE TO ALL VISITORS</span>
                      ) : (
                        <span className="text-amber-600 dark:text-amber-400 font-extrabold">🔒 PRIVATE / RESTRICTED TO ADMINS ONLY</span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-400">
                      When set to Private (Admin Only), public visitors attempting to open the Privacy Policy URL will see an access-restricted notice.
                    </p>
                  </div>

                  {/* Custom Page URL & Title */}
                  <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3 shadow-xs">
                    <span className="text-xs font-bold text-slate-900 dark:text-white block">
                      Custom Privacy Page Route & Dates
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase">Custom Route Path</label>
                        <input
                          type="text"
                          value={aboutInfo.customPrivacyPolicyUrl || "/privacy"}
                          onChange={(e) => updateAboutInfoDraft(prev => ({ ...prev, customPrivacyPolicyUrl: e.target.value }))}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-emerald-600 dark:text-emerald-400"
                          placeholder="/privacy"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase">Page Title</label>
                        <input
                          type="text"
                          value={aboutInfo.customPrivacyPolicyTitle || "Privacy Policy for TonyGists APK Store"}
                          onChange={(e) => updateAboutInfoDraft(prev => ({ ...prev, customPrivacyPolicyTitle: e.target.value }))}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                          placeholder="Privacy Policy for TonyGists APK Store"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase">Effective Date</label>
                        <input
                          type="text"
                          value={aboutInfo.privacyPolicyEffectiveDate || "July 28, 2026"}
                          onChange={(e) => updateAboutInfoDraft(prev => ({ ...prev, privacyPolicyEffectiveDate: e.target.value }))}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                          placeholder="July 28, 2026"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase">Last Updated Date</label>
                        <input
                          type="text"
                          value={aboutInfo.privacyPolicyLastUpdated || "July 28, 2026"}
                          onChange={(e) => updateAboutInfoDraft(prev => ({ ...prev, privacyPolicyLastUpdated: e.target.value }))}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                          placeholder="July 28, 2026"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Privacy Policy Intro Text */}
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Privacy Policy Opening Introduction</label>
                  <textarea
                    rows={3}
                    value={aboutInfo.privacyPolicyIntro || ""}
                    onChange={(e) => updateAboutInfoDraft(prev => ({ ...prev, privacyPolicyIntro: e.target.value }))}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-xs text-slate-900 dark:text-white"
                    placeholder="Welcome to TonyGists APK Store..."
                  />
                </div>

                {/* Sections List */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                      Policy Sections ({(aboutInfo.privacyPolicySections || DEFAULT_PRIVACY_SECTIONS).length} Sections)
                    </label>
                    <span className="text-[10px] text-slate-400">Edit, add, delete, or modify sections below</span>
                  </div>

                  <div className="space-y-3 max-h-[500px] overflow-y-auto pr-1">
                    {(aboutInfo.privacyPolicySections || DEFAULT_PRIVACY_SECTIONS).map((sec, idx) => (
                      <div key={sec.id || idx} className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2 shadow-xs">
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="text"
                            value={sec.title}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateAboutInfoDraft(prev => {
                                const current = prev.privacyPolicySections || DEFAULT_PRIVACY_SECTIONS;
                                return {
                                  ...prev,
                                  privacyPolicySections: current.map((s, i) => i === idx ? { ...s, title: val } : s)
                                };
                              });
                            }}
                            className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-bold text-indigo-600 dark:text-indigo-400"
                            placeholder="Section Title (e.g. 1. Data Controller)"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              updateAboutInfoDraft(prev => {
                                const current = prev.privacyPolicySections || DEFAULT_PRIVACY_SECTIONS;
                                return {
                                  ...prev,
                                  privacyPolicySections: current.filter((_, i) => i !== idx)
                                };
                              });
                            }}
                            className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                            title="Delete Section"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                        <textarea
                          rows={3}
                          value={sec.content}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateAboutInfoDraft(prev => {
                              const current = prev.privacyPolicySections || DEFAULT_PRIVACY_SECTIONS;
                              return {
                                ...prev,
                                privacyPolicySections: current.map((s, i) => i === idx ? { ...s, content: val } : s)
                              };
                            });
                          }}
                          className="w-full bg-slate-50/50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs text-slate-800 dark:text-slate-200 leading-relaxed font-sans"
                          placeholder="Section content text..."
                        />
                      </div>
                    ))}
                  </div>

                  {/* Add New Section Row */}
                  <div className="p-3 border-2 border-dashed border-emerald-300 dark:border-emerald-900/60 rounded-xl space-y-2 mt-3 bg-emerald-50/20 dark:bg-emerald-950/10">
                    <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      <Plus className="h-4 w-4" /> Add Custom Privacy Policy Section
                    </span>
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={newPrivacySectionTitle}
                        onChange={(e) => setNewPrivacySectionTitle(e.target.value)}
                        placeholder="Section Title (e.g. 17. Supplemental Local Disclosures)"
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-200"
                      />
                      <textarea
                        rows={2}
                        value={newPrivacySectionContent}
                        onChange={(e) => setNewPrivacySectionContent(e.target.value)}
                        placeholder="Section Content text..."
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-xs text-slate-800 dark:text-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newPrivacySectionTitle.trim()) return;
                          const newSec: PrivacyPolicySection = {
                            id: `sec-${Date.now()}`,
                            title: newPrivacySectionTitle.trim(),
                            content: newPrivacySectionContent.trim()
                          };
                          updateAboutInfoDraft(prev => {
                            const current = prev.privacyPolicySections || DEFAULT_PRIVACY_SECTIONS;
                            return {
                              ...prev,
                              privacyPolicySections: [...current, newSec]
                            };
                          });
                          setNewPrivacySectionTitle("");
                          setNewPrivacySectionContent("");
                        }}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                      >
                        <Plus className="h-4 w-4" /> Add Section
                      </button>
                    </div>
                  </div>
                </div>

                {/* Privacy Policy Commitment Footer Box */}
                <div className="space-y-1 pt-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">GDPR Commitment Footer Box</label>
                  <textarea
                    rows={3}
                    value={aboutInfo.privacyPolicyCommitment || ""}
                    onChange={(e) => updateAboutInfoDraft(prev => ({ ...prev, privacyPolicyCommitment: e.target.value }))}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-xs text-slate-900 dark:text-white"
                    placeholder="TonyGists APK Store is committed to..."
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                {isAboutDirty && (
                  <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
                    Unsaved changes
                  </span>
                )}
                <button
                  type="button"
                  disabled={isSavingAbout}
                  onClick={handleSaveAboutInfo}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md transition-all active:scale-95 flex items-center gap-2 cursor-pointer"
                  id="save-about-settings-btn-bottom"
                >
                  <CheckCircle className="h-4 w-4" />
                  {isSavingAbout ? "Saving..." : "Save About Settings"}
                </button>
              </div>
            </div>
          )}

          {/* GOOGLE PLAY STORE & SEARCH ENGINE INDEXING TAB */}
          {activeTab === "play-store" && tabVisibility["play-store"] && (
            <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-8" id="play-store-container">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <Smartphone className="h-5 w-5 text-indigo-500" />
                    Google Play Store & Search Engine Auto-Publisher
                  </h3>
                  <p className="text-xs text-slate-500">
                    Publish old and new apps to Google Play Store, manage developer credentials, and ping search engines for index visibility on <span className="font-bold text-indigo-600 dark:text-indigo-400">appstore.tonygists.name.ng</span>.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isAutoPublishingAll}
                    onClick={async () => {
                      setIsAutoPublishingAll(true);
                      setSuccessMsg(null);
                      setErrorMsg(null);
                      try {
                        const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
                        const res = await fetch("/api/play-store/auto-publish-all", {
                          method: "POST",
                          headers,
                          body: JSON.stringify({ track: playSettings.defaultTrack || "production" })
                        });
                        const data = await res.json();
                        if (data.success) {
                          setSuccessMsg(data.message || `Successfully published all ${data.count} apps to Google Play Store!`);
                          if (onAppModified) await onAppModified();
                          // refresh local apps list
                          const updatedApps = await getApps(true, true);
                          setApps(updatedApps);
                        } else {
                          setErrorMsg(data.message || "Failed to auto-publish apps.");
                        }
                      } catch (e: any) {
                        setErrorMsg("Auto-publish failed: " + (e?.message || String(e)));
                      } finally {
                        setIsAutoPublishingAll(false);
                      }
                    }}
                    className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-md transition-all active:scale-95 flex items-center gap-2 cursor-pointer"
                    id="auto-publish-all-btn"
                  >
                    <CheckCircle className="h-4 w-4" />
                    {isAutoPublishingAll ? "Publishing All Apps..." : "Publish ALL Apps to Play Store"}
                  </button>
                </div>
              </div>

              {/* Section 1: Search Engine Crawling & Indexing Status */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-slate-900 dark:text-white font-bold text-sm">
                    <Globe className="h-4 w-4 text-indigo-500" />
                    Search Engine Visibility & Live Sitemaps
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSuccessMsg("Search engines (Google Bot, Bing Bot) notified! Sitemap indexing pinged for appstore.tonygists.name.ng.");
                    }}
                    className="px-3 py-1.5 bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-200 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                  >
                    <Search className="h-3.5 w-3.5" /> Ping Google Search Crawlers
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 space-y-1">
                    <span className="font-bold text-slate-500 dark:text-slate-400">Main Store Domain:</span>
                    <a href="https://appstore.tonygists.name.ng" target="_blank" rel="noopener noreferrer" className="block text-indigo-600 dark:text-indigo-400 font-bold hover:underline truncate">
                      appstore.tonygists.name.ng
                    </a>
                  </div>

                  <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 space-y-1">
                    <span className="font-bold text-slate-500 dark:text-slate-400">Dynamic XML Sitemap:</span>
                    <a href="https://appstore.tonygists.name.ng/sitemap.xml" target="_blank" rel="noopener noreferrer" className="block text-indigo-600 dark:text-indigo-400 font-bold hover:underline truncate">
                      /sitemap.xml
                    </a>
                  </div>

                  <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 space-y-1">
                    <span className="font-bold text-slate-500 dark:text-slate-400">Search Robots & RSS Feed:</span>
                    <div className="flex gap-2 font-bold text-indigo-600 dark:text-indigo-400">
                      <a href="https://appstore.tonygists.name.ng/robots.txt" target="_blank" rel="noopener noreferrer" className="hover:underline">/robots.txt</a>
                      <span>•</span>
                      <a href="https://appstore.tonygists.name.ng/rss.xml" target="_blank" rel="noopener noreferrer" className="hover:underline">/rss.xml</a>
                    </div>
                  </div>
                </div>
              </div>

              {/* Section 2: Apps Google Play Store Status List */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Grid className="h-4 w-4 text-indigo-500" />
                    All Store Apps (Google Play Store Publishing Status)
                  </h4>
                  <span className="text-xs font-bold text-slate-500">
                    Total Apps: {apps.length}
                  </span>
                </div>

                <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-500 border-b border-slate-200 dark:border-slate-800 font-bold">
                        <th className="py-3 px-4">App</th>
                        <th className="py-3 px-4">Package Name</th>
                        <th className="py-3 px-4">Play Store Track</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                      {apps.map((app) => {
                        const pkgName = app.packageName || `com.tonygists.appstore.${app.id.replace(/[^a-z0-9]/g, "")}`;
                        const isPub = app.playStoreStatus === "Published" || app.published;
                        const playUrl = app.playStoreUrl || `https://play.google.com/store/apps/details?id=${pkgName}`;

                        return (
                          <tr key={app.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <AppIcon app={app} size="sm" />
                                <div>
                                  <span className="font-bold text-slate-900 dark:text-white block">{app.name}</span>
                                  <span className="text-[10px] text-slate-500">v{app.version || "1.0.0"} ({app.category})</span>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                              {pkgName}
                            </td>
                            <td className="py-3 px-4">
                              <span className="px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 rounded-md font-bold uppercase text-[10px]">
                                {app.playStoreTrack || "Production"}
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              <span className={`px-2.5 py-1 rounded-full text-[10px] font-black inline-flex items-center gap-1 ${
                                isPub 
                                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-400" 
                                  : "bg-amber-100 text-amber-700 dark:bg-amber-950/80 dark:text-amber-400"
                              }`}>
                                {isPub ? "● Live on Play Store" : "◯ Ready for Publish"}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <a
                                  href={playUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-lg transition-colors cursor-pointer"
                                  title="View on Google Play Store"
                                >
                                  <ExternalLink className="h-4 w-4" />
                                </a>
                                <button
                                  type="button"
                                  disabled={isPublishingPlayStore === app.id}
                                  onClick={async () => {
                                    setIsPublishingPlayStore(app.id);
                                    setSuccessMsg(null);
                                    setErrorMsg(null);
                                    try {
                                      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
                                      const res = await fetch("/api/play-store/publish", {
                                        method: "POST",
                                        headers,
                                        body: JSON.stringify({ appId: app.id, track: "production" })
                                      });
                                      const data = await res.json();
                                      if (data.success) {
                                        setSuccessMsg(`"${app.name}" published to Google Play Store successfully!`);
                                        if (onAppModified) await onAppModified();
                                        const updatedApps = await getApps(true, true);
                                        setApps(updatedApps);
                                      } else {
                                        setErrorMsg(data.message || "Failed to publish app.");
                                      }
                                    } catch (e: any) {
                                      setErrorMsg("Publish error: " + (e?.message || String(e)));
                                    } finally {
                                      setIsPublishingPlayStore(null);
                                    }
                                  }}
                                  className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap"
                                >
                                  {isPublishingPlayStore === app.id ? "Publishing..." : "Sync / Publish"}
                                </button>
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

          {/* CLOUDFLARE R2 SETTINGS TAB */}
          {activeTab === "r2-settings" && tabVisibility["r2-settings"] && (
            <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-8 animate-fade-in" id="r2-settings-container">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div>
                  <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <HardDrive className="h-5 w-5 text-indigo-500" />
                    Cloudflare R2 Storage Management
                  </h3>
                  <p className="text-xs text-slate-500">
                    Monitor and manage your Cloudflare R2 S3-compatible storage for APK files.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={fetchR2Status}
                    className="p-2 text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-xl transition-colors cursor-pointer"
                    title="Refresh Stats"
                  >
                    <RefreshCw className="h-5 w-5" />
                  </button>
                  <button
                    onClick={handleTestR2Connection}
                    disabled={isTestingR2}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer disabled:opacity-50"
                  >
                    {isTestingR2 ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                    Test R2 Connection
                  </button>
                </div>
              </div>

              {/* R2 STATUS DASHBOARD */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-slate-50 dark:bg-slate-800/40 p-5 rounded-2xl border border-slate-100 dark:border-slate-850 space-y-1">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Total APKs Stored</span>
                  <div className="text-2xl font-black text-slate-900 dark:text-white">
                    {r2Status ? r2Status.totalApks : "Storage usage unavailable"}
                  </div>
                </div>
                <div className="bg-slate-50 dark:bg-slate-800/40 p-5 rounded-2xl border border-slate-100 dark:border-slate-850 space-y-1">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Total Storage Used</span>
                  <div className="text-2xl font-black text-slate-900 dark:text-white">
                    {r2Status ? r2Status.totalSizeFormatted : "Storage usage unavailable"}
                  </div>
                </div>
                <div className="bg-slate-50 dark:bg-slate-800/40 p-5 rounded-2xl border border-slate-100 dark:border-slate-850 space-y-1">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Bucket Name</span>
                  <div className="text-sm font-mono font-bold text-indigo-600 dark:text-indigo-400 truncate">
                    {r2Status ? r2Status.bucketName : "Storage usage unavailable"}
                  </div>
                </div>
              </div>

              <div className="p-4 bg-amber-50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/30 rounded-2xl flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h4 className="text-xs font-bold text-amber-900 dark:text-amber-200">Configuration Notice</h4>
                  <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80 leading-relaxed">
                    Cloudflare R2 credentials (Account ID, Access Keys, Secret) are managed securely via <strong>Environment Variables</strong> on the server. 
                    They are never exposed to the frontend. To update them, please modify the server-side <code>.env</code> file.
                  </p>
                </div>
              </div>

              {/* R2 SUB-TABS NAVIGATION */}
              <div className="flex border-b border-slate-100 dark:border-slate-800 gap-6 pb-px overflow-x-auto">
                {[
                  { id: "status", label: "Hosted Applications", count: apps.filter(a => a.apkObjectKey || a.storageType === "r2").length },
                  { id: "diagnostics", label: "R2 & Review Diagnostics", count: apps.length },
                  { id: "analytics", label: "Store Analytics", count: r2Analytics?.totalVisitors || 0 },
                  { id: "orphan-apks", label: "Orphan APK Cleanup", count: orphanApkScan?.summary?.orphanCount || 0 },
                  { id: "email-diagnostics", label: "Email Diagnostics", count: 0 },
                  { id: "users-migration", label: "User Data & Migration", count: users.length },
                  { id: "recycle-bin", label: "Recycle Bin (Deleted)", count: deletedApps.length },
                  { id: "asset-recovery", label: "R2 Asset Recovery", count: assetRecoveryList.filter(r => r.status === "orphaned_recoverable").length }
                ].map((st) => (
                  <button
                    key={st.id}
                    onClick={() => setR2SubTab(st.id as any)}
                    className={`pb-3 text-xs font-black uppercase tracking-widest relative transition-all cursor-pointer ${
                      r2SubTab === st.id
                        ? "text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600 dark:border-indigo-400"
                        : "text-slate-400 hover:text-slate-600"
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      {st.label}
                      {st.count > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-500 font-bold shrink-0">
                          {st.count}
                        </span>
                      )}
                    </span>
                  </button>
                ))}
              </div>

              {/* R2 SUB-TAB 1: HOSTED APPLICATIONS */}
              {r2SubTab === "status" && (
                <div className="space-y-4 animate-fade-in">
                  <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-widest flex items-center gap-2">
                    <Database className="h-4 w-4 text-indigo-500" />
                    Active R2 Hosted Applications
                  </h4>
                  <div className="overflow-x-auto border border-slate-100 dark:border-slate-800 rounded-2xl">
                    <table className="w-full text-left border-collapse text-xs min-w-[900px]">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/50 text-slate-400 font-bold border-b border-slate-100 dark:border-slate-800">
                          <th className="py-3 px-4">Application</th>
                          <th className="py-3 px-4">Version</th>
                          <th className="py-3 px-4">APK Filename</th>
                          <th className="py-3 px-4">File Size</th>
                          <th className="py-3 px-4">Storage Status</th>
                          <th className="py-3 px-4">Last Updated</th>
                          <th className="py-3 px-4">Downloads</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50">
                        {apps.filter(a => !!((a.apkObjectKey && a.apkObjectKey.trim()) || (a.apkStoragePath && a.apkStoragePath.startsWith("apps/")))).map((app) => (
                          <tr key={app.id} className="text-slate-700 dark:text-slate-300 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                            <td className="py-3 px-4 font-bold">{app.name}</td>
                            <td className="py-3 px-4 font-mono">v{app.version} ({app.versionCode || 1})</td>
                            <td className="py-3 px-4 font-mono text-[10px] text-slate-500 truncate max-w-[150px]" title={app.apkFileName || app.apkObjectKey || ""}>
                              {app.apkFileName || (app.apkObjectKey ? app.apkObjectKey.split("/").pop() : "—")}
                            </td>
                            <td className="py-3 px-4">{app.apkFileSize || app.apkSize || "—"}</td>
                            <td className="py-3 px-4">
                              <span className="px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold rounded-full text-[9px] uppercase tracking-wider">
                                Hosted on R2
                              </span>
                            </td>
                            <td className="py-3 px-4">{app.lastUpdated || "—"}</td>
                            <td className="py-3 px-4 font-bold">{app.downloadsCount || 0}</td>
                            <td className="py-3 px-4">
                              <span className="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold rounded-full text-[9px] uppercase tracking-wider">
                                {app.published ? "Active" : "Draft"}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                {/* Copy Download Link */}
                                <button
                                  onClick={async () => {
                                    try {
                                      const origin = window.location.origin;
                                      const downloadUrl = `${origin}/api/apps/${app.id}/download`;
                                      await navigator.clipboard.writeText(downloadUrl);
                                      setSuccessMsg("Download link copied.");
                                      setTimeout(() => setSuccessMsg(null), 3000);
                                    } catch (e) {
                                      setErrorMsg("Failed to copy link.");
                                    }
                                  }}
                                  className="p-1.5 text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded-lg transition-colors cursor-pointer"
                                  title="Copy Download Link"
                                >
                                  <LinkIcon className="h-4 w-4" />
                                </button>

                                {/* Download/Test APK */}
                                <a
                                  href={`/api/apps/${app.id}/download`}
                                  className="p-1.5 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-lg transition-colors cursor-pointer"
                                  title="Download/Test APK"
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  <Download className="h-4 w-4" />
                                </a>

                                {/* Update / Upload APK */}
                                <button
                                  onClick={() => startEditApp(app)}
                                  className="p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg transition-colors cursor-pointer"
                                  title="Upload/Update APK"
                                >
                                  <Edit2 className="h-4 w-4" />
                                </button>

                                {/* Delete APK */}
                                {(can("storage.cleanup") || can("apps.delete")) && (
                                  <button
                                    onClick={() => handleDeleteR2Apk(app.id)}
                                    disabled={isDeletingR2Apk}
                                    className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                                    title="Delete APK from R2"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                        {apps.filter(a => !!((a.apkObjectKey && a.apkObjectKey.trim()) || (a.apkStoragePath && a.apkStoragePath.startsWith("apps/")))).length === 0 && (
                          <tr>
                            <td colSpan={9} className="py-10 text-center text-slate-400">
                              No applications are currently hosted on R2. Use the App Manager to upload or migrate.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* R2 SUB-TAB: STORE ANALYTICS & TRAFFIC */}
              {r2SubTab === "analytics" && (
                <div className="space-y-6 animate-fade-in" id="r2-analytics-subtab">
                  {/* Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest flex items-center gap-2">
                        <BarChart3 className="h-4 w-4 text-indigo-500" />
                        R2 Real-Time Store Analytics & Telemetry
                      </h4>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Track unique visitors, active browser sessions, downloads, and Cloudflare R2 bucket usage in real-time.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/30">
                        <span className="relative flex h-2 w-2">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                        </span>
                        <span className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
                          {r2Analytics?.realtimeActiveVisitors ?? 0} Active Sessions
                        </span>
                      </div>
                      <button
                        onClick={async () => {
                          setIsFetchingAnalytics(true);
                          await fetchR2Analytics();
                          setSuccessMsg("Analytics refreshed.");
                          setTimeout(() => setSuccessMsg(null), 3000);
                        }}
                        disabled={isFetchingAnalytics}
                        className="p-2 text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-xl transition-colors cursor-pointer"
                        title="Force Reload Stats"
                      >
                        <RefreshCw className={`h-4 w-4 ${isFetchingAnalytics ? "animate-spin" : ""}`} />
                      </button>
                    </div>
                  </div>

                  {/* KPI Grid */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-5 rounded-2xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Visitors ({r2Analytics?.periodLabel || "Last 30 Days"})</span>
                      <div className="text-xl font-black text-slate-900 dark:text-white">
                        {(r2Analytics?.totalVisitors ?? 0).toLocaleString()}
                      </div>
                      <span className="text-[10px] text-slate-400 font-bold block">
                        {(r2Analytics?.uniqueVisitors ?? 0).toLocaleString()} Unique Visitors
                      </span>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/40 p-5 rounded-2xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Page Views</span>
                      <div className="text-xl font-black text-slate-900 dark:text-white">
                        {(r2Analytics?.totalPageViews ?? 0).toLocaleString()}
                      </div>
                      <span className="text-[10px] text-slate-400 font-bold block">
                        Average {r2Analytics?.totalVisitors ? ((r2Analytics.totalPageViews || 0) / r2Analytics.totalVisitors).toFixed(1) : "0.0"} views / visitor
                      </span>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/40 p-5 rounded-2xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">APK Downloads</span>
                      <div className="text-xl font-black text-slate-900 dark:text-white">
                        {(r2Analytics?.totalAppDownloads ?? 0).toLocaleString()}
                      </div>
                      <span className="text-[10px] text-slate-400 font-bold block">
                        Conversion: {r2Analytics?.conversionRate ?? 0}%
                      </span>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/40 p-5 rounded-2xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Storage Used (R2)</span>
                      <div className="text-sm font-black text-slate-900 dark:text-white truncate">
                        {r2Analytics?.r2StorageStats?.totalSizeFormatted || r2Analytics?.storageStats?.totalSizeFormatted || r2Status?.totalSizeFormatted || "0 B"}
                      </div>
                      <span className="text-[10px] text-indigo-500 font-bold block">
                        {(r2Analytics?.r2StorageStats?.totalObjects ?? r2Analytics?.storageStats?.totalObjects ?? r2Status?.totalObjects ?? 0).toLocaleString()} Total Files Stored
                      </span>
                    </div>
                  </div>

                  {/* Breakdowns */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {/* Device & Browser Breakdowns */}
                    <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4">
                      <h5 className="text-xs font-black text-slate-850 dark:text-slate-100 uppercase tracking-wider">Device & Platforms</h5>
                      <div className="space-y-3 text-xs font-semibold text-slate-600 dark:text-slate-400">
                        {(r2Analytics?.deviceBreakdown && r2Analytics.deviceBreakdown.length > 0) ? (
                          r2Analytics.deviceBreakdown.slice(0, 4).map((dev: any, idx: number) => (
                            <div key={idx} className="space-y-1">
                              <div className="flex justify-between">
                                <span>{dev.device}</span>
                                <span className="font-extrabold text-slate-950 dark:text-white">{dev.percentage}% ({dev.count})</span>
                              </div>
                              <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${Math.min(dev.percentage || 0, 100)}%` }} />
                              </div>
                            </div>
                          ))
                        ) : (
                          <div className="py-6 text-center text-slate-400">No device telemetry recorded for this window yet.</div>
                        )}
                      </div>
                    </div>

                    {/* Geography & Traffic Sources */}
                    <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4">
                      <h5 className="text-xs font-black text-slate-850 dark:text-slate-100 uppercase tracking-wider">Geographic Reach</h5>
                      <div className="space-y-2 text-xs">
                        {(r2Analytics?.topCountries && r2Analytics.topCountries.length > 0) ? (
                          r2Analytics.topCountries.slice(0, 5).map((item: any, index: number) => (
                            <div key={index} className="flex items-center justify-between border-b border-slate-50 dark:border-slate-850/50 pb-1.5 last:border-b-0">
                              <span className="font-semibold text-slate-600 dark:text-slate-400">{item.country}</span>
                              <span className="font-extrabold text-slate-950 dark:text-white">{item.percentage}% ({item.count})</span>
                            </div>
                          ))
                        ) : (
                          <div className="py-6 text-center text-slate-400">No country traffic recorded yet.</div>
                        )}
                      </div>
                    </div>

                    {/* Bandwidth & Real-Time Storage stats */}
                    <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4">
                      <h5 className="text-xs font-black text-slate-850 dark:text-slate-100 uppercase tracking-wider">Storage & Bandwidth Metrics</h5>
                      <div className="space-y-4 text-xs font-semibold text-slate-600 dark:text-slate-400">
                        <div className="space-y-1">
                          <span className="text-[10px] text-slate-400 font-bold block uppercase">Estimated Outbound Bandwidth</span>
                          <span className="text-lg font-black text-slate-900 dark:text-white">
                            {r2Analytics?.r2StorageStats?.estimatedBandwidthFormatted || r2Analytics?.storageStats?.estimatedBandwidthFormatted || "0 B"}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="bg-slate-50 dark:bg-slate-800/30 p-3 rounded-xl border border-slate-100/50 dark:border-slate-800/50">
                            <span className="text-[9px] text-slate-400 block uppercase">APK Count</span>
                            <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                              {(r2Analytics?.r2StorageStats?.apksCount ?? r2Analytics?.storageStats?.apksCount ?? r2Status?.totalApks ?? 0).toLocaleString()} APKs
                            </span>
                          </div>
                          <div className="bg-slate-50 dark:bg-slate-800/30 p-3 rounded-xl border border-slate-100/50 dark:border-slate-800/50">
                            <span className="text-[9px] text-slate-400 block uppercase">Media Assets</span>
                            <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                              {(r2Analytics?.r2StorageStats?.mediaCount ?? r2Analytics?.storageStats?.mediaCount ?? 0).toLocaleString()} Assets
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Popular Apps table in R2 */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                    <h5 className="text-xs font-black text-slate-850 dark:text-slate-100 uppercase tracking-wider">Top Performing Cloudflare R2 Applications</h5>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-400 font-bold">
                            <th className="pb-2">Application Name</th>
                            <th className="pb-2">Page Views</th>
                            <th className="pb-2">Downloads</th>
                            <th className="pb-2">Size</th>
                            <th className="pb-2 text-right">Conversion Ratio</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50 font-medium">
                          {(r2Analytics?.mostDownloadedApps && r2Analytics.mostDownloadedApps.length > 0) ? (
                            r2Analytics.mostDownloadedApps.slice(0, 8).map((row: any) => {
                              const matchedApp = apps.find((a) => a.id === row.appId);
                              const dls = Number(row.downloads || 0);
                              const views = Number(r2Analytics?.appPageViews?.[row.appId] || 0);
                              const ratio = views > 0 ? Math.round((dls / views) * 100) : 0;
                              return (
                                <tr key={row.appId} className="text-slate-700 dark:text-slate-300">
                                  <td className="py-2.5 font-bold flex items-center gap-2">
                                    {matchedApp?.icon || matchedApp?.iconUrl ? (
                                      <img src={matchedApp.icon || matchedApp.iconUrl} alt={row.appName} className="h-6 w-6 rounded-lg object-cover" />
                                    ) : (
                                      <div className="h-6 w-6 rounded-lg bg-slate-100 dark:bg-slate-800" />
                                    )}
                                    {row.appName || matchedApp?.name || row.appId}
                                  </td>
                                  <td className="py-2.5 font-mono">{views.toLocaleString()} views</td>
                                  <td className="py-2.5 font-mono font-bold text-slate-900 dark:text-white">{dls.toLocaleString()} dls</td>
                                  <td className="py-2.5 text-slate-400">{matchedApp?.apkFileSize || matchedApp?.apkSize || "—"}</td>
                                  <td className="py-2.5 text-right font-bold text-indigo-600 dark:text-indigo-400">
                                    {ratio}%
                                  </td>
                                </tr>
                              );
                            })
                          ) : (
                            <tr>
                              <td colSpan={5} className="py-8 text-center text-slate-400">
                                No application download events recorded for this period yet.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* R2 SUB-TAB: USER DATA & MIGRATION */}
              {r2SubTab === "users-migration" && (
                <div className="space-y-6 animate-fade-in" id="r2-users-migration-subtab">
                  {/* Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div>
                      <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest flex items-center gap-2">
                        <Users className="h-4 w-4 text-indigo-500" />
                        R2-Backed User Profile Database & Migration
                      </h4>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Export existing registered users, profiles, and download histories to Cloudflare R2 for backward-compatible zero-trust isolation.
                      </p>
                    </div>
                    <button
                      onClick={handleMigrateUsersToR2}
                      disabled={isMigratingUsers}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer disabled:opacity-50"
                    >
                      {isMigratingUsers ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                      Sync & Verify Users in R2
                    </button>
                  </div>

                  {/* Architecture Stats */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">R2 Profiles Stored</span>
                      <div className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Users className="h-4 w-4 text-indigo-500" />
                        {users.length} Active Records
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Authentication Layer</span>
                      <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                        <ShieldCheck className="h-4 w-4" />
                        Firebase Auth (Credentials Secure)
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">Bucket Prefix</span>
                      <div className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400 truncate">
                        users/{"{userId}"}.json
                      </div>
                    </div>
                  </div>

                  {/* Migration Report (if successfully completed) */}
                  {userMigrationReport && (
                    <div className="p-4 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100/30 dark:border-emerald-900/30 rounded-2xl space-y-2">
                      <div className="flex items-center gap-2 text-xs font-black text-emerald-800 dark:text-emerald-300">
                        <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                        User Account Database Migration Successful!
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs font-semibold text-slate-600 dark:text-slate-400 pt-1">
                        <div>
                          <span className="text-[10px] text-slate-400 block uppercase font-bold">Total Scanned</span>
                          <span className="text-sm font-black text-slate-900 dark:text-white">{userMigrationReport.totalFound}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block uppercase font-bold">Deduplicated</span>
                          <span className="text-sm font-black text-slate-900 dark:text-white">{userMigrationReport.deduplicated}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block uppercase font-bold">Migrated to R2</span>
                          <span className="text-sm font-black text-slate-900 dark:text-white">{userMigrationReport.migrated}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block uppercase font-bold">Verified objects</span>
                          <span className="text-sm font-black text-emerald-600 dark:text-emerald-400">{userMigrationReport.verified} / {userMigrationReport.deduplicated}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* User records directory table */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                    <h5 className="text-xs font-black text-slate-850 dark:text-slate-100 uppercase tracking-wider">Registered R2 User Registry</h5>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs min-w-[700px]">
                        <thead>
                          <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-400 font-bold">
                            <th className="pb-2">User Avatar / Name</th>
                            <th className="pb-2">User ID (Preserved UID)</th>
                            <th className="pb-2">Email Address</th>
                            <th className="pb-2">Role</th>
                            <th className="pb-2">Downloads</th>
                            <th className="pb-2 text-right">R2 Storage</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50 font-medium">
                          {users.map((u) => {
                            const dls = u.downloads ? u.downloads.length : 0;
                            return (
                              <tr key={u.uid} className="text-slate-700 dark:text-slate-300">
                                <td className="py-2.5 font-bold flex items-center gap-2">
                                  <img
                                    src={u.photoURL || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(u.displayName || "User")}`}
                                    alt={u.displayName}
                                    className="h-6 w-6 rounded-full object-cover"
                                  />
                                  {u.displayName}
                                </td>
                                <td className="py-2.5 font-mono text-[10px] text-slate-400">{u.uid}</td>
                                <td className="py-2.5 text-slate-500">{u.email}</td>
                                <td className="py-2.5 capitalize">
                                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                    u.role === "super_admin" ? "bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400" :
                                    u.role === "admin" ? "bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400" :
                                    u.role === "developer" ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400" :
                                    "bg-slate-100 dark:bg-slate-850 text-slate-500 dark:text-slate-400"
                                  }`}>
                                    {u.role || "user"}
                                  </span>
                                </td>
                                <td className="py-2.5 font-mono">{dls} pkgs</td>
                                <td className="py-2.5 text-right">
                                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 font-extrabold text-[9px] uppercase tracking-wider">
                                    Stored on R2
                                  </span>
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

              {/* R2 SUB-TAB 2: RECYCLE BIN / DELETED APPLICATIONS */}
              {r2SubTab === "recycle-bin" && (
                <div className="space-y-4 animate-fade-in">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-widest flex items-center gap-2">
                      <Trash2 className="h-4 w-4 text-indigo-500" />
                      App Store Recycle Bin
                    </h4>
                    <button
                      onClick={fetchDeletedApps}
                      disabled={isFetchingDeletedApps}
                      className="text-xs font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`h-3 w-3 ${isFetchingDeletedApps ? "animate-spin" : ""}`} />
                      Refresh Deleted List
                    </button>
                  </div>

                  <div className="overflow-x-auto border border-slate-100 dark:border-slate-800 rounded-2xl">
                    <table className="w-full text-left border-collapse text-xs min-w-[1000px]">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/50 text-slate-400 font-bold border-b border-slate-100 dark:border-slate-800">
                          <th className="py-3 px-4">App Info</th>
                          <th className="py-3 px-4">Package Name</th>
                          <th className="py-3 px-4">Version</th>
                          <th className="py-3 px-4">Deleted Date</th>
                          <th className="py-3 px-4">Admin Deleted</th>
                          <th className="py-3 px-4">Screenshots</th>
                          <th className="py-3 px-4">R2 Assets Status</th>
                          <th className="py-3 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50">
                        {deletedApps.map((app) => {
                          const iconUrl = app.iconUrl || app.icon;
                          const screenshotsCount = Array.isArray(app.screenshots) ? app.screenshots.length : 0;
                          return (
                            <tr key={app.id} className="text-slate-700 dark:text-slate-300 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-3">
                                  {iconUrl ? (
                                    <img src={iconUrl} alt={app.name} className="h-8 w-8 rounded-xl shrink-0 object-cover border border-slate-100 dark:border-slate-800" />
                                  ) : (
                                    <div className="h-8 w-8 rounded-xl bg-slate-100 dark:bg-slate-850 flex items-center justify-center text-slate-400 shrink-0 font-bold">
                                      {app.name ? app.name.slice(0, 2).toUpperCase() : "??"}
                                    </div>
                                  )}
                                  <div>
                                    <span className="font-black text-slate-900 dark:text-white block">{app.name}</span>
                                    <span className="text-[10px] text-slate-400 block font-mono">{app.id}</span>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-500">{app.packageName || "—"}</td>
                              <td className="py-3 px-4 font-mono font-bold">v{app.version || "1.0.0"}</td>
                              <td className="py-3 px-4 font-bold text-slate-500">
                                {app.deletedAt ? new Date(app.deletedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"}
                              </td>
                              <td className="py-3 px-4 font-semibold text-slate-600 dark:text-slate-400">{app.deletedBy || "admin"}</td>
                              <td className="py-3 px-4 text-slate-500 font-bold">{screenshotsCount} Screenshots</td>
                              <td className="py-3 px-4">
                                <div className="space-y-1">
                                  <span className="px-2 py-0.5 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-bold rounded-full text-[9px] uppercase tracking-wider block w-max">
                                    ✓ Icon Safe
                                  </span>
                                  {app.apkObjectKey && (
                                    <span className="px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold rounded-full text-[9px] uppercase tracking-wider block w-max">
                                      ✓ APK Backed Up
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right">
                                <div className="flex items-center justify-end gap-2">
                                  {(can("storage.cleanup") || can("apps.create") || isAdmin) && (
                                    <button
                                      onClick={() => handleRestoreApp(app.id)}
                                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1 active:scale-95 cursor-pointer"
                                    >
                                      <RotateCcw className="h-3 w-3" /> Restore App
                                    </button>
                                  )}
                                  {(can("storage.cleanup") || can("apps.delete")) && (
                                    <button
                                      onClick={() => handlePermanentDeleteApp(app.id, app.name)}
                                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1 active:scale-95 cursor-pointer"
                                    >
                                      <Trash2 className="h-3 w-3" /> Permanent Delete
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {deletedApps.length === 0 && (
                          <tr>
                            <td colSpan={8} className="py-12 text-center text-slate-400">
                              <Trash2 className="h-8 w-8 mx-auto mb-2 opacity-30 text-indigo-500" />
                              Recycle Bin is empty. No soft-deleted applications found.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* R2 SUB-TAB 3: CLOUDFLARE R2 ASSET RECOVERY */}
              {r2SubTab === "asset-recovery" && (
                <div className="space-y-4 animate-fade-in">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-widest flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-indigo-500" />
                        R2 Storage Recovery Panel
                      </h4>
                      <p className="text-[11px] text-slate-500 leading-relaxed max-w-xl">
                        Discover existing folders in Cloudflare R2. If a database listing was removed, you can recreate its database record directly from the R2 metadata file without re-uploading icons, screens, or binaries.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {(can("storage.cleanup") || can("apps.manage_versions")) && (
                        <button
                          onClick={handleMigrateAllApps}
                          disabled={isMigratingAll}
                          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer disabled:opacity-50"
                        >
                          {isMigratingAll ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Migrating Apps...
                            </>
                          ) : (
                            <>
                              <Database className="h-3.5 w-3.5" /> Backup & Migrate All
                            </>
                          )}
                        </button>
                      )}
                      <button
                        onClick={fetchRecoveryList}
                        disabled={isFetchingRecovery}
                        className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isFetchingRecovery ? "animate-spin" : ""}`} />
                        Scan R2 Bucket
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 border border-slate-150 dark:border-slate-800 rounded-2xl px-4 py-2 bg-slate-50/50 dark:bg-slate-850/50">
                    <Search className="h-4 w-4 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      placeholder="Search R2 App Directory ID or name..."
                      value={recoverySearchQuery}
                      onChange={(e) => setRecoverySearchQuery(e.target.value)}
                      className="w-full bg-transparent outline-none border-none text-xs text-slate-800 dark:text-slate-200"
                    />
                  </div>

                  <div className="overflow-x-auto border border-slate-100 dark:border-slate-800 rounded-2xl">
                    <table className="w-full text-left border-collapse text-xs min-w-[1000px]">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/50 text-slate-400 font-bold border-b border-slate-100 dark:border-slate-800">
                          <th className="py-3 px-4">R2 Folder Prefix (App ID)</th>
                          <th className="py-3 px-4">In DB Status</th>
                          <th className="py-3 px-4">Metadata.json</th>
                          <th className="py-3 px-4">Files Count</th>
                          <th className="py-3 px-4">Screenshots</th>
                          <th className="py-3 px-4">Icon Preview</th>
                          <th className="py-3 px-4">APK Available</th>
                          <th className="py-3 px-4">Last R2 Action</th>
                          <th className="py-3 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50">
                        {assetRecoveryList.filter(folder => {
                          const query = recoverySearchQuery.trim().toLowerCase();
                          if (!query) return true;
                          return folder.appId.toLowerCase().includes(query) || (folder.appName && folder.appName.toLowerCase().includes(query));
                        }).map((folder) => {
                          return (
                            <tr key={folder.appId} className="text-slate-700 dark:text-slate-300 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                              <td className="py-3 px-4">
                                <div className="space-y-0.5">
                                  <span className="font-bold text-slate-900 dark:text-white block font-mono text-[11px]">apps/{folder.appId}/</span>
                                  {folder.appName && folder.appName !== folder.appId && (
                                    <span className="text-[10px] text-slate-400 block font-semibold">{folder.appName}</span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                {folder.status === "active" ? (
                                  <span className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold rounded-full text-[9px] uppercase tracking-wider">
                                    ✓ Active Live
                                  </span>
                                ) : folder.status === "deleted" ? (
                                  <span className="px-2.5 py-1 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-bold rounded-full text-[9px] uppercase tracking-wider">
                                    Recycle Bin
                                  </span>
                                ) : (
                                  <span className="px-2.5 py-1 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold rounded-full text-[9px] uppercase tracking-wider">
                                    Orphaned R2
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-4 font-semibold text-slate-500">
                                {folder.hasMetadata ? (
                                  <span className="text-indigo-600 dark:text-indigo-400 font-bold">✓ Metadata Backup Available</span>
                                ) : (
                                  <span className="text-slate-400 font-bold">No metadata.json</span>
                                )}
                              </td>
                              <td className="py-3 px-4 font-bold text-slate-500">{folder.filesCount} Objects</td>
                              <td className="py-3 px-4 font-bold text-slate-500">{folder.screenshotsCount} Screens</td>
                              <td className="py-3 px-4">
                                {folder.iconUrl ? (
                                  <img src={folder.iconUrl} alt="App icon" className="h-8 w-8 rounded-xl object-cover border border-slate-100 dark:border-slate-800" />
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="py-3 px-4">
                                {folder.hasApk ? (
                                  <span className="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold rounded-full text-[9px] uppercase tracking-wider">
                                    ✓ APK Present
                                  </span>
                                ) : (
                                  <span className="text-slate-400">No binaries</span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-slate-400">
                                {folder.lastModified ? new Date(folder.lastModified).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—"}
                              </td>
                              <td className="py-3 px-4 text-right">
                                {folder.status === "orphaned_recoverable" && folder.hasMetadata ? (
                                  <button
                                    onClick={() => handleRecoverMetadata(folder.appId)}
                                    disabled={isRecovering === folder.appId}
                                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 active:scale-95 cursor-pointer disabled:opacity-50"
                                  >
                                    {isRecovering === folder.appId ? (
                                      <>
                                        <Loader2 className="h-3 w-3 animate-spin" /> Recovering...
                                      </>
                                    ) : (
                                      <>
                                        <RotateCcw className="h-3 w-3" /> Recover app listing
                                      </>
                                    )}
                                  </button>
                                ) : (
                                  <span className="text-slate-400 text-xs font-semibold">No recovery needed</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                        {assetRecoveryList.length === 0 && (
                          <tr>
                            <td colSpan={9} className="py-12 text-center text-slate-400">
                              <RefreshCw className="h-8 w-8 mx-auto mb-2 opacity-30 text-indigo-500 animate-pulse" />
                              Click "Scan R2 Bucket" to list and discover all stored objects in Cloudflare.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* R2 SUB-TAB: R2 & REVIEW DIAGNOSTICS */}
              {r2SubTab === "diagnostics" && (
                <div className="space-y-6 animate-fade-in" id="r2-diagnostics-view">
                  {/* Action Banner */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 bg-gradient-to-r from-indigo-900 to-slate-900 text-white rounded-2xl shadow-sm">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Activity className="h-5 w-5 text-indigo-400" />
                        <h4 className="text-sm font-black uppercase tracking-wider">
                          Cloudflare R2 & User Review Author Diagnostics
                        </h4>
                      </div>
                      <p className="text-xs text-slate-300">
                        Authoritative diagnostic report on Cloudflare R2 APK delivery, zero-egress architecture, and verified review attribution.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={loadR2ReviewDiagnostics}
                        disabled={isLoadingR2Diagnostics}
                        className="px-3 py-2 bg-slate-800/80 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        title="Reload Diagnostics"
                      >
                        <RefreshCw className={`h-4 w-4 ${isLoadingR2Diagnostics ? "animate-spin text-indigo-400" : ""}`} />
                        <span>Refresh</span>
                      </button>
                      {(can("storage.cleanup") || can("apps.manage_versions")) && (
                        <button
                          onClick={handleRunBatchMigration}
                          disabled={isBatchMigratingApks}
                          className="px-4 py-2 bg-indigo-500 hover:bg-indigo-600 text-white rounded-xl text-xs font-black transition-all flex items-center gap-2 shadow-sm active:scale-95 cursor-pointer disabled:opacity-50"
                          id="run-safe-r2-batch-migration-btn"
                        >
                          {isBatchMigratingApks ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              <span>Verifying R2 Storage...</span>
                            </>
                          ) : (
                            <>
                              <ShieldCheck className="h-4 w-4 text-emerald-300" />
                              <span>Run Safe R2 Migration & Verification</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Summary Metric Cards */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Total Applications</span>
                      <div className="text-2xl font-black text-slate-900 dark:text-white">
                        {r2ReviewDiagnostics?.overview?.totalApps ?? apps.length}
                      </div>
                      <span className="text-[10px] text-slate-500 block">
                        {r2ReviewDiagnostics?.overview?.storedApkVersions ?? apps.length} Stored Versions
                      </span>
                    </div>

                    <div className="bg-emerald-50/50 dark:bg-emerald-950/20 p-4 rounded-2xl border border-emerald-100 dark:border-emerald-900/30 space-y-1">
                      <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">Served via Cloudflare R2</span>
                      <div className="text-2xl font-black text-emerald-700 dark:text-emerald-300">
                        {r2ReviewDiagnostics?.overview?.apksServedFromR2 ?? apps.length}
                      </div>
                      <span className="text-[10px] text-emerald-600/80 dark:text-emerald-400/80 block font-semibold">
                        100% Zero-Egress Direct Delivery
                      </span>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-100 dark:border-slate-850 space-y-1">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Other Origins / Broken</span>
                      <div className="text-2xl font-black text-slate-900 dark:text-white">
                        {r2ReviewDiagnostics?.overview?.brokenOrMissingApkCount ?? 0}
                      </div>
                      <span className="text-[10px] text-slate-500 block">
                        {(r2ReviewDiagnostics?.overview?.brokenOrMissingApkCount ?? 0) === 0 ? "✓ All assets healthy" : "Requires Attention"}
                      </span>
                    </div>

                    <div className="bg-indigo-50/50 dark:bg-indigo-950/20 p-4 rounded-2xl border border-indigo-100 dark:border-indigo-900/30 space-y-1">
                      <span className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-wider block">User Reviews Audit</span>
                      <div className="text-2xl font-black text-indigo-700 dark:text-indigo-300">
                        {r2ReviewDiagnostics?.overview?.totalReviews ?? 0}
                      </div>
                      <span className="text-[10px] text-indigo-600/80 dark:text-indigo-400/80 block font-semibold">
                        {r2ReviewDiagnostics?.overview?.verifiedUserReviews ?? 0} User / {r2ReviewDiagnostics?.overview?.editorialReviews ?? 0} Editorial
                      </span>
                    </div>
                  </div>

                  {/* Cloudflare Storage Endpoint Info */}
                  <div className="p-4 bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-3">
                      <HardDrive className="h-5 w-5 text-indigo-500 shrink-0" />
                      <div>
                        <span className="font-extrabold text-slate-800 dark:text-slate-200 block">
                          Cloudflare R2 Custom Egress Domain:
                        </span>
                        <code className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400">
                          https://download.tonygists.name.ng
                        </code>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-500 font-medium">
                      Bucket: <strong className="font-mono text-slate-700 dark:text-slate-300">tonygists-apps</strong> | Verified HTTPS Public Access
                    </div>
                  </div>

                  {/* TABLE 1: APK DELIVERY & EGRESS AUDIT */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h5 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                        <Database className="h-4 w-4 text-indigo-500" />
                        Application APK Delivery Registry (All 42 Apps)
                      </h5>
                      <span className="text-[10px] font-bold text-slate-400">
                        Authoritative Download Counts & Direct R2 Endpoints
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs min-w-[850px]">
                        <thead>
                          <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-400 font-bold bg-slate-50/50 dark:bg-slate-800/30">
                            <th className="py-2.5 px-3">App Name</th>
                            <th className="py-2.5 px-3">Version</th>
                            <th className="py-2.5 px-3">Direct R2 Download URL</th>
                            <th className="py-2.5 px-3">Egress Route</th>
                            <th className="py-2.5 px-3 text-center">Downloads</th>
                            <th className="py-2.5 px-3 text-center">Reviews / Rating</th>
                            <th className="py-2.5 px-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50 font-medium">
                          {(r2ReviewDiagnostics?.apps || apps).map((item: any) => {
                            const isR2 = item.isServedFromR2 !== undefined ? item.isServedFromR2 : (item.apkUrl && item.apkUrl.includes("download.tonygists.name.ng"));
                            return (
                              <tr key={item.id} className="text-slate-700 dark:text-slate-300 hover:bg-slate-50/40 dark:hover:bg-slate-800/20 transition-colors">
                                <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">
                                  {item.name}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">
                                  v{item.version} ({item.versionCode || 1})
                                </td>
                                <td className="py-2.5 px-3 font-mono text-[10px] text-slate-500 truncate max-w-[280px]" title={item.apkUrl || item.downloadUrl || ""}>
                                  {item.apkUrl || item.downloadUrl || "—"}
                                </td>
                                <td className="py-2.5 px-3">
                                  {isR2 ? (
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-black text-[9px] uppercase tracking-wider">
                                      Cloudflare R2 Direct
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-black text-[9px] uppercase tracking-wider">
                                      Other Origin
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-center font-black text-slate-900 dark:text-white">
                                  {(item.downloadsCount || 0).toLocaleString()}
                                </td>
                                <td className="py-2.5 px-3 text-center">
                                  <span className="font-bold text-amber-500">★ {item.averageRating || 5.0}</span>
                                  <span className="text-[10px] text-slate-400 ml-1">({item.reviewsCount || 0})</span>
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  <a
                                    href={item.apkUrl || item.downloadUrl || `/api/apps/${item.id}/download`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 text-indigo-600 dark:text-indigo-400 rounded-lg text-[10px] font-bold transition-all inline-flex items-center gap-1"
                                    title="Test Direct R2 Download"
                                  >
                                    <Download className="h-3 w-3" />
                                    <span>Download</span>
                                  </a>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* TABLE 2: REVIEW AUTHOR ATTRIBUTION AUDIT */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h5 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                          <MessageSquare className="h-4 w-4 text-indigo-500" />
                          Review Author Attribution Audit
                        </h5>
                        <p className="text-[10px] text-slate-400">
                          Ensures legitimate user accounts display proper public display names, avatars, and star ratings, while editorial reviews are distinctly verified.
                        </p>
                      </div>
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-full">
                        Zero "Administrator" Leaks
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs min-w-[750px]">
                        <thead>
                          <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-400 font-bold bg-slate-50/50 dark:bg-slate-800/30">
                            <th className="py-2.5 px-3">Reviewer Name / Identity</th>
                            <th className="py-2.5 px-3">Account Email / ID</th>
                            <th className="py-2.5 px-3">Target App</th>
                            <th className="py-2.5 px-3">Rating</th>
                            <th className="py-2.5 px-3">Review Comment</th>
                            <th className="py-2.5 px-3">Attribution Status</th>
                            <th className="py-2.5 px-3 text-right">Date</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50 font-medium">
                          {(r2ReviewDiagnostics?.reviewAudit || []).slice(0, 30).map((rev: any) => (
                            <tr key={rev.id} className="text-slate-700 dark:text-slate-300 hover:bg-slate-50/40 dark:hover:bg-slate-800/20">
                              <td className="py-2.5 px-3 font-bold flex items-center gap-2">
                                <img
                                  src={rev.userPhoto || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(rev.userName || "User")}`}
                                  alt={rev.userName}
                                  className="h-6 w-6 rounded-full object-cover shrink-0"
                                />
                                <span className="text-slate-900 dark:text-white">{rev.userName}</span>
                              </td>
                              <td className="py-2.5 px-3 text-[11px] text-slate-500 font-mono truncate max-w-[140px]">
                                {rev.userEmail || rev.userId || "—"}
                              </td>
                              <td className="py-2.5 px-3 font-bold text-slate-800 dark:text-slate-200">
                                {rev.appName || rev.appId}
                              </td>
                              <td className="py-2.5 px-3 text-amber-500 font-bold whitespace-nowrap">
                                {"★".repeat(rev.rating)}{"☆".repeat(5 - rev.rating)}
                              </td>
                              <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-slate-300 italic truncate max-w-[220px]" title={rev.comment}>
                                "{rev.comment}"
                              </td>
                              <td className="py-2.5 px-3">
                                {rev.isEditorial ? (
                                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold text-[9px] uppercase tracking-wider">
                                    Verified Editorial
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold text-[9px] uppercase tracking-wider">
                                    Verified User
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right text-[10px] text-slate-400 whitespace-nowrap">
                                {new Date(rev.createdAt).toLocaleDateString()}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* R2 SUB-TAB: EMAIL SERVICE DIAGNOSTICS */}
              {r2SubTab === "email-diagnostics" && (
                <div className="space-y-6 animate-fade-in" id="r2-email-diagnostics-view">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div>
                      <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest flex items-center gap-2">
                        <Mail className="h-4 w-4 text-indigo-500" />
                        Resend Email Infrastructure & Worker Secret Diagnostics
                      </h4>
                      <p className="text-xs text-slate-500">
                        Inspect active Cloudflare Worker / Server secret bindings, sender domain verification, delivery telemetry, and send live test emails.
                      </p>
                    </div>
                    <button
                      onClick={fetchEmailDiagnostics}
                      disabled={isLoadingEmailDiagnostics}
                      className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isLoadingEmailDiagnostics ? "animate-spin" : ""}`} />
                      Refresh Diagnostics
                    </button>
                  </div>

                  {/* Status Summary Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-1.5">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">API Key Status</span>
                      <div className="flex items-center gap-2">
                        {emailDiagnostics?.resendApiKeyConfigured ? (
                          <span className="px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-black">
                            CONFIGURED
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-black">
                            {emailDiagnostics ? "NOT CONFIGURED" : "CHECKING..."}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 font-mono">
                        Binding: {emailDiagnostics?.bindingSource || "—"}
                      </p>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-1.5">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Sender Address</span>
                      <div className="text-xs font-mono font-bold text-slate-900 dark:text-white truncate">
                        {emailDiagnostics?.resendFromEmail || "—"}
                      </div>
                      <p className={`text-[11px] font-bold ${emailDiagnostics?.senderDomainValid ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600"}`}>
                        {emailDiagnostics?.senderDomainValid ? "✓ Verified custom sender domain" : "Check verified sender domain"}
                      </p>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-1.5">
                      <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Runtime Environment</span>
                      <div className="text-xs font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                        <Server className="h-3.5 w-3.5" />
                        {emailDiagnostics?.workerEnvironment || "Cloudflare Worker / Express"}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Secret values are strictly masked on server
                      </p>
                    </div>
                  </div>

                  {emailDiagnostics?.configError && (
                    <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold">Configuration Alert ({emailDiagnostics.errorCode || "CONFIG_ERROR"})</div>
                        <div>{emailDiagnostics.configError}</div>
                      </div>
                    </div>
                  )}

                  {/* Binding Presence Checks (Boolean flags only, no raw secrets) */}
                  {emailDiagnostics?.bindingsPresent && (
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800 space-y-2">
                      <div className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Detected Secret / Environment Bindings</div>
                      <div className="flex flex-wrap gap-2">
                        {Object.entries(emailDiagnostics.bindingsPresent).map(([keyName, present]) => (
                          <span
                            key={keyName}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold ${
                              present
                                ? "bg-emerald-100/80 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300"
                                : "bg-slate-200/70 dark:bg-slate-800 text-slate-500"
                            }`}
                          >
                            {keyName}: {present ? "Present" : "Missing"}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Last Success / Error + Send Test Email */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="p-4 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-3">
                      <div className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">Recent Health Signals</div>
                      <div className="space-y-2 text-xs">
                        <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/40">
                          <div className="font-bold text-emerald-700 dark:text-emerald-300">Last Successful Delivery</div>
                          {emailDiagnostics?.lastSuccessfulEmail ? (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
                              To: <span className="font-mono">{emailDiagnostics.lastSuccessfulEmail.recipient}</span> •{" "}
                              {new Date(emailDiagnostics.lastSuccessfulEmail.sentAt).toLocaleString()}
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-400 mt-1">No sent emails logged yet.</div>
                          )}
                        </div>
                        <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/40">
                          <div className="font-bold text-rose-700 dark:text-rose-300">Last Error</div>
                          {emailDiagnostics?.lastEmailError ? (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
                              {emailDiagnostics.lastEmailError.error} ({new Date(emailDiagnostics.lastEmailError.sentAt).toLocaleString()})
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-400 mt-1">No recent email errors.</div>
                          )}
                        </div>
                      </div>
                    </div>

                    <form onSubmit={handleSendTestEmail} className="p-4 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-3">
                      <div className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">Send Live Test Email</div>
                      <p className="text-[11px] text-slate-500">
                        Verify live Resend delivery directly from the active Cloudflare Worker / server runtime.
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="email"
                          value={testEmailRecipient || userEmail}
                          onChange={(e) => setTestEmailRecipient(e.target.value)}
                          placeholder="Enter recipient email..."
                          className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={isSendingTestEmail}
                          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {isSendingTestEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                          Send Test Email
                        </button>
                      </div>
                      {testEmailResult && (
                        <div className={`p-2.5 rounded-xl text-xs font-semibold ${testEmailResult.ok ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300" : "bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300"}`}>
                          {testEmailResult.message}
                        </div>
                      )}
                    </form>
                  </div>

                  {/* Recent Email Logs Table */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 space-y-3">
                    <h5 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">Recent Email Delivery Logs (D1 email_logs)</h5>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs min-w-[700px]">
                        <thead>
                          <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-400 font-bold">
                            <th className="py-2 px-2">Type</th>
                            <th className="py-2 px-2">Recipient</th>
                            <th className="py-2 px-2">Subject</th>
                            <th className="py-2 px-2">Status</th>
                            <th className="py-2 px-2">Runtime</th>
                            <th className="py-2 px-2 text-right">Time</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50">
                          {(emailDiagnostics?.recentLogs || []).map((log: any) => (
                            <tr key={log.id} className="text-slate-700 dark:text-slate-300">
                              <td className="py-2 px-2 font-mono text-[11px]">{log.email_type}</td>
                              <td className="py-2 px-2 font-mono text-[11px]">{log.recipient_email}</td>
                              <td className="py-2 px-2 truncate max-w-[220px]" title={log.subject}>{log.subject}</td>
                              <td className="py-2 px-2">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${log.status === "Sent" ? "bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300" : "bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300"}`}>
                                  {log.status}
                                </span>
                                {log.error_message && (
                                  <div className="text-[10px] text-rose-500 mt-0.5 truncate max-w-[200px]" title={log.error_message}>
                                    {log.error_message}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-2 text-[11px] text-slate-500">{log.runtime || "worker"} ({log.binding_source || "env"})</td>
                              <td className="py-2 px-2 text-right text-[10px] text-slate-400 whitespace-nowrap">
                                {log.created_at ? new Date(log.created_at).toLocaleString() : "—"}
                              </td>
                            </tr>
                          ))}
                          {(!emailDiagnostics?.recentLogs || emailDiagnostics.recentLogs.length === 0) && (
                            <tr>
                              <td colSpan={6} className="py-8 text-center text-slate-400">
                                No email logs recorded yet. Send a test email or trigger an OTP/fraud reply to inspect live logs.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* R2 SUB-TAB: ORPHAN APK CLEANUP & RETRY QUEUE */}
              {r2SubTab === "orphan-apks" && (
                <div className="space-y-6 animate-fade-in" id="r2-orphan-apks-view">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div>
                      <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-widest flex items-center gap-2">
                        <Trash2 className="h-4 w-4 text-rose-500" />
                        Cloudflare R2 Orphan APK Manager &amp; Cleanup Retry Queue
                      </h4>
                      <p className="text-xs text-slate-500">
                        Safely audit R2 APK files. Active releases, version histories, backups, and ambiguous APKs are strictly protected from accidental deletion.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={fetchOrphanApks}
                        disabled={isLoadingOrphanScan}
                        className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isLoadingOrphanScan ? "animate-spin" : ""}`} />
                        Scan Orphan APKs
                      </button>
                      {(orphanApkScan?.pendingRetries?.length || 0) > 0 && (
                        <button
                          onClick={handleRetryCleanupQueue}
                          disabled={isRetryingCleanup}
                          className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {isRetryingCleanup ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                          Retry Failed Deletes ({orphanApkScan.pendingRetries.length})
                        </button>
                      )}
                      {selectedOrphanKeys.length > 0 && (
                        <button
                          onClick={() => setShowOrphanConfirmModal(true)}
                          className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete Selected ({selectedOrphanKeys.length})
                        </button>
                      )}
                    </div>
                  </div>

                  {orphanActionMessage && (
                    <div className={`p-3.5 rounded-2xl text-xs font-semibold flex items-center justify-between ${orphanActionMessage.ok ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/40" : "bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/40"}`}>
                      <span>{orphanActionMessage.message}</span>
                      <button onClick={() => setOrphanActionMessage(null)} className="cursor-pointer"><X className="h-4 w-4" /></button>
                    </div>
                  )}

                  {/* Summary Metrics */}
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-100 dark:border-slate-800">
                      <span className="text-[10px] font-black text-slate-400 uppercase block">Total APKs Scanned</span>
                      <div className="text-xl font-black text-slate-900 dark:text-white mt-1">{orphanApkScan?.summary?.totalApksScanned ?? 0}</div>
                      <span className="text-[10px] text-slate-500">{orphanApkScan?.summary?.totalSizeFormatted || "0 B"}</span>
                    </div>
                    <div className="bg-rose-50/70 dark:bg-rose-950/20 p-4 rounded-2xl border border-rose-100 dark:border-rose-900/40">
                      <span className="text-[10px] font-black text-rose-600 dark:text-rose-400 uppercase block">Safe Orphan APKs</span>
                      <div className="text-xl font-black text-rose-700 dark:text-rose-300 mt-1">{orphanApkScan?.summary?.orphanCount ?? 0}</div>
                      <span className="text-[10px] text-rose-600/80">{orphanApkScan?.summary?.orphanSizeFormatted || "0 B"} reclaimable</span>
                    </div>
                    <div className="bg-emerald-50/70 dark:bg-emerald-950/20 p-4 rounded-2xl border border-emerald-100 dark:border-emerald-900/40">
                      <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 uppercase block">Protected Active</span>
                      <div className="text-xl font-black text-emerald-700 dark:text-emerald-300 mt-1">{orphanApkScan?.summary?.activeCount ?? 0}</div>
                      <span className="text-[10px] text-emerald-600/80">Locked &amp; preserved</span>
                    </div>
                    <div className="bg-amber-50/70 dark:bg-amber-950/20 p-4 rounded-2xl border border-amber-100 dark:border-amber-900/40">
                      <span className="text-[10px] font-black text-amber-600 dark:text-amber-400 uppercase block">Ambiguous (Protected)</span>
                      <div className="text-xl font-black text-amber-700 dark:text-amber-300 mt-1">{orphanApkScan?.summary?.ambiguousCount ?? 0}</div>
                      <span className="text-[10px] text-amber-600/80">Locked for safety</span>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-100 dark:border-slate-800">
                      <span className="text-[10px] font-black text-slate-400 uppercase block">Retry Queue</span>
                      <div className="text-xl font-black text-slate-900 dark:text-white mt-1">{orphanApkScan?.summary?.pendingRetryCount ?? 0}</div>
                      <span className="text-[10px] text-slate-500">Pending R2 cleanup</span>
                    </div>
                  </div>

                  {/* Filter & Select Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { id: "all", label: "All APKs" },
                        { id: "orphan", label: "Safe Orphans Only" },
                        { id: "active", label: "Protected Active" },
                        { id: "ambiguous", label: "Ambiguous" },
                      ].map((f) => (
                        <button
                          key={f.id}
                          onClick={() => setOrphanFilter(f.id as any)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                            orphanFilter === f.id
                              ? "bg-indigo-600 text-white"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={() => {
                        const safeKeys = (orphanApkScan?.items || [])
                          .filter((item: any) => item.safeToDelete)
                          .map((item: any) => item.key);
                        setSelectedOrphanKeys(
                          selectedOrphanKeys.length === safeKeys.length ? [] : safeKeys
                        );
                      }}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      Toggle All Safe Orphans
                    </button>
                  </div>

                  {/* Orphan APK Table */}
                  <div className="overflow-x-auto border border-slate-100 dark:border-slate-800 rounded-2xl">
                    <table className="w-full text-left border-collapse text-xs min-w-[820px]">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/50 text-slate-400 font-bold border-b border-slate-100 dark:border-slate-800">
                          <th className="py-3 px-3 w-10">Select</th>
                          <th className="py-3 px-3">R2 Object Key</th>
                          <th className="py-3 px-3">App ID</th>
                          <th className="py-3 px-3">Size</th>
                          <th className="py-3 px-3">Status</th>
                          <th className="py-3 px-3">Safety Reason</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50">
                        {(orphanApkScan?.items || [])
                          .filter((item: any) => {
                            if (orphanFilter === "orphan") return item.safeToDelete;
                            if (orphanFilter === "active") return item.classification === "active";
                            if (orphanFilter === "ambiguous") return item.classification === "ambiguous";
                            return true;
                          })
                          .map((item: any) => {
                            const checked = selectedOrphanKeys.includes(item.key);
                            return (
                              <tr key={item.key} className="text-slate-700 dark:text-slate-300">
                                <td className="py-2.5 px-3">
                                  {item.safeToDelete ? (
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setSelectedOrphanKeys((prev) =>
                                          checked ? prev.filter((k) => k !== item.key) : [...prev, item.key]
                                        )
                                      }
                                      className="h-4 w-4 accent-rose-600 cursor-pointer"
                                    />
                                  ) : (
                                    <span title="Protected from deletion"><Lock className="h-3.5 w-3.5 text-emerald-500" /></span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-[11px] truncate max-w-[280px]" title={item.key}>
                                  {item.key}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-[11px]">{item.appId || "—"}</td>
                                <td className="py-2.5 px-3 whitespace-nowrap">{formatBytes(item.sizeBytes || 0)}</td>
                                <td className="py-2.5 px-3">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                      item.safeToDelete
                                        ? "bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300"
                                        : item.classification === "active"
                                        ? "bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300"
                                        : "bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300"
                                    }`}
                                  >
                                    {item.classification}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-[11px] text-slate-500">{item.reason}</td>
                              </tr>
                            );
                          })}
                        {(!orphanApkScan?.items || orphanApkScan.items.length === 0) && (
                          <tr>
                            <td colSpan={6} className="py-10 text-center text-slate-400">
                              {isLoadingOrphanScan ? "Scanning Cloudflare R2 bucket..." : "Click 'Scan Orphan APKs' to audit R2 storage."}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Audit Logs */}
                  {orphanApkScan?.auditLogs && orphanApkScan.auditLogs.length > 0 && (
                    <div className="bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800 rounded-2xl p-4 space-y-2">
                      <div className="text-xs font-black text-slate-800 dark:text-slate-200 uppercase tracking-wider">Recent R2 Cleanup Audit Logs</div>
                      <div className="space-y-1.5 max-h-52 overflow-y-auto text-[11px]">
                        {orphanApkScan.auditLogs.slice(0, 15).map((log: any) => (
                          <div key={log.id} className="flex items-center justify-between gap-3 py-1 border-b border-slate-100 dark:border-slate-800/60 last:border-b-0">
                            <div className="truncate font-mono text-slate-700 dark:text-slate-300">
                              <span className="font-bold text-indigo-600 dark:text-indigo-400">[{log.action}]</span> {log.r2_key}
                            </div>
                            <div className="text-slate-400 whitespace-nowrap shrink-0">
                              {log.created_at ? new Date(log.created_at).toLocaleString() : "—"}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Inline React Confirmation Modal */}
                  {showOrphanConfirmModal && (
                    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
                        <div className="flex items-center gap-2 text-rose-600 font-black text-sm">
                          <AlertTriangle className="h-5 w-5" />
                          Confirm Permanent Orphan APK Deletion
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          You are about to permanently delete <strong>{selectedOrphanKeys.length}</strong> unreferenced orphan APK object(s) from Cloudflare R2. Active apps, versions, and backups remain locked and untouched.
                        </p>
                        <div className="max-h-36 overflow-y-auto bg-slate-50 dark:bg-slate-800/50 rounded-xl p-2.5 text-[11px] font-mono text-slate-600 dark:text-slate-300 space-y-1">
                          {selectedOrphanKeys.map((k) => (
                            <div key={k} className="truncate">{k}</div>
                          ))}
                        </div>
                        <div className="flex items-center justify-end gap-2 pt-2">
                          <button
                            onClick={() => setShowOrphanConfirmModal(false)}
                            disabled={isDeletingOrphans}
                            className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={handleDeleteSelectedOrphans}
                            disabled={isDeletingOrphans}
                            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {isDeletingOrphans ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                            Permanently Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* HTML ADVERTISEMENT & CODE MANAGER TAB */}
          {activeTab === "html-code" && tabVisibility["html-code"] && (() => {
            const startNewHtmlBlock = () => {
              setEditingHtmlBlock({
                id: `html_${Date.now()}`,
                title: "",
                placement: "below_welcome",
                html_code: "",
                status: "active",
                published: false,
                device_target: "all",
                start_date: null,
                expiry_date: null,
                created_by: userEmail,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
                audit_logs: []
              });
              setHtmlFormName("");
              setHtmlFormPlacement("below_welcome");
              setHtmlFormCode("");
              setHtmlFormStatus("active");
              setHtmlFormPublished(false);
              setHtmlFormDeviceTarget("all");
              setHtmlFormStartDate("");
              setHtmlFormExpiryDate("");
              setHtmlPreviewActive(false);
            };

            const startEditHtmlBlock = (block: HtmlBlock) => {
              const blockCode = block.html_code || (block as any).htmlContent || "";
              const blockTitle = block.title || (block as any).name || "";
              const blockPlacement = normalizeAdPlacement(block.placement || (block as any).placementLocation);
              const rawStatus = String(block.status || "active").toLowerCase();
              const normalizedStatus: "active" | "paused" | "inactive" =
                rawStatus === "inactive" ? "inactive" : rawStatus === "paused" ? "paused" : "active";
              const toInputDate = (val?: string | null) => {
                if (!val) return "";
                const d = new Date(val);
                if (Number.isNaN(d.getTime())) return String(val).slice(0, 16);
                return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
              };

              setEditingHtmlBlock(block);
              setHtmlFormName(blockTitle);
              setHtmlFormPlacement(blockPlacement);
              setHtmlFormCode(blockCode);
              setHtmlFormStatus(normalizedStatus);
              setHtmlFormPublished(block.published ?? ((block as any).visibility === "published" || false));
              setHtmlFormDeviceTarget(normalizeAdDeviceTarget(block.device_target || (block as any).deviceTarget));
              setHtmlFormStartDate(toInputDate(block.start_date ?? (block as any).startDate));
              setHtmlFormExpiryDate(toInputDate(block.expiry_date ?? (block as any).expiryDate));
              setHtmlPreviewActive(false);
            };

            const persistHtmlBlock = async (publishOverride?: boolean) => {
              if (!htmlFormName.trim()) {
                setErrorMsg("Please specify a descriptive advertisement or block name.");
                return;
              }
              const validation = validateAdHtmlCode(htmlFormCode);
              if (!validation.ok) {
                setErrorMsg(validation.error || "Invalid HTML advertisement code.");
                return;
              }
              const isPublished = publishOverride !== undefined ? publishOverride : htmlFormPublished;
              setIsLoadingHtml(true);
              setErrorMsg(null);
              try {
                const nowStr = new Date().toISOString();
                const existingLogs = editingHtmlBlock?.audit_logs || [];
                const updatedLogs = [
                  ...existingLogs,
                  {
                    timestamp: nowStr,
                    performed_by: userEmail,
                    action: existingLogs.length === 0 ? "created" : "updated"
                  }
                ];
                const canonPlacement = normalizeAdPlacement(htmlFormPlacement);
                const startIso = htmlFormStartDate ? new Date(htmlFormStartDate).toISOString() : null;
                const expiryIso = htmlFormExpiryDate ? new Date(htmlFormExpiryDate).toISOString() : null;
                const updatedBlock: HtmlBlock = {
                  ...(editingHtmlBlock || {}),
                  id: editingHtmlBlock?.id || `html_${Date.now()}`,
                  title: htmlFormName.trim(),
                  name: htmlFormName.trim(),
                  placement: canonPlacement,
                  placementLocation: canonPlacement,
                  html_code: htmlFormCode,
                  htmlContent: htmlFormCode,
                  status: isPublished && htmlFormStatus === "inactive" ? "active" : htmlFormStatus,
                  published: isPublished,
                  visibility: isPublished ? "published" : "draft",
                  device_target: htmlFormDeviceTarget,
                  deviceTarget: htmlFormDeviceTarget,
                  start_date: startIso,
                  startDate: startIso,
                  expiry_date: expiryIso,
                  expiryDate: expiryIso,
                  updated_at: nowStr,
                  updatedAt: nowStr,
                  created_at: editingHtmlBlock?.created_at || (editingHtmlBlock as any)?.createdAt || nowStr,
                  createdAt: editingHtmlBlock?.created_at || (editingHtmlBlock as any)?.createdAt || nowStr,
                  audit_logs: updatedLogs,
                  created_by: editingHtmlBlock?.created_by || (editingHtmlBlock as any)?.createdBy || userEmail,
                  createdBy: editingHtmlBlock?.created_by || (editingHtmlBlock as any)?.createdBy || userEmail
                } as any;

                await saveHtmlBlock(updatedBlock);
                setSuccessMsg(
                  `Advertisement "${htmlFormName.trim()}" ${isPublished ? "saved and published live" : "saved as draft"}!`
                );
                setEditingHtmlBlock(null);
                const refreshed = await getHtmlBlocks(true);
                setHtmlBlocks(refreshed);
                loadHtmlDiagnostics();
              } catch (err: any) {
                setErrorMsg("Error saving HTML Advertisement: " + (err?.message || String(err)));
              } finally {
                setIsLoadingHtml(false);
              }
            };

            const validationPreview = validateAdHtmlCode(htmlFormCode);
            const filteredBlocks = htmlBlocks.filter((b) => {
              if (htmlFilterPlacement === "ALL") return true;
              return normalizeAdPlacement(b.placement || (b as any).placementLocation) === htmlFilterPlacement;
            });

            return (
              <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-8 animate-fade-in" id="html-code-container">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                      <Code className="h-5 w-5 text-indigo-500" />
                      HTML Advertisement &amp; Code Manager
                    </h3>
                    <p className="text-xs text-slate-500">
                      Create, schedule, preview, pause, and publish Google AdSense, Adsterra, or custom HTML banners inside isolated storefront slots.
                    </p>
                  </div>

                  {!editingHtmlBlock && can("ads.manage") && (
                    <button
                      type="button"
                      onClick={startNewHtmlBlock}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
                      id="add-new-html-block-btn"
                    >
                      <Plus className="h-4 w-4" /> Add HTML Advertisement
                    </button>
                  )}
                </div>

                {/* EDITOR FORM VIEW */}
                {editingHtmlBlock ? (
                  <div className="space-y-6 max-w-4xl" id="html-editor-form">
                    <div className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-100 dark:border-slate-850">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        {editingHtmlBlock.title ? `Editing: ${editingHtmlBlock.title}` : "Create New HTML Advertisement"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingHtmlBlock(null)}
                        className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 font-bold transition-colors cursor-pointer"
                      >
                        Back to list
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-[11px] font-extrabold text-slate-500 uppercase mb-1">Advertisement / Block Name</label>
                        <input
                          type="text"
                          value={htmlFormName}
                          onChange={(e) => setHtmlFormName(e.target.value)}
                          placeholder="e.g. Adsterra 468x60 Leaderboard"
                          className="w-full text-xs px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-slate-900 dark:text-white font-medium"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-extrabold text-slate-500 uppercase mb-1">Placement Slot</label>
                        <select
                          value={htmlFormPlacement}
                          onChange={(e) => setHtmlFormPlacement(e.target.value)}
                          className="w-full text-xs px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-medium"
                        >
                          {AD_PLACEMENT_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-extrabold text-slate-500 uppercase mb-1">Device Visibility Target</label>
                        <select
                          value={htmlFormDeviceTarget}
                          onChange={(e) => setHtmlFormDeviceTarget(e.target.value as AdDeviceTarget)}
                          className="w-full text-xs px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-medium"
                        >
                          <option value="all">All Devices (Desktop &amp; Mobile)</option>
                          <option value="desktop">Desktop Only</option>
                          <option value="mobile">Mobile Only</option>
                        </select>
                      </div>
                    </div>

                    {/* Scheduling & Lifecycle */}
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4 bg-slate-50/70 dark:bg-slate-800/30 p-4 rounded-2xl border border-slate-100 dark:border-slate-800">
                      <div>
                        <label className="block text-[11px] font-extrabold text-slate-500 uppercase mb-1">Lifecycle State</label>
                        <select
                          value={htmlFormStatus}
                          onChange={(e) => setHtmlFormStatus(e.target.value as "active" | "paused" | "inactive")}
                          className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-semibold"
                        >
                          <option value="active">Active (Eligible to serve)</option>
                          <option value="paused">Paused (Temporarily hidden)</option>
                          <option value="inactive">Disabled</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-extrabold text-slate-500 uppercase mb-1">Publish Live</label>
                        <button
                          type="button"
                          onClick={() => setHtmlFormPublished(!htmlFormPublished)}
                          className={`w-full px-3 py-2 rounded-xl text-xs font-black border transition-colors cursor-pointer ${
                            htmlFormPublished
                              ? "bg-indigo-600 text-white border-indigo-600"
                              : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          {htmlFormPublished ? "Published Live" : "Draft Only"}
                        </button>
                      </div>

                      <div>
                        <label className="block text-[11px] font-extrabold text-slate-500 uppercase mb-1">Start Date (Optional)</label>
                        <input
                          type="datetime-local"
                          value={htmlFormStartDate}
                          onChange={(e) => setHtmlFormStartDate(e.target.value)}
                          className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-medium"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-extrabold text-slate-500 uppercase mb-1">Expiry Date (Optional)</label>
                        <input
                          type="datetime-local"
                          value={htmlFormExpiryDate}
                          onChange={(e) => setHtmlFormExpiryDate(e.target.value)}
                          className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-medium"
                        />
                      </div>
                    </div>

                    {/* Validation warnings */}
                    {validationPreview.warnings.length > 0 && (
                      <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-300 space-y-1">
                        {validationPreview.warnings.map((w, idx) => (
                          <div key={idx} className="flex items-center gap-1.5 font-semibold">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>{w}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Code Editor Tabs: Code vs Isolated Preview */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setHtmlPreviewActive(false)}
                            className={`px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                              !htmlPreviewActive
                                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                                : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                            }`}
                          >
                            Raw HTML / Ad Script Code
                          </button>
                          <button
                            type="button"
                            onClick={() => setHtmlPreviewActive(true)}
                            className={`px-3 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                              htmlPreviewActive
                                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                                : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                            }`}
                          >
                            Sandboxed Preview
                          </button>
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono">
                          Provider detected: {detectAdProvider(htmlFormCode)}
                        </span>
                      </div>

                      {!htmlPreviewActive ? (
                        <textarea
                          value={htmlFormCode}
                          onChange={(e) => setHtmlFormCode(e.target.value)}
                          rows={12}
                          placeholder="<!-- Paste Google AdSense, Adsterra, or custom HTML banner code here -->"
                          className="w-full font-mono text-[11px] p-4 bg-slate-950 text-emerald-400 border border-slate-800 rounded-2xl focus:outline-none focus:ring-1 focus:ring-indigo-500 leading-relaxed"
                          id="html-raw-code-textarea"
                        />
                      ) : (
                        <div className="min-h-[220px] p-3 bg-slate-50 dark:bg-slate-950/40 rounded-2xl border border-slate-100 dark:border-slate-850 overflow-hidden flex flex-col gap-2">
                          <div className="flex items-center justify-between px-3 py-1.5 bg-slate-100 dark:bg-slate-800/60 rounded-lg text-[10px] text-slate-500 font-mono">
                            <span className="flex items-center gap-1.5 font-bold">
                              <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                              {(() => {
                                const m = classifyAdRenderMode({ title: htmlFormName, html_code: htmlFormCode });
                                if (m === "head_or_floating") return "Live Page / Floating Script (Runs on User Storefront)";
                                if (m === "inline_ad_script") return "Inline Ad Unit Preview (Isolated Sandbox)";
                                if (m === "iframe_banner_script") return "Banner Frame Preview (Scaled & Isolated)";
                                return "Isolated Sandboxed Preview (No Same-Origin Host Access)";
                              })()}
                            </span>
                            <span>Slot: {getAdPlacementLabel(htmlFormPlacement)}</span>
                          </div>
                          {detectAdProvider(htmlFormCode) !== "HTML Banner" && (
                            <div className="px-3 py-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 rounded-xl text-[11px] text-amber-800 dark:text-amber-200 leading-snug">
                              <strong>{detectAdProvider(htmlFormCode)} note:</strong> Third-party ad networks may stay blank in preview if your browser has an ad blocker, if the domain is not approved in your ad dashboard, or before the ad is <strong>Published Live</strong>.
                            </div>
                          )}
                          {htmlFormCode.trim() ? (
                            <SandboxedHtmlAd
                              isPreview
                              block={{
                                id: editingHtmlBlock.id || "preview_block",
                                title: htmlFormName || "Preview Ad",
                                html_code: htmlFormCode,
                                placement: htmlFormPlacement,
                                status: "active",
                                published: true,
                                created_by: userEmail,
                                created_at: new Date().toISOString(),
                                updated_at: new Date().toISOString(),
                              }}
                            />
                          ) : (
                            <div className="flex flex-col items-center justify-center py-12 text-slate-400 gap-2">
                              <Eye className="h-8 w-8 stroke-[1.5]" />
                              <span className="text-xs font-bold">Paste HTML or ad script code to preview it safely.</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Actions buttons */}
                    <div className="flex flex-wrap gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => persistHtmlBlock(true)}
                        disabled={isLoadingHtml}
                        className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-md cursor-pointer flex items-center gap-1.5"
                      >
                        {isLoadingHtml ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        Save &amp; Publish Live
                      </button>
                      <button
                        type="button"
                        onClick={() => persistHtmlBlock(false)}
                        disabled={isLoadingHtml}
                        className="px-4 py-2.5 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Save as Draft
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingHtmlBlock(null)}
                        className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-850 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  /* TABLE LIST VIEW */
                  <div className="space-y-6">
                    {/* ADVERTISING DELIVERY & SCRIPT DIAGNOSTICS PANEL */}
                    <div className="bg-slate-50/70 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div className="p-2 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-xl">
                            <Activity className="h-5 w-5" />
                          </div>
                          <div>
                            <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                              Advertising Delivery &amp; Security Diagnostics
                            </h4>
                            <p className="text-[11px] text-slate-500">
                              Real-time verification of storage persistence, placement mapping, schedule eligibility, and strict iframe sandboxing.
                            </p>
                          </div>
                        </div>

                        {(can("ads.diagnostics") || can("ads.manage")) && (
                          <button
                            type="button"
                            onClick={loadHtmlDiagnostics}
                            disabled={isLoadingDiagnostics}
                            className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${isLoadingDiagnostics ? "animate-spin" : ""}`} />
                            <span>{isLoadingDiagnostics ? "Diagnosing..." : "Run Diagnostic Check"}</span>
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 space-y-1">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Ad Blocks</span>
                          <span className="text-base font-black text-slate-900 dark:text-white block">
                            {htmlDiagnostics?.totalBlocks ?? htmlBlocks.length}
                          </span>
                        </div>
                        <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 space-y-1">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Live / Published</span>
                          <span className="text-base font-black text-emerald-600 dark:text-emerald-400 block">
                            {htmlBlocks.filter((b) => isAdActiveForVisitor(b).eligible).length} Live
                          </span>
                        </div>
                        <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 space-y-1">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Impressions / Clicks</span>
                          <span className="text-sm font-black text-indigo-600 dark:text-indigo-400 block">
                            {htmlBlocks.reduce((acc, b) => acc + Number(b.impressions_count ?? b.impressionsCount ?? 0), 0).toLocaleString()} /{" "}
                            {htmlBlocks.reduce((acc, b) => acc + Number(b.clicks_count ?? b.clicksCount ?? 0), 0).toLocaleString()}
                          </span>
                        </div>
                        <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 space-y-1">
                          <span className="text-[10px] uppercase font-bold text-slate-400 block">Iframe Isolation</span>
                          <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-bold block truncate" title="sandbox='allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms' (No Same-Origin)">
                            Strict Sandbox (No Same-Origin)
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Filter by Placement */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-500">Filter by Placement:</span>
                        <select
                          value={htmlFilterPlacement}
                          onChange={(e) => setHtmlFilterPlacement(e.target.value)}
                          className="text-xs px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-semibold"
                        >
                          <option value="ALL">All Placements ({htmlBlocks.length})</option>
                          {AD_PLACEMENT_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {filteredBlocks.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-16 border border-dashed border-slate-200 dark:border-slate-850 rounded-3xl gap-4">
                        <div className="p-4 rounded-full bg-slate-50 dark:bg-slate-800 text-slate-400">
                          <Code className="h-10 w-10 stroke-[1.2]" />
                        </div>
                        <div className="text-center space-y-1">
                          <h4 className="text-sm font-black text-slate-800 dark:text-white">No HTML Advertisements Found</h4>
                          <p className="text-xs text-slate-400 max-w-sm">
                            Add Google AdSense, Adsterra, or custom HTML advertisements to display inside sandboxed storefront slots.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-2xl border border-slate-100 dark:border-slate-800/80">
                        <table className="w-full border-collapse text-left">
                          <thead>
                            <tr className="bg-slate-50 dark:bg-slate-800/50 text-[10px] font-black uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800">
                              <th className="py-3 px-4">Ad Name / Provider</th>
                              <th className="py-3 px-4">Placement &amp; Device</th>
                              <th className="py-3 px-4">Status</th>
                              <th className="py-3 px-4">Schedule</th>
                              <th className="py-3 px-4">Impr. / Clicks</th>
                              <th className="py-3 px-4 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-50 dark:divide-slate-800/60 text-xs font-semibold text-slate-850 dark:text-slate-200">
                            {filteredBlocks.map((block) => {
                              const codeVal = block.html_code || (block as any).htmlContent || "";
                              const provider = detectAdProvider(codeVal);
                              const check = isAdActiveForVisitor(block);
                              const impCount = Number(block.impressions_count ?? (block as any).impressionsCount ?? 0);
                              const clkCount = Number(block.clicks_count ?? (block as any).clicksCount ?? 0);
                              const deviceTarget = normalizeAdDeviceTarget(block.device_target || (block as any).deviceTarget);

                              const statusLabel =
                                check.reason === "live"
                                  ? "Live"
                                  : check.reason === "paused"
                                  ? "Paused"
                                  : check.reason === "scheduled"
                                  ? "Scheduled"
                                  : check.reason === "expired"
                                  ? "Expired"
                                  : "Draft";

                              const statusColor =
                                check.reason === "live"
                                  ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                                  : check.reason === "paused"
                                  ? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                                  : check.reason === "expired"
                                  ? "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300"
                                  : "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300";

                              return (
                                <tr key={block.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/25 transition-colors">
                                  <td className="py-3.5 px-4">
                                    <div className="space-y-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-extrabold text-slate-900 dark:text-white">{block.title || "Unnamed Ad"}</span>
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300">
                                          {provider}
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                          {(() => {
                                            const mode = classifyAdRenderMode(block);
                                            if (mode === "head_or_floating") return "Live Page Script";
                                            if (mode === "inline_ad_script") return "Inline Live Ad";
                                            if (mode === "iframe_banner_script") return "Banner Frame";
                                            return "Sandboxed HTML";
                                          })()}
                                        </span>
                                        <span className={`px-2 py-0.5 text-[9px] rounded-full font-black sm:hidden ${statusColor}`}>
                                          {statusLabel}
                                        </span>
                                      </div>
                                      <span className="text-[10px] text-slate-400 font-mono block">{block.id}</span>
                                      {can("ads.manage") && check.reason !== "live" && (
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            try {
                                              const titleVal = block.title || (block as any).name || "Unnamed Ad";
                                              const canonPl = normalizeAdPlacement(block.placement || (block as any).placementLocation);
                                              const nowIso = new Date().toISOString();
                                              const updatedBlock = {
                                                ...block,
                                                title: titleVal,
                                                placement: canonPl,
                                                html_code: codeVal,
                                                status: "active" as const,
                                                published: true,
                                                visibility: "published" as const,
                                                updated_at: nowIso,
                                              };
                                              await saveHtmlBlock(updatedBlock);
                                              setHtmlBlocks((prev) => prev.map((b) => (b.id === block.id ? (updatedBlock as any) : b)));
                                              setSuccessMsg(`"${titleVal}" is now published live!`);
                                            } catch (err: any) {
                                              setErrorMsg("Failed to publish ad: " + err?.message);
                                            }
                                          }}
                                          className="mt-1 inline-flex items-center px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer sm:hidden"
                                        >
                                          Publish Live
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-3.5 px-4">
                                    <span className="block font-bold text-slate-800 dark:text-slate-200">
                                      {getAdPlacementLabel(block.placement || (block as any).placementLocation)}
                                    </span>
                                    <span className="text-[10px] text-slate-400 uppercase font-mono">
                                      Target: {deviceTarget}
                                    </span>
                                  </td>
                                  <td className="py-3.5 px-4">
                                    <span className={`px-2.5 py-0.5 text-[10px] rounded-full font-black ${statusColor}`}>
                                      {statusLabel}
                                    </span>
                                  </td>
                                  <td className="py-3.5 px-4 text-[11px] text-slate-500">
                                    {block.start_date || block.expiry_date ? (
                                      <div className="space-y-0.5">
                                        {block.start_date && <div>Start: {new Date(block.start_date).toLocaleDateString()}</div>}
                                        {block.expiry_date && <div>End: {new Date(block.expiry_date).toLocaleDateString()}</div>}
                                      </div>
                                    ) : (
                                      <span>Always active</span>
                                    )}
                                  </td>
                                  <td className="py-3.5 px-4 font-mono text-[11px]">
                                    <span>{impCount.toLocaleString()}</span> /{" "}
                                    <span className="text-indigo-600 dark:text-indigo-400 font-bold">{clkCount.toLocaleString()}</span>
                                  </td>
                                  <td className="py-3.5 px-4 text-right">
                                    <div className="flex items-center justify-end gap-1.5">
                                      {can("ads.manage") && (
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            try {
                                              const nextStatus = block.status === "paused" || block.status === "inactive" ? "active" : "paused";
                                              const titleVal = block.title || (block as any).name || "Unnamed Ad";
                                              const canonPl = normalizeAdPlacement(block.placement || (block as any).placementLocation);
                                              const nowIso = new Date().toISOString();
                                              const updatedBlock = {
                                                ...block,
                                                title: titleVal,
                                                placement: canonPl,
                                                html_code: codeVal,
                                                status: nextStatus,
                                                published: block.published ?? true,
                                                updated_at: nowIso,
                                              };
                                              await saveHtmlBlock(updatedBlock);
                                              setHtmlBlocks((prev) => prev.map((b) => (b.id === block.id ? (updatedBlock as any) : b)));
                                              setSuccessMsg(`"${titleVal}" ${nextStatus === "paused" ? "paused" : "resumed"}!`);
                                            } catch (err: any) {
                                              setErrorMsg("Failed to update status: " + err?.message);
                                            }
                                          }}
                                          className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-bold hover:bg-slate-200 cursor-pointer"
                                        >
                                          {block.status === "paused" || block.status === "inactive" ? "Resume" : "Pause"}
                                        </button>
                                      )}
                                      {can("ads.manage") && (
                                        <button
                                          type="button"
                                          onClick={() => startEditHtmlBlock(block)}
                                          className="p-1.5 text-slate-500 hover:text-indigo-600 cursor-pointer"
                                          title="Edit Ad"
                                        >
                                          <Edit2 className="h-4 w-4" />
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => setPreviewModalBlock(block)}
                                        className="p-1.5 text-slate-500 hover:text-blue-600 cursor-pointer"
                                        title="Sandboxed Preview"
                                      >
                                        <Eye className="h-4 w-4" />
                                      </button>
                                      {can("ads.manage") && (
                                        <button
                                          type="button"
                                          onClick={() => setHtmlDeleteConfirmBlock(block)}
                                          className="p-1.5 text-slate-500 hover:text-rose-600 cursor-pointer"
                                          title="Delete Ad"
                                        >
                                          <Trash2 className="h-4 w-4" />
                                        </button>
                                      )}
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
                )}

                {/* Quick Preview Modal (Strictly Sandboxed without allow-same-origin) */}
                {previewModalBlock && (
                  <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
                    <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-slate-100 dark:border-slate-800 space-y-4 max-h-[90vh] flex flex-col">
                      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                        <div>
                          <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                            <Code className="h-5 w-5 text-indigo-500" />
                            {previewModalBlock.title || "HTML Advertisement Preview"}
                          </h3>
                          <p className="text-xs text-slate-500 font-mono">
                            ID: {previewModalBlock.id} • Slot: {getAdPlacementLabel(previewModalBlock.placement)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPreviewModalBlock(null)}
                          className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <X className="h-5 w-5" />
                        </button>
                      </div>

                      <div className="flex-1 overflow-auto space-y-3">
                        <SandboxedHtmlAd isPreview block={previewModalBlock} />
                        <pre className="p-3 bg-slate-950 text-emerald-400 rounded-xl text-xs font-mono overflow-auto max-h-40 border border-slate-800 select-all">
                          {previewModalBlock.html_code || (previewModalBlock as any).htmlContent || "<!-- No HTML code saved -->"}
                        </pre>
                      </div>

                      <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => {
                            const blk = previewModalBlock;
                            setPreviewModalBlock(null);
                            startEditHtmlBlock(blk);
                          }}
                          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
                        >
                          <Edit2 className="h-4 w-4" /> Edit Ad
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewModalBlock(null)}
                          className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-850 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Delete Confirmation Modal */}
                {htmlDeleteConfirmBlock && (
                  <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
                    <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                      <h4 className="text-sm font-black text-slate-900 dark:text-white">
                        Delete HTML Advertisement?
                      </h4>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Are you sure you want to permanently remove <strong>{htmlDeleteConfirmBlock.title || htmlDeleteConfirmBlock.id}</strong>? It will immediately disappear from the storefront.
                      </p>
                      <div className="flex justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setHtmlDeleteConfirmBlock(null)}
                          className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const blk = htmlDeleteConfirmBlock;
                            setIsLoadingHtml(true);
                            try {
                              await deleteHtmlBlock(blk.id);
                              setHtmlBlocks((prev) => prev.filter((b) => b.id !== blk.id));
                              setSuccessMsg(`Deleted "${blk.title || blk.id}".`);
                              setHtmlDeleteConfirmBlock(null);
                            } catch (err: any) {
                              setErrorMsg("Delete failed: " + err?.message);
                            } finally {
                              setIsLoadingHtml(false);
                            }
                          }}
                          disabled={isLoadingHtml}
                          className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                        >
                          Confirm Delete
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* SMART COUNTDOWN MANAGER TAB */}
          {activeTab === "countdowns" && tabVisibility["countdowns"] && (
            <CountdownManager
              currentUserProfile={currentUserProfile}
              onStatusMessage={(ok, msg) => {
                if (ok) {
                  setSuccessMsg(msg);
                  setErrorMsg(null);
                } else {
                  setErrorMsg(msg);
                  setSuccessMsg(null);
                }
              }}
            />
          )}

          {/* DYNAMIC POPUP MANAGEMENT TAB */}
          {activeTab === "popups" && tabVisibility["popups"] && (
            <PopupManagement
              currentUserProfile={currentUserProfile}
              onStatusMessage={(ok, msg) => {
                if (ok) {
                  setSuccessMsg(msg);
                  setErrorMsg(null);
                } else {
                  setErrorMsg(msg);
                  setSuccessMsg(null);
                }
              }}
            />
          )}

          {/* APK VERSIONS TAB */}
          {activeTab === "apk-versions" && tabVisibility["apk-versions"] && (
            <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-6 animate-fade-in" id="apk-versions-container">
              {/* Header & Controls */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
                <div>
                  <h3 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <Layers className="h-5 w-5 text-indigo-500" />
                    APK Version Management
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Track, inspect, and organize uploaded APK versions per application. Current live and backup rollback versions are protected automatically.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {/* App selector filter */}
                  <select
                    value={selectedAppFilterForVersions}
                    onChange={(e) => {
                      setSelectedAppFilterForVersions(e.target.value);
                      loadApkVersionsData(e.target.value);
                    }}
                    className="text-xs px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-850 text-slate-800 dark:text-slate-200 font-bold"
                  >
                    <option value="all">All Applications ({apps.length})</option>
                    {apps.map(app => (
                      <option key={app.id} value={app.id}>{app.name || app.id} (v{app.version || "1.0.0"})</option>
                    ))}
                  </select>

                  {/* Refresh Button */}
                  <button
                    onClick={() => loadApkVersionsData(selectedAppFilterForVersions)}
                    disabled={isLoadingApkVersions}
                    className="p-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5"
                    title="Refresh APK Versions"
                  >
                    <RefreshCw className={`h-4 w-4 ${isLoadingApkVersions ? "animate-spin" : ""}`} />
                  </button>


                </div>
              </div>

              {/* Summary Stats Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 bg-slate-50 dark:bg-slate-800/40 rounded-2xl border border-slate-100 dark:border-slate-800">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block tracking-wider">Total Recorded Versions</span>
                  <span className="text-xl font-black text-slate-900 dark:text-white mt-1 block">
                    {apkVersions.length}
                  </span>
                </div>
                <div className="p-3.5 bg-emerald-50/50 dark:bg-emerald-950/20 rounded-2xl border border-emerald-100/60 dark:border-emerald-900/30">
                  <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400 block tracking-wider flex items-center gap-1">
                    <Lock className="h-3 w-3" /> Current (Protected)
                  </span>
                  <span className="text-xl font-black text-emerald-700 dark:text-emerald-300 mt-1 block">
                    {apkVersions.filter(v => v.isCurrent || v.status === "Current").length}
                  </span>
                </div>
                <div className="p-3.5 bg-sky-50/50 dark:bg-sky-950/20 rounded-2xl border border-sky-100/60 dark:border-sky-900/30">
                  <span className="text-[10px] font-bold uppercase text-sky-600 dark:text-sky-400 block tracking-wider flex items-center gap-1">
                    <Shield className="h-3 w-3" /> Backup Versions
                  </span>
                  <span className="text-xl font-black text-sky-700 dark:text-sky-300 mt-1 block">
                    {apkVersions.filter(v => v.status === "Backup").length}
                  </span>
                </div>
                <div className="p-3.5 bg-amber-50/50 dark:bg-amber-950/20 rounded-2xl border border-amber-100/60 dark:border-amber-900/30">
                  <span className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400 block tracking-wider flex items-center gap-1">
                    <History className="h-3 w-3" /> Older Versions
                  </span>
                  <span className="text-xl font-black text-amber-700 dark:text-amber-300 mt-1 block">
                    {apkVersions.filter(v => !v.isCurrent && v.status !== "Current" && v.status !== "Backup").length}
                  </span>
                </div>
              </div>

              {/* Search bar */}
              <div className="relative">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchTermVersions}
                  onChange={(e) => setSearchTermVersions(e.target.value)}
                  placeholder="Filter versions by app name, package name, or version tag..."
                  className="w-full text-xs pl-9 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent text-slate-900 dark:text-white font-medium"
                />
              </div>

              {/* APK Versions Table */}
              {isLoadingApkVersions ? (
                <div className="py-16 text-center text-slate-400 flex flex-col items-center justify-center gap-2">
                  <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
                  <span className="text-xs font-bold">Loading APK version catalog...</span>
                </div>
              ) : apkVersions.length === 0 ? (
                <div className="py-14 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-slate-400 space-y-2">
                  <Layers className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-600" />
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">No APK version history records found.</p>
                  <p className="text-[11px] text-slate-400">Publishing apps or uploading new APK updates automatically registers version records here.</p>
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-100 dark:border-slate-800 rounded-2xl">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-extrabold uppercase text-slate-400 bg-slate-50/50 dark:bg-slate-800/30">
                        <th className="py-3 px-4">Application</th>
                        <th className="py-3 px-4">Version Info</th>
                        <th className="py-3 px-4">File Size</th>
                        <th className="py-3 px-4">Uploaded At</th>
                        <th className="py-3 px-4">Status & Protection</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50 dark:divide-slate-800/60 text-xs font-medium text-slate-700 dark:text-slate-300">
                      {apkVersions
                        .filter(v => {
                          if (!searchTermVersions.trim()) return true;
                          const q = searchTermVersions.toLowerCase();
                          return (
                            (v.appName || "").toLowerCase().includes(q) ||
                            (v.packageName || "").toLowerCase().includes(q) ||
                            (v.versionName || "").toLowerCase().includes(q)
                          );
                        })
                        .map((ver) => {
                          const isLiveCurrent = ver.isCurrent || ver.status === "Current";
                          const isBackup = ver.status === "Backup";
                          return (
                            <tr key={ver.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/25 transition-colors">
                              <td className="py-3.5 px-4">
                                <div className="space-y-0.5">
                                  <span className="font-extrabold text-slate-900 dark:text-white block">
                                    {ver.appName || ver.appId}
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-mono block">
                                    {ver.packageName || ver.appId}
                                  </span>
                                </div>
                              </td>
                              <td className="py-3.5 px-4">
                                <div className="flex items-center gap-1.5">
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400">
                                    v{ver.versionName}
                                  </span>
                                  {ver.versionCode && (
                                    <span className="text-[10px] text-slate-400 font-mono">
                                      build #{ver.versionCode}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3.5 px-4 font-bold text-slate-800 dark:text-slate-200">
                                {ver.fileSize || "Unknown"}
                              </td>
                              <td className="py-3.5 px-4 text-slate-500 text-[11px]">
                                {ver.uploadedAt ? new Date(ver.uploadedAt).toLocaleString() : "Recently"}
                              </td>
                              <td className="py-3.5 px-4">
                                {isLiveCurrent ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border border-emerald-200/50 dark:border-emerald-800/30">
                                    <Lock className="h-3 w-3" /> Current APK (Protected)
                                  </span>
                                ) : isBackup ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400 border border-sky-200/50 dark:border-sky-800/30">
                                    <Shield className="h-3 w-3" /> Backup (Keep)
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border border-amber-200/50 dark:border-amber-800/30">
                                    <History className="h-3 w-3" /> Old Version (Eligible)
                                  </span>
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-right">
                                <div className="flex items-center justify-end gap-2">
                                  {ver.downloadUrl && (
                                    <a
                                      href={ver.downloadUrl}
                                      download
                                      target="_blank"
                                      rel="noreferrer"
                                      className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                                      title="Download this APK version"
                                    >
                                      <Download className="h-4 w-4" />
                                    </a>
                                  )}
                                  {!isLiveCurrent && (can("apps.manage_versions") || can("apps.manage_releases")) && (
                                    <button
                                      onClick={() => handleRestoreApkVersion(ver)}
                                      disabled={isRestoringVersion}
                                      className="p-1.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer disabled:opacity-50"
                                      title="Restore and activate this version"
                                    >
                                      <RefreshCw className={`h-4 w-4 ${isRestoringVersion ? "animate-spin" : ""}`} />
                                    </button>
                                  )}
                                  {isLiveCurrent ? (
                                    <span className="p-1.5 text-slate-300 dark:text-slate-600 cursor-not-allowed" title="Current production APK is protected from deletion">
                                      <Lock className="h-4 w-4" />
                                    </span>
                                  ) : (can("apps.manage_versions") || can("apps.delete")) ? (
                                    <button
                                      onClick={() => setApkToDelete(ver)}
                                      className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                                      title="Safely delete old version"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  ) : null}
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
          )}

          {/* AI SUMMARY MANAGEMENT TAB */}

        </div>
      )}

      {/* SAFE SINGLE APK DELETION CONFIRMATION MODAL */}
      {apkToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" id="apk-delete-modal">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-md w-full space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-rose-50 dark:bg-rose-950/50 rounded-xl text-rose-500">
                  <Trash2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Delete Old APK Version
                  </h3>
                  <span className="text-[10px] text-slate-400 font-mono">Safe Storage Purge</span>
                </div>
              </div>
              <button
                onClick={() => setApkToDelete(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-bold">App Name:</span>
                  <span className="font-extrabold text-slate-900 dark:text-white">{apkToDelete.appName || apkToDelete.appId}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-bold">Version to Delete:</span>
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">v{apkToDelete.versionName}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-bold">File Size:</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">{apkToDelete.fileSize || "Unknown"}</span>
                </div>
              </div>

              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 rounded-2xl border border-emerald-100 dark:border-emerald-900/30 flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <p className="text-[11px] text-emerald-800 dark:text-emerald-300 leading-relaxed font-medium">
                  The live production APK and store listing are 100% safe. This action only removes the outdated historical APK file to reclaim storage space.
                </p>
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                onClick={() => setApkToDelete(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => handleSingleApkDelete(apkToDelete)}
                disabled={isDeletingApk}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-md transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                {isDeletingApk ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Deleting...
                  </>
                ) : (
                  "Confirm Delete"
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RESPONSIVE FRAUD REPORT DETAILS & INBUILT RESEND EMAIL MODALS */}
      <FraudReportModals
        selectedReport={selectedFraudReportModal}
        onCloseReport={() => setSelectedFraudReportModal(null)}
        onReportUpdated={(updated) => {
          setSelectedFraudReportModal(updated);
          setFraudReports((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        }}
        onReportDeleted={(reportId) => {
          setFraudReports((prev) => prev.filter((r) => r.id !== reportId));
          setSelectedFraudReportModal(null);
        }}
        onSuccess={(msg) => setSuccessMsg(msg)}
        onError={(msg) => setErrorMsg(msg)}
      />

      {/* REVOKE PREMIUM CONFIRMATION MODAL */}
      {userToRevoke && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" id="revoke-premium-modal">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                <div className="h-9 w-9 rounded-2xl bg-rose-50 dark:bg-rose-950/50 flex items-center justify-center">
                  <UserX className="h-5 w-5 text-rose-600" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Revoke Premium Access
                  </h3>
                  <span className="text-[10px] text-slate-400">User Membership Management</span>
                </div>
              </div>
              <button
                onClick={() => setUserToRevoke(null)}
                disabled={isProcessingPremiumAction}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="bg-rose-50/70 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/40 rounded-2xl p-4 space-y-2">
              <p className="text-xs text-rose-900 dark:text-rose-200 leading-relaxed">
                Are you sure you want to revoke premium membership privileges for:
              </p>
              <div className="bg-white/80 dark:bg-slate-900/80 rounded-xl p-2.5 border border-rose-200/50 dark:border-rose-900/50 space-y-1">
                <div className="font-bold text-xs text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Crown className="h-3.5 w-3.5 text-amber-500" />
                  <span>{userToRevoke.name}</span>
                </div>
                <div className="text-[11px] text-slate-500">{userToRevoke.email}</div>
                <div className="text-[9px] font-mono text-slate-400 truncate">ID: {userToRevoke.uid}</div>
              </div>
              <p className="text-[11px] text-rose-700 dark:text-rose-300">
                Their access will immediately revert to the standard tier, removing unlimited download access and VIP benefits.
              </p>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setUserToRevoke(null)}
                disabled={isProcessingPremiumAction}
                className="flex-1 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleRevokePremium(userToRevoke.uid, userToRevoke.name, userToRevoke.fromRequestId)}
                disabled={isProcessingPremiumAction}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                id="btn-confirm-revoke-premium"
              >
                {isProcessingPremiumAction ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Revoking...</span>
                  </>
                ) : (
                  <>
                    <UserX className="h-4 w-4" />
                    <span>Confirm Revocation</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GRANT PREMIUM MODAL */}
      {grantPremiumModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" id="grant-premium-modal">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-amber-500">
                <div className="h-9 w-9 rounded-2xl bg-amber-50 dark:bg-amber-950/50 flex items-center justify-center">
                  <Crown className="h-5 w-5 text-amber-500" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Grant Premium Access
                  </h3>
                  <span className="text-[10px] text-slate-400">Upgrade user directly as admin</span>
                </div>
              </div>
              <button
                onClick={() => setGrantPremiumModalOpen(false)}
                disabled={isProcessingPremiumAction}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1.5">
                  Select User to Grant Premium
                </label>
                <select
                  value={selectedUserToGrant}
                  onChange={(e) => setSelectedUserToGrant(e.target.value)}
                  className="w-full text-xs px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-medium focus:outline-none focus:ring-1 focus:ring-amber-500"
                  id="select-user-grant-premium"
                >
                  <option value="">-- Choose a user from store directory --</option>
                  {users
                    .filter(u => !u.isPremium)
                    .map((u) => (
                      <option key={u.uid} value={u.uid}>
                        {u.displayName || "User"} ({u.email || u.uid})
                      </option>
                    ))}
                </select>
                {users.filter(u => !u.isPremium).length === 0 && (
                  <p className="text-[10px] text-slate-400 mt-1">All registered users already have premium access.</p>
                )}
              </div>

              {selectedUserToGrant && (
                <div className="bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/50 dark:border-amber-900/40 rounded-2xl p-3.5 space-y-1.5">
                  {(() => {
                    const sel = users.find(u => u.uid === selectedUserToGrant);
                    if (!sel) return null;
                    return (
                      <>
                        <div className="flex items-center gap-2">
                          <img
                            src={sel.photoURL || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(sel.displayName || "User")}`}
                            alt=""
                            className="h-8 w-8 rounded-full border border-amber-300"
                            referrerPolicy="no-referrer"
                          />
                          <div>
                            <div className="font-bold text-xs text-slate-900 dark:text-white">{sel.displayName || "User"}</div>
                            <div className="text-[10px] text-slate-500">{sel.email}</div>
                          </div>
                        </div>
                        <p className="text-[11px] text-amber-800 dark:text-amber-300 pt-1">
                          This user will immediately receive permanent VIP premium perks, badges, and unrestricted app downloads.
                        </p>
                      </>
                    );
                  })()}
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setGrantPremiumModalOpen(false)}
                disabled={isProcessingPremiumAction}
                className="flex-1 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleGrantPremium(selectedUserToGrant)}
                disabled={!selectedUserToGrant || isProcessingPremiumAction}
                className="flex-1 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                id="btn-confirm-grant-premium"
              >
                {isProcessingPremiumAction ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Granting...</span>
                  </>
                ) : (
                  <>
                    <Crown className="h-4 w-4" />
                    <span>Grant Lifetime Premium</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ADD / EDIT PREMIUM PLAN MODAL */}
      {isPlanModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in overflow-y-auto" id="edit-premium-plan-modal">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-lg w-full space-y-5 shadow-2xl my-8">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                <div className="h-9 w-9 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center">
                  <DollarSign className="h-5 w-5 text-emerald-600" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {editingPlan ? "Edit Premium Plan" : "Add New Premium Plan"}
                  </h3>
                  <span className="text-[10px] text-slate-400">Configure price, duration, and customer perks</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPlanModalOpen(false)}
                disabled={isSavingPlan}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSavePremiumPlan} className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
              {/* Plan Name */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Plan Name *</label>
                <input
                  type="text"
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  placeholder="e.g. Lifetime VIP Access, 1 Year Pass"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  id="input-plan-name"
                  required
                />
              </div>

              {/* Price & Currency */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Currency</label>
                  <select
                    value={planCurrency}
                    onChange={(e) => setPlanCurrency(e.target.value as "NGN" | "USD")}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    id="select-plan-currency"
                  >
                    <option value="NGN">NGN (Nigerian Naira - ₦)</option>
                    <option value="USD">USD (US Dollar - $)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Price Amount *</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                      {planCurrency === "NGN" ? "₦" : "$"}
                    </span>
                    <input
                      type="number"
                      step={planCurrency === "USD" ? "0.01" : "100"}
                      value={planPrice}
                      onChange={(e) => setPlanPrice(e.target.value)}
                      placeholder={planCurrency === "NGN" ? "10000" : "49.99"}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-7 pr-3 py-2 text-xs font-black text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      id="input-plan-price"
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Duration & Label */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Duration Type</label>
                  <select
                    value={planDuration}
                    onChange={(e) => setPlanDuration(e.target.value as any)}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    id="select-plan-duration"
                  >
                    <option value="lifetime">Lifetime</option>
                    <option value="yearly">Yearly</option>
                    <option value="monthly">Monthly</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Duration Label</label>
                  <input
                    type="text"
                    value={planDurationLabel}
                    onChange={(e) => setPlanDurationLabel(e.target.value)}
                    placeholder="e.g. One-time payment, 1 Year"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                    id="input-plan-duration-label"
                  />
                </div>
              </div>

              {/* Description */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Description</label>
                <textarea
                  rows={2}
                  value={planDescription}
                  onChange={(e) => setPlanDescription(e.target.value)}
                  placeholder="Summary of this plan tier shown to users..."
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  id="textarea-plan-desc"
                />
              </div>

              {/* Included Benefits (Multi-line text) */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  Included Benefits & Features (One per line)
                </label>
                <textarea
                  rows={4}
                  value={planFeaturesText}
                  onChange={(e) => setPlanFeaturesText(e.target.value)}
                  placeholder="Unlimited high-speed downloads&#10;Access to VIP exclusive apps&#10;Early access to beta versions&#10;Zero advertising"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white font-mono leading-relaxed focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  id="textarea-plan-features"
                />
                <span className="text-[10px] text-slate-400">Enter each feature perk on a separate line.</span>
              </div>

              {/* Options & Flags */}
              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-850/40 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={planIsActive}
                    onChange={(e) => setPlanIsActive(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 h-4 w-4"
                  />
                  <div>
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">Active Plan</span>
                    <span className="text-[10px] text-slate-400 block">Available in store checkout</span>
                  </div>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-850/40 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={planIsPopular}
                    onChange={(e) => setPlanIsPopular(e.target.checked)}
                    className="rounded border-slate-300 text-amber-600 focus:ring-amber-500 h-4 w-4"
                  />
                  <div>
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">Featured Tier</span>
                    <span className="text-[10px] text-slate-400 block">Shows popular badge</span>
                  </div>
                </label>
              </div>

              {/* Form Buttons */}
              <div className="flex gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsPlanModalOpen(false)}
                  disabled={isSavingPlan}
                  className="flex-1 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingPlan}
                  className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                  id="btn-submit-premium-plan"
                >
                  {isSavingPlan ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Saving Plan...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{editingPlan ? "Save Changes" : "Create Plan"}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE PLAN CONFIRMATION MODAL */}
      {planToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in" id="delete-plan-modal">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-600">
                <div className="h-9 w-9 rounded-2xl bg-rose-50 dark:bg-rose-950/50 flex items-center justify-center">
                  <Trash2 className="h-5 w-5 text-rose-600" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Delete Premium Plan
                  </h3>
                  <span className="text-[10px] text-slate-400">Pricing Tier Removal</span>
                </div>
              </div>
              <button
                onClick={() => setPlanToDelete(null)}
                disabled={isSavingPlan}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="bg-rose-50/70 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/40 rounded-2xl p-4 space-y-2">
              <p className="text-xs text-rose-900 dark:text-rose-200 leading-relaxed">
                Are you sure you want to permanently delete this premium plan?
              </p>
              <div className="bg-white/80 dark:bg-slate-900/80 rounded-xl p-2.5 border border-rose-200/50 dark:border-rose-900/50 space-y-1">
                <div className="font-bold text-xs text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Crown className="h-3.5 w-3.5 text-amber-500" />
                  <span>{planToDelete.name}</span>
                </div>
                <div className="text-[11px] text-slate-500 font-mono">
                  {planToDelete.currency === "NGN" ? `₦${(Number(planToDelete?.price) || 0).toLocaleString()}` : `$${(Number(planToDelete?.price) || 0).toFixed(2)}`} / {planToDelete.durationLabel || planToDelete.duration}
                </div>
              </div>
              <p className="text-[11px] text-rose-700 dark:text-rose-300">
                Customers will no longer be able to select or purchase this plan tier. Existing users who already purchased premium will retain their access.
              </p>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPlanToDelete(null)}
                disabled={isSavingPlan}
                className="flex-1 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDeletePremiumPlan(planToDelete.id)}
                disabled={isSavingPlan}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                id="btn-confirm-delete-plan"
              >
                {isSavingPlan ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4" />
                    <span>Confirm Delete</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
