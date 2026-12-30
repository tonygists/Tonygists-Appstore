/**
 * Shared HTML Advertisement Placement, Scheduling, Sanitization & Sandbox Utilities
 * Compatible with Cloudflare Workers, Express/Node.js, and React frontend.
 */

export type CanonicalAdPlacement =
  | "top_of_dashboard"
  | "below_welcome"
  | "between_listings"
  | "sidebar"
  | "dedicated_section";

export type AdDeviceTarget = "all" | "desktop" | "mobile";

export interface AdPlacementOption {
  value: CanonicalAdPlacement;
  label: string;
  description: string;
}

export const AD_PLACEMENT_OPTIONS: AdPlacementOption[] = [
  {
    value: "top_of_dashboard",
    label: "Top of Dashboard",
    description: "Displayed near the top of the storefront above the welcome banner.",
  },
  {
    value: "below_welcome",
    label: "Below Welcome Section",
    description: "Displayed directly beneath the greeting and welcome area.",
  },
  {
    value: "between_listings",
    label: "Between Application Listings",
    description: "Displayed between category filters and the application catalog grid.",
  },
  {
    value: "sidebar",
    label: "Sidebar (Desktop)",
    description: "Displayed in the desktop sidebar column alongside the catalog.",
  },
  {
    value: "dedicated_section",
    label: "Dedicated Advertisement Section",
    description: "Displayed in the dedicated sponsored section below the catalog.",
  },
];

/**
 * Maps legacy placement keys (`header`, `top_of_page`, `homepage`, `between_content`,
 * `custom_page`, `footer`) onto the 5 canonical dashboard placements so existing saved ads
 * appear automatically without manual re-editing.
 */
export function normalizeAdPlacement(raw?: string | null): CanonicalAdPlacement {
  const val = String(raw || "").trim().toLowerCase();
  if (val === "top_of_dashboard" || val === "top_of_page" || val === "header") {
    return "top_of_dashboard";
  }
  if (val === "below_welcome" || val === "homepage") {
    return "below_welcome";
  }
  if (val === "between_listings" || val === "between_content") {
    return "between_listings";
  }
  if (val === "sidebar") {
    return "sidebar";
  }
  if (val === "dedicated_section" || val === "custom_page" || val === "footer") {
    return "dedicated_section";
  }
  return "below_welcome";
}

export function getAdPlacementLabel(raw?: string | null): string {
  const canon = normalizeAdPlacement(raw);
  const match = AD_PLACEMENT_OPTIONS.find((o) => o.value === canon);
  return match ? match.label : "Below Welcome Section";
}

export function matchesPlacementSlot(blockPlacement: string | undefined | null, slot: string): boolean {
  return normalizeAdPlacement(blockPlacement) === normalizeAdPlacement(slot);
}

export function normalizeAdDeviceTarget(raw?: string | null): AdDeviceTarget {
  const val = String(raw || "").trim().toLowerCase();
  if (val === "desktop") return "desktop";
  if (val === "mobile") return "mobile";
  return "all";
}

export function detectAdProvider(code?: string | null): string {
  const src = String(code || "");
  if (/invoke\.js|highperformanceformat\.com|atOptions/i.test(src)) return "Adsterra";
  if (/adsbygoogle|ca-pub-|googlesyndication\.com/i.test(src)) return "Google AdSense";
  if (/<script\b/i.test(src)) return "Custom Script";
  return "HTML Banner";
}

export function containsScriptTags(code?: string | null): boolean {
  return /<script\b/i.test(String(code || ""));
}

/**
 * Checks whether an ad block is currently eligible to display to normal users.
 */
