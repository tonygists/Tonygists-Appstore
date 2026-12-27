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

export function isRoboticMetadataReview(
  comment: string | null | undefined,
  meta?: {
    reviewType?: string | null;
    aiGenerated?: boolean | number | null;
    isEditorial?: boolean | number | null;
    editorialTitle?: string | null;
  }
): boolean {
  const text = String(comment || "").trim();
  if (!text) return false;
  const low = text.toLowerCase();

  // Unmistakable legacy boilerplate phrases emitted by the old metadata engine
  const strongPatterns: RegExp[] = [
    /\blooking closely at the listing metadata\b/i,
    /\bstructured around [^,.]{2,80},\s*.{1,80}\bdelivers a concise marketplace profile\b/i,
    /\bdeveloper notes summarize the package\b/i,
    /\bdistribution records list\b/i,
    /\bpositions itself (?:neatly )?(?:as|around)\b/i,
    /\bbased (?:strictly )?on (?:the app listing|its listed details)\b/i,
    /\bfrom the published catalog specifications\b/i,
    /\bevaluated as a catalog entry\b/i,
    /\breviewed against available metadata\b/i,
    /\bfrom a catalog-completeness standpoint\b/i,
    /\btonygists listing review for\b/i,
    /\bpackage details show\b/i,
    /\bcompatibility metadata lists\b/i,
    /\bdeclared apk footprint\b/i,
    /\bfor deployment context, the apk specification\b/i,
    /\boverall editorial takeaway:/i,
    /\bas a catalog consideration\b/i,
    /\bdeclared permissions reference\b/i,
    /\ballowlist configuration is recommended\b/i,
    /\bcarrier-level call routing rules\b/i,
    /\bhighlighted listing features include\b/i,
    /\bone notable stated feature in the listing\b/i,
    /\bthe catalog description emphasizes\b/i,
    /\baccording to the published overview\b/i,
    /\bits listing summary describes it as:/i,
    /\bprospective users should weigh its listed\b/i,
    /\bcatalog overview:\s*.{1,120}\bkeeps its scope centered\b/i,
    /\bfor android visitors comparing\b/i,
    /\badditional metadata clarity would strengthen this listing\b/i,
    /\bwithout cluttering the catalog sheet with unrelated claims\b/i,
    /\bits stated utility stays tightly aligned with\b/i,
    /\bthe metadata keeps expectations grounded in\b/i,
    /\bsystem-generated editorial summary from published app metadata\b/i,
    /\bai-assisted editorial summary based on published app metadata\b/i,
    /\bour editorial team takes a closer look at this application\b/i,
    /\b\[metadata review\s*#?\d*\]/i,
    /\b\[category note:[^\]]+\]/i,
    /\b\[catalog ref\s*#?\d*\]/i,
    /\b\[listing check\s*\([^\]]+\)\]/i,
    /\b\[scope brief:[^\]]+\]/i,
    /\b\[edition check\s*\([^\]]+\)\]/i,
    /\b\[distribution profile\s*#?\d*\]/i,
    /\b\[focus:[^\]]+\]/i,
  ];
  if (strongPatterns.some((re) => re.test(text))) {
    return true;
  }

  // Secondary check ONLY for generated/editorial records (never falsely flag genuine customer reviews)
  const isGenerated =
    Boolean(meta?.aiGenerated) ||
    meta?.reviewType === "system_editorial" ||
    meta?.reviewType === "ai_editorial";
  if (isGenerated) {
    const editorialSignals = [
      /\blisting metadata\b/,
      /\bcatalog entry\b/,
      /\bcatalog sheet\b/,
      /\bcatalog shelf\b/,
      /\bmarketplace profile\b/,
      /\bpublished listing\b/,
      /\bspecification sheet highlights\b/,
      /\bpre-install checks\b/,
      /\bandroid package\b/,
      /\breader(?:s)? should verify\b/,
      /\bprospective readers\b/,
      /\beditorial check\b/,
      /\bpractical note:\b/,
      /\bdeclared permissions\b/,
      /\bmetadata\b/,
      /\bapk size of\b/,
      /\bunder tonygists\b/,
    ];
    if (editorialSignals.some((re) => re.test(low))) {
      return true;
    }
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
      label: isRemovedDefault ? "Sample Review" : rawTitle,
      kind: "system_editorial",
    };
  }
  if (review.aiGenerated || review.reviewType === "ai_editorial") {
    return {
      label: review.editorialTitle || "Sample Review",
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
    "You write short, simple, natural everyday-English sample review drafts for Tonygists App Store.",
    "STYLE RULES:",
    "1. Use simple, everyday, friendly English that sounds natural and human — 1 to 3 short sentences.",
    "2. Focus only on the app's actual purpose and everyday usefulness (for example, blocking unwanted calls for a call blocker, or tracking location easily for a location tracker). Never invent features the app does not have.",
    "3. STRICTLY FORBIDDEN: Never write technical jargon, SEO text, marketing fluff, APK file sizes, version numbers, Android API levels, permission lists, developer notes, or metadata summaries.",
    "4. STRICTLY FORBIDDEN phrases: 'Looking closely at the listing metadata', 'Structured around', 'Developer notes summarize', 'Distribution records list', 'positions itself as', 'Based on the app listing information', 'marketplace profile', 'catalog entry', 'Metadata Review', 'Category Note'.",
    "5. Make every sample draft in the batch meaningfully different in wording, opening, sentence structure, and length.",
    "6. Match the assigned star rating (1-5): higher ratings are positive and appreciative; 3-star ratings are balanced; 1-2 star ratings are polite and note a simple improvement area.",
    "7. Do not output markdown code fences or extra prose outside the required JSON array.",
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
  const cleanFeatures = (app.keyFeatures || []).filter(Boolean).slice(0, 8);
  const desc = (app.shortDescription || app.description || app.fullDescription || "").slice(0, 500);

  const styleGuide: Record<ReviewWritingStyle, string> = {
    Professional: "Clear, polite, everyday English (1-2 short sentences each).",
    "Expert Editorial": "Simple, thoughtful everyday English highlighting practical usefulness (2-3 short sentences each).",
    Technical: "Simple, clear note about how smoothly it works and how easy it is to set up — no jargon or APK stats (1-2 short sentences).",
    Balanced: "Short, friendly everyday English sharing a simple strength and a small practical note (1-2 short sentences).",
    Short: "Very short 1-sentence natural comment.",
    Detailed: "Friendly, easy-to-read 2-3 sentence comment in plain everyday English.",
  };

  const avoidSnippet = avoidComments
    .slice(0, 15)
    .map((c, i) => `${i + 1}. ${c.slice(0, 90)}`)
    .join("\n");

  return [
    `Generate EXACTLY ${count} distinct, simple, natural sample review drafts in ${language}.`,
    `Style: ${style} — ${styleGuide[style] || styleGuide.Balanced}`,
    `Assigned star ratings in order: [${ratings.join(", ")}]`,
    "",
    "APP CONTEXT (use only to understand what the app does — do NOT quote or summarize this metadata):",
    `- App Name: ${app.name}`,
    `- Category: ${app.category || "Utilities"}`,
    desc ? `- What it does: ${desc}` : "",
    cleanFeatures.length ? `- Key capabilities: ${cleanFeatures.join(", ")}` : "",
    avoidSnippet
      ? `\nDO NOT repeat or closely paraphrase these existing comments:\n${avoidSnippet}`
      : "",
    "",
    `Return a JSON array of exactly ${count} objects, each with keys "rating" (integer 1-5 matching the assigned list) and "comment" (short, simple everyday sentence(s) in ${language}, zero metadata or technical write-up).`,
  ]
    .filter(Boolean)
    .join("\n");
}
