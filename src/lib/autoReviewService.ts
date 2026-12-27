/**
 * Unified backend service for the Tonygists App Store Auto Review Generator & Review Management System.
 * Used identically by Express (`server.ts`) and Cloudflare Workers (`workerExtraRoutes.ts` / `worker.ts`).
 */

import { hasUserPermission, normalizeUserRole } from "./permissions";
import {
  DEFAULT_AUTO_REVIEW_SETTINGS,
  buildEditorialBatchPrompt,
  buildEditorialSystemInstruction,
  clampRating,
  computeCommentFingerprint,
  generateRatingDistribution,
  generateUniqueDisplayNames,
  isReservedReviewerName,
  isRoboticMetadataReview,
  normalizeReviewerName,
  sanitizeLanguage,
  sanitizeReviewStatus,
  sanitizeReviewType,
  sanitizeWritingStyle,
  type AppMetadataForPrompt,
  type AppReviewStats,
  type AutoReviewSettings,
  type ReviewGenerationJob,
  type ReviewStatus,
  type ReviewType,
  type ReviewWritingStyle,
  type ReviewerNameRecord,
} from "./autoReviewConfig";
import { generateLocalEditorialDrafts } from "./localReviewEngine";

export interface ReviewDbRow {
  id: string;
  app_id: string;
  user_id: string;
  user_name: string;
  reviewer_name: string;
  user_email: string;
  rating: number;
  comment: string;
  helpful_count: number;
  is_editorial: number;
  editorial_title: string;
  review_type: string;
  ai_generated: number;
  status: string;
  writing_style: string;
  language: string;
  comment_hash: string;
  generation_job_id: string;
  approved_at: string | null;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReviewListQuery {
  appId?: string;
  status?: string;
  reviewType?: string;
  aiGenerated?: string;
  rating?: number;
  search?: string;
  date?: string;
  dateFrom?: string;
  dateTo?: string;
  sort?: "newest" | "oldest" | "highest" | "lowest" | "helpful";
  page?: number;
  limit?: number;
}

export interface AiGeneratedDraftItem {
  rating: number;
  comment: string;
}

export interface AiProviderResult {
  items: AiGeneratedDraftItem[];
  provider: string;
  model: string;
}

export interface AiProviderStatus {
  configured: boolean;
  localEngineAvailable?: boolean;
  geminiConfigured: boolean;
  workersAiConfigured: boolean;
  queueConfigured: boolean;
  turnstileConfigured: boolean;
  activeProviderLabel: string;
  missingNotes: string[];
}

export interface AutoReviewCaller {
  uid: string;
  email: string;
  role: string;
  permissions?: Record<string, any>;
  adminPrivileges?: Record<string, any>;
}

export interface AutoReviewApiResult {
  status: number;
  body: any;
  headers?: Record<string, string>;
}

export interface AutoReviewStorageAdapter {
  listApps(): Promise<AppMetadataForPrompt[]>;
  getAppById(id: string): Promise<AppMetadataForPrompt | null>;
  listReviews(query: ReviewListQuery): Promise<{ rows: ReviewDbRow[]; total: number }>;
  getReviewById(id: string): Promise<ReviewDbRow | null>;
  insertReview(row: ReviewDbRow): Promise<void>;
  updateReview(id: string, patch: Partial<ReviewDbRow>): Promise<void>;
  deleteReview(id: string): Promise<void>;
  deleteReviewsByApp?(appId: string): Promise<{ deletedIds: string[]; deletedCount: number; failedItems: Array<{ id: string; reason: string }> }>;
  getAppReviewStats(appId: string): Promise<AppReviewStats>;
  syncAppAggregates(appId: string): Promise<AppReviewStats>;
  getAllAppsReviewStats(): Promise<AppReviewStats[]>;
  getExistingCommentHashesForApp(appId: string): Promise<Set<string>>;
  getAllNormalizedReviewerNames(): Promise<Set<string>>;
  listReviewerNames(params: { search?: string; appId?: string; page?: number; limit?: number }): Promise<{ rows: ReviewerNameRecord[]; total: number }>;
  getReviewerNameById(id: string): Promise<ReviewerNameRecord | null>;
  insertReviewerName(rec: ReviewerNameRecord): Promise<void>;
  updateReviewerName(id: string, displayName: string, normalizedName: string): Promise<void>;
  deleteReviewerName(id: string): Promise<void>;
  createJob(job: ReviewGenerationJob): Promise<void>;
  updateJob(job: ReviewGenerationJob): Promise<void>;
  getJob(id: string): Promise<ReviewGenerationJob | null>;
  listJobs(limit: number): Promise<ReviewGenerationJob[]>;
  getSettings(): Promise<AutoReviewSettings>;
  saveSettings(settings: AutoReviewSettings): Promise<void>;
  logAudit?(entry: { actorId: string; actorEmail: string; action: string; details: string }): Promise<void>;
  getProviderStatus(): AiProviderStatus;
  generateWithAi(params: {
    prompt: string;
    systemInstruction: string;
    expectedCount: number;
    preferredProvider: "local" | "auto" | "gemini" | "workers_ai";
  }): Promise<AiProviderResult>;
  enqueueBulkJob?(jobId: string): Promise<boolean>;
}

// Per-isolate / per-process rate limiter (sliding 60s window keyed by user UID)
const rateBuckets = new Map<string, number[]>();

function checkRateLimit(actorId: string, limitPerMinute: number): { allowed: boolean; retryAfterSec: number } {
  const safeLimit = Math.max(1, Math.min(200, Number(limitPerMinute) || 20));
  const now = Date.now();
  const windowStart = now - 60_000;
  const list = (rateBuckets.get(actorId) || []).filter((ts) => ts >= windowStart);
  if (list.length >= safeLimit) {
    const oldest = list[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000));
    rateBuckets.set(actorId, list);
    return { allowed: false, retryAfterSec };
  }
  list.push(now);
  rateBuckets.set(actorId, list);
  return { allowed: true, retryAfterSec: 0 };
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function canAccessReviewAdmin(caller: AutoReviewCaller | null | undefined, action: "view" | "generate" | "moderate" | "settings"): boolean {
  if (!caller || !caller.uid) return false;
  const role = normalizeUserRole(caller.role);
  if (role === "super_admin" || role === "admin") return true;
  if (action === "settings") {
    return hasUserPermission(caller, "reviews.moderate") || hasUserPermission(caller, "settings.manage");
  }
  if (action === "moderate") {
    return hasUserPermission(caller, "reviews.moderate");
  }
  return hasUserPermission(caller, "reviews.moderate") || hasUserPermission(caller, "reviews.reply");
}

export function formatReviewRow(row: ReviewDbRow) {
  const displayName = (row.reviewer_name || row.user_name || "Verified User").trim();
  const isSystemEd = row.review_type === "system_editorial" && !Boolean(row.ai_generated);
  const isAi = !isSystemEd && (Boolean(row.ai_generated) || row.review_type === "ai_editorial");
  const isEd = Boolean(row.is_editorial) || row.review_type === "editorial" || isAi || isSystemEd;
  const reviewType: ReviewType = sanitizeReviewType(
    row.review_type,
    isSystemEd ? "system_editorial" : isAi ? "ai_editorial" : isEd ? "editorial" : "customer"
  );
  const status: ReviewStatus = sanitizeReviewStatus(row.status, "published");
  const rawEditorialTitle = String(row.editorial_title || "").trim();
  const rawEditorialLower = rawEditorialTitle.toLowerCase();
  const isRemovedEditorialDefault =
    !rawEditorialTitle ||
    rawEditorialLower === "system-generated editorial" ||
    rawEditorialLower.startsWith("our editorial team takes a closer look");
  const editorialTitle = isSystemEd
    ? isRemovedEditorialDefault
      ? "Sample Review"
      : rawEditorialTitle
    : rawEditorialTitle ||
      (isAi
        ? "Sample Review"
        : isEd
          ? "Official Store Editorial"
          : "");

  const isRoboticLegacy = isRoboticMetadataReview(row.comment, {
    reviewType,
    aiGenerated: isAi,
    isEditorial: isEd,
    editorialTitle: row.editorial_title,
  });

  return {
    id: row.id,
    appId: row.app_id,
    userId: row.user_id || (isSystemEd ? "system-editorial" : isAi ? "ai-editorial" : "anon"),
    userName: displayName,
    reviewerName: displayName,
    userPhoto: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(displayName)}`,
    userEmail: row.user_email || "",
    rating: clampRating(row.rating, 4),
    comment: row.comment || "",
    helpfulCount: Number(row.helpful_count || 0),
    isEditorial: isEd,
    editorialTitle,
    reviewType,
    aiGenerated: isAi,
    isRoboticLegacy,
    status,
    writingStyle: row.writing_style || "",
    language: row.language || "English",
    commentHash: row.comment_hash || "",
    generationJobId: row.generation_job_id || "",
    approvedAt: row.approved_at || null,
    approvedBy: row.approved_by || null,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
  };
}

/**
 * Safely parses JSON array output returned by Gemini Interactions API or Workers AI.
 */
export function parseAiDraftArray(rawText: string, fallbackRatings: number[]): AiGeneratedDraftItem[] {
  const cleaned = String(rawText || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  if (!cleaned) return [];

  let parsed: any = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("[");
    const end = cleaned.lastIndexOf("]");
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return [];
      }
    } else {
      return [];
    }
  }

  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.reviews)
      ? parsed.reviews
      : Array.isArray(parsed?.items)
        ? parsed.items
        : [];

  return list
    .map((entry: any, idx: number) => {
      const comment = String(entry?.comment || entry?.text || entry?.review || "").trim();
      if (comment.length < 10) return null;
      const rating = clampRating(entry?.rating ?? fallbackRatings[idx] ?? 4, 4);
      return { rating, comment: comment.slice(0, 2000) };
    })
    .filter((item: AiGeneratedDraftItem | null): item is AiGeneratedDraftItem => Boolean(item));
}

/**
 * Calls the Gemini Interactions API over REST (zero Node SDK dependency — ideal for Cloudflare Workers).
 */
export async function callGeminiInteractionsRest(params: {
  apiKey: string;
  model?: string;
  prompt: string;
  systemInstruction: string;
  expectedCount: number;
}): Promise<AiProviderResult> {
  const model = params.model || "gemini-helium";
  const endpoint = "https://generativelanguage.googleapis.com/v1beta/interactions";
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": params.apiKey,
      "User-Agent": "aistudio-build",
    },
    body: JSON.stringify({
      model,
      input: params.prompt,
      system_instruction: params.systemInstruction,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "array",
          items: {
            type: "object",
            properties: {
              rating: { type: "integer", minimum: 1, maximum: 5 },
              comment: { type: "string" },
            },
            required: ["rating", "comment"],
          },
        },
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini API HTTP ${res.status}: ${errText.slice(0, 240) || res.statusText}`);
  }

  const payload: any = await res.json();
  let outputText = "";
  if (typeof payload?.output_text === "string") {
    outputText = payload.output_text;
  } else if (Array.isArray(payload?.steps)) {
    for (let i = payload.steps.length - 1; i >= 0; i--) {
      const step = payload.steps[i];
      if (step?.type === "model_output" && Array.isArray(step.content)) {
        const joined = step.content
          .filter((c: any) => c?.type === "text" && typeof c.text === "string")
          .map((c: any) => c.text)
          .join("");
        if (joined) {
          outputText = joined;
          break;
        }
      }
    }
  }

  const items = parseAiDraftArray(outputText, Array(params.expectedCount).fill(4));
  if (items.length === 0) {
    throw new Error("Gemini API returned empty or unparseable review drafts.");
  }
  return { items, provider: "gemini", model };
}

