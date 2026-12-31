import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertCircle, Globe } from "lucide-react";
import { HtmlBlock } from "../types";
import {
  buildSandboxedAdSrcDoc,
  classifyAdRenderMode,
  detectAdProvider,
  extractAtOptionsDimensions,
  hardenScriptAdMarkup,
  isAdActiveForVisitor,
} from "../lib/htmlAdSecurity";

interface SandboxedHtmlAdProps {
  block: HtmlBlock;
  isPreview?: boolean;
  className?: string;
}

function recordAdEvent(blockId: string | undefined, eventType: "impression" | "click", isPreview = false) {
  if (isPreview || !blockId) return;
  try {
    fetch(`/api/html-blocks/${encodeURIComponent(blockId)}/event`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventType }),
      keepalive: true,
    }).catch(() => {});
  } catch {}
}

function markImpressionOncePerSession(blockId: string | undefined, isPreview = false) {
  if (isPreview || !blockId) return;
  const sessionKey = `tg_ad_imp_${blockId}`;
  try {
    if (sessionStorage.getItem(sessionKey) === "1") return;
    sessionStorage.setItem(sessionKey, "1");
  } catch {}
  recordAdEvent(blockId, "impression", false);
}

function cloneExecutableScript(srcEl: HTMLScriptElement, blockId: string, signature: string): HTMLScriptElement {
  const s = document.createElement("script");
  for (let i = 0; i < srcEl.attributes.length; i++) {
    const attr = srcEl.attributes[i];
    if (attr.name.toLowerCase() === "src") {
      const normalizedSrc = attr.value.trim().startsWith("//")
        ? `https:${attr.value.trim()}`
        : attr.value.trim();
      s.setAttribute("src", normalizedSrc);
    } else {
      s.setAttribute(attr.name, attr.value);
    }
  }
  if (!srcEl.hasAttribute("src") && srcEl.textContent) {
    s.textContent = srcEl.textContent;
  }
  s.setAttribute("data-tg-ad-block-id", blockId);
  s.setAttribute("data-tg-ad-sig", signature);
  return s;
}

/**
 * Injects active published page-level / floating / header ad scripts (e.g., Adsterra Social Bar,
 * HB Agency header tags, Google AdSense Auto Ads loader) directly into the live user storefront
 * document — never inside the Admin Console — so they run with the real site origin and viewport.
 */
export function LivePageAdScripts({
  blocks,
  enabled,
}: {
  blocks: HtmlBlock[];
  enabled: boolean;
}) {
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

  useEffect(() => {
    if (typeof document === "undefined") return;

    const activeGlobalBlocks = enabled
      ? (blocks || []).filter((b) => {
          const rawCode = b.html_code || (b as any).htmlContent || (b as any).code || "";
          if (!rawCode.trim()) return false;
          if (!isAdActiveForVisitor(b, { isMobileViewport }).eligible) return false;
          return classifyAdRenderMode(b) === "head_or_floating";
        })
      : [];

    const activeIds = new Set(activeGlobalBlocks.map((b) => String(b.id)));

    // Clean up scripts that are no longer active, paused, deleted, or when inside Admin
    const existingNodes = document.querySelectorAll("[data-tg-ad-block-id]");
    existingNodes.forEach((node) => {
      const id = node.getAttribute("data-tg-ad-block-id") || "";
      if (!activeIds.has(id)) {
        node.remove();
      }
    });

    for (const block of activeGlobalBlocks) {
      const blockId = String(block.id);
      const rawCode = block.html_code || (block as any).htmlContent || (block as any).code || "";
      const hardened = hardenScriptAdMarkup(rawCode);
      const sig = `${block.updated_at || (block as any).updatedAt || ""}:${rawCode.length}`;

      const existing = document.querySelectorAll(
        `[data-tg-ad-block-id="${CSS?.escape ? CSS.escape(blockId) : blockId.replace(/"/g, '\\"')}"]`
      );
      if (existing.length > 0 && existing[0].getAttribute("data-tg-ad-sig") === sig) {
        continue;
      }
      // Remove stale version before reinjecting
      existing.forEach((n) => n.remove());

      const template = document.createElement("template");
      template.innerHTML = hardened;

      // Decide target: AdSense/HB Agency/header tags go in <head>, floating overlays (SocialBar) in <body>
      const metaText = `${block.title || (block as any).name || ""} ${rawCode}`;
      const isHeadScript = /adsbygoogle\.js|hbagency|hb\s*agency|header\s*(?:bid|script|code|tag|ad)|\bhead\s*tag\b/i.test(
        metaText
      );
      const target = isHeadScript ? document.head : document.body;

      const nodes = Array.from(template.content.childNodes);
      for (const node of nodes) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          const el = node as Element;
          if (el.tagName.toLowerCase() === "script") {
            const executable = cloneExecutableScript(el as HTMLScriptElement, blockId, sig);
            target.appendChild(executable);
          } else {
            const clone = el.cloneNode(true) as Element;
            clone.setAttribute("data-tg-ad-block-id", blockId);
            clone.setAttribute("data-tg-ad-sig", sig);
            target.appendChild(clone);
          }
        }
      }

      markImpressionOncePerSession(blockId, false);
    }
  }, [blocks, enabled, isMobileViewport]);

  return null;
}

