export interface SeoImageResolution {
  url: string;
  source: "promoBanner" | "featureGraphic" | "icon" | "screenshot" | "storeDefault";
  mimeType: string;
  alt: string;
}

export interface SeoMetadataResult {
  title: string;
  description: string;
  keywords: string;
  canonicalUrl: string;
  ogType: string;
  siteName: string;
  imageUrl: string;
  imageAlt: string;
  imageWidth: string;
  imageHeight: string;
  imageType: string;
  isAppPage: boolean;
  foundApp: boolean;
  appIdentifier?: string;
  statusCode: number;
  etag: string;
  jsonLdSchemas: any[];
}

const GENERIC_PLACEHOLDER_PATTERNS: RegExp[] = [
  /images\.unsplash\.com\/photo-1618005182384/i,
  /images\.unsplash\.com\/photo-1614741118887/i,
  /images\.unsplash\.com\/photo-1541701494587/i,
  /images\.unsplash\.com\/photo-1579546929518/i,
  /images\.unsplash\.com\/photo-1551288049/i,
  /images\.unsplash\.com\/photo-1563986768609/i,
  /images\.unsplash\.com\/photo-1460925895917/i,
  /images\.unsplash\.com\/photo-1526374965328/i,
  /\/android-chrome-(192x192|512x512)\.png/i,
  /\/favicon(-16x16|-32x32|-48x48)?\.png/i,
  /\/apple-touch-icon\.png/i,
];

export function slugifyAppName(text: string): string {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\w\-]+/g, "")
    .replace(/\-\-+/g, "-");
}

export function isGenericPlaceholderImage(rawUrl: string | undefined | null): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return true;
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  return GENERIC_PLACEHOLDER_PATTERNS.some((rx) => rx.test(trimmed));
}

export function safeEncodeImageUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const httpsUrl = trimmed.startsWith("http://") ? trimmed.replace(/^http:/i, "https:") : trimmed;
  // Encode spaces and literal unsafe characters without double-encoding existing %XX sequences
  return httpsUrl.replace(/ /g, "%20");
}

export function inferImageMimeType(imageUrl: string): string {
  const lower = imageUrl.split("?")[0].split("#")[0].toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  return "";
}