/**
 * Calls Cloudflare Workers AI binding (`env.AI.run(...)`) when configured.
 */
export async function callCloudflareWorkersAi(params: {
  aiBinding: any;
  model?: string;
  prompt: string;
  systemInstruction: string;
  expectedCount: number;
}): Promise<AiProviderResult> {
  const model = params.model || "@cf/meta/llama-3.1-8b-instruct";
  const result: any = await params.aiBinding.run(model, {
    messages: [
      { role: "system", content: params.systemInstruction },
      { role: "user", content: params.prompt },
    ],
    max_tokens: Math.min(4096, Math.max(512, params.expectedCount * 220)),
  });

  const text =
    typeof result === "string"
      ? result
      : typeof result?.response === "string"
        ? result.response
        : typeof result?.text === "string"
          ? result.text
          : JSON.stringify(result || "");

  const items = parseAiDraftArray(text, Array(params.expectedCount).fill(4));
  if (items.length === 0) {
    throw new Error("Cloudflare Workers AI returned empty or unparseable review drafts.");
  }
  return { items, provider: "workers_ai", model };
}

async function resolveEditorialDrafts(params: {
  adapter: AutoReviewStorageAdapter;
  app: AppMetadataForPrompt;
  batchSize: number;
  batchRatings: number[];
  style: ReviewWritingStyle;
  language: string;
  avoidComments: string[];
  existingHashes: Set<string>;
  preferredProvider: AutoReviewSettings["preferredProvider"];
  seedOffset: number;
}): Promise<{
  result: AiProviderResult;
  isExternalAi: boolean;
  fallbackNote: string;
}> {
  const { adapter, app, batchSize, batchRatings, style, language, avoidComments, existingHashes, preferredProvider, seedOffset } = params;
  const wantExternal = preferredProvider === "gemini" || preferredProvider === "workers_ai";
  const status = adapter.getProviderStatus();

  const canTryWorkersAi = preferredProvider === "workers_ai" && status.workersAiConfigured;
  const canTryGemini = preferredProvider === "gemini" && status.geminiConfigured;

  let fallbackNote = "";
  if (wantExternal && (canTryWorkersAi || canTryGemini)) {
    const prompt = buildEditorialBatchPrompt({
      app,
      count: batchSize,
      style,
      language,
      ratings: batchRatings,
      avoidComments,
    });
    const systemInstruction = buildEditorialSystemInstruction();
    try {
      const aiRes = await adapter.generateWithAi({
        prompt,
        systemInstruction,
        expectedCount: batchSize,
        preferredProvider,
      });
      const cleanAiItems = (aiRes?.items || []).filter(
        (item) => item?.comment && !isRoboticMetadataReview(item.comment, { reviewType: "ai_editorial", aiGenerated: 1 })
      );
      if (cleanAiItems.length > 0) {
        return { result: { ...aiRes, items: cleanAiItems }, isExternalAi: true, fallbackNote: "" };
      }
      fallbackNote = "External AI returned empty or metadata-style output — used built-in sample generator.";
    } catch (err: any) {
      fallbackNote = `External AI unavailable (${err?.message || "error"}) — used built-in editorial generator.`;
    }
  } else if (wantExternal) {
    fallbackNote = `Selected optional AI provider (${preferredProvider}) is not configured — used built-in editorial generator.`;
  }

  const localItems = generateLocalEditorialDrafts({
    app,
    count: batchSize,
    style,
    language,
    ratings: batchRatings,
    existingHashes,
    seedOffset,
  });

  return {
    result: {
      items: localItems,
      provider: "local_engine",
      model: "tonygists-editorial-v1",
    },
    isExternalAi: false,
    fallbackNote,
  };
}

async function generateAppDraftsChunked(params: {
  adapter: AutoReviewStorageAdapter;
  app: AppMetadataForPrompt;
  count: number;
  style: ReviewWritingStyle;
  language: string;
  minRating: number;
  maxRating: number;
  jobId: string;
  settings: AutoReviewSettings;
  actor: AutoReviewCaller;
  existingNames: Set<string>;
}): Promise<{
  createdReviews: any[];
  failedCount: number;
  provider: string;
  model: string;
  errors: string[];
}> {
  const { adapter, app, count, style, language, minRating, maxRating, jobId, settings, actor, existingNames } = params;
  const CHUNK_SIZE = 10;

  const existingHashes = await adapter.getExistingCommentHashesForApp(app.id);
  const avoidComments: string[] = [];
  const createdReviews: any[] = [];
  let failedCount = 0;
  let lastProvider = "local_engine";
  let lastModel = "tonygists-editorial-v1";
  const errors: string[] = [];

  const recent = await adapter.listReviews({ appId: app.id, limit: 15, page: 1, sort: "newest" });
  for (const r of recent.rows) {
    if (r.comment) avoidComments.push(r.comment);
  }

  const ratingsPool = generateRatingDistribution(count, minRating, maxRating);
  const namesPool = generateUniqueDisplayNames(count, existingNames, Math.floor(Math.random() * 10000));
  let nameCursor = 0;
  let ratingCursor = 0;
  let remaining = count;
  let chunkSeed = Math.floor(Math.random() * 1000);

  while (remaining > 0) {
    const batchSize = Math.min(CHUNK_SIZE, remaining);
    const batchRatings = ratingsPool.slice(ratingCursor, ratingCursor + batchSize);
    while (batchRatings.length < batchSize) batchRatings.push(clampRating(4, 4));
    ratingCursor += batchSize;

    const resolved = await resolveEditorialDrafts({
      adapter,
      app,
      batchSize,
      batchRatings,
      style,
      language,
      avoidComments,
      existingHashes,
      preferredProvider: settings.preferredProvider || "local",
      seedOffset: chunkSeed + createdReviews.length,
    });
    chunkSeed += 37;

    if (resolved.fallbackNote && !errors.includes(resolved.fallbackNote)) {
      errors.push(resolved.fallbackNote);
    }

    const aiResult = resolved.result;
    const isExternalAi = resolved.isExternalAi;
    lastProvider = aiResult.provider;
    lastModel = aiResult.model;

    let savedInChunk = 0;
    for (let i = 0; i < aiResult.items.length && savedInChunk < batchSize; i++) {
      const candidate = aiResult.items[i];
      const comment = String(candidate.comment || "").trim().slice(0, 2000);
      if (comment.length < 10) {
        failedCount++;
        continue;
      }

      const fingerprint = computeCommentFingerprint(comment);
      if (fingerprint && existingHashes.has(fingerprint)) {
        failedCount++;
        errors.push("Skipped duplicate comment generated for this application.");
        continue;
      }

      const displayName =
        namesPool[nameCursor++] ||
        generateUniqueDisplayNames(1, existingNames, nameCursor + createdReviews.length)[0];
      const normName = normalizeReviewerName(displayName);
      existingNames.add(normName);
      if (fingerprint) existingHashes.add(fingerprint);
      avoidComments.unshift(comment);

      const nowIso = new Date().toISOString();
      const reviewId = makeId(isExternalAi ? "review_ai" : "review_sys");
      const rawLabel = String(settings.aiDisclosureLabel || "").trim();
      const rawLabelLower = rawLabel.toLowerCase();
      const editorialTitle = isExternalAi
        ? "Sample Review"
        : rawLabel &&
            !/^ai[- ]generated/i.test(rawLabel) &&
            rawLabelLower !== "system-generated editorial" &&
            !rawLabelLower.startsWith("our editorial team takes a closer look")
          ? rawLabel
          : "Sample Review";

      const row: ReviewDbRow = {
        id: reviewId,
        app_id: app.id,
        user_id: actor.uid || (isExternalAi ? "ai-editorial" : "system-editorial"),
        user_name: displayName,
        reviewer_name: displayName,
        user_email: "",
        rating: clampRating(candidate.rating ?? batchRatings[i] ?? 4, 4),
        comment,
        helpful_count: 0,
        is_editorial: 1,
        editorial_title: editorialTitle,
        review_type: isExternalAi ? "ai_editorial" : "system_editorial",
        ai_generated: isExternalAi ? 1 : 0,
        status: "draft",
        writing_style: style,
        language,
        comment_hash: fingerprint,
        generation_job_id: jobId,
        approved_at: null,
        approved_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      };

      await adapter.insertReview(row);
      await adapter
        .insertReviewerName({
          id: makeId("rname"),
          displayName,
          normalizedName: normName,
          appId: app.id,
          reviewId,
          source: "auto",
          createdAt: nowIso,
        })
        .catch(() => {});

      createdReviews.push(formatReviewRow(row));
      savedInChunk++;
    }

    if (aiResult.items.length < batchSize) {
      failedCount += batchSize - savedInChunk;
    }
    remaining -= batchSize;
  }

  return {
    createdReviews,
    failedCount,
    provider: lastProvider,
    model: lastModel,
    errors,
  };
}

