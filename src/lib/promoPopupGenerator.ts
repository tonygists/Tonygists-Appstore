export type PromoDestinationType = "WEBSITE" | "EMAIL" | "PHONE";

export interface PromoPopupConfig {
  businessName: string;
  logoUrl: string;
  headline: string;
  description: string;
  bannerImageUrl: string;
  buttonText: string;
  buttonBgColor: string;
  buttonTextColor: string;
  popupBgColor: string;
  textColor: string;
  mutedTextColor: string;
  borderRadius: number;
  delaySeconds: number;
  maxWidthPx: number;
  maxHeightVh: number;
  destinationType: PromoDestinationType;
  destinationValue: string;
  emailSubject: string;
  openInNewTab: boolean;
  showOncePerVisitor: boolean;
  closeOnOverlayClick: boolean;
  closeOnEscape: boolean;
  storageKey: string;
}

export const DEFAULT_PROMO_POPUP_CONFIG: PromoPopupConfig = {
  businessName: "Tonygists App Store",
  logoUrl: "/android-chrome-512x512.png",
  headline: "Unlock Smarter Android Apps for Work & Play",
  description:
    "Discover curated productivity tools, business utilities, and exclusive digital releases — ready for fast, direct Android APK download.",
  bannerImageUrl: "/assets/promo-popup-banner.jpg",
  buttonText: "Explore Featured Apps",
  buttonBgColor: "#5b21b6",
  buttonTextColor: "#ffffff",
  popupBgColor: "#ffffff",
  textColor: "#0f172a",
  mutedTextColor: "#475569",
  borderRadius: 20,
  delaySeconds: 2,
  maxWidthPx: 540,
  maxHeightVh: 90,
  destinationType: "WEBSITE",
  destinationValue: "https://appstore.tonygists.name.ng",
  emailSubject: "Inquiry from Promotional Popup",
  openInNewTab: true,
  showOncePerVisitor: true,
  closeOnOverlayClick: true,
  closeOnEscape: true,
  storageKey: "tg_promo_popup_dismissed_v1",
};

/**
 * Safely normalizes URL / email / phone destination values and blocks unsafe protocols.
 */
