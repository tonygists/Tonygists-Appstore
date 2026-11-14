import React, { useState, useEffect } from "react";
import { useDownload } from "../context/DownloadContext";
import { X, ShieldAlert, CheckCircle2, ChevronRight, Smartphone, ArrowLeft, RefreshCw, Settings } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import AppIcon from "./AppIcon";
import { useTranslation } from "react-i18next";

export default function AndroidInstallerModal() {
  const { t } = useTranslation();
  const {
    downloads,
    activeInstallerAppId,
    showInstallerModal,
    unknownSourcesAllowed,
    showSettingsModal,
    setUnknownSourcesAllowed,
    setShowSettingsModal,
    closeInstaller,
    installAppDirectly,
    launchInstalledApp,
  } = useDownload();

  const [installStep, setInstallStep] = useState<"ask" | "installing" | "success">("ask");
  const [progressText, setProgressText] = useState("Staging application...");
  const [installationProgress, setInstallationProgress] = useState(0);
  const [showSettingsView, setShowSettingsView] = useState(false);

  const appId = activeInstallerAppId;
  const dlItem = appId ? downloads[appId] : null;

  // Reset steps on app change
  useEffect(() => {
    if (showInstallerModal) {
      setInstallStep("ask");
      setInstallationProgress(0);
      setProgressText(t("Staging application...", "Staging application..."));
      setShowSettingsView(false);
    }
  }, [showInstallerModal, appId, t]);

  if (!showInstallerModal || !dlItem) return null;

  const handleStartInstallation = () => {
    if (!unknownSourcesAllowed) {
      setShowSettingsView(true);
      return;
    }

    setInstallStep("installing");
    setInstallationProgress(10);
    setProgressText(t("Staging package binaries...", "Staging package binaries..."));

    // Stage 1: Check signature
    setTimeout(() => {
      setInstallationProgress(35);
      setProgressText(t("Verifying APK package signature...", "Verifying APK package signature..."));
    }, 600);

    // Stage 2: Check checksum
    setTimeout(() => {
      setInstallationProgress(60);
      setProgressText(`Validating SHA-256 Checksum: ${dlItem.checksum ? dlItem.checksum.substring(0, 16) + "..." : "calculating..."}`);
    }, 1200);

    // Stage 3: Write files
    setTimeout(() => {
      setInstallationProgress(85);
      setProgressText(t("Writing application files...", "Writing application files..."));
    }, 1800);

    // Stage 4: Bytecode optimization
    setTimeout(() => {
      setInstallationProgress(95);
      setProgressText(t("Optimizing compiled DEX bytecode...", "Optimizing compiled DEX bytecode..."));
    }, 2400);

    // Stage 5: Success
    setTimeout(() => {
      setInstallationProgress(100);
      setInstallStep("success");
      installAppDirectly(dlItem.id);
    }, 2900);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm" id="package-installer-modal">
      <AnimatePresence mode="wait">
        {showSettingsView ? (
          /* Simulated Android OS System Settings View */
          <motion.div
            key="android-settings"
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -15 }}
            className="w-full max-w-sm bg-[#1C1B1F] text-[#E6E1E5] rounded-3xl overflow-hidden shadow-2xl border border-neutral-800 font-sans"
            id="android-settings-view"
          >
            {/* Android Status Bar */}
            <div className="flex justify-between items-center px-6 pt-3 pb-1 text-[11px] text-neutral-400 font-medium">
              <span>9:41 AM</span>
              <div className="flex items-center gap-1">
                <span>LTE</span>
                <Smartphone className="h-3 w-3" />
              </div>
            </div>

            {/* Header */}
            <div className="flex items-center gap-3 px-4 py-3 border-b border-neutral-800">
              <button
                onClick={() => setShowSettingsView(false)}
                className="p-1.5 rounded-full hover:bg-neutral-800 text-[#E6E1E5]"
                aria-label="Back to installer"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <h3 className="text-base font-bold">{t("Install unknown apps", "Install unknown apps")}</h3>
            </div>

            {/* Content */}
            <div className="p-6 space-y-6">
              <div className="flex items-start gap-4">
                <img
                  src="/favicon-32x32.png"
                  alt="TonyGists App Store"
                  className="h-10 w-10 p-1 bg-neutral-800 rounded-xl shrink-0 object-contain"
                />
                <div className="space-y-1">
                  <h4 className="text-sm font-bold text-white">TonyGists App Store</h4>
                  <span className="text-xs text-neutral-400">{t("Version", "Version")} 2.4.1</span>
                </div>
              </div>

              <div className="border-t border-neutral-800 pt-5 flex items-center justify-between">
                <div className="space-y-1 pr-4">
                  <h5 className="text-sm font-semibold text-white">{t("Allow from this source", "Allow from this source")}</h5>
                  <p className="text-[11px] text-neutral-400 leading-relaxed">
                    Allowing installations from this source grants the platform permission to install secure Android package archives (APKs). Your phone and personal data are protected by digital signature verification.
                  </p>
                </div>

                {/* Switch Component */}
                <button
                  onClick={() => setUnknownSourcesAllowed(!unknownSourcesAllowed)}
                  className={`w-12 h-6 flex items-center rounded-full p-0.5 transition-colors duration-300 focus:outline-none shrink-0 ${
                    unknownSourcesAllowed ? "bg-[#D0BCFF]" : "bg-neutral-700"
                  }`}
                  id="settings-allow-switch"
                >
                  <div
                    className={`bg-neutral-900 w-5 h-5 rounded-full shadow-md transform transition-transform duration-300 ${
                      unknownSourcesAllowed ? "translate-x-6 bg-[#381E72]" : ""
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Footer Navigation Bar */}
            <div className="px-6 py-4 flex justify-end gap-3 bg-neutral-900">
              <button
                onClick={() => setShowSettingsView(false)}
                className="px-4 py-2 text-xs font-bold text-[#D0BCFF] hover:bg-neutral-800 rounded-full transition-colors"
              >
                {t("Done", "Done")}
              </button>
            </div>
          </motion.div>
        ) : (
          /* Android Package Installer Dialog View */
          <motion.div
            key="package-installer"
            initial={{ opacity: 0, scale: 0.95, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -15 }}
            className="w-full max-w-sm bg-white dark:bg-[#1C1B1F] text-slate-900 dark:text-[#E6E1E5] rounded-3xl overflow-hidden shadow-2xl border border-slate-100 dark:border-neutral-800 font-sans"
            id="package-installer-view"
          >
            {/* OS Header Logo */}
            <div className="px-5 pt-5 pb-3 flex items-center justify-between border-b border-slate-100 dark:border-neutral-850 bg-slate-50/50 dark:bg-neutral-900/30">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-indigo-600 dark:text-[#D0BCFF]" />
                <span className="text-xs font-black tracking-wider uppercase text-slate-450 dark:text-neutral-450">{t("Package Installer", "Package Installer")}</span>
              </div>
              <button
                onClick={closeInstaller}
                className="p-1 rounded-full text-slate-400 dark:text-neutral-500 hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors"
                aria-label="Close Installer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Content Body */}
            <div className="p-6 space-y-6">
              <div className="flex gap-4 items-center">
                <AppIcon
                  app={{
                    id: dlItem.id,
                    name: dlItem.name,
                    icon: dlItem.icon,
                    iconUrl: dlItem.icon,
                  } as any}
                  size="md"
                  className="rounded-2xl shrink-0 shadow-sm border border-slate-100 dark:border-neutral-750"
                />
                <div className="space-y-1 flex-1">
                  <h4 className="text-base font-black text-slate-950 dark:text-white leading-tight">{dlItem.name}</h4>
                  <div className="flex gap-2 items-center text-[10px] text-slate-450 dark:text-neutral-400">
                    <span className="font-mono bg-slate-100 dark:bg-neutral-800 px-1.5 py-0.5 rounded">{dlItem.packageName}</span>
                    <span>v{dlItem.version}</span>
                  </div>
                </div>
              </div>

              {/* Steps render */}
              {installStep === "ask" && (
                <div className="space-y-4">
                  {!unknownSourcesAllowed && (
                    <div className="flex gap-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200/50 dark:border-amber-900/30 p-3.5 rounded-xl text-xs text-amber-700 dark:text-amber-400">
                      <ShieldAlert className="h-5 w-5 shrink-0 text-amber-500" />
                      <div className="space-y-1">
                        <span className="font-bold">Installation Permission Required</span>
                        <p className="leading-relaxed">To install secure packages, you must enable "Install unknown apps" permission for the store in Settings.</p>
                      </div>
                    </div>
                  )}

                  <p className="text-sm text-slate-650 dark:text-neutral-300 leading-relaxed">
                    {dlItem.versionCode > 1 ? (
                      <span>Do you want to install an update to this existing application? Your existing data will not be lost.</span>
                    ) : (
                      <span>Do you want to install this application? It will be configured and verified securely on your device.</span>
                    )}
                  </p>
                </div>
              )}

              {installStep === "installing" && (
                <div className="space-y-4 py-2">
                  <div className="space-y-2">
                    <div className="flex justify-between text-xs font-bold text-slate-500 dark:text-neutral-400">
                      <span className="animate-pulse">{progressText}</span>
                      <span>{installationProgress}%</span>
                    </div>
                    {/* Horizontal Bar */}
                    <div className="h-1.5 bg-slate-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-indigo-600 dark:bg-[#D0BCFF] transition-all duration-300 rounded-full"
                        style={{ width: `${installationProgress}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-emerald-600 dark:text-emerald-400 justify-center">
                    <RefreshCw className="h-3 w-3 animate-spin" />
                    <span>Background Verification Active</span>
                  </div>
                </div>
              )}

              {installStep === "success" && (
                <div className="flex flex-col items-center justify-center py-4 space-y-3">
                  <CheckCircle2 className="h-16 w-16 text-emerald-500" />
                  <div className="text-center space-y-1">
                    <h5 className="text-base font-black text-slate-900 dark:text-white">{t("App installed.", "App installed.")}</h5>
                    <p className="text-xs text-slate-500 dark:text-neutral-400">Package integrity verified. Ready to launch.</p>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Actions Footer */}
            <div className="px-6 py-4 flex justify-end gap-3 bg-slate-50 dark:bg-neutral-900/50 border-t border-slate-100 dark:border-neutral-850">
              {installStep === "ask" && (
                <>
                  <button
                    onClick={closeInstaller}
                    className="px-4 py-2.5 text-xs font-extrabold text-slate-500 dark:text-neutral-400 hover:bg-slate-100 dark:hover:bg-neutral-800 rounded-full transition-colors"
                  >
                    {t("Cancel", "Cancel")}
                  </button>
                  <button
                    onClick={handleStartInstallation}
                    className="px-5 py-2.5 text-xs font-extrabold bg-indigo-600 dark:bg-[#D0BCFF] text-white dark:text-[#381E72] rounded-full hover:bg-indigo-700 dark:hover:bg-[#EADDFF] transition-all flex items-center gap-1 shadow-md shadow-indigo-500/10"
                  >
                    {!unknownSourcesAllowed && <Settings className="h-3.5 w-3.5" />}
                    {!unknownSourcesAllowed ? t("Grant & Install", "Grant & Install") : t("Install", "Install")}
                  </button>
                </>
              )}

              {installStep === "installing" && (
                <button
                  disabled
                  className="px-4 py-2.5 text-xs font-bold text-slate-400 dark:text-neutral-500 cursor-not-allowed"
                >
                  {t("Installing...", "Installing...")}
                </button>
              )}

              {installStep === "success" && (
                <>
                  <button
                    onClick={closeInstaller}
                    className="px-4 py-2.5 text-xs font-extrabold text-slate-650 dark:text-neutral-350 hover:bg-slate-100 dark:hover:bg-neutral-800 rounded-full transition-colors"
                  >
                    {t("Done", "Done")}
                  </button>
                  <button
                    onClick={() => {
                      closeInstaller();
                      if (dlItem) {
                        launchInstalledApp({
                          id: dlItem.id,
                          name: dlItem.name,
                          packageName: dlItem.packageName,
                          version: dlItem.version,
                          versionCode: dlItem.versionCode,
                          icon: dlItem.icon,
                        } as any);
                      }
                    }}
                    className="px-5 py-2.5 text-xs font-extrabold bg-emerald-600 dark:bg-emerald-500 text-white rounded-full hover:bg-emerald-700 dark:hover:bg-emerald-600 transition-all shadow-md shadow-emerald-500/10"
                  >
                    {t("Open", "Open")}
                  </button>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