/**
 * Processes a queued bulk generation job end-to-end (callable directly or from a Cloudflare Queue consumer).
 */
export async function processBulkReviewJob(
  adapter: AutoReviewStorageAdapter,
  jobId: string,
  actor?: AutoReviewCaller
): Promise<ReviewGenerationJob | null> {
  const job = await adapter.getJob(jobId);
  if (!job) return null;

  const settings = await adapter.getSettings();
  const effectiveActor: AutoReviewCaller = actor || {
    uid: job.createdBy || "system-queue",
    email: job.createdByEmail || "",
    role: "admin",
  };

  job.status = "processing";
  job.updatedAt = new Date().toISOString();
  await adapter.updateJob(job);

  const existingNames = await adapter.getAllNormalizedReviewerNames();
  const errorMessages: string[] = [];
  let generatedTotal = 0;
  let failedTotal = 0;
  let appsProcessed = 0;

  for (const appId of job.targetAppIds) {
    const app = await adapter.getAppById(appId);
    if (!app) {
      failedTotal += job.requestedPerApp;
      appsProcessed++;
      errorMessages.push(`App not found: ${appId}`);
      job.failedCount = failedTotal;
      job.appsProcessed = appsProcessed;
      job.updatedAt = new Date().toISOString();
      await adapter.updateJob(job);
      continue;
    }

    const res = await generateAppDraftsChunked({
      adapter,
      app,
      count: job.requestedPerApp,
      style: sanitizeWritingStyle(job.writingStyle),
      language: sanitizeLanguage(job.language),
      minRating: settings.minRating,
      maxRating: settings.maxRating,
      jobId: job.id,
      settings,
      actor: effectiveActor,
      existingNames,
    });

    generatedTotal += res.createdReviews.length;
    failedTotal += res.failedCount;
    appsProcessed++;
    if (res.provider) job.provider = res.provider;
    if (res.model) job.model = res.model;
    if (res.errors.length) {
      errorMessages.push(`${app.name}: ${res.errors[0]}`);
    }

    job.generatedCount = generatedTotal;
    job.failedCount = failedTotal;
    job.appsProcessed = appsProcessed;
    job.errorSummary = errorMessages.slice(0, 5).join(" | ");
    job.updatedAt = new Date().toISOString();
    await adapter.updateJob(job);
  }

  job.completedAt = new Date().toISOString();
  job.updatedAt = job.completedAt;
  job.status =
    generatedTotal === 0 && failedTotal > 0
      ? "failed"
      : failedTotal > 0
        ? "partial"
        : "completed";
  await adapter.updateJob(job);

  if (adapter.logAudit) {
    await adapter
      .logAudit({
        actorId: effectiveActor.uid,
        actorEmail: effectiveActor.email,
        action: "reviews.bulk_generate",
        details: `Bulk job ${job.id}: ${generatedTotal} generated, ${failedTotal} failed across ${appsProcessed} apps (${job.status})`,
      })
      .catch(() => {});
  }

  return job;
}

export async function quarantineRoboticReviews(
  adapter: AutoReviewStorageAdapter,
  options?: { appId?: string; dryRun?: boolean }
): Promise<{
  scannedCount: number;
  matchedPublishedCount: number;
  quarantinedCount: number;
  alreadyHiddenCount: number;
  preservedCustomerCount: number;
  affectedAppIds: string[];
  quarantinedIds: string[];
}> {
  const dryRun = Boolean(options?.dryRun);
  const scopeAppId = options?.appId ? String(options.appId).trim() : undefined;
  const pageSize = 200;
  let page = 1;
  let scannedCount = 0;
  let matchedPublishedCount = 0;
  let quarantinedCount = 0;
  let alreadyHiddenCount = 0;
  let preservedCustomerCount = 0;
  const affectedApps = new Set<string>();
  const quarantinedIds: string[] = [];
  const nowIso = new Date().toISOString();

  while (true) {
    const res = await adapter.listReviews({
      appId: scopeAppId,
      page,
      limit: pageSize,
      sort: "oldest",
    });
    const rows = Array.isArray(res.rows) ? res.rows : [];
    if (rows.length === 0) break;

    for (const row of rows) {
      scannedCount++;
      const isRobotic = isRoboticMetadataReview(row.comment, {
        reviewType: row.review_type,
        aiGenerated: row.ai_generated,
        isEditorial: row.is_editorial,
        editorialTitle: row.editorial_title,
      });

      if (!isRobotic) {
        if (String(row.review_type || "customer") === "customer" && !row.is_editorial && !row.ai_generated) {
          preservedCustomerCount++;
        }
        continue;
      }

      const status = String(row.status || "published").toLowerCase();
      if (status !== "published") {
        alreadyHiddenCount++;
        continue;
      }

      matchedPublishedCount++;
      affectedApps.add(row.app_id);
      quarantinedIds.push(row.id);

      if (!dryRun) {
        const rawTitle = String(row.editorial_title || "").trim().toLowerCase();
        const clearTitle =
          !rawTitle ||
          rawTitle === "system-generated editorial" ||
          rawTitle.startsWith("our editorial team takes a closer look");
        await adapter.updateReview(row.id, {
          status: "draft",
          ...(clearTitle ? { editorial_title: "Sample Review" } : {}),
          updated_at: nowIso,
        });
        quarantinedCount++;
      }
    }

    if (scannedCount >= res.total || rows.length < pageSize) break;
    page++;
  }

  if (!dryRun && affectedApps.size > 0) {
    for (const appId of affectedApps) {
      await adapter.syncAppAggregates(appId).catch(() => {});
    }
  }

  return {
    scannedCount,
    matchedPublishedCount,
    quarantinedCount,
    alreadyHiddenCount,
    preservedCustomerCount,
    affectedAppIds: Array.from(affectedApps),
    quarantinedIds,
  };
}

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
};

/**
 * Unified HTTP request router for all `/api/admin/reviews/*` and `/api/apps/:appId/reviews/stats` routes.
 */