/**
 * Renders inline container-based third-party ad network units (e.g., Adsterra Native,
 * Google AdSense <ins>, custom container widgets) directly on the storefront so they
 * receive the real page origin, domain verification, and native clickability.
 */
function LiveInlineAdUnit({
  block,
  className = "",
}: {
  block: HtmlBlock;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rawCode = block.html_code || (block as any).htmlContent || (block as any).code || "";
  const provider = detectAdProvider(rawCode);
  const sig = `${block.id}:${block.updated_at || (block as any).updatedAt || ""}:${rawCode.length}`;

  useEffect(() => {
    const host = containerRef.current;
    if (!host || !rawCode.trim()) return;

    host.innerHTML = "";
    const hardened = hardenScriptAdMarkup(rawCode);
    const template = document.createElement("template");
    template.innerHTML = hardened;

    const fragment = document.createDocumentFragment();
    const scriptsToAppend: HTMLScriptElement[] = [];

    const walkAndCollect = (node: Node, outParent: Node) => {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element;
        if (el.tagName.toLowerCase() === "script") {
          scriptsToAppend.push(cloneExecutableScript(el as HTMLScriptElement, String(block.id), sig));
          return;
        }
        const clone = el.cloneNode(false);
        node.childNodes.forEach((child) => walkAndCollect(child, clone));
        outParent.appendChild(clone);
      } else {
        outParent.appendChild(node.cloneNode(true));
      }
    };

    template.content.childNodes.forEach((child) => walkAndCollect(child, fragment));
    host.appendChild(fragment);

    // Append scripts after containers exist in DOM so native ad scripts find their `#container-...`
    for (const s of scriptsToAppend) {
      host.appendChild(s);
    }

    return () => {
      host.innerHTML = "";
    };
  }, [block.id, rawCode, sig]);

  useEffect(() => {
    const target = containerRef.current;
    if (!target || !block.id) return;
    if (typeof IntersectionObserver !== "undefined") {
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            markImpressionOncePerSession(block.id, false);
            obs.disconnect();
          }
        },
        { threshold: 0.25 }
      );
      obs.observe(target);
      return () => obs.disconnect();
    }
    const timer = window.setTimeout(() => markImpressionOncePerSession(block.id, false), 800);
    return () => window.clearTimeout(timer);
  }, [block.id]);

  return (
    <div
      ref={containerRef}
      onClickCapture={(e) => {
        const t = e.target as HTMLElement | null;
        if (t && (t.closest("a") || t.closest("iframe"))) {
          recordAdEvent(block.id, "click", false);
        }
      }}
      className={`html-block-live-inline w-full overflow-hidden rounded-2xl flex flex-col items-center justify-center ${className}`}
      id={`html-block-rendered-${block.id}`}
      data-ad-provider={provider}
      data-ad-mode="inline_ad_script"
    />
  );
}

