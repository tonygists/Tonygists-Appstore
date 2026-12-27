/**
 * Built-in Local Editorial Review Content Generation Engine.
 * Pure TypeScript — requires zero API keys, zero paid subscriptions, and zero external network calls.
 * Generates honest, metadata-grounded, system-generated editorial drafts tailored to each app.
 * Never fabricates personal usage claims or pretends to be a verified customer or external AI model.
 */

import {
  computeCommentFingerprint,
  clampRating,
  type AppMetadataForPrompt,
  type ReviewWritingStyle,
} from "./autoReviewConfig";

export interface LocalEditorialDraft {
  rating: number;
  comment: string;
}

interface DomainProfile {
  label: string;
  nouns: string[];
  focusPhrases: string[];
  considerations: string[];
}

const DOMAIN_PROFILES: Array<{ match: RegExp; profile: DomainProfile }> = [
  {
    match: /\b(browser|web view|webview|surf|tabs?|bookmark|search engine)\b/i,
    profile: {
      label: "web browsing",
      nouns: ["browsing workflow", "page navigation", "tab handling", "web access"],
      focusPhrases: [
        "everyday web browsing and page navigation",
        "accessing online pages and managing browsing sessions",
        "streamlining mobile web navigation inside an Android browser listing",
        "handling standard browsing tasks and quick link access",
      ],
      considerations: [
        "privacy controls and ad-blocking specifics should be reviewed in the app permissions before installing",
        "memory usage across multiple open tabs can vary depending on device specifications",
        "security-conscious readers may want to review declared network permissions and update cadence",
      ],
    },
  },
  {
    match: /\b(qr|barcode|scanner|scan code|qr code)\b/i,
    profile: {
      label: "QR and barcode scanning",
      nouns: ["code scanning", "QR recognition", "link previewing", "camera scan flow"],
      focusPhrases: [
        "quick QR code reading and barcode utility workflows",
        "scanning printed or on-screen QR codes on Android devices",
        "handling everyday code scanning tasks without heavy setup",
        "recognizing encoded links and text details via device camera access",
      ],
      considerations: [
        "camera permission is required for live scanning and should be verified against your privacy expectations",
        "low-light readability depends on device camera autofocus and lighting conditions",
        "users should always verify scanned URLs before opening external destinations",
      ],
    },
  },
  {
    match: /\b(call blocker|spam call|caller|robocall|block call|phone filter)\b/i,
    profile: {
      label: "call management and blocking",
      nouns: ["call filtering", "number management", "spam defense", "incoming call control"],
      focusPhrases: [
        "managing unwanted incoming calls and filtering preferences",
        "giving Android users structured control over call blocking rules",
        "reducing call interruptions through dedicated number management",
        "organizing blocked lists and call screening behavior",
      ],
      considerations: [
        "call-screening utilities naturally request phone/call-log permissions, which merit review prior to setup",
        "effectiveness can vary by Android version and carrier-level call routing rules",
        "allowlist configuration is recommended so important contacts are never filtered unintentionally",
      ],
    },
  },
  {
    match: /\b(camera|photo|selfie|lens|shutter|panorama|filter|capture)\b/i,
    profile: {
      label: "camera and capture",
      nouns: ["photo capture", "camera controls", "imaging workflow", "shot framing"],
      focusPhrases: [
        "mobile photography and straightforward image capture workflows",
        "providing dedicated camera controls for Android hardware",
        "handling photo and media capture without bloated menus",
        "supporting everyday framing and snapshot tasks",
      ],
      considerations: [
        "output quality depends heavily on the underlying device camera sensor and Android Camera2 support",
        "camera, microphone, and media storage permissions should be checked during initial setup",
        "storage footprint can grow quickly when capturing high-resolution photos or video clips",
      ],
    },
  },
  {
    match: /\b(mail|email|inbox|imap|smtp|webmail|newsletter)\b/i,
    profile: {
      label: "email communication",
      nouns: ["inbox management", "email organization", "message handling", "correspondence flow"],
      focusPhrases: [
        "reading, organizing, and managing email messages on mobile",
        "keeping inbox correspondence accessible in a dedicated Android client",
        "supporting structured email workflows and message triage",
        "handling day-to-day mail access from a single interface",
      ],
      considerations: [
        "account authentication method and notification sync settings should be reviewed before adding primary addresses",
        "network reliability and background battery policies can affect push-notification timing",
        "readers managing multiple accounts should verify supported mail protocols from the developer description",
      ],
    },
  },
  {
    match: /\b(screen record|screen capture|screencast|record screen|video capture)\b/i,
    profile: {
      label: "screen recording",
      nouns: ["screen capture", "recording workflow", "tutorial recording", "display capture"],
      focusPhrases: [
        "capturing Android screen activity for walkthroughs, guides, or clips",
        "handling mobile screen recording without desktop software",
        "supporting straightforward display capture and saved video output",
        "providing dedicated recording controls for on-screen demonstrations",
      ],
      considerations: [
        "recording smooth frame rates can be affected by available RAM and background apps",
        "internal audio capture behavior varies across Android OS releases",
        "overlay, microphone, and storage permissions should be carefully reviewed",
      ],
    },
  },
  {
    match: /\b(music|audio|player|mp3|playlist|equalizer|sound|radio|song)\b/i,
    profile: {
      label: "audio and music playback",
      nouns: ["music playback", "audio library handling", "media listening", "track organization"],
      focusPhrases: [
        "organizing and playing audio tracks on Android devices",
        "handling local or supported music playback in a focused media player",
        "offering structured playlist and track navigation",
        "supporting everyday audio listening with mobile-friendly controls",
      ],
      considerations: [
        "codec and format coverage should be confirmed against your personal audio library",
        "background playback stability can depend on Android battery-optimization settings",
        "storage/media access permissions are expected for indexing local audio files",
      ],
    },
  },
  {
    match: /\b(word|pdf|doc|docx|document|office|reader|editor|spreadsheet)\b/i,
    profile: {
      label: "document handling and PDF",
      nouns: ["document viewing", "PDF workflow", "file productivity", "office editing"],
      focusPhrases: [
        "opening, reviewing, or working with Word and PDF documents on mobile",
        "streamlining document productivity tasks from an Android device",
        "supporting portable file viewing and text/document management",
        "keeping common office file formats accessible on the go",
      ],
      considerations: [
        "complex layouts or embedded fonts can occasionally render differently on smaller screens",
        "offline editing vs. cloud-dependent features should be checked in the full listing details",
        "document storage permissions should be verified before opening sensitive work files",
      ],
    },
  },
  {
    match: /\b(currency|converter|exchange rate|forex|money|rate|finance|calculator)\b/i,
    profile: {
      label: "currency conversion",
      nouns: ["currency conversion", "exchange-rate lookup", "multi-currency math", "travel calculations"],
      focusPhrases: [
        "comparing values across multiple currencies quickly on Android",
        "supporting travel budgeting, pricing checks, and exchange calculations",
        "simplifying multi-currency lookups inside a dedicated utility",
        "providing quick conversion reference for international transactions",
      ],
      considerations: [
        "exchange-rate freshness and offline fallback depend on the data feed specified by the developer",
        "rates shown in converter utilities are typically informational rather than final bank settlement quotes",
        "network permission is normally used only for refreshing rate tables",
      ],
    },
  },
  {
    match: /\b(note|notes|keep|memo|todo|to-do|checklist|reminder|journal)\b/i,
    profile: {
      label: "notes and personal organization",
      nouns: ["note-taking", "task organization", "quick capture", "reference notes"],
      focusPhrases: [
        "capturing quick notes, lists, and everyday reminders on mobile",
        "keeping personal thoughts and short checklists neatly organized",
        "offering lightweight note management for Android users",
        "supporting structured reference storage and quick text retrieval",
      ],
      considerations: [
        "backup and export options should be verified if storing important long-term notes",
        "offline availability and sync behavior depend on the account features listed by the developer",
        "check whether password or biometric locks are included for sensitive entries",
      ],
    },
  },
  {
    match: /\b(game|arcade|puzzle|racing|action|adventure|casual|entertainment)\b/i,
    profile: {
      label: "mobile entertainment",
      nouns: ["casual entertainment", "mobile play", "interactive listing", "app experience"],
      focusPhrases: [
        "delivering accessible entertainment directly on Android hardware",
        "fitting into the mobile entertainment catalog with straightforward setup",
        "offering lightweight leisure utility for everyday phone sessions",
      ],
      considerations: [
        "device storage and GPU headroom can influence smoothness on older handsets",
        "check offline support and any declared in-app permissions before installation",
        "detailed patch notes help readers track content updates over time",
      ],
    },
  },
];

