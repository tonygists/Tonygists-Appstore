import type { CountdownCategory, CountdownGradientPreset, CountdownThemeMode } from "../types";

export const COUNTDOWN_CATEGORIES: CountdownCategory[] = [
  "Christmas",
  "New Year",
  "Easter",
  "Birthdays",
  "Wedding anniversaries",
  "Church programmes",
  "Conferences",
  "Product launches",
  "School examinations",
  "Special occasions",
  "Custom events",
];

export interface GradientPresetMeta {
  id: CountdownGradientPreset;
  label: string;
  description: string;
  darkBackground: string;
  lightBackground: string;
  defaultAccentDark: string;
  defaultAccentLight: string;
  swatches: string[];
}

export const COUNTDOWN_GRADIENT_PRESETS: GradientPresetMeta[] = [
  {
    id: "blue-purple",
    label: "Electric Blue & Purple",
    description: "Deep cobalt blue flowing into luminous violet and cyan",
    darkBackground: "linear-gradient(135deg, #0f172a 0%, #1d4ed8 38%, #6d28d9 72%, #0891b2 100%)",
    lightBackground: "linear-gradient(135deg, #eff6ff 0%, #dbeafe 40%, #ede9fe 78%, #e0f2fe 100%)",
    defaultAccentDark: "#38bdf8",
    defaultAccentLight: "#4f46e5",
    swatches: ["#1d4ed8", "#6d28d9", "#0891b2"],
  },
  {
    id: "purple-pink",
    label: "Royal Purple & Pink",
    description: "Vibrant orchid purple blending into radiant rose magenta",
    darkBackground: "linear-gradient(135deg, #1e1b4b 0%, #7c3aed 40%, #db2777 78%, #f43f5e 100%)",
    lightBackground: "linear-gradient(135deg, #faf5ff 0%, #f3e8ff 42%, #fce7f3 78%, #ffe4e6 100%)",
    defaultAccentDark: "#f472b6",
    defaultAccentLight: "#9333ea",
    swatches: ["#7c3aed", "#db2777", "#f43f5e"],
  },
  {
    id: "pink-orange",
    label: "Sunset Pink & Orange",
    description: "Warm coral sunset glowing into bright tangerine",
    darkBackground: "linear-gradient(135deg, #3b0764 0%, #be185d 35%, #ea580c 74%, #f59e0b 100%)",
    lightBackground: "linear-gradient(135deg, #fdf2f8 0%, #fce7f3 38%, #ffedd5 75%, #fef3c7 100%)",
    defaultAccentDark: "#fb923c",
    defaultAccentLight: "#db2777",
    swatches: ["#be185d", "#ea580c", "#f59e0b"],
  },
  {
    id: "orange-gold",
    label: "Amber Orange & Gold",
    description: "Rich celebratory ember orange and metallic gold shimmer",
    darkBackground: "linear-gradient(135deg, #1c1917 0%, #c2410c 36%, #d97706 72%, #eab308 100%)",
    lightBackground: "linear-gradient(135deg, #fffbeb 0%, #ffedd5 40%, #fef3c7 75%, #fef08a 100%)",
    defaultAccentDark: "#fbbf24",
    defaultAccentLight: "#c2410c",
    swatches: ["#c2410c", "#d97706", "#eab308"],
  },
  {
    id: "blue-gold",
    label: "Midnight Blue & Gold",
    description: "Executive sapphire navy paired with celebratory gold highlights",
    darkBackground: "linear-gradient(135deg, #090d1f 0%, #1e3a8a 42%, #4338ca 72%, #b45309 100%)",
    lightBackground: "linear-gradient(135deg, #f0f9ff 0%, #dbeafe 42%, #fef3c7 82%, #fde68a 100%)",
    defaultAccentDark: "#fbbf24",
    defaultAccentLight: "#1d4ed8",
    swatches: ["#1e3a8a", "#4338ca", "#f59e0b"],
  },
  {
    id: "aurora-spectrum",
    label: "Tonygists Spectrum (All 5)",
    description: "Blue, purple, pink, orange, and gold harmonic festival gradient",
    darkBackground: "linear-gradient(125deg, #1d4ed8 0%, #7c3aed 26%, #ec4899 52%, #f97316 76%, #eab308 100%)",
    lightBackground: "linear-gradient(125deg, #dbeafe 0%, #ede9fe 26%, #fce7f3 52%, #ffedd5 76%, #fef9c3 100%)",
    defaultAccentDark: "#fde047",
    defaultAccentLight: "#7c3aed",
    swatches: ["#2563eb", "#7c3aed", "#ec4899", "#f97316", "#eab308"],
  },
  {
    id: "custom",
    label: "Custom Colors",
    description: "Use custom background color, text color, and accent color",
    darkBackground: "linear-gradient(135deg, #0f172a 0%, #1e293b 100%)",
    lightBackground: "linear-gradient(135deg, #ffffff 0%, #f1f5f9 100%)",
    defaultAccentDark: "#f59e0b",
    defaultAccentLight: "#2563eb",
    swatches: ["#0f172a", "#4f46e5", "#f59e0b"],
  },
];