export function isAdActiveForVisitor(
  ad: {
    status?: string;
    published?: boolean | number;
    visibility?: string;
    start_date?: string | null;
    startDate?: string | null;
    expiry_date?: string | null;
    expiryDate?: string | null;
    device_target?: string | null;
    deviceTarget?: string | null;
  },
  opts?: { nowMs?: number; isMobileViewport?: boolean }
): { eligible: boolean; reason: "live" | "paused" | "draft" | "scheduled" | "expired" | "device_hidden" } {
  const status = String(ad.status || "active").toLowerCase();
  const isPublished = ad.published === true || ad.published === 1 || ad.visibility === "published";
  if (!isPublished) {
    return { eligible: false, reason: "draft" };
  }
  if (status === "inactive" || status === "paused") {
    return { eligible: false, reason: "paused" };
  }

  const nowMs = opts?.nowMs ?? Date.now();
  const rawStart = ad.start_date ?? ad.startDate;
  if (rawStart) {
    const startMs = new Date(rawStart).getTime();
    if (!Number.isNaN(startMs) && nowMs < startMs) {
      return { eligible: false, reason: "scheduled" };
    }
  }
  const rawExpiry = ad.expiry_date ?? ad.expiryDate;
  if (rawExpiry) {
    // If date-only string "YYYY-MM-DD", include full day until 23:59:59.999Z
    const expiryIso = /^\d{4}-\d{2}-\d{2}$/.test(String(rawExpiry).trim())
      ? `${String(rawExpiry).trim()}T23:59:59.999Z`
      : String(rawExpiry);
    const expiryMs = new Date(expiryIso).getTime();
    if (!Number.isNaN(expiryMs) && nowMs > expiryMs) {
      return { eligible: false, reason: "expired" };
    }
  }

  if (typeof opts?.isMobileViewport === "boolean") {
    const target = normalizeAdDeviceTarget(ad.device_target ?? ad.deviceTarget);
    if (target === "desktop" && opts.isMobileViewport) {
      return { eligible: false, reason: "device_hidden" };
    }
    if (target === "mobile" && !opts.isMobileViewport) {
      return { eligible: false, reason: "device_hidden" };
    }
  }

  return { eligible: true, reason: "live" };
}

/**
 * Validates raw HTML ad code for obvious broken/unsafe constructs while preserving
 * legitimate Adsterra, Google AdSense, and responsive HTML banners.
 */
export function validateAdHtmlCode(raw?: string | null): {
  ok: boolean;
  warnings: string[];
  error?: string;
} {
  const code = String(raw || "");
  if (code.length > 100_000) {
    return { ok: false, warnings: [], error: "HTML advertisement code exceeds the 100 KB limit." };
  }
  const warnings: string[] = [];
  if (/\b(?:document\.cookie|localStorage|sessionStorage|window\.parent\.document|top\.location)\b/i.test(code)) {
    warnings.push("Code references browser storage or parent window APIs; sandbox isolation will block access.");
  }
  if (/on(?:error|load|click|mouseover|focus)\s*=/i.test(code)) {
    warnings.push("Inline event handlers (e.g., onclick/onerror) are stripped inside static HTML ads.");
  }
  if (/javascript\s*:/i.test(code)) {
    warnings.push("javascript: URLs are stripped for visitor safety.");
  }
  if (!code.trim()) {
    warnings.push("HTML code is empty — add banner markup or ad network script before publishing.");
  }
  return { ok: true, warnings };
}

/**
 * Sanitizes static HTML banners (removes script tags, inline event handlers, dangerous tags/schemes).
 * Used when rendering non-script HTML inside the sandboxed iframe.
 */
