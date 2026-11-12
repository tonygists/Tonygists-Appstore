import { AppDetails } from "../types";

export interface InstalledApp {
  id: string;
  packageName: string;
  version: string;
  versionCode: number;
  installedAt?: string;
}

export interface DeviceCheckResult {
  isInstalled: boolean;
  packageName: string;
  installedVersionCode?: number;
  installedVersionName?: string;
  hasLauncherActivity: boolean;
  source: "native_bridge" | "local_storage" | "web_session";
}

export interface LaunchResult {
  success: boolean;
  packageName: string;
  intentResult: "SUCCESS" | "NO_LAUNCH_ACTIVITY" | "FAILED" | "NOT_INSTALLED" | "SIMULATED_SANDBOX";
  message?: string;
  error?: string;
}

declare global {
  interface Window {
    AndroidBridge?: {
      isPackageInstalled?: (packageName: string) => boolean | string | number;
      getLaunchIntentForPackage?: (packageName: string) => string | boolean | number;
      launchApp?: (packageName: string) => boolean | string | number;
      checkInstalledVersion?: (packageName: string) => string | number | { installed: boolean; versionCode: number; versionName: string };
    };
    AndroidInterface?: {
      isAppInstalled?: (packageName: string) => boolean | string | number;
      getLaunchIntentForPackage?: (packageName: string) => string | boolean | number;
      launchApp?: (packageName: string) => boolean | string | number;
    };
    TonygistsNative?: {
      isInstalled?: (packageName: string) => boolean;
      openApp?: (packageName: string) => boolean | string;
      getLaunchIntent?: (packageName: string) => string;
    };
    Android?: {
      launchPackage?: (packageName: string) => boolean;
      isInstalled?: (packageName: string) => boolean;
    };
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: any;
    };
  }
}

/**
 * Reads and extracts the package name directly from APK metadata or app details.
 */
export function getExtractedPackageName(app: { id: string; packageName?: string; name?: string }): string {
  let pkg = app.packageName ? app.packageName.trim() : "";
  if (!pkg) {
    // Generate clean package name from app id fallback
    const cleanId = app.id.toLowerCase().replace(/[^a-z0-9]/g, "");
    pkg = `com.tonygists.appstore.${cleanId}`;
  }
  console.log(`[Android App Launcher] Extracted package name for "${app.name || app.id}": ${pkg}`);
  return pkg;
}

/**
 * Verifies if the package is actually installed on the device (Android 8 - 16).
 */
export function verifyDeviceInstallation(
  app: { id: string; name: string; packageName?: string; version?: string; versionCode?: number },
  cachedInstalledApps: Record<string, InstalledApp>
): DeviceCheckResult {
  const packageName = getExtractedPackageName(app);
  let isInstalled = false;
  let installedVersionCode: number | undefined = undefined;
  let hasLauncherActivity = true;
  let source: "native_bridge" | "local_storage" | "web_session" = "local_storage";

  // 1. Check Native Android JavaScript Interfaces / Bridges if available (Android 8 - 16)
  try {
    if (window.AndroidBridge) {
      if (typeof window.AndroidBridge.isPackageInstalled === "function") {
        const res = window.AndroidBridge.isPackageInstalled(packageName);
        isInstalled = res === true || res === "true" || res === 1 || res === "1";
        source = "native_bridge";
      }
      if (typeof window.AndroidBridge.checkInstalledVersion === "function") {
        const verRes = window.AndroidBridge.checkInstalledVersion(packageName);
        if (typeof verRes === "object" && verRes !== null) {
          isInstalled = Boolean(verRes.installed);
          installedVersionCode = verRes.versionCode;
        } else if (typeof verRes === "number" || typeof verRes === "string") {
          installedVersionCode = Number(verRes);
          if (installedVersionCode > 0) isInstalled = true;
        }
      }
    } else if (window.AndroidInterface) {
      if (typeof window.AndroidInterface.isAppInstalled === "function") {
        const res = window.AndroidInterface.isAppInstalled(packageName);
        isInstalled = res === true || res === "true" || res === 1 || res === "1";
        source = "native_bridge";
      }
    } else if (window.TonygistsNative) {
      if (typeof window.TonygistsNative.isInstalled === "function") {
        isInstalled = window.TonygistsNative.isInstalled(packageName);
        source = "native_bridge";
      }
    } else if (window.Android) {
      if (typeof window.Android.isInstalled === "function") {
        isInstalled = window.Android.isInstalled(packageName);
        source = "native_bridge";
      }
    }
  } catch (err: any) {
    console.warn(`[Android App Launcher] Error querying native bridge for package ${packageName}:`, err?.message || String(err));
  }

  // 2. Fallback to cached installed apps if native bridge is not available
  if (source !== "native_bridge") {
    const cached = cachedInstalledApps[app.id] || Object.values(cachedInstalledApps).find(i => i.packageName === packageName);
    if (cached) {
      isInstalled = true;
      installedVersionCode = cached.versionCode || 1;
    }
  }

  console.log(`[Android App Launcher] Installation detection result for "${app.name}" (${packageName}):`, {
    isInstalled,
    packageName,
    installedVersionCode,
    source,
    hasLauncherActivity
  });

  return {
    isInstalled,
    packageName,
    installedVersionCode,
    hasLauncherActivity,
    source
  };
}

