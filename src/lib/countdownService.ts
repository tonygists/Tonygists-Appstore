import type { CountdownEvent } from "../types";
import { hasUserPermission } from "./permissions";
import {
  COUNTDOWN_CATEGORIES,
  COUNTDOWN_GRADIENT_PRESETS,
  normalizeAllowedDomains,
  sanitizeBrandingUrl,
  sanitizeCountdownImageUrl,
  sanitizeCssColor,
  sanitizeGradientString,
  isDomainAllowedForCountdown,
  extractCleanHostname,
} from "./countdownPresets";

export interface CountdownDbRow {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: string;
  target_date: string;
  timezone: string;
  completion_message: string;
  theme: string;
  gradient_preset: string;
  custom_gradient: string;
  background_color: string;
  text_color: string;
  accent_color: string;
  background_image_url: string;
  background_image_key: string;
  show_branding: number;
  branding_text: string;
  branding_url: string;
  allowed_domains: string;
  is_active: number;
  published: number;
  is_default: number;
  scheduled_publish_at: string | null;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  version: number;
}

export interface CountdownStorageAdapter {
  listCountdowns(): Promise<CountdownDbRow[]>;
  getCountdownByIdOrSlug(idOrSlug: string): Promise<CountdownDbRow | null>;
  getDefaultCountdown(): Promise<CountdownDbRow | null>;
  insertCountdown(row: CountdownDbRow): Promise<void>;
  updateCountdown(row: CountdownDbRow): Promise<void>;
  clearDefaultExcept(id: string): Promise<void>;
  deleteCountdown(id: string): Promise<void>;
  isBackgroundKeyReferencedElsewhere?(key: string, excludeId: string): Promise<boolean>;
  deleteR2Key?(key: string): Promise<void>;
  logAudit?(entry: {
    actorId: string;
    actorEmail: string;
    action: string;
    details: string;
  }): Promise<void>;
}

export interface CountdownCaller {
  uid: string;
  email: string;
  role: string;
  permissions?: Record<string, any>;
  adminPrivileges?: Record<string, any>;
}

export interface CountdownApiResult {
  status: number;
  body?: any;
  headers?: Record<string, string>;
  notModified?: boolean;
}

function parseAllowedDomainsJson(raw: unknown): string[] {
  if (Array.isArray(raw)) return normalizeAllowedDomains(raw);
  const str = String(raw || "").trim();
  if (!str) return ["*"];
  try {
    const parsed = JSON.parse(str);
    if (Array.isArray(parsed)) return normalizeAllowedDomains(parsed);
  } catch {}
  return normalizeAllowedDomains(str);
}

export function slugifyCountdownTitle(title: string, fallback = "event"): string {
  const s = String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return s || fallback;
}

export function generateCountdownId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `cd_${Date.now().toString(36)}_${rand}`;
}

export function formatCountdownEventRow(row: any): CountdownEvent | null {
  if (!row || typeof row !== "object") return null;
  const id = String(row.id || "").trim();
  if (!id) return null;
  const theme = String(row.theme || "dark").toLowerCase() === "light" ? "light" : "dark";
  const gradientPreset = String(row.gradient_preset ?? row.gradientPreset ?? "blue-purple");
  const validPreset = COUNTDOWN_GRADIENT_PRESETS.some((p) => p.id === gradientPreset)
    ? (gradientPreset as any)
    : "blue-purple";

  return {
    id,
    slug: String(row.slug || slugifyCountdownTitle(String(row.title || id), id)),
    title: String(row.title || "Untitled Countdown"),
    description: String(row.description || ""),
    category: String(row.category || "Custom events"),
    targetDate: String(row.target_date ?? row.targetDate ?? ""),
    timezone: String(row.timezone || "UTC"),
    completionMessage: String(row.completion_message ?? row.completionMessage ?? "The countdown has ended!"),
    theme,
    gradientPreset: validPreset,
    customGradient: sanitizeGradientString(row.custom_gradient ?? row.customGradient),
    backgroundColor: sanitizeCssColor(
      row.background_color ?? row.backgroundColor,
      theme === "light" ? "#f8fafc" : "#0f172a"
    ),
    textColor: sanitizeCssColor(
      row.text_color ?? row.textColor,
      theme === "light" ? "#0f172a" : "#ffffff"
    ),
    accentColor: sanitizeCssColor(
      row.accent_color ?? row.accentColor,
      theme === "light" ? "#4f46e5" : "#fbbf24"
    ),
    backgroundImageUrl: sanitizeCountdownImageUrl(row.background_image_url ?? row.backgroundImageUrl),
    backgroundImageKey: String(row.background_image_key ?? row.backgroundImageKey ?? ""),
    showBranding:
      row.show_branding === undefined && row.showBranding === undefined
        ? true
        : Number(row.show_branding ?? (row.showBranding ? 1 : 0)) === 1,
    brandingText: String(row.branding_text ?? row.brandingText ?? "Powered by Tonygists") || "Powered by Tonygists",
    brandingUrl: sanitizeBrandingUrl(row.branding_url ?? row.brandingUrl),
    allowedDomains: parseAllowedDomainsJson(row.allowed_domains ?? row.allowedDomains),
    isActive: Number(row.is_active ?? (row.isActive === false ? 0 : 1)) === 1,
    published: Number(row.published ?? (row.published === true ? 1 : 0)) === 1,
    isDefault: Number(row.is_default ?? (row.isDefault ? 1 : 0)) === 1,
    scheduledPublishAt: row.scheduled_publish_at ?? row.scheduledPublishAt ?? null,
    createdBy: String(row.created_by ?? row.createdBy ?? ""),
    updatedBy: String(row.updated_by ?? row.updatedBy ?? ""),
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? row.updatedAt ?? new Date().toISOString()),
    publishedAt: row.published_at ?? row.publishedAt ?? null,
    version: Math.max(1, Number(row.version || 1)),
  };
}

