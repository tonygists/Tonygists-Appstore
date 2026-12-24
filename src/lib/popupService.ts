import type { PopupEffectiveStatus, PopupStatus, WebsitePopup } from "../types";
import { hasUserPermission, normalizeUserRole } from "./permissions";
import {
  clampPopupNumber,
  DEFAULT_POPUP_BANNER_URL,
  normalizeActionType,
  normalizeDisplayFrequency,
  normalizePopupStatus,
  sanitizeButtonDestination,
  sanitizeCssColor,
  sanitizeFontFamily,
  sanitizePopupImageUrl,
} from "./popupConfig";

export interface PopupDbRow {
  id: string;
  title: string;
  business_name: string;
  headline: string;
  description: string;
  banner_image: string;
  banner_image_key: string;
  logo: string;
  logo_key: string;
  button_text: string;
  button_action_type: string;
  button_destination: string;
  email_subject: string;
  popup_status: string;
  display_delay: number;
  display_frequency: string;
  start_date: string | null;
  end_date: string | null;
  background_color: string;
  button_color: string;
  button_text_color: string;
  text_color: string;
  font_family: string;
  border_radius: number;
  popup_width: number;
  popup_max_height: number;
  overlay_opacity: number;
  show_business_header: number;
  open_in_new_tab: number;
  close_on_backdrop: number;
  close_on_escape: number;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  version: number;
}

export interface PopupStorageAdapter {
  listPopups(): Promise<PopupDbRow[]>;
  getPopupById(id: string): Promise<PopupDbRow | null>;
  insertPopup(row: PopupDbRow): Promise<void>;
  updatePopup(row: PopupDbRow): Promise<void>;
  deletePopup(id: string): Promise<void>;
  isAssetKeyReferencedElsewhere?(key: string, excludeId: string): Promise<boolean>;
  deleteR2Key?(key: string): Promise<void>;
  logAudit?(entry: {
    actorId: string;
    actorEmail: string;
    action: string;
    details: string;
  }): Promise<void>;
}

export interface PopupCaller {
  uid: string;
  email: string;
  role: string;
  permissions?: Record<string, any>;
  adminPrivileges?: Record<string, any>;
}

export interface PopupApiResult {
  status: number;
  body?: any;
  headers?: Record<string, string>;
  notModified?: boolean;
}

export function generatePopupId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `pop_${Date.now().toString(36)}_${rand}`;
}

