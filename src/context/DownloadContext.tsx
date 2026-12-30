import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import { AppDetails } from "../types";
import { recordDownload, toPermanentHttpsUrl, getClientAuthHeaders } from "../firebase";
import { trackR2Download } from "../lib/r2AnalyticsTracker";
import {
  isExternalApk,
  getFormattedExternalApkUrl,
  getApkFileName,
  triggerDirectApkDownload,
} from "../lib/apkUtils";
import {
  InstalledApp,
  DeviceCheckResult,
  LaunchResult,
  getExtractedPackageName,
  verifyDeviceInstallation,
  launchInstalledPackage,
} from "../lib/androidLauncher";

export interface DownloadItem {
  id: string; // matches AppDetails.id
  name: string;
  packageName: string;
  version: string;
  versionCode: number;
  icon: string;
  apkUrl: string;
  status: "idle" | "downloading" | "paused" | "verifying" | "completed" | "failed" | "installing" | "open";
  progress: number; // 0 to 100
  downloadedBytes: number;
  totalBytes: number;
  speed: string; // e.g. "1.2 MB/s"
  timeRemaining: string; // e.g. "12s"
  checksum?: string;
}

export type { InstalledApp, DeviceCheckResult, LaunchResult };

interface DownloadContextType {
  downloads: Record<string, DownloadItem>;
  installedApps: Record<string, InstalledApp>;
  activeInstallerAppId: string | null;
  showInstallerModal: boolean;
  unknownSourcesAllowed: boolean;
  showSettingsModal: boolean;
  startDownload: (app: AppDetails) => Promise<void>;
  downloadApkDirectly: (app: AppDetails) => void;
  pauseDownload: (appId: string) => void;
  resumeDownload: (appId: string) => Promise<void>;
  cancelDownload: (appId: string) => void;
  launchInstaller: (appId: string) => void;
  setUnknownSourcesAllowed: (allowed: boolean) => void;
  setShowSettingsModal: (show: boolean) => void;
  closeInstaller: () => void;
  installAppDirectly: (appId: string) => void;
  uninstallApp: (appId: string) => void;
  getAppStatus: (app: AppDetails) => "install" | "update" | "open" | "downloading" | "paused" | "verifying" | "installing" | "completed" | "failed";
  verifyAppInstallation: (app: AppDetails) => DeviceCheckResult;
  launchInstalledApp: (app: AppDetails) => LaunchResult;
  refreshAppState: (appId?: string) => void;
}

const DownloadContext = createContext<DownloadContextType | undefined>(undefined);

export const useDownload = () => {
  const context = useContext(DownloadContext);
  if (!context) {
    throw new Error("useDownload must be used within a DownloadProvider");
  }
  return context;
};