export async function handleAutoReviewApiRoute(params: {
  path: string;
  method: string;
  query: Record<string, string | undefined>;
  body: any;
  caller: AutoReviewCaller | null;
  adapter: AutoReviewStorageAdapter;
}): Promise<AutoReviewApiResult | null> {
  const { path, method, query, body, caller, adapter } = params;

  // 1. Public SQL-aggregated stats for a single app: GET /api/apps/:appId/reviews/stats
  const publicStatsMatch = path.match(/^\/api\/apps\/([^\/]+)\/reviews\/stats$/);
  if (publicStatsMatch && method === "GET") {
    const appId = decodeURIComponent(publicStatsMatch[1]);
    const stats = await adapter.getAppReviewStats(appId);
    return { status: 200, body: { success: true, stats }, headers: NO_STORE_HEADERS };
  }

  if (!path.startsWith("/api/admin/reviews")) {
    return null;
  }

  // Enforce authentication for all admin review endpoints
  if (!caller || !caller.uid) {
    return {
      status: 401,
      body: { success: false, message: "Authentication required to access review management." },
      headers: NO_STORE_HEADERS,
    };
  }

  // 2. Overview & Analytics: GET /api/admin/reviews/overview
  if (path === "/api/admin/reviews/overview" && method === "GET") {
    if (!canAccessReviewAdmin(caller, "view")) {
      return { status: 403, body: { success: false, message: "Forbidden: reviews.moderate or reviews.reply required." }, headers: NO_STORE_HEADERS };
    }
    const [apps, perAppStats, settings, jobs, namesRes] = await Promise.all([
      adapter.listApps(),
      adapter.getAllAppsReviewStats(),
      adapter.getSettings(),
      adapter.listJobs(15),
      adapter.listReviewerNames({ page: 1, limit: 1 }),
    ]);

    const appMetaMap = new Map(apps.map((a) => [a.id.toLowerCase(), a]));
    const statsMap = new Map(perAppStats.map((s) => [s.appId.toLowerCase(), s]));

    const combinedAppStats: AppReviewStats[] = apps.map((a) => {
      const existing = statsMap.get(a.id.toLowerCase());
      return existing
        ? { ...existing, appName: a.name, category: a.category || "" }
        : {
            appId: a.id,
            appName: a.name,
            category: a.category || "",
            totalPublished: 0,
            totalAiEditorial: 0,
            totalSystemEditorial: 0,
            totalOfficialEditorial: 0,
            totalCustomer: 0,
            totalPending: 0,
            totalDrafts: 0,
            totalRejected: 0,
            averageRating: 0,
            distribution: [0, 0, 0, 0, 0],
          };
    });

    // Include any orphaned app IDs present in reviews table
    for (const s of perAppStats) {
      if (!appMetaMap.has(s.appId.toLowerCase())) {
        combinedAppStats.push({ ...s, appName: s.appId, category: "" });
      }
    }

    const totals = combinedAppStats.reduce(
      (acc, s) => {
        acc.totalPublished += s.totalPublished;
        acc.totalAiEditorial += s.totalAiEditorial;
        acc.totalSystemEditorial += Number(s.totalSystemEditorial || 0);
        acc.totalOfficialEditorial += s.totalOfficialEditorial;
        acc.totalCustomer += s.totalCustomer;
        acc.totalPending += s.totalPending;
        acc.totalDrafts += s.totalDrafts;
        acc.totalRejected += s.totalRejected;
        acc.weightedSum += s.averageRating * s.totalPublished;
        return acc;
      },
      {
        totalPublished: 0,
        totalAiEditorial: 0,
        totalSystemEditorial: 0,
        totalOfficialEditorial: 0,
        totalCustomer: 0,
        totalPending: 0,
        totalDrafts: 0,
        totalRejected: 0,
        weightedSum: 0,
        averageRating: 0,
        uniqueReviewerNames: namesRes.total,
      }
    );
    totals.averageRating =
      totals.totalPublished > 0
        ? Math.round((totals.weightedSum / totals.totalPublished) * 10) / 10
        : 0;

    return {
      status: 200,
      body: {
        success: true,
        totals,
        perAppStats: combinedAppStats,
        settings,
        providerStatus: adapter.getProviderStatus(),
        recentJobs: jobs,
      },
      headers: NO_STORE_HEADERS,
    };
  }

  // 3. System Settings: GET/POST /api/admin/reviews/settings
  if (path === "/api/admin/reviews/settings") {
    if (method === "GET") {
      if (!canAccessReviewAdmin(caller, "view")) {
        return { status: 403, body: { success: false, message: "Forbidden." }, headers: NO_STORE_HEADERS };
      }
      const settings = await adapter.getSettings();
      return {
        status: 200,
        body: { success: true, settings, providerStatus: adapter.getProviderStatus() },
        headers: NO_STORE_HEADERS,
      };
    }
    if (method === "POST" || method === "PUT") {
      if (!canAccessReviewAdmin(caller, "settings")) {
        return { status: 403, body: { success: false, message: "Forbidden: reviews.moderate or settings.manage required." }, headers: NO_STORE_HEADERS };
      }
      const prev = await adapter.getSettings();
      const minRating = clampRating(body?.minRating ?? prev.minRating, 1);
      const maxRating = Math.max(minRating, clampRating(body?.maxRating ?? prev.maxRating, 5));
      const next: AutoReviewSettings = {
        defaultWritingStyle: sanitizeWritingStyle(body?.defaultWritingStyle ?? prev.defaultWritingStyle),
        defaultLanguage: sanitizeLanguage(body?.defaultLanguage ?? prev.defaultLanguage),
        maxDraftsPerAppRequest: Math.min(200, Math.max(1, Number(body?.maxDraftsPerAppRequest ?? prev.maxDraftsPerAppRequest) || 100)),
        maxBulkAppsPerJob: Math.min(200, Math.max(1, Number(body?.maxBulkAppsPerJob ?? prev.maxBulkAppsPerJob) || 60)),
        rateLimitPerMinute: Math.min(120, Math.max(1, Number(body?.rateLimitPerMinute ?? prev.rateLimitPerMinute) || 20)),
        aiDisclosureLabel: (() => {
          const val = String(body?.aiDisclosureLabel ?? prev.aiDisclosureLabel).trim().slice(0, 80);
          const low = val.toLowerCase();
          if (low === "system-generated editorial" || low.startsWith("our editorial team takes a closer look")) {
            return "";
          }
          return val;
        })(),
        preferredProvider:
          body?.preferredProvider === "local" ||
          body?.preferredProvider === "gemini" ||
          body?.preferredProvider === "workers_ai" ||
          body?.preferredProvider === "auto"
            ? body.preferredProvider
            : "local",
        minRating,
        maxRating,
        requireManualApproval: body?.requireManualApproval !== undefined ? Boolean(body.requireManualApproval) : true,
        turnstileEnabledForPublic: Boolean(body?.turnstileEnabledForPublic ?? prev.turnstileEnabledForPublic),
        updatedAt: new Date().toISOString(),
        updatedBy: caller.email || caller.uid,
      };
      await adapter.saveSettings(next);
      if (adapter.logAudit) {
        await adapter.logAudit({
          actorId: caller.uid,
          actorEmail: caller.email,
          action: "reviews.settings_updated",
          details: `Updated auto review settings (style=${next.defaultWritingStyle}, lang=${next.defaultLanguage}, provider=${next.preferredProvider})`,
        }).catch(() => {});
      }
      return {
        status: 200,
        body: { success: true, settings: next, providerStatus: adapter.getProviderStatus() },
        headers: NO_STORE_HEADERS,
      };
    }
  }

  // 4. Reviewer Names Management
  if (path === "/api/admin/reviews/names/generate" && method === "POST") {
    if (!canAccessReviewAdmin(caller, "generate")) {
      return { status: 403, body: { success: false, message: "Forbidden." }, headers: NO_STORE_HEADERS };
    }
    const count = Math.min(100, Math.max(1, Number(body?.count || 10)));
    const appId = body?.appId ? String(body.appId).trim() : null;
    const existing = await adapter.getAllNormalizedReviewerNames();
    const generated = generateUniqueDisplayNames(count, existing, Math.floor(Math.random() * 10000));
    const saved: ReviewerNameRecord[] = [];
    const nowIso = new Date().toISOString();
    for (const displayName of generated) {
      const rec: ReviewerNameRecord = {
        id: makeId("rname"),
        displayName,
        normalizedName: normalizeReviewerName(displayName),
        appId,
        reviewId: null,
        source: "auto",
        createdAt: nowIso,
      };
      await adapter.insertReviewerName(rec).catch(() => {});
      saved.push(rec);
    }
    return { status: 200, body: { success: true, names: saved }, headers: NO_STORE_HEADERS };
  }

  if (path === "/api/admin/reviews/names") {
    if (method === "GET") {
      if (!canAccessReviewAdmin(caller, "view")) {
        return { status: 403, body: { success: false, message: "Forbidden." }, headers: NO_STORE_HEADERS };
      }
      const page = Math.max(1, Number(query.page || 1));
      const limit = Math.min(100, Math.max(1, Number(query.limit || 25)));
      const res = await adapter.listReviewerNames({ search: query.search, appId: query.appId, page, limit });
      return { status: 200, body: { success: true, names: res.rows, total: res.total, page, limit }, headers: NO_STORE_HEADERS };
    }
    if (method === "POST") {
      if (!canAccessReviewAdmin(caller, "moderate")) {
        return { status: 403, body: { success: false, message: "Forbidden." }, headers: NO_STORE_HEADERS };
      }
      const displayName = String(body?.displayName || "").trim();
      if (displayName.length < 2 || displayName.length > 80) {
        return { status: 400, body: { success: false, message: "Display name must be between 2 and 80 characters." }, headers: NO_STORE_HEADERS };
      }
      if (isReservedReviewerName(displayName)) {
        return { status: 400, body: { success: false, message: "That display name is reserved and cannot be used." }, headers: NO_STORE_HEADERS };
      }
      const normalizedName = normalizeReviewerName(displayName);
      const existing = await adapter.getAllNormalizedReviewerNames();
      if (existing.has(normalizedName)) {
        return { status: 409, body: { success: false, message: "Duplicate reviewer display name detected." }, headers: NO_STORE_HEADERS };
      }
      const rec: ReviewerNameRecord = {
        id: makeId("rname"),
        displayName,
        normalizedName,
        appId: body?.appId ? String(body.appId).trim() : null,
        reviewId: null,
        source: "manual",
        createdAt: new Date().toISOString(),
      };
      await adapter.insertReviewerName(rec);
      return { status: 201, body: { success: true, name: rec }, headers: NO_STORE_HEADERS };
    }
  }

  const nameIdMatch = path.match(/^\/api\/admin\/reviews\/names\/([^\/]+)$/);
  if (nameIdMatch) {
    const nameId = decodeURIComponent(nameIdMatch[1]);
    if (!canAccessReviewAdmin(caller, "moderate")) {
      return { status: 403, body: { success: false, message: "Forbidden: reviews.moderate required." }, headers: NO_STORE_HEADERS };
    }
    if (method === "PATCH" || method === "PUT") {
      const target = await adapter.getReviewerNameById(nameId);
      if (!target) return { status: 404, body: { success: false, message: "Reviewer name not found." }, headers: NO_STORE_HEADERS };
      const displayName = String(body?.displayName || "").trim();
      if (displayName.length < 2 || displayName.length > 80) {
        return { status: 400, body: { success: false, message: "Display name must be between 2 and 80 characters." }, headers: NO_STORE_HEADERS };
      }
      if (isReservedReviewerName(displayName)) {
        return { status: 400, body: { success: false, message: "That display name is reserved." }, headers: NO_STORE_HEADERS };
      }
      const normalizedName = normalizeReviewerName(displayName);
      if (normalizedName !== target.normalizedName) {
        const existing = await adapter.getAllNormalizedReviewerNames();
        if (existing.has(normalizedName)) {
          return { status: 409, body: { success: false, message: "Duplicate reviewer display name detected." }, headers: NO_STORE_HEADERS };
        }
      }
      await adapter.updateReviewerName(nameId, displayName, normalizedName);
      return { status: 200, body: { success: true, name: { ...target, displayName, normalizedName } }, headers: NO_STORE_HEADERS };
    }
    if (method === "DELETE") {
      await adapter.deleteReviewerName(nameId);
      return { status: 200, body: { success: true, id: nameId }, headers: NO_STORE_HEADERS };
    }
  }

  // 5. Jobs History & Progress: GET /api/admin/reviews/jobs & /api/admin/reviews/jobs/:id
  if (path === "/api/admin/reviews/jobs" && method === "GET") {
    if (!canAccessReviewAdmin(caller, "view")) {
      return { status: 403, body: { success: false, message: "Forbidden." }, headers: NO_STORE_HEADERS };
    }
    const limit = Math.min(100, Math.max(1, Number(query.limit || 30)));
    const jobs = await adapter.listJobs(limit);
    return { status: 200, body: { success: true, jobs }, headers: NO_STORE_HEADERS };
  }

  const jobMatch = path.match(/^\/api\/admin\/reviews\/jobs\/([^\/]+)$/);
  if (jobMatch && method === "GET") {
    if (!canAccessReviewAdmin(caller, "view")) {
      return { status: 403, body: { success: false, message: "Forbidden." }, headers: NO_STORE_HEADERS };
    }
    const job = await adapter.getJob(decodeURIComponent(jobMatch[1]));
    if (!job) return { status: 404, body: { success: false, message: "Generation job not found." }, headers: NO_STORE_HEADERS };
    return { status: 200, body: { success: true, job }, headers: NO_STORE_HEADERS };
  }

  // 6. Single-App AI Draft Generation: POST /api/admin/reviews/generate
  if (path === "/api/admin/reviews/generate" && method === "POST") {
    if (!canAccessReviewAdmin(caller, "generate")) {
      return { status: 403, body: { success: false, message: "Forbidden: reviews.moderate or reviews.reply required." }, headers: NO_STORE_HEADERS };
    }
    const settings = await adapter.getSettings();
    const rate = checkRateLimit(caller.uid, settings.rateLimitPerMinute);
    if (!rate.allowed) {
      return {
        status: 429,
        body: { success: false, message: `Rate limit reached. Please retry in ${rate.retryAfterSec}s.` },
        headers: { ...NO_STORE_HEADERS, "Retry-After": String(rate.retryAfterSec) },
      };
    }

    const appId = String(body?.appId || "").trim();
    if (!appId) {
      return { status: 400, body: { success: false, message: "Please select a target application." }, headers: NO_STORE_HEADERS };
    }
    const app = await adapter.getAppById(appId);
    if (!app) {
      return { status: 404, body: { success: false, message: `Application "${appId}" was not found.` }, headers: NO_STORE_HEADERS };
    }

    const requestedCount = Math.floor(Number(body?.count || 1));
    if (!Number.isFinite(requestedCount) || requestedCount < 1 || requestedCount > settings.maxDraftsPerAppRequest) {
      return {
        status: 400,
        body: { success: false, message: `Count must be between 1 and ${settings.maxDraftsPerAppRequest}.` },
        headers: NO_STORE_HEADERS,
      };
    }

    const style = sanitizeWritingStyle(body?.writingStyle || settings.defaultWritingStyle);
    const language = sanitizeLanguage(body?.language || settings.defaultLanguage);
    const minRating = clampRating(body?.minRating ?? settings.minRating, 1);
    const maxRating = Math.max(minRating, clampRating(body?.maxRating ?? settings.maxRating, 5));

    const nowIso = new Date().toISOString();
    const job: ReviewGenerationJob = {
      id: makeId("rjob"),
      jobType: "single",
      targetAppIds: [app.id],
      requestedPerApp: requestedCount,
      writingStyle: style,
      language,
      status: "processing",
      totalTargetCount: requestedCount,
      generatedCount: 0,
      failedCount: 0,
      appsTotal: 1,
      appsProcessed: 0,
      provider: "",
      model: "",
      errorSummary: "",
      createdBy: caller.uid,
      createdByEmail: caller.email || "",
      createdAt: nowIso,
      updatedAt: nowIso,
      completedAt: null,
    };
    await adapter.createJob(job);

    const existingNames = await adapter.getAllNormalizedReviewerNames();
    const genRes = await generateAppDraftsChunked({
      adapter,
      app,
      count: requestedCount,
      style,
      language,
      minRating,
      maxRating,
      jobId: job.id,
      settings,
      actor: caller,
      existingNames,
    });

    const completedAt = new Date().toISOString();
    job.generatedCount = genRes.createdReviews.length;
    job.failedCount = genRes.failedCount;
    job.appsProcessed = 1;
    job.provider = genRes.provider;
    job.model = genRes.model;
    job.errorSummary = genRes.errors.slice(0, 5).join(" | ");
    job.status =
      genRes.createdReviews.length === 0 && genRes.failedCount > 0
        ? "failed"
        : genRes.failedCount > 0
          ? "partial"
          : "completed";
    job.updatedAt = completedAt;
    job.completedAt = completedAt;
    await adapter.updateJob(job);

    if (adapter.logAudit) {
      await adapter.logAudit({
        actorId: caller.uid,
        actorEmail: caller.email,
        action: "reviews.generate_drafts",
        details: `Generated ${genRes.createdReviews.length}/${requestedCount} AI editorial draft(s) for ${app.name} (${style}, ${language}) via ${genRes.provider || "none"}`,
      }).catch(() => {});
    }

    const stats = await adapter.getAppReviewStats(app.id);
    if (genRes.createdReviews.length === 0 && genRes.failedCount > 0) {
      return {
        status: 502,
        body: {
          success: false,
          message: genRes.errors[0] || "AI provider failed to generate review drafts.",
          job,
          stats,
        },
        headers: NO_STORE_HEADERS,
      };
    }

    return {
      status: 200,
      body: {
        success: true,
        drafts: genRes.createdReviews,
        reviews: genRes.createdReviews,
        provider: job.provider,
        model: job.model,
        job,
        stats,
      },
      headers: NO_STORE_HEADERS,
    };
  }

  // 7. Bulk Generation: POST /api/admin/reviews/bulk-generate
  if (path === "/api/admin/reviews/bulk-generate" && method === "POST") {
    if (!canAccessReviewAdmin(caller, "generate")) {
      return { status: 403, body: { success: false, message: "Forbidden." }, headers: NO_STORE_HEADERS };
    }
    const settings = await adapter.getSettings();
    const rate = checkRateLimit(caller.uid, settings.rateLimitPerMinute);
    if (!rate.allowed) {
      return {
        status: 429,
        body: { success: false, message: `Rate limit reached. Retry in ${rate.retryAfterSec}s.` },
        headers: { ...NO_STORE_HEADERS, "Retry-After": String(rate.retryAfterSec) },
      };
    }

    const allApps = await adapter.listApps();
    const mode = String(body?.mode || "selected").toLowerCase();
    let targetAppIds: string[] = [];
    if (mode === "all") {
      targetAppIds = allApps.map((a) => a.id);
    } else if (Array.isArray(body?.appIds)) {
      const validIds = new Set(allApps.map((a) => a.id));
      targetAppIds = Array.from(new Set(body.appIds.map((id: any) => String(id).trim()).filter((id: string) => validIds.has(id))));
    }

    if (targetAppIds.length === 0) {
      return { status: 400, body: { success: false, message: "Please select at least one valid application." }, headers: NO_STORE_HEADERS };
    }
    targetAppIds = targetAppIds.slice(0, settings.maxBulkAppsPerJob);

    const perApp = Math.min(25, Math.max(1, Math.floor(Number(body?.countPerApp ?? body?.perApp ?? 1))));
    const style = sanitizeWritingStyle(body?.writingStyle || settings.defaultWritingStyle);
    const language = sanitizeLanguage(body?.language || settings.defaultLanguage);
    const nowIso = new Date().toISOString();

    const job: ReviewGenerationJob = {
      id: makeId("rbulk"),
      jobType: "bulk",
      targetAppIds,
      requestedPerApp: perApp,
      writingStyle: style,
      language,
      status: "queued",
      totalTargetCount: targetAppIds.length * perApp,
      generatedCount: 0,
      failedCount: 0,
      appsTotal: targetAppIds.length,
      appsProcessed: 0,
      provider: "",
      model: "",
      errorSummary: "",
      createdBy: caller.uid,
      createdByEmail: caller.email || "",
      createdAt: nowIso,
      updatedAt: nowIso,
      completedAt: null,
    };
    await adapter.createJob(job);

    // If Cloudflare Queue binding is attached, dispatch asynchronously to the Queue!
    if (adapter.enqueueBulkJob) {
      const dispatched = await adapter.enqueueBulkJob(job.id).catch(() => false);
      if (dispatched) {
        return {
          status: 202,
          body: { success: true, queued: true, job, message: "Bulk generation job queued on Cloudflare Queues." },
          headers: NO_STORE_HEADERS,
        };
      }
    }

    // Fallback when Queue is not attached: run directly with live progress tracking in DB
    const completedJob = await processBulkReviewJob(adapter, job.id, caller);
    return {
      status: 200,
      body: {
        success: completedJob?.status !== "failed",
        queued: false,
        job: completedJob || job,
        message: completedJob
          ? `Processed ${completedJob.appsProcessed}/${completedJob.appsTotal} apps (${completedJob.generatedCount} drafts created, ${completedJob.failedCount} failed).`
          : "Bulk job started.",
      },
      headers: NO_STORE_HEADERS,
    };
  }

  // 8. Bulk Approve / Publish / Reject / Delete: POST /api/admin/reviews/bulk-action & POST /api/admin/reviews/bulk-delete
  if (
    (path === "/api/admin/reviews/bulk-action" || path === "/api/admin/reviews/bulk-delete") &&
    method === "POST"
  ) {
    if (!caller || (!caller.uid && !caller.email)) {
      return { status: 401, body: { success: false, message: "Authentication required." }, headers: NO_STORE_HEADERS };
    }
    if (!canAccessReviewAdmin(caller, "moderate")) {
      return { status: 403, body: { success: false, message: "Forbidden: reviews.moderate required." }, headers: NO_STORE_HEADERS };
    }
    const action = path === "/api/admin/reviews/bulk-delete"
      ? "delete"
      : String(body?.action || "").trim().toLowerCase();
    const rawIds = Array.isArray(body?.ids) ? body.ids : [];
    const ids: string[] = Array.from(
      new Set<string>(
        rawIds
          .filter((v: any) => typeof v === "string" || typeof v === "number")
          .map((v: any) => String(v).trim())
          .filter((v: string) => v.length > 0 && v.length <= 160)
      )
    ).slice(0, 200);
    if (!ids.length || !["publish", "approve", "reject", "draft", "delete"].includes(action)) {
      return {
        status: 400,
        body: { success: false, message: "Invalid bulk action or empty review selection." },
        headers: NO_STORE_HEADERS,
      };
    }

    const scopedAppId = String(body?.appId || "").trim();
    const isScopedApp = Boolean(scopedAppId && scopedAppId.toLowerCase() !== "all");
    let scopedAppName = "";
    if (isScopedApp) {
      const targetApp = await adapter.getAppById(scopedAppId).catch(() => null);
      scopedAppName = targetApp?.name || scopedAppId;
    }

    const affectedApps = new Set<string>();
    const nowIso = new Date().toISOString();
    const updatedIds: string[] = [];
    const missingIds: string[] = [];
    const failedItems: Array<{ id: string; reason: string }> = [];

    for (const id of ids) {
      let existing: ReviewDbRow | null = null;
      try {
        existing = await adapter.getReviewById(id);
      } catch (err: any) {
        failedItems.push({ id, reason: err?.message || "Failed to look up review in database." });
        continue;
      }
      if (!existing) {
        missingIds.push(id);
        continue;
      }
      if (isScopedApp && String(existing.app_id || "").toLowerCase() !== scopedAppId.toLowerCase()) {
        failedItems.push({
          id,
          reason: `Review does not belong to ${scopedAppName || scopedAppId}.`,
        });
        continue;
      }
      affectedApps.add(existing.app_id);

      try {
        if (action === "delete") {
          await adapter.deleteReview(id);
        } else {
          const nextStatus: ReviewStatus =
            action === "publish" || action === "approve"
              ? "published"
              : action === "reject"
                ? "rejected"
                : "draft";
          await adapter.updateReview(id, {
            status: nextStatus,
            approved_at: nextStatus === "published" ? nowIso : existing.approved_at,
            approved_by: nextStatus === "published" ? caller.email || caller.uid : existing.approved_by,
            updated_at: nowIso,
          });
        }
        updatedIds.push(id);
      } catch (err: any) {
        failedItems.push({
          id,
          reason: err?.message || (action === "delete" ? "Database delete failed." : "Database update failed."),
        });
      }
    }

    for (const appId of affectedApps) {
      await adapter.syncAppAggregates(appId).catch(() => {});
    }

    const updatedCount = updatedIds.length;
    const isDelete = action === "delete";
    const affectedAppIds = Array.from(affectedApps);
    const idPreview = updatedIds.slice(0, 10).join(", ") + (updatedIds.length > 10 ? ` (+${updatedIds.length - 10} more)` : "");

    if (adapter.logAudit && updatedCount > 0) {
      await adapter.logAudit({
        actorId: caller.uid,
        actorEmail: caller.email,
        action: `reviews.bulk_${action}`,
        details: `Applied "${action}" to ${updatedCount} review(s)${isScopedApp ? ` for app "${scopedAppName}" (${scopedAppId})` : ` across ${affectedApps.size} app(s)`}${idPreview ? ` [ids: ${idPreview}]` : ""}${failedItems.length ? ` (${failedItems.length} failed)` : ""}${missingIds.length ? ` (${missingIds.length} missing)` : ""}`,
      }).catch(() => {});
    }

    if (failedItems.length > 0 && updatedCount === 0) {
      return {
        status: isScopedApp && failedItems.every((f) => f.reason.includes("does not belong")) ? 400 : 500,
        body: {
          success: false,
          partial: false,
          updatedCount: 0,
          deletedCount: 0,
          updatedIds: [],
          deletedIds: [],
          missingIds,
          failedItems,
          affectedAppIds,
          message: `Failed to ${isDelete ? "delete" : "update"} selected review(s): ${failedItems[0].reason}`,
        },
        headers: NO_STORE_HEADERS,
      };
    }

    if (isDelete && updatedCount === 0 && missingIds.length > 0) {
      return {
        status: 404,
        body: {
          success: false,
          partial: false,
          updatedCount: 0,
          deletedCount: 0,
          updatedIds: [],
          deletedIds: [],
          missingIds,
          failedItems,
          affectedAppIds: [],
          message: `None of the ${missingIds.length} selected review(s) were found in the database.`,
        },
        headers: NO_STORE_HEADERS,
      };
    }

    const partial = failedItems.length > 0 || missingIds.length > 0;
    const fromSuffix = isScopedApp ? ` from ${scopedAppName}` : "";
    const message = isDelete
      ? partial
        ? `Deleted ${updatedCount} review(s)${fromSuffix}. ${failedItems.length ? `${failedItems.length} failed. ` : ""}${missingIds.length ? `${missingIds.length} already removed.` : ""}`.trim()
        : `Permanently deleted ${updatedCount} review(s)${fromSuffix}.`
      : partial
        ? `Updated ${updatedCount} review(s). ${failedItems.length ? `${failedItems.length} failed. ` : ""}${missingIds.length ? `${missingIds.length} not found.` : ""}`.trim()
        : `Applied "${action}" to ${updatedCount} review(s).`;

    return {
      status: 200,
      body: {
        success: true,
        partial,
        updatedCount,
        deletedCount: isDelete ? updatedCount : 0,
        updatedIds,
        deletedIds: isDelete ? updatedIds : [],
        missingIds,
        failedItems,
        affectedAppIds,
        appId: isScopedApp ? scopedAppId : undefined,
        appName: isScopedApp ? scopedAppName : undefined,
        message,
      },
      headers: NO_STORE_HEADERS,
    };
  }

  // 8a. Delete ALL Reviews for a Single App Category: POST /api/admin/reviews/delete-by-app
  if (path === "/api/admin/reviews/delete-by-app" && method === "POST") {
    if (!caller || (!caller.uid && !caller.email)) {
      return { status: 401, body: { success: false, message: "Authentication required." }, headers: NO_STORE_HEADERS };
    }
    if (!canAccessReviewAdmin(caller, "moderate")) {
      return { status: 403, body: { success: false, message: "Forbidden: reviews.moderate required." }, headers: NO_STORE_HEADERS };
    }
    const appId = String(body?.appId || "").trim();
    if (!appId || appId.toLowerCase() === "all") {
      return {
        status: 400,
        body: { success: false, message: "Please select a specific app category before deleting all reviews." },
        headers: NO_STORE_HEADERS,
      };
    }

    const appMeta = await adapter.getAppById(appId).catch(() => null);
    const appName = appMeta?.name || appId;

    // Fetch existing review IDs strictly scoped to this appId so we can return exact deletedIds + audit trail
    const existingList = await adapter.listReviews({ appId, page: 1, limit: 10000 });
    const targetIds = existingList.rows
      .filter((r) => String(r.app_id || "").toLowerCase() === appId.toLowerCase())
      .map((r) => r.id);

    if (targetIds.length === 0) {
      return {
        status: 404,
        body: {
          success: false,
          deletedCount: 0,
          deletedIds: [],
          failedItems: [],
          appId,
          appName,
          message: `No reviews found for ${appName}.`,
        },
        headers: NO_STORE_HEADERS,
      };
    }

    let deletedIds: string[] = [];
    let failedItems: Array<{ id: string; reason: string }> = [];

    if (adapter.deleteReviewsByApp) {
      const batchRes = await adapter.deleteReviewsByApp(appId);
      deletedIds = batchRes.deletedIds;
      failedItems = batchRes.failedItems;
    } else {
      for (const id of targetIds) {
        try {
          await adapter.deleteReview(id);
          deletedIds.push(id);
        } catch (err: any) {
          failedItems.push({ id, reason: err?.message || "Database delete failed." });
        }
      }
    }

    const stats = await adapter.syncAppAggregates(appId).catch(() => null);
    const deletedCount = deletedIds.length;
    const partial = failedItems.length > 0;

    if (adapter.logAudit && deletedCount > 0) {
      const idPreview = deletedIds.slice(0, 15).join(", ") + (deletedIds.length > 15 ? ` (+${deletedIds.length - 15} more)` : "");
      await adapter.logAudit({
        actorId: caller.uid,
        actorEmail: caller.email,
        action: "reviews.delete_by_app",
        details: `Deleted ${deletedCount} review(s) from app "${appName}" (${appId})${failedItems.length ? ` (${failedItems.length} failed)` : ""} [ids: ${idPreview}]`,
      }).catch(() => {});
    }

    if (deletedCount === 0 && failedItems.length > 0) {
      return {
        status: 500,
        body: {
          success: false,
          partial: false,
          deletedCount: 0,
          deletedIds: [],
          failedItems,
          affectedAppIds: [appId],
          appId,
          appName,
          stats,
          message: `Failed to delete reviews for ${appName}: ${failedItems[0].reason}`,
        },
        headers: NO_STORE_HEADERS,
      };
    }

    return {
      status: 200,
      body: {
        success: true,
        partial,
        deletedCount,
        deletedIds,
        failedItems,
        affectedAppIds: [appId],
        appId,
        appName,
        stats,
        message: partial
          ? `Deleted ${deletedCount} review(s) from ${appName}, but ${failedItems.length} failed.`
          : `Permanently deleted all ${deletedCount} review(s) from ${appName}.`,
      },
      headers: NO_STORE_HEADERS,
    };
  }

  // 8a-2. Quarantine Legacy Robotic / Metadata-Based Reviews: POST /api/admin/reviews/cleanup-robotic
  if (path === "/api/admin/reviews/cleanup-robotic" && method === "POST") {
    if (!caller || (!caller.uid && !caller.email)) {
      return { status: 401, body: { success: false, message: "Authentication required." }, headers: NO_STORE_HEADERS };
    }
    if (!canAccessReviewAdmin(caller, "moderate")) {
      return { status: 403, body: { success: false, message: "Forbidden: reviews.moderate required." }, headers: NO_STORE_HEADERS };
    }
    const dryRun = Boolean(body?.dryRun);
    const scopeAppId = String(body?.appId || "").trim();
    const result = await quarantineRoboticReviews(adapter, {
      appId: scopeAppId && scopeAppId.toLowerCase() !== "all" ? scopeAppId : undefined,
      dryRun,
    });
    if (!dryRun && adapter.logAudit && result.quarantinedCount > 0) {
      await adapter.logAudit({
        actorId: caller.uid,
        actorEmail: caller.email,
        action: "reviews.cleanup_robotic",
        details: `Moved ${result.quarantinedCount} robotic/metadata review(s) out of public display (to draft) across ${result.affectedAppIds.length} app(s). Preserved ${result.preservedCustomerCount} genuine customer review(s).`,
      }).catch(() => {});
    }
    return {
      status: 200,
      body: {
        success: true,
        ...result,
        message: dryRun
          ? `Found ${result.matchedPublishedCount} published robotic/metadata review(s) across ${result.affectedAppIds.length} app(s) (${result.preservedCustomerCount} genuine customer review(s) untouched).`
          : result.quarantinedCount > 0
            ? `Moved ${result.quarantinedCount} robotic/metadata review(s) out of public display into Draft for review across ${result.affectedAppIds.length} app(s). Genuine customer reviews (${result.preservedCustomerCount}) remain untouched.`
            : `All clean — no published robotic/metadata reviews found (${result.preservedCustomerCount} genuine customer review(s) untouched).`,
      },
      headers: NO_STORE_HEADERS,
    };
  }

  // 8b. Search All Applications in Database: GET /api/admin/reviews/apps?search=...&category=...&limit=...
  if (path === "/api/admin/reviews/apps" && method === "GET") {
    if (!canAccessReviewAdmin(caller, "view")) {
      return { status: 403, body: { success: false, message: "Forbidden." }, headers: NO_STORE_HEADERS };
    }
    const q = String(query.search || "").trim().toLowerCase();
    const catFilter = String(query.category || "").trim().toLowerCase();
    const limit = Math.min(200, Math.max(1, Number(query.limit || 50)));
    const [allApps, allStats] = await Promise.all([
      adapter.listApps(),
      adapter.getAllAppsReviewStats().catch(() => [] as AppReviewStats[]),
    ]);
    const statsByApp = new Map<string, AppReviewStats>();
    for (const s of allStats) statsByApp.set(s.appId.toLowerCase(), s);

    const filtered = allApps.filter((a) => {
      if (catFilter && catFilter !== "all" && String(a.category || "").toLowerCase() !== catFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        a.name,
        a.id,
        a.category || "",
        a.developer || "",
        a.shortDescription || "",
        a.description || "",
        (a.tags || []).join(" "),
        (a.keyFeatures || []).join(" "),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
    const categories = Array.from(
      new Set(allApps.map((a) => String(a.category || "").trim()).filter(Boolean))
    ).sort();
    return {
      status: 200,
      body: {
        success: true,
        apps: filtered.slice(0, limit).map((a) => {
          const st = statsByApp.get(a.id.toLowerCase());
          const totalReviews = st
            ? st.totalPublished + st.totalDrafts + st.totalPending + st.totalRejected
            : 0;
          return {
            id: a.id,
            name: a.name,
            category: a.category || "Utilities and Tools",
            developer: a.developer || "",
            version: a.version || "",
            apkFileSize: a.apkFileSize || "",
            reviewCount: totalReviews,
            publishedCount: st?.totalPublished || 0,
          };
        }),
        total: filtered.length,
        totalInStore: allApps.length,
        categories,
      },
      headers: NO_STORE_HEADERS,
    };
  }

  // 9. List Reviews with Search / Filters / Sort / Pagination: GET /api/admin/reviews
  if (path === "/api/admin/reviews" && method === "GET") {
    if (!canAccessReviewAdmin(caller, "view")) {
      return { status: 403, body: { success: false, message: "Forbidden." }, headers: NO_STORE_HEADERS };
    }
    const page = Math.max(1, Number(query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
    const listRes = await adapter.listReviews({
      appId: query.appId,
      status: query.status,
      reviewType: query.reviewType,
      aiGenerated: query.aiGenerated,
      rating: query.rating ? Number(query.rating) : undefined,
      search: query.search,
      date: query.date,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      sort: (query.sort as ReviewListQuery["sort"]) || "newest",
      page,
      limit,
    });
    return {
      status: 200,
      body: {
        success: true,
        reviews: listRes.rows.map(formatReviewRow),
        total: listRes.total,
        page,
        limit,
      },
      headers: NO_STORE_HEADERS,
    };
  }

  // 10a. Regenerate Single Display Name: POST /api/admin/reviews/:id/regenerate-name
  const regenNameMatch = path.match(/^\/api\/admin\/reviews\/([^\/]+)\/regenerate-name$/);
  if (regenNameMatch && method === "POST") {
    if (!canAccessReviewAdmin(caller, "moderate")) {
      return { status: 403, body: { success: false, message: "Forbidden: reviews.moderate required." }, headers: NO_STORE_HEADERS };
    }
    const reviewId = decodeURIComponent(regenNameMatch[1]);
    const existing = await adapter.getReviewById(reviewId);
    if (!existing) return { status: 404, body: { success: false, message: "Review not found." }, headers: NO_STORE_HEADERS };

    const existingNames = await adapter.getAllNormalizedReviewerNames();
    const [nextName] = generateUniqueDisplayNames(1, existingNames, Math.floor(Math.random() * 100000));
    const normName = normalizeReviewerName(nextName);
    const nowIso = new Date().toISOString();

    await adapter.updateReview(reviewId, {
      reviewer_name: nextName,
      user_name: nextName,
      updated_at: nowIso,
    });
    await adapter
      .insertReviewerName({
        id: makeId("rname"),
        displayName: nextName,
        normalizedName: normName,
        appId: existing.app_id,
        reviewId,
        source: "auto",
        createdAt: nowIso,
      })
      .catch(() => {});

    const updated = await adapter.getReviewById(reviewId);
    return {
      status: 200,
      body: { success: true, displayName: nextName, review: updated ? formatReviewRow(updated) : null },
      headers: NO_STORE_HEADERS,
    };
  }

  // 10. Regenerate Single Draft (local-first, optional AI fallback): POST /api/admin/reviews/:id/regenerate
  const regenMatch = path.match(/^\/api\/admin\/reviews\/([^\/]+)\/regenerate$/);
  if (regenMatch && method === "POST") {
    if (!canAccessReviewAdmin(caller, "generate")) {
      return { status: 403, body: { success: false, message: "Forbidden." }, headers: NO_STORE_HEADERS };
    }
    const reviewId = decodeURIComponent(regenMatch[1]);
    const existing = await adapter.getReviewById(reviewId);
    if (!existing) return { status: 404, body: { success: false, message: "Review not found." }, headers: NO_STORE_HEADERS };

    const app = await adapter.getAppById(existing.app_id);
    if (!app) return { status: 404, body: { success: false, message: "Associated app not found." }, headers: NO_STORE_HEADERS };

    const settings = await adapter.getSettings();
    const style = sanitizeWritingStyle(body?.writingStyle || existing.writing_style || settings.defaultWritingStyle);
    const language = sanitizeLanguage(body?.language || existing.language || settings.defaultLanguage);
    const rating = clampRating(body?.rating ?? existing.rating, 4);
    const existingHashes = await adapter.getExistingCommentHashesForApp(app.id);

    const resolved = await resolveEditorialDrafts({
      adapter,
      app,
      batchSize: 1,
      batchRatings: [rating],
      style,
      language,
      avoidComments: [existing.comment],
      existingHashes,
      preferredProvider: settings.preferredProvider || "local",
      seedOffset: Math.floor(Math.random() * 5000) + 17,
    });
    const newItem = resolved.result.items[0];
    if (!newItem) {
      return { status: 502, body: { success: false, message: "Generator did not return a replacement comment." }, headers: NO_STORE_HEADERS };
    }
    const nowIso = new Date().toISOString();
    const hash = computeCommentFingerprint(newItem.comment);
    await adapter.updateReview(reviewId, {
      comment: newItem.comment,
      rating: newItem.rating,
      writing_style: style,
      language,
      comment_hash: hash,
      review_type: resolved.isExternalAi ? "ai_editorial" : "system_editorial",
      ai_generated: resolved.isExternalAi ? 1 : 0,
      editorial_title: (() => {
        if (resolved.isExternalAi) return "Sample Review";
        const val = String(settings.aiDisclosureLabel || "").trim();
        const low = val.toLowerCase();
        if (
          !val ||
          /^ai[- ]generated/i.test(val) ||
          low === "system-generated editorial" ||
          low.startsWith("our editorial team takes a closer look")
        ) {
          return "Sample Review";
        }
        return val;
      })(),
      updated_at: nowIso,
    });
    const updated = await adapter.getReviewById(reviewId);
    await adapter.syncAppAggregates(existing.app_id).catch(() => {});
    return {
      status: 200,
      body: {
        success: true,
        provider: resolved.result.provider,
        model: resolved.result.model,
        review: updated ? formatReviewRow(updated) : null,
      },
      headers: NO_STORE_HEADERS,
    };
  }

  // 11. Edit / Approve / Publish / Reject / Delete Single Review: PATCH|PUT|DELETE /api/admin/reviews/:id
  const singleMatch = path.match(/^\/api\/admin\/reviews\/([^\/]+)$/);
  if (singleMatch) {
    const reviewId = decodeURIComponent(singleMatch[1]);
    if (!canAccessReviewAdmin(caller, "moderate")) {
      return { status: 403, body: { success: false, message: "Forbidden: reviews.moderate required." }, headers: NO_STORE_HEADERS };
    }
    const existing = await adapter.getReviewById(reviewId);
    if (!existing) return { status: 404, body: { success: false, message: "Review not found." }, headers: NO_STORE_HEADERS };

    if (method === "PATCH" || method === "PUT") {
      const nowIso = new Date().toISOString();
      const patch: Partial<ReviewDbRow> = { updated_at: nowIso };

      if (body?.reviewerName !== undefined || body?.userName !== undefined) {
        const nextName = String(body.reviewerName ?? body.userName ?? "").trim();
        if (nextName.length < 2 || nextName.length > 80) {
          return { status: 400, body: { success: false, message: "Reviewer name must be 2-80 characters." }, headers: NO_STORE_HEADERS };
        }
        if (isReservedReviewerName(nextName)) {
          return { status: 400, body: { success: false, message: "That reviewer name is reserved." }, headers: NO_STORE_HEADERS };
        }
        patch.reviewer_name = nextName;
        patch.user_name = nextName;
      }

      if (body?.comment !== undefined) {
        const nextComment = String(body.comment || "").trim().slice(0, 2000);
        if (nextComment.length < 3) {
          return { status: 400, body: { success: false, message: "Comment must be at least 3 characters." }, headers: NO_STORE_HEADERS };
        }
        patch.comment = nextComment;
        patch.comment_hash = computeCommentFingerprint(nextComment);
      }

      if (body?.rating !== undefined) {
        patch.rating = clampRating(body.rating, existing.rating);
      }

      if (body?.status !== undefined) {
        const nextStatus = sanitizeReviewStatus(body.status, existing.status as ReviewStatus);
        patch.status = nextStatus;
        if (nextStatus === "published") {
          patch.approved_at = nowIso;
          patch.approved_by = caller.email || caller.uid;
        }
      }

      await adapter.updateReview(reviewId, patch);
      const updated = await adapter.getReviewById(reviewId);
      const stats = await adapter.syncAppAggregates(existing.app_id);

      if (adapter.logAudit) {
        await adapter.logAudit({
          actorId: caller.uid,
          actorEmail: caller.email,
          action: "reviews.update",
          details: `Updated review ${reviewId} for ${existing.app_id} (status=${patch.status || existing.status})`,
        }).catch(() => {});
      }

      return {
        status: 200,
        body: { success: true, review: updated ? formatReviewRow(updated) : null, stats },
        headers: NO_STORE_HEADERS,
      };
    }

    if (method === "DELETE") {
      await adapter.deleteReview(reviewId);
      const stats = await adapter.syncAppAggregates(existing.app_id);
      if (adapter.logAudit) {
        await adapter.logAudit({
          actorId: caller.uid,
          actorEmail: caller.email,
          action: "reviews.delete",
          details: `Deleted review ${reviewId} from ${existing.app_id}`,
        }).catch(() => {});
      }
      return { status: 200, body: { success: true, id: reviewId, stats }, headers: NO_STORE_HEADERS };
    }
  }

  return null;
}
