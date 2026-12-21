import React, { useEffect, useMemo, useState } from "react";
import { Clock } from "lucide-react";

interface GreetingUserLike {
  displayName?: string | null;
  email?: string | null;
}

interface GreetingClockCardProps {
  userProfile?: GreetingUserLike | null;
  className?: string;
}

const IANA_STANDARD_ABBR: Record<string, string> = {
  "Africa/Lagos": "WAT",
  "Africa/Luanda": "WAT",
  "Africa/Kinshasa": "WAT",
  "Africa/Douala": "WAT",
  "Africa/Niamey": "WAT",
  "Africa/Porto-Novo": "WAT",
  "Africa/Libreville": "WAT",
  "Africa/Malabo": "WAT",
  "Africa/Ndjamena": "WAT",
  "Africa/Bangui": "WAT",
  "Africa/Brazzaville": "WAT",
  "Africa/Accra": "GMT",
  "Africa/Abidjan": "GMT",
  "Africa/Dakar": "GMT",
  "Africa/Bamako": "GMT",
  "Africa/Banjul": "GMT",
  "Africa/Conakry": "GMT",
  "Africa/Freetown": "GMT",
  "Africa/Lome": "GMT",
  "Africa/Monrovia": "GMT",
  "Africa/Johannesburg": "SAST",
  "Africa/Gaborone": "CAT",
  "Africa/Harare": "CAT",
  "Africa/Lusaka": "CAT",
  "Africa/Maputo": "CAT",
  "Africa/Blantyre": "CAT",
  "Africa/Kigali": "CAT",
  "Africa/Bujumbura": "CAT",
  "Africa/Khartoum": "CAT",
  "Africa/Nairobi": "EAT",
  "Africa/Addis_Ababa": "EAT",
  "Africa/Dar_es_Salaam": "EAT",
  "Africa/Kampala": "EAT",
  "Africa/Mogadishu": "EAT",
  "Africa/Cairo": "EET",
  "Africa/Tripoli": "EET",
  "Africa/Algiers": "CET",
  "Africa/Tunis": "CET",
  "Asia/Dubai": "GST",
  "Asia/Kolkata": "IST",
  "Asia/Calcutta": "IST",
  "Asia/Karachi": "PKT",
  "Asia/Dhaka": "BST",
  "Asia/Singapore": "SGT",
  "Asia/Kuala_Lumpur": "MYT",
  "Asia/Manila": "PHT",
  "Asia/Hong_Kong": "HKT",
  "Asia/Shanghai": "CST",
  "Asia/Tokyo": "JST",
  "Asia/Seoul": "KST",
  "Asia/Riyadh": "AST",
  "Asia/Qatar": "AST",
  "Europe/Istanbul": "TRT",
  "Europe/Moscow": "MSK",
};

const OFFSET_FALLBACK_ABBR: Record<number, string> = {
  0: "UTC",
};

/**
 * Returns the localized greeting based on a 24-hour local hour (0-23).
 * - 12:00 AM – 11:59 AM: Good Morning
 * - 12:00 PM – 4:59 PM: Good Afternoon
 * - 5:00 PM – 11:59 PM: Good Evening
 */
export function getGreetingForHour(hour24: number): string {
  if (hour24 >= 0 && hour24 < 12) return "Good Morning";
  if (hour24 >= 12 && hour24 < 17) return "Good Afternoon";
  return "Good Evening";
}

/**
 * Extracts a clean first name from the authenticated user's profile.
 * Returns an empty string when no usable personal name is available.
 */
export function extractFirstName(userProfile?: GreetingUserLike | null): string {
  const rawName = String(userProfile?.displayName || "").trim();
  if (!rawName) return "";

  const firstToken = rawName.split(/\s+/)[0]?.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9'-]+$/g, "") || "";
  if (!firstToken) return "";

  const lower = firstToken.toLowerCase();
  if (lower === "user" || lower === "guest" || lower === "anonymous") {
    return "";
  }

  // Capitalize first letter only if the token is all lowercase
  if (firstToken === lower) {
    return firstToken.charAt(0).toUpperCase() + firstToken.slice(1);
  }
  return firstToken;
}

/**
 * Resolves the 0-23 hour in the device's local timezone (or explicit IANA timezone).
 */
export function getHourInTimeZone(date: Date, timeZone?: string): number {
  if (!timeZone) return date.getHours();
  try {
    const hourStr = new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      hour12: false,
      timeZone,
    }).format(date);
    const parsed = parseInt(hourStr, 10);
    return Number.isFinite(parsed) ? parsed % 24 : date.getHours();
  } catch {
    return date.getHours();
  }
}

/**
 * Formats a date as e.g. "Monday, December 21, 2026".
 */
export function formatFullDate(date: Date, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
      ...(timeZone ? { timeZone } : {}),
    }).format(date);
  } catch {
    return date.toDateString();
  }
}

/**
 * Formats a live clock time as e.g. "7:35:46 AM".
 */
export function formatLiveClock(date: Date, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
      ...(timeZone ? { timeZone } : {}),
    })
      .format(date)
      .replace(/[\u202f\u00a0]/g, " ");
  } catch {
    return date.toLocaleTimeString("en-US");
  }
}

/**
 * Formats a signed UTC offset in minutes into e.g. "UTC+1", "UTC-8", "UTC+5:30", or "UTC+0".
 */