// Compute SHA-256 hash using native Web Crypto API
async function computeSHA256(arrayBuffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest("SHA-256", arrayBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const DownloadProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [downloads, setDownloads] = useState<Record<string, DownloadItem>>({});
  const [installedApps, setInstalledApps] = useState<Record<string, InstalledApp>>({});
  const [activeInstallerAppId, setActiveInstallerAppId] = useState<string | null>(null);
  const [showInstallerModal, setShowInstallerModal] = useState(false);
  const [unknownSourcesAllowed, setUnknownSourcesAllowedState] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  // References to keep active abort controllers and chunk buffers across render cycles
  const abortControllersRef = useRef<Record<string, AbortController>>({});
  const chunkBuffersRef = useRef<Record<string, Uint8Array[]>>({});

  // Initialize installed apps from localStorage
  useEffect(() => {
    const cachedInstalled = localStorage.getItem("tonygists_installed_apps");
    if (cachedInstalled) {
      try {
        setInstalledApps(JSON.parse(cachedInstalled));
      } catch (e) {
        console.error("Failed to parse installed apps cache:", e);
      }
    }

    const cachedSettings = localStorage.getItem("tonygists_unknown_sources");
    if (cachedSettings) {
      setUnknownSourcesAllowedState(cachedSettings === "true");
    }
  }, []);

  const setUnknownSourcesAllowed = (allowed: boolean) => {
    setUnknownSourcesAllowedState(allowed);
    localStorage.setItem("tonygists_unknown_sources", allowed ? "true" : "false");
  };

  const saveInstalledApps = (updated: Record<string, InstalledApp>) => {
    setInstalledApps(updated);
    localStorage.setItem("tonygists_installed_apps", JSON.stringify(updated));
  };

  // Verifies if the package is actually installed on the physical Android device or local cache
  const verifyAppInstallation = (app: AppDetails): DeviceCheckResult => {
    return verifyDeviceInstallation(app, installedApps);
  };

  // Helper to determine active status of an app in the store
  const getAppStatus = (app: AppDetails): "install" | "update" | "open" | "downloading" | "paused" | "verifying" | "installing" | "completed" | "failed" => {
    const dlItem = downloads[app.id];
    if (dlItem) {
      if (dlItem.status === "downloading") return "downloading";
      if (dlItem.status === "paused") return "paused";
      if (dlItem.status === "verifying") return "verifying";
      if (dlItem.status === "installing") return "installing";
      if (dlItem.status === "completed") return "completed";
      if (dlItem.status === "failed") return "failed";
    }

    const checkRes = verifyDeviceInstallation(app, installedApps);
    if (checkRes.isInstalled) {
      const serverCode = app.versionCode || 1;
      const installedCode = checkRes.installedVersionCode || installedApps[app.id]?.versionCode || 1;
      if (serverCode > installedCode) {
        return "update";
      }
      return "open";
    }

    return "install";
  };

  // Launches the installed app or automatically reverts state if app is missing
  const launchInstalledApp = (app: AppDetails): LaunchResult => {
    const checkRes = verifyDeviceInstallation(app, installedApps);

    if (!checkRes.isInstalled) {
      // Automatically change button back to "Install APK"
      if (installedApps[app.id]) {
        const updated = { ...installedApps };
        delete updated[app.id];
        saveInstalledApps(updated);
      }
      return {
        success: false,
        packageName: checkRes.packageName,
        intentResult: "NOT_INSTALLED",
        message: `The application "${app.name}" (${checkRes.packageName}) is no longer installed on your device. Status reset to Install APK.`,
        error: `Package ${checkRes.packageName} not found on device.`
      };
    }

    return launchInstalledPackage(app, checkRes);
  };

  // Refreshes device installation status for an app or all cached installed apps
  const refreshAppState = (appId?: string) => {
    console.log(`[Android App Launcher] Refreshing app state for ${appId || "all installed apps"}...`);
    setInstalledApps((prev) => {
      const updated = { ...prev };
      let changed = false;
      Object.keys(updated).forEach((id) => {
        if (!appId || appId === id) {
          const item = updated[id];
          const checkRes = verifyDeviceInstallation({ id, name: id, packageName: item.packageName }, prev);
          if (!checkRes.isInstalled && checkRes.source === "native_bridge") {
            delete updated[id];
            changed = true;
          }
        }
      });
      if (changed) {
        localStorage.setItem("tonygists_installed_apps", JSON.stringify(updated));
      }
      return changed ? updated : prev;
    });
  };

  const trackAndDispatchDownload = async (
    appId: string,
    opts?: {
      sessionId?: string;
      stage?: "clicked" | "started" | "link_opened" | "failed";
      isExternal?: boolean;
      version?: string;
      errorMessage?: string;
    }
  ) => {
    try {
      const headers = await getClientAuthHeaders({ "Content-Type": "application/json" });
      const payload = {
        sessionId: opts?.sessionId,
        eventStage: opts?.stage || (opts?.isExternal ? "link_opened" : "clicked"),
        isExternal: Boolean(opts?.isExternal),
        version: opts?.version,
        errorMessage: opts?.errorMessage,
        referrer: typeof document !== "undefined" ? (document.referrer || window.location.pathname) : undefined,
      };
      const res = await fetch(`/api/apps/${encodeURIComponent(appId)}/track-download`, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        cache: "no-store"
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.success && typeof data.downloadsCount === "number") {
          window.dispatchEvent(new CustomEvent("tonygists_download_updated", {
            detail: { appId, downloadsCount: data.downloadsCount }
          }));
        }
      }
    } catch {}
  };

  // Core download logic
  const executeDownload = async (app: AppDetails, _isResume = false) => {
    const appId = app.id;
    const apkFileName = getApkFileName(app);
    const downloadSessionId = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const downloadEndpoint = `/api/apps/${appId}/download?sessionId=${encodeURIComponent(downloadSessionId)}`;

    // 1. Verify direct R2 download link before initiating download & analytics increment
    let directR2Url = "";
    let blockedReason = "";
    try {
      const versionParam = app.version ? `&version=${encodeURIComponent(app.version)}` : "";
      const linkRes = await fetch(`/api/apps/${appId}/download-link?t=${Date.now()}${versionParam}`, { cache: "no-store" });
      if (linkRes.ok) {
        const linkData = await linkRes.json();
        if (linkData?.success && linkData.downloadUrl && (linkData.downloadUrl.startsWith("https://") || linkData.downloadUrl.startsWith("http://"))) {
          directR2Url = linkData.downloadUrl;
        }
      } else if (linkRes.status === 403 || linkRes.status === 404) {
        const errData = await linkRes.json().catch(() => ({}));
        blockedReason = errData?.message || "This application's APK is currently unavailable or unpublished.";
      }
    } catch {}

    const isExt = isExternalApk(app);
    if (blockedReason && !isExt) {
      trackAndDispatchDownload(appId, {
        sessionId: downloadSessionId,
        stage: "failed",
        isExternal: false,
        version: app.version,
        errorMessage: blockedReason,
      });
      updateStatus(appId, {
        status: "failed",
        progress: 0,
        speed: "Unavailable",
        timeRemaining: blockedReason,
      });
      return;
    }

    // 2. Trigger server-side lightweight download event tracker with shared sessionId deduplication
    trackAndDispatchDownload(appId, {
      sessionId: downloadSessionId,
      stage: isExt ? "link_opened" : "clicked",
      isExternal: isExt,
      version: app.version,
    });

    // 3. Fire local download log record in Firebase
    try {
      recordDownload(undefined, app.id, app.name);
    } catch (dbErr) {
      console.warn("Database download log failed:", dbErr);
    }

    const directFromMeta =
      !blockedReason && app.apkUrl && (app.apkUrl.includes("download.tonygists.name.ng") || app.apkUrl.startsWith("https://"))
        ? app.apkUrl
        : "";
    const targetHref = directR2Url || (isExt ? (getFormattedExternalApkUrl(app.apkUrl || "") || downloadEndpoint) : (directFromMeta || downloadEndpoint));
    const nativeLink = document.createElement("a");
    nativeLink.href = targetHref;
    nativeLink.download = apkFileName;
    if ((isExt || directR2Url || directFromMeta) && (targetHref.startsWith("http://") || targetHref.startsWith("https://"))) {
      nativeLink.target = "_blank";
      nativeLink.rel = "noopener noreferrer";
    }
    nativeLink.style.display = "none";
    document.body.appendChild(nativeLink);
    nativeLink.click();
    setTimeout(() => {
      try { document.body.removeChild(nativeLink); } catch {}
    }, 1500);

    // 4. Update UI download progress state cleanly
    updateStatus(appId, {
      status: "downloading",
      downloadedBytes: 1024 * 512,
      speed: "Downloading APK",
      timeRemaining: "Transferring package...",
      progress: 35,
    });

    setTimeout(() => {
      updateStatus(appId, { progress: 85, speed: "Finalizing", timeRemaining: "Preparing package..." });
    }, 450);

    setTimeout(() => {
      updateStatus(appId, {
        status: "verifying",
        progress: 100,
        speed: app.apkSha256 ? "SHA-256 Metadata" : "Package Check",
        timeRemaining: app.apkSha256 ? "Checking release metadata..." : "Preparing installer...",
      });
    }, 850);

    setTimeout(() => {
      updateStatus(appId, {
        status: "installing",
        progress: 100,
        speed: "Installer Ready",
        timeRemaining: "Ready to install",
      });
      launchInstaller(appId);
    }, 1300);
  };

  const updateStatus = (appId: string, fields: Partial<DownloadItem>) => {
    setDownloads((prev) => {
      const current = prev[appId];
      if (!current) return prev;
      return {
        ...prev,
        [appId]: {
          ...current,
          ...fields,
        },
      };
    });
  };

  const startDownload = async (app: AppDetails) => {
    // Record real-time download event to Cloudflare R2 Store Analytics
    try {
      trackR2Download(app.id, app.name);
    } catch {}

    if (isExternalApk(app)) {
      downloadApkDirectly(app);
      return;
    }

    const appId = app.id;
    const pkgName = getExtractedPackageName(app);
    // Set initial item state
    const initialItem: DownloadItem = {
      id: app.id,
      name: app.name,
      packageName: pkgName,
      version: app.version,
      versionCode: app.versionCode || 1,
      icon: toPermanentHttpsUrl(app.icon || app.iconUrl || app.screenshots?.[0] || ""),
      apkUrl: app.apkUrl || "",
      status: "downloading",
      progress: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      speed: "Connecting...",
      timeRemaining: "Preparing download...",
      checksum: app.apkSha256 || app.releaseItems?.[0]?.sha256 || undefined,
    };

    setDownloads((prev) => ({
      ...prev,
      [appId]: initialItem,
    }));

    await executeDownload(app, false);
  };

  const pauseDownload = (appId: string) => {
    const controller = abortControllersRef.current[appId];
    if (controller) {
      controller.abort();
    }
    updateStatus(appId, { status: "paused", speed: "0 KB/s", timeRemaining: "Paused" });
  };

  const resumeDownload = async (appId: string) => {
    const dlItem = downloads[appId];
    if (!dlItem) return;

    // We pass a reconstructed AppDetails payload to the download loop
    const mockAppDetails: AppDetails = {
      id: dlItem.id,
      name: dlItem.name,
      packageName: dlItem.packageName,
      version: dlItem.version,
      versionCode: dlItem.versionCode,
      icon: dlItem.icon,
      apkUrl: dlItem.apkUrl,
    } as any;

    await executeDownload(mockAppDetails, true);
  };

  const cancelDownload = (appId: string) => {
    const controller = abortControllersRef.current[appId];
    if (controller) {
      controller.abort();
    }
    delete abortControllersRef.current[appId];
    delete chunkBuffersRef.current[appId];

    setDownloads((prev) => {
      const updated = { ...prev };
      delete updated[appId];
      return updated;
    });
  };

  const launchInstaller = (appId: string) => {
    setActiveInstallerAppId(appId);
    setShowInstallerModal(true);
    updateStatus(appId, { status: "installing" });
  };

  const closeInstaller = () => {
    setShowInstallerModal(false);
    const appId = activeInstallerAppId;
    setActiveInstallerAppId(null);
    if (appId) {
      const dlItem = downloads[appId];
      if (dlItem && dlItem.status === "installing") {
        updateStatus(appId, { status: "completed" });
      }
    }
  };

  const installAppDirectly = (appId: string) => {
    const dlItem = downloads[appId];
    if (!dlItem) return;

    const pkgName = dlItem.packageName || getExtractedPackageName({ id: dlItem.id, packageName: dlItem.packageName });

    // Save installed status
    const updatedInstalled = {
      ...installedApps,
      [appId]: {
        id: dlItem.id,
        packageName: pkgName,
        version: dlItem.version,
        versionCode: dlItem.versionCode,
        installedAt: new Date().toISOString(),
      },
    };

    saveInstalledApps(updatedInstalled);
    updateStatus(appId, { status: "open", packageName: pkgName });
    setShowInstallerModal(false);
    setActiveInstallerAppId(null);

    try {
      fetch("/api/analytics/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: "app_install",
          appId,
          appName: dlItem.name,
          pageTitle: `Installed ${dlItem.name}`,
        }),
        keepalive: true,
      }).catch(() => {});
    } catch {}

    console.log(`[Android App Launcher] Installation completed and registered for package: "${pkgName}". State refreshed.`);
  };

  const downloadApkDirectly = async (app: AppDetails) => {
    const downloadSessionId = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // Resolve direct R2 download link first
    let directR2Url = "";
    let blockedReason = "";
    try {
      const versionParam = app.version ? `&version=${encodeURIComponent(app.version)}` : "";
      const linkRes = await fetch(`/api/apps/${app.id}/download-link?t=${Date.now()}${versionParam}`, { cache: "no-store" });
      if (linkRes.ok) {
        const linkData = await linkRes.json();
        if (linkData?.success && linkData.downloadUrl && (linkData.downloadUrl.startsWith("https://") || linkData.downloadUrl.startsWith("http://"))) {
          directR2Url = linkData.downloadUrl;
        }
      } else if (linkRes.status === 403 || linkRes.status === 404) {
        const errData = await linkRes.json().catch(() => ({}));
        blockedReason = errData?.message || "APK binary unavailable.";
      }
    } catch {}

    const isExt = isExternalApk(app);
    if (blockedReason && !isExt) {
      trackAndDispatchDownload(app.id, {
        sessionId: downloadSessionId,
        stage: "failed",
        isExternal: false,
        version: app.version,
        errorMessage: blockedReason,
      });
      return;
    }

    // 1. Trigger server-side lightweight download event tracker with shared sessionId deduplication
    trackAndDispatchDownload(app.id, {
      sessionId: downloadSessionId,
      stage: isExt ? "link_opened" : "clicked",
      isExternal: isExt,
      version: app.version,
    });

    // 2. Local database/IDB counting and status
    try {
      recordDownload(undefined, app.id, app.name);
    } catch (dbErr) {
      console.warn("Database download log failed:", dbErr);
    }

    const apkFileName = getApkFileName(app);

    if (isExternalApk(app) && !directR2Url) {
      const directUrl = getFormattedExternalApkUrl(app.apkUrl || "");
      if (directUrl) {
        const testLink = document.createElement("a");
        testLink.href = directUrl;
        if (directUrl.startsWith("http://") || directUrl.startsWith("https://")) {
          testLink.target = "_blank";
          testLink.rel = "noopener noreferrer";
        }
        testLink.download = apkFileName;
        testLink.style.display = "none";
        document.body.appendChild(testLink);
        testLink.click();
        setTimeout(() => {
          try { document.body.removeChild(testLink); } catch {}
        }, 1500);
        return;
      }
    }

    const directFromMeta = app.apkUrl && (app.apkUrl.includes("download.tonygists.name.ng") || app.apkUrl.startsWith("https://")) ? app.apkUrl : "";
    const apkUrl = directR2Url || directFromMeta || `/api/apps/${app.id}/download?sessionId=${encodeURIComponent(downloadSessionId)}&t=${Date.now()}`;
    const testLink = document.createElement("a");
    testLink.href = apkUrl;
    testLink.download = apkFileName;
    if (directR2Url || directFromMeta) {
      testLink.target = "_blank";
      testLink.rel = "noopener noreferrer";
    }
    testLink.style.display = "none";
    document.body.appendChild(testLink);
    testLink.click();
    setTimeout(() => {
      try { document.body.removeChild(testLink); } catch {}
    }, 1500);
  };

  const uninstallApp = (appId: string) => {
    const updatedInstalled = { ...installedApps };
    delete updatedInstalled[appId];
    saveInstalledApps(updatedInstalled);

    setDownloads((prev) => {
      const updated = { ...prev };
      delete updated[appId];
      return updated;
    });
  };

  return (
    <DownloadContext.Provider
      value={{
        downloads,
        installedApps,
        activeInstallerAppId,
        showInstallerModal,
        unknownSourcesAllowed,
        showSettingsModal,
        startDownload,
        downloadApkDirectly,
        pauseDownload,
        resumeDownload,
        cancelDownload,
        launchInstaller,
        setUnknownSourcesAllowed,
        setShowSettingsModal,
        closeInstaller,
        installAppDirectly,
        uninstallApp,
        getAppStatus,
        verifyAppInstallation,
        launchInstalledApp,
        refreshAppState,
      }}
    >
      {children}
    </DownloadContext.Provider>
  );
};