export function isCountdownCurrentlyLive(
  ev: CountdownEvent,
  nowMs = Date.now(),
  candidateHost?: string | null
): boolean {
  if (!ev.isActive || !ev.published) return false;
  if (ev.scheduledPublishAt) {
    const schedMs = Date.parse(ev.scheduledPublishAt);
    if (!Number.isFinite(schedMs) || schedMs > nowMs) {
      return false;
    }
  }
  return isDomainAllowedForCountdown(ev.allowedDomains, candidateHost);
}

export function toPublicCountdownPayload(ev: CountdownEvent, nowIso = new Date().toISOString()) {
  return {
    id: ev.id,
    slug: ev.slug,
    title: ev.title,
    description: ev.description,
    category: ev.category,
    targetDate: ev.targetDate,
    timezone: ev.timezone,
    completionMessage: ev.completionMessage,
    theme: ev.theme,
    gradientPreset: ev.gradientPreset,
    customGradient: ev.customGradient || "",
    backgroundColor: ev.backgroundColor,
    textColor: ev.textColor,
    accentColor: ev.accentColor,
    backgroundImageUrl: ev.backgroundImageUrl || "",
    showBranding: ev.showBranding,
    brandingText: ev.brandingText,
    brandingUrl: ev.brandingUrl,
    version: ev.version,
    updatedAt: ev.updatedAt,
    serverNow: nowIso,
  };
}