export function formatUtcOffset(offsetMinutesEast: number): string {
  if (offsetMinutesEast === 0) return "UTC+0";
  const sign = offsetMinutesEast > 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutesEast);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return mins === 0 ? `UTC${sign}${hours}` : `UTC${sign}${hours}:${String(mins).padStart(2, "0")}`;
}

/**
 * Computes the UTC offset (in minutes east of UTC) for a given Date and IANA timezone.
 */
export function getOffsetMinutesForTimeZone(date: Date, timeZone?: string): number {
  if (!timeZone) {
    return -date.getTimezoneOffset();
  }
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "shortOffset",
    }).formatToParts(date);
    const tzPart = parts.find((p) => p.type === "timeZoneName")?.value || "";
    const match = tzPart.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/i);
    if (match) {
      const sign = match[1] === "-" ? -1 : 1;
      const hrs = parseInt(match[2], 10);
      const mins = match[3] ? parseInt(match[3], 10) : 0;
      return sign * (hrs * 60 + mins);
    }
    if (/^(GMT|UTC)$/i.test(tzPart.trim())) {
      return 0;
    }
  } catch {
    // Fall through to local offset
  }
  return -date.getTimezoneOffset();
}

/**
 * Returns a human-friendly timezone abbreviation and UTC offset for the user's timezone.
 * Example (Nigeria / Africa/Lagos): "WAT (UTC+1)"
 */
export function getTimezoneLabel(date: Date, explicitTimeZone?: string): string {
  let timeZone = explicitTimeZone;
  if (!timeZone) {
    try {
      timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
    } catch {
      timeZone = undefined;
    }
  }

  const offsetMinutes = getOffsetMinutesForTimeZone(date, timeZone);
  const offsetText = formatUtcOffset(offsetMinutes);

  let shortAbbr = "";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "short",
    }).formatToParts(date);
    shortAbbr = (parts.find((p) => p.type === "timeZoneName")?.value || "").trim();
  } catch {
    shortAbbr = "";
  }

  const isNumericOffsetAbbr = /^(GMT|UTC)[+-]\d/i.test(shortAbbr);
  let resolvedAbbr = !isNumericOffsetAbbr && shortAbbr ? shortAbbr : "";

  if (!resolvedAbbr && timeZone && IANA_STANDARD_ABBR[timeZone]) {
    resolvedAbbr = IANA_STANDARD_ABBR[timeZone];
  }

  if (!resolvedAbbr && offsetMinutes in OFFSET_FALLBACK_ABBR) {
    resolvedAbbr = OFFSET_FALLBACK_ABBR[offsetMinutes];
  }

  if (resolvedAbbr) {
    return `${resolvedAbbr} (${offsetText})`;
  }

  return offsetText;
}

const GreetingClockCard: React.FC<GreetingClockCardProps> = React.memo(({ userProfile, className = "" }) => {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const tick = () => setNow(new Date());
    const intervalId = window.setInterval(tick, 1000);

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        tick();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  const firstName = useMemo(
    () => extractFirstName(userProfile),
    [userProfile?.displayName, userProfile?.email]
  );

  const hour = now.getHours();
  const greetingBase = getGreetingForHour(hour);
  const greetingText = firstName ? `${greetingBase}, ${firstName}` : greetingBase;
  const dateText = formatFullDate(now);
  const timeText = formatLiveClock(now);
  const timezoneText = getTimezoneLabel(now);

  return (
    <section
      aria-label="Greeting, current date and live local time"
      id="greeting-clock-card"
      className={`relative overflow-hidden bg-gradient-to-b from-violet-50/90 via-white to-white dark:from-violet-950/35 dark:via-slate-900 dark:to-slate-900 rounded-2xl sm:rounded-3xl border border-violet-100/90 dark:border-slate-800 shadow-[0_2px_18px_-6px_rgba(76,29,149,0.12)] dark:shadow-none px-5 py-5 sm:px-7 sm:py-6 ${className}`}
    >
      <div className="space-y-1.5 min-w-0">
        <h2
          id="greeting-heading"
          className="text-2xl sm:text-[26px] font-extrabold tracking-tight text-slate-900 dark:text-white leading-snug break-words"
        >
          {greetingText}
        </h2>

        <p
          id="greeting-date"
          className="text-sm sm:text-[15px] font-medium text-slate-500 dark:text-slate-400"
        >
          {dateText}
        </p>

        <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <div className="inline-flex items-center gap-1.5 text-violet-700 dark:text-violet-400">
            <Clock
              className="h-4 w-4 sm:h-[18px] sm:w-[18px] shrink-0 text-violet-700 dark:text-violet-400"
              strokeWidth={2.25}
              aria-hidden="true"
            />
            <time
              id="greeting-clock-time"
              dateTime={now.toISOString()}
              className="text-base sm:text-lg font-bold tracking-tight tabular-nums whitespace-nowrap"
            >
              {timeText}
            </time>
          </div>

          <span
            id="greeting-timezone"
            className="text-xs sm:text-sm font-semibold text-violet-600/85 dark:text-violet-300/90 whitespace-nowrap"
          >
            {timezoneText}
          </span>
        </div>
      </div>
    </section>
  );
});

GreetingClockCard.displayName = "GreetingClockCard";

export default GreetingClockCard;
