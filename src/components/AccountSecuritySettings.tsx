import React, { useCallback, useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import {
  ArrowLeft,
  Check,
  CheckCircle,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  X,
} from "lucide-react";
import { UserProfile } from "../types";
import {
  EmailAuthProvider,
  TotpMultiFactorGenerator,
  auth,
  getClientAuthHeaders,
  googleProvider,
  multiFactor,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  setClientMfaSessionToken,
} from "../firebase";

interface TwoFactorStatus {
  enabled: boolean;
  method: string;
  firebaseMfaLinked: boolean;
  recoveryCodesRemaining: number;
  hasPendingEnrollment: boolean;
  pendingExpiresAt: string | null;
  enrolledAt: string | null;
  updatedAt: string | null;
  reauthValid: boolean;
  reauthExpiresAt: string | null;
  mfaVerifiedSession: boolean;
  locked: boolean;
  retryAfterSeconds: number;
}

interface EnrollmentSession {
  mode: "firebase" | "server";
  otpauthUri: string;
  setupKey: string;
  formattedSetupKey: string;
  issuer: string;
  accountName: string;
  expiresAt: string;
  isReplacement: boolean;
  firebaseSecretObj?: any;
}

interface AccountSecuritySettingsProps {
  userProfile: UserProfile;
  onBack: () => void;
}

type PendingSensitiveAction =
  | { type: "enroll_start" }
  | { type: "regen_codes" }
  | { type: "disable_2fa" }
  | null;

export default function AccountSecuritySettings({
  userProfile,
  onBack,
}: AccountSecuritySettingsProps) {
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [banner, setBanner] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);

  // Enrollment / Switch flow state (kept strictly in memory, cleared on cancel/verify/unmount)
  const [enrollment, setEnrollment] = useState<EnrollmentSession | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [showSetupKey, setShowSetupKey] = useState(false);
  const [copiedSetupKey, setCopiedSetupKey] = useState(false);
  const [enrollOtp, setEnrollOtp] = useState("");
  const [enrollBusy, setEnrollBusy] = useState(false);

  // One-time recovery codes modal/card state (cleared on dismiss/unmount)
  const [oneTimeRecoveryCodes, setOneTimeRecoveryCodes] = useState<string[] | null>(null);
  const [copiedRecoveryCodes, setCopiedRecoveryCodes] = useState(false);

  // Reauthentication gate state
  const [pendingAction, setPendingAction] = useState<PendingSensitiveAction>(null);
  const [reauthPassword, setReauthPassword] = useState("");
  const [reauthBusy, setReauthBusy] = useState(false);
  const [reauthError, setReauthError] = useState<string | null>(null);

  // Regenerate recovery codes form state
  const [showRegenPanel, setShowRegenPanel] = useState(false);
  const [regenOtp, setRegenOtp] = useState("");
  const [regenBusy, setRegenBusy] = useState(false);

  // Disable 2FA form state
  const [showDisablePanel, setShowDisablePanel] = useState(false);
  const [disableMode, setDisableMode] = useState<"totp" | "recovery">("totp");
  const [disableCode, setDisableCode] = useState("");
  const [disableBusy, setDisableBusy] = useState(false);

  const isGoogleUser = useMemo(() => {
    const u = auth.currentUser;
    if (!u) return false;
    return u.providerData.some((p) => p.providerId === "google.com");
  }, []);

  const fetchMfaStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const headers = await getClientAuthHeaders({ "Cache-Control": "no-store" });
      const res = await fetch("/api/2fa/status", {
        method: "GET",
        headers,
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.status) {
        setStatus(json.status);
      } else {
        setBanner({
          type: "error",
          text: json.message || "Unable to load two-factor authentication status.",
        });
      }
    } catch {
      setBanner({
        type: "error",
        text: "Network error loading security settings.",
      });
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    fetchMfaStatus();
    return () => {
      // Wipe sensitive material from component state when leaving settings
      setEnrollment(null);
      setQrDataUrl("");
      setOneTimeRecoveryCodes(null);
      setReauthPassword("");
    };
  }, [fetchMfaStatus]);

  useEffect(() => {
    let active = true;
    if (!enrollment?.otpauthUri) {
      setQrDataUrl("");
      return;
    }
    QRCode.toDataURL(enrollment.otpauthUri, {
      width: 224,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [enrollment?.otpauthUri]);

  async function startEnrollmentFlow(skipReauthCheck = false) {
    if (!skipReauthCheck && !status?.reauthValid) {
      setPendingAction({ type: "enroll_start" });
      setReauthError(null);
      return;
    }

    setEnrollBusy(true);
    setBanner(null);
    setOneTimeRecoveryCodes(null);
    try {
      // 1. Prefer native Firebase Authentication / Identity Platform TOTP MFA when supported
      if (auth.currentUser) {
        try {
          const mfaUser = multiFactor(auth.currentUser);
          const session = await mfaUser.getSession();
          const totpSecret = await TotpMultiFactorGenerator.generateSecret(session);
          const accountName = auth.currentUser.email || userProfile.email || auth.currentUser.uid;
          const otpauthUri = totpSecret.generateQrCodeUrl(accountName, "TonyGists App Store");
          const rawKey = String(totpSecret.secretKey || "").trim();
          const formattedKey = rawKey.match(/.{1,4}/g)?.join(" ") || rawKey;
          const hasExistingFactor = Boolean(
            status?.enabled ||
              mfaUser.enrolledFactors.some((f) => f.factorId === TotpMultiFactorGenerator.FACTOR_ID)
          );

          setEnrollment({
            mode: "firebase",
            otpauthUri,
            setupKey: rawKey,
            formattedSetupKey: formattedKey,
            issuer: "TonyGists App Store",
            accountName,
            expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
            isReplacement: hasExistingFactor,
            firebaseSecretObj: totpSecret,
          });
          setShowSetupKey(false);
          setCopiedSetupKey(false);
          setEnrollOtp("");
          setShowRegenPanel(false);
          setShowDisablePanel(false);
          return;
        } catch (fbErr: any) {
          const fbCode = String(fbErr?.code || "");
          if (fbCode === "auth/requires-recent-login") {
            setPendingAction({ type: "enroll_start" });
            setReauthError("Please verify your identity again to link an authenticator.");
            return;
          }
          // Fall back seamlessly to server-managed TOTP when Identity Platform TOTP is not enabled on the project
          console.info("[2FA] Using automatic server-managed TOTP setup:", fbCode || fbErr?.message);
        }
      }

      // 2. Automatic server-managed TOTP setup fallback (no manual encryption key needed)
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/2fa/enroll/start", {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({}),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 403 && json.code === "REAUTH_REQUIRED") {
        setPendingAction({ type: "enroll_start" });
        return;
      }
      if (!res.ok || !json.success) {
        setBanner({ type: "error", text: json.message || "Could not initialize authenticator setup." });
        return;
      }

      setEnrollment({
        mode: "server",
        otpauthUri: json.otpauthUri,
        setupKey: json.setupKey,
        formattedSetupKey: json.formattedSetupKey,
        issuer: json.issuer,
        accountName: json.accountName,
        expiresAt: json.expiresAt,
        isReplacement: Boolean(json.isReplacement),
      });
      setShowSetupKey(false);
      setCopiedSetupKey(false);
      setEnrollOtp("");
      setShowRegenPanel(false);
      setShowDisablePanel(false);
      if (json.status) setStatus(json.status);
    } catch {
      setBanner({ type: "error", text: "Failed to start authenticator setup." });
    } finally {
      setEnrollBusy(false);
    }
  }

  async function handleVerifyAndActivate(e: React.FormEvent) {
    e.preventDefault();
    const cleanCode = enrollOtp.replace(/\D/g, "").slice(0, 6);
    if (cleanCode.length !== 6) {
      setBanner({ type: "error", text: "Please enter the full 6-digit verification code from your authenticator app." });
      return;
    }

    setEnrollBusy(true);
    setBanner(null);
    try {
      if (enrollment?.mode === "firebase" && enrollment.firebaseSecretObj && auth.currentUser) {
        const mfaUser = multiFactor(auth.currentUser);
        const previousTotpFactors = mfaUser.enrolledFactors.filter(
          (f) => f.factorId === TotpMultiFactorGenerator.FACTOR_ID
        );

        const assertion = TotpMultiFactorGenerator.assertionForEnrollment(
          enrollment.firebaseSecretObj,
          cleanCode
        );
        try {
          await mfaUser.enroll(assertion, "Authenticator App");
        } catch (fbEnrollErr: any) {
          const code = String(fbEnrollErr?.code || "");
          if (code === "auth/requires-recent-login") {
            setPendingAction({ type: "enroll_start" });
            setReauthError("Please confirm your identity again before activating 2FA.");
            return;
          }
          if (code === "auth/invalid-verification-code" || code === "auth/code-expired") {
            setBanner({
              type: "error",
              text: "Invalid or expired 6-digit code. Check your authenticator app and try again.",
            });
            return;
          }
          if (code === "auth/too-many-requests") {
            setBanner({
              type: "error",
              text: "Too many verification attempts. Please wait a moment and try again.",
            });
            return;
          }
          throw fbEnrollErr;
        }

        // Safely unenroll old authenticator factors ONLY after new authenticator succeeded
        const previousUids = new Set(previousTotpFactors.map((f) => f.uid));
        for (const oldFactor of previousTotpFactors) {
          await mfaUser.unenroll(oldFactor).catch(() => {});
        }
        const newlyEnrolled =
          mfaUser.enrolledFactors.find(
            (f) => f.factorId === TotpMultiFactorGenerator.FACTOR_ID && !previousUids.has(f.uid)
          ) || mfaUser.enrolledFactors[0];

        await auth.currentUser.getIdToken(true).catch(() => {});
        const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
        const syncRes = await fetch("/api/2fa/firebase/enrolled", {
          method: "POST",
          headers,
          credentials: "include",
          body: JSON.stringify({
            factorUid: newlyEnrolled?.uid || "totp",
            isReplacement: previousTotpFactors.length > 0 || enrollment.isReplacement,
          }),
        });
        const syncJson = await syncRes.json().catch(() => ({}));
        if (!syncRes.ok || !syncJson.success) {
          setBanner({
            type: "error",
            text: syncJson.message || "Authenticator enrolled, but failed to finalize recovery codes.",
          });
          return;
        }

        if (syncJson.mfaSessionToken) {
          setClientMfaSessionToken(syncJson.mfaSessionToken);
        }
        if (syncJson.status) {
          setStatus(syncJson.status);
        }
        setEnrollment(null);
        setQrDataUrl("");
        setShowSetupKey(false);
        setEnrollOtp("");
        setOneTimeRecoveryCodes(Array.isArray(syncJson.recoveryCodes) ? syncJson.recoveryCodes : null);
        setCopiedRecoveryCodes(false);
        setBanner({
          type: "success",
          text: syncJson.message || "Two-factor authentication activated successfully.",
        });
        return;
      }

      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/2fa/enroll/verify", {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({ code: cleanCode }),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok || !json.success) {
        setBanner({
          type: "error",
          text: json.message || "Verification failed. Please check your 6-digit code.",
        });
        return;
      }

      if (json.mfaSessionToken) {
        setClientMfaSessionToken(json.mfaSessionToken);
      }
      if (json.status) {
        setStatus(json.status);
      }
      setEnrollment(null);
      setQrDataUrl("");
      setShowSetupKey(false);
      setEnrollOtp("");
      setOneTimeRecoveryCodes(Array.isArray(json.recoveryCodes) ? json.recoveryCodes : null);
      setCopiedRecoveryCodes(false);
      setBanner({
        type: "success",
        text: json.message || "Two-factor authentication activated successfully.",
      });
    } catch (err: any) {
      setBanner({ type: "error", text: err?.message || "Network error verifying authenticator code." });
    } finally {
      setEnrollBusy(false);
    }
  }

  async function handleCancelEnrollment() {
    setEnrollBusy(true);
    try {
      if (enrollment?.mode !== "firebase" || status?.hasPendingEnrollment) {
        const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
        const res = await fetch("/api/2fa/enroll/cancel", {
          method: "POST",
          headers,
          credentials: "include",
          body: JSON.stringify({}),
        });
        const json = await res.json().catch(() => ({}));
        if (json.status) setStatus(json.status);
      }
      setEnrollment(null);
      setQrDataUrl("");
      setShowSetupKey(false);
      setEnrollOtp("");
      setBanner({
        type: "info",
        text: "Authenticator setup cancelled. Your existing security configuration was not altered.",
      });
    } catch {
      setEnrollment(null);
      setQrDataUrl("");
    } finally {
      setEnrollBusy(false);
    }
  }

  async function submitReauthentication(method: "google" | "password") {
    setReauthError(null);
    setReauthBusy(true);
    try {
      let freshIdToken = "";
      let passwordPayload = "";

      if (method === "google") {
        if (!auth.currentUser) {
          throw new Error("No active Google session found. Please sign in again.");
        }
        const credResult = await reauthenticateWithPopup(auth.currentUser, googleProvider);
        freshIdToken = await credResult.user.getIdToken(true);
      } else {
        if (!reauthPassword) {
          throw new Error("Please enter your account password.");
        }
        passwordPayload = reauthPassword;
        if (auth.currentUser && auth.currentUser.email && auth.currentUser.providerData.some((p) => p.providerId === "password")) {
          const cred = EmailAuthProvider.credential(auth.currentUser.email, reauthPassword);
          const credResult = await reauthenticateWithCredential(auth.currentUser, cred);
          freshIdToken = await credResult.user.getIdToken(true);
        }
      }

      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/2fa/reauthenticate", {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({
          freshIdToken: freshIdToken || undefined,
          password: passwordPayload || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setReauthError(json.message || "Identity verification failed.");
        return;
      }

      if (json.status) setStatus(json.status);
      const next = pendingAction;
      setPendingAction(null);
      setReauthPassword("");
      setReauthError(null);

      if (next?.type === "enroll_start") {
        await startEnrollmentFlow(true);
      } else if (next?.type === "regen_codes") {
        setShowRegenPanel(true);
        setShowDisablePanel(false);
      } else if (next?.type === "disable_2fa") {
        setShowDisablePanel(true);
        setShowRegenPanel(false);
      }
    } catch (err: any) {
      const msg = String(err?.message || "Reauthentication failed.");
      if (msg.includes("wrong-password") || msg.includes("invalid-credential")) {
        setReauthError("Incorrect password. Please try again.");
      } else if (msg.includes("popup-closed-by-user")) {
        setReauthError("Google verification popup was closed before completing.");
      } else {
        setReauthError(msg);
      }
    } finally {
      setReauthBusy(false);
    }
  }

  async function handleRegenerateRecoveryCodes(e: React.FormEvent) {
    e.preventDefault();
    const isFirebaseTotp = status?.method === "firebase_totp";
    const cleanCode = regenOtp.replace(/\D/g, "").slice(0, 6);
    if (!isFirebaseTotp && cleanCode.length !== 6) {
      setBanner({ type: "error", text: "Enter a 6-digit code from your active authenticator app." });
      return;
    }

    setRegenBusy(true);
    setBanner(null);
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const endpoint = isFirebaseTotp
        ? "/api/2fa/firebase/recovery-codes/regenerate"
        : "/api/2fa/recovery-codes/regenerate";
      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify(isFirebaseTotp ? {} : { code: cleanCode }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 403 && json.code === "REAUTH_REQUIRED") {
        setShowRegenPanel(false);
        setPendingAction({ type: "regen_codes" });
        return;
      }
      if (!res.ok || !json.success) {
        setBanner({ type: "error", text: json.message || "Could not regenerate recovery codes." });
        return;
      }

      if (json.status) setStatus(json.status);
      setOneTimeRecoveryCodes(Array.isArray(json.recoveryCodes) ? json.recoveryCodes : null);
      setCopiedRecoveryCodes(false);
      setShowRegenPanel(false);
      setRegenOtp("");
      setBanner({
        type: "success",
        text: json.message || "New backup recovery codes generated.",
      });
    } catch {
      setBanner({ type: "error", text: "Network error regenerating backup codes." });
    } finally {
      setRegenBusy(false);
    }
  }

  async function handleDisable2fa(e: React.FormEvent) {
    e.preventDefault();
    const isFirebaseTotp = status?.method === "firebase_totp";
    const trimmed = disableCode.trim();
    if (!isFirebaseTotp && !trimmed) {
      setBanner({ type: "error", text: "Enter a verification code or recovery code to disable 2FA." });
      return;
    }

    setDisableBusy(true);
    setBanner(null);
    try {
      if (isFirebaseTotp) {
        if (auth.currentUser) {
          const mfaUser = multiFactor(auth.currentUser);
          const totpFactors = mfaUser.enrolledFactors.filter(
            (f) => f.factorId === TotpMultiFactorGenerator.FACTOR_ID
          );
          for (const factor of totpFactors) {
            try {
              await mfaUser.unenroll(factor);
            } catch (fbErr: any) {
              if (fbErr?.code === "auth/requires-recent-login") {
                setShowDisablePanel(false);
                setPendingAction({ type: "disable_2fa" });
                setReauthError("Please confirm your identity again before disabling 2FA.");
                return;
              }
              throw fbErr;
            }
          }
          await auth.currentUser.getIdToken(true).catch(() => {});
        }

        const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
        const res = await fetch("/api/2fa/firebase/unenrolled", {
          method: "POST",
          headers,
          credentials: "include",
          body: JSON.stringify({}),
        });
        const json = await res.json().catch(() => ({}));
        if (res.status === 403 && json.code === "REAUTH_REQUIRED") {
          setShowDisablePanel(false);
          setPendingAction({ type: "disable_2fa" });
          return;
        }
        if (!res.ok || !json.success) {
          setBanner({ type: "error", text: json.message || "Unable to disable two-factor authentication." });
          return;
        }

        setClientMfaSessionToken(null);
        if (json.status) setStatus(json.status);
        setShowDisablePanel(false);
        setDisableCode("");
        setOneTimeRecoveryCodes(null);
        setEnrollment(null);
        setBanner({
          type: "info",
          text: json.message || "Two-factor authentication has been disabled.",
        });
        return;
      }

      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const res = await fetch("/api/2fa/disable", {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify(
          disableMode === "recovery"
            ? { recoveryCode: trimmed }
            : { code: trimmed.replace(/\D/g, "").slice(0, 6) }
        ),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 403 && json.code === "REAUTH_REQUIRED") {
        setShowDisablePanel(false);
        setPendingAction({ type: "disable_2fa" });
        return;
      }
      if (!res.ok || !json.success) {
        setBanner({ type: "error", text: json.message || "Unable to disable two-factor authentication." });
        return;
      }

      setClientMfaSessionToken(null);
      if (json.status) setStatus(json.status);
      setShowDisablePanel(false);
      setDisableCode("");
      setOneTimeRecoveryCodes(null);
      setEnrollment(null);
      setBanner({
        type: "info",
        text: json.message || "Two-factor authentication has been disabled.",
      });
    } catch (err: any) {
      setBanner({ type: "error", text: err?.message || "Network error disabling two-factor authentication." });
    } finally {
      setDisableBusy(false);
    }
  }

  async function copyText(value: string, onCopied: (flag: boolean) => void) {
    try {
      await navigator.clipboard.writeText(value);
      onCopied(true);
      setTimeout(() => onCopied(false), 2500);
    } catch {
      setBanner({ type: "error", text: "Clipboard copy failed. Please copy the text manually." });
    }
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 py-2" id="account-security-view">
      {/* Header Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm">
        <div className="flex items-start gap-3.5">
          <div className={`h-12 w-12 rounded-2xl flex items-center justify-center shrink-0 ${status?.enabled ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400" : "bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400"}`}>
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-950 dark:text-white tracking-tight">
              Account &amp; Security Settings
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Manage Two-Factor Authentication (2FA), authenticator linking, and single-use backup recovery codes for <span className="font-bold text-slate-700 dark:text-slate-300">{userProfile.email}</span>.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Store
        </button>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          role="alert"
          className={`p-4 rounded-2xl border flex items-start justify-between gap-3 text-xs font-semibold ${
            banner.type === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300"
              : banner.type === "error"
              ? "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50 text-rose-800 dark:text-rose-300"
              : "bg-indigo-50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-900/50 text-indigo-800 dark:text-indigo-300"
          }`}
        >
          <div className="flex items-start gap-2.5">
            {banner.type === "success" ? (
              <CheckCircle className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* One-Time Recovery Codes Display (Shown only immediately after activation/regeneration) */}
      {oneTimeRecoveryCodes && oneTimeRecoveryCodes.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/25 border-2 border-amber-300 dark:border-amber-700/70 rounded-3xl p-6 space-y-4 shadow-md" id="recovery-codes-onetime-card">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-base font-black text-amber-950 dark:text-amber-200 flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                Save Your Backup Recovery Codes
              </h2>
              <p className="text-xs text-amber-800 dark:text-amber-300 font-semibold">
                Each code works <strong>only once</strong> and this list is displayed <strong>only once</strong>. Store these in a password manager or secure offline location before leaving this screen.
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyText(oneTimeRecoveryCodes.join("\n"), setCopiedRecoveryCodes)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold shadow-sm transition-colors cursor-pointer shrink-0"
              id="btn-copy-recovery-codes"
            >
              {copiedRecoveryCodes ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copiedRecoveryCodes ? "Copied Recovery Codes" : "Copy Recovery Codes"}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {oneTimeRecoveryCodes.map((code) => (
              <div
                key={code}
                className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/60 rounded-xl py-2.5 px-3 text-center font-mono text-xs sm:text-sm font-black tracking-wider text-slate-900 dark:text-amber-100 select-all"
              >
                {code}
              </div>
            ))}
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => setOneTimeRecoveryCodes(null)}
              className="px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold hover:bg-amber-100/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              I Have Saved These Codes
            </button>
          </div>
        </div>
      )}

      {/* Recent Reauthentication Gate */}
      {pendingAction && (
        <div className="bg-white dark:bg-slate-900 border-2 border-indigo-200 dark:border-indigo-800/70 rounded-3xl p-6 space-y-4 shadow-lg" id="reauth-gate-card">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-black text-slate-950 dark:text-white">
                  Confirm Your Identity to Continue
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Recent reauthentication is required before setting up, switching, regenerating backup codes, or disabling Two-Factor Authentication.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPendingAction(null);
                setReauthPassword("");
                setReauthError(null);
              }}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {reauthError && (
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 rounded-xl px-3 py-2">
              {reauthError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {isGoogleUser && (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 flex flex-col justify-between gap-3">
                <div>
                  <h3 className="text-xs font-black text-slate-900 dark:text-white">Google Account Verification</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Verify securely with your signed-in Google account ({userProfile.email}).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={reauthBusy}
                  onClick={() => submitReauthentication("google")}
                  className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
                  id="btn-reauth-google"
                >
                  {reauthBusy ? "Verifying..." : "Verify with Google"}
                </button>
              </div>
            )}

            <div className={`p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-3 ${isGoogleUser ? "" : "sm:col-span-2"}`}>
              <div>
                <h3 className="text-xs font-black text-slate-900 dark:text-white">Confirm Account Password</h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Enter your account password to unlock 2FA security actions for 10 minutes.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="password"
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className="flex-1 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                  id="reauth-password-input"
                />
                <button
                  type="button"
                  disabled={reauthBusy || !reauthPassword}
                  onClick={() => submitReauthentication("password")}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
                  id="btn-reauth-password"
                >
                  {reauthBusy ? "Verifying..." : "Confirm Identity"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Primary Two-Factor Status Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-6">
        {loadingStatus ? (
          <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-500 text-xs font-semibold">
            <div className="h-7 w-7 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
            <span>Loading security status...</span>
          </div>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <Smartphone className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                  <h2 className="text-base sm:text-lg font-black text-slate-950 dark:text-white">
                    Authenticator App (TOTP)
                  </h2>
                  <span
                    className={`px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider border ${
                      status?.enabled
                        ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                    }`}
                    data-testid="2fa-status-label"
                  >
                    {status?.enabled ? "Enabled" : "Not Enabled"}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Protect sign-ins and Admin Console access with 6-digit verification codes from Google Authenticator, Microsoft Authenticator, or Authy.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!status?.enabled ? (
                  <button
                    type="button"
                    disabled={enrollBusy}
                    onClick={() => startEnrollmentFlow(false)}
                    className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-extrabold transition-colors shadow-sm cursor-pointer"
                    id="btn-enable-2fa"
                  >
                    {enrollBusy ? "Preparing Setup..." : "Enable Authenticator 2FA"}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={enrollBusy}
                      onClick={() => startEnrollmentFlow(false)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-extrabold transition-colors shadow-sm cursor-pointer"
                      id="btn-switch-authenticator"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Switch / Re-link Authenticator
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!status?.reauthValid) {
                          setPendingAction({ type: "regen_codes" });
                          return;
                        }
                        setShowRegenPanel((v) => !v);
                        setShowDisablePanel(false);
                      }}
                      className="px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
                      id="btn-open-regen-codes"
                    >
                      Regenerate Recovery Codes
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!status?.reauthValid) {
                          setPendingAction({ type: "disable_2fa" });
                          return;
                        }
                        setShowDisablePanel((v) => !v);
                        setShowRegenPanel(false);
                      }}
                      className="px-3.5 py-2.5 rounded-xl border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-bold transition-colors cursor-pointer"
                      id="btn-open-disable-2fa"
                    >
                      Disable 2FA
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Metadata Summary Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Protection Status</span>
                <span className="font-bold text-slate-900 dark:text-white mt-1 block">
                  {status?.enabled ? "Active (TOTP Verified)" : "Password / OAuth Only"}
                </span>
              </div>
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Backup Recovery Codes</span>
                <span className="font-bold text-slate-900 dark:text-white mt-1 block" data-testid="recovery-codes-remaining">
                  {status?.enabled ? `${status.recoveryCodesRemaining} unused remaining` : "Generated upon activation"}
                </span>
              </div>
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Enrolled Since</span>
                <span className="font-bold text-slate-900 dark:text-white mt-1 block">
                  {status?.enrolledAt ? new Date(status.enrolledAt).toLocaleDateString() : "—"}
                </span>
              </div>
            </div>

            {/* Enrollment / Switch Authenticator Flow */}
            {enrollment && (
              <div className="p-6 rounded-3xl border-2 border-indigo-200 dark:border-indigo-900/70 bg-slate-50/70 dark:bg-slate-950/60 space-y-6" id="authenticator-enrollment-panel">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                  <div>
                    <h3 className="text-base font-black text-slate-950 dark:text-white">
                      {enrollment.isReplacement ? "Switch / Re-link Authenticator App" : "Link Authenticator App"}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Scan the QR code below with Google Authenticator, Microsoft Authenticator, or Authy, then enter the 6-digit verification code.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelEnrollment}
                    disabled={enrollBusy}
                    className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer self-start sm:self-auto"
                    id="btn-cancel-enrollment"
                  >
                    Cancel Setup
                  </button>
                </div>

                {enrollment.isReplacement && (
                  <div className="p-3.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-800 dark:text-indigo-200 font-semibold">
                    Your existing authenticator remains active and unchanged until you verify a 6-digit code from the new authenticator below.
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                  {/* Left: QR Code + Can't scan Manual Setup Key */}
                  <div className="space-y-4">
                    <div className="bg-white p-4 rounded-2xl border border-slate-200 inline-flex flex-col items-center shadow-sm">
                      {qrDataUrl ? (
                        <img
                          src={qrDataUrl}
                          alt="Two-Factor Authenticator QR Code"
                          className="h-52 w-52 object-contain"
                          id="totp-qr-image"
                        />
                      ) : (
                        <div className="h-52 w-52 flex items-center justify-center text-xs text-slate-400">
                          Generating QR code...
                        </div>
                      )}
                      <span className="text-[10px] font-bold text-slate-500 mt-2">
                        {enrollment.issuer} ({enrollment.accountName})
                      </span>
                    </div>

                    <div className="space-y-3">
                      <button
                        type="button"
                        onClick={() => setShowSetupKey((v) => !v)}
                        className="inline-flex items-center gap-1.5 text-xs font-extrabold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        id="btn-toggle-setup-key"
                      >
                        {showSetupKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        {showSetupKey ? "Hide Setup Key" : "Can't scan? Display setup key"}
                      </button>

                      {showSetupKey && (
                        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-3 shadow-sm" id="manual-setup-key-box">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                              Manual Setup Key
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => copyText(enrollment.setupKey, setCopiedSetupKey)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold hover:bg-indigo-100 dark:hover:bg-indigo-900 transition-colors cursor-pointer"
                                id="btn-copy-setup-key"
                              >
                                {copiedSetupKey ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                {copiedSetupKey ? "Copied" : "Copy Setup Key"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setShowSetupKey(false)}
                                className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                                id="btn-hide-setup-key"
                              >
                                Hide Setup Key
                              </button>
                            </div>
                          </div>

                          <div
                            className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs sm:text-sm font-black tracking-wider text-slate-900 dark:text-indigo-300 break-all select-all"
                            data-testid="manual-setup-key-value"
                          >
                            {enrollment.formattedSetupKey}
                          </div>

                          <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1 leading-relaxed">
                            <p className="font-bold text-slate-700 dark:text-slate-300">Manual enrollment instructions:</p>
                            <p>1. Open your authenticator app and tap <strong>Add account</strong> &rarr; <strong>Enter a setup key</strong>.</p>
                            <p>2. Enter Account Name: <span className="font-mono text-slate-700 dark:text-slate-200">{enrollment.accountName}</span>.</p>
                            <p>3. Paste the Setup Key above and select <strong>Time-based (TOTP)</strong> (6 digits, 30 seconds).</p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right: 6-digit OTP Verification Form */}
                  <form onSubmit={handleVerifyAndActivate} className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm">
                    <div className="space-y-1">
                      <h4 className="text-sm font-black text-slate-950 dark:text-white">Step 2: Verify 6-Digit Code</h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Enter the 6-digit code shown in your authenticator app to confirm and activate 2FA.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="enroll-otp-input" className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                        6-Digit Verification Code
                      </label>
                      <input
                        id="enroll-otp-input"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        autoComplete="one-time-code"
                        value={enrollOtp}
                        onChange={(e) => setEnrollOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        placeholder="000000"
                        className="w-full bg-slate-50 dark:bg-slate-950 border-2 border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-center font-mono text-xl font-black tracking-[0.45em] text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={enrollBusy || enrollOtp.replace(/\D/g, "").length !== 6}
                      className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-extrabold transition-colors shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                      id="btn-verify-activate-2fa"
                    >
                      {enrollBusy ? (
                        <>
                          <div className="h-4 w-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          Verifying Code...
                        </>
                      ) : (
                        "Verify & Activate"
                      )}
                    </button>

                    <p className="text-[11px] text-slate-400">
                      Setup expires in 15 minutes ({new Date(enrollment.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}).
                    </p>
                  </form>
                </div>
              </div>
            )}

            {/* Regenerate Recovery Codes Panel */}
            {showRegenPanel && status?.enabled && (
              <form
                onSubmit={handleRegenerateRecoveryCodes}
                className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3"
                id="regen-recovery-panel"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-slate-950 dark:text-white">Regenerate Backup Recovery Codes</h3>
                  <button
                    type="button"
                    onClick={() => setShowRegenPanel(false)}
                    className="text-xs font-bold text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {status?.method === "firebase_totp"
                    ? "Generating a new set immediately invalidates all previous unused backup recovery codes."
                    : "Enter a 6-digit code from your active authenticator app. Generating a new set immediately invalidates all previous unused backup codes."}
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  {status?.method !== "firebase_totp" && (
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={regenOtp}
                      onChange={(e) => setRegenOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="Enter 6-digit code"
                      className="sm:w-56 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-center font-mono text-sm font-black tracking-widest text-slate-900 dark:text-white focus:border-indigo-500 focus:outline-none"
                      id="regen-otp-input"
                    />
                  )}
                  <button
                    type="submit"
                    disabled={regenBusy || (status?.method !== "firebase_totp" && regenOtp.length !== 6)}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    id="btn-confirm-regen-codes"
                  >
                    {regenBusy ? "Generating..." : "Confirm & Generate New Codes"}
                  </button>
                </div>
              </form>
            )}

            {/* Disable 2FA Panel */}
            {showDisablePanel && status?.enabled && (
              <form
                onSubmit={handleDisable2fa}
                className="p-5 rounded-2xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50 space-y-3"
                id="disable-2fa-panel"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-rose-900 dark:text-rose-200">Disable Two-Factor Authentication</h3>
                  <button
                    type="button"
                    onClick={() => setShowDisablePanel(false)}
                    className="text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <p className="text-xs text-rose-700 dark:text-rose-300">
                  {status?.method === "firebase_totp"
                    ? "Disabling 2FA unenrolls your linked authenticator and lowers protection for your account and Admin Console access."
                    : "Disabling 2FA lowers protection for your account and Admin Console access. Verify with your authenticator code or a backup recovery code to confirm."}
                </p>
                {status?.method !== "firebase_totp" && (
                  <div className="flex items-center gap-3 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => { setDisableMode("totp"); setDisableCode(""); }}
                      className={`cursor-pointer ${disableMode === "totp" ? "text-rose-800 dark:text-rose-200 underline" : "text-slate-500"}`}
                    >
                      Use 6-digit Authenticator Code
                    </button>
                    <button
                      type="button"
                      onClick={() => { setDisableMode("recovery"); setDisableCode(""); }}
                      className={`cursor-pointer ${disableMode === "recovery" ? "text-rose-800 dark:text-rose-200 underline" : "text-slate-500"}`}
                    >
                      Use Backup Recovery Code
                    </button>
                  </div>
                )}
                <div className="flex flex-col sm:flex-row gap-2">
                  {status?.method !== "firebase_totp" && (
                    <input
                      type="text"
                      value={disableCode}
                      onChange={(e) => setDisableCode(e.target.value)}
                      placeholder={disableMode === "recovery" ? "XXXX-XXXX" : "000000"}
                      className="sm:w-56 bg-white dark:bg-slate-950 border border-rose-200 dark:border-rose-800 rounded-xl px-3 py-2 text-center font-mono text-sm font-black tracking-wider text-slate-900 dark:text-white focus:border-rose-500 focus:outline-none"
                      id="disable-2fa-code-input"
                    />
                  )}
                  <button
                    type="submit"
                    disabled={disableBusy || (status?.method !== "firebase_totp" && !disableCode.trim())}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    id="btn-confirm-disable-2fa"
                  >
                    {disableBusy ? "Disabling..." : "Confirm Disable 2FA"}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
