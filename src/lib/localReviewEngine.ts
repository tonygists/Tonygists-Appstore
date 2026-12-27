/**
 * Built-in Local Sample Review Draft Generator.
 * Pure TypeScript — zero API keys, zero paid subscriptions, and zero external network calls.
 * Generates short, simple, everyday-English sample review drafts tailored to each app's purpose.
 * Strictly avoids technical jargon, metadata summaries, SEO filler, APK stats, and bracket tags.
 * Generated items remain labeled as sample drafts (never presented as verified customer reviews).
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

interface NaturalDomainPool {
  key: string;
  positiveCore: string[];
  positiveDetail: string[];
  balancedCore: string[];
  criticalCore: string[];
}

const NATURAL_DOMAIN_POOLS: Array<{ match: RegExp; pool: NaturalDomainPool }> = [
  {
    match: /\b(call blocker|spam call|caller|robocall|block call|phone filter)\b/i,
    pool: {
      key: "call_blocker",
      positiveCore: [
        "It blocks unwanted calls well.",
        "It helps stop spam calls quickly.",
        "No more annoying calls coming through.",
        "It does a good job blocking unknown calls.",
        "It keeps unwanted callers away.",
        "Blocking spam calls is quick and simple.",
        "It keeps my phone peaceful from unwanted calls.",
        "Stopping disturbing calls takes only a moment.",
        "It handles unwanted calls just as expected.",
        "It gives nice peace of mind from spam calls.",
        "Easy to block callers that keep calling.",
        "Keeps random spam calls out of the way.",
      ],
      positiveDetail: [
        "The screen is clear and easy to follow.",
        "Everything is simple to set up.",
        "It runs smoothly in the background.",
        "Works nicely without confusing buttons.",
        "Very straightforward for everyday phone use.",
        "It does exactly what I need.",
        "Simple layout that anyone can understand.",
        "Adding a number to the block list is fast.",
        "It feels light and steady on the phone.",
        "Great for cutting down daily disturbances.",
      ],
      balancedCore: [
        "It blocks most unwanted calls, though a few callers may need manual blocking.",
        "Good simple call blocker overall, and checking your block list helps.",
        "Does the main job of blocking spam calls, with room for a few more options.",
        "Easy to use for basic call blocking, though settings could be expanded.",
      ],
      criticalCore: [
        "The idea is helpful, though the call filtering options could be stronger.",
        "Easy to open, but call blocking rules feel a bit too basic right now.",
        "Could be improved with clearer controls for managing unknown callers.",
        "Works for simple call blocking, though some extra flexibility would help.",
      ],
    },
  },
  {
    match: /\b(location tracker|gps|track location|tracker|find phone|locator|map|coordinates)\b/i,
    pool: {
      key: "location_tracker",
      positiveCore: [
        "It makes location tracking easy.",
        "Checking locations is quick and simple.",
        "It handles location updates smoothly.",
        "Easy to follow and useful for location tracking.",
        "Finding locations feels clear and direct.",
        "It keeps location tracking straightforward.",
        "Very helpful when you need quick location checks.",
        "Simple way to stay updated on locations.",
        "Works nicely for everyday location tracking.",
        "Clean layout that makes checking locations stress-free.",
      ],
      positiveDetail: [
        "The buttons are easy to find.",
        "No confusing menus to deal with.",
        "Everything loads clearly and quickly.",
        "Simple enough for anyone to use.",
        "It keeps things neat and easy to read.",
        "Nice and steady for regular checks.",
        "Straightforward setup from the start.",
        "Does just what you expect without extra clutter.",
      ],
      balancedCore: [
        "It handles basic location tracking well, though accuracy can depend on phone signal.",
        "Simple and helpful for checking locations, with room for more details.",
        "Easy to navigate for location checks, though extra options would be nice.",
        "Works well enough for quick location tracking on a steady connection.",
      ],
      criticalCore: [
        "Location tracking feels a bit limited right now and could be smoother.",
        "Simple layout, though location updates could be more consistent.",
        "Helpful for checking locations, but the controls could be clearer.",
        "Needs a few more options to feel complete for everyday location tracking.",
      ],
    },
  },
  {
    match: /\b(browser|web view|webview|surf|tabs?|bookmark|search engine)\b/i,
    pool: {
      key: "browser",
      positiveCore: [
        "It makes browsing the web simple and easy.",
        "Smooth browser for everyday web pages.",
        "Nice, clean browser for daily use.",
        "Web browsing feels fast and lightweight.",
        "Very handy browser for checking sites quickly.",
        "Simple and smooth browser for everyday browsing.",
        "Easy to browse between pages without hassle.",
        "Everyday browsing feels quick and straightforward.",
      ],
      positiveDetail: [
        "The layout is clean and uncluttered.",
        "Easy to find your way around.",
        "Pages stay easy to read on a phone screen.",
        "Feels neat and quick to open.",
        "Everything works simply without extra noise.",
        "Great for quick searches on the go.",
      ],
      balancedCore: [
        "Good for everyday browsing, though heavy websites can feel a little slower.",
        "Clean and simple browser, with room for a few extra settings.",
        "Handles basic web browsing well without getting complicated.",
      ],
      criticalCore: [
        "Opens simple pages fine, though browser controls feel a bit basic.",
        "Clean look, but it could use a few more helpful browsing features.",
        "Works for light browsing, though speed and options could improve.",
      ],
    },
  },
  {
    match: /\b(qr|barcode|scanner|scan code|qr code)\b/i,
    pool: {
      key: "qr_scanner",
      positiveCore: [
        "Scanning QR codes is fast and easy.",
        "It reads QR codes quickly without stress.",
        "Very handy whenever you need to scan a QR code.",
        "Makes checking QR codes and links simple.",
        "Quick and straightforward QR scanner.",
        "Does a clean job reading printed and screen QR codes.",
        "Simple QR scanner that gets the job done fast.",
        "Easy to point and scan QR codes right away.",
      ],
      positiveDetail: [
        "Opens straight to what you need.",
        "No confusing menus in the way.",
        "Clean screen and quick response.",
        "Very easy for everyday use.",
        "Works well when you are in a hurry.",
        "Neat and lightweight on the phone.",
      ],
      balancedCore: [
        "Scans clear QR codes quickly, though dim lighting can make it slower.",
        "Simple QR scanner overall, with room for a few extra history options.",
        "Works well for everyday QR codes without much fuss.",
      ],
      criticalCore: [
        "Scans basic QR codes okay, though low-light reading could be better.",
        "Very simple QR scanner, maybe a bit too basic if you scan often.",
        "Helpful QR tool, but it could use clearer result actions.",
      ],
    },
  },
  {
    match: /\b(camera|photo|selfie|lens|shutter|panorama|filter|collage|enhancer|reseizer|resizer|picture)\b/i,
    pool: {
      key: "camera_photo",
      positiveCore: [
        "It makes working with photos quick and easy.",
        "Very handy for everyday pictures.",
        "Nice and simple photo tool.",
        "Easy to get clean results without stress.",
        "Makes handling pictures much easier on a phone.",
        "Smooth and straightforward for quick photo tasks.",
        "Simple controls that feel easy to understand.",
        "Helpful for keeping pictures looking neat.",
      ],
      positiveDetail: [
        "The screen is clean and simple to follow.",
        "Everything you need is easy to reach.",
        "Fast to open when you need it.",
        "No complicated steps to figure out.",
        "Feels smooth for everyday use.",
        "Very beginner-friendly layout.",
      ],
      balancedCore: [
        "Easy to use for everyday photos, though more editing options would be nice.",
        "Handles basic photo tasks well and stays simple to learn.",
        "Good handy tool, though results also depend on the photo quality.",
      ],
      criticalCore: [
        "Simple enough to open, though it needs more photo controls.",
        "Handles the basics okay, but a few more tools would really help.",
        "Easy layout, yet saving and editing options feel limited.",
      ],
    },
  },
  {
    match: /\b(mail|email|inbox|imap|smtp|webmail|newsletter)\b/i,
    pool: {
      key: "mail",
      positiveCore: [
        "Checking and reading emails is very easy.",
        "It keeps messages neat and easy to follow.",
        "Simple and clean way to handle email.",
        "Makes staying on top of messages effortless.",
        "Very handy for everyday email.",
        "Reading and sending mail feels straightforward.",
        "Nice organized inbox without clutter.",
        "Smooth and simple for daily messages.",
      ],
      positiveDetail: [
        "The inbox layout is clear and tidy.",
        "Easy to find important messages quickly.",
        "No confusing menus to sort through.",
        "Everything feels quick and simple to read.",
        "Clean design that makes daily mail easy.",
        "Very comfortable to use on a phone.",
      ],
      balancedCore: [
        "Good for reading everyday mail, though extra sorting features would help.",
        "Clean and simple inbox overall, with room for more settings.",
        "Handles regular emails nicely without being complicated.",
      ],
      criticalCore: [
        "Basic email works okay, though notification and folder controls could improve.",
        "Clean screen, but it feels limited for heavy email use.",
        "Needs a few more account options to be more flexible.",
      ],
    },
  },
  {
    match: /\b(screen record|screen capture|screencast|record screen|video capture)\b/i,
    pool: {
      key: "screen_recorder",
      positiveCore: [
        "Recording the screen is simple and quick.",
        "Very handy for capturing clips on the phone.",
        "Makes screen recording easy to understand.",
        "Clean and straightforward way to record tutorials.",
        "Easy to start and stop recordings without hassle.",
        "Helpful tool for saving what is on your screen.",
      ],
      positiveDetail: [
        "The controls are easy to spot.",
        "No confusing setup needed.",
        "Feels smooth and simple to handle.",
        "Great for quick everyday recordings.",
        "Easy enough for beginners to use.",
      ],
      balancedCore: [
        "Works well for short recordings, though quality depends on the phone.",
        "Simple and easy to use, with room for a few more recording options.",
      ],
      criticalCore: [
        "Easy to open, though recording options feel a bit basic.",
        "Could use smoother controls and better audio options.",
      ],
    },
  },
  {
    match: /\b(music|audio|player|mp3|playlist|equalizer|sound|radio|song|stream)\b/i,
    pool: {
      key: "audio",
      positiveCore: [
        "Listening is smooth and easy.",
        "Very nice and simple for everyday listening.",
        "Clear sound and easy controls.",
        "Makes playing audio quick and relaxing.",
        "Easy to enjoy without any fuss.",
        "Simple layout for quick listening.",
        "Works great while relaxing or working.",
      ],
      positiveDetail: [
        "Everything is easy to find on one screen.",
        "Clean design with simple buttons.",
        "Feels light and quick to open.",
        "Very pleasant to use each day.",
        "No clutter getting in the way.",
      ],
      balancedCore: [
        "Good simple listening app, though a few extra sound options would be nice.",
        "Easy to play and enjoy, with room for more controls.",
      ],
      criticalCore: [
        "Simple to open, though playback options feel a bit limited.",
        "Could be better with more control over sound and playlists.",
      ],
    },
  },
  {
    match: /\b(currency|exchange rate|forex|multi-currency)\b/i,
    pool: {
      key: "currency",
      positiveCore: [
        "Makes currency conversion quick and easy.",
        "Very helpful for checking currency rates on the go.",
        "Simple way to compare currencies anytime.",
        "Checking currency values is fast and clear.",
        "Easy currency converter for travel and daily checks.",
        "Clean layout for comparing different currencies.",
        "Helpful currency tool that saves time.",
        "Makes converting currencies effortless on the phone.",
      ],
      positiveDetail: [
        "Numbers are clear and easy to read.",
        "Fast to open when you need a quick answer.",
        "No messy screens or confusing options.",
        "Very handy for everyday checks.",
        "Everything feels neat and direct.",
      ],
      balancedCore: [
        "Helpful currency converter overall, though extra currency options would be nice.",
        "Works well for quick everyday currency checks.",
        "Easy to read and helpful for basic currency comparisons.",
      ],
      criticalCore: [
        "Simple currency screen, though extra features would make it more useful.",
        "Covers basic currency checks okay, but feels a bit plain right now.",
      ],
    },
  },
  {
    match: /\b(word|pdf|doc|docx|document|office|reader|editor|spreadsheet|converter|file)\b/i,
    pool: {
      key: "docs",
      positiveCore: [
        "It makes handling documents quick and easy.",
        "Very handy for opening files on the phone.",
        "Simple way to manage Word and PDF files.",
        "Makes working with files much less stressful.",
        "Clean and easy to use for everyday documents.",
        "Helpful tool for checking files on the go.",
        "Straightforward and neat for daily file work.",
      ],
      positiveDetail: [
        "Files open clearly without clutter.",
        "The screen is neat and easy to follow.",
        "Very practical for quick work or study.",
        "No confusing steps to deal with.",
        "Smooth and simple on a phone screen.",
      ],
      balancedCore: [
        "Good for everyday files, though very large documents may need extra care.",
        "Simple document helper overall, with room for more tools.",
        "Handles common tasks nicely without feeling heavy.",
      ],
      criticalCore: [
        "Opens basic files okay, though more editing options would help.",
        "Simple look, but it feels limited for complex documents.",
      ],
    },
  },
  {
    match: /\b(money|finance|budget|calculator|smes|business)\b/i,
    pool: {
      key: "finance",
      positiveCore: [
        "Quick and easy to use for daily checks.",
        "Makes simple calculations much faster.",
        "Very helpful and clear to read.",
        "Clean layout that saves time.",
        "Simple tool that does the job smoothly.",
        "Easy to understand even on the first try.",
      ],
      positiveDetail: [
        "Numbers are clear and easy to read.",
        "Fast to open when you need a quick answer.",
        "No messy screens or confusing options.",
        "Very handy for everyday tasks.",
        "Everything feels neat and direct.",
      ],
      balancedCore: [
        "Helpful and simple overall, though a few more options would make it even better.",
        "Works well for quick everyday checks.",
      ],
      criticalCore: [
        "Simple to read, though extra features would make it more useful.",
        "Covers the basics okay, but feels a bit plain right now.",
      ],
    },
  },
  {
    match: /\b(calendar|schedule|planner|event|reminder|note|notes|keep|memo|todo|to-do|checklist|church)\b/i,
    pool: {
      key: "organizer",
      positiveCore: [
        "It helps keep things organized easily.",
        "Simple and helpful for daily planning.",
        "Makes keeping track of everything effortless.",
        "Very handy for staying on top of the day.",
        "Clean layout that makes planning stress-free.",
        "Easy to add and check entries anytime.",
      ],
      positiveDetail: [
        "Everything is easy to see at a glance.",
        "Simple buttons and neat layout.",
        "Very comfortable for daily use.",
        "Saves time without feeling complicated.",
        "Feels tidy and easy to follow.",
      ],
      balancedCore: [
        "Good simple organizer, though a few extra reminder options would help.",
        "Easy to use for daily basics without extra clutter.",
      ],
      criticalCore: [
        "Clean design, though planning options feel a bit basic right now.",
        "Needs a few more reminder choices to feel complete.",
      ],
    },
  },
  {
    match: /\b(bible|scripture|devotional|quiz|kids|abc|learning|education|typing|multiplication|math)\b/i,
    pool: {
      key: "education",
      positiveCore: [
        "Easy to read and simple to follow.",
        "Very helpful for daily reading and learning.",
        "Clean layout that makes learning enjoyable.",
        "Simple and beginner-friendly throughout.",
        "Nice and clear for everyday study.",
        "Everything is well-arranged and easy to understand.",
      ],
      positiveDetail: [
        "Great for quick daily sessions.",
        "No distractions getting in the way.",
        "Easy for both beginners and regular users.",
        "Neat design that reads nicely on a phone.",
        "Very comfortable to spend time with.",
      ],
      balancedCore: [
        "Nice and simple to read, though more topics or options would be great.",
        "Easy to learn from, with room for more content over time.",
      ],
      criticalCore: [
        "Simple layout, though it could use more content and practice options.",
        "Helpful start, but feels a bit limited right now.",
      ],
    },
  },
  {
    match: /\b(game|chess|whot|puzzle|memory|arcade|racing|play)\b/i,
    pool: {
      key: "game",
      positiveCore: [
        "Fun and easy to pick up anytime.",
        "Simple game that passes the time nicely.",
        "Smooth to play and easy to understand.",
        "Really enjoyable for quick breaks.",
        "Clean design that makes playing relaxing.",
        "Easy controls and fun rounds.",
      ],
      positiveDetail: [
        "Quick to open whenever you want a short game.",
        "Nothing confusing to learn at the start.",
        "Runs smoothly on the phone.",
        "Great little game to have around.",
        "Simple and cheerful layout.",
      ],
      balancedCore: [
        "Fun for short breaks, though more levels or modes would make it better.",
        "Simple and enjoyable game overall.",
      ],
      criticalCore: [
        "Easy to start, though it could use more variety to stay fun longer.",
        "Feels a bit basic right now and could use extra levels.",
      ],
    },
  },
  {
    match: /\b(social|video call|chat|message|friend|community)\b/i,
    pool: {
      key: "social",
      positiveCore: [
        "Simple way to stay in touch.",
        "Easy to use and smooth to navigate.",
        "Clean screen for connecting with people.",
        "Very handy for everyday communication.",
        "Makes keeping in touch simple and quick.",
        "Friendly layout that feels easy to learn.",
      ],
      positiveDetail: [
        "Buttons are clear and easy to tap.",
        "No clutter getting in the way.",
        "Feels quick and straightforward.",
        "Comfortable for everyday phone use.",
      ],
      balancedCore: [
        "Easy to use for staying in touch, though more options would be helpful.",
        "Simple and friendly overall, depending on connection quality.",
      ],
      criticalCore: [
        "Simple layout, though messaging and call options could be improved.",
        "Needs a few more features to feel more complete.",
      ],
    },
  },
  {
    match: /\b(2fa|authenticator|security|password|otp|lock|verify)\b/i,
    pool: {
      key: "security",
      positiveCore: [
        "Simple and easy to use for extra security.",
        "Very handy for quick verification codes.",
        "Clean layout that makes security effortless.",
        "Makes checking codes fast and stress-free.",
        "Straightforward and reliable for everyday safety.",
      ],
      positiveDetail: [
        "Codes are large and easy to read.",
        "Quick to open when signing in.",
        "No confusing menus in the way.",
        "Nice and neat for daily use.",
      ],
      balancedCore: [
        "Clean and simple for basic security, though backup options would be nice.",
        "Easy to read and fast to open for everyday checks.",
      ],
      criticalCore: [
        "Simple interface, though more account safety options would help.",
        "Works for basics, but could use clearer backup features.",
      ],
    },
  },
];

const GENERIC_POOL: NaturalDomainPool = {
  key: "general",
  positiveCore: [
    "Very useful and easy to use.",
    "It does exactly what it is meant to do.",
    "Simple, clean, and works well.",
    "Nice and straightforward for everyday use.",
    "Easy to open and easy to follow.",
    "Runs smoothly and feels neat.",
    "Very handy app to have on the phone.",
    "Clear screen and simple controls.",
    "Helpful tool without any extra fuss.",
    "Works just as expected.",
    "Simple design that gets the job done.",
    "Easy to learn from the very first try.",
  ],
  positiveDetail: [
    "The layout is clean and tidy.",
    "Everything is easy to find.",
    "No confusing steps at all.",
    "Feels light and quick to open.",
    "Very friendly for everyday use.",
    "Nice and simple without clutter.",
    "Smooth and steady performance.",
    "Straightforward and easy to understand.",
  ],
  balancedCore: [
    "Simple and helpful overall, though a few extra options would make it even better.",
    "Works well for basic everyday tasks without getting complicated.",
    "Nice clean layout, with room for a few more helpful features.",
    "Does the main job nicely and is easy to understand.",
  ],
  criticalCore: [
    "Easy to open, though it could use a few more helpful features.",
    "Simple idea, but some controls feel a bit basic right now.",
    "Works for light use, though improvements would make it smoother.",
    "Clean screen, but a few more options would really help.",
  ],
};

const POSITIVE_OPENERS = [
  "Very good app.",
  "Nice app.",
  "Great app.",
  "Really helpful app.",
  "Works well.",
  "Simple and nice app.",
  "Good and easy app.",
  "Very handy app.",
  "Clean and simple.",
  "Love how simple this is.",
  "Solid everyday app.",
  "Smooth and easy.",
  "Super easy to use.",
  "Nice and simple.",
  "Helpful and clear.",
  "Works smoothly.",
];

const POSITIVE_CLOSERS = [
  "Easy to use.",
  "Recommended.",
  "Happy to have it.",
  "Does the job well.",
  "Simple and clean.",
  "Very convenient.",
  "Good choice for daily use.",
  "No stress at all.",
  "Works nicely.",
  "Worth keeping around.",
];

const BALANCED_OPENERS = [
  "Pretty good app.",
  "Decent app.",
  "Helpful app overall.",
  "Fairly good.",
  "Not bad at all.",
  "Simple enough.",
  "Good start.",
  "Works okay.",
];

const BALANCED_CLOSERS = [
  "Still useful for daily tasks.",
  "Easy to learn right away.",
  "Worth trying out.",
  "Good for quick everyday use.",
  "Simple and lightweight.",
  "Helpful to keep on the phone.",
];

const CRITICAL_OPENERS = [
  "Needs a bit of work.",
  "Could be better.",
  "Okay for basics.",
  "A little limited.",
  "Has potential.",
  "Simple start.",
];

const CRITICAL_CLOSERS = [
  "Hoping future updates add more.",
  "Good idea overall though.",
  "Easy to open at least.",
  "Would be much better with a few tweaks.",
  "Simple layout helps a little.",
];

// Simple everyday prefixes for non-English options (no robotic "Editorial check:" jargon)
const LANGUAGE_NOTES: Record<string, string> = {
  French: "Simple et pratique.",
  Spanish: "Sencilla y útil.",
  Portuguese: "Simples e útil.",
  German: "Einfach und praktisch.",
  Arabic: "تطبيق بسيط ومفيد.",
  Hindi: "आसान और उपयोगी ऐप।",
  Swahili: "Rahisi na inafaa.",
  Yoruba: "Ó rọrùn, ó sì wúlò.",
  Hausa: "Mai sauƙi kuma yana da amfani.",
  Igbo: "Ọ dị mfe ma baa uru.",
  "Pidgin English": "Simple app wey dey work well.",
};

function detectNaturalPool(app: AppMetadataForPrompt): NaturalDomainPool {
  const haystack = [
    app.name,
    app.category,
    app.shortDescription,
    app.description,
    ...(app.keyFeatures || []),
    ...(app.tags || []),
  ]
    .filter(Boolean)
    .join(" ");

  for (const entry of NATURAL_DOMAIN_POOLS) {
    if (entry.match.test(haystack)) {
      return entry.pool;
    }
  }
  return GENERIC_POOL;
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

function composeNaturalSample(params: {
  app: AppMetadataForPrompt;
  pool: NaturalDomainPool;
  style: ReviewWritingStyle;
  language: string;
  rating: number;
  variantIndex: number;
  rand: () => number;
}): string {
  const { app, pool, style, language, rating, variantIndex, rand } = params;
  const rawName = String(app.name || "").trim();
  const appName = rawName && rawName.length <= 42 ? rawName : "";

  let text = "";

  if (rating >= 4) {
    const opener = pick(POSITIVE_OPENERS, rand, variantIndex);
    const core = pick(pool.positiveCore, rand, variantIndex * 3);
    const detail = pick(pool.positiveDetail, rand, variantIndex * 5);
    const closer = pick(POSITIVE_CLOSERS, rand, variantIndex * 7);

    if (style === "Short") {
      const patterns = [
        `${opener} ${core}`,
        `${core} ${closer}`,
        appName ? `${appName}: ${core}` : `${opener} ${core}`,
        appName ? `${appName} is great. ${core}` : `${core}`,
        `${core} ${detail}`,
      ];
      text = pick(patterns, rand, variantIndex);
    } else if (style === "Detailed" || style === "Expert Editorial") {
      const patterns = [
        `${opener} ${core} ${detail} ${closer}`,
        appName ? `${appName} is easy to use. ${core} ${detail}` : `${opener} ${core} ${detail}`,
        `${core} ${detail} ${closer}`,
        `${opener} ${detail} ${core}`,
      ];
      text = pick(patterns, rand, variantIndex);
    } else {
      // Professional, Balanced, Technical — short, friendly everyday English (1–3 sentences)
      const patterns = [
        `${opener} ${core}`,
        `${opener} ${core} ${detail}`,
        `${core} ${detail}`,
        `${core} ${closer}`,
        appName ? `${appName} works well. ${core}` : `${opener} ${core}`,
        `${detail} ${core}`,
      ];
      text = pick(patterns, rand, variantIndex);
    }
  } else if (rating === 3) {
    const opener = pick(BALANCED_OPENERS, rand, variantIndex);
    const core = pick(pool.balancedCore, rand, variantIndex * 3);
    const detail = pick(pool.positiveDetail, rand, variantIndex * 5);
    const closer = pick(BALANCED_CLOSERS, rand, variantIndex * 7);
    if (style === "Short") {
      const patterns = [
        `${opener} ${core}`,
        `${core} ${closer}`,
        appName ? `${appName}: ${core}` : `${core}`,
        `${core}`,
      ];
      text = pick(patterns, rand, variantIndex);
    } else if (style === "Detailed" || style === "Expert Editorial") {
      text = pick(
        [
          `${opener} ${core} ${detail}`,
          `${opener} ${core} ${closer}`,
          `${core} ${detail} ${closer}`,
        ],
        rand,
        variantIndex
      );
    } else {
      text = pick([`${opener} ${core}`, `${core} ${closer}`, `${core} ${detail}`], rand, variantIndex);
    }
  } else {
    const opener = pick(CRITICAL_OPENERS, rand, variantIndex);
    const core = pick(pool.criticalCore, rand, variantIndex * 3);
    const closer = pick(CRITICAL_CLOSERS, rand, variantIndex * 5);
    if (style === "Short") {
      const patterns = [
        `${opener} ${core}`,
        `${core} ${closer}`,
        appName ? `${appName}: ${core}` : `${core}`,
        `${core}`,
      ];
      text = pick(patterns, rand, variantIndex);
    } else {
      text = pick([`${opener} ${core}`, `${core} ${closer}`, `${opener} ${core} ${closer}`], rand, variantIndex);
    }
  }

  const langLead = language !== "English" ? LANGUAGE_NOTES[language] : "";
  if (langLead) {
    text = `${langLead} ${text}`;
  }

  return text.replace(/\s+/g, " ").trim().slice(0, 500);
}

/**
 * Generates `count` unique, short, simple everyday-English sample review drafts locally.
 * Zero external API keys or network calls required.
 * Never outputs metadata summaries, developer notes, APK sizes, version numbers, or bracket tags.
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
  const pool = detectNaturalPool(app);
  const rand = createRng(Date.now() ^ (seedOffset * 7919) ^ (app.name || "").length * 131);
  const seen = new Set<string>(existingHashes || []);
  const results: LocalEditorialDraft[] = [];

  let attempts = 0;
  const maxAttempts = safeCount * 20 + 160;

  while (results.length < safeCount && attempts < maxAttempts) {
    const idx = results.length;
    const baseRating = clampRating(ratings[idx] ?? ratings[attempts % Math.max(1, ratings.length)] ?? 4, 4);
    const effectiveRating = attempts > safeCount * 8 + 40 && baseRating < 4 ? 4 : baseRating;
    const comment = composeNaturalSample({
      app,
      pool,
      style,
      language,
      rating: effectiveRating,
      variantIndex: attempts * 3 + seedOffset,
      rand,
    });
    attempts++;

    const hash = computeCommentFingerprint(comment);
    if (!hash || seen.has(hash)) {
      continue;
    }
    seen.add(hash);
    results.push({ rating: effectiveRating, comment });
  }

  return results;
}
