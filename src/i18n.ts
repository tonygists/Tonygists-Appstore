import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { DICTIONARIES } from './locales';

export interface LanguageOption {
  code: string;
  badge: string;
  name: string;
  flag: string;
}

export const LANGUAGES: LanguageOption[] = [
  { code: "en", badge: "EN", name: "English", flag: "🇬🇧" },
  { code: "fr", badge: "FR", name: "French", flag: "🇫🇷" },
  { code: "es", badge: "ES", name: "Spanish", flag: "🇪🇸" },
  { code: "yo", badge: "YO", name: "Yoruba", flag: "🇳🇬" },
  { code: "edo", badge: "EDO", name: "Edo", flag: "🇳🇬" },
  { code: "ig", badge: "IG", name: "Igbo", flag: "🇳🇬" },
  { code: "ha", badge: "HA", name: "Hausa", flag: "🇳🇬" },
  { code: "pcm", badge: "PCM", name: "Pidgin English", flag: "🇳🇬" },
  { code: "pt", badge: "PT", name: "Portuguese", flag: "🇵🇹" },
  { code: "ar", badge: "AR", name: "Arabic", flag: "🇸🇦" },
  { code: "tiv", badge: "TIV", name: "Tiv", flag: "🇳🇬" },
  { code: "efi", badge: "EFI", name: "Efik", flag: "🇳🇬" },
  { code: "ful", badge: "FUL", name: "Fulfulde", flag: "🇳🇬" },
  { code: "kau", badge: "KAU", name: "Kanuri", flag: "🇳🇬" }
];

export function normalizeLangCode(code: string): string {
  const normalized = (code || "en").toLowerCase().split("-")[0];
  if (normalized === "bin") return "edo";
  if (normalized === "fuv") return "ful";
  if (normalized === "kr") return "kau";
  return normalized;
}

export function getLangBadge(code: string): string {
  const normalized = normalizeLangCode(code);
  const match = LANGUAGES.find(l => l.code === normalized);
  return match ? match.badge : normalized.slice(0, 3).toUpperCase();
}

export { DICTIONARIES };

/**
 * High-performance string translator with case-insensitive, trimmed, and composite pattern fallback
 */
export function translateText(rawText: string, targetLang: string): string {
  if (!rawText || !targetLang) return rawText;
  const lang = normalizeLangCode(targetLang);
  if (lang === "en") return rawText;

  const dict = DICTIONARIES[lang];
  if (!dict) return rawText;

  // 1. Exact match
  if (dict[rawText]) return dict[rawText];

  // 2. Trimmed match with whitespace preservation
  const trimmed = rawText.trim();
  if (dict[trimmed]) {
    const leadMatch = rawText.match(/^\s+/);
    const trailMatch = rawText.match(/\s+$/);
    const lead = leadMatch ? leadMatch[0] : "";
    const trail = trailMatch ? trailMatch[0] : "";
    return `${lead}${dict[trimmed]}${trail}`;
  }

  // 3. Case-insensitive lookup cache
  const lower = trimmed.toLowerCase();
  for (const [k, v] of Object.entries(dict)) {
    if (k.toLowerCase() === lower) {
      const leadMatch = rawText.match(/^\s+/);
      const trailMatch = rawText.match(/\s+$/);
      const lead = leadMatch ? leadMatch[0] : "";
      const trail = trailMatch ? trailMatch[0] : "";
      return `${lead}${v}${trail}`;
    }
  }

  // 4. Common composite UI pattern translations:
  // "X Apps found"
  const appsFoundMatch = trimmed.match(/^([\d,]+)\s+Apps?\s+found$/i);
  if (appsFoundMatch && dict["Apps found"]) {
    return `${appsFoundMatch[1]} ${dict["Apps found"]}`;
  }

  // "X downloads" or "X Downloads"
  const dlMatch = trimmed.match(/^([\d,]+|\d+k|\d+m)\+?\s+downloads?$/i);
  if (dlMatch && dict["downloads"]) {
    const plus = trimmed.includes("+") ? "+" : "";
    return `${dlMatch[1]}${plus} ${dict["downloads"]}`;
  }

  // "X dl"
  const dlShortMatch = trimmed.match(/^([\d,]+)\s+dl$/i);
  if (dlShortMatch && dict["dl"]) {
    return `${dlShortMatch[1]} ${dict["dl"]}`;
  }

  // "X views" or "X Views"
  const viewMatch = trimmed.match(/^([\d,]+|\d+k|\d+m)\s+views?$/i);
  if (viewMatch && dict["Page Views"]) {
    return `${viewMatch[1]} ${dict["Page Views"].toLowerCase()}`;
  }

  // "Time Horizon: X"
  if (trimmed.startsWith("Time Horizon:")) {
    const rest = trimmed.replace("Time Horizon:", "").trim();
    const thTrans = dict["Time Horizon:"] || dict["Time Horizon"] || "Période :";
    const restTrans = dict[rest] || rest;
    return `${thTrans} ${restTrans}`;
  }

  // "Showing X of Y"
  const showMatch = trimmed.match(/^Showing\s+(\d+)\s+of\s+(\d+)\s+(results|apps)$/i);
  if (showMatch) {
    const showing = dict["Showing"] || "Showing";
    const ofWord = dict["of"] || "of";
    const noun = dict[showMatch[3].toLowerCase()] || showMatch[3];
    return `${showing} ${showMatch[1]} ${ofWord} ${showMatch[2]} ${noun}`;
  }

  // "Verified Android Applications (X)"
  const verifiedAppsMatch = trimmed.match(/^Verified Android Applications\s*\((\d+)\)$/i);
  if (verifiedAppsMatch && dict["Verified Android Applications"]) {
    return `${dict["Verified Android Applications"]} (${verifiedAppsMatch[1]})`;
  }

  // "What's New in Version X"
  const whatsNewMatch = trimmed.match(/^What's New in Version\s+(.+)$/i);
  if (whatsNewMatch && dict["What's New in Version"]) {
    return `${dict["What's New in Version"]} ${whatsNewMatch[1]}`;
  }

  // "More Apps from X"
  const moreAppsMatch = trimmed.match(/^More Apps from\s+(.+)$/i);
  if (moreAppsMatch && dict["More Apps from"]) {
    return `${dict["More Apps from"]} ${moreAppsMatch[1]}`;
  }

  // "Version X"
  if (/^Version\s+\S+/i.test(trimmed)) {
    const ver = dict["Version"] || "Version";
    const num = trimmed.replace(/^Version\s+/i, "");
    return `${ver} ${num}`;
  }

  return rawText;
}

// Build i18next resources object from DICTIONARIES
const resources: Record<string, { translation: Record<string, string> }> = {
  en: {
    translation: {
      signin: "Sign In",
      signout: "Sign Out",
      admin: "Admin Console",
      wishlist: "Your Wishlist",
      downloads: "downloads",
      dl: "downloads",
      search: "Search apps, games, utilities...",
      "Apps found": "Apps found",
      "apps (Page": "apps (Page",
      copyright: "© 2026 Tonygists App Store • Operated by Tonygists Media and Tech Hub."
    }
  }
};

for (const [langCode, dict] of Object.entries(DICTIONARIES)) {
  resources[langCode] = { translation: dict };
}

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: 'en',
    debug: false,
    interpolation: {
      escapeValue: false,
    },
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
      lookupLocalStorage: 'i18nextLng'
    }
  });

export default i18n;