function toValidIsoDate(val: unknown): string | null {
  const raw = String(val ?? "").trim();
  if (!raw) return null;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

export function computeEffectivePopupStatus(
  popup: Pick<WebsitePopup, "popupStatus" | "startDate" | "endDate">,
  nowMs = Date.now()
): PopupEffectiveStatus {
  if (popup.popupStatus === "disabled") return "disabled";
  if (popup.popupStatus === "draft") return "draft";
  if (popup.startDate) {
    const startMs = Date.parse(popup.startDate);
    if (!Number.isFinite(startMs) || startMs > nowMs) {
      return "scheduled";
    }
  }
  if (popup.endDate) {
    const endMs = Date.parse(popup.endDate);
    if (!Number.isFinite(endMs) || endMs <= nowMs) {
      return "expired";
    }
  }
  return "published";
}

export function isPopupCurrentlyActive(popup: WebsitePopup, nowMs = Date.now()): boolean {
  return computeEffectivePopupStatus(popup, nowMs) === "published";
}

export function formatWebsitePopupRow(row: any, nowMs = Date.now()): WebsitePopup | null {
  if (!row || typeof row !== "object") return null;
  const id = String(row.id || "").trim();
  if (!id) return null;

  const actionType = normalizeActionType(row.button_action_type ?? row.buttonActionType, "website");
  const status = normalizePopupStatus(row.popup_status ?? row.popupStatus, "draft");
  const startDate = toValidIsoDate(row.start_date ?? row.startDate);
  const endDate = toValidIsoDate(row.end_date ?? row.endDate);

  const formatted: WebsitePopup = {
    id,
    title: String(row.title || "Untitled Popup").trim() || "Untitled Popup",
    businessName: String(row.business_name ?? row.businessName ?? "Tonygists App Store").trim() || "Tonygists App Store",
    headline: String(row.headline || "").trim(),
    description: String(row.description || "").trim(),
    bannerImage: sanitizePopupImageUrl(row.banner_image ?? row.bannerImage) || DEFAULT_POPUP_BANNER_URL,
    bannerImageKey: String(row.banner_image_key ?? row.bannerImageKey ?? "").trim(),
    logo: sanitizePopupImageUrl(row.logo ?? ""),
    logoKey: String(row.logo_key ?? row.logoKey ?? "").trim(),
    buttonText: String(row.button_text ?? row.buttonText ?? "Learn More").trim() || "Learn More",
    buttonActionType: actionType,
    buttonDestination: String(row.button_destination ?? row.buttonDestination ?? "").trim(),
    emailSubject: String(row.email_subject ?? row.emailSubject ?? "").trim(),
    popupStatus: status,
    displayDelay: clampPopupNumber(row.display_delay ?? row.displayDelay, 0, 120, 2),
    displayFrequency: normalizeDisplayFrequency(row.display_frequency ?? row.displayFrequency, "once_per_session"),
    startDate,
    endDate,
    backgroundColor: sanitizeCssColor(row.background_color ?? row.backgroundColor, "#ffffff"),
    buttonColor: sanitizeCssColor(row.button_color ?? row.buttonColor, "#4f46e5"),
    buttonTextColor: sanitizeCssColor(row.button_text_color ?? row.buttonTextColor, "#ffffff"),
    textColor: sanitizeCssColor(row.text_color ?? row.textColor, "#0f172a"),
    fontFamily: sanitizeFontFamily(row.font_family ?? row.fontFamily, "Plus Jakarta Sans"),
    borderRadius: clampPopupNumber(row.border_radius ?? row.borderRadius, 0, 48, 24),
    popupWidth: clampPopupNumber(row.popup_width ?? row.popupWidth, 300, 880, 560),
    popupMaxHeight: clampPopupNumber(row.popup_max_height ?? row.popupMaxHeight, 40, 96, 90),
    overlayOpacity: clampPopupNumber(row.overlay_opacity ?? row.overlayOpacity, 10, 95, 68),
    showBusinessHeader:
      row.show_business_header === undefined && row.showBusinessHeader === undefined
        ? true
        : Number(row.show_business_header ?? (row.showBusinessHeader ? 1 : 0)) === 1,
    openInNewTab:
      row.open_in_new_tab === undefined && row.openInNewTab === undefined
        ? true
        : Number(row.open_in_new_tab ?? (row.openInNewTab ? 1 : 0)) === 1,
    closeOnBackdrop:
      row.close_on_backdrop === undefined && row.closeOnBackdrop === undefined
        ? true
        : Number(row.close_on_backdrop ?? (row.closeOnBackdrop ? 1 : 0)) === 1,
    closeOnEscape:
      row.close_on_escape === undefined && row.closeOnEscape === undefined
        ? true
        : Number(row.close_on_escape ?? (row.closeOnEscape ? 1 : 0)) === 1,
    createdBy: String(row.created_by ?? row.createdBy ?? ""),
    updatedBy: String(row.updated_by ?? row.updatedBy ?? ""),
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? row.updatedAt ?? new Date().toISOString()),
    publishedAt: toValidIsoDate(row.published_at ?? row.publishedAt),
    version: Math.max(1, Number(row.version || 1)),
  };

  formatted.effectiveStatus = computeEffectivePopupStatus(formatted, nowMs);
  return formatted;
}