export const CATEGORY_DEFAULT_PRESETS: Record<
  string,
  {
    gradientPreset: CountdownGradientPreset;
    theme: CountdownThemeMode;
    completionMessage: string;
    sampleTitle: string;
    sampleDescription: string;
  }
> = {
  Christmas: {
    gradientPreset: "orange-gold",
    theme: "dark",
    completionMessage: "Merry Christmas from the Tonygists family!",
    sampleTitle: "Christmas Celebration Countdown",
    sampleDescription: "Counting down every joyful second to Christmas Day.",
  },
  "New Year": {
    gradientPreset: "aurora-spectrum",
    theme: "dark",
    completionMessage: "Happy New Year! Wishing you a remarkable year ahead.",
    sampleTitle: "New Year Countdown",
    sampleDescription: "Get ready to welcome a brand new year in style.",
  },
  Easter: {
    gradientPreset: "blue-gold",
    theme: "light",
    completionMessage: "Happy Easter! Celebrating hope, joy, and renewal.",
    sampleTitle: "Easter Sunday Countdown",
    sampleDescription: "Countdown to our Easter celebration and gathering.",
  },
  Birthdays: {
    gradientPreset: "purple-pink",
    theme: "dark",
    completionMessage: "Happy Birthday! Wishing you joy, health, and success!",
    sampleTitle: "Birthday Celebration Countdown",
    sampleDescription: "The big day is almost here — celebrate with us!",
  },
  "Wedding anniversaries": {
    gradientPreset: "pink-orange",
    theme: "light",
    completionMessage: "Happy Anniversary! Celebrating lasting love and memories.",
    sampleTitle: "Wedding Anniversary Countdown",
    sampleDescription: "Counting the moments to another cherished milestone.",
  },
  "Church programmes": {
    gradientPreset: "blue-purple",
    theme: "dark",
    completionMessage: "The programme has begun! Welcome and join us live.",
    sampleTitle: "Annual Thanksgiving & Revival Service",
    sampleDescription: "Join us live in person or online for a powerful service.",
  },
  Conferences: {
    gradientPreset: "blue-purple",
    theme: "dark",
    completionMessage: "The conference doors are open! Welcome to all attendees.",
    sampleTitle: "Tonygists Creator & Tech Summit",
    sampleDescription: "Keynotes, product showcases, and live networking.",
  },
  "Product launches": {
    gradientPreset: "aurora-spectrum",
    theme: "dark",
    completionMessage: "It is live! Explore the new release on Tonygists Store now.",
    sampleTitle: "Major App Release Launch",
    sampleDescription: "Something fast, secure, and built for you is arriving soon.",
  },
  "School examinations": {
    gradientPreset: "blue-gold",
    theme: "light",
    completionMessage: "Examinations have started. Wishing every student success!",
    sampleTitle: "Final Examinations Countdown",
    sampleDescription: "Stay focused, revise daily, and finish strong.",
  },
  "Special occasions": {
    gradientPreset: "purple-pink",
    theme: "dark",
    completionMessage: "The special moment is finally here!",
    sampleTitle: "Special Celebration Event",
    sampleDescription: "Save the date and share the excitement.",
  },
  "Custom events": {
    gradientPreset: "blue-purple",
    theme: "dark",
    completionMessage: "The countdown is complete!",
    sampleTitle: "Upcoming Featured Event",
    sampleDescription: "Mark your calendar for this upcoming event.",
  },
};

const SAFE_COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/;