export function computeShortVersionTag(app: any): string {
  const raw = String(app?.updatedAt || app?.updated_at || app?.lastUpdated || app?.last_updated || app?.version || "");
  if (!raw) return "";
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function appendCacheVersionIfSafe(url: string, versionTag: string): string {
  if (!versionTag || !url) return url;
  // Do not mutate signed URLs or URLs that already have a v= param
  if (/[?&](v|X-Amz-Signature|Signature|token)=/i.test(url)) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}v=${encodeURIComponent(versionTag)}`;
}

export function resolveBestAppImage(
  app: any,
  baseUrl: string,
  mode: "preview" | "icon" = "preview",
  r2PublicUrl: string = "https://download.tonygists.name.ng"
): SeoImageResolution {
  const cleanBaseUrl = baseUrl.replace(/\/+$/, "").replace(/^http:/i, "https:");
  const cleanR2Base = (r2PublicUrl || "https://download.tonygists.name.ng").replace(/\/+$/, "").replace(/^http:/i, "https:");
  const defaultStoreIcon = `${cleanBaseUrl}/android-chrome-512x512.png`;

  if (!app) {
    return {
      url: defaultStoreIcon,
      source: "storeDefault",
      mimeType: "image/png",
      alt: "TonyGists App Store",
    };
  }

  const appName = String(app.name || "TonyGists App").trim();
  const identifier = encodeURIComponent(String(app.slug || app.id || "app").trim());
  const versionTag = computeShortVersionTag(app);

  const normalizeCandidate = (
    rawCandidate: string,
    preferEndpoint: "app-preview" | "app-icon"
  ): string => {
    const trimmed = rawCandidate.trim();
    if (trimmed.startsWith("data:")) {
      return appendCacheVersionIfSafe(`${cleanBaseUrl}/api/${preferEndpoint}/${identifier}`, versionTag);
    }
    if (trimmed.startsWith("/uploads/") || trimmed.startsWith("uploads/")) {
      return appendCacheVersionIfSafe(`${cleanBaseUrl}/api/${preferEndpoint}/${identifier}`, versionTag);
    }
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      const encoded = safeEncodeImageUrl(trimmed);
      // Only attach ?v= on our own R2 / API domains where query params are safe
      if (encoded.startsWith(cleanR2Base) || encoded.startsWith(cleanBaseUrl)) {
        return appendCacheVersionIfSafe(encoded, versionTag);
      }
      return encoded;
    }
    if (trimmed.startsWith("/api/")) {
      return appendCacheVersionIfSafe(safeEncodeImageUrl(`${cleanBaseUrl}${trimmed}`), versionTag);
    }
    if (trimmed.startsWith("/")) {
      return appendCacheVersionIfSafe(safeEncodeImageUrl(`${cleanBaseUrl}${trimmed}`), versionTag);
    }
    // Likely an R2 storage key (e.g. apps/tg-word-pdf/banner.jpg)
    if (trimmed.startsWith("apps/") || trimmed.startsWith("appstore/")) {
      return appendCacheVersionIfSafe(`${cleanR2Base}/${safeEncodeImageUrl(trimmed)}`, versionTag);
    }
    return appendCacheVersionIfSafe(`${cleanBaseUrl}/api/${preferEndpoint}/${identifier}`, versionTag);
  };

  const promoBanner = String(app.promoBanner || app.promo_banner || "").trim();
  const featureGraphic = String(app.featureGraphic || app.feature_graphic || "").trim();
  const iconCandidate = String(app.iconUrl || app.icon_url || app.icon || "").trim();

  let screenshots: string[] = [];
  if (Array.isArray(app.screenshots)) {
    screenshots = app.screenshots.map((s: any) => String(s || "").trim()).filter(Boolean);
  } else if (typeof app.screenshots === "string" && app.screenshots.trim().startsWith("[")) {
    try {
      const parsed = JSON.parse(app.screenshots);
      if (Array.isArray(parsed)) {
        screenshots = parsed.map((s: any) => String(s || "").trim()).filter(Boolean);
      }
    } catch {}
  }

  if (mode === "preview") {
    if (promoBanner && !isGenericPlaceholderImage(promoBanner)) {
      const url = normalizeCandidate(promoBanner, "app-preview");
      return {
        url,
        source: "promoBanner",
        mimeType: inferImageMimeType(url),
        alt: `${appName} Promotional Banner`,
      };
    }

    if (featureGraphic && !isGenericPlaceholderImage(featureGraphic)) {
      const url = normalizeCandidate(featureGraphic, "app-preview");
      return {
        url,
        source: "featureGraphic",
        mimeType: inferImageMimeType(url),
        alt: `${appName} Feature Graphic`,
      };
    }
  }

  if (iconCandidate && !isGenericPlaceholderImage(iconCandidate)) {
    const url = normalizeCandidate(iconCandidate, "app-icon");
    return {
      url,
      source: "icon",
      mimeType: inferImageMimeType(url),
      alt: `${appName} App Icon`,
    };
  }

  if (mode === "preview") {
    const validScreenshot = screenshots.find((s) => !isGenericPlaceholderImage(s));
    if (validScreenshot) {
      const url = normalizeCandidate(validScreenshot, "app-preview");
      return {
        url,
        source: "screenshot",
        mimeType: inferImageMimeType(url),
        alt: `${appName} Preview`,
      };
    }
  }

  return {
    url: defaultStoreIcon,
    source: "storeDefault",
    mimeType: "image/png",
    alt: `${appName} - Tonygists App Store`,
  };
}

export function extractTargetAppIdentifier(reqPath: string, query: Record<string, any> = {}): {
  identifier: string;
  routePrefix: "app" | "apps" | "query" | null;
} {
  const queryTarget = String(query.app || query.appId || query.id || query.slug || query.package || "").trim();
  if (queryTarget) {
    return { identifier: queryTarget, routePrefix: "query" };
  }
  const cleanPath = reqPath.replace(/\/+$/, "");
  if (cleanPath.startsWith("/app/")) {
    const seg = decodeURIComponent(cleanPath.slice("/app/".length)).split("/")[0].trim();
    if (seg) return { identifier: seg, routePrefix: "app" };
  }
  if (cleanPath.startsWith("/apps/")) {
    const seg = decodeURIComponent(cleanPath.slice("/apps/".length)).split("/")[0].trim();
    if (seg) return { identifier: seg, routePrefix: "apps" };
  }
  return { identifier: "", routePrefix: null };
}

export function escapeHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function buildEtag(parts: string[]): string {
  const input = parts.join("|");
  let h1 = 2166136261;
  let h2 = 5381;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 16777619);
    h2 = ((h2 << 5) + h2) ^ c;
  }
  return `"seo-${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}"`;
}

export function buildSeoMetadata(params: {
  reqPath: string;
  query?: Record<string, any>;
  baseUrl: string;
  app?: any | null;
  r2PublicUrl?: string;
}): SeoMetadataResult {
  const cleanBaseUrl = params.baseUrl.replace(/\/+$/, "").replace(/^http:/i, "https:");
  const reqPath = params.reqPath || "/";
  const query = params.query || {};
  const siteName = "Tonygists App Store";

  let title = "Tonygists App Store | Discover and Download Android Apps";
  let description = "Discover useful Android applications on Tonygists App Store. Explore productivity, education, entertainment, communication, games and digital tools.";
  let keywords = "Tonygists App Store, Android Apps, APK Download, Android Marketplace, Tonygists Media and Tech Hub, Digital Tools";
  let imageUrl = `${cleanBaseUrl}/android-chrome-512x512.png`;
  let imageAlt = "Tonygists App Store - Discover. Download. Experience.";
  let imageType = "image/png";
  let canonicalUrl = `${cleanBaseUrl}${reqPath === "/" ? "/" : reqPath}`;
  let statusCode = 200;
  let isAppPage = false;
  let foundApp = false;
  let appIdentifier = "";

  const jsonLdSchemas: any[] = [
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      "name": siteName,
      "url": `${cleanBaseUrl}/`,
      "description": description,
      "potentialAction": {
        "@type": "SearchAction",
        "target": `${cleanBaseUrl}/search?q={search_term_string}`,
        "query-input": "required name=search_term_string",
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      "name": "Tonygists Media and Tech Hub",
      "url": `${cleanBaseUrl}/`,
      "sameAs": ["https://www.tonygists.name.ng"],
      "email": "tonygists@gmail.com",
      "telephone": "+234 705 801 6223",
      "logo": `${cleanBaseUrl}/android-chrome-512x512.png`,
    },
  ];

  const extracted = extractTargetAppIdentifier(reqPath, query);
  const q = String(query.search || query.q || "").trim();

  if (extracted.routePrefix) {
    isAppPage = true;
    appIdentifier = extracted.identifier;
    const app = params.app;

    if (app) {
      foundApp = true;
      const appSlugOrId = String(app.slug || app.id || extracted.identifier).trim();
      title = `${app.name} - Download Android APK | Tonygists App Store`;
      const rawDesc = String(
        app.shortDescription ||
          app.short_description ||
          app.description ||
          app.fullDescription ||
          app.longDescription ||
          `Discover and download ${app.name} on Tonygists App Store.`
      );
      description = rawDesc.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
      if (description.length > 240) {
        description = description.substring(0, 237) + "...";
      }
      keywords = `${app.name}, ${app.category || "Android App"}, ${app.developer || "Tonygists"}, download ${app.name} apk, Tonygists App Store`;

      const resolvedImg = resolveBestAppImage(app, cleanBaseUrl, "preview", params.r2PublicUrl);
      imageUrl = resolvedImg.url;
      imageAlt = resolvedImg.alt || `${app.name} - Tonygists App Store`;
      imageType = resolvedImg.mimeType;

      if (extracted.routePrefix === "query") {
        canonicalUrl = `${cleanBaseUrl}/?app=${encodeURIComponent(appSlugOrId)}`;
      } else {
        canonicalUrl = `${cleanBaseUrl}/${extracted.routePrefix}/${encodeURIComponent(appSlugOrId)}`;
      }

      const appSchema: Record<string, any> = {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        "name": app.name,
        "operatingSystem": "ANDROID",
        "applicationCategory": app.category || "UtilitiesApplication",
        "description": description,
        "image": imageUrl,
        "url": canonicalUrl,
        "datePublished": app.createdAt || app.created_at || "2026-07-30",
        "dateModified": app.updatedAt || app.updated_at || app.lastUpdated || app.last_updated || "2026-07-30",
        "offers": {
          "@type": "Offer",
          "price": app.isFree !== false ? "0.00" : String(app.price || "0.00"),
          "priceCurrency": app.priceCurrency || "USD",
          "availability": "https://schema.org/InStock",
        },
        "softwareVersion": app.version || "1.0.0",
        "author": {
          "@type": "Organization",
          "name": app.developer || "Tonygists",
        },
      };
      if (app.apkSize) {
        appSchema["fileSize"] = app.apkSize;
      }
      if (Number(app.reviewsCount) > 0 && Number(app.averageRating) > 0) {
        appSchema["aggregateRating"] = {
          "@type": "AggregateRating",
          "ratingValue": String(app.averageRating),
          "reviewCount": String(app.reviewsCount),
          "bestRating": "5",
          "worstRating": "1",
        };
      }
      jsonLdSchemas.push(appSchema);

      jsonLdSchemas.push({
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${cleanBaseUrl}/` },
          {
            "@type": "ListItem",
            "position": 2,
            "name": app.category || "Apps",
            "item": `${cleanBaseUrl}/category/${encodeURIComponent(String(app.category || "apps").toLowerCase())}`,
          },
          { "@type": "ListItem", "position": 3, "name": app.name, "item": canonicalUrl },
        ],
      });
    } else {
      title = "App Not Found - Tonygists App Store";
      description = "The requested application could not be found or is no longer available on Tonygists App Store.";
      keywords = "app not found, Tonygists App Store";
      canonicalUrl =
        extracted.routePrefix === "query"
          ? `${cleanBaseUrl}/?app=${encodeURIComponent(extracted.identifier)}`
          : `${cleanBaseUrl}/${extracted.routePrefix}/${encodeURIComponent(extracted.identifier)}`;
    }
  } else if (q) {
    title = `${q} Apps & APK Downloads | Tonygists App Store`;
    description = `Search and download ${q} Android applications on Tonygists App Store.`;
    canonicalUrl = `${cleanBaseUrl}/search?q=${encodeURIComponent(q)}`;
  } else if (reqPath.startsWith("/category/")) {
    const cat = decodeURIComponent(reqPath.replace(/^\/category\//, "").replace(/\/+$/, "")).toUpperCase();
    title = `${cat} Android Apps & APK Downloads | Tonygists App Store`;
    description = `Explore ${cat} Android applications and digital tools on Tonygists App Store.`;
  } else if (reqPath === "/about") {
    title = "About Us | Tonygists App Store";
    description = "Learn about Tonygists App Store by Tonygists Media and Tech Hub — our mission, vision, and core values.";
  } else if (reqPath === "/contact") {
    title = "Contact & Support | Tonygists App Store";
    description = "Get in touch with Tonygists App Store support at tonygists@gmail.com or +234 705 801 6223.";
  } else if (reqPath === "/faq") {
    title = "Frequently Asked Questions | Tonygists App Store";
    description = "Answers to common questions about downloading and installing Android APKs from Tonygists App Store.";
  } else if (reqPath === "/promo-popup") {
    title = "Promotional Popup Builder & Live Preview | Tonygists App Store";
    description = "Customize a responsive promotional popup with Website, Email, or Phone links and export clean HTML & vanilla JavaScript.";
  } else if (
    reqPath === "/policies" ||
    reqPath === "/download-policy" ||
    reqPath === "/submission-policy" ||
    reqPath === "/security-policy" ||
    reqPath === "/refund-policy"
  ) {
    title = "Platform Policies & Safety Standards | Tonygists App Store";
    description = "Read our Download Policy, Application Submission Policy, Security Policy, and Refund Policy.";
  } else if (reqPath === "/sitemap" || reqPath === "/site-directory" || reqPath === "/seo-directory") {
    title = "Site Directory | Tonygists App Store";
    description = "Directory index of Android applications and categories on Tonygists App Store.";
  } else if (reqPath === "/terms") {
    title = "Terms of Service | Tonygists App Store";
    description = "Review the terms of service, distribution rules, and software licenses for Tonygists App Store.";
  } else if (reqPath === "/privacy" || reqPath === "/gdpr" || reqPath === "/gdpr-privacy-policy") {
    title = "Privacy Policy | Tonygists App Store";
    description = "Learn how Tonygists App Store protects your personal information and device privacy.";
  }

  const appStamp = params.app
    ? String(params.app.updatedAt || params.app.updated_at || params.app.lastUpdated || params.app.version || "")
    : "";

  const etag = buildEtag([canonicalUrl, title, description, imageUrl, appStamp]);

  return {
    title,
    description,
    keywords,
    canonicalUrl,
    ogType: "website",
    siteName,
    imageUrl,
    imageAlt,
    imageWidth: "1200",
    imageHeight: "630",
    imageType,
    isAppPage,
    foundApp,
    appIdentifier,
    statusCode,
    etag,
    jsonLdSchemas,
  };
}

function upsertHeadTag(
  html: string,
  matchRegex: RegExp,
  tagHtml: string
): string {
  if (matchRegex.test(html)) {
    return html.replace(matchRegex, tagHtml);
  }
  return html.replace(/<\/head>/i, `    ${tagHtml}\n  </head>`);
}

export function injectSeoIntoHtml(
  rawHtml: string,
  seo: SeoMetadataResult,
  appsList: any[] = [],
  baseUrl: string = "https://appstore.tonygists.name.ng"
): string {
  const cleanBaseUrl = baseUrl.replace(/\/+$/, "").replace(/^http:/i, "https:");
  let html = rawHtml;

  // 1. Title
  html = upsertHeadTag(
    html,
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtml(seo.title)}</title>`
  );

  // 2. Meta description & keywords
  html = upsertHeadTag(
    html,
    /<meta\s+name=["']description["'][^>]*>/i,
    `<meta name="description" content="${escapeHtml(seo.description)}" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+name=["']keywords["'][^>]*>/i,
    `<meta name="keywords" content="${escapeHtml(seo.keywords)}" />`
  );

  // 3. Canonical link & image_src
  html = upsertHeadTag(
    html,
    /<link\s+rel=["']canonical["'][^>]*>/i,
    `<link rel="canonical" href="${escapeHtml(seo.canonicalUrl)}" />`
  );
  html = upsertHeadTag(
    html,
    /<link\s+rel=["']image_src["'][^>]*>/i,
    `<link rel="image_src" href="${escapeHtml(seo.imageUrl)}" />`
  );

  // 4. Open Graph tags (Facebook / WhatsApp / LinkedIn / Telegram)
  html = upsertHeadTag(
    html,
    /<meta\s+property=["']og:type["'][^>]*>/i,
    `<meta property="og:type" content="${escapeHtml(seo.ogType)}" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+property=["']og:site_name["'][^>]*>/i,
    `<meta property="og:site_name" content="${escapeHtml(seo.siteName)}" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+property=["']og:title["'][^>]*>/i,
    `<meta property="og:title" content="${escapeHtml(seo.title)}" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+property=["']og:description["'][^>]*>/i,
    `<meta property="og:description" content="${escapeHtml(seo.description)}" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+property=["']og:url["'][^>]*>/i,
    `<meta property="og:url" content="${escapeHtml(seo.canonicalUrl)}" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+property=["']og:image["'][^>]*>/i,
    `<meta property="og:image" content="${escapeHtml(seo.imageUrl)}" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+property=["']og:image:secure_url["'][^>]*>/i,
    `<meta property="og:image:secure_url" content="${escapeHtml(seo.imageUrl)}" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+property=["']og:image:width["'][^>]*>/i,
    `<meta property="og:image:width" content="${escapeHtml(seo.imageWidth)}" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+property=["']og:image:height["'][^>]*>/i,
    `<meta property="og:image:height" content="${escapeHtml(seo.imageHeight)}" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+property=["']og:image:alt["'][^>]*>/i,
    `<meta property="og:image:alt" content="${escapeHtml(seo.imageAlt)}" />`
  );
  if (seo.imageType) {
    html = upsertHeadTag(
      html,
      /<meta\s+property=["']og:image:type["'][^>]*>/i,
      `<meta property="og:image:type" content="${escapeHtml(seo.imageType)}" />`
    );
  } else {
    html = html.replace(/<meta\s+property=["']og:image:type["'][^>]*>\s*/gi, "");
  }

  // 5. Twitter Card tags (use name="twitter:*" and remove any conflicting property="twitter:*")
  html = html.replace(/<meta\s+property=["']twitter:[^"']+["'][^>]*>\s*/gi, "");
  html = upsertHeadTag(
    html,
    /<meta\s+name=["']twitter:card["'][^>]*>/i,
    `<meta name="twitter:card" content="summary_large_image" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+name=["']twitter:title["'][^>]*>/i,
    `<meta name="twitter:title" content="${escapeHtml(seo.title)}" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+name=["']twitter:description["'][^>]*>/i,
    `<meta name="twitter:description" content="${escapeHtml(seo.description)}" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+name=["']twitter:image["'][^>]*>/i,
    `<meta name="twitter:image" content="${escapeHtml(seo.imageUrl)}" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+name=["']twitter:image:alt["'][^>]*>/i,
    `<meta name="twitter:image:alt" content="${escapeHtml(seo.imageAlt)}" />`
  );
  html = upsertHeadTag(
    html,
    /<meta\s+name=["']twitter:url["'][^>]*>/i,
    `<meta name="twitter:url" content="${escapeHtml(seo.canonicalUrl)}" />`
  );

  // 6. Apple touch icon (keep app-specific when available)
  html = upsertHeadTag(
    html,
    /<link\s+rel=["']apple-touch-icon["'][^>]*>/i,
    `<link rel="apple-touch-icon" href="${escapeHtml(seo.imageUrl)}" />`
  );

  // 7. JSON-LD Schemas (strip prior SEO JSON-LD scripts if re-rendering)
  html = html.replace(/<script\s+type=["']application\/ld\+json["']\s+data-seo-ssr=["']true["']>[\s\S]*?<\/script>\s*/gi, "");
  if (seo.jsonLdSchemas && seo.jsonLdSchemas.length > 0) {
    const jsonLdBlocks = seo.jsonLdSchemas
      .map((s) => `    <script type="application/ld+json" data-seo-ssr="true">\n${JSON.stringify(s, null, 2)}\n    </script>`)
      .join("\n");
    html = html.replace(/<\/head>/i, `${jsonLdBlocks}\n  </head>`);
  }

  // 8. Semantic server-rendered fallback block for crawlers (if not already present)
  html = html.replace(/<article\s+id=["']seo-prerender-content["'][\s\S]*?<\/article>\s*/gi, "");
  if (appsList && appsList.length > 0) {
    let prerenderedHtml = `\n<article id="seo-prerender-content" style="position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); border:0;">`;
    prerenderedHtml += `<h1>${escapeHtml(seo.title)}</h1>`;
    prerenderedHtml += `<p>${escapeHtml(seo.description)}</p>`;
    prerenderedHtml += `<section><h2>Verified Android Applications &amp; Direct APK Downloads</h2><ul>`;
    for (const a of appsList.slice(0, 60)) {
      const slug = encodeURIComponent(String(a.slug || a.id || "").trim());
      if (!slug) continue;
      const appUrl = `${cleanBaseUrl}/app/${slug}`;
      const name = escapeHtml(a.name || "Android App");
      const desc = escapeHtml(String(a.shortDescription || a.short_description || a.description || "").replace(/<[^>]*>/g, " ").trim());
      const cat = escapeHtml(a.category || "Utilities");
      prerenderedHtml += `<li><a href="${appUrl}"><strong>${name}</strong></a> (${cat}) - ${desc}</li>`;
    }
    prerenderedHtml += `</ul></section></article>\n`;
    if (/<body[^>]*>/i.test(html)) {
      html = html.replace(/<body([^>]*)>/i, `<body$1>${prerenderedHtml}`);
    }
  }

  return html;
}