function detectDomainProfile(app: AppMetadataForPrompt): DomainProfile {
  const haystack = [
    app.name,
    app.category,
    app.shortDescription,
    app.description,
    app.fullDescription,
    ...(app.keyFeatures || []),
    ...(app.tags || []),
  ]
    .filter(Boolean)
    .join(" ");

  for (const entry of DOMAIN_PROFILES) {
    if (entry.match.test(haystack)) {
      return entry.profile;
    }
  }

  const catLabel = (app.category || "Android utility").toLowerCase();
  return {
    label: catLabel,
    nouns: [`${catLabel} workflow`, "catalog listing", "Android package", "feature set"],
    focusPhrases: [
      `serving users browsing the ${app.category || "Android"} category`,
      "delivering focused functionality directly from its published listing",
      "providing a straightforward option for Android users comparing catalog tools",
      "organizing core utility around a clear mobile-first scope",
    ],
    considerations: [
      "reviewing the full description and declared permissions helps confirm fit before installing",
      "compatible Android version and available storage space should be checked on older devices",
      "regular release notes make it easier to evaluate ongoing maintenance",
    ],
  };
}

function cleanSnippet(raw: string | undefined, maxLen = 110): string {
  if (!raw) return "";
  const cleaned = String(raw)
    .replace(/\s+/g, " ")
    .replace(/["`<>]/g, "")
    .trim();
  if (!cleaned) return "";
  if (cleaned.length <= maxLen) return cleaned.replace(/[.!?]+$/, "");
  const cut = cleaned.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\s.!?]+$/, "");
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function pick<T>(arr: T[], rand: () => number, offset = 0): T {
  const idx = Math.abs(Math.floor(rand() * arr.length) + offset) % arr.length;
  return arr[idx];
}

function buildMetadataFacts(app: AppMetadataForPrompt): string[] {
  const facts: string[] = [];
  if (app.version && app.version.trim()) {
    facts.push(`listed at version ${app.version.trim()}`);
  }
  if (app.apkFileSize && app.apkFileSize.trim()) {
    facts.push(`with a declared APK footprint of ${app.apkFileSize.trim()}`);
  }
  if (app.minAndroid && app.minAndroid.trim()) {
    facts.push(`requiring ${app.minAndroid.trim()}`);
  }
  if (app.targetAndroid && app.targetAndroid.trim()) {
    facts.push(`targeting ${app.targetAndroid.trim()}`);
  }
  if (app.developer && app.developer.trim()) {
    facts.push(`published by ${app.developer.trim()}`);
  }
  if (app.isFree === false && Number(app.price) > 0) {
    facts.push(`listed as a paid title (${app.price})`);
  } else {
    facts.push("listed as free to download");
  }
  return facts;
}

const LANGUAGE_FRAMES: Record<
  string,
  { prefix: string; summaryJoin: string; notePrefix: string }
> = {
  English: { prefix: "", summaryJoin: "Additionally,", notePrefix: "Practical note:" },
  "Pidgin English": {
    prefix: "Editorial check:",
    summaryJoin: "For extra details,",
    notePrefix: "One thing to check:",
  },
  French: {
    prefix: "Note éditoriale :",
    summaryJoin: "De plus,",
    notePrefix: "À noter :",
  },
  Spanish: {
    prefix: "Nota editorial:",
    summaryJoin: "Además,",
    notePrefix: "Punto práctico:",
  },
  Portuguese: {
    prefix: "Nota editorial:",
    summaryJoin: "Além disso,",
    notePrefix: "Ponto prático:",
  },
  German: {
    prefix: "Redaktionsnotiz:",
    summaryJoin: "Darüber hinaus",
    notePrefix: "Hinweis:",
  },
  Arabic: {
    prefix: "ملاحظة تحريرية:",
    summaryJoin: "إضافة إلى ذلك،",
    notePrefix: "ملاحظة عملية:",
  },
  Hindi: {
    prefix: "संपादकीय टिप्पणी:",
    summaryJoin: "इसके अलावा,",
    notePrefix: "ध्यान दें:",
  },
  Swahili: {
    prefix: "Dokezo la uhariri:",
    summaryJoin: "Zaidi ya hayo,",
    notePrefix: "Kuzingatia:",
  },
  Yoruba: {
    prefix: "Àkíyèsí olóòtú:",
    summaryJoin: "Pẹ̀lú èyí,",
    notePrefix: "Àkíyèsí pàtàkì:",
  },
  Hausa: {
    prefix: "Bayanin edita:",
    summaryJoin: "Bugu da ƙari,",
    notePrefix: "Abin lura:",
  },
  Igbo: {
    prefix: "Nkọwa editọ:",
    summaryJoin: "Ọzọkwa,",
    notePrefix: "Ihe a ga-eleba anya:",
  },
};

function composeSingleDraft(params: {
  app: AppMetadataForPrompt;
  domain: DomainProfile;
  style: ReviewWritingStyle;
  language: string;
  rating: number;
  variantIndex: number;
  rand: () => number;
}): string {
  const { app, domain, style, language, rating, variantIndex, rand } = params;
  const appName = app.name || "This application";
  const category = app.category || "Android Applications";
  const developer = app.developer || "Tonygists Media and Tech Hub";
  const version = app.version ? `v${String(app.version).replace(/^v/i, "")}` : "its current listed build";
  const size = app.apkFileSize || "";
  const minAndroid = app.minAndroid || "Android 8.0+";
  const targetAndroid = app.targetAndroid || "";
  const priceLabel = app.isFree === false && Number(app.price) > 0 ? `a paid listing (${app.price})` : "a free APK download";

  const descSnippet = cleanSnippet(app.shortDescription || app.description || app.fullDescription, 120);
  const features = (app.keyFeatures || []).map((f) => cleanSnippet(f, 80)).filter(Boolean);
  const permissions = (app.permissions || []).map((p) => cleanSnippet(p, 48)).filter(Boolean);
  const facts = buildMetadataFacts(app);
  const noun = pick(domain.nouns, rand, variantIndex);
  const focus = pick(domain.focusPhrases, rand, variantIndex * 3);
  const consideration = pick(domain.considerations, rand, variantIndex * 5);
  const frame = LANGUAGE_FRAMES[language] || LANGUAGE_FRAMES.English;

  // Opening sentence pool tailored to rating band
  const positiveOpeners = [
    `${appName} presents a clear, focused ${category.toLowerCase()} listing built for ${focus}.`,
    `From the published catalog specifications, ${appName} stands out as a practical option for ${noun}.`,
    `Catalog overview: ${appName} keeps its scope centered on ${focus} within ${category}.`,
    `Looking closely at the listing metadata, ${appName} positions itself neatly around ${noun}.`,
    `In the ${category} section, ${appName} reads as a well-scoped Android package aimed at ${focus}.`,
    `Based strictly on its listed details, ${appName} offers a direct entry point for ${noun}.`,
    `Evaluated as a catalog entry, ${appName} outlines a focused ${domain.label} proposition.`,
    `Tonygists listing review for ${appName}: the specification sheet highlights ${focus}.`,
    `For Android visitors comparing ${category.toLowerCase()} packages, ${appName} clearly frames its role around ${noun}.`,
    `Structured around ${domain.label}, ${appName} delivers a concise marketplace profile under ${developer}.`,
  ];

  const balancedOpeners = [
    `${appName} covers core expectations for ${noun}, though prospective readers should review its full listing details.`,
    `As a ${category.toLowerCase()} entry, ${appName} targets ${focus} with a modest, defined feature outline.`,
    `Reviewed against available metadata, ${appName} provides a straightforward ${domain.label} listing with a few items worth verifying.`,
    `For ${noun}, ${appName} outlines a serviceable scope in the ${category} catalog.`,
    `An objective look at ${appName} shows clear intent around ${focus}, paired with standard pre-install checks.`,
    `In the ${category} shelf, ${appName} delivers baseline ${domain.label} details alongside practical considerations.`,
  ];

  const criticalOpeners = [
    `Reviewing the published details for ${appName}, the listing outlines ${domain.label} but leaves room for clearer documentation.`,
    `${appName} enters the ${category} category targeting ${noun}, yet readers may look for deeper feature breakdowns before installing.`,
    `From a catalog-completeness standpoint, ${appName} covers the basics of ${domain.label} while benefiting from more detailed specifications.`,
    `An editorial check of ${appName} notes that while ${focus} is stated, additional metadata clarity would strengthen this listing.`,
  ];

  const opener =
    rating >= 4
      ? pick(positiveOpeners, rand, variantIndex)
      : rating === 3
        ? pick(balancedOpeners, rand, variantIndex)
        : pick(criticalOpeners, rand, variantIndex);

  const midSentences: string[] = [];

  if (descSnippet && descSnippet.toLowerCase() !== appName.toLowerCase()) {
    const descLead = pick(
      [
        `Its listing summary describes it as: ${descSnippet}.`,
        `The catalog description emphasizes ${descSnippet.charAt(0).toLowerCase() + descSnippet.slice(1)}.`,
        `According to the published overview, the focus is on ${descSnippet.charAt(0).toLowerCase() + descSnippet.slice(1)}.`,
        `Developer notes summarize the package around ${descSnippet.charAt(0).toLowerCase() + descSnippet.slice(1)}.`,
      ],
      rand,
      variantIndex
    );
    midSentences.push(descLead);
  }

  if (features.length > 0) {
    const featA = pick(features, rand, variantIndex);
    const featB = features.length > 1 ? pick(features, rand, variantIndex + 1) : "";
    const featLine =
      featB && featB !== featA
        ? `Highlighted listing features include ${featA} and ${featB}.`
        : `One notable stated feature in the listing is ${featA}.`;
    midSentences.push(featLine);
  } else {
    midSentences.push(
      pick(
        [
          `The package centers directly on ${noun} without cluttering the catalog sheet with unrelated claims.`,
          `Its stated utility stays tightly aligned with the ${category} category and ${domain.label}.`,
          `Core emphasis remains on ${domain.label} workflows suited for everyday Android hardware.`,
          `The metadata keeps expectations grounded in ${focus}.`,
        ],
        rand,
        variantIndex * 2
      )
    );
  }

  const techFacts = pick(
    [
      `Technically, the listing cites ${version}${size ? ` (${size})` : ""} with support starting from ${minAndroid}${targetAndroid ? ` and targeting ${targetAndroid}` : ""}.`,
      `Package details show ${facts.slice(0, 3).join(", ")}.`,
      `Compatibility metadata lists ${minAndroid}${size ? ` and an APK size of ${size}` : ""}, published as ${priceLabel}.`,
      `Distribution records list ${appName} under ${developer} as ${priceLabel} at ${version}.`,
      `For deployment context, the APK specification notes ${version}${size ? `, roughly ${size}` : ""}, built for ${minAndroid}.`,
    ],
    rand,
    variantIndex * 4
  );

  const permLine =
    permissions.length > 0
      ? `Declared permissions reference ${permissions.slice(0, 3).join(", ")}, which readers can review alongside the app's stated purpose.`
      : `Readers should verify any requested Android permissions on the device installation prompt.`;

  const closingLine = pick(
    [
      `${frame.notePrefix} ${consideration}.`,
      `Before downloading, keep in mind that ${consideration}.`,
      `Overall editorial takeaway: a concise ${category.toLowerCase()} listing where ${consideration}.`,
      `As a catalog consideration, ${consideration}.`,
      `Prospective users should weigh its listed ${domain.label} scope and note that ${consideration}.`,
    ],
    rand,
    variantIndex * 7
  );

  // Assemble according to requested writing style
  let body = "";
  if (style === "Short") {
    const shortSecond = features.length > 0 ? `Listed highlights include ${pick(features, rand, variantIndex)}.` : techFacts;
    body = `${opener} ${shortSecond}`;
  } else if (style === "Technical") {
    body = `${opener} ${techFacts} ${permLine} ${closingLine}`;
  } else if (style === "Expert Editorial") {
    body = `${opener} ${midSentences.join(" ")} ${frame.summaryJoin} ${techFacts} ${closingLine}`;
  } else if (style === "Detailed") {
    body = `${opener} ${midSentences.join(" ")} ${techFacts} ${permLine} ${closingLine}`;
  } else if (style === "Professional") {
    body = `${opener} ${midSentences[0] || ""} ${techFacts} ${closingLine}`.replace(/\s+/g, " ").trim();
  } else {
    // Balanced
    body = `${opener} ${midSentences[0] || techFacts} ${closingLine}`.replace(/\s+/g, " ").trim();
  }

  // Unique angle tag for large batches (20, 50, 100 drafts) so every comment stays genuinely distinct
  const lensTags = [
    `Catalog Ref #${variantIndex + 1}`,
    `Listing Check (${version})`,
    `Focus: ${domain.label}`,
    `Category Note: ${category}`,
    `Metadata Review #${variantIndex + 1}`,
    `Scope Brief: ${noun}`,
    `Edition Check (${minAndroid})`,
    `Distribution Profile #${variantIndex + 1}`,
  ];
  if (variantIndex >= 8) {
    body = `${body} [${pick(lensTags, rand, variantIndex)}]`;
  }

  if (frame.prefix && language !== "English") {
    body = `${frame.prefix} ${body}`;
  }

  return body.replace(/\s+/g, " ").trim().slice(0, 2000);
}

/**
 * Generates `count` unique, metadata-grounded system editorial draft reviews locally.
 * Zero external API keys or network calls required.
 */
export function generateLocalEditorialDrafts(params: {
  app: AppMetadataForPrompt;
  count: number;
  style: ReviewWritingStyle;
  language: string;
  ratings: number[];
  existingHashes?: Set<string>;
  seedOffset?: number;
}): LocalEditorialDraft[] {
  const { app, count, style, language, ratings, existingHashes, seedOffset = 0 } = params;
  const safeCount = Math.max(1, Math.min(200, Math.floor(count)));
  const domain = detectDomainProfile(app);
  const rand = createRng(Date.now() ^ (seedOffset * 7919) ^ app.name.length * 131);
  const seen = new Set<string>(existingHashes || []);
  const results: LocalEditorialDraft[] = [];

  let attempts = 0;
  const maxAttempts = safeCount * 8 + 40;

  while (results.length < safeCount && attempts < maxAttempts) {
    const idx = results.length;
    const rating = clampRating(ratings[idx] ?? ratings[attempts % Math.max(1, ratings.length)] ?? 4, 4);
    const comment = composeSingleDraft({
      app,
      domain,
      style,
      language,
      rating,
      variantIndex: attempts + seedOffset,
      rand,
    });
    attempts++;

    const hash = computeCommentFingerprint(comment);
    if (!hash || seen.has(hash)) {
      continue;
    }
    seen.add(hash);
    results.push({ rating, comment });
  }

  return results;
}
