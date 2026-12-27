/**
 * Shared configuration, types, validation, unique display-name generator,
 * and AI prompt builders for the Tonygists App Store Auto Review Generator.
 * Pure TypeScript (zero Node/Cloudflare runtime dependencies) so it works in
 * React, Express, and Cloudflare Workers.
 */

export type ReviewType = "customer" | "editorial" | "ai_editorial" | "system_editorial";
export type ReviewStatus = "draft" | "pending" | "published" | "rejected";
export type ReviewWritingStyle =
  | "Professional"
  | "Expert Editorial"
  | "Technical"
  | "Balanced"
  | "Short"
  | "Detailed";

export const REVIEW_WRITING_STYLES: ReviewWritingStyle[] = [
  "Professional",
  "Expert Editorial",
  "Technical",
  "Balanced",
  "Short",
  "Detailed",
];

export const REVIEW_LANGUAGES: string[] = [
  "English",
  "French",
  "Spanish",
  "Portuguese",
  "German",
  "Arabic",
  "Hindi",
  "Swahili",
  "Yoruba",
  "Hausa",
  "Igbo",
  "Pidgin English",
];

export const REVIEW_PRESET_COUNTS: number[] = [1, 5, 10, 20, 50, 100];

export interface AutoReviewSettings {
  defaultWritingStyle: ReviewWritingStyle;
  defaultLanguage: string;
  maxDraftsPerAppRequest: number;
  maxBulkAppsPerJob: number;
  rateLimitPerMinute: number;
  aiDisclosureLabel: string;
  preferredProvider: "local" | "auto" | "gemini" | "workers_ai";
  minRating: number;
  maxRating: number;
  requireManualApproval: boolean;
  turnstileEnabledForPublic: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_AUTO_REVIEW_SETTINGS: AutoReviewSettings = {
  defaultWritingStyle: "Balanced",
  defaultLanguage: "English",
  maxDraftsPerAppRequest: 100,
  maxBulkAppsPerJob: 60,
  rateLimitPerMinute: 30,
  aiDisclosureLabel: "",
  preferredProvider: "local",
  minRating: 1,
  maxRating: 5,
  requireManualApproval: true,
  turnstileEnabledForPublic: false,
};

export interface AppReviewStats {
  appId: string;
  appName?: string;
  category?: string;
  totalPublished: number;
  totalAiEditorial: number;
  totalSystemEditorial?: number;
  totalOfficialEditorial: number;
  totalCustomer: number;
  totalPending: number;
  totalDrafts: number;
  totalRejected: number;
  averageRating: number;
  distribution: [number, number, number, number, number];
}

export interface ReviewGenerationJob {
  id: string;
  jobType: "single" | "bulk";
  targetAppIds: string[];
  requestedPerApp: number;
  writingStyle: string;
  language: string;
  status: "queued" | "processing" | "completed" | "partial" | "failed";
  totalTargetCount: number;
  generatedCount: number;
  failedCount: number;
  appsTotal: number;
  appsProcessed: number;
  provider: string;
  model: string;
  errorSummary: string;
  createdBy: string;
  createdByEmail: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface ReviewerNameRecord {
  id: string;
  displayName: string;
  normalizedName: string;
  appId: string | null;
  reviewId: string | null;
  source: "auto" | "manual";
  createdAt: string;
}

export interface AppMetadataForPrompt {
  id: string;
  name: string;
  description?: string;
  shortDescription?: string;
  fullDescription?: string;
  category?: string;
  developer?: string;
  version?: string;
  apkFileSize?: string;
  minAndroid?: string;
  targetAndroid?: string;
  keyFeatures?: string[];
  permissions?: string[];
  price?: number;
  isFree?: boolean;
  tags?: string[];
}

export const RESERVED_IMPERSONATION_NAMES = new Set([
  "admin",
  "administrator",
  "super admin",
  "superadmin",
  "verified customer",
  "verified user",
  "real customer",
  "anonymous",
  "tonygists",
  "support",
  "moderator",
  "owner",
  "staff",
]);

export function normalizeReviewerName(name: string): string {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function normalizeCommentText(text: string): string {
  return String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ");
}

/**
 * Fast deterministic fingerprint (FNV-1a 64-bit hex) safe in browsers, Node, and Cloudflare Workers.
 * Used for per-app duplicate comment detection.
 */
export function computeCommentFingerprint(text: string): string {
  const normalized = normalizeCommentText(text);
  if (!normalized) return "";
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function sanitizeReviewStatus(raw: unknown, fallback: ReviewStatus = "draft"): ReviewStatus {
  const v = String(raw || "").trim().toLowerCase();
  if (v === "draft" || v === "pending" || v === "published" || v === "rejected") {
    return v;
  }
  return fallback;
}

export function sanitizeReviewType(raw: unknown, fallback: ReviewType = "customer"): ReviewType {
  const v = String(raw || "").trim().toLowerCase();
  if (v === "customer" || v === "editorial" || v === "ai_editorial" || v === "system_editorial") {
    return v;
  }
  return fallback;
}

export function sanitizeWritingStyle(raw: unknown): ReviewWritingStyle {
  const v = String(raw || "").trim();
  const found = REVIEW_WRITING_STYLES.find((s) => s.toLowerCase() === v.toLowerCase());
  return found || "Balanced";
}

export function sanitizeLanguage(raw: unknown): string {
  const v = String(raw || "").trim();
  if (!v) return "English";
  return v.slice(0, 48);
}

export function clampRating(raw: unknown, fallback = 4): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(5, Math.max(1, n));
}

export function isReservedReviewerName(name: string): boolean {
  const norm = normalizeReviewerName(name);
  if (!norm) return false;
  if (RESERVED_IMPERSONATION_NAMES.has(norm)) return true;
  if (
    /^(tonygists|tony gists|store|official)\s+(admin|administrator|staff|support|moderator|owner|team|editor)$/.test(
      norm
    )
  ) {
    return true;
  }
  return false;
}

export function buildReviewAiDisclosure(review: {
  aiGenerated?: boolean;
  reviewType?: string;
  isEditorial?: boolean;
  editorialTitle?: string;
}): { label: string; kind: "ai_editorial" | "system_editorial" | "editorial" | "customer" } {
  if (review.reviewType === "system_editorial" && !review.aiGenerated) {
    const rawTitle = String(review.editorialTitle || "").trim();
    const low = rawTitle.toLowerCase();
    const isRemovedDefault =
      !rawTitle ||
      low === "system-generated editorial" ||
      low.startsWith("our editorial team takes a closer look");
    return {
      label: isRemovedDefault ? "" : rawTitle,
      kind: "system_editorial",
    };
  }
  if (review.aiGenerated || review.reviewType === "ai_editorial") {
    return {
      label: review.editorialTitle || "AI-Generated Editorial Review",
      kind: "ai_editorial",
    };
  }
  if (review.isEditorial || review.reviewType === "editorial") {
    return {
      label: review.editorialTitle || "Official Store Editorial",
      kind: "editorial",
    };
  }
  return {
    label: "Customer Review",
    kind: "customer",
  };
}

// Diverse, realistic editorial reviewer persona name pools (labeled as AI-generated editorial desk authors, never impersonating customers)
const FIRST_NAMES = [
  "Amina", "Chidi", "Emeka", "Fatima", "Tunde", "Ngozi", "Bola", "Yusuf", "Zainab", "Kofi",
  "Kwame", "Adebayo", "Chinyere", "Ibrahim", "Kemi", "Seyi", "Damilola", "Oluwaseun", "Halima", "Tariq",
  "Maya", "Daniel", "Sofia", "Liam", "Priya", "Noah", "Elena", "Marcus", "Hannah", "Lucas",
  "Nadia", "Samuel", "Clara", "Isaac", "Grace", "Victor", "Tessa", "Adrian", "Rina", "Owen",
  "Farah", "Gideon", "Miriam", "Rafael", "Laila", "Theo", "Amara", "Jude", "Keiko", "Mateo",
  "Sylvia", "Caleb", "Anita", "Julian", "Rebecca", "Hassan", "Mona", "Felix", "Tolu", "Uche",
];

const LAST_NAMES = [
  "Okafor", "Bello", "Adeyemi", "Mensah", "Balogun", "Nwosu", "Lawal", "Osei", "Eze", "Musa",
  "Oladipo", "Akinola", "Chukwu", "Garba", "Salami", "Ogunleye", "Danladi", "Kalu", "Boateng", "Diallo",
  "Patel", "Rivera", "Bennett", "Kim", "Morales", "Carter", "Sato", "Haddad", "Nguyen", "Silva",
  "Alvarez", "Fischer", "Reyes", "Brooks", "Khan", "Mendoza", "Clark", "Rossi", "Park", "Torres",
  "Njoroge", "Mokoena", "Afolabi", "Ibe", "Sani", "Ojo", "Oni", "Okoro", "Udo", "Abubakar",
  "Karanja", "Chisom", "Dada", "Fashola", "Idris", "Jallow", "Kamara", "Lowe", "Mendez", "Onyeka",
];

const EDITORIAL_PREFIXES = [
  "Editorial Note by", "Tech Desk:", "App Review:", "Critic:", "Column:", "", "", "", "", "",
];

const MIDDLE_INITIALS = ["A.", "B.", "C.", "D.", "E.", "F.", "G.", "H.", "J.", "K.", "L.", "M.", "N.", "O.", "R.", "S.", "T.", "V."];

/**
 * Generates `count` unique display names guaranteed not to collide with
 * `existingNormalized` or each other.
 */
export function generateUniqueDisplayNames(
  count: number,
  existingNormalized: Set<string>,
  seedOffset = 0
): string[] {
  const safeCount = Math.max(0, Math.min(500, Math.floor(count)));
  const results: string[] = [];
  const used = new Set<string>(existingNormalized);

  let randState = (Date.now() ^ (seedOffset * 2654435761)) >>> 0;
  const nextRand = () => {
    randState = (Math.imul(randState, 1664525) + 1013904223) >>> 0;
    return randState / 0x100000000;
  };

  let attempts = 0;
  const maxAttempts = Math.max(500, safeCount * 30);

  while (results.length < safeCount && attempts < maxAttempts) {
    attempts++;
    const fn = FIRST_NAMES[Math.floor(nextRand() * FIRST_NAMES.length)];
    const ln = LAST_NAMES[Math.floor(nextRand() * LAST_NAMES.length)];
    let candidate = `${fn} ${ln}`;

    if (attempts > safeCount * 2) {
      const mid = MIDDLE_INITIALS[Math.floor(nextRand() * MIDDLE_INITIALS.length)];
      candidate = `${fn} ${mid} ${ln}`;
    }
    if (attempts > safeCount * 6) {
      const pfx = EDITORIAL_PREFIXES[Math.floor(nextRand() * EDITORIAL_PREFIXES.length)];
      const num = Math.floor(nextRand() * 900) + 100;
      candidate = pfx ? `${pfx} ${fn} ${ln}` : `${fn} ${ln} (${num})`;
    }

    const norm = normalizeReviewerName(candidate);
    if (!norm || used.has(norm) || RESERVED_IMPERSONATION_NAMES.has(norm)) continue;

    used.add(norm);
    results.push(candidate);
  }

  // Absolute fallback guarantee if pool is saturated
  let suffix = 1;
  while (results.length < safeCount) {
    const candidate = `Editorial Desk ${Date.now().toString(36).slice(-4)}-${suffix++}`;
    const norm = normalizeReviewerName(candidate);
    if (!used.has(norm)) {
      used.add(norm);
      results.push(candidate);
    }
  }

  return results;
}

export function generateRatingDistribution(
  count: number,
  minRating = 1,
  maxRating = 5
): number[] {
  const safeMin = clampRating(minRating, 1);
  const safeMax = Math.max(safeMin, clampRating(maxRating, 5));
  const ratings: number[] = [];

  for (let i = 0; i < count; i++) {
    // Weighted toward balanced editorial distribution (3-5 more common, still allows full range when enabled)
    const span = safeMax - safeMin + 1;
    if (span === 1) {
      ratings.push(safeMin);
      continue;
    }
    const r = Math.random();
    if (safeMin === 1 && safeMax === 5) {
      if (r < 0.05) ratings.push(1);
      else if (r < 0.12) ratings.push(2);
      else if (r < 0.30) ratings.push(3);
      else if (r < 0.65) ratings.push(4);
      else ratings.push(5);
    } else {
      ratings.push(safeMin + Math.floor(r * span));
    }
  }
  return ratings;
}

export function buildEditorialSystemInstruction(): string {
  return [
    "You are a senior software catalog editor writing honest, transparent, app-specific editorial commentary drafts for Tonygists App Store (an Android APK marketplace).",
    "CRITICAL INTEGRITY RULES:",
    "1. NEVER invent personal customer experiences, first-person usage stories ('I installed it', 'I bought this', 'I've been using it for weeks', 'my phone crashed', 'best app I ever tried').",
    "2. Base every statement strictly on the provided application metadata (name, description, category, developer, version, size, Android requirements, features, permissions).",
    "3. Write in an objective editorial / catalog-review voice (e.g., 'On paper, this listing stands out for...', 'Designed for...', 'Reviewers should note the declared permissions...', 'According to the app specification...').",
    "4. Every review draft in the batch MUST be meaningfully distinct in structure, angle, focus area, phrasing, and length.",
    "5. Respect the requested target rating (1-5): higher ratings highlight stated strengths; mid ratings note balanced pros and considerations; lower ratings highlight honest catalog gaps, missing metadata, heavy permissions, or narrower use cases.",
    "6. NEVER output markdown code fences or extra prose outside the required JSON structure.",
  ].join("\n");
}

export function buildEditorialBatchPrompt(params: {
  app: AppMetadataForPrompt;
  count: number;
  style: ReviewWritingStyle;
  language: string;
  ratings: number[];
  avoidComments: string[];
}): string {
  const { app, count, style, language, ratings, avoidComments } = params;
  const cleanFeatures = (app.keyFeatures || []).filter(Boolean).slice(0, 12);
  const cleanPermissions = (app.permissions || []).filter(Boolean).slice(0, 12);
  const desc = (app.fullDescription || app.description || app.shortDescription || "No description supplied.").slice(0, 1600);

  const styleGuide: Record<ReviewWritingStyle, string> = {
    Professional: "Crisp, polished, formal marketplace overview tone (2-4 sentences each).",
    "Expert Editorial": "Analytical software-critic tone comparing design intent, metadata clarity, and target audience (3-5 sentences each).",
    Technical: "Focus on APK metadata, version, size, Android compatibility, and declared permissions (2-4 sentences each).",
    Balanced: "Highlight both stated strengths and practical considerations or limitations (2-4 sentences each).",
    Short: "Concise 1-2 sentence editorial snapshot.",
    Detailed: "Comprehensive multi-point editorial note covering purpose, stated features, and compatibility (4-6 sentences each).",
  };

  const avoidSnippet = avoidComments
    .slice(0, 15)
    .map((c, i) => `${i + 1}. ${c.slice(0, 90)}`)
    .join("\n");

  return [
    `Generate EXACTLY ${count} distinct AI editorial review drafts in ${language}.`,
    `Writing style: ${style} — ${styleGuide[style] || styleGuide.Balanced}`,
    `Assigned star ratings in order: [${ratings.join(", ")}]`,
    "",
    "APPLICATION METADATA:",
    `- Name: ${app.name}`,
    `- Category: ${app.category || "Utilities and Tools"}`,
    `- Developer: ${app.developer || "Independent Developer"}`,
    `- Version: ${app.version || "Not specified"}`,
    `- APK Size: ${app.apkFileSize || "Not specified"}`,
    `- Min Android: ${app.minAndroid || "Not specified"}`,
    `- Target Android: ${app.targetAndroid || "Not specified"}`,
    `- Pricing: ${app.isFree === false && Number(app.price) > 0 ? `Paid (${app.price})` : "Free"}`,
    `- Description: ${desc}`,
    `- Listed Features: ${cleanFeatures.length ? cleanFeatures.join(" | ") : "None listed"}`,
    `- Declared Permissions: ${cleanPermissions.length ? cleanPermissions.join(", ") : "None declared"}`,
    app.tags?.length ? `- Tags: ${app.tags.slice(0, 10).join(", ")}` : "",
    avoidSnippet
      ? `\nDO NOT repeat or closely paraphrase these existing comments:\n${avoidSnippet}`
      : "",
    "",
    `Return a JSON array of exactly ${count} objects, each with keys "rating" (integer 1-5 matching the assigned list) and "comment" (string in ${language}, 1-6 sentences with no first-person invented usage claims).`,
  ]
    .filter(Boolean)
    .join("\n");
}