export default function SandboxedHtmlAd({
  block,
  isPreview = false,
  className = "",
}: SandboxedHtmlAdProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reactId = useId();
  const rawCode = block.html_code || (block as any).htmlContent || (block as any).code || "";
  const provider = detectAdProvider(rawCode);
  const renderMode = classifyAdRenderMode(block);
  const atDims = useMemo(() => extractAtOptionsDimensions(rawCode), [rawCode]);

  const [frameHeight, setFrameHeight] = useState<number>(() => (atDims ? Math.max(atDims.height, 60) : 120));
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [hasRenderError, setHasRenderError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.innerWidth < 768;
  });

  const channelId = useMemo(
    () => `tg_html_blk_${block.id}_${isPreview ? "preview" : "live"}_${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}_${retryKey}`,
    [block.id, isPreview, reactId, retryKey]
  );

  useEffect(() => {
    setHasRenderError(false);
    if (atDims) {
      setFrameHeight(Math.max(atDims.height, 60));
    }
  }, [rawCode, block.id, atDims]);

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

  // Measure available container width so fixed-width banners (e.g. 728x90, 468x60) scale cleanly on mobile
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const w = el.clientWidth;
      if (w > 0) setContainerWidth(w);
    };
    updateWidth();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(updateWidth);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", updateWidth);
    return () => window.removeEventListener("resize", updateWidth);
  }, []);

  const eligibility = isPreview
    ? { eligible: true, reason: "live" as const }
    : isAdActiveForVisitor(block, { isMobileViewport });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onMessage = (ev: MessageEvent) => {
      if (!ev.data || ev.data.id !== channelId) return;
      if (ev.data.type === "tg-html-block-resize") {
        const h = Number(ev.data.height);
        if (Number.isFinite(h) && h >= 50 && h <= 2400) {
          setFrameHeight(Math.ceil(h));
          setHasRenderError(false);
        }
      } else if (ev.data.type === "tg-html-ad-error") {
        setHasRenderError(true);
      } else if (ev.data.type === "tg-html-ad-click") {
        recordAdEvent(block.id, "click", isPreview);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [channelId, isPreview, block.id]);

  // Track impression once per session per ad block when visible in viewport
  useEffect(() => {
    if (isPreview || !eligibility.eligible || !rawCode.trim() || !block.id) return;
    if (renderMode === "head_or_floating" || renderMode === "inline_ad_script") return;

    const target = containerRef.current;
    if (typeof IntersectionObserver !== "undefined" && target) {
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            markImpressionOncePerSession(block.id, false);
            obs.disconnect();
          }
        },
        { threshold: 0.25 }
      );
      obs.observe(target);
      return () => obs.disconnect();
    }

    const timer = window.setTimeout(() => markImpressionOncePerSession(block.id, false), 800);
    return () => window.clearTimeout(timer);
  }, [block.id, eligibility.eligible, isPreview, rawCode, renderMode]);

  const srcDoc = useMemo(
    () =>
      buildSandboxedAdSrcDoc({
        blockId: block.id,
        rawCode,
        channelId,
        allowScripts: true,
      }),
    [block.id, rawCode, channelId]
  );

  if (!eligibility.eligible || !rawCode.trim()) {
    return null;
  }

  // Global / Header / Floating Overlay Scripts (Adsterra Social Bar, HB Agency header, AdSense Auto Ads)
  if (renderMode === "head_or_floating") {
    if (isPreview) {
      return (
        <div
          className={`w-full rounded-2xl border border-indigo-200/80 dark:border-indigo-900/50 bg-indigo-50/70 dark:bg-indigo-950/30 p-4 flex items-start gap-3 text-xs text-indigo-900 dark:text-indigo-200 ${className}`}
          id={`html-block-global-preview-${block.id}`}
        >
          <Globe className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-black">
              {block.title || "Global Script"} ({provider}) — Live Page / Floating Script
            </div>
            <p className="text-[11px] leading-relaxed text-indigo-800/90 dark:text-indigo-300/90">
              This script runs directly on the live user storefront (not inside a clipped box or the Admin Console) so floating bars, header tags, and auto ads work properly on desktop and mobile once <strong>Published Live</strong>.
            </p>
          </div>
        </div>
      );
    }
    // Live injection is handled globally by <LivePageAdScripts /> in App.tsx so it executes once across the storefront
    return null;
  }

  // Live Inline Container Ad Units (Adsterra Native, AdSense <ins>, custom container widgets)
  if (!isPreview && renderMode === "inline_ad_script") {
    return <LiveInlineAdUnit block={block} className={className} />;
  }

  // Fixed-width banner scaling (e.g. 728x90 / 468x60) so mobile visitors see the whole banner without clipping
  const scale =
    atDims && containerWidth > 0 && containerWidth < atDims.width
      ? Math.max(0.35, Math.min(1, containerWidth / atDims.width))
      : 1;
  const scaledHeight = Math.ceil(frameHeight * scale);

  return (
    <div
      ref={containerRef}
      className={`html-block-render-frame reset-styles w-full overflow-hidden rounded-2xl flex justify-center ${className}`}
      id={`html-block-rendered-${block.id}`}
      data-ad-provider={provider}
      data-ad-mode={renderMode}
    >
      {hasRenderError ? (
        isPreview ? (
          <div
            className="w-full rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-4 py-3 flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400"
            id={`html-block-fallback-${block.id}`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="h-4 w-4 text-amber-500 shrink-0" />
              <span className="truncate font-semibold">
                {block.title || "Sponsored placement"} ({provider}) was blocked by the browser or network.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setHasRenderError(false);
                setRetryKey((k) => k + 1);
              }}
              className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : null
      ) : atDims ? (
        <div
          className="relative w-full flex justify-center overflow-hidden"
          style={{ height: `${scaledHeight}px` }}
        >
          <iframe
            key={channelId}
            sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms"
            srcDoc={srcDoc}
            style={{
              width: `${atDims.width}px`,
              height: `${frameHeight}px`,
              transform: scale < 1 ? `scale(${scale})` : undefined,
              transformOrigin: "top center",
              flexShrink: 0,
            }}
            className="border-0 block bg-transparent"
            title={block.title || "Sponsored Advertisement"}
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      ) : (
        <iframe
          key={channelId}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms"
          srcDoc={srcDoc}
          style={{ height: `${frameHeight}px`, minHeight: "60px" }}
          className="w-full border-0 block transition-[height] duration-150 bg-transparent"
          title={block.title || "Sponsored Advertisement"}
          referrerPolicy="no-referrer-when-downgrade"
        />
      )}
    </div>
  );
}