/**
 * Launches the installed application using the device's native launcher
 * (PackageManager.getLaunchIntentForPackage or platform equivalent).
 * NEVER navigates to a blank page!
 */
export function launchInstalledPackage(
  app: { id: string; name: string; packageName?: string; icon?: string; iconUrl?: string; screenshots?: string[] },
  verifyResult: DeviceCheckResult
): LaunchResult {
  const packageName = verifyResult.packageName;
  console.log(`[Android App Launcher] Launch intent request initialized for package: "${packageName}" (${app.name})`);

  if (!verifyResult.isInstalled) {
    const errorMsg = `Launch failed: Package "${packageName}" is no longer installed on device.`;
    console.warn(`[Android App Launcher] Launch Exception: ${errorMsg}`);
    return {
      success: false,
      packageName,
      intentResult: "NOT_INSTALLED",
      message: "The application is no longer installed on your device. Button updated to Install APK.",
      error: errorMsg
    };
  }

  // 1. Try Native Android Bridge Launchers
  try {
    if (window.AndroidBridge) {
      if (typeof window.AndroidBridge.getLaunchIntentForPackage === "function") {
        const intentRes = window.AndroidBridge.getLaunchIntentForPackage(packageName);
        console.log(`[Android App Launcher] Launch intent result from PackageManager.getLaunchIntentForPackage("${packageName}"):`, intentRes);
        if (intentRes === "NO_LAUNCH_ACTIVITY" || intentRes === false || intentRes === "false") {
          const msg = "Unable to open app. This application has no launcher activity.";
          console.warn(`[Android App Launcher] Launch Exception: ${msg}`);
          return {
            success: false,
            packageName,
            intentResult: "NO_LAUNCH_ACTIVITY",
            message: msg,
            error: "PackageManager returned null launch intent (no main/launcher activity in AndroidManifest.xml)."
          };
        }
      }

      if (typeof window.AndroidBridge.launchApp === "function") {
        const launchRes = window.AndroidBridge.launchApp(packageName);
        console.log(`[Android App Launcher] Native launchApp("${packageName}") result:`, launchRes);
        if (launchRes === true || launchRes === "true" || launchRes === "SUCCESS") {
          return {
            success: true,
            packageName,
            intentResult: "SUCCESS",
            message: `Successfully launched ${app.name}`
          };
        } else if (launchRes === "NO_LAUNCH_ACTIVITY") {
          const msg = "Unable to open app. This application has no launcher activity.";
          console.warn(`[Android App Launcher] Launch Exception: ${msg}`);
          return {
            success: false,
            packageName,
            intentResult: "NO_LAUNCH_ACTIVITY",
            message: msg,
            error: "No launcher activity registered in package manifest."
          };
        }
      }
    }

    if (window.AndroidInterface) {
      if (typeof window.AndroidInterface.getLaunchIntentForPackage === "function") {
        const intentRes = window.AndroidInterface.getLaunchIntentForPackage(packageName);
        console.log(`[Android App Launcher] AndroidInterface getLaunchIntentForPackage("${packageName}") result:`, intentRes);
        if (intentRes === "NO_LAUNCH_ACTIVITY" || intentRes === false || intentRes === "false") {
          return {
            success: false,
            packageName,
            intentResult: "NO_LAUNCH_ACTIVITY",
            message: "Unable to open app. This application has no launcher activity.",
            error: "Null launch intent"
          };
        }
      }
      if (typeof window.AndroidInterface.launchApp === "function") {
        const launchRes = window.AndroidInterface.launchApp(packageName);
        console.log(`[Android App Launcher] AndroidInterface launchApp("${packageName}") result:`, launchRes);
        if (launchRes === true || launchRes === "true" || launchRes === "SUCCESS") {
          return {
            success: true,
            packageName,
            intentResult: "SUCCESS"
          };
        }
      }
    }

    if (window.TonygistsNative?.openApp) {
      const res = window.TonygistsNative.openApp(packageName);
      console.log(`[Android App Launcher] TonygistsNative openApp("${packageName}") result:`, res);
      if (res === true || res === "true") {
        return { success: true, packageName, intentResult: "SUCCESS" };
      }
    }

    if (window.Android?.launchPackage) {
      const res = window.Android.launchPackage(packageName);
      console.log(`[Android App Launcher] Android launchPackage("${packageName}") result:`, res);
      if (res) return { success: true, packageName, intentResult: "SUCCESS" };
    }
  } catch (nativeErr: any) {
    console.error(`[Android App Launcher] Launch Exception during native package launch:`, nativeErr);
    return {
      success: false,
      packageName,
      intentResult: "FAILED",
      message: `Failed to launch application: ${nativeErr?.message || String(nativeErr)}`,
      error: nativeErr?.stack || String(nativeErr)
    };
  }

  // 2. Android Browser / Intent Scheme Fallback (MUST NOT open blank pages)
  const isAndroidUA = /Android/i.test(navigator.userAgent);
  if (isAndroidUA) {
    try {
      const intentUrl = `intent://#Intent;package=${packageName};action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;end`;
      console.log(`[Android App Launcher] Launch intent URL via hidden iframe: ${intentUrl}`);

      const iframe = document.createElement("iframe");
      iframe.style.display = "none";
      iframe.src = intentUrl;
      document.body.appendChild(iframe);
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 2000);

      const customEvent = new CustomEvent("tonygists_launch_app", {
        detail: { appId: app.id, name: app.name, icon: app.icon || app.iconUrl || app.screenshots?.[0] || "" }
      });
      window.dispatchEvent(customEvent);

      return {
        success: true,
        packageName,
        intentResult: "SUCCESS",
        message: `Intent scheme dispatched for ${packageName}`
      };
    } catch (intentErr: any) {
      console.error(`[Android App Launcher] Launch Exception on intent scheme execution:`, intentErr);
    }
  }

  // 3. Simulated Device Environment Fallback for Web/PWA
  console.log(`[Android App Launcher] Launching simulated device runner for package: ${packageName}`);
  const customEvent = new CustomEvent("tonygists_launch_app", {
    detail: { appId: app.id, name: app.name, icon: app.icon || app.iconUrl || app.screenshots?.[0] || "" }
  });
  window.dispatchEvent(customEvent);

  return {
    success: true,
    packageName,
    intentResult: "SIMULATED_SANDBOX",
    message: `App launched in simulated device environment for package ${packageName}.`
  };
}
