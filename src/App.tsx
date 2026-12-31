/**
 * @license
 * SPDX-License-Identifier: Apache-2.5
 * Developed by Tonygists
 */

import React, { useState, useEffect, useRef } from "react";
import { 
  Bell, 
  User, 
  Menu, 
  LogOut, 
  Lock, 
  X, 
  Sun, 
  Moon, 
  ShieldAlert, 
  Bookmark, 
  Download, 
  Heart,
  Globe,
  PlusCircle,
  TrendingUp,
  Settings,
  Grid,
  CheckCircle,
  XCircle,
  AlertCircle,
  ShieldCheck,
  Mail,
  Sparkles,
  ChevronDown,
  Check,
  KeyRound
} from "lucide-react";
import AppLogo from "./components/AppLogo";
import LandingPage from "./components/LandingPage";
import AppDetailsView from "./components/AppDetailsView";
import AdminPanel from "./components/AdminPanel";
import AccountSecuritySettings from "./components/AccountSecuritySettings";
import ErrorBoundary from "./components/ErrorBoundary";
import HtmlSitemap from "./components/HtmlSitemap";
import { AboutPageView, PoliciesPageView, ContactPageView, FaqPageView } from "./components/PublicInfoPages";
import { DownloadProvider } from "./context/DownloadContext";
import AndroidInstallerModal from "./components/AndroidInstallerModal";
import AppSandboxOverlay from "./components/AppSandboxOverlay";
import { PublicWebsitePopup } from "./components/PublicWebsitePopup";
import SandboxedHtmlAd, { LivePageAdScripts } from "./components/SandboxedHtmlAd";
import { classifyAdRenderMode, matchesPlacementSlot, isAdActiveForVisitor } from "./lib/htmlAdSecurity";
import { 
  signInWithPopup, 
  signInWithRedirect, 
  getRedirectResult, 
  signOut, 
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  getMultiFactorResolver,
  TotpMultiFactorGenerator,
  setClientMfaSessionToken,
  setClientPendingAuthUid,
  getClientAuthHeaders
} from "./firebase";
import { 
  getApps, 
  getSystemNotifications, 
  getNotificationReaderId,
  markNotificationAsRead,
  registerForPushNotifications,
  auth, 
  googleProvider,
  createUserProfile, 
  fetchUserProfile,
  DEFAULT_APPS,
  DEFAULT_NOTIFICATIONS,
  onQuotaStatusChanged,
  isDatabaseQuotaExceeded,
  subscribeToApps,
  getAboutInfo,
  DEFAULT_ABOUT_INFO,
  DEFAULT_PRIVACY_SECTIONS,
  db,
  runMigration,
  getHtmlBlocks,
  updateUserProfile
} from "./firebase";
import { 
  doc, 
  setDoc, 
  getDoc, 
  updateDoc, 
  query, 
  collection, 
  where, 
  getDocs,
  onSnapshot 
} from "./firebase";
import { AppDetails, UserProfile, SystemNotification, AboutInfoSettings, HtmlBlock } from "./types";
import { resolveBestAppImage, isGenericPlaceholderImage } from "./lib/seoMeta";
import {
  ALL_PERMISSIONS,
  isProtectedOwnerEmail,
  normalizeUserRole,
  hasUserPermission
} from "./lib/permissions";
import { initR2AnalyticsTracker, trackR2PageView, trackR2AppView } from "./lib/r2AnalyticsTracker";
import { motion, AnimatePresence } from "motion/react";
import { useTranslation } from "react-i18next";
import { LANGUAGES, getLangBadge } from "./i18n";
import { initAutoTranslator, setAutoTranslatorLanguage } from "./lib/autoTranslator";

function hasConsoleAccess(profile?: UserProfile | null): boolean {
  if (!profile) return false;
  if (isProtectedOwnerEmail(profile.email)) return true;
  const role = normalizeUserRole(profile.role);
  if (role === "super_admin" || role === "admin" || role === "developer") return true;
  return ALL_PERMISSIONS.some((p) => hasUserPermission(profile, p.id));
}

function getDefaultConsoleTab(profile?: UserProfile | null): "dashboard" | "analytics" | "download-monitoring" | "apps-manager" | "add-app" | "users" | "notifications" | "reviews" | "about-settings" | "play-store" | "fraud-reports" | "countdowns" | "popups" | "html-code" | "apk-versions" | "r2-settings" {
  if (!profile) return "apps-manager";
  if (isProtectedOwnerEmail(profile.email) || normalizeUserRole(profile.role) === "super_admin") return "dashboard";
  if (hasUserPermission(profile, "analytics.view_all") || hasUserPermission(profile, "analytics.view_own")) return "dashboard";
  if (hasUserPermission(profile, "apps.view") || hasUserPermission(profile, "apps.edit_all") || hasUserPermission(profile, "apps.edit_own")) return "apps-manager";
  if (hasUserPermission(profile, "apps.create")) return "add-app";
  if (hasUserPermission(profile, "apps.upload_apk") || hasUserPermission(profile, "apps.manage_versions")) return "apk-versions";
  if (hasUserPermission(profile, "fraud_reports.view")) return "fraud-reports";
  if (hasUserPermission(profile, "users.view")) return "users";
  if (hasUserPermission(profile, "reviews.moderate") || hasUserPermission(profile, "reviews.reply")) return "reviews";
  if (hasUserPermission(profile, "push_notifications.manage") || hasUserPermission(profile, "announcements.manage")) return "notifications";
  if (hasUserPermission(profile, "about.manage") || hasUserPermission(profile, "settings.manage")) return "about-settings";
  if (hasUserPermission(profile, "settings.seo_manage")) return "play-store";
  if (hasUserPermission(profile, "countdowns.view") || hasUserPermission(profile, "countdowns.create") || hasUserPermission(profile, "countdowns.edit") || hasUserPermission(profile, "countdowns.publish") || hasUserPermission(profile, "countdowns.configure")) return "countdowns";
  if (hasUserPermission(profile, "ads.manage") || hasUserPermission(profile, "ads.diagnostics")) return "html-code";
  if (hasUserPermission(profile, "storage.cleanup") || hasUserPermission(profile, "audit_logs.view")) return "r2-settings";
  return "apps-manager";
}