export function sanitizeCssColor(value: unknown, fallback: string): string {
  const clean = String(value || "").trim();
  if (!clean) return fallback;
  return SAFE_COLOR_RE.test(clean) ? clean : fallback;
}

export function sanitizeGradientString(value: unknown): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  // Allow only linear-gradient(...) or radial-gradient(...) with hex/rgb/deg/pct tokens (no url(), expression(), ;, {})
  if (raw.length > 280 || /[;{}<>\\]|url\s*\(|expression\s*\(/i.test(raw)) {
    return "";
  }
  if (/^(linear|radial)-gradient\(\s*[#0-9a-zA-Z.,%\s()-]+\)$/.test(raw)) {
    return raw;
  }
  return "";
}

export function sanitizeCountdownImageUrl(value: unknown): string {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/[\r\n"'<>\\()]/.test(raw)) return "";
  if (raw.startsWith("/uploads/")) return raw;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {}
  return "";
}

export function sanitizeBrandingUrl(value: unknown, fallback = "https://appstore.tonygists.name.ng"): string {
  const raw = String(value || "").trim();
  if (!raw) return fallback;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {}
  return fallback;
}

export function normalizeAllowedDomains(input: unknown): string[] {
  const items: string[] = Array.isArray(input)
    ? input.map((v) => String(v || "").trim())
    : String(input || "")
        .split(/[\s,;]+/)
        .map((v) => v.trim());

  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!item) continue;
    let host = item.toLowerCase();
    if (host === "*" || host === "all") {
      return ["*"];
    }
    host = host.replace(/^https?:\/\//i, "").split("/")[0].split(":")[0].trim();
    if (!host) continue;
    if (!/^[a-z0-9*.-]+$/.test(host)) continue;
    if (!seen.has(host)) {
      seen.add(host);
      cleaned.push(host);
    }
  }
  return cleaned.length > 0 ? cleaned : ["*"];
}

export function extractCleanHostname(input?: string | null): string {
  const raw = String(input || "").trim().toLowerCase();
  if (!raw) return "";
  try {
    if (raw.startsWith("http://") || raw.startsWith("https://")) {
      return new URL(raw).hostname.toLowerCase();
    }
  } catch {}
  return raw.replace(/^https?:\/\//i, "").split("/")[0].split(":")[0].trim().toLowerCase();
}

export function isDomainAllowedForCountdown(
  allowedDomains: string[] | undefined | null,
  candidateHostOrOrigin?: string | null
): boolean {
  const list = Array.isArray(allowedDomains) && allowedDomains.length > 0 ? allowedDomains : ["*"];
  if (list.includes("*")) return true;

  const hostname = extractCleanHostname(candidateHostOrOrigin);
  if (!hostname) return false;

  for (const pattern of list) {
    const p = pattern.toLowerCase().trim();
    if (!p) continue;
    if (p === "*") return true;
    if (p === hostname) return true;
    if (p.startsWith("*.")) {
      const root = p.slice(2);
      if (hostname === root || hostname.endsWith(`.${root}`)) {
        return true;
      }
    }
  }
  return false;
}

export function resolveCountdownBackgroundStyle(config: {
  theme?: string;
  gradientPreset?: string;
  customGradient?: string;
  backgroundColor?: string;
  textColor?: string;
  accentColor?: string;
}): {
  background: string;
  textColor: string;
  accentColor: string;
  isLight: boolean;
} {
  const isLight = String(config.theme || "dark").toLowerCase() === "light";
  const presetId = String(config.gradientPreset || "blue-purple");
  const preset = COUNTDOWN_GRADIENT_PRESETS.find((p) => p.id === presetId) || COUNTDOWN_GRADIENT_PRESETS[0];

  const textColor = sanitizeCssColor(config.textColor, isLight ? "#0f172a" : "#ffffff");
  const accentColor = sanitizeCssColor(
    config.accentColor,
    isLight ? preset.defaultAccentLight : preset.defaultAccentDark
  );

  if (presetId === "custom") {
    const customGrad = sanitizeGradientString(config.customGradient);
    const bgCol = sanitizeCssColor(config.backgroundColor, isLight ? "#f8fafc" : "#0f172a");
    return {
      background: customGrad || bgCol,
      textColor,
      accentColor,
      isLight,
    };
  }

  return {
    background: isLight ? preset.lightBackground : preset.darkBackground,
    textColor,
    accentColor,
    isLight,
  };
}