export function sanitizeStaticAdHtml(rawHtml?: string | null): string {
  let html = String(rawHtml || "");
  // Remove dangerous elements completely
  html = html.replace(/<\s*(?:script|iframe|object|embed|applet|meta|base|form|link)\b[^>]*>[\s\S]*?<\s*\/\s*(?:script|iframe|object|embed|applet|form)\s*>/gi, "");
  html = html.replace(/<\s*(?:script|iframe|object|embed|applet|meta|base|form|link)\b[^>]*\/?>/gi, "");
  // Remove inline event handlers (on*="...", on*='...', on*=value)
  html = html.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  // Neutralize javascript:, vbscript:, and data:text/html schemes in href/src/action
  html = html.replace(
    /(\b(?:href|src|action|xlink:href)\s*=\s*)(["']?)\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"'\s>]*\2/gi,
    '$1"about:blank"'
  );
  // Force external links to open safely
  html = html.replace(/<a\b(?![^>]*\brel=)([^>]*)>/gi, '<a$1 rel="noopener noreferrer nofollow" target="_blank">');
  return html;
}

/**
 * Neutralizes inline event handlers and unsafe javascript: schemes even when script tags
 * from ad networks (AdSense / Adsterra) are preserved inside the opaque-origin sandboxed iframe.
 */
export function hardenScriptAdMarkup(rawHtml?: string | null): string {
  let html = String(rawHtml || "");
  html = html.replace(/<\s*(?:base|meta)\b[^>]*\/?>/gi, "");
  html = html.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  html = html.replace(
    /(\b(?:href|src|action)\s*=\s*)(["']?)\s*(?:javascript|vbscript)[^"'\s>]*\2/gi,
    '$1"about:blank"'
  );
  return html;
}

/**
 * Builds an isolated srcDoc HTML document with controlled CSP, auto-resizing,
 * graceful error fallback messaging, and click telemetry via postMessage.
 * Always render with sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms"
 * (NO allow-same-origin, NO allow-top-navigation).
 */
export function buildSandboxedAdSrcDoc(opts: {
  blockId: string;
  rawCode: string;
  channelId: string;
  allowScripts?: boolean;
}): string {
  const { rawCode, channelId } = opts;
  const isScriptAd = opts.allowScripts !== false && containsScriptTags(rawCode);
  const bodyContent = isScriptAd
    ? hardenScriptAdMarkup(rawCode)
    : sanitizeStaticAdHtml(rawCode);

  const csp = isScriptAd
    ? "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' https:; style-src 'unsafe-inline' https:; img-src https: data: blob:; font-src https: data:; frame-src https:; connect-src https:; media-src https:; object-src 'none'; base-uri 'none';"
    : "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https:; img-src https: data: blob:; font-src https: data:; object-src 'none'; base-uri 'none';";

  const bridgeScript = `<script>(function(){try{var ch=${JSON.stringify(channelId)};var lastH=0;function post(type,extra){try{window.parent.postMessage(Object.assign({type:type,id:ch},extra||{}),"*");}catch(e){}}function sendSize(){try{var w=document.getElementById("tg-ad-wrap")||document.body;var h=Math.max(w?w.scrollHeight:0,document.body?document.body.scrollHeight:0,60);if(h>0&&Math.abs(h-lastH)>1){lastH=h;post("tg-html-block-resize",{height:Math.min(h,1800)});}}catch(e){}}window.addEventListener("error",function(){post("tg-html-ad-error",{reason:"script_or_asset_error"});},true);document.addEventListener("click",function(ev){try{var a=ev.target&&ev.target.closest?ev.target.closest("a"):null;if(a){post("tg-html-ad-click",{href:a.getAttribute("href")||""});}}catch(e){}},true);if(typeof ResizeObserver!=="undefined"){var ro=new ResizeObserver(sendSize);ro.observe(document.documentElement);if(document.body)ro.observe(document.body);}if(typeof MutationObserver!=="undefined"){new MutationObserver(sendSize).observe(document.documentElement,{childList:true,subtree:true,attributes:true});}window.addEventListener("load",sendSize);setTimeout(sendSize,80);setTimeout(sendSize,400);setInterval(sendSize,1000);}catch(e){}})();</script>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>html,body{margin:0;padding:0;width:100%;max-width:100%;background:transparent;overflow-x:hidden;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#1e293b;}img,video,iframe{max-width:100%;height:auto;}#tg-ad-wrap{width:100%;max-width:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;box-sizing:border-box;padding:2px;}#tg-ad-wrap>*{max-width:100%;box-sizing:border-box;}</style></head><body><div id="tg-ad-wrap">${bodyContent}</div>${bridgeScript}</body></html>`;
}