export function buildDbRowFromPopup(popup: WebsitePopup): PopupDbRow {
  return {
    id: popup.id,
    title: popup.title,
    business_name: popup.businessName,
    headline: popup.headline,
    description: popup.description,
    banner_image: popup.bannerImage,
    banner_image_key: popup.bannerImageKey || "",
    logo: popup.logo,
    logo_key: popup.logoKey || "",
    button_text: popup.buttonText,
    button_action_type: popup.buttonActionType,
    button_destination: popup.buttonDestination,
    email_subject: popup.emailSubject,
    popup_status: popup.popupStatus,
    display_delay: popup.displayDelay,
    display_frequency: popup.displayFrequency,
    start_date: popup.startDate || null,
    end_date: popup.endDate || null,
    background_color: popup.backgroundColor,
    button_color: popup.buttonColor,
    button_text_color: popup.buttonTextColor,
    text_color: popup.textColor,
    font_family: popup.fontFamily,
    border_radius: popup.borderRadius,
    popup_width: popup.popupWidth,
    popup_max_height: popup.popupMaxHeight,
    overlay_opacity: popup.overlayOpacity,
    show_business_header: popup.showBusinessHeader ? 1 : 0,
    open_in_new_tab: popup.openInNewTab ? 1 : 0,
    close_on_backdrop: popup.closeOnBackdrop ? 1 : 0,
    close_on_escape: popup.closeOnEscape ? 1 : 0,
    created_by: popup.createdBy || "",
    updated_by: popup.updatedBy || "",
    created_at: popup.createdAt,
    updated_at: popup.updatedAt,
    published_at: popup.publishedAt || null,
    version: popup.version,
  };
}

export function toPublicPopupPayload(popup: WebsitePopup) {
  return {
    id: popup.id,
    title: popup.title,
    businessName: popup.businessName,
    headline: popup.headline,
    description: popup.description,
    bannerImage: popup.bannerImage,
    logo: popup.logo,
    buttonText: popup.buttonText,
    buttonActionType: popup.buttonActionType,
    buttonDestination: popup.buttonDestination,
    emailSubject: popup.emailSubject,
    displayDelay: popup.displayDelay,
    displayFrequency: popup.displayFrequency,
    startDate: popup.startDate,
    endDate: popup.endDate,
    backgroundColor: popup.backgroundColor,
    buttonColor: popup.buttonColor,
    buttonTextColor: popup.buttonTextColor,
    textColor: popup.textColor,
    fontFamily: popup.fontFamily,
    borderRadius: popup.borderRadius,
    popupWidth: popup.popupWidth,
    popupMaxHeight: popup.popupMaxHeight,
    overlayOpacity: popup.overlayOpacity,
    showBusinessHeader: popup.showBusinessHeader,
    openInNewTab: popup.openInNewTab,
    closeOnBackdrop: popup.closeOnBackdrop,
    closeOnEscape: popup.closeOnEscape,
    publishedAt: popup.publishedAt,
    updatedAt: popup.updatedAt,
    version: popup.version,
  };
}

export function computePopupEtag(popup: WebsitePopup | null): string {
  const raw = popup
    ? `${popup.id}|${popup.version}|${popup.updatedAt}|${popup.popupStatus}|${popup.startDate || ""}|${popup.endDate || ""}`
    : "none";
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `"tgpop-${(h >>> 0).toString(16)}"`;
}

export function canCallerReadPopups(caller: PopupCaller): boolean {
  const role = normalizeUserRole(caller.role, caller.email);
  if (role === "admin" || role === "super_admin") return true;
  return ["announcements.manage", "ads.manage", "ads.view", "countdowns.view", "countdowns.publish", "settings.manage"].some(
    (p) => hasUserPermission(caller, p)
  );
}

export function canCallerManagePopups(caller: PopupCaller): boolean {
  const role = normalizeUserRole(caller.role, caller.email);
  if (role === "admin" || role === "super_admin") return true;
  return ["announcements.manage", "ads.manage", "countdowns.publish", "settings.manage"].some((p) =>
    hasUserPermission(caller, p)
  );
}

async function cleanupOrphanedKey(
  adapter: PopupStorageAdapter,
  key: string | undefined,
  excludePopupId: string
): Promise<void> {
  const cleanKey = String(key || "").trim();
  if (!cleanKey || !cleanKey.startsWith("popups/") || !adapter.deleteR2Key) return;
  const stillReferenced = adapter.isAssetKeyReferencedElsewhere
    ? await adapter.isAssetKeyReferencedElsewhere(cleanKey, excludePopupId).catch(() => true)
    : false;
  if (!stillReferenced) {
    await adapter.deleteR2Key(cleanKey).catch(() => {});
  }
}