export function buildDestinationHref(config: Pick<PromoPopupConfig, "destinationType" | "destinationValue" | "emailSubject">): string {
  const raw = String(config.destinationValue || "").trim();
  if (!raw) return "#";

  if (config.destinationType === "EMAIL") {
    const cleanEmail = raw.replace(/^mailto:/i, "").trim();
    if (!cleanEmail || /[<>"'\s]/.test(cleanEmail)) return "#";
    const subject = String(config.emailSubject || "").trim();
    return subject ? `mailto:${cleanEmail}?subject=${encodeURIComponent(subject)}` : `mailto:${cleanEmail}`;
  }

  if (config.destinationType === "PHONE") {
    const cleanPhone = raw.replace(/^tel:/i, "").replace(/[^+\d()\-\s]/g, "").trim();
    return cleanPhone ? `tel:${cleanPhone.replace(/\s+/g, "")}` : "#";
  }

  // WEBSITE
  const lower = raw.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("data:") || lower.startsWith("vbscript:")) {
    return "#";
  }
  if (/^https?:\/\//i.test(raw) || raw.startsWith("/")) {
    return raw;
  }
  return `https://${raw}`;
}

export function sanitizeCssColor(value: string, fallback: string): string {
  const trimmed = String(value || "").trim();
  if (/^#[0-9a-f]{3,8}$/i.test(trimmed)) return trimmed;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(0|1|0?\.\d+))?\s*\)$/i.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

export function sanitizeImageSrc(value: string): string {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("vbscript:")) return "";
  if (
    lower.startsWith("https://") ||
    lower.startsWith("http://") ||
    lower.startsWith("/") ||
    lower.startsWith("data:image/")
  ) {
    return trimmed;
  }
  return "";
}

function clampNumber(val: number, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function resolveAbsoluteAssetUrl(raw: string, baseOrigin?: string): string {
  const cleaned = sanitizeImageSrc(raw);
  if (!cleaned) return "";
  if (!baseOrigin || !cleaned.startsWith("/")) return cleaned;
  return `${baseOrigin.replace(/\/+$/, "")}${cleaned}`;
}

/**
 * Generates the embeddable, zero-dependency vanilla JS script content (without outer <script> tags).
 * Includes a clearly commented configuration block at the top for non-programmers.
 */
export function generatePromoPopupRawJs(config: PromoPopupConfig, baseOrigin?: string): string {
  const safeCfg = {
    businessName: String(config.businessName || "").trim() || "Your Business Name",
    logoUrl: resolveAbsoluteAssetUrl(config.logoUrl, baseOrigin),
    headline: String(config.headline || "").trim() || "Special Offer",
    description: String(config.description || "").trim(),
    bannerImageUrl: resolveAbsoluteAssetUrl(config.bannerImageUrl, baseOrigin),
    buttonText: String(config.buttonText || "").trim() || "Learn More",
    buttonBgColor: sanitizeCssColor(config.buttonBgColor, "#5b21b6"),
    buttonTextColor: sanitizeCssColor(config.buttonTextColor, "#ffffff"),
    popupBgColor: sanitizeCssColor(config.popupBgColor, "#ffffff"),
    textColor: sanitizeCssColor(config.textColor, "#0f172a"),
    mutedTextColor: sanitizeCssColor(config.mutedTextColor, "#475569"),
    borderRadius: Math.round(clampNumber(config.borderRadius, 0, 40, 20)),
    delaySeconds: clampNumber(config.delaySeconds, 0, 120, 2),
    maxWidthPx: Math.round(clampNumber(config.maxWidthPx, 300, 960, 540)),
    maxHeightVh: Math.round(clampNumber(config.maxHeightVh, 50, 98, 90)),
    destinationType: (["WEBSITE", "EMAIL", "PHONE"].includes(config.destinationType)
      ? config.destinationType
      : "WEBSITE") as PromoDestinationType,
    destinationValue: String(config.destinationValue || "").trim(),
    emailSubject: String(config.emailSubject || "").trim(),
    openInNewTab: Boolean(config.openInNewTab),
    showOncePerVisitor: Boolean(config.showOncePerVisitor),
    closeOnOverlayClick: Boolean(config.closeOnOverlayClick),
    closeOnEscape: Boolean(config.closeOnEscape),
    storageKey: String(config.storageKey || "tg_promo_popup_dismissed_v1").replace(/[^a-zA-Z0-9_-]/g, "_"),
  };

  const jsonLine = (v: unknown) => JSON.stringify(v);

  return `/* ==========================================================================
   RESPONSIVE PROMOTIONAL POPUP — EASY CONFIGURATION
   Works on WordPress, Blogger, Shopify, and ordinary HTML websites.
   No frameworks or paid libraries required.
   ========================================================================== */
(function () {
  var PROMO_CONFIG = {
    // 1. Business name & optional logo image URL (leave "" to show initial letter badge)
    businessName: ${jsonLine(safeCfg.businessName)},
    logoUrl: ${jsonLine(safeCfg.logoUrl)},

    // 2. Popup headline & promotional description
    headline: ${jsonLine(safeCfg.headline)},
    description: ${jsonLine(safeCfg.description)},

    // 3. Promotional banner image URL (leave "" to hide banner area)
    bannerImageUrl: ${jsonLine(safeCfg.bannerImageUrl)},

    // 4. Call-to-action button text & colours
    buttonText: ${jsonLine(safeCfg.buttonText)},
    buttonBgColor: ${jsonLine(safeCfg.buttonBgColor)},
    buttonTextColor: ${jsonLine(safeCfg.buttonTextColor)},

    // 5. Popup appearance & dimensions
    popupBgColor: ${jsonLine(safeCfg.popupBgColor)},
    textColor: ${jsonLine(safeCfg.textColor)},
    mutedTextColor: ${jsonLine(safeCfg.mutedTextColor)},
    borderRadius: ${safeCfg.borderRadius}, // pixels
    maxWidthPx: ${safeCfg.maxWidthPx},     // desktop max width in pixels
    maxHeightVh: ${safeCfg.maxHeightVh},   // max height as % of viewport height

    // 6. Display timing (0 = show immediately, 2 = wait 2 seconds)
    delaySeconds: ${safeCfg.delaySeconds},

    // 7. Button Destination — change destinationType to: "WEBSITE", "EMAIL", or "PHONE"
    destinationType: ${jsonLine(safeCfg.destinationType)},
    destinationValue: ${jsonLine(safeCfg.destinationValue)}, // URL, email address, or phone number
    emailSubject: ${jsonLine(safeCfg.emailSubject)},         // Used only when destinationType is "EMAIL"
    openInNewTab: ${safeCfg.openInNewTab},                   // Used only when destinationType is "WEBSITE"

    // 8. Popup Behaviour
    showOncePerVisitor: ${safeCfg.showOncePerVisitor},   // Uses localStorage to avoid repeating after close
    closeOnOverlayClick: ${safeCfg.closeOnOverlayClick}, // Close when clicking outside the popup
    closeOnEscape: ${safeCfg.closeOnEscape},             // Close when pressing the Escape key
    storageKey: ${jsonLine(safeCfg.storageKey)}          // Change this name to show a new campaign again
  };

  /* -------------------- END OF CONFIGURATION -------------------- */

  var STYLE_ID = "tg-pp-styles";
  var OVERLAY_ID = "tg-pp-overlay";

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, val) {
    try { window.localStorage.setItem(key, val); } catch (e) {}
  }
  function storageRemove(key) {
    try { window.localStorage.removeItem(key); } catch (e) {}
  }

  function sanitizeUrl(url) {
    var val = String(url || "").trim();
    if (!val) return "";
    var low = val.toLowerCase();
    if (low.indexOf("javascript:") === 0 || low.indexOf("vbscript:") === 0) return "";
    if (low.indexOf("https://") === 0 || low.indexOf("http://") === 0 || val.charAt(0) === "/" || low.indexOf("data:image/") === 0) {
      return val;
    }
    return "";
  }

  function buildHref(cfg) {
    var raw = String(cfg.destinationValue || "").trim();
    if (!raw) return "#";
    if (cfg.destinationType === "EMAIL") {
      var mail = raw.replace(/^mailto:/i, "").trim();
      if (!mail || /[<>"'\\s]/.test(mail)) return "#";
      return cfg.emailSubject ? "mailto:" + mail + "?subject=" + encodeURIComponent(cfg.emailSubject) : "mailto:" + mail;
    }
    if (cfg.destinationType === "PHONE") {
      var tel = raw.replace(/^tel:/i, "").replace(/[^+\\d()\\-\\s]/g, "").trim();
      return tel ? "tel:" + tel.replace(/\\s+/g, "") : "#";
    }
    var low = raw.toLowerCase();
    if (low.indexOf("javascript:") === 0 || low.indexOf("data:") === 0 || low.indexOf("vbscript:") === 0) return "#";
    if (/^https?:\\/\\//i.test(raw) || raw.charAt(0) === "/") return raw;
    return "https://" + raw;
  }

  function injectStyles(cfg) {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement("style");
    style.id = STYLE_ID;
    var r = Math.max(0, Math.min(40, Number(cfg.borderRadius) || 20));
    var w = Math.max(300, Math.min(960, Number(cfg.maxWidthPx) || 540));
    var h = Math.max(50, Math.min(98, Number(cfg.maxHeightVh) || 90));
    style.textContent = [
      ".tg-pp-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,10,30,0.72);-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);opacity:0;visibility:hidden;transition:opacity 0.28s cubic-bezier(0.16,1,0.3,1),visibility 0.28s ease;box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;}",
      ".tg-pp-overlay.tg-pp-open{opacity:1;visibility:visible;}",
      ".tg-pp-dialog{position:relative;width:100%;max-width:" + w + "px;max-height:" + h + "vh;overflow-y:auto;background:" + cfg.popupBgColor + ";color:" + cfg.textColor + ";border-radius:" + r + "px;box-shadow:0 28px 70px -15px rgba(0,0,0,0.45),0 0 0 1px rgba(255,255,255,0.12);transform:translateY(14px) scale(0.96);transition:transform 0.3s cubic-bezier(0.16,1,0.3,1);box-sizing:border-box;-webkit-overflow-scrolling:touch;}",
      ".tg-pp-overlay.tg-pp-open .tg-pp-dialog{transform:translateY(0) scale(1);}",
      ".tg-pp-close{position:absolute;top:12px;right:12px;z-index:5;width:40px;height:40px;border-radius:9999px;border:none;background:rgba(15,23,42,0.78);color:#ffffff;font-size:22px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,0.28);transition:background-color 0.2s ease,transform 0.15s ease;padding:0;}",
      ".tg-pp-close:hover{background:rgba(15,23,42,0.95);transform:scale(1.06);}",
      ".tg-pp-close:focus-visible{outline:2px solid #fbbf24;outline-offset:2px;}",
      ".tg-pp-banner-wrap{position:relative;width:100%;aspect-ratio:16/9;background:linear-gradient(135deg,#1e103c 0%,#4c1d95 60%,#312e81 100%);overflow:hidden;border-top-left-radius:" + r + "px;border-top-right-radius:" + r + "px;}",
      ".tg-pp-banner{width:100%;height:100%;object-fit:cover;display:block;}",
      ".tg-pp-body{padding:24px 26px 26px;text-align:center;box-sizing:border-box;}",
      ".tg-pp-brand{display:inline-flex;align-items:center;justify-content:center;gap:10px;margin-bottom:12px;}",
      ".tg-pp-logo{width:32px;height:32px;border-radius:8px;object-fit:cover;display:block;flex-shrink:0;}",
      ".tg-pp-logo-fallback{width:32px;height:32px;border-radius:8px;background:" + cfg.buttonBgColor + ";color:" + cfg.buttonTextColor + ";font-weight:800;font-size:15px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}",
      ".tg-pp-brand-name{font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:" + cfg.mutedTextColor + ";}",
      ".tg-pp-headline{margin:0 0 10px;font-size:clamp(22px,4.5vw,28px);font-weight:800;line-height:1.2;letter-spacing:-0.02em;color:" + cfg.textColor + ";}",
      ".tg-pp-desc{margin:0 auto 22px;max-width:460px;font-size:15px;line-height:1.6;color:" + cfg.mutedTextColor + ";}",
      ".tg-pp-cta{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:13px 30px;border-radius:12px;background:" + cfg.buttonBgColor + ";color:" + cfg.buttonTextColor + ";text-decoration:none;font-size:15px;font-weight:700;letter-spacing:0.01em;border:none;cursor:pointer;box-shadow:0 10px 24px -8px rgba(0,0,0,0.35);transition:filter 0.18s ease,transform 0.15s ease;box-sizing:border-box;width:100%;max-width:340px;}",
      ".tg-pp-cta:hover{filter:brightness(1.08);transform:translateY(-1px);}",
      ".tg-pp-cta:focus-visible{outline:2px solid #fbbf24;outline-offset:3px;}",
      "@media (max-width:480px){.tg-pp-overlay{padding:12px;}.tg-pp-body{padding:20px 18px 22px;}.tg-pp-cta{width:100%;max-width:none;min-height:48px;}}",
      "@media (prefers-reduced-motion:reduce){.tg-pp-overlay,.tg-pp-dialog,.tg-pp-cta,.tg-pp-close{transition:none;}}"
    ].join("");
    document.head.appendChild(style);
  }

  var previousOverflow = "";
  var keyHandler = null;
  var delayTimer = null;

  function closePopup(persistDismiss) {
    var overlay = document.getElementById(OVERLAY_ID);
    if (!overlay) return;
    overlay.classList.remove("tg-pp-open");
    document.body.style.overflow = previousOverflow;
    if (keyHandler) {
      document.removeEventListener("keydown", keyHandler);
      keyHandler = null;
    }
    if (persistDismiss && PROMO_CONFIG.showOncePerVisitor) {
      storageSet(PROMO_CONFIG.storageKey, "1");
    }
    window.setTimeout(function () {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }, 300);
  }

  function showPopup(forceShow) {
    if (!forceShow && PROMO_CONFIG.showOncePerVisitor && storageGet(PROMO_CONFIG.storageKey) === "1") {
      return;
    }
    if (document.getElementById(OVERLAY_ID)) return;

    injectStyles(PROMO_CONFIG);

    var overlay = document.createElement("div");
    overlay.id = OVERLAY_ID;
    overlay.className = "tg-pp-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "tg-pp-headline");

    var dialog = document.createElement("div");
    dialog.className = "tg-pp-dialog";

    // Circular Close (X) Button
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "tg-pp-close";
    closeBtn.setAttribute("aria-label", "Close promotional popup");
    closeBtn.textContent = "\\u00d7";
    closeBtn.addEventListener("click", function () {
      closePopup(true);
    });
    dialog.appendChild(closeBtn);

    // Banner Image
    var safeBanner = sanitizeUrl(PROMO_CONFIG.bannerImageUrl);
    if (safeBanner) {
      var bannerWrap = document.createElement("div");
      bannerWrap.className = "tg-pp-banner-wrap";
      var img = document.createElement("img");
      img.className = "tg-pp-banner";
      img.src = safeBanner;
      img.alt = PROMO_CONFIG.headline || PROMO_CONFIG.businessName;
      img.referrerPolicy = "no-referrer";
      img.addEventListener("error", function () {
        if (img.parentNode) img.parentNode.removeChild(img);
      });
      bannerWrap.appendChild(img);
      dialog.appendChild(bannerWrap);
    }

    // Content Body
    var body = document.createElement("div");
    body.className = "tg-pp-body";

    var brand = document.createElement("div");
    brand.className = "tg-pp-brand";
    var safeLogo = sanitizeUrl(PROMO_CONFIG.logoUrl);
    if (safeLogo) {
      var logoImg = document.createElement("img");
      logoImg.className = "tg-pp-logo";
      logoImg.src = safeLogo;
      logoImg.alt = PROMO_CONFIG.businessName;
      logoImg.referrerPolicy = "no-referrer";
      logoImg.addEventListener("error", function () {
        var fallback = document.createElement("span");
        fallback.className = "tg-pp-logo-fallback";
        fallback.textContent = (PROMO_CONFIG.businessName || "P").charAt(0).toUpperCase();
        if (logoImg.parentNode) logoImg.parentNode.replaceChild(fallback, logoImg);
      });
      brand.appendChild(logoImg);
    } else if (PROMO_CONFIG.businessName) {
      var initial = document.createElement("span");
      initial.className = "tg-pp-logo-fallback";
      initial.textContent = PROMO_CONFIG.businessName.charAt(0).toUpperCase();
      brand.appendChild(initial);
    }
    if (PROMO_CONFIG.businessName) {
      var brandName = document.createElement("span");
      brandName.className = "tg-pp-brand-name";
      brandName.textContent = PROMO_CONFIG.businessName;
      brand.appendChild(brandName);
    }
    body.appendChild(brand);

    var headline = document.createElement("h2");
    headline.id = "tg-pp-headline";
    headline.className = "tg-pp-headline";
    headline.textContent = PROMO_CONFIG.headline;
    body.appendChild(headline);

    if (PROMO_CONFIG.description) {
      var desc = document.createElement("p");
      desc.className = "tg-pp-desc";
      desc.textContent = PROMO_CONFIG.description;
      body.appendChild(desc);
    }

    var cta = document.createElement("a");
    cta.className = "tg-pp-cta";
    cta.href = buildHref(PROMO_CONFIG);
    cta.textContent = PROMO_CONFIG.buttonText;
    if (PROMO_CONFIG.destinationType === "WEBSITE" && PROMO_CONFIG.openInNewTab) {
      cta.target = "_blank";
      cta.rel = "noopener noreferrer";
    }
    cta.addEventListener("click", function () {
      closePopup(true);
    });
    body.appendChild(cta);

    dialog.appendChild(body);
    overlay.appendChild(dialog);

    if (PROMO_CONFIG.closeOnOverlayClick) {
      overlay.addEventListener("click", function (ev) {
        if (ev.target === overlay) closePopup(true);
      });
    }

    if (PROMO_CONFIG.closeOnEscape) {
      keyHandler = function (ev) {
        if (ev.key === "Escape") closePopup(true);
      };
      document.addEventListener("keydown", keyHandler);
    }

    previousOverflow = document.body.style.overflow || "";
    document.body.style.overflow = "hidden";
    document.body.appendChild(overlay);

    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        overlay.classList.add("tg-pp-open");
        closeBtn.focus({ preventScroll: true });
      });
    });
  }

  function schedulePopup() {
    if (PROMO_CONFIG.showOncePerVisitor && storageGet(PROMO_CONFIG.storageKey) === "1") {
      return;
    }
    var ms = Math.max(0, Number(PROMO_CONFIG.delaySeconds) || 0) * 1000;
    if (delayTimer) window.clearTimeout(delayTimer);
    delayTimer = window.setTimeout(function () {
      showPopup(false);
    }, ms);
  }

  // Expose tiny helper for manual testing or triggering from a button
  window.TonygistsPromoPopup = {
    open: function () { showPopup(true); },
    close: function () { closePopup(false); },
    reset: function () { storageRemove(PROMO_CONFIG.storageKey); }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", schedulePopup);
  } else {
    schedulePopup();
  }
})();`;
}

/**
 * Generates a paste-ready embeddable <script> snippet for WordPress, Blogger, Shopify, or HTML sites.
 */
export function generateEmbeddablePromoScript(config: PromoPopupConfig, baseOrigin?: string): string {
  return `<script>\n${generatePromoPopupRawJs(config, baseOrigin)}\n</script>`;
}

/**
 * Generates a complete, single self-contained HTML file ready for instant local browser testing.
 */
export function generateStandalonePromoHtml(config: PromoPopupConfig, baseOrigin?: string): string {
  const esc = (s: string) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(config.businessName)} — Promotional Popup Demo</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: #f8fafc;
      color: #0f172a;
      line-height: 1.6;
    }
    header {
      background: #ffffff;
      border-bottom: 1px solid #e2e8f0;
      padding: 16px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
    }
    header strong { font-size: 16px; color: #1e103c; }
    main {
      max-width: 820px;
      margin: 48px auto;
      padding: 0 20px;
      text-align: center;
    }
    h1 { font-size: clamp(28px, 4vw, 40px); margin: 0 0 12px; letter-spacing: -0.02em; }
    p { color: #475569; margin: 0 auto 24px; max-width: 560px; }
    .demo-actions { display: flex; gap: 12px; justify-content: center; flex-wrap: wrap; }
    .btn {
      padding: 12px 22px;
      border-radius: 12px;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0f172a;
    }
    .btn-primary {
      background: ${sanitizeCssColor(config.buttonBgColor, "#5b21b6")};
      color: ${sanitizeCssColor(config.buttonTextColor, "#ffffff")};
      border-color: transparent;
    }
    .spacer { height: 70vh; }
  </style>
</head>
<body>
  <header>
    <strong>${esc(config.businessName)}</strong>
    <span>Promotional Popup Test Page</span>
  </header>

  <main>
    <h1>Test Your Promotional Popup</h1>
    <p>
      This standalone HTML file demonstrates how your promotional popup appears on desktop and mobile devices.
      It supports Website links, Email (mailto:), and Phone (tel:) actions, plus localStorage dismissal memory.
    </p>
    <div class="demo-actions">
      <button class="btn btn-primary" type="button" onclick="window.TonygistsPromoPopup && window.TonygistsPromoPopup.open()">
        Open Popup Now
      </button>
      <button class="btn" type="button" onclick="window.TonygistsPromoPopup && window.TonygistsPromoPopup.reset(); window.location.reload();">
        Reset &ldquo;Show Once&rdquo; &amp; Reload
      </button>
    </div>
    <div class="spacer"></div>
    <p style="font-size:13px;color:#94a3b8;">Scroll area to verify background scroll lock while the popup is open.</p>
  </main>

  ${generateEmbeddablePromoScript(config, baseOrigin)}
</body>
</html>`;
}
