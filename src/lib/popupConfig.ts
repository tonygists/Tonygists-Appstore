import type { PopupActionType, PopupDisplayFrequency, PopupStatus, WebsitePopup } from "../types";

export const DEFAULT_POPUP_BANNER_URL = "/assets/promo-popup-banner.jpg";

export interface PopupFontOption {
  id: string;
  label: string;
  cssFamily: string;
}

export const POPUP_FONT_FAMILIES: PopupFontOption[] = [
  {
    id: "Plus Jakarta Sans",
    label: "Plus Jakarta Sans (Modern Sans)",
    cssFamily: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
  },
  {
    id: "Outfit",
    label: "Outfit (Editorial Display)",
    cssFamily: "'Outfit', 'Plus Jakarta Sans', sans-serif",
  },
  {
    id: "DM Sans",
    label: "DM Sans (Clean Geometric)",
    cssFamily: "'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif",
  },
  {
    id: "Poppins",
    label: "Poppins (Bold Promo)",
    cssFamily: "'Poppins', 'Plus Jakarta Sans', sans-serif",
  },
  {
    id: "Playfair Display",
    label: "Playfair Display (Luxury Serif)",
    cssFamily: "'Playfair Display', Georgia, serif",
  },
  {
    id: "System UI",
    label: "System UI (Native)",
    cssFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
];

export const POPUP_DISPLAY_FREQUENCY_OPTIONS: Array<{
  value: PopupDisplayFrequency;
  label: string;
  description: string;
}> = [
  {
    value: "once_per_session",
    label: "Once per session",
    description: "Shows once per browser session until the visitor closes the tab or session.",
  },
  {
    value: "once_per_visitor",
    label: "Once per visitor",
    description: "Remembers dismissal in browser storage so repeat visitors are not interrupted.",
  },
  {
    value: "every_visit",
    label: "Every page visit",
    description: "Displays each time a visitor loads the public website.",
  },
];

export const DEFAULT_POPUP_DRAFT: Omit<
  WebsitePopup,
  "id" | "createdAt" | "updatedAt" | "version" | "createdBy" | "updatedBy" | "publishedAt"
> = {
  title: "Holiday App Store Exclusive",
  businessName: "Tonygists App Store",
  headline: "Unlock Premium Android Apps & Festive Deals",
  description:
    "Discover verified releases, faster direct APK downloads, and exclusive seasonal perks crafted for your mobile experience.",
  bannerImage: DEFAULT_POPUP_BANNER_URL,
  bannerImageKey: "",
  logo: "",
  logoKey: "",
  buttonText: "Explore Featured Apps",
  buttonActionType: "website",
  buttonDestination: "https://appstore.tonygists.name.ng",
  emailSubject: "Inquiry from Tonygists App Store",
  popupStatus: "draft",
  displayDelay: 2,
  displayFrequency: "once_per_session",
  startDate: null,
  endDate: null,
  backgroundColor: "#ffffff",
  buttonColor: "#4f46e5",
  buttonTextColor: "#ffffff",
  textColor: "#0f172a",
  fontFamily: "Plus Jakarta Sans",
  borderRadius: 24,
  popupWidth: 560,
  popupMaxHeight: 90,
  overlayOpacity: 68,
  showBusinessHeader: true,
  openInNewTab: true,
  closeOnBackdrop: true,
  closeOnEscape: true,
};

const SAFE_COLOR_RE =
  /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/;

export function sanitizeCssColor(value: unknown, fallback: string): string {
  const clean = String(value ?? "").trim();
  if (!clean) return fallback;
  return SAFE_COLOR_RE.test(clean) ? clean : fallback;
}

export function sanitizeFontFamily(value: unknown, fallback = "Plus Jakarta Sans"): string {
  const clean = String(value ?? "").trim();
  const matched = POPUP_FONT_FAMILIES.find((f) => f.id.toLowerCase() === clean.toLowerCase());
  return matched ? matched.id : fallback;
}

export function resolveFontCssStack(fontId?: string | null): string {
  const clean = String(fontId || "").trim().toLowerCase();
  const matched = POPUP_FONT_FAMILIES.find((f) => f.id.toLowerCase() === clean);
  return matched ? matched.cssFamily : POPUP_FONT_FAMILIES[0].cssFamily;
}

export function clampPopupNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function normalizePopupStatus(val: unknown, fallback: PopupStatus = "draft"): PopupStatus {
  const lower = String(val ?? "").trim().toLowerCase();
  if (lower === "published" || lower === "draft" || lower === "disabled") {
    return lower;
  }
  return fallback;
}

export function normalizeDisplayFrequency(
  val: unknown,
  fallback: PopupDisplayFrequency = "once_per_session"
): PopupDisplayFrequency {
  const lower = String(val ?? "").trim().toLowerCase();
  if (lower === "once_per_session" || lower === "once_per_visitor" || lower === "every_visit") {
    return lower;
  }
  return fallback;
}

export function normalizeActionType(val: unknown, fallback: PopupActionType = "website"): PopupActionType {
  const lower = String(val ?? "").trim().toLowerCase();
  if (lower === "website" || lower === "email" || lower === "phone") {
    return lower;
  }
  return fallback;
}

export function sanitizePopupImageUrl(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (/[\r\n"'<>\\]/.test(raw)) return "";
  if (/^(javascript|vbscript|data:text\/html)/i.test(raw)) return "";
  if (raw.startsWith("/uploads/") || raw.startsWith("/assets/")) {
    return raw;
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[a-zA-Z0-9+/=]+$/i.test(raw)) {
    return raw.length <= 1_800_000 ? raw : "";
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {}
  return "";
}

export function sanitizeButtonDestination(
  actionType: PopupActionType,
  rawDestination: unknown
): { valid: boolean; sanitized: string; error?: string } {
  const raw = String(rawDestination ?? "").trim();
  if (!raw) {
    return { valid: false, sanitized: "", error: "Button destination is required." };
  }
  if (/[\r\n<>]/.test(raw) || /^(javascript|vbscript|data):/i.test(raw)) {
    return { valid: false, sanitized: "", error: "Unsafe or unsupported destination URI." };
  }

  if (actionType === "website") {
    let candidate = raw;
    if (!/^https?:\/\//i.test(candidate)) {
      if (candidate.startsWith("/") && !candidate.startsWith("//")) {
        return { valid: true, sanitized: candidate };
      }
      if (/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:[/?#].*)?$/i.test(candidate)) {
        candidate = `https://${candidate}`;
      } else {
        return {
          valid: false,
          sanitized: "",
          error: "Enter a valid http(s) website URL (for example, https://appstore.tonygists.name.ng).",
        };
      }
    }
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return { valid: false, sanitized: "", error: "Website link must use http:// or https://." };
      }
      return { valid: true, sanitized: parsed.toString() };
    } catch {
      return { valid: false, sanitized: "", error: "Enter a valid website URL." };
    }
  }

  if (actionType === "email") {
    const cleanEmail = raw.replace(/^mailto:/i, "").split("?")[0].trim();
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(cleanEmail)) {
      return { valid: false, sanitized: "", error: "Enter a valid email address." };
    }
    return { valid: true, sanitized: cleanEmail };
  }

  if (actionType === "phone") {
    const cleanPhone = raw.replace(/^tel:/i, "").trim();
    const digitsOnly = cleanPhone.replace(/\D/g, "");
    if (!/^[+\d()\s.-]{6,26}$/.test(cleanPhone) || digitsOnly.length < 6 || digitsOnly.length > 18) {
      return {
        valid: false,
        sanitized: "",
        error: "Enter a valid phone number (for example, +2348000000000).",
      };
    }
    const normalized = cleanPhone.startsWith("+") ? `+${digitsOnly}` : digitsOnly;
    return { valid: true, sanitized: normalized };
  }

  return { valid: false, sanitized: "", error: "Unsupported button action type." };
}

export function buildPopupActionHref(
  actionType: PopupActionType,
  destination: string,
  emailSubject?: string | null
): string {
  const checked = sanitizeButtonDestination(actionType, destination);
  if (!checked.valid) return "#";

  if (actionType === "website") {
    return checked.sanitized;
  }
  if (actionType === "email") {
    const subj = String(emailSubject || "").trim();
    return subj
      ? `mailto:${checked.sanitized}?subject=${encodeURIComponent(subj)}`
      : `mailto:${checked.sanitized}`;
  }
  if (actionType === "phone") {
    return `tel:${checked.sanitized}`;
  }
  return "#";
}
