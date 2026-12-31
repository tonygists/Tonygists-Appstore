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

export type AdRenderMode =
  | "static_sandbox"
  | "iframe_banner_script"
  | "inline_ad_script"
  | "head_or_floating";

export function detectAdProvider(code?: string | null): string {
  const src = String(code || "");
  if (/invoke\.js|highperformanceformat\.com|atOptions|effectivegatecpm\.com|profitablegatecpm\.com|effectivecpmrate\.com|highcpmgate\.com/i.test(src)) return "Adsterra";
  if (/adsbygoogle|ca-pub-|googlesyndication\.com/i.test(src)) return "Google AdSense";
  if (/hbagency/i.test(src)) return "HB Agency";
  if (/<script\b/i.test(src)) return "Custom Script";
  return "HTML Banner";
}

export function containsScriptTags(code?: string | null): boolean {
  return /<script\b/i.test(String(code || ""));
}

/**
 * Extracts explicit width/height from Adsterra-style `atOptions = { width: 728, height: 90 }`.
 */
export function extractAtOptionsDimensions(code?: string | null): { width: number; height: number } | null {
  const src = String(code || "");
  if (!/atOptions/i.test(src)) return null;
  const wMatch = src.match(/['"]?width['"]?\s*:\s*(\d{2,4})/i);
  const hMatch = src.match(/['"]?height['"]?\s*:\s*(\d{2,4})/i);
  const width = wMatch ? Number(wMatch[1]) : 0;
  const height = hMatch ? Number(hMatch[1]) : 0;
  if (width >= 50 && width <= 2000 && height >= 30 && height <= 2000) {
    return { width, height };
  }
  return null;
}

/**
 * Determines the right runtime delivery mode so BOTH old and new HTML ads work properly:
 * - static_sandbox: Static HTML with no <script> tags (strictly sanitized opaque-origin sandbox iframe).
 * - head_or_floating: Global <head>/header/auto-ad/floating overlay scripts (Adsterra Social Bar,
 *   HB Agency header tags, AdSense Auto Ads loader, bare external scripts with no container markup).
 * - iframe_banner_script: Banner scripts using `atOptions` or `document.write()` (need their own
 *   window/document so they never wipe React DOM or collide on global `window.atOptions`).
 * - inline_ad_script: Async container ad units (Adsterra Native, AdSense <ins>, custom widgets
 *   with container markup and no `document.write()`).
 */
export function classifyAdRenderMode(opts: {
  html_code?: string | null;
  htmlContent?: string | null;
  code?: string | null;
  title?: string | null;
  name?: string | null;
}): AdRenderMode {
  const rawCode = String(opts.html_code ?? opts.htmlContent ?? opts.code ?? "");
  const label = String(opts.title ?? opts.name ?? "");
  if (!containsScriptTags(rawCode)) {
    return "static_sandbox";
  }

  const hasAtOptions = /\batOptions\b/i.test(rawCode);
  const hasDocWrite = /\bdocument\.write(?:ln)?\s*\(/i.test(rawCode);
  const hasAdSenseUnit = /<ins\b[^>]*\badsbygoogle\b/i.test(rawCode);
  const hasContainerMarkup =
    hasAdSenseUnit ||
    /<\s*(?:div|section|article|aside|iframe|img|a|canvas|svg|table|span|p)\b[^>]*>/i.test(
      rawCode.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    );

  // Explicit AdSense Auto Ads loader (no <ins> display unit)
  if (/adsbygoogle\.js/i.test(rawCode) && !hasAdSenseUnit) {
    return "head_or_floating";
  }

  // `atOptions` iframe banners and `document.write()` snippets require an isolated iframe window
  if (hasAtOptions || hasDocWrite) {
    return "iframe_banner_script";
  }

  // Floating/social-bar/popunder/header scripts must run on the storefront document
  const isFloatingOrHeaderLabel = /social\s*bar|pop\s*under|in-?page\s*push|interstitial|vignette|sticky\s*ad|anchor\s*ad|auto\s*ads|hbagency|hb\s*agency|header\s*(?:bid|script|code|tag|ad)|\bhead\s*tag\b/i.test(
    `${label} ${rawCode}`
  );
  if (isFloatingOrHeaderLabel && !hasContainerMarkup) {
    return "head_or_floating";
  }
  if (/social\s*bar|pop\s*under|hbagency|hb\s*agency/i.test(label) && !hasAtOptions) {
    return "head_or_floating";
  }

  // Any bare <script> snippet with no container HTML is a global/floating/header script
  if (!hasContainerMarkup) {
    return "head_or_floating";
  }

  // Async container-based ad units (e.g. Adsterra Native, AdSense <ins>, custom inline widgets)
  return "inline_ad_script";
}

/**
 * Checks whether an ad block is currently eligible to display to normal users.
 */
export function isAdActiveForVisitor(
  ad: {
    status?: string;
    published?: boolean | number | string;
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
  const status = String(ad.status ?? "active").trim().toLowerCase();
  const isPublished =
    ad.published === true ||
    ad.published === 1 ||
    String(ad.published ?? "").trim() === "1" ||
    String(ad.published ?? "").trim().toLowerCase() === "true" ||
    String(ad.visibility ?? "").trim().toLowerCase() === "published";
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
 * Neutralizes inline event handlers and unsafe javascript: schemes on HTML markup
 * WITHOUT corrupting JavaScript inside <script>...</script> bodies, and normalizes
 * protocol-relative URLs (`//...` -> `https://...`).
 */
export function hardenScriptAdMarkup(rawHtml?: string | null): string {
  const input = String(rawHtml || "");
  // Split around <script>...</script> blocks so JS strings inside scripts are never mangled
  const parts = input.split(/(<script\b[^>]*>[\s\S]*?<\/script>)/gi);
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) {
        // Inside a <script> block: only normalize protocol-relative `src="//..."` on the opening <script ...> tag
        return part.replace(/^(<script\b[^>]*>)/i, (openTag) =>
          openTag
            .replace(/(\bsrc\s*=\s*)(["'])\s*\/\/([^"']+)\2/gi, "$1$2https://$3$2")
            .replace(/(\bsrc\s*=\s*)\/\/([^\s>"']+)/gi, "$1https://$2")
        );
      }
      // Outside <script> blocks: strip <base>/<meta>, inline on* handlers, javascript:/vbscript: schemes
      let html = part;
      html = html.replace(/<\s*(?:base|meta)\b[^>]*\/?>/gi, "");
      html = html.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
      html = html.replace(
        /(\b(?:href|src|action)\s*=\s*)(["']?)\s*(?:javascript|vbscript)[^"'\s>]*\2/gi,
        '$1"about:blank"'
      );
      html = html.replace(
        /(\b(?:src|href|data-src)\s*=\s*)(["'])\s*\/\/([^"']+)\2/gi,
        "$1$2https://$3$2"
      );
      html = html.replace(
        /(\b(?:src|href|data-src)\s*=\s*)\/\/([^\s>"']+)/gi,
        "$1https://$2"
      );
      return html;
    })
    .join("");
}

/**
 * Builds an isolated srcDoc HTML document with controlled CSP, auto-resizing,
 * opaque-origin storage safety shim (prevents ad scripts from aborting with SecurityError),
 * graceful non-destructive error reporting, and click telemetry via postMessage.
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

  const dims = isScriptAd ? extractAtOptionsDimensions(rawCode) : null;
  const minW = dims ? `${dims.width}px` : "0";
  const minH = dims ? `${dims.height}px` : "50px";

  const csp = isScriptAd
    ? "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' https: blob:; style-src 'unsafe-inline' https:; img-src https: data: blob:; font-src https: data:; frame-src https: about: blob: data:; child-src https: about: blob:; worker-src https: blob:; connect-src https: wss:; media-src https: blob:; form-action https:; object-src 'none'; base-uri 'none';"
    : "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https:; img-src https: data: blob:; font-src https: data:; object-src 'none'; base-uri 'none';";

  // Runs BEFORE ad scripts: strictly isolated in-memory shims inside the opaque-origin frame
  // so ad networks checking localStorage/sessionStorage/cookie do not throw SecurityError and abort.
  // Grants ZERO access to the host storefront origin, cookies, or storage.
  const preShimScript = isScriptAd
    ? `<script>(function(){try{var _mk=function(){var m=Object.create(null);return{getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null;},setItem:function(k,v){m[String(k)]=String(v);},removeItem:function(k){delete m[String(k)];},clear:function(){m=Object.create(null);},key:function(i){var ks=Object.keys(m);return ks[i]||null;},get length(){return Object.keys(m).length;}};};try{window.localStorage;}catch(e){try{Object.defineProperty(window,"localStorage",{value:_mk(),configurable:true});}catch(_){}}try{window.sessionStorage;}catch(e){try{Object.defineProperty(window,"sessionStorage",{value:_mk(),configurable:true});}catch(_){}}try{document.cookie;}catch(e){try{Object.defineProperty(document,"cookie",{get:function(){return"";},set:function(){},configurable:true});}catch(_){}}}catch(e){}})();</script>`
    : "";

  const bridgeScript = `<script>(function(){try{var ch=${JSON.stringify(channelId)};var lastH=0;var primaryScriptFailed=false;var reportedErr=false;var fixedH=${dims ? dims.height : 0};function post(type,extra){try{window.parent.postMessage(Object.assign({type:type,id:ch},extra||{}),"*");}catch(e){}}function hasVisibleAd(){try{var w=document.getElementById("tg-ad-wrap");if(!w)return false;var media=w.querySelectorAll("iframe,img,svg,canvas,video,ins");for(var i=0;i<media.length;i++){var r=media[i].getBoundingClientRect();if(r.width>10&&r.height>10)return true;}var txt=(w.innerText||"").replace(/\\s+/g,"").trim();if(txt.length>4)return true;}catch(e){}return false;}function measure(){try{var w=document.getElementById("tg-ad-wrap")||document.body;var h=Math.max(fixedH||0,w?w.scrollHeight:0,w?Math.ceil(w.getBoundingClientRect().height):0,document.body?document.body.scrollHeight:0);var frames=w?w.querySelectorAll("iframe"):[];for(var i=0;i<frames.length;i++){var attrH=parseInt(frames[i].getAttribute("height")||"0",10);var rectH=Math.ceil(frames[i].getBoundingClientRect().height||0);h=Math.max(h,attrH||0,rectH||0);}return h;}catch(e){return fixedH||0;}}function sendSize(){var h=measure();if(h>0&&Math.abs(h-lastH)>1){lastH=h;post("tg-html-block-resize",{height:Math.min(Math.max(h,50),2400)});}}window.addEventListener("error",function(ev){var t=ev&&ev.target;if(t&&t.tagName==="SCRIPT"&&t.getAttribute("src")){primaryScriptFailed=true;setTimeout(function(){if(primaryScriptFailed&&!reportedErr&&!hasVisibleAd()){reportedErr=true;post("tg-html-ad-error",{reason:"primary_script_blocked"});}},2200);}},true);document.addEventListener("click",function(ev){try{var a=ev.target&&ev.target.closest?ev.target.closest("a"):null;if(a){post("tg-html-ad-click",{href:a.getAttribute("href")||""});}}catch(e){}},true);if(typeof ResizeObserver!=="undefined"){var ro=new ResizeObserver(sendSize);ro.observe(document.documentElement);if(document.body)ro.observe(document.body);}if(typeof MutationObserver!=="undefined"){new MutationObserver(sendSize).observe(document.documentElement,{childList:true,subtree:true,attributes:true});}window.addEventListener("load",function(){sendSize();setTimeout(function(){if(!reportedErr&&!hasVisibleAd()&&primaryScriptFailed){reportedErr=true;post("tg-html-ad-error",{reason:"no_ad_rendered"});}},2800);});setTimeout(sendSize,100);setTimeout(sendSize,500);setTimeout(sendSize,1500);setInterval(sendSize,1200);}catch(e){}})();</script>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${csp}"><style>html,body{margin:0;padding:0;width:100%;background:transparent;overflow:hidden;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#1e293b;}#tg-ad-wrap{width:100%;min-width:${minW};min-height:${minH};display:flex;flex-direction:column;align-items:center;justify-content:center;box-sizing:border-box;padding:0;}</style>${preShimScript}</head><body><div id="tg-ad-wrap">${bodyContent}</div>${bridgeScript}</body></html>`;
}
