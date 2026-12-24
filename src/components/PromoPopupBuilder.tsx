import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Globe,
  Mail,
  Monitor,
  Phone,
  RotateCcw,
  Smartphone,
  Upload,
  X,
  Sliders,
  Code2,
  Palette,
  Type,
  Link2,
  Settings2,
} from "lucide-react";
import {
  DEFAULT_PROMO_POPUP_CONFIG,
  PromoDestinationType,
  PromoPopupConfig,
  buildDestinationHref,
  generateEmbeddablePromoScript,
  generatePromoPopupRawJs,
  generateStandalonePromoHtml,
  sanitizeCssColor,
  sanitizeImageSrc,
} from "../lib/promoPopupGenerator";

interface PromoPopupBuilderProps {
  onBack: () => void;
  embedded?: boolean;
}

type EditorTab = "content" | "design" | "destination" | "behavior";
type CodeTab = "snippet" | "html";
type InstallPlatform = "wordpress" | "blogger" | "shopify" | "html";

function readImageFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.readAsDataURL(file);
  });
}

function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function PromoPopupBuilder({ onBack, embedded = false }: PromoPopupBuilderProps) {
  const [config, setConfig] = useState<PromoPopupConfig>(() => ({ ...DEFAULT_PROMO_POPUP_CONFIG }));
  const [editorTab, setEditorTab] = useState<EditorTab>("content");
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [codeTab, setCodeTab] = useState<CodeTab>("snippet");
  const [installPlatform, setInstallPlatform] = useState<InstallPlatform>("wordpress");
  const [isLiveModalOpen, setIsLiveModalOpen] = useState(false);
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [bannerImgFailed, setBannerImgFailed] = useState(false);
  const [logoImgFailed, setLogoImgFailed] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://appstore.tonygists.name.ng";

  const showToast = (message: string) => {
    setToastMsg(message);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === message ? null : curr));
    }, 3000);
  };

  const updateField = <K extends keyof PromoPopupConfig>(key: K, value: PromoPopupConfig[K]) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
    if (key === "bannerImageUrl") setBannerImgFailed(false);
    if (key === "logoUrl") setLogoImgFailed(false);
  };

  const embedSnippet = useMemo(() => generateEmbeddablePromoScript(config, origin), [config, origin]);
  const rawScript = useMemo(() => generatePromoPopupRawJs(config, origin), [config, origin]);
  const standaloneHtml = useMemo(() => generateStandalonePromoHtml(config, origin), [config, origin]);
  const resolvedHref = useMemo(() => buildDestinationHref(config), [config]);

  const safeBannerSrc = sanitizeImageSrc(config.bannerImageUrl);
  const safeLogoSrc = sanitizeImageSrc(config.logoUrl);

  // Full-screen live test modal lifecycle (scroll lock, Escape key, smooth transition)
  const openRealModal = () => {
    setIsLiveModalOpen(true);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => setIsModalVisible(true));
    });
  };

  const closeRealModal = (persistDismiss = false) => {
    setIsModalVisible(false);
    if (persistDismiss && config.showOncePerVisitor) {
      try {
        window.localStorage.setItem(config.storageKey, "1");
      } catch {}
    }
    window.setTimeout(() => setIsLiveModalOpen(false), 260);
  };

  useEffect(() => {
    if (!isLiveModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && config.closeOnEscape) {
        closeRealModal(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isLiveModalOpen, config.closeOnEscape]);

  const handleCopy = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast(`${label} copied to clipboard.`);
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 2200);
    } catch {
      showToast("Copy failed. Please select the code and copy manually.");
    }
  };

  const handleImageUpload = async (
    event: React.ChangeEvent<HTMLInputElement>,
    field: "logoUrl" | "bannerImageUrl"
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("Please choose a PNG, JPG, WebP, or GIF image.");
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      showToast("Image must be 3 MB or smaller for embedded snippets.");
      return;
    }
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      updateField(field, dataUrl);
      showToast(field === "logoUrl" ? "Logo uploaded into preview." : "Promotional banner uploaded into preview.");
    } catch {
      showToast("Could not read selected image.");
    }
    event.target.value = "";
  };

  const handleResetDemoMemory = () => {
    try {
      window.localStorage.removeItem(config.storageKey);
    } catch {}
    showToast("Dismissed memory cleared. Popup will show again on next visit.");
  };

  const renderPopupCard = (isOverlay: boolean) => {
    const radius = Math.max(0, Math.min(40, Number(config.borderRadius) || 20));
    const widthStyle = isOverlay ? Math.max(300, Math.min(960, Number(config.maxWidthPx) || 540)) : undefined;
    const maxHeightStyle = `${Math.max(50, Math.min(98, Number(config.maxHeightVh) || 90))}vh`;

    return (
      <div
        role={isOverlay ? "dialog" : undefined}
        aria-modal={isOverlay ? "true" : undefined}
        aria-label={config.headline || config.businessName}
        className={`relative w-full overflow-y-auto transition-transform duration-300 ${
          isOverlay
            ? isModalVisible
              ? "translate-y-0 scale-100"
              : "translate-y-3 scale-95"
            : ""
        }`}
        style={{
          maxWidth: isOverlay ? `${widthStyle}px` : previewDevice === "mobile" ? "340px" : "480px",
          maxHeight: isOverlay ? maxHeightStyle : undefined,
          backgroundColor: sanitizeCssColor(config.popupBgColor, "#ffffff"),
          color: sanitizeCssColor(config.textColor, "#0f172a"),
          borderRadius: `${radius}px`,
          boxShadow: "0 28px 70px -15px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.12)",
        }}
      >
        <button
          type="button"
          onClick={() => (isOverlay ? closeRealModal(true) : showToast("Close button tested! Click 'Test Full-Screen Popup' to try live dismissal."))}
          aria-label="Close promotional popup"
          className="absolute top-3 right-3 z-10 h-10 w-10 rounded-full bg-slate-900/80 hover:bg-slate-950 text-white flex items-center justify-center shadow-lg transition-transform hover:scale-105 cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>

        {safeBannerSrc && !bannerImgFailed ? (
          <div
            className="w-full aspect-video overflow-hidden bg-gradient-to-br from-[#1e103c] via-[#4c1d95] to-[#312e81]"
            style={{
              borderTopLeftRadius: `${radius}px`,
              borderTopRightRadius: `${radius}px`,
            }}
          >
            <img
              src={safeBannerSrc}
              alt={config.headline || config.businessName}
              referrerPolicy="no-referrer"
              onError={() => setBannerImgFailed(true)}
              className="w-full h-full object-cover block"
            />
          </div>
        ) : config.bannerImageUrl ? (
          <div
            className="w-full aspect-video bg-gradient-to-br from-[#1e103c] via-[#4c1d95] to-[#312e81] flex flex-col items-center justify-center text-white/85 px-6 text-center gap-1"
            style={{
              borderTopLeftRadius: `${radius}px`,
              borderTopRightRadius: `${radius}px`,
            }}
          >
            <Sliders className="h-6 w-6 text-amber-300" />
            <span className="text-xs font-semibold">Banner preview unavailable — check image URL or upload a file</span>
          </div>
        ) : null}

        <div className="px-5 py-6 sm:px-7 sm:py-7 text-center space-y-3">
          <div className="inline-flex items-center justify-center gap-2.5">
            {safeLogoSrc && !logoImgFailed ? (
              <img
                src={safeLogoSrc}
                alt={config.businessName}
                referrerPolicy="no-referrer"
                onError={() => setLogoImgFailed(true)}
                className="h-8 w-8 rounded-lg object-cover shrink-0"
              />
            ) : (
              <span
                className="h-8 w-8 rounded-lg text-sm font-extrabold flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: sanitizeCssColor(config.buttonBgColor, "#5b21b6"),
                  color: sanitizeCssColor(config.buttonTextColor, "#ffffff"),
                }}
              >
                {(config.businessName || "P").charAt(0).toUpperCase()}
              </span>
            )}
            <span
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: sanitizeCssColor(config.mutedTextColor, "#475569") }}
            >
              {config.businessName || "Your Business Name"}
            </span>
          </div>

          <h2
            className="font-extrabold tracking-tight leading-tight text-balance"
            style={{
              fontSize: previewDevice === "mobile" && !isOverlay ? "21px" : "clamp(22px, 3vw, 27px)",
              color: sanitizeCssColor(config.textColor, "#0f172a"),
            }}
          >
            {config.headline || "Special Offer"}
          </h2>

          {config.description && (
            <p
              className="text-sm leading-relaxed max-w-md mx-auto"
              style={{ color: sanitizeCssColor(config.mutedTextColor, "#475569") }}
            >
              {config.description}
            </p>
          )}

          <div className="pt-2">
            <a
              href={resolvedHref}
              target={config.destinationType === "WEBSITE" && config.openInNewTab ? "_blank" : undefined}
              rel={config.destinationType === "WEBSITE" && config.openInNewTab ? "noopener noreferrer" : undefined}
              onClick={() => {
                if (isOverlay) closeRealModal(true);
              }}
              className="inline-flex items-center justify-center gap-2 min-h-[48px] w-full max-w-[320px] px-7 py-3 rounded-xl text-sm font-bold shadow-md transition-transform hover:-translate-y-0.5 cursor-pointer"
              style={{
                backgroundColor: sanitizeCssColor(config.buttonBgColor, "#5b21b6"),
                color: sanitizeCssColor(config.buttonTextColor, "#ffffff"),
              }}
            >
              {config.destinationType === "EMAIL" && <Mail className="h-4 w-4 shrink-0" />}
              {config.destinationType === "PHONE" && <Phone className="h-4 w-4 shrink-0" />}
              {config.destinationType === "WEBSITE" && <Globe className="h-4 w-4 shrink-0" />}
              <span className="truncate">{config.buttonText || "Learn More"}</span>
            </a>
          </div>
        </div>
      </div>
    );
  };

  const installSteps: Record<InstallPlatform, { title: string; steps: string[] }> = {
    wordpress: {
      title: "Install on WordPress",
      steps: [
        "Copy the Embeddable JS Snippet below (or download promo-popup.js).",
        "In WordPress Admin, open Plugins → Add New and install a free header/footer snippet plugin (such as WPCode or Insert Headers and Footers).",
        "Go to Code Snippets → Header & Footer and paste the snippet inside the Footer box.",
        "Save Changes. Your promotional popup will appear on your website after your configured display delay.",
      ],
    },
    blogger: {
      title: "Install on Blogger",
      steps: [
        "Copy the Embeddable JS Snippet below.",
        "In your Blogger dashboard, open Layout → Add a Gadget → HTML/JavaScript.",
        "Leave the title blank, paste the snippet into the Content box, and click Save.",
        "Alternatively, open Theme → Edit HTML and paste it right before the closing </body> tag.",
      ],
    },
    shopify: {
      title: "Install on Shopify",
      steps: [
        "Copy the Embeddable JS Snippet below.",
        "In Shopify Admin, navigate to Online Store → Themes → Edit code.",
        "Open layout/theme.liquid from the left file list.",
        "Paste the snippet just above the closing </body> tag and click Save.",
      ],
    },
    html: {
      title: "Install on Any HTML Website",
      steps: [
        "To test immediately without editing your site, click 'Download HTML File' and double-click the downloaded file to open it in any browser.",
        "To add it to an existing website, paste the Embeddable JS Snippet just before the closing </body> tag of your page.",
        "To change the headline, banner image, colors, or destination later, simply edit the PROMO_CONFIG section at the top of the snippet.",
      ],
    },
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 py-2 animate-fade-in" id="promo-popup-builder-page">
      {/* Top Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          {!embedded && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-violet-700 dark:hover:text-violet-400 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Tonygists App Store
            </button>
          )}
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Promotional Popup Builder &amp; Live Preview
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Customize your banner, text, colors, delay, and Website / Email / Phone button — then copy or download clean HTML &amp; vanilla JavaScript.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={openRealModal}
            id="btn-test-real-popup"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-xs sm:text-sm font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            <Eye className="h-4 w-4" />
            Test Full-Screen Popup
          </button>
          <button
            type="button"
            onClick={() => {
              triggerFileDownload("promo-popup-demo.html", standaloneHtml, "text/html;charset=utf-8");
              showToast("Downloaded promo-popup-demo.html");
            }}
            id="btn-download-html"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-violet-400 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="h-4 w-4 text-violet-600 dark:text-violet-400" />
            Download HTML
          </button>
        </div>
      </div>

      {toastMsg && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs sm:text-sm font-semibold shadow-lg flex items-center justify-between gap-3"
        >
          <span>{toastMsg}</span>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            className="opacity-75 hover:opacity-100 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Main Split: Customizer + Live Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Zero-Code Visual Customizer */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="grid grid-cols-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-1.5 gap-1">
            {[
              { id: "content" as const, label: "Content", icon: Type },
              { id: "design" as const, label: "Design", icon: Palette },
              { id: "destination" as const, label: "Button", icon: Link2 },
              { id: "behavior" as const, label: "Behavior", icon: Settings2 },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = editorTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setEditorTab(tab.id)}
                  className={`min-h-[40px] flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? "bg-white dark:bg-slate-800 text-violet-700 dark:text-violet-300 shadow-sm"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            {editorTab === "content" && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Business Name</label>
                  <input
                    type="text"
                    value={config.businessName}
                    onChange={(e) => updateField("businessName", e.target.value)}
                    placeholder="e.g. Tonygists App Store"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Logo Image URL or Upload</label>
                    <label className="inline-flex items-center gap-1 text-xs font-bold text-violet-700 dark:text-violet-400 cursor-pointer hover:underline">
                      <Upload className="h-3.5 w-3.5" />
                      Upload
                      <input type="file" accept="image/*" onChange={(e) => handleImageUpload(e, "logoUrl")} className="hidden" />
                    </label>
                  </div>
                  <input
                    type="text"
                    value={config.logoUrl}
                    onChange={(e) => updateField("logoUrl", e.target.value)}
                    placeholder="https://example.com/logo.png (leave blank for letter badge)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Popup Headline</label>
                  <input
                    type="text"
                    value={config.headline}
                    onChange={(e) => updateField("headline", e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Promotional Description</label>
                  <textarea
                    rows={3}
                    value={config.description}
                    onChange={(e) => updateField("description", e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white resize-y"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Promotional Banner Image</label>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => updateField("bannerImageUrl", DEFAULT_PROMO_POPUP_CONFIG.bannerImageUrl)}
                        className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                      >
                        Reset
                      </button>
                      <label className="inline-flex items-center gap-1 text-xs font-bold text-violet-700 dark:text-violet-400 cursor-pointer hover:underline">
                        <Upload className="h-3.5 w-3.5" />
                        Upload
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleImageUpload(e, "bannerImageUrl")}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={config.bannerImageUrl}
                    onChange={(e) => updateField("bannerImageUrl", e.target.value)}
                    placeholder="https://example.com/banner.jpg"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>
            )}

            {editorTab === "design" && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { key: "popupBgColor" as const, label: "Popup Background" },
                    { key: "textColor" as const, label: "Headline Color" },
                    { key: "mutedTextColor" as const, label: "Body Text Color" },
                    { key: "buttonBgColor" as const, label: "Button Background" },
                    { key: "buttonTextColor" as const, label: "Button Text Color" },
                  ].map((item) => (
                    <div key={item.key} className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">{item.label}</label>
                      <div className="flex items-center gap-2 border border-slate-200 dark:border-slate-700 rounded-xl px-2 py-1.5 bg-white dark:bg-slate-950">
                        <input
                          type="color"
                          value={sanitizeCssColor(config[item.key], "#ffffff").slice(0, 7)}
                          onChange={(e) => updateField(item.key, e.target.value)}
                          className="h-7 w-7 rounded border-0 bg-transparent cursor-pointer shrink-0"
                        />
                        <input
                          type="text"
                          value={config[item.key]}
                          onChange={(e) => updateField(item.key, e.target.value)}
                          className="w-full text-xs font-mono text-slate-800 dark:text-slate-200 bg-transparent focus:outline-none"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2 pt-2">
                  <div className="flex justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                    <span>Corner Border Radius</span>
                    <span className="tabular-nums text-violet-700 dark:text-violet-400">{config.borderRadius}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={36}
                    value={config.borderRadius}
                    onChange={(e) => updateField("borderRadius", Number(e.target.value))}
                    className="w-full accent-violet-700 cursor-pointer"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                    <span>Popup Width (Desktop)</span>
                    <span className="tabular-nums text-violet-700 dark:text-violet-400">{config.maxWidthPx}px</span>
                  </div>
                  <input
                    type="range"
                    min={360}
                    max={800}
                    step={10}
                    value={config.maxWidthPx}
                    onChange={(e) => updateField("maxWidthPx", Number(e.target.value))}
                    className="w-full accent-violet-700 cursor-pointer"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                    <span>Popup Max Height</span>
                    <span className="tabular-nums text-violet-700 dark:text-violet-400">{config.maxHeightVh}vh</span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={96}
                    step={2}
                    value={config.maxHeightVh}
                    onChange={(e) => updateField("maxHeightVh", Number(e.target.value))}
                    className="w-full accent-violet-700 cursor-pointer"
                  />
                </div>
              </div>
            )}

            {editorTab === "destination" && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Button Text</label>
                  <input
                    type="text"
                    value={config.buttonText}
                    onChange={(e) => updateField("buttonText", e.target.value)}
                    placeholder="e.g. Call Us Now"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Destination Type</label>
                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-slate-950 rounded-xl">
                    {([
                      { id: "WEBSITE", label: "Website", icon: Globe },
                      { id: "EMAIL", label: "Email", icon: Mail },
                      { id: "PHONE", label: "Phone", icon: Phone },
                    ] as { id: PromoDestinationType; label: string; icon: React.ComponentType<{ className?: string }> }[]).map((dest) => {
                      const Icon = dest.icon;
                      const active = config.destinationType === dest.id;
                      return (
                        <button
                          key={dest.id}
                          type="button"
                          onClick={() => {
                            updateField("destinationType", dest.id);
                            if (dest.id === "EMAIL" && !config.destinationValue.includes("@")) {
                              updateField("destinationValue", "tonygists@gmail.com");
                            } else if (dest.id === "PHONE" && !/\d{6,}/.test(config.destinationValue)) {
                              updateField("destinationValue", "+2347058016223");
                            } else if (dest.id === "WEBSITE" && !config.destinationValue.startsWith("http")) {
                              updateField("destinationValue", "https://appstore.tonygists.name.ng");
                            }
                          }}
                          className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                            active
                              ? "bg-white dark:bg-slate-800 text-violet-700 dark:text-violet-300 shadow-sm"
                              : "text-slate-600 dark:text-slate-400"
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{dest.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    {config.destinationType === "WEBSITE"
                      ? "Website URL"
                      : config.destinationType === "EMAIL"
                      ? "Email Address"
                      : "Telephone Number"}
                  </label>
                  <input
                    type="text"
                    value={config.destinationValue}
                    onChange={(e) => updateField("destinationValue", e.target.value)}
                    placeholder={
                      config.destinationType === "WEBSITE"
                        ? "https://yourwebsite.com/offer"
                        : config.destinationType === "EMAIL"
                        ? "sales@yourbusiness.com"
                        : "+2347058016223"
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-white"
                  />
                </div>

                {config.destinationType === "EMAIL" && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Pre-filled Email Subject (Optional)</label>
                    <input
                      type="text"
                      value={config.emailSubject}
                      onChange={(e) => updateField("emailSubject", e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                )}

                {config.destinationType === "WEBSITE" && (
                  <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Open website link in new tab</span>
                    <input
                      type="checkbox"
                      checked={config.openInNewTab}
                      onChange={(e) => updateField("openInNewTab", e.target.checked)}
                      className="h-4 w-4 accent-violet-700 rounded cursor-pointer"
                    />
                  </label>
                )}

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-[11px] font-bold text-slate-500">Generated Button Link</span>
                  <p className="text-xs font-mono text-violet-700 dark:text-violet-400 break-all">{resolvedHref}</p>
                </div>
              </div>
            )}

            {editorTab === "behavior" && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                    <span>Display Delay</span>
                    <span className="tabular-nums text-violet-700 dark:text-violet-400">
                      {config.delaySeconds === 0 ? "Immediate (0s)" : `${config.delaySeconds} second${config.delaySeconds === 1 ? "" : "s"}`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={30}
                    step={1}
                    value={config.delaySeconds}
                    onChange={(e) => updateField("delaySeconds", Number(e.target.value))}
                    className="w-full accent-violet-700 cursor-pointer"
                  />
                </div>

                <div className="space-y-3 pt-1">
                  <label className="flex items-start justify-between gap-3 cursor-pointer">
                    <div>
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">Show only once per visitor</span>
                      <span className="text-xs text-slate-500">Saves dismissal in localStorage so it does not repeat.</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={config.showOncePerVisitor}
                      onChange={(e) => updateField("showOncePerVisitor", e.target.checked)}
                      className="h-4 w-4 mt-0.5 accent-violet-700 rounded cursor-pointer shrink-0"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Close when clicking outside popup</span>
                    <input
                      type="checkbox"
                      checked={config.closeOnOverlayClick}
                      onChange={(e) => updateField("closeOnOverlayClick", e.target.checked)}
                      className="h-4 w-4 accent-violet-700 rounded cursor-pointer shrink-0"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Close when pressing Escape key</span>
                    <input
                      type="checkbox"
                      checked={config.closeOnEscape}
                      onChange={(e) => updateField("closeOnEscape", e.target.checked)}
                      className="h-4 w-4 accent-violet-700 rounded cursor-pointer shrink-0"
                    />
                  </label>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Campaign Storage Key</label>
                  <input
                    type="text"
                    value={config.storageKey}
                    onChange={(e) => updateField("storageKey", e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-white"
                  />
                  <p className="text-xs text-slate-500">
                    Rename this key (for example <code className="font-mono">tg_promo_v2</code>) whenever you launch a new offer.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleResetDemoMemory}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Clear &ldquo;Shown Once&rdquo; Memory
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Right: Live Preview Stage */}
        <section className="lg:col-span-7 space-y-5">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Live Popup Preview</span>
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setPreviewDevice("desktop")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                    previewDevice === "desktop"
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-400"
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                  Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice("mobile")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                    previewDevice === "mobile"
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-400"
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  Mobile
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-8 bg-slate-900/85 backdrop-blur-sm flex items-center justify-center min-h-[500px] overflow-x-auto">
              {renderPopupCard(false)}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Delay: {config.delaySeconds === 0 ? "Immediate" : `${config.delaySeconds}s`} · Show once: {config.showOncePerVisitor ? "On" : "Off"} · Close outside: {config.closeOnOverlayClick ? "On" : "Off"}
              </span>
              <div className="flex items-center gap-3">
                <a
                  href="/promo-popup-demo.html"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-violet-700 dark:text-violet-400 hover:underline"
                >
                  Open Standalone Demo
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Generated Code & Download */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Code2 className="h-5 w-5 text-violet-700 dark:text-violet-400" />
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">Complete Source Code</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
              <button
                type="button"
                onClick={() => setCodeTab("snippet")}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                  codeTab === "snippet"
                    ? "bg-white dark:bg-slate-800 text-violet-700 dark:text-violet-300 shadow-sm"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                Embeddable JS Snippet
              </button>
              <button
                type="button"
                onClick={() => setCodeTab("html")}
                className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                  codeTab === "html"
                    ? "bg-white dark:bg-slate-800 text-violet-700 dark:text-violet-300 shadow-sm"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                Standalone HTML File
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                handleCopy(
                  codeTab === "snippet" ? embedSnippet : standaloneHtml,
                  codeTab,
                  codeTab === "snippet" ? "Embed snippet" : "Standalone HTML"
                )
              }
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-2 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-xs font-bold cursor-pointer"
            >
              {copiedKey === codeTab ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey === codeTab ? "Copied" : "Copy Code"}
            </button>

            <button
              type="button"
              onClick={() => {
                if (codeTab === "snippet") {
                  triggerFileDownload("promo-popup.js", rawScript, "application/javascript;charset=utf-8");
                  showToast("Downloaded promo-popup.js");
                } else {
                  triggerFileDownload("promo-popup-demo.html", standaloneHtml, "text/html;charset=utf-8");
                  showToast("Downloaded promo-popup-demo.html");
                }
              }}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-violet-400 text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              {codeTab === "snippet" ? "Download .js" : "Download .html"}
            </button>
          </div>
        </div>

        <pre className="m-0 p-5 bg-slate-950 text-slate-100 text-xs leading-relaxed overflow-x-auto max-h-[420px] font-mono">
          <code>{codeTab === "snippet" ? embedSnippet : standaloneHtml}</code>
        </pre>
      </section>

      {/* Platform Installation Guide */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">How to Install on Your Website</h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Works on WordPress, Blogger, Shopify, and standard HTML pages with no paid plugins or external libraries.
            </p>
          </div>
          <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-xl self-start">
            {(["wordpress", "blogger", "shopify", "html"] as InstallPlatform[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setInstallPlatform(p)}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold capitalize transition-colors cursor-pointer ${
                  installPlatform === p
                    ? "bg-white dark:bg-slate-800 text-violet-700 dark:text-violet-300 shadow-sm"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                {p === "html" ? "HTML Site" : p}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{installSteps[installPlatform].title}</h3>
          <ol className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5 leading-relaxed">
            {installSteps[installPlatform].steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </div>
      </section>

      {/* Real Full-Screen Overlay Test Modal */}
      {isLiveModalOpen && (
        <div
          id="promo-popup-live-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget && config.closeOnOverlayClick) {
              closeRealModal(false);
            }
          }}
          className={`fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#0f0a1e]/75 backdrop-blur-sm transition-opacity duration-300 ${
            isModalVisible ? "opacity-100" : "opacity-0"
          }`}
        >
          {renderPopupCard(true)}
        </div>
      )}
    </div>
  );
}