export async function handlePopupPublicApi(
  adapter: PopupStorageAdapter,
  req: {
    path: string;
    method: string;
    headers?: { ifNoneMatch?: string };
  }
): Promise<PopupApiResult | null> {
  const { path, method } = req;
  if (method !== "GET" && method !== "HEAD") return null;

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (path === "/api/popups/public") {
    const rows = await adapter.listPopups();
    const activeList = rows
      .map((r) => formatWebsitePopupRow(r, nowMs))
      .filter((p): p is WebsitePopup => Boolean(p))
      .filter((p) => isPopupCurrentlyActive(p, nowMs))
      .sort(
        (a, b) =>
          (b.publishedAt || b.updatedAt).localeCompare(a.publishedAt || a.updatedAt) ||
          b.updatedAt.localeCompare(a.updatedAt)
      )
      .map(toPublicPopupPayload);

    return {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0, must-revalidate",
        "Pragma": "no-cache",
      },
      body: {
        success: true,
        serverNow: nowIso,
        popups: activeList,
      },
    };
  }

  if (path === "/api/popups/public/active") {
    const rows = await adapter.listPopups();
    const active = rows
      .map((r) => formatWebsitePopupRow(r, nowMs))
      .filter((p): p is WebsitePopup => Boolean(p))
      .filter((p) => isPopupCurrentlyActive(p, nowMs))
      .sort(
        (a, b) =>
          (b.publishedAt || b.updatedAt).localeCompare(a.publishedAt || a.updatedAt) ||
          b.updatedAt.localeCompare(a.updatedAt)
      )[0] || null;

    const etag = computePopupEtag(active);
    const ifNoneMatch = String(req.headers?.ifNoneMatch || "").trim();
    if (ifNoneMatch && ifNoneMatch === etag) {
      return {
        status: 304,
        notModified: true,
        headers: {
          "ETag": etag,
          "Cache-Control": "no-store, max-age=0, must-revalidate",
        },
      };
    }

    return {
      status: 200,
      headers: {
        "ETag": etag,
        "Cache-Control": "no-store, max-age=0, must-revalidate",
        "Pragma": "no-cache",
      },
      body: {
        success: true,
        serverNow: nowIso,
        popup: active ? toPublicPopupPayload(active) : null,
      },
    };
  }

  const singleMatch = path.match(/^\/api\/popups\/public\/([^\/]+)$/);
  if (singleMatch) {
    const id = decodeURIComponent(singleMatch[1]).trim();
    const popup = formatWebsitePopupRow(await adapter.getPopupById(id), nowMs);
    if (!popup || !isPopupCurrentlyActive(popup, nowMs)) {
      return {
        status: 404,
        headers: { "Cache-Control": "no-store" },
        body: { success: false, message: "Popup is not published or active." },
      };
    }
    return {
      status: 200,
      headers: {
        "ETag": computePopupEtag(popup),
        "Cache-Control": "no-store, max-age=0, must-revalidate",
      },
      body: {
        success: true,
        serverNow: nowIso,
        popup: toPublicPopupPayload(popup),
      },
    };
  }

  return null;
}

