import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  resolveCountdownBackgroundStyle,
  sanitizeBrandingUrl,
  sanitizeCountdownImageUrl,
} from "../lib/countdownPresets";

interface PublicCountdownData {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: string;
  targetDate: string;
  timezone: string;
  completionMessage: string;
  theme: "dark" | "light";
  gradientPreset: string;
  customGradient: string;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  backgroundImageUrl: string;
  showBranding: boolean;
  brandingText: string;
  brandingUrl: string;
  version: number;
  updatedAt: string;
  serverNow?: string;
}

function formatCountdownTargetDate(iso: string, tz: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso || "";
    const opts: Intl.DateTimeFormatOptions = {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    };
    if (tz && tz !== "UTC") {
      try {
        return `${new Intl.DateTimeFormat(undefined, { ...opts, timeZone: tz }).format(d)} (${tz})`;
      } catch {}
    }
    return new Intl.DateTimeFormat(undefined, opts).format(d);
  } catch {
    return iso || "";
  }
}

export default function StoreHomepageCountdown({
  disabled = false,
}: {
  disabled?: boolean;
}) {
  const [countdown, setCountdown] = useState<PublicCountdownData | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const clockOffsetRef = useRef<number>(0);

  const loadActiveCountdown = useCallback(async () => {
    if (typeof window === "undefined" || disabled) return;
    try {
      const host = window.location.hostname || "";
      const res = await fetch(
        `/api/countdowns/public/active?host=${encodeURIComponent(host)}`,
        {
          method: "GET",
          cache: "no-store",
        }
      );
      if (!res.ok) {
        if (res.status === 404 || res.status === 403) {
          setCountdown(null);
        }
        return;
      }
      const data = await res.json().catch(() => null);
      if (!data?.success || !data.countdown) {
        setCountdown(null);
        return;
      }
      if (data.serverNow) {
        const srvMs = Date.parse(String(data.serverNow));
        if (Number.isFinite(srvMs)) {
          clockOffsetRef.current = srvMs - Date.now();
        }
      }
      setCountdown(data.countdown);
      setNowMs(Date.now() + clockOffsetRef.current);
    } catch {
      // Keep storefront resilient if offline
    }
  }, [disabled]);

  useEffect(() => {
    if (disabled) {
      setCountdown(null);
      return;
    }
    loadActiveCountdown();

    let lastCdFetchMs = Date.now();
    const pollId = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      lastCdFetchMs = Date.now();
      loadActiveCountdown();
    }, 300000);
    const onVisibility = () => {
      if (!document.hidden && Date.now() - lastCdFetchMs >= 120000) {
        lastCdFetchMs = Date.now();
        loadActiveCountdown();
      }
    };
    const onUpdated = () => {
      lastCdFetchMs = Date.now();
      loadActiveCountdown();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("tonygists:countdown-updated", onUpdated);

    return () => {
      window.clearInterval(pollId);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("tonygists:countdown-updated", onUpdated);
    };
  }, [disabled, loadActiveCountdown]);

  useEffect(() => {
    if (!countdown) return;
    const tickId = window.setInterval(() => {
      setNowMs(Date.now() + clockOffsetRef.current);
    }, 1000);
    return () => window.clearInterval(tickId);
  }, [countdown]);

  const timeParts = useMemo(() => {
    if (!countdown) {
      return { completed: false, days: "0", hours: "00", minutes: "00", seconds: "00" };
    }
    const targetMs = Date.parse(countdown.targetDate || "");
    const diff = Number.isFinite(targetMs) ? targetMs - nowMs : 0;
    if (diff <= 0) {
      return { completed: true, days: "0", hours: "00", minutes: "00", seconds: "00" };
    }
    const totalSec = Math.floor(diff / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;
    return {
      completed: false,
      days: String(days),
      hours: String(hours).padStart(2, "0"),
      minutes: String(minutes).padStart(2, "0"),
      seconds: String(seconds).padStart(2, "0"),
    };
  }, [countdown, nowMs]);

  if (disabled || !countdown) {
    return null;
  }

  const visual = resolveCountdownBackgroundStyle({
    theme: countdown.theme,
    gradientPreset: countdown.gradientPreset,
    customGradient: countdown.customGradient,
    backgroundColor: countdown.backgroundColor,
    textColor: countdown.textColor,
    accentColor: countdown.accentColor,
  });

  const safeImg = sanitizeCountdownImageUrl(countdown.backgroundImageUrl);
  const safeBrandUrl = sanitizeBrandingUrl(countdown.brandingUrl);
  const formattedDate = formatCountdownTargetDate(countdown.targetDate, countdown.timezone);

  return (
    <section
      id="store-homepage-countdown"
      aria-label={countdown.title || "Live Event Countdown"}
      className="relative w-full max-w-full rounded-3xl overflow-hidden shadow-xl border border-white/15 dark:border-white/10 transition-all"
      style={{
        background: visual.background,
        color: visual.textColor,
      }}
    >
      {safeImg && (
        <>
          <img
            src={safeImg}
            alt=""
            loading="lazy"
            className="absolute inset-0 w-full h-full object-cover opacity-30 pointer-events-none"
          />
          <div
            className={`absolute inset-0 pointer-events-none ${
              visual.isLight
                ? "bg-gradient-to-b from-white/35 to-white/55"
                : "bg-gradient-to-b from-slate-950/25 to-slate-950/50"
            }`}
          />
        </>
      )}

      <div className="relative z-10 p-5 sm:p-8 flex flex-col items-center text-center gap-4 sm:gap-5">
        {countdown.category && (
          <span
            className={`inline-flex items-center px-3.5 py-1 rounded-full text-[11px] font-black uppercase tracking-widest ${
              visual.isLight ? "bg-slate-900/10" : "bg-white/15 backdrop-blur-md"
            }`}
            style={{ color: visual.accentColor }}
          >
            {countdown.category}
          </span>
        )}

        <div className="space-y-1.5 max-w-2xl">
          <h2 className="text-xl sm:text-3xl font-black tracking-tight leading-tight">
            {countdown.title}
          </h2>
          {countdown.description && (
            <p className="text-xs sm:text-sm opacity-90 leading-relaxed font-medium">
              {countdown.description}
            </p>
          )}
        </div>

        {timeParts.completed ? (
          <div
            className={`w-full max-w-xl rounded-2xl px-5 py-4 font-extrabold text-base sm:text-lg border backdrop-blur-md ${
              visual.isLight
                ? "bg-white/80 border-slate-900/10"
                : "bg-slate-950/35 border-white/20"
            }`}
            style={{ color: visual.accentColor }}
          >
            {countdown.completionMessage || "The countdown has ended!"}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4 w-full max-w-2xl">
            {[
              { label: "Days", value: timeParts.days },
              { label: "Hours", value: timeParts.hours },
              { label: "Minutes", value: timeParts.minutes },
              { label: "Seconds", value: timeParts.seconds },
            ].map((unit) => (
              <div
                key={unit.label}
                className={`rounded-2xl py-3.5 sm:py-4 px-2 flex flex-col items-center justify-center border backdrop-blur-md min-w-0 ${
                  visual.isLight
                    ? "bg-white/75 border-slate-900/10"
                    : "bg-slate-950/35 border-white/20"
                }`}
              >
                <span
                  className="text-2xl sm:text-4xl font-black tabular-nums leading-none tracking-tight transition-transform duration-200"
                  style={{ color: visual.accentColor }}
                >
                  {unit.value}
                </span>
                <span className="mt-1.5 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-widest opacity-85">
                  {unit.label}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-4 text-xs opacity-90 pt-0.5">
          {formattedDate && <span className="font-semibold">{formattedDate}</span>}
          {countdown.showBranding && (
            <a
              href={safeBrandUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`px-3 py-1 rounded-full font-bold text-[11px] border transition-opacity hover:opacity-85 ${
                visual.isLight
                  ? "bg-slate-900/5 border-slate-900/15"
                  : "bg-white/15 border-white/20"
              }`}
            >
              {countdown.brandingText || "Powered by Tonygists"}
            </a>
          )}
        </div>
      </div>
    </section>
  );
}
