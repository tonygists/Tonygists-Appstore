import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertCircle } from "lucide-react";
import { HtmlBlock } from "../types";
import {
  buildSandboxedAdSrcDoc,
  detectAdProvider,
  isAdActiveForVisitor,
} from "../lib/htmlAdSecurity";

interface SandboxedHtmlAdProps {
  block: HtmlBlock;
  isPreview?: boolean;
  className?: string;
}

export default function SandboxedHtmlAd({
  block,
  isPreview = false,
  className = "",
}: SandboxedHtmlAdProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reactId = useId();
  const [frameHeight, setFrameHeight] = useState<number>(120);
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
  const rawCode = block.html_code || (block as any).htmlContent || (block as any).code || "";
  const provider = detectAdProvider(rawCode);

  useEffect(() => {
    setHasRenderError(false);
  }, [rawCode, block.id]);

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

  const eligibility = isPreview
    ? { eligible: true, reason: "live" as const }
    : isAdActiveForVisitor(block, { isMobileViewport });

  const recordAdEvent = (eventType: "impression" | "click") => {
    if (isPreview || !block?.id) return;
    try {
      fetch(`/api/html-blocks/${encodeURIComponent(block.id)}/event`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventType }),
        keepalive: true,
      }).catch(() => {});
    } catch {}
  };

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
        recordAdEvent("click");
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [channelId, isPreview, block.id]);

  // Track impression once per session per ad block when visible in viewport
  useEffect(() => {
    if (isPreview || !eligibility.eligible || !rawCode.trim() || !block.id) return;
    const sessionKey = `tg_ad_imp_${block.id}`;
    try {
      if (sessionStorage.getItem(sessionKey) === "1") return;
    } catch {}

    const markImpression = () => {
      try {
        if (sessionStorage.getItem(sessionKey) === "1") return;
        sessionStorage.setItem(sessionKey, "1");
      } catch {}
      recordAdEvent("impression");
    };

    const target = containerRef.current;
    if (typeof IntersectionObserver !== "undefined" && target) {
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            markImpression();
            obs.disconnect();
          }
        },
        { threshold: 0.25 }
      );
      obs.observe(target);
      return () => obs.disconnect();
    }

    const timer = window.setTimeout(markImpression, 800);
    return () => window.clearTimeout(timer);
  }, [block.id, eligibility.eligible, isPreview, rawCode]);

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

  return (
    <div
      ref={containerRef}
      className={`html-block-render-frame reset-styles w-full overflow-hidden rounded-2xl ${className}`}
      id={`html-block-rendered-${block.id}`}
      data-ad-provider={provider}
    >
      {hasRenderError ? (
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
      ) : (
        <iframe
          key={channelId}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms"
          srcDoc={srcDoc}
          style={{ height: `${frameHeight}px`, minHeight: "60px" }}
          className="w-full border-0 block transition-[height] duration-150 bg-transparent"
          title={block.title || "Sponsored Advertisement"}
          referrerPolicy="strict-origin-when-cross-origin"
        />
      )}
    </div>
  );
}