export function computeCountdownEtag(ev: CountdownEvent): string {
  const raw = `${ev.id}|${ev.version}|${ev.updatedAt}|${ev.published ? 1 : 0}|${ev.isActive ? 1 : 0}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `"tgcd-${(h >>> 0).toString(16)}-v${ev.version}"`;
}

function toValidIsoDate(val: unknown): string | null {
  const raw = String(val || "").trim();
  if (!raw) return null;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function buildRowFromEvent(ev: CountdownEvent): CountdownDbRow {
  return {
    id: ev.id,
    slug: ev.slug,
    title: ev.title,
    description: ev.description,
    category: ev.category,
    target_date: ev.targetDate,
    timezone: ev.timezone,
    completion_message: ev.completionMessage,
    theme: ev.theme,
    gradient_preset: ev.gradientPreset,
    custom_gradient: ev.customGradient || "",
    background_color: ev.backgroundColor,
    text_color: ev.textColor,
    accent_color: ev.accentColor,
    background_image_url: ev.backgroundImageUrl || "",
    background_image_key: ev.backgroundImageKey || "",
    show_branding: ev.showBranding ? 1 : 0,
    branding_text: ev.brandingText,
    branding_url: ev.brandingUrl,
    allowed_domains: JSON.stringify(ev.allowedDomains),
    is_active: ev.isActive ? 1 : 0,
    published: ev.published ? 1 : 0,
    is_default: ev.isDefault ? 1 : 0,
    scheduled_publish_at: ev.scheduledPublishAt || null,
    created_by: ev.createdBy || "",
    updated_by: ev.updatedBy || "",
    created_at: ev.createdAt,
    updated_at: ev.updatedAt,
    published_at: ev.publishedAt || null,
    version: ev.version,
  };
}

function canCaller(caller: CountdownCaller, perm: string): boolean {
  return hasUserPermission(caller, perm);
}

function hasAnyCallerPerm(caller: CountdownCaller, perms: string[]): boolean {
  return perms.some((p) => hasUserPermission(caller, p));
}

function extractRequestHost(headers?: Record<string, string | undefined>, queryHost?: string | null): string {
  const q = extractCleanHostname(queryHost);
  if (q) return q;
  const origin = extractCleanHostname(headers?.origin);
  if (origin) return origin;
  const referer = extractCleanHostname(headers?.referer);
  if (referer) return referer;
  const host = extractCleanHostname(headers?.host);
  return host;
}

export async function handleCountdownPublicApi(
  adapter: CountdownStorageAdapter,
  req: {
    path: string;
    method: string;
    query?: { host?: string | null; category?: string | null };
    headers?: { origin?: string; referer?: string; host?: string; ifNoneMatch?: string };
  }
): Promise<CountdownApiResult | null> {
  const { path, method } = req;
  if (method !== "GET" && method !== "HEAD") return null;

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const requestHost = extractRequestHost(req.headers, req.query?.host);

  if (path === "/api/countdowns/public") {
    const rows = await adapter.listCountdowns();
    const categoryFilter = String(req.query?.category || "").trim().toLowerCase();
    const visible = rows
      .map(formatCountdownEventRow)
      .filter((ev): ev is CountdownEvent => Boolean(ev))
      .filter((ev) => isCountdownCurrentlyLive(ev, nowMs, requestHost))
      .filter((ev) => (!categoryFilter ? true : ev.category.toLowerCase() === categoryFilter))
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.updatedAt.localeCompare(a.updatedAt))
      .map((ev) => toPublicCountdownPayload(ev, nowIso));

    return {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
        "Vary": "Origin",
      },
      body: {
        success: true,
        serverNow: nowIso,
        countdowns: visible,
      },
    };
  }

  const singleMatch = path.match(/^\/api\/countdowns\/public\/([^\/]+)$/);
  if (!singleMatch) return null;

  const rawId = decodeURIComponent(singleMatch[1]).trim();
  const isDefaultLookup = rawId === "active" || rawId === "default";
  let targetEvent: CountdownEvent | null = null;

  if (isDefaultLookup) {
    const rows = await adapter.listCountdowns();
    const candidates = rows
      .map(formatCountdownEventRow)
      .filter((ev): ev is CountdownEvent => Boolean(ev))
      .filter((ev) => isCountdownCurrentlyLive(ev, nowMs, requestHost))
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.updatedAt.localeCompare(a.updatedAt));
    targetEvent = candidates[0] || null;
  } else {
    const row = await adapter.getCountdownByIdOrSlug(rawId);
    const parsed = formatCountdownEventRow(row);
    if (parsed) {
      if (!parsed.isActive || !parsed.published) {
        return {
          status: 404,
          headers: { "Cache-Control": "no-store", "Vary": "Origin" },
          body: { success: false, message: "Countdown event is not currently published or active." },
        };
      }
      if (parsed.scheduledPublishAt) {
        const schedMs = Date.parse(parsed.scheduledPublishAt);
        if (!Number.isFinite(schedMs) || schedMs > nowMs) {
          return {
            status: 404,
            headers: { "Cache-Control": "no-store", "Vary": "Origin" },
            body: { success: false, message: "Countdown event is scheduled for future publication." },
          };
        }
      }
      if (!isDomainAllowedForCountdown(parsed.allowedDomains, requestHost)) {
        return {
          status: 403,
          headers: { "Cache-Control": "no-store", "Vary": "Origin" },
          body: { success: false, message: "This countdown event is not enabled for this domain." },
        };
      }
      targetEvent = parsed;
    }
  }

  if (!targetEvent) {
    return {
      status: 404,
      headers: { "Cache-Control": "public, max-age=15", "Vary": "Origin" },
      body: { success: false, message: "Countdown event not found." },
    };
  }

  const etag = computeCountdownEtag(targetEvent);
  const ifNoneMatch = String(req.headers?.ifNoneMatch || "").trim();
  if (ifNoneMatch && ifNoneMatch === etag) {
    return {
      status: 304,
      notModified: true,
      headers: {
        "ETag": etag,
        "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
        "Vary": "Origin",
      },
    };
  }

  return {
    status: 200,
    headers: {
      "ETag": etag,
      "Cache-Control": "public, max-age=30, stale-while-revalidate=60",
      "Vary": "Origin",
    },
    body: {
      success: true,
      serverNow: nowIso,
      countdown: toPublicCountdownPayload(targetEvent, nowIso),
    },
  };
}

export async function handleCountdownAdminApi(
  adapter: CountdownStorageAdapter,
  req: {
    path: string;
    method: string;
    body?: any;
    caller: CountdownCaller;
  }
): Promise<CountdownApiResult | null> {
  const { path, method, body = {}, caller } = req;

  // GET /api/admin/countdowns
  if (path === "/api/admin/countdowns" && method === "GET") {
    if (!canCaller(caller, "countdowns.view")) {
      return {
        status: 403,
        body: { success: false, message: "Permission denied: missing countdowns.view privilege." },
      };
    }
    const rows = await adapter.listCountdowns();
    const countdowns = rows
      .map(formatCountdownEventRow)
      .filter((ev): ev is CountdownEvent => Boolean(ev))
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.updatedAt.localeCompare(a.updatedAt));

    return {
      status: 200,
      headers: { "Cache-Control": "no-store" },
      body: {
        success: true,
        categories: COUNTDOWN_CATEGORIES,
        countdowns,
      },
    };
  }

  // POST /api/admin/countdowns (Create)
  if (path === "/api/admin/countdowns" && method === "POST") {
    if (!canCaller(caller, "countdowns.create")) {
      return {
        status: 403,
        body: { success: false, message: "Permission denied: missing countdowns.create privilege." },
      };
    }

    const wantsPublishState = body.published === true || body.isDefault === true || Boolean(body.scheduledPublishAt);
    if (wantsPublishState && !canCaller(caller, "countdowns.publish")) {
      return {
        status: 403,
        body: { success: false, message: "Permission denied: missing countdowns.publish privilege to publish or schedule countdowns." },
      };
    }

    const title = String(body.title || "").trim();
    if (!title || title.length > 160) {
      return {
        status: 400,
        body: { success: false, message: "Event title is required and must be 160 characters or fewer." },
      };
    }

    const targetDateIso = toValidIsoDate(body.targetDate ?? body.target_date);
    if (!targetDateIso) {
      return {
        status: 400,
        body: { success: false, message: "A valid target date and time is required." },
      };
    }

    let scheduledPublishAt: string | null = null;
    if (body.scheduledPublishAt || body.scheduled_publish_at) {
      const parsedSched = toValidIsoDate(body.scheduledPublishAt ?? body.scheduled_publish_at);
      if (!parsedSched) {
        return {
          status: 400,
          body: { success: false, message: "Invalid scheduled publication date and time." },
        };
      }
      scheduledPublishAt = parsedSched;
    }

    const nowIso = new Date().toISOString();
    const id = generateCountdownId();
    const slug = slugifyCountdownTitle(String(body.slug || title), id) + "-" + id.slice(-4);
    const theme = String(body.theme || "dark").toLowerCase() === "light" ? "light" : "dark";
    const gradientPresetRaw = String(body.gradientPreset ?? body.gradient_preset ?? "blue-purple");
    const gradientPreset = COUNTDOWN_GRADIENT_PRESETS.some((p) => p.id === gradientPresetRaw)
      ? (gradientPresetRaw as CountdownEvent["gradientPreset"])
      : "blue-purple";
    const published = Boolean(body.published);
    const isDefault = Boolean(body.isDefault);
    const isActive = body.isActive === false ? false : true;

    const newEvent: CountdownEvent = {
      id,
      slug,
      title,
      description: String(body.description || "").trim().slice(0, 1000),
      category: String(body.category || "Custom events").trim() || "Custom events",
      targetDate: targetDateIso,
      timezone: String(body.timezone || "UTC").trim() || "UTC",
      completionMessage: String(body.completionMessage ?? body.completion_message ?? "The countdown has ended!").trim().slice(0, 500) || "The countdown has ended!",
      theme,
      gradientPreset,
      customGradient: sanitizeGradientString(body.customGradient ?? body.custom_gradient),
      backgroundColor: sanitizeCssColor(body.backgroundColor ?? body.background_color, theme === "light" ? "#f8fafc" : "#0f172a"),
      textColor: sanitizeCssColor(body.textColor ?? body.text_color, theme === "light" ? "#0f172a" : "#ffffff"),
      accentColor: sanitizeCssColor(body.accentColor ?? body.accent_color, theme === "light" ? "#4f46e5" : "#fbbf24"),
      backgroundImageUrl: sanitizeCountdownImageUrl(body.backgroundImageUrl ?? body.background_image_url),
      backgroundImageKey: String(body.backgroundImageKey ?? body.background_image_key ?? "").trim(),
      showBranding: body.showBranding === false ? false : true,
      brandingText: String(body.brandingText ?? body.branding_text ?? "Powered by Tonygists").trim().slice(0, 120) || "Powered by Tonygists",
      brandingUrl: sanitizeBrandingUrl(body.brandingUrl ?? body.branding_url),
      allowedDomains: normalizeAllowedDomains(body.allowedDomains ?? body.allowed_domains),
      isActive,
      published,
      isDefault,
      scheduledPublishAt,
      createdBy: caller.email || caller.uid,
      updatedBy: caller.email || caller.uid,
      createdAt: nowIso,
      updatedAt: nowIso,
      publishedAt: published ? nowIso : null,
      version: 1,
    };

    if (newEvent.isDefault) {
      await adapter.clearDefaultExcept(newEvent.id);
    }
    await adapter.insertCountdown(buildRowFromEvent(newEvent));
    if (adapter.logAudit) {
      await adapter.logAudit({
        actorId: caller.uid,
        actorEmail: caller.email,
        action: "countdown.create",
        details: JSON.stringify({ id: newEvent.id, title: newEvent.title, category: newEvent.category }),
      }).catch(() => {});
    }

    return {
      status: 201,
      headers: { "Cache-Control": "no-store" },
      body: { success: true, countdown: newEvent, message: `Countdown "${newEvent.title}" created.` },
    };
  }

  // POST /api/admin/countdowns/:id/duplicate
  const duplicateMatch = path.match(/^\/api\/admin\/countdowns\/([^\/]+)\/duplicate$/);
  if (duplicateMatch && method === "POST") {
    if (!canCaller(caller, "countdowns.create")) {
      return {
        status: 403,
        body: { success: false, message: "Permission denied: missing countdowns.create privilege." },
      };
    }
    const sourceId = decodeURIComponent(duplicateMatch[1]);
    const existingRow = await adapter.getCountdownByIdOrSlug(sourceId);
    const source = formatCountdownEventRow(existingRow);
    if (!source) {
      return { status: 404, body: { success: false, message: "Source countdown event not found." } };
    }

    const nowIso = new Date().toISOString();
    const copyId = generateCountdownId();
    const copyTitle = `${source.title} (Copy)`.slice(0, 160);
    const cloned: CountdownEvent = {
      ...source,
      id: copyId,
      slug: slugifyCountdownTitle(copyTitle, copyId) + "-" + copyId.slice(-4),
      title: copyTitle,
      published: false,
      isDefault: false,
      isActive: true,
      scheduledPublishAt: null,
      publishedAt: null,
      createdBy: caller.email || caller.uid,
      updatedBy: caller.email || caller.uid,
      createdAt: nowIso,
      updatedAt: nowIso,
      version: 1,
    };

    await adapter.insertCountdown(buildRowFromEvent(cloned));
    if (adapter.logAudit) {
      await adapter.logAudit({
        actorId: caller.uid,
        actorEmail: caller.email,
        action: "countdown.duplicate",
        details: JSON.stringify({ sourceId: source.id, copyId: cloned.id, title: cloned.title }),
      }).catch(() => {});
    }

    return {
      status: 201,
      headers: { "Cache-Control": "no-store" },
      body: { success: true, countdown: cloned, message: `Countdown duplicated as "${cloned.title}".` },
    };
  }

  // POST /api/admin/countdowns/:id/publish
  const publishMatch = path.match(/^\/api\/admin\/countdowns\/([^\/]+)\/publish$/);
  if (publishMatch && method === "POST") {
    if (!canCaller(caller, "countdowns.publish")) {
      return {
        status: 403,
        body: { success: false, message: "Permission denied: missing countdowns.publish privilege." },
      };
    }
    const id = decodeURIComponent(publishMatch[1]);
    const existing = formatCountdownEventRow(await adapter.getCountdownByIdOrSlug(id));
    if (!existing) {
      return { status: 404, body: { success: false, message: "Countdown event not found." } };
    }

    const nowIso = new Date().toISOString();
    const nextPublished = body.published !== undefined ? Boolean(body.published) : !existing.published;
    const nextActive = body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive;
    let nextSched = existing.scheduledPublishAt || null;
    if (body.scheduledPublishAt !== undefined) {
      if (!body.scheduledPublishAt) {
        nextSched = null;
      } else {
        const parsed = toValidIsoDate(body.scheduledPublishAt);
        if (!parsed) {
          return { status: 400, body: { success: false, message: "Invalid scheduled publication date." } };
        }
        nextSched = parsed;
      }
    }

    const updated: CountdownEvent = {
      ...existing,
      published: nextPublished,
      isActive: nextActive,
      scheduledPublishAt: nextSched,
      publishedAt: nextPublished ? existing.publishedAt || nowIso : existing.publishedAt,
      updatedBy: caller.email || caller.uid,
      updatedAt: nowIso,
      version: existing.version + 1,
    };

    await adapter.updateCountdown(buildRowFromEvent(updated));
    if (adapter.logAudit) {
      await adapter.logAudit({
        actorId: caller.uid,
        actorEmail: caller.email,
        action: nextPublished ? "countdown.publish" : "countdown.unpublish",
        details: JSON.stringify({ id: updated.id, published: nextPublished, isActive: nextActive, scheduledPublishAt: nextSched }),
      }).catch(() => {});
    }

    return {
      status: 200,
      headers: { "Cache-Control": "no-store" },
      body: { success: true, countdown: updated },
    };
  }

  // POST /api/admin/countdowns/:id/set-default
  const defaultMatch = path.match(/^\/api\/admin\/countdowns\/([^\/]+)\/set-default$/);
  if (defaultMatch && method === "POST") {
    if (!canCaller(caller, "countdowns.publish")) {
      return {
        status: 403,
        body: { success: false, message: "Permission denied: missing countdowns.publish privilege." },
      };
    }
    const id = decodeURIComponent(defaultMatch[1]);
    const existing = formatCountdownEventRow(await adapter.getCountdownByIdOrSlug(id));
    if (!existing) {
      return { status: 404, body: { success: false, message: "Countdown event not found." } };
    }

    const nowIso = new Date().toISOString();
    const makeDefault = body.isDefault !== undefined ? Boolean(body.isDefault) : true;
    if (makeDefault) {
      await adapter.clearDefaultExcept(existing.id);
    }

    const updated: CountdownEvent = {
      ...existing,
      isDefault: makeDefault,
      updatedBy: caller.email || caller.uid,
      updatedAt: nowIso,
      version: existing.version + 1,
    };
    await adapter.updateCountdown(buildRowFromEvent(updated));

    return {
      status: 200,
      headers: { "Cache-Control": "no-store" },
      body: { success: true, countdown: updated },
    };
  }

  // PUT /api/admin/countdowns/:id (Update)
  const itemMatch = path.match(/^\/api\/admin\/countdowns\/([^\/]+)$/);
  if (itemMatch && method === "PUT") {
    const id = decodeURIComponent(itemMatch[1]);
    const existing = formatCountdownEventRow(await adapter.getCountdownByIdOrSlug(id));
    if (!existing) {
      return { status: 404, body: { success: false, message: "Countdown event not found." } };
    }

    if (!hasAnyCallerPerm(caller, ["countdowns.edit", "countdowns.publish", "countdowns.configure"])) {
      return {
        status: 403,
        body: { success: false, message: "Permission denied: missing countdown management privileges." },
      };
    }

    const nextTitle = body.title !== undefined ? String(body.title).trim() : existing.title;
    if (!nextTitle || nextTitle.length > 160) {
      return {
        status: 400,
        body: { success: false, message: "Event title is required and must be 160 characters or fewer." },
      };
    }

    const nextTargetDate =
      body.targetDate !== undefined || body.target_date !== undefined
        ? toValidIsoDate(body.targetDate ?? body.target_date)
        : existing.targetDate;
    if (!nextTargetDate) {
      return { status: 400, body: { success: false, message: "A valid target date and time is required." } };
    }

    let nextScheduled: string | null = existing.scheduledPublishAt || null;
    if (body.scheduledPublishAt !== undefined || body.scheduled_publish_at !== undefined) {
      const rawSched = body.scheduledPublishAt ?? body.scheduled_publish_at;
      if (!rawSched) {
        nextScheduled = null;
      } else {
        const parsed = toValidIsoDate(rawSched);
        if (!parsed) {
          return { status: 400, body: { success: false, message: "Invalid scheduled publication date." } };
        }
        nextScheduled = parsed;
      }
    }

    const nextDescription = body.description !== undefined ? String(body.description).trim().slice(0, 1000) : existing.description;
    const nextCategory = body.category !== undefined ? String(body.category).trim() || existing.category : existing.category;
    const nextTimezone = body.timezone !== undefined ? String(body.timezone).trim() || "UTC" : existing.timezone;
    const nextCompletion =
      body.completionMessage !== undefined || body.completion_message !== undefined
        ? String(body.completionMessage ?? body.completion_message).trim().slice(0, 500) || "The countdown has ended!"
        : existing.completionMessage;

    const contentChanged =
      nextTitle !== existing.title ||
      nextDescription !== existing.description ||
      nextCategory !== existing.category ||
      nextTargetDate !== existing.targetDate ||
      nextTimezone !== existing.timezone ||
      nextCompletion !== existing.completionMessage;

    if (contentChanged && !canCaller(caller, "countdowns.edit")) {
      return {
        status: 403,
        body: { success: false, message: "Permission denied: missing countdowns.edit privilege." },
      };
    }

    const nextTheme =
      body.theme !== undefined
        ? String(body.theme).toLowerCase() === "light"
          ? "light"
          : "dark"
        : existing.theme;
    const rawPreset = String(body.gradientPreset ?? body.gradient_preset ?? existing.gradientPreset);
    const nextPreset = COUNTDOWN_GRADIENT_PRESETS.some((p) => p.id === rawPreset)
      ? (rawPreset as CountdownEvent["gradientPreset"])
      : existing.gradientPreset;
    const nextCustomGrad =
      body.customGradient !== undefined || body.custom_gradient !== undefined
        ? sanitizeGradientString(body.customGradient ?? body.custom_gradient)
        : existing.customGradient || "";
    const nextBgColor =
      body.backgroundColor !== undefined || body.background_color !== undefined
        ? sanitizeCssColor(body.backgroundColor ?? body.background_color, existing.backgroundColor)
        : existing.backgroundColor;
    const nextTextColor =
      body.textColor !== undefined || body.text_color !== undefined
        ? sanitizeCssColor(body.textColor ?? body.text_color, existing.textColor)
        : existing.textColor;
    const nextAccentColor =
      body.accentColor !== undefined || body.accent_color !== undefined
        ? sanitizeCssColor(body.accentColor ?? body.accent_color, existing.accentColor)
        : existing.accentColor;
    const nextBgImageUrl =
      body.backgroundImageUrl !== undefined || body.background_image_url !== undefined
        ? sanitizeCountdownImageUrl(body.backgroundImageUrl ?? body.background_image_url)
        : existing.backgroundImageUrl || "";
    const nextBgImageKey =
      body.backgroundImageKey !== undefined || body.background_image_key !== undefined
        ? String(body.backgroundImageKey ?? body.background_image_key ?? "").trim()
        : existing.backgroundImageKey || "";
    const nextShowBranding = body.showBranding !== undefined ? Boolean(body.showBranding) : existing.showBranding;
    const nextBrandingText =
      body.brandingText !== undefined || body.branding_text !== undefined
        ? String(body.brandingText ?? body.branding_text).trim().slice(0, 120) || "Powered by Tonygists"
        : existing.brandingText;
    const nextBrandingUrl =
      body.brandingUrl !== undefined || body.branding_url !== undefined
        ? sanitizeBrandingUrl(body.brandingUrl ?? body.branding_url)
        : existing.brandingUrl;
    const nextAllowedDomains =
      body.allowedDomains !== undefined || body.allowed_domains !== undefined
        ? normalizeAllowedDomains(body.allowedDomains ?? body.allowed_domains)
        : existing.allowedDomains;

    const configChanged =
      nextTheme !== existing.theme ||
      nextPreset !== existing.gradientPreset ||
      nextCustomGrad !== (existing.customGradient || "") ||
      nextBgColor !== existing.backgroundColor ||
      nextTextColor !== existing.textColor ||
      nextAccentColor !== existing.accentColor ||
      nextBgImageUrl !== (existing.backgroundImageUrl || "") ||
      nextShowBranding !== existing.showBranding ||
      nextBrandingText !== existing.brandingText ||
      nextBrandingUrl !== existing.brandingUrl ||
      JSON.stringify(nextAllowedDomains) !== JSON.stringify(existing.allowedDomains);

    if (configChanged && !canCaller(caller, "countdowns.configure")) {
      return {
        status: 403,
        body: { success: false, message: "Permission denied: missing countdowns.configure privilege." },
      };
    }

    const nextActive = body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive;
    const nextPublished = body.published !== undefined ? Boolean(body.published) : existing.published;
    const nextDefault = body.isDefault !== undefined ? Boolean(body.isDefault) : existing.isDefault;

    const publishChanged =
      nextActive !== existing.isActive ||
      nextPublished !== existing.published ||
      nextDefault !== existing.isDefault ||
      (nextScheduled || null) !== (existing.scheduledPublishAt || null);

    if (publishChanged && !canCaller(caller, "countdowns.publish")) {
      return {
        status: 403,
        body: { success: false, message: "Permission denied: missing countdowns.publish privilege." },
      };
    }

    const nowIso = new Date().toISOString();
    const updated: CountdownEvent = {
      ...existing,
      slug: body.slug ? slugifyCountdownTitle(String(body.slug), existing.id) : existing.slug,
      title: nextTitle,
      description: nextDescription,
      category: nextCategory,
      targetDate: nextTargetDate,
      timezone: nextTimezone,
      completionMessage: nextCompletion,
      theme: nextTheme,
      gradientPreset: nextPreset,
      customGradient: nextCustomGrad,
      backgroundColor: nextBgColor,
      textColor: nextTextColor,
      accentColor: nextAccentColor,
      backgroundImageUrl: nextBgImageUrl,
      backgroundImageKey: nextBgImageUrl ? nextBgImageKey : "",
      showBranding: nextShowBranding,
      brandingText: nextBrandingText,
      brandingUrl: nextBrandingUrl,
      allowedDomains: nextAllowedDomains,
      isActive: nextActive,
      published: nextPublished,
      isDefault: nextDefault,
      scheduledPublishAt: nextScheduled,
      updatedBy: caller.email || caller.uid,
      updatedAt: nowIso,
      publishedAt: nextPublished ? existing.publishedAt || nowIso : existing.publishedAt,
      version: existing.version + 1,
    };

    if (updated.isDefault) {
      await adapter.clearDefaultExcept(updated.id);
    }
    await adapter.updateCountdown(buildRowFromEvent(updated));

    // Delete replaced R2 background image if no longer used anywhere
    if (
      existing.backgroundImageKey &&
      existing.backgroundImageKey !== updated.backgroundImageKey &&
      adapter.deleteR2Key
    ) {
      const stillReferenced = adapter.isBackgroundKeyReferencedElsewhere
        ? await adapter.isBackgroundKeyReferencedElsewhere(existing.backgroundImageKey, updated.id).catch(() => true)
        : false;
      if (!stillReferenced) {
        await adapter.deleteR2Key(existing.backgroundImageKey).catch(() => {});
      }
    }

    if (adapter.logAudit) {
      await adapter.logAudit({
        actorId: caller.uid,
        actorEmail: caller.email,
        action: "countdown.update",
        details: JSON.stringify({ id: updated.id, title: updated.title, version: updated.version }),
      }).catch(() => {});
    }

    return {
      status: 200,
      headers: { "Cache-Control": "no-store" },
      body: { success: true, countdown: updated, message: `Countdown "${updated.title}" saved.` },
    };
  }

  // DELETE /api/admin/countdowns/:id
  if (itemMatch && method === "DELETE") {
    if (!canCaller(caller, "countdowns.delete")) {
      return {
        status: 403,
        body: { success: false, message: "Permission denied: missing countdowns.delete privilege." },
      };
    }
    const id = decodeURIComponent(itemMatch[1]);
    const existing = formatCountdownEventRow(await adapter.getCountdownByIdOrSlug(id));
    if (!existing) {
      return { status: 404, body: { success: false, message: "Countdown event not found." } };
    }

    await adapter.deleteCountdown(existing.id);

    if (existing.backgroundImageKey && adapter.deleteR2Key) {
      const stillReferenced = adapter.isBackgroundKeyReferencedElsewhere
        ? await adapter.isBackgroundKeyReferencedElsewhere(existing.backgroundImageKey, existing.id).catch(() => true)
        : false;
      if (!stillReferenced) {
        await adapter.deleteR2Key(existing.backgroundImageKey).catch(() => {});
      }
    }

    if (adapter.logAudit) {
      await adapter.logAudit({
        actorId: caller.uid,
        actorEmail: caller.email,
        action: "countdown.delete",
        details: JSON.stringify({ id: existing.id, title: existing.title }),
      }).catch(() => {});
    }

    return {
      status: 200,
      headers: { "Cache-Control": "no-store" },
      body: { success: true, id: existing.id, message: `Countdown "${existing.title}" deleted.` },
    };
  }

  return null;
}