function getUserRoleBadge(profile?: UserProfile | null): { label: string; className: string } {
  const role = isProtectedOwnerEmail(profile?.email) ? "super_admin" : normalizeUserRole(profile?.role);
  if (role === "super_admin") {
    return { label: "Super Admin", className: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800" };
  }
  if (role === "admin") {
    return { label: "Admin", className: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800" };
  }
  if (role === "developer") {
    return { label: "Developer", className: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800" };
  }
  return { label: "User", className: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700" };
}

const ADMIN_ROUTE_MAP: { [key: string]: string } = {
  "/admin/dashboard": "dashboard",
  "/admin/analytics": "analytics",
  "/admin/download-monitoring": "download-monitoring",
  "/admin/apps": "apps-manager",
  "/admin/apps/publish": "add-app",
  "/admin/fraud-reports": "fraud-reports",
  "/admin/users": "users",
  "/admin/reviews": "reviews",
  "/admin/about": "about-settings",
  "/admin/google-play-seo": "play-store",
  "/admin/notifications": "notifications",
  "/admin/countdowns": "countdowns",
  "/admin/popups": "popups",
  "/admin/html-code": "html-code",
  "/admin/apk-versions": "apk-versions",
  "/admin/r2": "r2-settings"
};

const ADMIN_TAB_TO_ROUTE: { [key: string]: string } = {
  "dashboard": "/admin/dashboard",
  "analytics": "/admin/analytics",
  "download-monitoring": "/admin/download-monitoring",
  "apps-manager": "/admin/apps",
  "add-app": "/admin/apps/publish",
  "apk-versions": "/admin/apk-versions",
  "fraud-reports": "/admin/fraud-reports",
  "users": "/admin/users",
  "reviews": "/admin/reviews",
  "about-settings": "/admin/about",
  "play-store": "/admin/google-play-seo",
  "notifications": "/admin/notifications",
  "countdowns": "/admin/countdowns",
  "popups": "/admin/popups",
  "html-code": "/admin/html-code",
  "r2-settings": "/admin/r2"
};

function AppContent() {
  // Theme state
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem("theme");
    if (saved) return saved === "dark";
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.innerWidth < 768;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobileViewport(mq.matches);
    update();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", update);
      return () => mq.removeEventListener("change", update);
    }
    return undefined;
  }, []);

  // Dynamic HTML Advertisement & Block renderer — handles static sandboxed HTML, responsive banner frames, and inline ad units
  // (Global/floating scripts like Adsterra Social Bar, HB Agency header, and AdSense Auto Ads mount via <LivePageAdScripts />.)
  const renderHtmlBlocksByPlacement = (placement: string) => {
    if (!Array.isArray(htmlBlocks) || htmlBlocks.length === 0) return null;
    const activePublishedBlocks = htmlBlocks.filter((b) => {
      if (!matchesPlacementSlot(b.placement || (b as any).placementLocation, placement)) {
        return false;
      }
      const code = b.html_code || (b as any).htmlContent || (b as any).code || "";
      if (!code.trim()) return false;
      if (classifyAdRenderMode(b) === "head_or_floating") return false;
      return isAdActiveForVisitor(b, { isMobileViewport }).eligible;
    });
    if (activePublishedBlocks.length === 0) return null;
    return (
      <div className="html-placement-wrapper space-y-4 my-4" id={`html-placement-${placement}`}>
        {activePublishedBlocks.map((block) => (
          <SandboxedHtmlAd key={block.id} block={block} />
        ))}
      </div>
    );
  };

  // Language state & detector
  const { t, i18n } = useTranslation();
  const [lang, setLang] = useState<string>(() => {
    const saved = localStorage.getItem("lang") || localStorage.getItem("i18nextLng");
    if (saved) return saved;
    // Auto-detect browser language if first visit
    if (typeof navigator !== "undefined" && navigator.language) {
      const browserCode = navigator.language.split("-")[0].toLowerCase();
      const match = LANGUAGES.find(l => l.code === browserCode || (l.code === "edo" && browserCode === "bin") || (l.code === "ful" && browserCode === "fuv") || (l.code === "kau" && browserCode === "kr"));
      if (match) return match.code;
    }
    return "en";
  });
  const [showLangPicker, setShowLangPicker] = useState(false);
  const langPickerRef = useRef<HTMLDivElement>(null);

  // Sync language selection & local storage & trigger full-site auto translator
  useEffect(() => {
    localStorage.setItem("lang", lang);
    localStorage.setItem("i18nextLng", lang);
    i18n.changeLanguage(lang);
    setAutoTranslatorLanguage(lang);
    initAutoTranslator(lang);
  }, [lang, i18n]);

  // Click outside listener for language picker
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (langPickerRef.current && !langPickerRef.current.contains(e.target as Node)) {
        setShowLangPicker(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);
  const [apps, setApps] = useState<AppDetails[]>(() => {
    try {
      const adminCache = localStorage.getItem("admin_apps_cache");
      if (adminCache) {
        const parsed = JSON.parse(adminCache);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
      const pubCache = localStorage.getItem("public_apps_cache");
      if (pubCache) {
        const parsed = JSON.parse(pubCache);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_APPS;
  });
  const [htmlBlocks, setHtmlBlocks] = useState<HtmlBlock[]>([]);
  const [aboutInfo, setAboutInfo] = useState<AboutInfoSettings>(DEFAULT_ABOUT_INFO);
  const [notifications, setNotifications] = useState<SystemNotification[]>(DEFAULT_NOTIFICATIONS);
  const [activeView, setActiveView] = useState<"landing" | "details" | "admin" | "wishlist" | "downloads" | "security" | "about" | "contact" | "faq" | "policies" | "terms" | "privacy" | "sitemap">("landing");
  const [policySection, setPolicySection] = useState<"all" | "download" | "submission" | "security" | "refund">("all");
  const [adminActiveTab, setAdminActiveTab] = useState<"dashboard" | "analytics" | "download-monitoring" | "apps-manager" | "add-app" | "users" | "notifications" | "reviews" | "about-settings" | "play-store" | "fraud-reports" | "countdowns" | "popups" | "html-code" | "apk-versions" | "r2-settings">("dashboard");
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);

  // Notifications drawer state
  const [showNotifDrawer, setShowNotifDrawer] = useState(false);
  const [notifFilter, setNotifFilter] = useState<"all" | "general" | "app_specific">("all");
  const [pushEnableStatus, setPushEnableStatus] = useState<{ type: "success" | "info" | "error"; message: string } | null>(null);
  const [isEnablingPush, setIsEnablingPush] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);

  const refreshNotifications = async () => {
    try {
      const notifs = await getSystemNotifications();
      if (Array.isArray(notifs)) {
        setNotifications(notifs);
      }
    } catch (err) {
      console.warn("Failed to refresh notifications:", err);
    }
  };

  // Auth States
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const userProfileUnsubscribeRef = useRef<(() => void) | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authName, setAuthName] = useState("");
  const [isSignUp, setIsSignUp] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  // OTP & Verification States
  const [isOtpStep, setIsOtpStep] = useState(false);
  const [enteredOtp, setEnteredOtp] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [verificationPendingEmail, setVerificationPendingEmail] = useState<string | null>(null);
  const [otpLoading, setOtpLoading] = useState(false);

  // Two-Factor Authentication Login Challenge Modal State
  const [pendingMfaChallenge, setPendingMfaChallenge] = useState<{
    mode: "server_totp" | "firebase_resolver";
    uid: string;
    email: string;
    displayName?: string;
    challengeToken?: string;
    recoveryCodesRemaining?: number;
    firebaseResolver?: any;
    profile?: UserProfile | null;
  } | null>(null);
  const [mfaChallengeInputMode, setMfaChallengeInputMode] = useState<"totp" | "recovery">("totp");
  const [mfaChallengeCode, setMfaChallengeCode] = useState("");
  const [mfaChallengeError, setMfaChallengeError] = useState<string | null>(null);
  const [mfaChallengeLoading, setMfaChallengeLoading] = useState(false);

  // Forgot Password / Reset Password States
  const [authScreen, setAuthScreen] = useState<"auth" | "forgot" | "reset">("auth");
  const [resetEmail, setResetEmail] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetSuccessMessage, setResetSuccessMessage] = useState<string | null>(null);

  // Clear forgot/reset password states when auth modal closes
  useEffect(() => {
    if (!showAuthModal) {
      setAuthScreen("auth");
      setResetEmail("");
      setResetCode("");
      setNewPassword("");
      setConfirmPassword("");
      setShowResetPassword(false);
      setResetSuccessMessage(null);
    }
  }, [showAuthModal]);

  // Paystack Redirect Status Banner State
  const [paymentStatusBanner, setPaymentStatusBanner] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // App loading state
  const [storeLoading, setStoreLoading] = useState(false);

  // Loading timeout and error state
  const [loadingTimedOut, setLoadingTimedOut] = useState(false);
  const [loadingError, setLoadingError] = useState<string | null>(null);

  // Debug & Diagnostics State (Removed)

  // Firestore quota status
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Fetch About Info Settings
  const refreshAboutInfo = () => {
    getAboutInfo().then(setAboutInfo).catch(() => {});
  };

  useEffect(() => {
    refreshAboutInfo();
  }, []);

  // Initialize Cloudflare R2 Store Analytics tracker & live visitor heartbeat
  useEffect(() => {
    const cleanup = initR2AnalyticsTracker();
    return cleanup;
  }, []);

  // Track page views and app interactions in Cloudflare R2
  useEffect(() => {
    trackR2PageView(`/${activeView}${selectedAppId ? `/${selectedAppId}` : ""}`);
    if (selectedAppId) {
      const target = apps.find(a => a.id === selectedAppId);
      trackR2AppView(selectedAppId, target?.name);
    }
  }, [activeView, selectedAppId, apps]);

  // Run approved bank-transfer purchases migration on mount
  useEffect(() => {
    runMigration().catch(err => console.warn("Migration failed on startup:", err));
  }, []);

  useEffect(() => {
    return onQuotaStatusChanged((val) => {
      setQuotaExceeded(val);
    });
  }, []);

  // Set up themes
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add("dark");
      root.style.colorScheme = "dark";
      localStorage.setItem("theme", "dark");
    } else {
      root.classList.remove("dark");
      root.style.colorScheme = "light";
      localStorage.setItem("theme", "light");
    }
  }, [darkMode]);

  // Resend cooldown timer countdown
  useEffect(() => {
    if (resendCooldown > 0) {
      const timer = setTimeout(() => {
        setResendCooldown(prev => prev - 1);
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [resendCooldown]);

  // Real-time listener for current user's profile document
  useEffect(() => {
    if (!userProfile?.uid || isDatabaseQuotaExceeded) {
      if (userProfileUnsubscribeRef.current) {
        userProfileUnsubscribeRef.current();
        userProfileUnsubscribeRef.current = null;
      }
      return;
    }

    console.log("Subscribing to real-time profile updates for:", userProfile.uid);
    if (userProfileUnsubscribeRef.current) {
      userProfileUnsubscribeRef.current();
    }

    userProfileUnsubscribeRef.current = onSnapshot(doc(db, "users", userProfile.uid), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data() as UserProfile;
        const oldRole = userProfile?.role;
        localStorage.setItem(`profile_${userProfile.uid}`, JSON.stringify(data));
        setUserProfile(data);
        if (oldRole && data.role !== oldRole) {
          console.log(`Role changed from ${oldRole} to ${data.role}. Refreshing session...`);
          const authUser = auth.currentUser;
          if (authUser) {
            authUser.getIdToken(true).then(() => {
              console.log("Auth session/role cache refreshed successfully with custom claims.");
            }).catch(e => {
              console.warn("Could not refresh token:", e);
            });
          }
        }
      }
    }, (err) => {
      console.warn("Error subscribing to user profile:", err);
    });

    return () => {
      if (userProfileUnsubscribeRef.current) {
        userProfileUnsubscribeRef.current();
        userProfileUnsubscribeRef.current = null;
      }
    };
  }, [userProfile?.uid]);

  async function verifySessionWithServerMfa(
    uid: string,
    email: string,
    displayName?: string,
    knownProfile?: UserProfile | null
  ): Promise<{ verified: boolean; profile?: UserProfile | null }> {
    setClientPendingAuthUid(uid);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const challengeRes = await fetch("/api/2fa/login/challenge", {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({}),
      });
      const challengeJson = await challengeRes.json().catch(() => ({}));
      if (challengeRes.ok && challengeJson.mfaSessionToken) {
        setClientMfaSessionToken(challengeJson.mfaSessionToken);
      }
      if (challengeRes.ok && challengeJson.requires2fa && challengeJson.challengeToken) {
        localStorage.removeItem("admin_logged_in");
        setUserProfile(null);
        setMfaChallengeInputMode("totp");
        setMfaChallengeCode("");
        setMfaChallengeError(null);
        setPendingMfaChallenge({
          mode: "server_totp",
          uid,
          email,
          displayName: displayName || knownProfile?.displayName || email.split("@")[0],
          challengeToken: challengeJson.challengeToken,
          recoveryCodesRemaining: Number(challengeJson.recoveryCodesRemaining ?? 0),
          profile: knownProfile || null,
        });
        return { verified: false };
      }
    } catch (err) {
      console.warn("[MFA Session Check] Warning:", err);
    }

    setClientPendingAuthUid(null);
    let profile = knownProfile || (await fetchUserProfile(uid));
    if (!profile && auth.currentUser && auth.currentUser.uid === uid) {
      profile = await createUserProfile(
        uid,
        email || auth.currentUser.email || "",
        displayName || auth.currentUser.displayName || email.split("@")[0] || "User",
        auth.currentUser.photoURL || undefined,
        true
      );
    }
    return { verified: true, profile };
  }

  // Handle Google Redirect Result and listen for Firebase Auth State Changes
  useEffect(() => {
    console.log("Firebase Auth state observer and redirect detector mounted.");
    
    // 1. Listen for auth state changes
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      console.log("onAuthStateChanged triggered:", firebaseUser ? `User ID ${firebaseUser.uid} is logged in` : "No active Firebase user");
      if (firebaseUser) {
        // Enforce email verification for email/password provider accounts
        const isPasswordProvider = firebaseUser.providerData.some(p => p.providerId === "password");
        if (isPasswordProvider && !firebaseUser.emailVerified) {
          console.log("User email is not verified. Redirecting to verification view.");
          setVerificationPendingEmail(firebaseUser.email);
          setUserProfile(null);
          return;
        }

        try {
          console.log("Syncing session & checking 2FA for:", firebaseUser.uid);
          const mfaSession = await verifySessionWithServerMfa(
            firebaseUser.uid,
            firebaseUser.email || "",
            firebaseUser.displayName || undefined
          );
          if (!mfaSession.verified) {
            setVerificationPendingEmail(null);
            return;
          }
          let profile = mfaSession.profile || null;
          if (profile && !profile.emailVerified) {
            profile = { ...profile, emailVerified: true };
            await updateUserProfile(profile.uid, { emailVerified: true });
          }
          setUserProfile(profile);
          if (hasConsoleAccess(profile)) {
            localStorage.setItem("admin_logged_in", "true");
          } else {
            localStorage.removeItem("admin_logged_in");
          }
          
          setVerificationPendingEmail(null);
          localStorage.setItem("current_uid", firebaseUser.uid);
        } catch (err: any) {
          console.error("Failed to sync profile on auth state change:", err);
        }
      } else {
        // If there's no Firebase User, check if we have a custom fallback logged-in user in localStorage
        const localUid = localStorage.getItem("current_uid");
        if (localUid) {
          console.log("No active Firebase Auth user, checking custom fallback session & 2FA:", localUid);
          try {
            const mfaSession = await verifySessionWithServerMfa(localUid, "");
            if (!mfaSession.verified) {
              setVerificationPendingEmail(null);
              return;
            }
            const profile = mfaSession.profile;
            if (profile) {
              setUserProfile(profile);
              if (hasConsoleAccess(profile)) {
                localStorage.setItem("admin_logged_in", "true");
              } else {
                localStorage.removeItem("admin_logged_in");
              }
              setVerificationPendingEmail(null);
              console.log("Custom fallback session verified and loaded successfully:", profile.displayName);
              return;
            }
          } catch (err) {
            console.error("Failed to restore custom fallback session on auth state change:", err);
          }
        }
        localStorage.removeItem("admin_logged_in");
        setUserProfile(null);
        setVerificationPendingEmail(null);
      }
    });

    // 2. Check for redirect results (for fallback sign-in)
    async function checkRedirect() {
      try {
        console.log("Checking for Google Sign-In redirect result...");
        const result = await getRedirectResult(auth);
        if (result && result.user) {
          const user = result.user;
          console.log("Google Redirect login success. User:", user.uid);
          const mfaSession = await verifySessionWithServerMfa(
            user.uid,
            user.email || "",
            user.displayName || undefined
          );
          setShowAuthModal(false);
          if (!mfaSession.verified) {
            setVerificationPendingEmail(null);
            return;
          }
          if (mfaSession.profile) {
            setUserProfile(mfaSession.profile);
          }
          setVerificationPendingEmail(null);
          localStorage.setItem("current_uid", user.uid);
          setActiveView("landing");
          console.log("User successfully authenticated via Redirect and sent to dashboard.");
        } else {
          console.log("No pending Google redirect result found.");
        }
      } catch (err: any) {
        console.error("Google redirect result handler error:", err);
        setAuthError(err?.message || "Failed to complete Google Sign-In redirect.");
      } finally {
        setAuthLoading(false);
      }
    }

    checkRedirect();

    return () => {
      console.log("Firebase Auth state observer unmounted.");
      unsubscribe();
    };
  }, []);

  // Load catalogs on mount and listen to real-time updates
  useEffect(() => {
    const unsubscribe = subscribeToApps(
      (list) => {
        // The API catalogue is authoritative. Apply empty results too so stale
        // in-memory apps cannot survive a publish/unpublish/delete transition.
        if (Array.isArray(list)) {
          setApps(list);
        }
        setStoreLoading(false);
        setLoadingTimedOut(false);
        setLoadingError(null);
      },
      (error) => {
        console.error("Failed to load real-time apps:", error);
        setStoreLoading(false);
      }
    );

    // Listen to authoritative server download count updates
    function handleDownloadUpdated(e: Event) {
      const customEvent = e as CustomEvent;
      if (customEvent.detail && customEvent.detail.appId) {
        const { appId, downloadsCount } = customEvent.detail;
        setApps(prev => prev.map(a => (a.id === appId || a.id === appId.replace(/_/g, "-") || a.id === appId.replace(/-/g, "_") || (a as any).slug === appId) ? { ...a, downloadsCount } : a));
        try {
          const cached = localStorage.getItem("admin_apps_cache");
          if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) {
              const updated = parsed.map((a: any) => (a.id === appId || a.id === appId.replace(/_/g, "-") || a.id === appId.replace(/-/g, "_") || a.slug === appId) ? { ...a, downloadsCount } : a);
              localStorage.setItem("admin_apps_cache", JSON.stringify(updated));
            }
          }
        } catch {}
      }
    }
    window.addEventListener("tonygists_download_updated", handleDownloadUpdated);

    // Sync additional background collections
    async function syncUserDataAndNotifs() {
      try {
        const notifs = await getSystemNotifications();
        if (notifs && notifs.length > 0) {
          setNotifications(notifs);
        }
        const loggedUser = localStorage.getItem("current_uid");
        if (loggedUser) {
          const profile = await fetchUserProfile(loggedUser);
          if (profile) {
            setUserProfile(profile);
          }
        }
      } catch (err) {
        console.error("Error syncing additional store data:", err);
      }
    }
    syncUserDataAndNotifs();

    let lastHtmlRefreshMs = Date.now();
    const refreshHtmlBlocks = (force = false) => {
      const now = Date.now();
      if (!force && now - lastHtmlRefreshMs < 5 * 60 * 1000) return;
      lastHtmlRefreshMs = now;
      getHtmlBlocks(force)
        .then((blocks) => {
          if (Array.isArray(blocks)) setHtmlBlocks(blocks);
        })
        .catch(() => {});
    };
    const handleHtmlBlocksChanged = () => refreshHtmlBlocks(true);
    const handleStorageChange = (ev: StorageEvent) => {
      if (ev.key === "html_blocks_cache") {
        refreshHtmlBlocks(true);
      }
    };
    const handleVisibilityRefresh = () => {
      if (document.visibilityState === "visible") {
        refreshHtmlBlocks(false);
      }
    };
    const handleFocusRefresh = () => {
      refreshHtmlBlocks(false);
    };
    window.addEventListener("tonygists:html-blocks-changed", handleHtmlBlocksChanged);
    window.addEventListener("storage", handleStorageChange);
    window.addEventListener("focus", handleFocusRefresh);
    document.addEventListener("visibilitychange", handleVisibilityRefresh);

    return () => {
      unsubscribe();
      window.removeEventListener("tonygists_download_updated", handleDownloadUpdated);
      window.removeEventListener("tonygists:html-blocks-changed", handleHtmlBlocksChanged);
      window.removeEventListener("storage", handleStorageChange);
      window.removeEventListener("focus", handleFocusRefresh);
      document.removeEventListener("visibilitychange", handleVisibilityRefresh);
    };
  }, []);

  useEffect(() => {
    if (activeView === "landing") {
      getHtmlBlocks(false)
        .then((blocks) => {
          if (Array.isArray(blocks)) setHtmlBlocks(blocks);
        })
        .catch(() => {});
    }
  }, [activeView]);

  // Keep userProfile synchronized across dashboards, tab switches, and window focus
  useEffect(() => {
    const refreshActiveProfile = async () => {
      const uid = auth.currentUser?.uid || localStorage.getItem("current_uid");
      if (!uid) return;
      try {
        const fresh = await fetchUserProfile(uid);
        if (fresh) {
          setUserProfile(fresh);
          if (hasConsoleAccess(fresh)) {
            localStorage.setItem("admin_logged_in", "true");
          } else {
            localStorage.removeItem("admin_logged_in");
          }
        }
      } catch {}
    };

    const handleProfileUpdated = (e: Event) => {
      const custom = e as CustomEvent<{ uid?: string; profile?: UserProfile }>;
      const activeUid = auth.currentUser?.uid || localStorage.getItem("current_uid") || userProfile?.uid;
      if (custom?.detail?.uid && activeUid && custom.detail.uid === activeUid) {
        if (custom.detail.profile) {
          setUserProfile(custom.detail.profile);
          if (hasConsoleAccess(custom.detail.profile)) {
            localStorage.setItem("admin_logged_in", "true");
          } else {
            localStorage.removeItem("admin_logged_in");
          }
        }
        refreshActiveProfile();
      }
    };

    const handleFocus = () => {
      refreshActiveProfile();
    };

    window.addEventListener("tonygists_profile_updated", handleProfileUpdated);
    window.addEventListener("focus", handleFocus);
    return () => {
      window.removeEventListener("tonygists_profile_updated", handleProfileUpdated);
      window.removeEventListener("focus", handleFocus);
    };
  }, [userProfile?.uid]);

  // Synchronize state with path-based routing (e.g. /apps/tonygists-browser)
  const syncRouteWithUrl = () => {
    const path = window.location.pathname;
    const searchParams = new URLSearchParams(window.location.search);
    
    // Check deep link via query param first (fallback)
    const queryAppId = searchParams.get("app");
    if (queryAppId) {
      const matched = apps.find(a => a.id === queryAppId);
      if (matched) {
        setSelectedAppId(matched.id);
        setActiveView("details");
        return;
      }
    }

    const isAppPath = path.startsWith("/apps/") || path.startsWith("/app/");
    if (isAppPath) {
      const prefix = path.startsWith("/apps/") ? "/apps/" : "/app/";
      const rawSlug = path.substring(prefix.length).replace(/\/$/, "").trim();
      const cleanLower = rawSlug.toLowerCase();
      const matched = apps.find(a => 
        (a.slug && a.slug.toLowerCase() === cleanLower) ||
        (a.id && a.id.toLowerCase() === cleanLower) ||
        (a.id && a.id.replace(/_/g, "-").toLowerCase() === cleanLower) ||
        (a.id && a.id.replace(/-/g, "_").toLowerCase() === cleanLower) ||
        (a.slug && a.slug.replace(/_/g, "-").toLowerCase() === cleanLower) ||
        (a.name && a.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") === cleanLower)
      );
      if (matched) {
        setSelectedAppId(matched.id);
        setActiveView("details");
      } else {
        // Fallback to custom 404 page if app not found (maybe loading is still in progress)
        if (apps.length > 0) {
          setActiveView("details");
          setSelectedAppId(null);
        }
      }
    } else if (path === "/admin" || path.startsWith("/admin/")) {
      setActiveView("admin");
      const matchedTab = ADMIN_ROUTE_MAP[path];
      if (matchedTab) {
        setAdminActiveTab(matchedTab as any);
      } else {
        if (path === "/admin" || path === "/admin/") {
          setAdminActiveTab(getDefaultConsoleTab(userProfile));
        } else {
          setAdminActiveTab("dashboard");
        }
      }
    } else if (
      path === "/sitemap" || 
      path === "/site-directory" || 
      path === "/seo-directory" || 
      (aboutInfo?.customSeoPageUrl && path === aboutInfo.customSeoPageUrl)
    ) {
      setActiveView("sitemap");
      setSelectedAppId(null);
    } else if (
      path === "/privacy" || 
      path === "/gdpr" || 
      path === "/gdpr-privacy-policy" || 
      (aboutInfo?.customPrivacyPolicyUrl && path === aboutInfo.customPrivacyPolicyUrl)
    ) {
      setActiveView("privacy");
      setSelectedAppId(null);
    } else if (path === "/download-policy") {
      setPolicySection("download");
      setActiveView("policies");
      setSelectedAppId(null);
    } else if (path === "/submission-policy") {
      setPolicySection("submission");
      setActiveView("policies");
      setSelectedAppId(null);
    } else if (path === "/security-policy") {
      setPolicySection("security");
      setActiveView("policies");
      setSelectedAppId(null);
    } else if (path === "/refund-policy") {
      setPolicySection("refund");
      setActiveView("policies");
      setSelectedAppId(null);
    } else if (["about", "contact", "faq", "policies", "wishlist", "downloads", "terms", "security", "account-security"].includes(path.substring(1))) {
      const sub = path.substring(1);
      if (sub === "policies") setPolicySection("all");
      setActiveView((sub === "account-security" ? "security" : sub) as any);
    } else if (path === "/purchases") {
      setActiveView("downloads");
    } else if (path === "/" || path === "") {
      setActiveView("landing");
      setSelectedAppId(null);
    }
  };

  // Synchronize routing on apps change and handle payment status redirects
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const purchaseSuccess = params.get("purchase-success");
    const premiumSuccess = params.get("premium-success");
    const purchaseError = params.get("purchase-error");
    const errMsg = params.get("error-message");
    const refCode = params.get("ref");

    if (premiumSuccess === "true") {
      setPaymentStatusBanner({
        type: "success",
        message: refCode
          ? `🎉 Welcome to Premium Membership! Your VIP subscription has been successfully activated (Ref: ${refCode}). Enjoy unlimited APK downloads and priority access!`
          : "🎉 Welcome to Premium Membership! Your VIP account has been successfully activated with unlimited APK downloads and priority benefits."
      });
      // Refresh user profile to immediately activate VIP membership
      const loggedUser = localStorage.getItem("current_uid") || auth.currentUser?.uid;
      if (loggedUser) {
        fetchUserProfile(loggedUser).then((profile) => {
          if (profile) {
            setUserProfile({ ...profile, isPremium: true });
          }
        });
      }
    } else if (purchaseSuccess === "true") {
      setPaymentStatusBanner({
        type: "success",
        message: "Payment successfully verified! Your app license has been activated. Tap 'Download Licensed APK' below to start your download."
      });
      // Refresh user profile to immediately show download button
      const loggedUser = localStorage.getItem("current_uid") || auth.currentUser?.uid;
      if (loggedUser) {
        fetchUserProfile(loggedUser).then((profile) => {
          if (profile) setUserProfile(profile);
        });
      }
    } else if (purchaseError === "true") {
      setPaymentStatusBanner({
        type: "error",
        message: errMsg ? `Payment Failed: ${decodeURIComponent(errMsg)}` : "Payment secure checkout was failed or cancelled."
      });
    }

    if (apps.length > 0) {
      syncRouteWithUrl();
    }

    // Clear parameters from the URL address bar to keep it pristine and prevent duplicate triggers
    if (purchaseSuccess || premiumSuccess || purchaseError || errMsg) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [apps]);

  // Listen to browser Back/Forward navigation
  useEffect(() => {
    const handlePopState = () => {
      syncRouteWithUrl();
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [apps]);

  // Unified navigateTo helper that handles window.history
  const navigateTo = (view: "landing" | "details" | "admin" | "wishlist" | "downloads" | "security" | "about" | "contact" | "faq" | "policies" | "terms" | "privacy" | "sitemap", appId: string | null = null) => {
    setActiveView(view);
    setSelectedAppId(appId);
    if (view === "policies") setPolicySection("all");
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
    
    let path = "/";
    if (view === "details" && appId) {
      const app = apps.find(a => a.id === appId);
      path = `/app/${app?.slug || appId}`;
    } else if (view === "admin") {
      const defaultTab = getDefaultConsoleTab(userProfile);
      const currentTab = adminActiveTab || defaultTab;
      path = ADMIN_TAB_TO_ROUTE[currentTab] || "/admin/dashboard";
      const uid = auth.currentUser?.uid || localStorage.getItem("current_uid");
      if (uid) {
        fetchUserProfile(uid).then((fresh) => {
          if (fresh) setUserProfile(fresh);
        }).catch(() => {});
      }
    } else if (view === "sitemap") {
      path = aboutInfo.customSeoPageUrl || "/site-directory";
    } else if (view === "privacy") {
      path = aboutInfo.customPrivacyPolicyUrl || "/privacy";
    } else if (view !== "landing") {
      path = `/${view}`;
    }
    
    if (window.location.pathname !== path) {
      window.history.pushState({ view, appId }, "", path);
    }
  };

  // Dynamic Document Title and SEO Meta Updater for client navigation & search crawlers
  useEffect(() => {
    const updateMetaTag = (selector: string, attrName: string, attrValue: string) => {
      let el = document.querySelector(selector);
      if (!el) {
        if (selector.startsWith('meta[')) {
          el = document.createElement('meta');
          const nameOrProp = selector.includes('property=') ? 'property' : 'name';
          const match = selector.match(/["'](.*?)["']/);
          if (match) el.setAttribute(nameOrProp, match[1]);
          document.head.appendChild(el);
        } else if (selector.startsWith('link[')) {
          el = document.createElement('link');
          const match = selector.match(/rel=["'](.*?)["']/);
          if (match) el.setAttribute('rel', match[1]);
          document.head.appendChild(el);
        }
      }
      if (el) {
        el.setAttribute(attrName, attrValue);
      }
    };

    const host = window.location.origin;

    if (activeView === "details" && selectedAppId) {
      const selectedApp = apps.find(a => a.id === selectedAppId);
      if (selectedApp) {
        const titleText = `${selectedApp.name} - Download Android APK | TonyGists App Store`;
        const descText = `${selectedApp.shortDescription || selectedApp.description || ''} Download ${selectedApp.name} APK safely on TonyGists App Store.`.trim();
        let appForImage: any = selectedApp;
        if (
          isGenericPlaceholderImage(selectedApp.promoBanner) &&
          isGenericPlaceholderImage((selectedApp as any).featureGraphic) &&
          isGenericPlaceholderImage(selectedApp.iconUrl || selectedApp.icon)
        ) {
          const defaultApp = DEFAULT_APPS.find(a => a.id === selectedApp.id || a.slug === selectedApp.slug);
          if (defaultApp) {
            appForImage = { ...defaultApp, ...selectedApp, iconUrl: selectedApp.iconUrl || defaultApp.iconUrl || defaultApp.icon };
          }
        }
        const resolved = resolveBestAppImage(appForImage, host, "preview");
        const appImg = resolved.url;

        document.title = titleText;
        updateMetaTag('meta[name="description"]', 'content', descText);
        updateMetaTag('link[rel="canonical"]', 'href', window.location.href);
        updateMetaTag('meta[property="og:type"]', 'content', 'website');
        updateMetaTag('meta[property="og:site_name"]', 'content', 'TonyGists App Store');
        updateMetaTag('meta[property="og:title"]', 'content', titleText);
        updateMetaTag('meta[property="og:description"]', 'content', descText);
        updateMetaTag('meta[property="og:image"]', 'content', appImg);
        updateMetaTag('meta[property="og:image:secure_url"]', 'content', appImg);
        updateMetaTag('meta[property="og:image:width"]', 'content', '1200');
        updateMetaTag('meta[property="og:image:height"]', 'content', '630');
        updateMetaTag('meta[property="og:image:alt"]', 'content', resolved.alt);
        updateMetaTag('meta[property="og:url"]', 'content', window.location.href);
        updateMetaTag('meta[name="twitter:card"]', 'content', 'summary_large_image');
        updateMetaTag('meta[name="twitter:title"]', 'content', titleText);
        updateMetaTag('meta[name="twitter:description"]', 'content', descText);
        updateMetaTag('meta[name="twitter:image"]', 'content', appImg);
        updateMetaTag('meta[name="twitter:image:alt"]', 'content', resolved.alt);
        updateMetaTag('meta[name="twitter:url"]', 'content', window.location.href);
        updateMetaTag('link[rel="image_src"]', 'href', appImg);
        updateMetaTag('link[rel="apple-touch-icon"]', 'href', appImg);
      }
    } else if (activeView === "admin") {
      let titleText = "Admin Console - TonyGists App Store";
      const descText = "TonyGists App Store Administrator Console. Manage published apps, user catalog, and reviews.";
      const defaultImg = `${host}/android-chrome-512x512.png`;

      const titleMap: { [key: string]: string } = {
        "dashboard": "Admin Dashboard - Tonygists Market Manager",
        "analytics": "Store & Download Analytics - Admin Console",
        "download-monitoring": "App Download Monitoring - Admin Console",
        "apps-manager": "Manage Apps - Tonygists App Catalog",
        "add-app": "Publish App - Tonygists Publisher Hub",
        "fraud-reports": "Fraud Reports - Admin Console",
        "users": "Store Users - Admin Console",
        "notifications": "Notifications Broadcaster - Admin Console",
        "reviews": "User Reviews - Admin Console",
        "about-settings": "About Section - Admin Console",
        "play-store": "Google Play & SEO - Admin Console",
        "countdowns": "Smart Countdown Manager - Admin Console",
        "popups": "Popup Management - Admin Console",
        "html-code": "HTML Code Manager - Admin Console",
        "apk-versions": "APK Version Management - Admin Console"
      };

      if (titleMap[adminActiveTab]) {
        titleText = `${titleMap[adminActiveTab]} | TonyGists App Store`;
      }

      document.title = titleText;
      updateMetaTag('meta[name="description"]', 'content', descText);
      updateMetaTag('meta[property="og:title"]', 'content', titleText);
      updateMetaTag('meta[property="og:description"]', 'content', descText);
      updateMetaTag('meta[property="og:image"]', 'content', defaultImg);
      updateMetaTag('meta[property="og:image:secure_url"]', 'content', defaultImg);
      updateMetaTag('meta[property="og:url"]', 'content', window.location.href);
      updateMetaTag('meta[property="twitter:title"]', 'content', titleText);
      updateMetaTag('meta[property="twitter:description"]', 'content', descText);
      updateMetaTag('meta[property="twitter:image"]', 'content', defaultImg);
      updateMetaTag('meta[name="twitter:image"]', 'content', defaultImg);
      updateMetaTag('link[rel="image_src"]', 'href', defaultImg);
      updateMetaTag('link[rel="apple-touch-icon"]', 'href', defaultImg);
    } else if (activeView === "sitemap") {
      const titleText = "HTML Sitemap - All Apps, Categories & APK Downloads | TonyGists App Store";
      const descText = "Full directory index of all verified Android APK applications, categories, Afrobeats news, daily devotionals, and resources on TonyGists App Store.";
      const defaultImg = `${host}/android-chrome-512x512.png`;

      document.title = titleText;
      updateMetaTag('meta[name="description"]', 'content', descText);
      updateMetaTag('meta[property="og:title"]', 'content', titleText);
      updateMetaTag('meta[property="og:description"]', 'content', descText);
      updateMetaTag('meta[property="og:image"]', 'content', defaultImg);
      updateMetaTag('meta[property="og:image:secure_url"]', 'content', defaultImg);
      updateMetaTag('meta[property="og:url"]', 'content', window.location.href);
      updateMetaTag('meta[property="twitter:title"]', 'content', titleText);
      updateMetaTag('meta[property="twitter:description"]', 'content', descText);
      updateMetaTag('meta[property="twitter:image"]', 'content', defaultImg);
      updateMetaTag('meta[name="twitter:image"]', 'content', defaultImg);
      updateMetaTag('link[rel="image_src"]', 'href', defaultImg);
      updateMetaTag('link[rel="apple-touch-icon"]', 'href', defaultImg);
    } else if (activeView === "about" || activeView === "contact" || activeView === "faq" || activeView === "policies" || activeView === "terms" || activeView === "privacy") {
      const pageMeta: Record<string, { title: string; desc: string }> = {
        about: {
          title: "About Us | Tonygists App Store",
          desc: "Learn about Tonygists App Store by Tonygists Media and Tech Hub — our mission, vision, and core values."
        },
        contact: {
          title: "Contact & Support | Tonygists App Store",
          desc: "Reach Tonygists App Store support at tonygists@gmail.com or +234 705 801 6223."
        },
        faq: {
          title: "Frequently Asked Questions | Tonygists App Store",
          desc: "Answers to common questions about discovering and installing Android APKs on Tonygists App Store."
        },
        policies: {
          title: "Marketplace Policies & Safety Standards | Tonygists App Store",
          desc: "Review Download Policy, Application Submission Policy, Security Policy, and Refund Policy for Tonygists App Store."
        },
        terms: {
          title: "Terms of Service | Tonygists App Store",
          desc: "Review the terms of service and distribution guidelines for Tonygists App Store."
        },
        privacy: {
          title: "Privacy Policy | Tonygists App Store",
          desc: "Learn how Tonygists App Store protects user privacy and platform data."
        }
      };
      const meta = pageMeta[activeView];
      const defaultImg = `${host}/android-chrome-512x512.png`;
      document.title = meta.title;
      updateMetaTag('meta[name="description"]', 'content', meta.desc);
      updateMetaTag('meta[property="og:title"]', 'content', meta.title);
      updateMetaTag('meta[property="og:description"]', 'content', meta.desc);
      updateMetaTag('meta[property="og:image"]', 'content', defaultImg);
      updateMetaTag('meta[property="og:url"]', 'content', window.location.href);
      updateMetaTag('meta[name="twitter:title"]', 'content', meta.title);
      updateMetaTag('meta[name="twitter:description"]', 'content', meta.desc);
      updateMetaTag('meta[name="twitter:image"]', 'content', defaultImg);
    } else {
      const defaultTitle = "Tonygists App Store | Discover and Download Android Apps";
      const defaultDesc = "Discover useful Android applications on Tonygists App Store. Explore productivity, education, entertainment, communication, games and digital tools.";
      const defaultImg = `${host}/android-chrome-512x512.png`;

      document.title = defaultTitle;
      updateMetaTag('meta[name="description"]', 'content', defaultDesc);
      updateMetaTag('meta[property="og:title"]', 'content', defaultTitle);
      updateMetaTag('meta[property="og:description"]', 'content', defaultDesc);
      updateMetaTag('meta[property="og:image"]', 'content', defaultImg);
      updateMetaTag('meta[property="og:image:secure_url"]', 'content', defaultImg);
      updateMetaTag('meta[property="og:url"]', 'content', window.location.href);
      updateMetaTag('meta[name="twitter:title"]', 'content', defaultTitle);
      updateMetaTag('meta[name="twitter:description"]', 'content', defaultDesc);
      updateMetaTag('meta[name="twitter:image"]', 'content', defaultImg);
      updateMetaTag('link[rel="image_src"]', 'href', defaultImg);
      updateMetaTag('link[rel="apple-touch-icon"]', 'href', defaultImg);
    }
  }, [activeView, selectedAppId, apps, adminActiveTab]);

  const handleAdminTabChange = (tab: "dashboard" | "analytics" | "download-monitoring" | "apps-manager" | "add-app" | "users" | "notifications" | "reviews" | "about-settings" | "play-store" | "fraud-reports" | "countdowns" | "popups" | "html-code" | "apk-versions" | "r2-settings") => {
    setAdminActiveTab(tab);
    const targetPath = ADMIN_TAB_TO_ROUTE[tab] || "/admin/dashboard";
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ view: "admin", tab }, "", targetPath);
    }
  };

  // Handle direct-load authorization check and deep links
  useEffect(() => {
    if (authLoading) return;

    const path = window.location.pathname;
    if (path.startsWith("/admin")) {
      if (!userProfile) {
        // Direct load when not logged in: trigger auth modal automatically
        setShowAuthModal(true);
      } else {
        // Logged in: verify administrative, developer, or custom-permissioned console privileges
        const consoleAllowed = hasConsoleAccess(userProfile);
        if (consoleAllowed) {
          if (path === "/admin" || path === "/admin/") {
            const defaultTab = getDefaultConsoleTab(userProfile);
            setAdminActiveTab(defaultTab);
            window.history.replaceState({ view: "admin" }, "", ADMIN_TAB_TO_ROUTE[defaultTab]);
          } else {
            const matchedTab = ADMIN_ROUTE_MAP[path];
            if (matchedTab) {
              setAdminActiveTab(matchedTab as any);
            }
          }
        }
      }
    }
  }, [userProfile, authLoading]);

  async function syncStoreData(patch?: { updatedApp?: AppDetails; deletedAppId?: string; forceReload?: boolean }) {
    if (patch?.updatedApp && !patch.forceReload) {
      const saved = patch.updatedApp;
      const savedIdLower = String(saved.id || "").toLowerCase();
      setApps((prev) => {
        const idx = prev.findIndex((a) => String(a.id || "").toLowerCase() === savedIdLower);
        const nextList =
          idx >= 0
            ? prev.map((a, i) => (i === idx ? { ...a, ...saved } : a))
            : [saved, ...prev];
        try {
          const isUserAdmin = Boolean(hasConsoleAccess(userProfile) || localStorage.getItem("admin_logged_in") === "true");
          localStorage.setItem(isUserAdmin ? "admin_apps_cache" : "public_apps_cache", JSON.stringify(nextList));
          if (isUserAdmin) {
            const pubCached = localStorage.getItem("public_apps_cache");
            if (pubCached) {
              const parsedPub = JSON.parse(pubCached);
              if (Array.isArray(parsedPub)) {
                const isPub = saved.published !== false && (saved.status || "published") === "published";
                const pubIdx = parsedPub.findIndex((a: any) => String(a?.id || "").toLowerCase() === savedIdLower);
                const nextPub = isPub
                  ? pubIdx >= 0
                    ? parsedPub.map((a: any, i: number) => (i === pubIdx ? { ...a, ...saved } : a))
                    : [saved, ...parsedPub]
                  : parsedPub.filter((a: any) => String(a?.id || "").toLowerCase() !== savedIdLower);
                localStorage.setItem("public_apps_cache", JSON.stringify(nextPub));
              }
            }
          }
        } catch {}
        return nextList;
      });
      setStoreLoading(false);
      setLoadingTimedOut(false);
      setLoadingError(null);
      return;
    }

    if (patch?.deletedAppId && !patch.forceReload) {
      const delIdLower = String(patch.deletedAppId).toLowerCase();
      setApps((prev) => {
        const nextList = prev.filter((a) => String(a.id || "").toLowerCase() !== delIdLower);
        try {
          for (const key of ["admin_apps_cache", "public_apps_cache"]) {
            const cached = localStorage.getItem(key);
            if (cached) {
              const parsed = JSON.parse(cached);
              if (Array.isArray(parsed)) {
                localStorage.setItem(
                  key,
                  JSON.stringify(parsed.filter((a: any) => String(a?.id || "").toLowerCase() !== delIdLower))
                );
              }
            }
          }
        } catch {}
        return nextList;
      });
      return;
    }

    const hasCachedData = apps.length > 0;
    if (!hasCachedData) {
      setStoreLoading(true);
    }
    setLoadingTimedOut(false);
    setLoadingError(null);

    // 10-second timeout on Firestore query as requested
    const timeoutId = setTimeout(() => {
      setLoadingTimedOut(true);
      setStoreLoading(false);
    }, 10000);

    try {
      const isUserAdmin = Boolean(hasConsoleAccess(userProfile) || localStorage.getItem("admin_logged_in") === "true");
      const list = await getApps(true, isUserAdmin);
      clearTimeout(timeoutId);
      // The Cloudflare D1 response is authoritative, including a valid empty list.
      // Keeping the previous React state here resurrected apps that were no longer
      // present in the server catalogue after a publish/status transition.
      setApps(Array.isArray(list) ? list : []);

      const notifs = await getSystemNotifications();
      if (notifs && notifs.length > 0) {
        setNotifications(notifs);
      }

      const aboutData = await getAboutInfo();
      if (aboutData) {
        setAboutInfo(aboutData);
      }

      try {
        const hBlocks = await getHtmlBlocks(true);
        if (hBlocks) {
          setHtmlBlocks(hBlocks);
        }
      } catch (err) {
        console.warn("Failed to load HTML blocks:", err);
      }

      // Auto check active local user
      const loggedUser = localStorage.getItem("current_uid");
      if (loggedUser) {
        const profile = await fetchUserProfile(loggedUser);
        if (profile) {
          setUserProfile(profile);
        }
      }
      setStoreLoading(false);
    } catch (e: any) {
      clearTimeout(timeoutId);
      console.error(e);
      setLoadingError(getReadableFirebaseError(e));
      setStoreLoading(false);
    }
  }

  const handleRetryLoading = () => {
    setStoreLoading(true);
    setLoadingTimedOut(false);
    setLoadingError(null);
    syncStoreData();
  };

  function getReadableFirebaseError(error: any): string {
    if (!error) return "An unknown error occurred.";
    const msg = error.message || String(error);
    const code = error.code || "";

    if (code.includes("resource-exhausted") || msg.toLowerCase().includes("quota") || msg.toLowerCase().includes("rate exceeded") || msg.toLowerCase().includes("resource_exhausted")) {
      return "Database Quota Limit: The database has temporarily reached its usage limits. Local fallback data is being loaded.";
    }
    if (code.includes("network-request-failed") || msg.toLowerCase().includes("network error") || msg.toLowerCase().includes("failed to fetch")) {
      return "Network Error: Please check your internet connection.";
    }
    if (code.includes("permission-denied") || msg.toLowerCase().includes("permission-denied") || msg.toLowerCase().includes("permission denied")) {
      return "Permission Denied: You do not have permissions to access this database.";
    }
    if (code.includes("unavailable") || msg.toLowerCase().includes("unavailable") || msg.toLowerCase().includes("firestore-unavailable")) {
      return "Firestore Unavailable: The database is temporarily offline.";
    }
    if (code.startsWith("auth/") || msg.toLowerCase().includes("auth")) {
      return `Authentication Failed: ${msg.replace("Firebase: ", "")}`;
    }
    if (code.startsWith("storage/") || msg.toLowerCase().includes("storage")) {
      return "Storage Error: Failed to access cloud storage.";
    }
    return msg;
  }

  // Helper to trigger secure 6-digit OTP generation and Resend email delivery from the server
  async function generateAndSendOtp(email: string) {
    const formattedEmail = email.trim().toLowerCase();
    
    try {
      const response = await fetch("/api/auth/send-otp-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: formattedEmail })
      });
      
      const resData = await response.json();
      if (!response.ok || !resData.success) {
        throw new Error(resData.message || "Failed to send verification code from server.");
      }
      
      // Output to console clearly so the user can easily copy/test it in preview
      if (resData.otp) {
        console.log(`\n========================================\n[TONYGISTS STORE] SECURITY VERIFICATION\nEmail: ${formattedEmail}\n6-Digit OTP: ${resData.otp}\n========================================\n`);
      }
    } catch (err: any) {
      console.error("OTP sending error:", err);
      throw err;
    }

    setResendCooldown(60);
  }

  // Handle Authentication submit
  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);

    if (!authEmail.trim() || !authPassword.trim()) {
      setAuthError("Email and Password are required.");
      setAuthLoading(false);
      return;
    }

    const emailLower = authEmail.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(emailLower)) {
      setAuthError("Invalid email format. Please enter a valid email address.");
      setAuthLoading(false);
      return;
    }

    try {
      console.log(`Starting ${isSignUp ? "registration" : "login"} for email:`, authEmail.trim());
      
      if (isSignUp) {
        if (!authName.trim()) {
          setAuthError("Display name is required for registration.");
          setAuthLoading(false);
          return;
        }

        // Prevent duplicate accounts: check if user already exists in Firestore
        try {
          const q = query(collection(db, "users"), where("email", "==", emailLower));
          const snap = await getDocs(q);
          if (!snap.empty) {
            setAuthError("This email is already registered. Please sign in instead.");
            setAuthLoading(false);
            return;
          }
        } catch (e) {
          console.warn("Firestore unique check failed:", e);
        }

        // Trigger secure OTP sending and transition to the OTP screen
        await generateAndSendOtp(authEmail);
        setIsOtpStep(true);
        setAuthError(null);
        setAuthLoading(false);
        return;
      } else {
        // Sign in existing user
        let loggedInProfile: any = null;
        let loggedInUid: string = "";

        try {
          const userCredential = await signInWithEmailAndPassword(auth, authEmail.trim(), authPassword.trim());
          console.log("Firebase user logged in successfully:", userCredential.user.uid);
          loggedInUid = userCredential.user.uid;
          
          // Block access and require verification if email is not verified
          if (!userCredential.user.emailVerified) {
            console.log("Email not verified for logged in user. Blocking access.");
            setVerificationPendingEmail(userCredential.user.email);
            
            try {
              await sendEmailVerification(userCredential.user);
            } catch (err) {
              console.warn("Background verification email link trigger failed:", err);
            }
            
            setUserProfile(null);
            setShowAuthModal(false);
            setAuthLoading(false);
            return;
          }

          const mfaSession = await verifySessionWithServerMfa(
            userCredential.user.uid,
            userCredential.user.email || authEmail.trim(),
            userCredential.user.displayName || undefined
          );
          if (!mfaSession.verified) {
            setShowAuthModal(false);
            setAuthEmail("");
            setAuthPassword("");
            setAuthName("");
            setAuthLoading(false);
            return;
          }

          let profile = mfaSession.profile;
          if (!profile) {
            const emailLower = authEmail.trim().toLowerCase();
            const isTony = isProtectedOwnerEmail(emailLower);
            const dName = isTony ? "Tonygists Owner" : authEmail.split("@")[0];
            profile = await createUserProfile(userCredential.user.uid, authEmail.trim(), dName, undefined, true);
          } else if (!profile.emailVerified) {
            profile = { ...profile, emailVerified: true };
            await updateUserProfile(profile.uid, { emailVerified: true });
          }
          loggedInProfile = profile;
        } catch (authErr: any) {
          if (authErr?.code === "auth/multi-factor-auth-required") {
            const resolver = getMultiFactorResolver(auth, authErr);
            setShowAuthModal(false);
            setMfaChallengeInputMode("totp");
            setMfaChallengeCode("");
            setMfaChallengeError(null);
            setPendingMfaChallenge({
              mode: "firebase_resolver",
              uid: "",
              email: authEmail.trim(),
              firebaseResolver: resolver,
            });
            setAuthLoading(false);
            return;
          }

          console.warn("Client-side Firebase login failed, trying secure local login fallback:", authErr?.message || authErr);
          
          const fallbackRes = await fetch("/api/auth/login-fallback", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({
              email: authEmail.trim().toLowerCase(),
              password: authPassword.trim()
            })
          });

          const fallbackData = await fallbackRes.json();
          if (!fallbackRes.ok || !fallbackData.success) {
            const errorObj = new Error(fallbackData.message || authErr.message || "Invalid credentials.") as any;
            errorObj.code = authErr.code || "auth/invalid-credential";
            throw errorObj;
          }

          if (fallbackData.requires2fa && fallbackData.challengeToken) {
            const pendingUid = String(fallbackData.profile?.uid || "");
            setClientPendingAuthUid(pendingUid);
            localStorage.removeItem("admin_logged_in");
            setUserProfile(null);
            setShowAuthModal(false);
            setAuthEmail("");
            setAuthPassword("");
            setAuthName("");
            setMfaChallengeInputMode("totp");
            setMfaChallengeCode("");
            setMfaChallengeError(null);
            setPendingMfaChallenge({
              mode: "server_totp",
              uid: pendingUid,
              email: fallbackData.profile?.email || authEmail.trim().toLowerCase(),
              displayName: fallbackData.profile?.displayName,
              challengeToken: fallbackData.challengeToken,
              recoveryCodesRemaining: Number(fallbackData.recoveryCodesRemaining ?? 0),
              profile: null,
            });
            setAuthLoading(false);
            return;
          }

          loggedInProfile = fallbackData.profile;
          loggedInUid = fallbackData.profile.uid;
        }

        setUserProfile(loggedInProfile);
        localStorage.setItem("current_uid", loggedInUid);
        if (hasConsoleAccess(loggedInProfile)) {
          localStorage.setItem("admin_logged_in", "true");
        } else {
          localStorage.removeItem("admin_logged_in");
        }
        setShowAuthModal(false);
        setAuthEmail("");
        setAuthPassword("");
        setAuthName("");
        setActiveView("landing");
        console.log("Login flow completed. Redirected user to landing/dashboard.");
      }
    } catch (err: any) {
      console.error("Authentication submit error:", err);
      let friendlyMessage = err.message || "Authentication process failed.";
      
      // If the error message is raw firebase/auth, or contains raw code identifiers, map to elegant user-friendly alerts
      if (friendlyMessage.includes("Firebase:") || friendlyMessage.includes("auth/") || !err.message) {
        if (err.code === "auth/email-already-in-use" || err.code === "auth/account-exists-with-different-credential") {
          friendlyMessage = "This email is already registered. Please sign in instead.";
        } else if (err.code === "auth/invalid-credential" || err.code === "auth/wrong-password" || err.code === "auth/user-not-found") {
          friendlyMessage = "Invalid email or password. Please try again.";
        } else if (err.code === "auth/weak-password") {
          friendlyMessage = "Password is too weak. Please use at least 6 characters.";
        } else if (err.code === "auth/invalid-email") {
          friendlyMessage = "Invalid email format. Please check your email.";
        } else {
          friendlyMessage = "Invalid email or password. Please try again.";
        }
      }
      setAuthError(friendlyMessage);
    } finally {
      setAuthLoading(false);
    }
  }

  // Handle OTP submission and verification
  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setOtpLoading(true);
    setAuthError(null);

    const formattedEmail = authEmail.trim().toLowerCase();
    const cleanOtp = enteredOtp.trim();

    if (cleanOtp.length !== 6 || isNaN(Number(cleanOtp))) {
      setAuthError("Please enter a valid 6-digit verification code.");
      setOtpLoading(false);
      return;
    }

    try {
      // 1. Fetch OTP from Firestore, falling back to D1 via /api/auth/verify-otp
      let otpVerified = false;
      let firestoreMissingOrFailed = false;
      try {
        const otpDoc = await getDoc(doc(db, "otps", formattedEmail));
        if (otpDoc.exists()) {
          const data = otpDoc.data();
          const now = new Date().toISOString();

          if (data.expiresAt < now) {
            setAuthError("The verification code has expired. Please request a new one.");
            setOtpLoading(false);
            return;
          }

          if (data.otp !== cleanOtp) {
            setAuthError("Invalid verification code. Please check and try again.");
            setOtpLoading(false);
            return;
          }

          await updateDoc(doc(db, "otps", formattedEmail), { verified: true }).catch(() => {});
          otpVerified = true;
        } else {
          firestoreMissingOrFailed = true;
        }
      } catch {
        firestoreMissingOrFailed = true;
      }

      if (!otpVerified && firestoreMissingOrFailed) {
        const verifyRes = await fetch("/api/auth/verify-otp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: formattedEmail, otp: cleanOtp }),
        });
        const verifyData = await verifyRes.json().catch(() => ({}));
        if (!verifyRes.ok || !verifyData?.success) {
          setAuthError(verifyData?.message || "No verification code found for this email. Please request a new one.");
          setOtpLoading(false);
          return;
        }
        otpVerified = true;
      }

      // 2. Create user with Firebase Auth since they verified the OTP first!
      console.log("OTP successfully verified! Creating Firebase Auth user...");
      let finalProfile: any = null;
      let finalUid: string = "";

      try {
        const userCredential = await createUserWithEmailAndPassword(auth, formattedEmail, authPassword.trim());
        console.log("Firebase Auth user created:", userCredential.user.uid);
        finalUid = userCredential.user.uid;

        // 3. Create the user profile in Firestore
        finalProfile = await createUserProfile(
          userCredential.user.uid,
          formattedEmail,
          authName.trim(),
          undefined,
          true // emailVerified: true
        );

        // 4. Send Firebase Auth verification email link so auth.currentUser.emailVerified gets updated on Firebase side too
        try {
          await sendEmailVerification(userCredential.user);
        } catch (err) {
          console.warn("Could not trigger firebase email verification background link:", err);
        }
      } catch (authErr: any) {
        console.warn("Client-side Firebase Auth registration failed, attempting secure fallback registration:", authErr?.message || authErr);
        
        // Let's call our backend secure fallback registration
        const fbRegisterRes = await fetch("/api/auth/register-fallback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: formattedEmail,
            password: authPassword.trim(),
            name: authName.trim()
          })
        });

        const fbRegisterData = await fbRegisterRes.json();
        if (!fbRegisterRes.ok || !fbRegisterData.success) {
          throw new Error(fbRegisterData.message || "Failed to complete fallback registration.");
        }

        finalProfile = fbRegisterData.profile;
        finalUid = fbRegisterData.profile.uid;
      }

      setUserProfile(finalProfile);
      localStorage.setItem("current_uid", finalUid);
      if (hasConsoleAccess(finalProfile)) {
        localStorage.setItem("admin_logged_in", "true");
      } else {
        localStorage.removeItem("admin_logged_in");
      }

      // Clean up states
      setIsOtpStep(false);
      setEnteredOtp("");
      setShowAuthModal(false);
      setAuthEmail("");
      setAuthPassword("");
      setAuthName("");
      setActiveView("landing");
      console.log("Registration and verification completed successfully!");
    } catch (err: any) {
      console.error("OTP Verification Error:", err);
      let friendlyMsg = err.message || "Failed to verify code.";
      if (err.code === "auth/email-already-in-use") {
        friendlyMsg = "This email was registered recently. Please sign in instead.";
      } else if (err.code === "auth/weak-password") {
        friendlyMsg = "Password is too weak. Please use at least 6 characters.";
      }
      setAuthError(friendlyMsg);
    } finally {
      setOtpLoading(false);
    }
  }

  // Handle OTP resending
  async function handleResendOtp() {
    if (resendCooldown > 0) return;
    setOtpLoading(true);
    setAuthError(null);
    try {
      await generateAndSendOtp(authEmail);
      setAuthError("A new 6-digit verification code has been sent.");
    } catch (err: any) {
      setAuthError(`Failed to resend code: ${err.message || err}`);
    } finally {
      setOtpLoading(false);
    }
  }

  // Handle Forgot Password submission
  async function handleForgotPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setResetSuccessMessage(null);
    setAuthLoading(true);

    const emailVal = resetEmail.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(emailVal)) {
      setAuthError("Invalid email format. Please enter a valid email address.");
      setAuthLoading(false);
      return;
    }

    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: emailVal })
      });

      const resData = await response.json();
      if (!response.ok) {
        setAuthError(resData.message || "Failed to initiate password reset.");
        setAuthLoading(false);
        return;
      }

      setResetSuccessMessage("A password reset link has been sent to your email.");
      // Transition to reset screen after short delay, so they can enter the code they received
      setTimeout(() => {
        setAuthScreen("reset");
        setAuthError(null);
        setResetSuccessMessage(null);
      }, 1500);

    } catch (err: any) {
      console.error("Forgot password submit error:", err);
      setAuthError(err.message || "Connection failed. Please try again.");
    } finally {
      setAuthLoading(false);
    }
  }

  // Handle Reset Password submission
  async function handleResetPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setResetSuccessMessage(null);
    setAuthLoading(true);

    if (newPassword.length < 8) {
      setAuthError("Password must be at least 8 characters long.");
      setAuthLoading(false);
      return;
    }

    if (newPassword !== confirmPassword) {
      setAuthError("Passwords do not match. Please verify your passwords.");
      setAuthLoading(false);
      return;
    }

    const cleanCode = resetCode.trim();
    if (cleanCode.length !== 6 || isNaN(Number(cleanCode))) {
      setAuthError("Please enter a valid 6-digit verification code.");
      setAuthLoading(false);
      return;
    }

    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: resetEmail.trim().toLowerCase(),
          code: cleanCode,
          newPassword: newPassword
        })
      });

      const resData = await response.json();
      if (!response.ok) {
        setAuthError(resData.message || "Failed to reset password.");
        setAuthLoading(false);
        return;
      }

      setResetSuccessMessage("Your password has been successfully reset. Redirecting to login...");
      setTimeout(() => {
        setAuthScreen("auth");
        setIsSignUp(false);
        setAuthError(null);
        setResetSuccessMessage(null);
        setNewPassword("");
        setConfirmPassword("");
        setResetCode("");
      }, 2000);

    } catch (err: any) {
      console.error("Reset password submit error:", err);
      setAuthError(err.message || "Connection failed. Please try again.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleGoogleSignIn() {
    setAuthError(null);
    setAuthLoading(true);
    try {
      console.log("Initiating Google Sign-In with popup...");
      googleProvider.setCustomParameters({ prompt: "select_account" });
      const result = await signInWithPopup(auth, googleProvider);
      console.log("Google Sign-In popup finished. Result UID:", result?.user?.uid);
      if (result && result.user) {
        const user = result.user;
        const mfaSession = await verifySessionWithServerMfa(
          user.uid,
          user.email || "",
          user.displayName || undefined
        );
        setShowAuthModal(false);
        if (!mfaSession.verified) {
          return;
        }
        let profile = mfaSession.profile;
        if (!profile) {
          console.log("No existing profile found. Creating Firestore record for Google user:", user.uid);
          profile = await createUserProfile(
            user.uid,
            user.email || "",
            user.displayName || user.email?.split("@")[0] || "User",
            user.photoURL || undefined,
            true
          );
        }
        setUserProfile(profile);
        localStorage.setItem("current_uid", user.uid);
        if (hasConsoleAccess(profile)) {
          localStorage.setItem("admin_logged_in", "true");
        } else {
          localStorage.removeItem("admin_logged_in");
        }
        setActiveView("landing");
        console.log("Google Auth succeeded. User redirected to dashboard.");
      } else {
        console.warn("signInWithPopup completed but returned no user object.");
        setAuthError("Google Sign-In completed with no user information.");
      }
    } catch (err: any) {
      if (err?.code === "auth/multi-factor-auth-required") {
        const resolver = getMultiFactorResolver(auth, err);
        setShowAuthModal(false);
        setMfaChallengeInputMode("totp");
        setMfaChallengeCode("");
        setMfaChallengeError(null);
        setPendingMfaChallenge({
          mode: "firebase_resolver",
          uid: "",
          email: "",
          firebaseResolver: resolver,
        });
        setAuthLoading(false);
        return;
      }
      console.warn("Google signInWithPopup error, analyzing for redirect fallback:", err);
      if (
        err.code === "auth/popup-blocked" || 
        err.code === "auth/popup-closed-by-user" || 
        err.code === "auth/cancelled-popup-request" ||
        err.message?.includes("popup")
      ) {
        if (err.code === "auth/popup-closed-by-user") {
          console.log("Google popup closed by user. Cancelling loader.");
          setAuthError("Google Sign-In was cancelled.");
          setAuthLoading(false);
          return;
        }
        
        console.log("Popup blocked or failed. Attempting Google Redirect sign-in fallback...");
        try {
          await signInWithRedirect(auth, googleProvider);
        } catch (redirectErr: any) {
          console.error("Google signInWithRedirect fallback error:", redirectErr);
          setAuthError(redirectErr?.message || "Failed to start Google redirect sign-in.");
          setAuthLoading(false);
        }
      } else {
        console.error("Google popup sign-in general failure:", err);
        setAuthError(err?.message || "Google Sign-In failed.");
        setAuthLoading(false);
      }
    } finally {
      setTimeout(() => {
        setAuthLoading(false);
      }, 500);
    }
  }

  async function handleMfaChallengeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingMfaChallenge) return;

    const cleanInput = mfaChallengeCode.trim();
    if (!cleanInput) {
      setMfaChallengeError(
        mfaChallengeInputMode === "recovery"
          ? "Enter a backup recovery code."
          : "Enter your 6-digit authenticator code."
      );
      return;
    }

    setMfaChallengeLoading(true);
    setMfaChallengeError(null);
    try {
      if (pendingMfaChallenge.mode === "firebase_resolver" && pendingMfaChallenge.firebaseResolver) {
        const resolver = pendingMfaChallenge.firebaseResolver;
        const totpHint =
          resolver.hints.find((h: any) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID) ||
          resolver.hints[0];
        if (!totpHint) {
          throw new Error("No TOTP factor found on this account.");
        }
        const assertion = TotpMultiFactorGenerator.assertionForSignIn(
          totpHint.uid,
          cleanInput.replace(/\D/g, "").slice(0, 6)
        );
        const cred = await resolver.resolveSignIn(assertion);
        const u = cred.user;
        await u.getIdToken(true).catch(() => {});
        const challengeHeaders = await getClientAuthHeaders({ "Content-Type": "application/json" });
        const syncRes = await fetch("/api/2fa/login/challenge", {
          method: "POST",
          headers: challengeHeaders,
          credentials: "include",
          body: JSON.stringify({}),
        }).catch(() => null);
        const syncJson = syncRes ? await syncRes.json().catch(() => ({})) : {};
        if (syncJson?.mfaSessionToken) {
          setClientMfaSessionToken(syncJson.mfaSessionToken);
        }
        const profile =
          (await fetchUserProfile(u.uid)) ||
          (await createUserProfile(u.uid, u.email || "", u.displayName || "User", u.photoURL || undefined, true));
        setPendingMfaChallenge(null);
        setMfaChallengeCode("");
        setUserProfile(profile);
        localStorage.setItem("current_uid", u.uid);
        if (hasConsoleAccess(profile)) {
          localStorage.setItem("admin_logged_in", "true");
        }
        return;
      }

      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/2fa/login/verify", {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify(
          mfaChallengeInputMode === "recovery"
            ? { challengeToken: pendingMfaChallenge.challengeToken, recoveryCode: cleanInput }
            : { challengeToken: pendingMfaChallenge.challengeToken, code: cleanInput.replace(/\D/g, "").slice(0, 6) }
        ),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setMfaChallengeError(json.message || "Invalid verification code.");
        return;
      }

      if (json.mfaSessionToken) {
        setClientMfaSessionToken(json.mfaSessionToken);
      }
      const verifiedUid = pendingMfaChallenge.uid;
      localStorage.setItem("current_uid", verifiedUid);
      setClientPendingAuthUid(null);

      let profile = await fetchUserProfile(verifiedUid);
      if (!profile && pendingMfaChallenge.profile) {
        profile = pendingMfaChallenge.profile;
      }
      if (!profile && auth.currentUser && auth.currentUser.uid === verifiedUid) {
        profile = await createUserProfile(
          verifiedUid,
          auth.currentUser.email || pendingMfaChallenge.email || "",
          auth.currentUser.displayName || pendingMfaChallenge.displayName || "User",
          auth.currentUser.photoURL || undefined,
          true
        );
      }

      setPendingMfaChallenge(null);
      setMfaChallengeCode("");
      if (profile) {
        setUserProfile(profile);
        if (hasConsoleAccess(profile)) {
          localStorage.setItem("admin_logged_in", "true");
        } else {
          localStorage.removeItem("admin_logged_in");
        }
      }
    } catch (err: any) {
      setMfaChallengeError(err?.message || "Failed to verify two-factor authentication code.");
    } finally {
      setMfaChallengeLoading(false);
    }
  }

  async function handleLogOut() {
    console.log("Logging out user...");
    setShowUserMenu(false);
    setClientMfaSessionToken(null);
    setClientPendingAuthUid(null);
    setPendingMfaChallenge(null);
    setMfaChallengeCode("");
    setMfaChallengeError(null);
    localStorage.removeItem("current_uid");
    localStorage.removeItem("admin_logged_in");
    localStorage.removeItem("tonygists_admin");
    if (userProfileUnsubscribeRef.current) {
      userProfileUnsubscribeRef.current();
      userProfileUnsubscribeRef.current = null;
    }
    setUserProfile(null);
    setVerificationPendingEmail(null);
    setActiveView("landing");

    fetch("/api/2fa/logout", { method: "POST", credentials: "include" }).catch(() => {});

    try {
      await signOut(auth);
      console.log("Firebase signOut success.");
    } catch (e) {
      console.warn("Firebase signOut error:", e);
    }
    console.log("User session cleared locally and redirected to home landing.");
  }

  const activeApp = apps.find(a => a.id === selectedAppId);

  if (verificationPendingEmail) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4" id="verification-overlay-view">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-xl space-y-6 text-center animate-fade-in" id="verification-overlay-card">
          <div className="mx-auto h-16 w-16 bg-indigo-100 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 rounded-full flex items-center justify-center animate-pulse" id="verification-icon-wrap">
            <Mail className="h-8 w-8" />
          </div>
          
          <div className="space-y-2">
            <h2 className="text-xl font-black text-slate-900 dark:text-white">{t("Verify Your Email Address")}</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Please verify your email address before continuing.
            </p>
            <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-850 py-2 px-3 rounded-xl border border-slate-100 dark:border-slate-800 break-all inline-block" id="pending-email-badge">
              {verificationPendingEmail}
            </p>
          </div>

          <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200/50 dark:border-amber-900/30 rounded-2xl p-4 text-left" id="verification-info-alert">
            <p className="text-xs text-amber-800 dark:text-amber-300 font-medium leading-relaxed">
              We have sent a secure verification link to your email address. Please check your inbox (including your spam/junk folder) and click the link to confirm your ownership.
            </p>
          </div>

          <div className="space-y-3">
            <button
              onClick={async () => {
                setOtpLoading(true);
                setAuthError(null);
                try {
                  if (auth.currentUser) {
                    await auth.currentUser.reload();
                    if (auth.currentUser.emailVerified) {
                      console.log("Email successfully verified by link!");
                      // Create/update profile
                      let profile = await fetchUserProfile(auth.currentUser.uid);
                      if (!profile) {
                        profile = await createUserProfile(
                          auth.currentUser.uid,
                          auth.currentUser.email || "",
                          auth.currentUser.displayName || auth.currentUser.email?.split("@")[0] || "User",
                          auth.currentUser.photoURL || undefined,
                          true
                        );
                      } else if (!profile.emailVerified) {
                        profile = { ...profile, emailVerified: true };
                        await updateUserProfile(profile.uid, { emailVerified: true });
                      }
                      setUserProfile(profile);
                      if (hasConsoleAccess(profile)) {
                        localStorage.setItem("admin_logged_in", "true");
                      } else {
                        localStorage.removeItem("admin_logged_in");
                      }
                      setVerificationPendingEmail(null);
                    } else {
                      setAuthError("We couldn't confirm your verification yet. Please ensure you clicked the link in the email.");
                    }
                  }
                } catch (err: any) {
                  setAuthError(`Verification check failed: ${err.message || err}`);
                } finally {
                  setOtpLoading(false);
                }
              }}
              disabled={otpLoading}
              className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 transition-all shadow-md active:scale-95 cursor-pointer"
              id="confirm-verified-btn"
            >
              {otpLoading ? (
                <>
                  <div className="h-4 w-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Checking Status...
                </>
              ) : (
                "I Have Clicked the Verification Link"
              )}
            </button>

            <div className="flex gap-3">
              <button
                onClick={async () => {
                  if (resendCooldown > 0) return;
                  setOtpLoading(true);
                  setAuthError(null);
                  try {
                    if (auth.currentUser) {
                      await sendEmailVerification(auth.currentUser);
                      setResendCooldown(60);
                      setAuthError("Verification link has been resent.");
                    }
                  } catch (err: any) {
                    setAuthError(`Failed to resend: ${err.message || err}`);
                  } finally {
                    setOtpLoading(false);
                  }
                }}
                disabled={otpLoading || resendCooldown > 0}
                className="flex-1 py-2.5 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-850 disabled:opacity-50 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                id="resend-verification-link-btn"
              >
                {resendCooldown > 0 ? `Resend link (${resendCooldown}s)` : "Resend Link"}
              </button>

              <button
                onClick={async () => {
                  setOtpLoading(true);
                  try {
                    await handleLogOut();
                  } catch (e) {
                    console.error("Signout failed:", e);
                  } finally {
                    setOtpLoading(false);
                  }
                }}
                disabled={otpLoading}
                className="flex-1 py-2.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/20 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                id="logout-unverified-btn"
              >
                Sign Out
              </button>
            </div>
          </div>

          {authError && <p className="text-xs font-semibold text-rose-500 bg-rose-50 dark:bg-rose-950/20 p-3 rounded-xl border border-rose-100 dark:border-rose-900/40">{authError}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors duration-300" id="app-viewport">
      
      {/* GLOBAL HEADER BAR */}
      <header className="sticky top-0 z-40 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md border-b border-slate-100 dark:border-slate-800 py-2 sm:py-3.5 px-2 sm:px-4 flex flex-col gap-1 sm:gap-1.5" id="global-header">
        <div className="max-w-7xl mx-auto w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-4 min-w-0">
          <div className="w-full sm:w-auto flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-1.5 gap-y-1 sm:gap-4 min-w-0 sm:flex-1">
            {/* Logo element */}
            <div className="cursor-pointer min-w-0 shrink-0" onClick={() => navigateTo("landing")} id="header-logo-container">
              <AppLogo showText={true} size="sm" hideTaglineOnMobile={true} />
            </div>

          {/* Nav Links Toolbar Desktop */}
          <nav className="hidden md:flex items-center gap-5 text-xs lg:text-sm font-bold text-slate-600 dark:text-slate-300" id="header-desktop-nav" aria-label="Main navigation">
            <button 
              onClick={() => navigateTo("landing")} 
              className={`hover:text-violet-700 dark:hover:text-violet-400 transition-colors cursor-pointer ${activeView === "landing" ? "text-violet-700 dark:text-violet-400 font-extrabold" : ""}`}
              id="nav-btn-home"
            >
              {t("Apps Catalog")}
            </button>
            <button 
              onClick={() => navigateTo("about")} 
              className={`hover:text-violet-700 dark:hover:text-violet-400 transition-colors cursor-pointer ${activeView === "about" ? "text-violet-700 dark:text-violet-400 font-extrabold" : ""}`}
              id="nav-btn-about"
            >
              {t("About", "About")}
            </button>
            <button 
              onClick={() => navigateTo("policies")} 
              className={`hover:text-violet-700 dark:hover:text-violet-400 transition-colors cursor-pointer ${activeView === "policies" ? "text-violet-700 dark:text-violet-400 font-extrabold" : ""}`}
              id="nav-btn-policies"
            >
              {t("Policies", "Policies")}
            </button>
            <button 
              onClick={() => navigateTo("faq")} 
              className={`hover:text-violet-700 dark:hover:text-violet-400 transition-colors cursor-pointer ${activeView === "faq" ? "text-violet-700 dark:text-violet-400 font-extrabold" : ""}`}
              id="nav-btn-faq"
            >
              {t("FAQ", "FAQ")}
            </button>
            <button 
              onClick={() => navigateTo("contact")} 
              className={`hover:text-violet-700 dark:hover:text-violet-400 transition-colors cursor-pointer ${activeView === "contact" ? "text-violet-700 dark:text-violet-400 font-extrabold" : ""}`}
              id="nav-btn-contact"
            >
              {t("Contact", "Contact")}
            </button>
            {hasConsoleAccess(userProfile) && (
              <button 
                onClick={() => navigateTo("admin")} 
                className={`hover:text-violet-700 dark:hover:text-violet-400 transition-colors flex items-center gap-1 cursor-pointer ${activeView === "admin" ? "text-violet-700 dark:text-violet-400 font-extrabold" : ""}`}
                id="nav-btn-admin"
              >
                <PlusCircle className="h-4 w-4" /> {t("admin")}
              </button>
            )}
          </nav>

          {/* Quick Config Actions (Language, Theme, Alerts, User) */}
          <div className="flex items-center gap-1 min-[390px]:gap-1.5 sm:gap-2.5 md:gap-3 shrink-0 ml-auto sm:ml-0" id="header-quick-actions">
            
            {/* Admin Console Quick Mobile Button */}
            {hasConsoleAccess(userProfile) && (
              <button
                onClick={() => navigateTo("admin")}
                className={`h-7 w-7 sm:h-auto sm:w-auto sm:p-2 rounded-xl transition-all flex items-center justify-center gap-1.5 text-xs font-black shrink-0 ${
                  activeView === "admin"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/10"
                    : "bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/60 text-indigo-600 dark:text-indigo-400"
                }`}
                id="btn-admin-mobile-quick"
                title="Admin Console"
                aria-label="Admin Console"
              >
                <PlusCircle className="h-4 w-4" />
                <span className="hidden sm:inline">{t("Admin")}</span>
              </button>
            )}

            {/* Language drop down */}
            <div className="relative shrink-0" ref={langPickerRef} id="lang-picker-dropdown">
              <button
                onClick={() => setShowLangPicker(!showLangPicker)}
                className="h-7 w-7 sm:h-auto sm:w-auto sm:p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-500 dark:text-slate-450 transition-colors flex items-center justify-center gap-1 text-xs font-bold"
                id="btn-lang-picker"
                title={t("Select Language", "Select Language")}
                aria-label={t("Select Language", "Select Language")}
              >
                <Globe className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                <span className="uppercase hidden sm:inline">{getLangBadge(lang)}</span>
              </button>
              
              <AnimatePresence>
                {showLangPicker && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.95 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 top-9 sm:top-11 w-52 max-w-[calc(100vw-1rem)] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-2 shadow-2xl z-50 max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60"
                  >
                    <div className="px-2.5 py-1.5 mb-1 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      {t("Select Language", "Select Language")}
                    </div>
                    <div className="pt-1 space-y-0.5">
                      {LANGUAGES.map((item) => {
                        const isSelected = lang === item.code;
                        return (
                          <button
                            key={item.code}
                            onClick={() => {
                              setLang(item.code);
                              setShowLangPicker(false);
                            }}
                            className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold transition-all flex items-center justify-between group ${
                              isSelected
                                ? "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-bold shadow-xs"
                                : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80"
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <span className="text-sm leading-none">{item.flag}</span>
                              <span className="truncate">{item.name}</span>
                            </span>
                            {isSelected && (
                              <Check className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Dark mode button toggle */}
            <button
              onClick={() => setDarkMode(!darkMode)}
              className="h-7 w-7 sm:h-auto sm:w-auto sm:p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-600 dark:text-slate-300 transition-colors flex items-center justify-center shrink-0"
              id="btn-theme-toggle"
              title={darkMode ? t("Switch to light mode", "Switch to light mode") : t("Switch to dark mode", "Switch to dark mode")}
              aria-label={darkMode ? t("Switch to light mode", "Switch to light mode") : t("Switch to dark mode", "Switch to dark mode")}
            >
              {darkMode ? <Sun className="h-4 w-4 sm:h-4.5 sm:w-4.5" /> : <Moon className="h-4 w-4 sm:h-4.5 sm:w-4.5" />}
            </button>

            {/* Notifications Bell badge */}
            {(() => {
              const readerId = getNotificationReaderId();
              const unreadCount = notifications.filter((n) => {
                const readList = n.isReadBy || n.read_by || [];
                return !(n.is_read || (Array.isArray(readList) && readList.includes(readerId)));
              }).length;
              return (
                <div className="relative shrink-0" id="notifications-bell-wrapper">
                  <button
                    onClick={() => {
                      setShowNotifDrawer(true);
                      refreshNotifications();
                    }}
                    className="h-7 w-7 sm:h-auto sm:w-auto sm:p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-600 dark:text-slate-300 transition-colors flex items-center justify-center relative"
                    id="btn-notifications-drawer-toggle"
                    title={t("Notifications", "Notifications")}
                    aria-label={t("Notifications", "Notifications")}
                  >
                    <Bell className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
                    {unreadCount > 0 && (
                      <span
                        className="absolute -top-1 -right-0.5 sm:-right-1 min-w-[16px] h-[16px] sm:min-w-[18px] sm:h-[18px] px-0.5 sm:px-1 bg-indigo-600 text-white text-[9px] sm:text-[10px] font-black rounded-full flex items-center justify-center shadow-sm tabular-nums"
                        id="notif-unread-badge"
                      >
                        {unreadCount > 9 ? "9+" : unreadCount}
                      </span>
                    )}
                  </button>
                </div>
              );
            })()}

            {/* Authentication user profile card or log-in button */}
            {userProfile ? (
              <div 
                className="relative group shrink-0" 
                id="user-profile-menu"
                onMouseLeave={() => setShowUserMenu(false)}
              >
                <button 
                  onClick={() => setShowUserMenu(!showUserMenu)}
                  className="flex items-center p-0.5 sm:p-1 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0" 
                  id="btn-user-menu"
                  aria-label={userProfile.displayName || "User menu"}
                >
                  <img
                    src={userProfile.photoURL || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(userProfile.displayName)}`}
                    alt={userProfile.displayName}
                    className="h-7 w-7 sm:h-8 sm:w-8 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                    referrerPolicy="no-referrer"
                  />
                </button>

                <div className={`absolute right-0 top-9 sm:top-10 w-52 max-w-[calc(100vw-1rem)] bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 p-2 shadow-xl transition-all animate-fade-in z-50 ${showUserMenu ? "block" : "hidden group-hover:block"}`}>
                  <div className="px-2 py-1.5 border-b border-slate-100 dark:border-slate-800/80 mb-1.5 space-y-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <p className="text-xs font-black text-slate-900 dark:text-white line-clamp-1">{userProfile.displayName}</p>
                      {(() => {
                        const badge = getUserRoleBadge(userProfile);
                        return (
                          <span className={`px-1.5 py-0.5 rounded-md border text-[9px] font-black uppercase tracking-wider shrink-0 ${badge.className}`} data-testid="user-dashboard-role-badge">
                            {badge.label}
                          </span>
                        );
                      })()}
                    </div>
                    <span className="text-[10px] text-slate-400 block line-clamp-1">{userProfile.email}</span>
                  </div>

                  {hasConsoleAccess(userProfile) && (
                    <button
                      onClick={() => { navigateTo("admin"); setShowUserMenu(false); }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-black text-indigo-600 dark:text-indigo-400 hover:bg-slate-50 dark:hover:bg-slate-850 flex items-center gap-1.5 mb-1 bg-indigo-50/50 dark:bg-indigo-950/25"
                    >
                      <PlusCircle className="h-4 w-4 text-indigo-500" /> {t("admin", "Admin Console")}
                    </button>
                  )}

                  <button
                    onClick={() => { navigateTo("wishlist"); setShowUserMenu(false); }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-650 dark:text-slate-350 hover:bg-slate-50 dark:hover:bg-slate-850 flex items-center gap-1.5"
                  >
                    <Heart className="h-4 w-4 text-rose-500" /> {t("wishlist")}
                  </button>

                  <button
                    onClick={() => { navigateTo("downloads"); setShowUserMenu(false); }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-650 dark:text-slate-350 hover:bg-slate-50 dark:hover:bg-slate-850 flex items-center gap-1.5"
                  >
                    <Download className="h-4 w-4 text-blue-500" /> {t("downloads")}
                  </button>

                  <button
                    onClick={() => { navigateTo("security"); setShowUserMenu(false); }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-650 dark:text-slate-350 hover:bg-slate-50 dark:hover:bg-slate-850 flex items-center gap-1.5"
                    id="menu-account-security-btn"
                  >
                    <KeyRound className="h-4 w-4 text-emerald-500" /> {t("Account & Security", "Account & Security")}
                  </button>

                  <button
                    onClick={() => { handleLogOut(); setShowUserMenu(false); }}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50/50 dark:hover:bg-rose-950/20 flex items-center gap-1.5 mt-1 border-t border-slate-50 dark:border-slate-800/50 pt-1.5"
                  >
                    <LogOut className="h-4 w-4" /> {t("signout")}
                  </button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => { setIsSignUp(false); setShowAuthModal(true); }}
                className="px-2.5 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] sm:text-xs font-extrabold tracking-tight transition-all shadow-md shadow-indigo-500/10 shrink-0 whitespace-nowrap flex items-center justify-center"
                id="btn-signin-modal-trigger"
              >
                {t("signin")}
              </button>
            )}

          </div>
          </div>

          {/* Mobile Brand Tagline Line (keeps full tagline legible without clipping header icons) */}
          <p
            onClick={() => navigateTo("landing")}
            className="sm:hidden text-[8.5px] font-semibold text-gray-500 dark:text-gray-400 tracking-[0.12em] uppercase leading-none pl-[34px] -mt-0.5 truncate cursor-pointer"
            id="header-mobile-tagline"
          >
            Discover. Download. Experience.
          </p>
        </div>

        {/* Mobile Quick Navigation Strip */}
        <nav className="flex md:hidden items-center justify-between gap-1 overflow-x-auto pb-0.5 pt-1 border-t border-slate-100/80 dark:border-slate-800/80 text-[11px] font-bold text-slate-600 dark:text-slate-300" aria-label="Mobile navigation" id="header-mobile-nav">
          <button
            onClick={() => navigateTo("landing")}
            className={`px-2 py-1 rounded-lg shrink-0 whitespace-nowrap ${activeView === "landing" ? "bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 font-extrabold" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`}
          >
            {t("Catalog", "Catalog")}
          </button>
          <button
            onClick={() => navigateTo("about")}
            className={`px-2 py-1 rounded-lg shrink-0 whitespace-nowrap ${activeView === "about" ? "bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 font-extrabold" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`}
          >
            {t("About", "About")}
          </button>
          <button
            onClick={() => navigateTo("policies")}
            className={`px-2 py-1 rounded-lg shrink-0 whitespace-nowrap ${activeView === "policies" ? "bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 font-extrabold" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`}
          >
            {t("Policies", "Policies")}
          </button>
          <button
            onClick={() => navigateTo("faq")}
            className={`px-2 py-1 rounded-lg shrink-0 whitespace-nowrap ${activeView === "faq" ? "bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 font-extrabold" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`}
          >
            {t("FAQ", "FAQ")}
          </button>
          <button
            onClick={() => navigateTo("contact")}
            className={`px-2 py-1 rounded-lg shrink-0 whitespace-nowrap ${activeView === "contact" ? "bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 font-extrabold" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`}
          >
            {t("Contact", "Contact")}
          </button>
        </nav>
      </header>

      <LivePageAdScripts blocks={htmlBlocks} enabled={activeView !== "admin"} />
      {activeView !== "landing" && activeView !== "admin" && renderHtmlBlocksByPlacement("top_of_dashboard")}

      {/* CORE VIEWPORT CANVAS CONTAINER */}
      <main className="flex-1 py-6 max-w-7xl mx-auto w-full px-4" id="main-content-canvas">

        {paymentStatusBanner && (
          <div 
            className={`mb-6 p-4 rounded-2xl flex items-center justify-between border ${
              paymentStatusBanner.type === "success" 
                ? "bg-emerald-50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-400 border-emerald-100 dark:border-emerald-900/30" 
                : "bg-rose-50 dark:bg-rose-950/20 text-rose-800 dark:text-rose-400 border-rose-100 dark:border-rose-900/30"
            }`}
            id="payment-status-banner"
          >
            <div className="flex items-center gap-3">
              {paymentStatusBanner.type === "success" ? (
                <CheckCircle className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <XCircle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0" />
              )}
              <p className="text-sm font-semibold">{paymentStatusBanner.message}</p>
            </div>
            <button 
              onClick={() => setPaymentStatusBanner(null)}
              className="text-xs font-bold underline cursor-pointer hover:opacity-80"
            >
              {t("Dismiss", "Dismiss")}
            </button>
          </div>
        )}

        {storeLoading && apps.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 space-y-4 text-center" id="store-global-loader">
            {loadingTimedOut ? (
              <div className="space-y-4 max-w-md p-6 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-xl animate-fade-in mx-auto">
                <div className="inline-flex items-center justify-center h-14 w-14 rounded-full bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400">
                  <AlertCircle className="h-7 w-7" />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">{t("Unable to load apps")}</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {loadingError || t("The connection timed out after 5 seconds. Guests can still browse offline.", "The connection timed out after 5 seconds. Guests can still browse offline.")}
                </p>
                <div className="pt-2">
                  <button
                    onClick={handleRetryLoading}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl text-xs sm:text-sm transition-all shadow-md active:scale-95 cursor-pointer"
                    id="loader-retry-btn"
                  >
                    {t("Retry Connection", "Retry Connection")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center space-y-3">
                <div className="h-10 w-10 border-3 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                <p className="text-sm font-semibold text-slate-400">{t("Loading apps...", "Loading apps...")}</p>
              </div>
            )}
          </div>
        ) : (
          <AnimatePresence mode="wait">
            {activeView === "landing" && (
              <LandingPage
                apps={apps}
                userProfile={userProfile}
                onSelectApp={(id) => navigateTo("details", id)}
                onNavigatePage={(view) => navigateTo(view)}
                onNavigateToTab={(tab) => {
                  if (!userProfile) {
                    setShowAuthModal(true);
                  } else {
                    navigateTo(tab as any);
                  }
                }}
                renderHtmlBlocks={renderHtmlBlocksByPlacement}
                hasCustomHomepageCountdown={htmlBlocks.some((b) => {
                  const pl = b.placement || (b as any).placementLocation;
                  const matches =
                    matchesPlacementSlot(pl, "top_of_dashboard") ||
                    matchesPlacementSlot(pl, "below_welcome") ||
                    matchesPlacementSlot(pl, "between_listings");
                  const code = b.html_code || (b as any).htmlContent || (b as any).code || "";
                  return (
                    matches &&
                    isAdActiveForVisitor(b).eligible &&
                    (code.includes("countdown-widget.js") || code.includes("tonygists-countdown"))
                  );
                })}
              />
            )}

            {activeView === "details" && activeApp && (
              <AppDetailsView
                app={activeApp}
                allApps={apps}
                userProfile={userProfile}
                onBack={() => navigateTo("landing")}
                onSelectApp={(id) => navigateTo("details", id)}
                onUpdateProfile={(updated) => setUserProfile(updated)}
              />
            )}

            {activeView === "details" && !activeApp && (
              <div className="max-w-2xl mx-auto my-12 p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl text-center space-y-4 shadow-sm" id="app-not-found-card">
                <div className="mx-auto h-16 w-16 bg-amber-100 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 rounded-full flex items-center justify-center">
                  <AlertCircle className="h-8 w-8" />
                </div>
                <h2 className="text-xl font-black text-slate-900 dark:text-white">{t("App No Longer Available", "App No Longer Available")}</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {t("This application has been removed or deleted from TonyGists App Store by administrators and is no longer available for download.", "This application has been removed or deleted from TonyGists App Store by administrators and is no longer available for download.")}
                </p>
                <div className="pt-2">
                  <button
                    onClick={() => navigateTo("landing")}
                    className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-sm transition-all shadow-md shadow-indigo-500/20"
                    id="return-catalog-btn"
                  >
                    {t("Browse Store Catalog", "Browse Store Catalog")}
                  </button>
                </div>
              </div>
            )}

            {activeView === "admin" && (() => {
              const isConsoleAuthorized = hasConsoleAccess(userProfile);

              if (!userProfile) {
                return (
                  <div className="max-w-md mx-auto my-16 p-8 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-xl text-center space-y-6" id="admin-auth-required">
                    <div className="h-16 w-16 mx-auto rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                      <Lock className="h-8 w-8" />
                    </div>
                    <div className="space-y-2">
                      <h2 className="text-xl font-black text-slate-950 dark:text-white">{t("Authentication Required", "Authentication Required")}</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {t("You must sign in to your administrator or developer account to access the Tonygists App Store Admin Console.", "You must sign in to your administrator or developer account to access the Tonygists App Store Admin Console.")}
                      </p>
                    </div>
                    <button
                      onClick={() => setShowAuthModal(true)}
                      className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs transition-all shadow-md shadow-indigo-500/10 cursor-pointer"
                    >
                      {t("Sign In to Admin Console", "Sign In to Admin Console")}
                    </button>
                  </div>
                );
              }

              if (!isConsoleAuthorized) {
                return (
                  <div className="max-w-md mx-auto my-16 p-8 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-xl text-center space-y-6" id="admin-unauthorized">
                    <div className="h-16 w-16 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                      <ShieldAlert className="h-8 w-8" />
                    </div>
                    <div className="space-y-2">
                      <h2 className="text-xl font-black text-slate-950 dark:text-white">{t("Unauthorized Access", "Unauthorized Access")}</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Your account ({userProfile.email}) does not have administrative or developer permissions on this platform.
                      </p>
                    </div>
                    <button
                      onClick={() => navigateTo("landing")}
                      className="w-full py-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs transition-all cursor-pointer"
                    >
                      {t("Return to Store Catalog", "Return to Store Catalog")}
                    </button>
                  </div>
                );
              }

              return (
                <ErrorBoundary fallbackTitle="Admin Console Encountered a Render Issue" onReset={() => window.location.reload()}>
                  <AdminPanel
                    userEmail={userProfile?.email || ""}
                    onAppModified={syncStoreData}
                    onNotificationsUpdated={refreshNotifications}
                    activeTab={adminActiveTab}
                    onTabChange={handleAdminTabChange}
                    currentUserProfile={userProfile}
                  />
                </ErrorBoundary>
              );
            })()}

            {/* Custom activity logs view */}
            {activeView === "wishlist" && (
              <div className="space-y-6 max-w-4xl mx-auto" id="wishlist-view">
                <h2 className="text-xl font-black text-slate-950 dark:text-white flex items-center gap-1.5">
                  <Heart className="h-5 w-5 text-rose-500 fill-rose-500" />
                  {t("Your Wishlisted Apps")}
                </h2>

                {(!userProfile?.wishlist || userProfile.wishlist.length === 0) ? (
                  <div className="py-16 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-slate-500 dark:text-slate-400" id="empty-wishlist">
                    {t("Your wishlist is currently empty. Star apps to access them easily.", "Your wishlist is currently empty. Star apps to access them easily.")}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4" id="wishlist-grid">
                    {apps.filter(a => userProfile?.wishlist?.includes(a.id)).map((app) => (
                      <div
                        key={app.id}
                        onClick={() => { setSelectedAppId(app.id); setActiveView("details"); }}
                        className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-100 dark:border-slate-800/80 shadow-sm hover:shadow-md cursor-pointer flex gap-3 items-center"
                      >
                        <img src={app.icon || app.screenshots[0] || "https://images.unsplash.com/photo-1541701494587-cb58502866ab?w=100&auto=format&fit=crop&q=60"} alt={app.name} className="h-12 w-12 rounded-xl object-cover shrink-0" />
                        <div>
                          <h4 className="text-xs font-black text-slate-900 dark:text-white line-clamp-1">{app.name}</h4>
                          <span className="text-[10px] text-slate-400 block mt-0.5">{t(app.category, app.category)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeView === "downloads" && (
              <div className="space-y-6 max-w-4xl mx-auto" id="downloads-view">
                <h2 className="text-xl font-black text-slate-950 dark:text-white flex items-center gap-1.5">
                  <Download className="h-5 w-5 text-blue-500" />
                  {t("Download & Update History", "Download & Update History")}
                </h2>

                {(!userProfile?.downloads || userProfile.downloads.length === 0) ? (
                  <div className="py-16 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-slate-500 dark:text-slate-400" id="empty-downloads">
                    {t("You haven't downloaded any APK files on this instance yet.", "You haven't downloaded any APK files on this instance yet.")}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4" id="downloads-grid">
                    {apps.filter(a => userProfile?.downloads?.includes(a.id)).map((app) => (
                      <div
                        key={app.id}
                        onClick={() => { setSelectedAppId(app.id); setActiveView("details"); }}
                        className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-100 dark:border-slate-800/80 shadow-sm hover:shadow-md cursor-pointer flex gap-3 items-center"
                      >
                        <img src={app.icon || app.screenshots[0] || "https://images.unsplash.com/photo-1541701494587-cb58502866ab?w=100&auto=format&fit=crop&q=60"} alt={app.name} className="h-12 w-12 rounded-xl object-cover shrink-0" />
                        <div className="flex-1">
                          <h4 className="text-xs font-black text-slate-900 dark:text-white line-clamp-1">{app.name}</h4>
                          <span className="text-[10px] text-slate-400 block mt-0.5">{t("Version", "Version")} {app.version}</span>
                        </div>
                        <span className="text-[9px] font-bold bg-emerald-50 dark:bg-emerald-950 text-emerald-600 px-2 py-1 rounded-full uppercase">{t("Updated", "Updated")}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeView === "security" && (
              userProfile ? (
                <AccountSecuritySettings
                  userProfile={userProfile}
                  onBack={() => navigateTo("landing")}
                />
              ) : (
                <div className="max-w-md mx-auto my-16 p-8 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl shadow-xl text-center space-y-6" id="security-auth-required">
                  <div className="h-16 w-16 mx-auto rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                    <Lock className="h-8 w-8" />
                  </div>
                  <div className="space-y-2">
                    <h2 className="text-xl font-black text-slate-950 dark:text-white">Sign In Required</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Sign in to manage Two-Factor Authentication and backup recovery codes for your account.
                    </p>
                  </div>
                  <button
                    onClick={() => setShowAuthModal(true)}
                    className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs transition-all shadow-md cursor-pointer"
                  >
                    Sign In to Continue
                  </button>
                </div>
              )
            )}

            {(activeView as string) === "about" && (
              <AboutPageView
                onBack={() => navigateTo("landing")}
                onNavigate={(view) => navigateTo(view)}
              />
            )}

            {(activeView as string) === "policies" && (
              <PoliciesPageView
                initialSection={policySection}
                onBack={() => navigateTo("landing")}
                onNavigate={(view) => navigateTo(view)}
              />
            )}

            {(activeView as string) === "contact" && (
              <ContactPageView
                onBack={() => navigateTo("landing")}
                onNavigate={(view) => navigateTo(view)}
              />
            )}

            {(activeView as string) === "faq" && (
              <FaqPageView
                onBack={() => navigateTo("landing")}
                onNavigate={(view) => navigateTo(view)}
              />
            )}

            {(activeView as string) === "terms" && (
              <div className="space-y-6 max-w-4xl mx-auto bg-white dark:bg-slate-900 p-6 sm:p-10 rounded-3xl border border-slate-100 dark:border-slate-800" id="terms-view">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
                  <h2 className="text-2xl font-black text-slate-950 dark:text-white flex items-center gap-1.5">
                    {t("Terms of Service", "Terms of Service")}
                  </h2>
                  <button
                    onClick={() => navigateTo("landing")}
                    className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                    aria-label="Close Terms of Service"
                    id="terms-close-btn"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <div className="prose prose-slate dark:prose-invert text-xs sm:text-sm text-slate-600 dark:text-slate-300 space-y-4">
                  <p>Welcome to <strong>Tonygists App Store</strong>, operated by <strong>Tonygists Media and Tech Hub</strong>. By accessing our marketplace, downloading Android application packages (APKs), or publishing listings, you agree to these terms.</p>
                  
                  <h3 className="font-bold text-slate-900 dark:text-white text-sm uppercase tracking-wider mt-4">1. License &amp; Downloads</h3>
                  <p>Applications listed on Tonygists App Store remain the intellectual property of their respective developers and publishers. Users receive a personal, non-transferable license to download and install listed software for personal use unless otherwise specified by the publisher.</p>
                  
                  <h3 className="font-bold text-slate-900 dark:text-white text-sm uppercase tracking-wider mt-4">2. Publisher Guidelines</h3>
                  <p>Publishers must submit accurate application metadata, genuine screenshots, authentic APK binaries, and must not distribute malicious software, spyware, or unauthorized copyrighted material. Listings violating these standards may be suspended or removed.</p>
                  
                  <h3 className="font-bold text-slate-900 dark:text-white text-sm uppercase tracking-wider mt-4">3. Paid Licenses &amp; Refunds</h3>
                  <p>Free software is distributed at zero cost. Where paid licenses or premium upgrades are offered, digital license activations are final except where a verified billing duplicate or non-functional package on supported target Android versions qualifies under our Refund Policy.</p>
                  
                  <h3 className="font-bold text-slate-900 dark:text-white text-sm uppercase tracking-wider mt-4">4. Limitation of Liability</h3>
                  <p>Tonygists App Store and Tonygists Media and Tech Hub are not liable for direct or indirect damages arising from third-party applications, device incompatibility, or improper installation outside supported Android guidelines.</p>
                </div>
              </div>
            )}

            {(activeView as string) === "privacy" && (() => {
              const isAdmin = isProtectedOwnerEmail(userProfile?.email) || ["super_admin", "admin"].includes(normalizeUserRole(userProfile?.role)) || hasUserPermission(userProfile, "about.manage") || hasUserPermission(userProfile, "settings.manage");
              const isVisible = isAdmin || (aboutInfo.showPublicPrivacyPolicy ?? true);

              if (!isVisible) {
                return (
                  <div className="max-w-xl mx-auto bg-white dark:bg-slate-900 p-8 rounded-3xl border border-slate-100 dark:border-slate-800 text-center space-y-5 my-12 shadow-xl" id="privacy-restricted-box">
                    <div className="h-16 w-16 bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 rounded-2xl flex items-center justify-center mx-auto border border-amber-200 dark:border-amber-900">
                      <Lock className="h-8 w-8" />
                    </div>
                    <div className="space-y-2">
                      <h2 className="text-xl font-black text-slate-900 dark:text-white">
                        Restricted Privacy Policy Access
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed font-semibold">
                        This Privacy Policy document has been set to Private by store administration. Access is currently limited to administrators only.
                      </p>
                    </div>
                    <button
                      onClick={() => navigateTo("landing")}
                      className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl transition-all shadow-md cursor-pointer"
                    >
                      Return to App Store Homepage
                    </button>
                  </div>
                );
              }

              const sections = aboutInfo.privacyPolicySections && aboutInfo.privacyPolicySections.length > 0 
                ? aboutInfo.privacyPolicySections 
                : DEFAULT_PRIVACY_SECTIONS;

              return (
                <div className="space-y-8 max-w-4xl mx-auto bg-white dark:bg-slate-900 p-6 sm:p-10 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-xl" id="privacy-view">
                  {/* Top Banner Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-6">
                    <div className="space-y-2">
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60 rounded-full text-[11px] font-black uppercase tracking-wider">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        GDPR Compliant (EU 2016/679)
                      </div>
                      <h1 className="text-2xl sm:text-3xl font-black text-slate-950 dark:text-white tracking-tight" id="privacy-h1">
                        {aboutInfo.customPrivacyPolicyTitle || "Privacy Policy for TonyGists APK Store"}
                      </h1>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 font-semibold">
                        <span>Effective Date: <strong className="text-slate-700 dark:text-slate-200">{aboutInfo.privacyPolicyEffectiveDate || "July 28, 2026"}</strong></span>
                        <span>•</span>
                        <span>Last Updated: <strong className="text-slate-700 dark:text-slate-200">{aboutInfo.privacyPolicyLastUpdated || "July 28, 2026"}</strong></span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-start sm:self-auto">
                      {isAdmin && (
                        <button
                          onClick={() => navigateTo("admin")}
                          className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900 text-indigo-700 dark:text-indigo-300 rounded-xl text-xs font-bold border border-indigo-200 dark:border-indigo-800 transition-all flex items-center gap-1.5 cursor-pointer"
                          id="privacy-admin-edit-btn"
                        >
                          ✏️ Edit in Admin Panel
                        </button>
                      )}
                      <button
                        onClick={() => navigateTo("landing")}
                        className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                        aria-label="Close Privacy Policy"
                        id="privacy-close-btn"
                      >
                        <X className="h-5 w-5" />
                      </button>
                    </div>
                  </div>

                  {/* Intro Paragraph */}
                  {aboutInfo.privacyPolicyIntro && (
                    <div className="p-5 bg-slate-50 dark:bg-slate-850 rounded-2xl border border-slate-100 dark:border-slate-800 text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed space-y-2 font-medium">
                      {aboutInfo.privacyPolicyIntro.split('\n\n').map((para, pIdx) => (
                        <p key={pIdx}>{para}</p>
                      ))}
                    </div>
                  )}

                  {/* Policy Sections */}
                  <div className="space-y-8 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed font-sans">
                    {sections.map((sec) => (
                      <div key={sec.id} className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800/80 first:border-t-0 first:pt-0">
                        <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight">
                          {sec.title}
                        </h3>
                        <div className="space-y-2 whitespace-pre-line text-slate-600 dark:text-slate-300 font-medium">
                          {sec.content}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* GDPR Commitment Footer Box */}
                  {aboutInfo.privacyPolicyCommitment && (
                    <div className="p-6 bg-gradient-to-br from-indigo-900 via-indigo-950 to-purple-950 rounded-2xl text-white space-y-3 shadow-lg">
                      <h4 className="text-sm font-black uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                        <ShieldCheck className="h-4 w-4 text-emerald-400" />
                        GDPR Commitment
                      </h4>
                      <p className="text-xs text-indigo-100 leading-relaxed font-medium whitespace-pre-line">
                        {aboutInfo.privacyPolicyCommitment}
                      </p>
                      <div className="pt-2 text-[10px] text-indigo-300 font-extrabold uppercase tracking-widest border-t border-white/10">
                        Last Updated: {aboutInfo.privacyPolicyLastUpdated || "July 28, 2026"}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {activeView === "sitemap" && (
              <HtmlSitemap
                apps={apps}
                customTitle={aboutInfo.customSeoPageTitle}
                onSelectApp={(id) => navigateTo("details", id)}
                onSelectCategory={() => navigateTo("landing")}
                onBack={() => navigateTo("landing")}
              />
            )}
          </AnimatePresence>
        )}
        {activeView !== "landing" && activeView !== "admin" && renderHtmlBlocksByPlacement("dedicated_section")}
      </main>

      {/* FOOTER METADATA DETAILS */}
      <footer className="bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800/80 py-10 px-4 mt-auto transition-colors flex flex-col gap-6" id="global-footer">
        <div className="max-w-7xl mx-auto grid grid-cols-1 sm:grid-cols-3 gap-8 text-xs font-semibold text-slate-500 w-full" id="footer-grid">
          
          <div className="space-y-4" id="footer-col-1">
            <AppLogo showText={true} size="sm" />
            <div className="text-slate-400 dark:text-slate-500 text-[11px] leading-relaxed space-y-1.5" id="footer-about-info">
              <p className="font-bold text-slate-800 dark:text-slate-200 text-xs uppercase tracking-wider">
                {aboutInfo.aboutTitle || "About TonyGists App Store"}
              </p>
              {(aboutInfo.aboutItems || []).map((item) => (
                <p key={item.id}>
                  <span className="text-slate-500 dark:text-slate-400">{item.label}</span>{" "}
                  {item.isLink && item.linkUrl ? (
                    <a href={item.linkUrl} target="_blank" rel="noopener noreferrer" className="hover:underline text-indigo-500 font-bold">
                      {item.value}
                    </a>
                  ) : (
                    <span>{item.value}</span>
                  )}
                </p>
              ))}
            </div>
          </div>

          <div className="space-y-3" id="footer-col-2">
            <h4 className="text-[10px] uppercase font-black tracking-widest text-slate-450">
              {aboutInfo.securityTitle || "Security & Integrity"}
            </h4>
            <ul className="space-y-1.5 text-[11px]" id="security-list">
              {(aboutInfo.securityPoints || []).map((pt) => {
                const isPrivacyPoint = pt.text.toLowerCase().includes("gdpr") || pt.text.toLowerCase().includes("privacy") || pt.id === "sec-4";
                if (isPrivacyPoint) {
                  return (
                    <li key={pt.id} className="flex items-center gap-1.5">
                      <a
                        href={aboutInfo.customPrivacyPolicyUrl || "/privacy"}
                        onClick={(e) => {
                          if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                            e.preventDefault();
                            navigateTo("privacy");
                          }
                        }}
                        className="hover:underline text-indigo-600 dark:text-indigo-400 font-extrabold transition-colors flex items-center gap-1 cursor-pointer"
                        id={`sec-link-${pt.id}`}
                      >
                        {pt.text} 🔗
                      </a>
                    </li>
                  );
                }
                return (
                  <li key={pt.id} className="flex items-center gap-1.5">
                    {pt.text}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="space-y-3" id="footer-col-3">
            <h4 className="text-[10px] uppercase font-black tracking-widest text-slate-450">
              {aboutInfo.pwaTitle || "Install Tonygists App Store"}
            </h4>
            <p className="text-slate-400 dark:text-slate-500 text-[11px] leading-relaxed">
              {aboutInfo.pwaDescription || "Add Tonygists App Store to your home screen for quick browsing, download tracking, and instant updates."}
            </p>
            <div className="text-violet-700 dark:text-violet-400 text-[10px] font-black tracking-wide" id="pwa-status-badge">
              {aboutInfo.pwaBadgeText || "Discover. Download. Experience."}
            </div>
            <div className="flex flex-wrap gap-3 pt-1 text-[11px]">
              <a
                href="/about"
                onClick={(e) => {
                  if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    navigateTo("about");
                  }
                }}
                className="text-violet-700 dark:text-violet-400 hover:underline font-bold"
                id="footer-about-link"
              >
                About Us
              </a>
              <a
                href="/policies"
                onClick={(e) => {
                  if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    navigateTo("policies");
                  }
                }}
                className="text-slate-600 dark:text-slate-300 hover:underline font-bold"
                id="footer-policies-link"
              >
                Policies
              </a>
              <a
                href="/faq"
                onClick={(e) => {
                  if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    navigateTo("faq");
                  }
                }}
                className="text-slate-600 dark:text-slate-300 hover:underline font-bold"
                id="footer-faq-link"
              >
                FAQ
              </a>
              <a
                href="/contact"
                onClick={(e) => {
                  if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    navigateTo("contact");
                  }
                }}
                className="text-slate-600 dark:text-slate-300 hover:underline font-bold"
                id="footer-contact-link"
              >
                Contact
              </a>
            </div>
          </div>
        </div>

        <div className="max-w-7xl mx-auto border-t border-slate-50 dark:border-slate-800/60 mt-8 pt-4 flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-slate-400" id="footer-copyright-strip">
          <div className="flex flex-col gap-1">
            <span>{t("copyright")}</span>
            <span className="text-[10px] text-slate-400">
              Download requests record basic device type, browser, and approximate IP country/region metrics for platform security and analytics (no GPS location is collected).
            </span>
          </div>
          <div className="flex flex-wrap gap-4 items-center" id="footer-legal-links">
            {(() => {
              const isAdmin = isProtectedOwnerEmail(userProfile?.email) || ["super_admin", "admin"].includes(normalizeUserRole(userProfile?.role)) || hasUserPermission(userProfile, "settings.seo_manage");
              const isVisible = isAdmin || aboutInfo.showPublicSeoLinks === true;

              if (!isVisible) return null;

              return (
                <>
                  <a 
                    href={aboutInfo.customSeoPageUrl || "/site-directory"} 
                    onClick={(e) => {
                      if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                        e.preventDefault();
                        navigateTo("sitemap");
                      }
                    }} 
                    className="hover:underline font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-1"
                    id="footer-sitemap-link"
                  >
                    <span>{t("HTML Sitemap", "HTML Sitemap")}</span>
                    {!aboutInfo.showPublicSeoLinks && isAdmin && (
                      <span className="text-[9px] bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-1.5 py-0.5 rounded font-black uppercase">
                        {t("Admin Only", "Admin Only")}
                      </span>
                    )}
                  </a>
                  <a 
                    href="/sitemap.xml" 
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:underline font-medium text-slate-500 dark:text-slate-400"
                    id="footer-xml-sitemap-link"
                  >
                    {t("XML Sitemap", "XML Sitemap")}
                  </a>
                  <a 
                    href="/rss.xml" 
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:underline font-medium text-slate-500 dark:text-slate-400"
                    id="footer-rss-link"
                  >
                    {t("RSS Feed", "RSS Feed")}
                  </a>
                </>
              );
            })()}
            <a 
              href="/terms" 
              onClick={(e) => {
                if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  navigateTo("terms");
                }
              }} 
              className="hover:underline font-bold text-slate-500 dark:text-slate-400"
              id="footer-terms-link"
            >
              {t("Terms of Service", "Terms of Service")}
            </a>
            <a 
              href={aboutInfo.customPrivacyPolicyUrl || "/privacy"} 
              onClick={(e) => {
                if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  navigateTo("privacy");
                }
              }} 
              className="hover:underline font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1"
              id="footer-privacy-link"
            >
              <span>{t("Privacy Disclosures", "Privacy Disclosures")}</span>
              {!(aboutInfo.showPublicPrivacyPolicy ?? true) && (() => {
                const isAdmin = isProtectedOwnerEmail(userProfile?.email) || ["super_admin", "admin"].includes(normalizeUserRole(userProfile?.role)) || hasUserPermission(userProfile, "about.manage") || hasUserPermission(userProfile, "settings.manage");
                return isAdmin ? (
                  <span className="text-[9px] bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded font-black uppercase">
                    {t("Admin Only", "Admin Only")}
                  </span>
                ) : null;
              })()}
            </a>
          </div>
        </div>
      </footer>

      {/* PUSH NOTIFICATIONS SIDE DRAWER */}
      <AnimatePresence>
        {showNotifDrawer && (() => {
          const readerId = getNotificationReaderId();
          const isReadByReader = (n: SystemNotification) => {
            const list = n.isReadBy || n.read_by || [];
            return Boolean(n.is_read || (Array.isArray(list) && list.includes(readerId)));
          };
          const filteredNotifications = notifications.filter((n) => {
            const hasApp = Boolean((n.appId || n.target_app || "").trim());
            if (notifFilter === "general") return !hasApp && n.type !== "app_specific";
            if (notifFilter === "app_specific") return hasApp || n.type === "app_specific";
            return true;
          });
          const hasUnread = notifications.some((n) => !isReadByReader(n));

          return (
            <div className="fixed inset-0 z-50 flex justify-end" id="notif-drawer-overlay">
              {/* Backdrop click to close */}
              <div 
                onClick={() => setShowNotifDrawer(false)} 
                className="absolute inset-0 bg-slate-950/40 backdrop-blur-xs transition-opacity" 
              />
              
              <motion.div
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                transition={{ type: "spring", damping: 25 }}
                className="relative w-full max-w-sm bg-white dark:bg-slate-900 h-full shadow-2xl p-6 overflow-y-auto border-l border-slate-100 dark:border-slate-800 space-y-5 z-50"
                id="notif-drawer-box"
              >
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                  <h3 className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Bell className="h-5 w-5 text-indigo-500" />
                    {t("Store Broadcasts", "Store Broadcasts")}
                  </h3>
                  <div className="flex items-center gap-2">
                    {hasUnread && (
                      <button
                        type="button"
                        onClick={async () => {
                          await markNotificationAsRead("all");
                          setNotifications((prev) =>
                            prev.map((item) => ({
                              ...item,
                              is_read: true,
                              isReadBy: Array.from(new Set([...(item.isReadBy || []), readerId])),
                              read_by: Array.from(new Set([...(item.read_by || []), readerId]))
                            }))
                          );
                        }}
                        className="text-[10px] font-extrabold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        id="mark-all-read-btn"
                      >
                        {t("Mark all read", "Mark all read")}
                      </button>
                    )}
                    <button 
                      onClick={() => setShowNotifDrawer(false)} 
                      className="p-1 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      id="close-notif-drawer-btn"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>

                {/* Filter Tabs: All / General / App Updates */}
                <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-slate-800/70 p-1 rounded-xl" id="notif-filter-tabs">
                  {[
                    { id: "all", label: t("All", "All") },
                    { id: "general", label: t("General", "General") },
                    { id: "app_specific", label: t("App Updates", "App Updates") }
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setNotifFilter(tab.id as any)}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                        notifFilter === tab.id
                          ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs"
                          : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* Enable Browser Push Alerts Button */}
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={isEnablingPush}
                    onClick={async () => {
                      setIsEnablingPush(true);
                      const res = await registerForPushNotifications();
                      setIsEnablingPush(false);
                      setPushEnableStatus({
                        type: res.status === "denied" || res.status === "error" || res.status === "unsupported" ? "error" : "success",
                        message: res.message
                      });
                    }}
                    className="w-full py-2 px-3 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100 dark:hover:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    id="enable-push-alerts-btn"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    {isEnablingPush ? t("Activating...", "Activating...") : t("Enable Push Alerts", "Enable Push Alerts")}
                  </button>
                  {pushEnableStatus && (
                    <p className={`text-[11px] font-semibold px-3 py-2 rounded-xl border ${
                      pushEnableStatus.type === "error"
                        ? "bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900/50"
                        : "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50"
                    }`}>
                      {pushEnableStatus.message}
                    </p>
                  )}
                </div>

                {filteredNotifications.length === 0 ? (
                  <p className="text-center py-16 text-xs text-slate-500 dark:text-slate-400">
                    {t("No store alerts are broadcast at this time.", "No store alerts are broadcast at this time.")}
                  </p>
                ) : (
                  <div className="space-y-3" id="notifications-drawer-list">
                    {filteredNotifications.map((notif) => {
                      const targetAppId = (notif.appId || notif.target_app || "").trim();
                      const unread = !isReadByReader(notif);
                      const bodyText = notif.message || notif.body || "";
                      const dateRaw = notif.createdAt || notif.created_at;
                      const dateLabel = dateRaw ? new Date(dateRaw).toLocaleDateString() : "";

                      return (
                        <div 
                          key={notif.id} 
                          className={`p-4 rounded-xl border space-y-2 transition-colors cursor-pointer ${
                            unread
                              ? "bg-indigo-50/60 dark:bg-indigo-950/25 border-indigo-200 dark:border-indigo-800/70"
                              : "bg-slate-50 dark:bg-slate-800/40 border-slate-100 dark:border-slate-800/80 hover:border-indigo-200 dark:hover:border-indigo-800"
                          }`}
                          onClick={async () => {
                            if (unread) {
                              markNotificationAsRead(notif.id);
                              setNotifications((prev) =>
                                prev.map((item) =>
                                  item.id === notif.id
                                    ? {
                                        ...item,
                                        is_read: true,
                                        isReadBy: Array.from(new Set([...(item.isReadBy || []), readerId])),
                                        read_by: Array.from(new Set([...(item.read_by || []), readerId]))
                                      }
                                    : item
                                )
                              );
                            }
                            if (targetAppId) {
                              navigateTo("details", targetAppId);
                              setShowNotifDrawer(false);
                            }
                          }}
                          id={`notification-card-${notif.id}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
                              targetAppId
                                ? "bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300"
                                : "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                            }`}>
                              {targetAppId ? t("App Update", "App Update") : t("General Broadcast", "General Broadcast")}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {unread && <span className="h-2 w-2 rounded-full bg-indigo-600" />}
                              <span className="text-[10px] text-slate-400">{dateLabel}</span>
                            </div>
                          </div>
                          <h4 className="text-xs font-bold text-slate-950 dark:text-white">
                            {notif.title}
                          </h4>
                          <p className="text-[11px] text-slate-650 dark:text-slate-300 leading-relaxed font-semibold">
                            {bodyText}
                          </p>
                          {targetAppId && (
                            <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-extrabold block uppercase">
                              {t("View App Upgrade →", "View App Upgrade →")}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>

      {/* AUTHENTICATION LOGIN/SIGNUP DRAWER MODAL */}
      <AnimatePresence>
        {showAuthModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" id="auth-modal-overlay">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative bg-white dark:bg-slate-900 rounded-3xl overflow-hidden shadow-2xl w-full max-w-md border border-slate-100 dark:border-slate-800 p-6 space-y-6"
              id="auth-modal-box"
            >
              <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-800">
                <h3 className="font-extrabold text-slate-900 dark:text-white">
                  {authScreen === "forgot" 
                    ? t("Reset Password Request", "Reset Password Request")
                    : authScreen === "reset" 
                    ? t("Set New Password", "Set New Password")
                    : isSignUp 
                    ? t("Create Developer/User Account", "Create Developer/User Account")
                    : t("Access Your Account", "Access Your Account")}
                </h3>
                <button onClick={() => setShowAuthModal(false)} className="p-1 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer" id="close-auth-modal-btn">
                  <X className="h-5 w-5" />
                </button>
              </div>

              {authScreen === "forgot" ? (
                /* Forgot Password Form */
                <form onSubmit={handleForgotPasswordSubmit} className="space-y-4" id="forgot-password-form">
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Enter your registered email address and we will send you a 6-digit verification code to reset your password.
                  </p>
                  
                  <div className="space-y-1" id="field-reset-email">
                    <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">{t("Email Address")}</label>
                    <input
                      type="email"
                      required
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="tonygiststv@gmail.com"
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  {authError && <p className="text-xs font-semibold text-rose-500" id="reset-email-error">{authError}</p>}
                  {resetSuccessMessage && <p className="text-xs font-semibold text-emerald-500" id="reset-email-success">{resetSuccessMessage}</p>}

                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                    id="forgot-password-submit-btn"
                  >
                    {authLoading ? (
                      <>
                        <div className="h-4 w-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        {t("Sending verification...", "Sending verification...")}
                      </>
                    ) : (
                      t("Send Verification Code", "Send Verification Code")
                    )}
                  </button>

                  <div className="text-center text-xs text-slate-500 pt-2 border-t border-slate-50 dark:border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthScreen("auth");
                        setAuthError(null);
                        setResetSuccessMessage(null);
                      }}
                      className="text-indigo-600 dark:text-indigo-400 hover:underline font-bold cursor-pointer"
                    >
                      {t("Back to Sign In", "Back to Sign In")}
                    </button>
                  </div>
                </form>
              ) : authScreen === "reset" ? (
                /* Reset Password / Set New Password Form */
                <form onSubmit={handleResetPasswordSubmit} className="space-y-4" id="reset-password-form">
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Enter the 6-digit security code sent to <strong className="text-indigo-600 dark:text-indigo-400">{resetEmail}</strong> and your new password.
                  </p>

                  <div className="space-y-1" id="field-reset-code">
                    <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">{t("6-Digit Verification Code", "6-Digit Verification Code")}</label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ""))}
                      placeholder="000000"
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none tracking-widest text-center font-bold"
                    />
                  </div>

                  <div className="space-y-1" id="field-new-pass">
                    <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">{t("New Password (Min 8 chars)", "New Password (Min 8 chars)")}</label>
                    <input
                      type={showResetPassword ? "text" : "password"}
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1" id="field-confirm-pass">
                    <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">{t("Confirm New Password", "Confirm New Password")}</label>
                    <input
                      type={showResetPassword ? "text" : "password"}
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center gap-2 py-1" id="field-show-hide-pass">
                    <input
                      type="checkbox"
                      id="show-hide-reset-password"
                      checked={showResetPassword}
                      onChange={(e) => setShowResetPassword(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                    />
                    <label htmlFor="show-hide-reset-password" className="text-xs font-semibold text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                      {t("Show Passwords", "Show Passwords")}
                    </label>
                  </div>

                  {authError && <p className="text-xs font-semibold text-rose-500" id="reset-pass-error">{authError}</p>}
                  {resetSuccessMessage && <p className="text-xs font-semibold text-emerald-500" id="reset-pass-success">{resetSuccessMessage}</p>}

                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                    id="reset-password-submit-btn"
                  >
                    {authLoading ? (
                      <>
                        <div className="h-4 w-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        {t("Resetting password...", "Resetting password...")}
                      </>
                    ) : (
                      t("Reset Password", "Reset Password")
                    )}
                  </button>

                  <div className="text-center text-xs text-slate-500 pt-2 border-t border-slate-50 dark:border-slate-800/80 flex justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthScreen("forgot");
                        setAuthError(null);
                        setResetSuccessMessage(null);
                      }}
                      className="text-indigo-600 dark:text-indigo-400 hover:underline font-bold cursor-pointer"
                    >
                      {t("Resend Code", "Resend Code")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthScreen("auth");
                        setAuthError(null);
                        setResetSuccessMessage(null);
                      }}
                      className="text-slate-500 dark:text-slate-400 hover:underline font-bold cursor-pointer"
                    >
                      {t("Cancel", "Cancel")}
                    </button>
                  </div>
                </form>
              ) : isOtpStep ? (
                /* OTP Verification Form */
                <form onSubmit={handleVerifyOtp} className="space-y-6" id="otp-verification-form">
                  <div className="space-y-2 text-center">
                    <div className="mx-auto h-12 w-12 bg-indigo-100 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 rounded-full flex items-center justify-center animate-pulse" id="otp-mail-icon-wrap">
                      <Mail className="h-6 w-6" />
                    </div>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                      Enter the 6-digit security code sent to:
                    </p>
                    <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/30 py-1.5 px-3 rounded-lg border border-indigo-100 dark:border-indigo-900/40 break-all inline-block" id="otp-target-email-badge">
                      {authEmail}
                    </p>
                  </div>

                  <div className="space-y-1.5 text-center" id="field-otp-input">
                    <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">{t("6-Digit Verification OTP", "6-Digit Verification OTP")}</label>
                    <input
                      type="text"
                      maxLength={6}
                      required
                      value={enteredOtp}
                      onChange={(e) => setEnteredOtp(e.target.value.replace(/\D/g, ""))}
                      placeholder="000000"
                      className="w-1/2 mx-auto bg-slate-50 dark:bg-slate-950 border-2 border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-center text-xl tracking-[0.5em] font-black text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                      id="otp-digits-input"
                    />
                  </div>

                  {authError && <p className="text-xs font-semibold text-rose-500 text-center">{authError}</p>}

                  <div className="space-y-3">
                    <button
                      type="submit"
                      disabled={otpLoading}
                      className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                      id="otp-verify-submit-btn"
                    >
                      {otpLoading ? (
                        <>
                          <div className="h-4 w-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          {t("Verifying OTP...", "Verifying OTP...")}
                        </>
                      ) : (
                        t("Verify and Complete Registration", "Verify and Complete Registration")
                      )}
                    </button>

                    <div className="flex gap-3 text-xs">
                      <button
                        type="button"
                        onClick={handleResendOtp}
                        disabled={otpLoading || resendCooldown > 0}
                        className="flex-1 py-2.5 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-850 disabled:opacity-50 text-slate-700 dark:text-slate-300 rounded-xl font-bold transition-colors text-center cursor-pointer"
                        id="otp-resend-btn"
                      >
                        {resendCooldown > 0 ? `${t("Resend Code", "Resend Code")} (${resendCooldown}s)` : t("Resend Code", "Resend Code")}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsOtpStep(false);
                          setEnteredOtp("");
                          setAuthError(null);
                        }}
                        className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-300 rounded-xl font-bold transition-colors text-center cursor-pointer"
                        id="otp-back-btn"
                      >
                        {t("Back", "Back")}
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                /* Google / Email Credentials Form */
                <>
                  {/* Google Sign-In Trigger */}
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={authLoading}
                    className="w-full py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-850 text-slate-800 dark:text-slate-100 font-bold text-xs flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                    id="google-signin-btn"
                  >
                    {/* SVG Google icon */}
                    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" fill="#FBBC05"/>
                      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" fill="#EA4335"/>
                    </svg>
                    {authLoading ? t("Synchronizing Credentials...", "Synchronizing Credentials...") : isSignUp ? t("Register with Google ID", "Register with Google ID") : t("Sign In with Google ID", "Sign In with Google ID")}
                  </button>

                  <div className="flex items-center gap-3 text-[10px] font-black uppercase tracking-widest text-slate-400 py-1" id="divider">
                    <div className="flex-1 h-[1px] bg-slate-100 dark:bg-slate-800" />
                    <span>{t("Or Enter Email", "Or Enter Email")}</span>
                    <div className="flex-1 h-[1px] bg-slate-100 dark:bg-slate-800" />
                  </div>

                  {/* Form submit */}
                  <form onSubmit={handleAuthSubmit} className="space-y-4" id="email-auth-form">
                    {isSignUp && (
                      <div className="space-y-1" id="field-auth-name">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">{t("Your Display Name")}</label>
                        <input
                          type="text"
                          required
                          value={authName}
                          onChange={(e) => setAuthName(e.target.value)}
                          placeholder="Tony Adebayo"
                          className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                    )}

                    <div className="space-y-1" id="field-auth-email">
                      <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">{t("Email Address")}</label>
                      <input
                        type="email"
                        required
                        value={authEmail}
                        onChange={(e) => setAuthEmail(e.target.value)}
                        placeholder="tonygiststv@gmail.com"
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1" id="field-auth-pass">
                      <div className="flex justify-between items-center">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">{t("Secure Password")}</label>
                        {!isSignUp && (
                          <button
                            type="button"
                            onClick={() => {
                              setAuthScreen("forgot");
                              setResetEmail(authEmail);
                              setAuthError(null);
                              setResetSuccessMessage(null);
                            }}
                            className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                            id="forgot-password-link"
                          >
                            {t("Forgot Password?", "Forgot Password?")}
                          </button>
                        )}
                      </div>
                      <input
                        type="password"
                        required
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                      />
                    </div>

                    {authError && <p className="text-xs font-semibold text-rose-500">{authError}</p>}

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-md active:scale-95 cursor-pointer"
                      id="auth-submit-btn"
                    >
                      {authLoading ? t("Synchronizing Credentials...", "Synchronizing Credentials...") : isSignUp ? t("Continue to OTP Verification", "Continue to OTP Verification") : t("Confirm Sign In", "Confirm Sign In")}
                    </button>
                  </form>

                  <div className="text-center text-xs text-slate-500 pt-2 border-t border-slate-50 dark:border-slate-800/80">
                    {isSignUp ? (
                      <p>{t("Already have an account?")} <button onClick={() => { setIsSignUp(false); setAuthError(null); }} className="text-indigo-600 hover:underline font-bold cursor-pointer">{t("Sign In")}</button></p>
                    ) : (
                      <p>{t("New to Tonygists Store?")} <button onClick={() => { setIsSignUp(true); setAuthError(null); }} className="text-indigo-600 hover:underline font-bold cursor-pointer">{t("Register Account")}</button></p>
                    )}
                  </div>
                </>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {pendingMfaChallenge && (
          <div
            className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
            id="mfa-challenge-overlay"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-7 shadow-2xl space-y-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="h-11 w-11 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <ShieldCheck className="h-6 w-6" />
                  </div>
                  <div>
                    <h2 className="text-lg font-black text-slate-950 dark:text-white tracking-tight">
                      Two-Factor Verification
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Verify {pendingMfaChallenge.email || "your account"} before accessing dashboard or Admin Console controls.
                    </p>
                  </div>
                </div>
              </div>

              <form onSubmit={handleMfaChallengeSubmit} className="space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold border-b border-slate-100 dark:border-slate-800 pb-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMfaChallengeInputMode("totp");
                      setMfaChallengeCode("");
                      setMfaChallengeError(null);
                    }}
                    className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors ${
                      mfaChallengeInputMode === "totp"
                        ? "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300"
                        : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                    }`}
                    id="mfa-tab-totp"
                  >
                    Authenticator Code
                  </button>
                  {pendingMfaChallenge.mode === "server_totp" && (
                    <button
                      type="button"
                      onClick={() => {
                        setMfaChallengeInputMode("recovery");
                        setMfaChallengeCode("");
                        setMfaChallengeError(null);
                      }}
                      className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors ${
                        mfaChallengeInputMode === "recovery"
                          ? "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300"
                          : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                      }`}
                      id="mfa-tab-recovery"
                    >
                      Backup Recovery Code
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="mfa-login-code-input"
                    className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 block"
                  >
                    {mfaChallengeInputMode === "recovery"
                      ? "Single-Use Backup Recovery Code (XXXX-XXXX)"
                      : "6-Digit Authenticator Code"}
                  </label>
                  <input
                    id="mfa-login-code-input"
                    type="text"
                    autoFocus
                    inputMode={mfaChallengeInputMode === "recovery" ? "text" : "numeric"}
                    maxLength={mfaChallengeInputMode === "recovery" ? 16 : 6}
                    value={mfaChallengeCode}
                    onChange={(e) =>
                      setMfaChallengeCode(
                        mfaChallengeInputMode === "recovery"
                          ? e.target.value.toUpperCase()
                          : e.target.value.replace(/\D/g, "").slice(0, 6)
                      )
                    }
                    placeholder={mfaChallengeInputMode === "recovery" ? "XXXX-XXXX" : "000000"}
                    className="w-full bg-slate-50 dark:bg-slate-950 border-2 border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-center font-mono text-xl font-black tracking-[0.35em] text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                {mfaChallengeError && (
                  <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 text-center">
                    {mfaChallengeError}
                  </p>
                )}

                <div className="space-y-2.5">
                  <button
                    type="submit"
                    disabled={mfaChallengeLoading}
                    className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-extrabold transition-colors shadow-md flex items-center justify-center gap-2 cursor-pointer"
                    id="mfa-login-verify-btn"
                  >
                    {mfaChallengeLoading ? (
                      <>
                        <div className="h-4 w-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Verifying...
                      </>
                    ) : (
                      "Verify & Sign In"
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleLogOut}
                    className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
                    id="mfa-login-cancel-btn"
                  >
                    Cancel &amp; Sign Out
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AndroidInstallerModal />
      <AppSandboxOverlay />
      <PublicWebsitePopup disabled={activeView === "admin"} />

    </div>
  );
}

export default function App() {
  return (
    <DownloadProvider>
      <AppContent />
    </DownloadProvider>
  );
}