function validateAndBuildPopupFields(
  body: any,
  caller: PopupCaller,
  existing: WebsitePopup | null,
  nowIso: string
): { error?: string; popup?: WebsitePopup } {
  const title =
    body.title !== undefined
      ? String(body.title).trim()
      : existing
        ? existing.title
        : "";
  if (!title || title.length > 140) {
    return { error: "Popup title is required and must be 140 characters or fewer." };
  }

  const headline =
    body.headline !== undefined
      ? String(body.headline).trim()
      : existing
        ? existing.headline
        : "";
  if (!headline || headline.length > 200) {
    return { error: "Promotional headline is required and must be 200 characters or fewer." };
  }

  const description =
    body.description !== undefined
      ? String(body.description).trim().slice(0, 1000)
      : existing
        ? existing.description
        : "";

  const businessName =
    body.businessName !== undefined || body.business_name !== undefined
      ? String(body.businessName ?? body.business_name).trim().slice(0, 120) || "Tonygists App Store"
      : existing?.businessName || "Tonygists App Store";

  const buttonText =
    body.buttonText !== undefined || body.button_text !== undefined
      ? String(body.buttonText ?? body.button_text).trim().slice(0, 60)
      : existing?.buttonText || "Learn More";
  if (!buttonText) {
    return { error: "CTA button text is required." };
  }

  const buttonActionType = normalizeActionType(
    body.buttonActionType ?? body.button_action_type,
    existing?.buttonActionType || "website"
  );

  const rawDestination =
    body.buttonDestination !== undefined || body.button_destination !== undefined
      ? body.buttonDestination ?? body.button_destination
      : existing?.buttonDestination || "";

  const destCheck = sanitizeButtonDestination(buttonActionType, rawDestination);
  if (!destCheck.valid) {
    return { error: destCheck.error || "Invalid CTA button destination." };
  }

  const emailSubject =
    body.emailSubject !== undefined || body.email_subject !== undefined
      ? String(body.emailSubject ?? body.email_subject ?? "").trim().slice(0, 160)
      : existing?.emailSubject || "";

  let startDate: string | null = existing?.startDate || null;
  if (body.startDate !== undefined || body.start_date !== undefined) {
    const rawStart = body.startDate ?? body.start_date;
    if (!rawStart) {
      startDate = null;
    } else {
      const parsedStart = toValidIsoDate(rawStart);
      if (!parsedStart) {
        return { error: "Invalid start date and time." };
      }
      startDate = parsedStart;
    }
  }

  let endDate: string | null = existing?.endDate || null;
  if (body.endDate !== undefined || body.end_date !== undefined) {
    const rawEnd = body.endDate ?? body.end_date;
    if (!rawEnd) {
      endDate = null;
    } else {
      const parsedEnd = toValidIsoDate(rawEnd);
      if (!parsedEnd) {
        return { error: "Invalid expiration date and time." };
      }
      endDate = parsedEnd;
    }
  }

  if (startDate && endDate && Date.parse(endDate) <= Date.parse(startDate)) {
    return { error: "Expiration date must be later than the start date." };
  }

  const rawBanner =
    body.bannerImage !== undefined || body.banner_image !== undefined
      ? body.bannerImage ?? body.banner_image
      : existing?.bannerImage ?? DEFAULT_POPUP_BANNER_URL;
  const rawBannerStr = String(rawBanner ?? "").trim();
  const bannerImage = rawBannerStr ? sanitizePopupImageUrl(rawBannerStr) : DEFAULT_POPUP_BANNER_URL;
  if (rawBannerStr && !sanitizePopupImageUrl(rawBannerStr)) {
    return { error: "Invalid banner image URL. Use an uploaded asset or valid http(s) URL." };
  }

  const rawLogo =
    body.logo !== undefined ? body.logo : existing?.logo ?? "";
  const rawLogoStr = String(rawLogo ?? "").trim();
  const logo = rawLogoStr ? sanitizePopupImageUrl(rawLogoStr) : "";
  if (rawLogoStr && !logo) {
    return { error: "Invalid logo image URL. Use an uploaded asset or valid http(s) URL." };
  }

  const bannerImageKey =
    body.bannerImageKey !== undefined || body.banner_image_key !== undefined
      ? String(body.bannerImageKey ?? body.banner_image_key ?? "").trim()
      : existing?.bannerImageKey || "";

  const logoKey =
    body.logoKey !== undefined || body.logo_key !== undefined
      ? String(body.logoKey ?? body.logo_key ?? "").trim()
      : existing?.logoKey || "";

  const popupStatus: PopupStatus = normalizePopupStatus(
    body.popupStatus ?? body.popup_status,
    existing?.popupStatus || "draft"
  );

  const publishedAt =
    popupStatus === "published"
      ? existing?.publishedAt || nowIso
      : existing?.publishedAt || null;

  const built: WebsitePopup = {
    id: existing?.id || generatePopupId(),
    title,
    businessName,
    headline,
    description,
    bannerImage,
    bannerImageKey: bannerImage === DEFAULT_POPUP_BANNER_URL ? "" : bannerImageKey,
    logo,
    logoKey: logo ? logoKey : "",
    buttonText,
    buttonActionType,
    buttonDestination: destCheck.sanitized,
    emailSubject,
    popupStatus,
    displayDelay: clampPopupNumber(body.displayDelay ?? body.display_delay, 0, 120, existing?.displayDelay ?? 2),
    displayFrequency: normalizeDisplayFrequency(
      body.displayFrequency ?? body.display_frequency,
      existing?.displayFrequency || "once_per_session"
    ),
    startDate,
    endDate,
    backgroundColor: sanitizeCssColor(
      body.backgroundColor ?? body.background_color,
      existing?.backgroundColor || "#ffffff"
    ),
    buttonColor: sanitizeCssColor(
      body.buttonColor ?? body.button_color,
      existing?.buttonColor || "#4f46e5"
    ),
    buttonTextColor: sanitizeCssColor(
      body.buttonTextColor ?? body.button_text_color,
      existing?.buttonTextColor || "#ffffff"
    ),
    textColor: sanitizeCssColor(
      body.textColor ?? body.text_color,
      existing?.textColor || "#0f172a"
    ),
    fontFamily: sanitizeFontFamily(
      body.fontFamily ?? body.font_family,
      existing?.fontFamily || "Plus Jakarta Sans"
    ),
    borderRadius: clampPopupNumber(body.borderRadius ?? body.border_radius, 0, 48, existing?.borderRadius ?? 24),
    popupWidth: clampPopupNumber(body.popupWidth ?? body.popup_width, 300, 880, existing?.popupWidth ?? 560),
    popupMaxHeight: clampPopupNumber(
      body.popupMaxHeight ?? body.popup_max_height,
      40,
      96,
      existing?.popupMaxHeight ?? 90
    ),
    overlayOpacity: clampPopupNumber(
      body.overlayOpacity ?? body.overlay_opacity,
      10,
      95,
      existing?.overlayOpacity ?? 68
    ),
    showBusinessHeader:
      body.showBusinessHeader !== undefined || body.show_business_header !== undefined
        ? Boolean(body.showBusinessHeader ?? body.show_business_header)
        : existing?.showBusinessHeader ?? true,
    openInNewTab:
      body.openInNewTab !== undefined || body.open_in_new_tab !== undefined
        ? Boolean(body.openInNewTab ?? body.open_in_new_tab)
        : existing?.openInNewTab ?? true,
    closeOnBackdrop:
      body.closeOnBackdrop !== undefined || body.close_on_backdrop !== undefined
        ? Boolean(body.closeOnBackdrop ?? body.close_on_backdrop)
        : existing?.closeOnBackdrop ?? true,
    closeOnEscape:
      body.closeOnEscape !== undefined || body.close_on_escape !== undefined
        ? Boolean(body.closeOnEscape ?? body.close_on_escape)
        : existing?.closeOnEscape ?? true,
    createdBy: existing?.createdBy || caller.email || caller.uid,
    updatedBy: caller.email || caller.uid,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
    publishedAt,
    version: existing ? existing.version + 1 : 1,
  };

  built.effectiveStatus = computeEffectivePopupStatus(built);
  return { popup: built };
}

export async function handlePopupAdminApi(
  adapter: PopupStorageAdapter,
  req: {
    path: string;
    method: string;
    body?: any;
    caller: PopupCaller;
  }
): Promise<PopupApiResult | null> {
  const { path, method, body = {}, caller } = req;

  if (!canCallerReadPopups(caller)) {
    return {
      status: 403,
      headers: { "Cache-Control": "no-store" },
      body: { success: false, message: "Permission denied: Administrator privileges required for Popup Management." },
    };
  }

  // GET /api/admin/popups
  if (path === "/api/admin/popups" && method === "GET") {
    const nowMs = Date.now();
    const rows = await adapter.listPopups();
    const popups = rows
      .map((r) => formatWebsitePopupRow(r, nowMs))
      .filter((p): p is WebsitePopup => Boolean(p))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    return {
      status: 200,
      headers: { "Cache-Control": "no-store" },
      body: { success: true, popups },
    };
  }

  // GET /api/admin/popups/:id
  const singleGetMatch = path.match(/^\/api\/admin\/popups\/([^\/]+)$/);
  if (singleGetMatch && method === "GET") {
    const id = decodeURIComponent(singleGetMatch[1]).trim();
    const popup = formatWebsitePopupRow(await adapter.getPopupById(id));
    if (!popup) {
      return { status: 404, body: { success: false, message: "Popup not found." } };
    }
    return {
      status: 200,
      headers: { "Cache-Control": "no-store" },
      body: { success: true, popup },
    };
  }

  // All mutation routes require manage permission
  if (!canCallerManagePopups(caller)) {
    return {
      status: 403,
      headers: { "Cache-Control": "no-store" },
      body: { success: false, message: "Permission denied: missing popup management privilege." },
    };
  }

  // POST /api/admin/popups (Create)
  if (path === "/api/admin/popups" && method === "POST") {
    const nowIso = new Date().toISOString();
    const built = validateAndBuildPopupFields(body, caller, null, nowIso);
    if (built.error || !built.popup) {
      return { status: 400, body: { success: false, message: built.error || "Invalid popup configuration." } };
    }

    await adapter.insertPopup(buildDbRowFromPopup(built.popup));
    if (adapter.logAudit) {
      await adapter
        .logAudit({
          actorId: caller.uid,
          actorEmail: caller.email,
          action: "popup.create",
          details: JSON.stringify({
            id: built.popup.id,
            title: built.popup.title,
            popupStatus: built.popup.popupStatus,
          }),
        })
        .catch(() => {});
    }

    return {
      status: 201,
      headers: { "Cache-Control": "no-store" },
      body: {
        success: true,
        popup: built.popup,
        message:
          built.popup.popupStatus === "published"
            ? `Popup "${built.popup.title}" created and published.`
            : `Popup "${built.popup.title}" saved as draft.`,
      },
    };
  }

  // POST /api/admin/popups/:id/duplicate
  const duplicateMatch = path.match(/^\/api\/admin\/popups\/([^\/]+)\/duplicate$/);
  if (duplicateMatch && method === "POST") {
    const sourceId = decodeURIComponent(duplicateMatch[1]).trim();
    const source = formatWebsitePopupRow(await adapter.getPopupById(sourceId));
    if (!source) {
      return { status: 404, body: { success: false, message: "Source popup not found." } };
    }

    const nowIso = new Date().toISOString();
    const copyId = generatePopupId();
    const cloned: WebsitePopup = {
      ...source,
      id: copyId,
      title: `${source.title} (Copy)`.slice(0, 140),
      popupStatus: "draft",
      publishedAt: null,
      createdBy: caller.email || caller.uid,
      updatedBy: caller.email || caller.uid,
      createdAt: nowIso,
      updatedAt: nowIso,
      version: 1,
    };
    cloned.effectiveStatus = computeEffectivePopupStatus(cloned);

    await adapter.insertPopup(buildDbRowFromPopup(cloned));
    if (adapter.logAudit) {
      await adapter
        .logAudit({
          actorId: caller.uid,
          actorEmail: caller.email,
          action: "popup.duplicate",
          details: JSON.stringify({ sourceId: source.id, copyId: cloned.id, title: cloned.title }),
        })
        .catch(() => {});
    }

    return {
      status: 201,
      headers: { "Cache-Control": "no-store" },
      body: { success: true, popup: cloned, message: `Popup duplicated as "${cloned.title}".` },
    };
  }

  // POST /api/admin/popups/:id/publish
  const publishMatch = path.match(/^\/api\/admin\/popups\/([^\/]+)\/publish$/);
  if (publishMatch && method === "POST") {
    const id = decodeURIComponent(publishMatch[1]).trim();
    const existing = formatWebsitePopupRow(await adapter.getPopupById(id));
    if (!existing) {
      return { status: 404, body: { success: false, message: "Popup not found." } };
    }

    const destCheck = sanitizeButtonDestination(existing.buttonActionType, existing.buttonDestination);
    if (!destCheck.valid) {
      return {
        status: 400,
        body: { success: false, message: destCheck.error || "Please configure a valid CTA destination before publishing." },
      };
    }

    const nowIso = new Date().toISOString();
    const updated: WebsitePopup = {
      ...existing,
      popupStatus: "published",
      publishedAt: existing.publishedAt || nowIso,
      updatedBy: caller.email || caller.uid,
      updatedAt: nowIso,
      version: existing.version + 1,
    };
    updated.effectiveStatus = computeEffectivePopupStatus(updated);

    await adapter.updatePopup(buildDbRowFromPopup(updated));
    if (adapter.logAudit) {
      await adapter
        .logAudit({
          actorId: caller.uid,
          actorEmail: caller.email,
          action: "popup.publish",
          details: JSON.stringify({ id: updated.id, title: updated.title, version: updated.version }),
        })
        .catch(() => {});
    }

    return {
      status: 200,
      headers: { "Cache-Control": "no-store" },
      body: { success: true, popup: updated, message: `Popup "${updated.title}" is now published.` },
    };
  }

  // POST /api/admin/popups/:id/disable
  const disableMatch = path.match(/^\/api\/admin\/popups\/([^\/]+)\/disable$/);
  if (disableMatch && method === "POST") {
    const id = decodeURIComponent(disableMatch[1]).trim();
    const existing = formatWebsitePopupRow(await adapter.getPopupById(id));
    if (!existing) {
      return { status: 404, body: { success: false, message: "Popup not found." } };
    }

    const nowIso = new Date().toISOString();
    const updated: WebsitePopup = {
      ...existing,
      popupStatus: "disabled",
      updatedBy: caller.email || caller.uid,
      updatedAt: nowIso,
      version: existing.version + 1,
    };
    updated.effectiveStatus = "disabled";

    await adapter.updatePopup(buildDbRowFromPopup(updated));
    if (adapter.logAudit) {
      await adapter
        .logAudit({
          actorId: caller.uid,
          actorEmail: caller.email,
          action: "popup.disable",
          details: JSON.stringify({ id: updated.id, title: updated.title, version: updated.version }),
        })
        .catch(() => {});
    }

    return {
      status: 200,
      headers: { "Cache-Control": "no-store" },
      body: { success: true, popup: updated, message: `Popup "${updated.title}" has been disabled.` },
    };
  }

  // PUT /api/admin/popups/:id
  const itemMatch = path.match(/^\/api\/admin\/popups\/([^\/]+)$/);
  if (itemMatch && method === "PUT") {
    const id = decodeURIComponent(itemMatch[1]).trim();
    const existing = formatWebsitePopupRow(await adapter.getPopupById(id));
    if (!existing) {
      return { status: 404, body: { success: false, message: "Popup not found." } };
    }

    const nowIso = new Date().toISOString();
    const built = validateAndBuildPopupFields(body, caller, existing, nowIso);
    if (built.error || !built.popup) {
      return { status: 400, body: { success: false, message: built.error || "Invalid popup update payload." } };
    }

    await adapter.updatePopup(buildDbRowFromPopup(built.popup));

    if (existing.bannerImageKey && existing.bannerImageKey !== built.popup.bannerImageKey) {
      await cleanupOrphanedKey(adapter, existing.bannerImageKey, built.popup.id);
    }
    if (existing.logoKey && existing.logoKey !== built.popup.logoKey) {
      await cleanupOrphanedKey(adapter, existing.logoKey, built.popup.id);
    }

    if (adapter.logAudit) {
      await adapter
        .logAudit({
          actorId: caller.uid,
          actorEmail: caller.email,
          action: "popup.update",
          details: JSON.stringify({
            id: built.popup.id,
            title: built.popup.title,
            popupStatus: built.popup.popupStatus,
            version: built.popup.version,
          }),
        })
        .catch(() => {});
    }

    return {
      status: 200,
      headers: { "Cache-Control": "no-store" },
      body: { success: true, popup: built.popup, message: `Popup "${built.popup.title}" updated.` },
    };
  }

  // DELETE /api/admin/popups/:id
  if (itemMatch && method === "DELETE") {
    const id = decodeURIComponent(itemMatch[1]).trim();
    const existing = formatWebsitePopupRow(await adapter.getPopupById(id));
    if (!existing) {
      return { status: 404, body: { success: false, message: "Popup not found." } };
    }

    await adapter.deletePopup(existing.id);

    await cleanupOrphanedKey(adapter, existing.bannerImageKey, existing.id);
    await cleanupOrphanedKey(adapter, existing.logoKey, existing.id);

    if (adapter.logAudit) {
      await adapter
        .logAudit({
          actorId: caller.uid,
          actorEmail: caller.email,
          action: "popup.delete",
          details: JSON.stringify({ id: existing.id, title: existing.title }),
        })
        .catch(() => {});
    }

    return {
      status: 200,
      headers: { "Cache-Control": "no-store" },
      body: { success: true, id: existing.id, message: `Popup "${existing.title}" deleted.` },
    };
  }

  return null;
}
