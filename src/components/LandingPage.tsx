/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from "react";
import { toPermanentHttpsUrl } from "../firebase";
import {
  Search,
  Star,
  Download,
  Sparkles,
  Flame,
  Clock,
  ChevronLeft,
  ChevronRight,
  Filter,
  ArrowRight,
  Heart,
  ShieldCheck,
  Zap,
  Layers,
  Award,
  CheckCircle2,
  HelpCircle,
  Compass,
} from "lucide-react";
import { AppDetails, AppCategory, UserProfile, normalizeStoreCategory } from "../types";
import AppIcon from "./AppIcon";
import { useDownload } from "../context/DownloadContext";
import { safeTrim } from "../lib/safeTrim";
import StoreHomepageCountdown from "./StoreHomepageCountdown";
import GreetingClockCard from "./GreetingClockCard";
import { STORE_FAQ_ITEMS } from "./PublicInfoPages";
import { useTranslation } from "react-i18next";

interface LandingPageProps {
  apps: AppDetails[];
  userProfile: UserProfile | null;
  onSelectApp: (appId: string) => void;
  onNavigateToTab: (tab: "wishlist" | "downloads") => void;
  onNavigatePage?: (view: "about" | "contact" | "faq" | "policies" | "terms" | "privacy") => void;
  exchangeRate?: number;
  renderHtmlBlocks?: (placement: string) => React.ReactNode;
  hasCustomHomepageCountdown?: boolean;
}

function parseAppDateMs(rawDate: unknown): number {
  if (!rawDate) return 0;
  const parsed = Date.parse(String(rawDate));
  return Number.isFinite(parsed) ? parsed : 0;
}

export default function LandingPage({
  apps,
  userProfile,
  onSelectApp,
  onNavigateToTab,
  onNavigatePage,
  renderHtmlBlocks,
  hasCustomHomepageCountdown = false,
}: LandingPageProps) {
  const { t } = useTranslation();
  const { downloadApkDirectly } = useDownload();
  const [downloadingAppId, setDownloadingAppId] = useState<string | null>(null);

  const getAppDownloads = (app: AppDetails) => {
    return Number(app.downloadsCount || 0);
  };

  const [searchQuery, setSearchQuery] = useState(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      return params.get("search") || params.get("q") || "";
    }
    return "";
  });
  const [selectedCategory, setSelectedCategory] = useState<AppCategory | "All">("All");
  const [currentPage, setCurrentPage] = useState(1);

  React.useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedCategory]);

  const handleSearchChange = (q: string) => {
    setSearchQuery(q);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (q) {
        url.searchParams.set("search", q);
      } else {
        url.searchParams.delete("search");
        url.searchParams.delete("q");
      }
      window.history.replaceState({}, "", url.toString());
    }
  };

  // Compute populated categories dynamically so empty categories never appear
  const populatedCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const app of apps) {
      const normalized = normalizeStoreCategory(app.category);
      counts.set(normalized, (counts.get(normalized) || 0) + 1);
    }
    const orderedOfficial = Object.values(AppCategory).filter((cat) => (counts.get(cat) || 0) > 0);
    const extras = Array.from(counts.keys()).filter(
      (cat) => !(Object.values(AppCategory) as string[]).includes(cat) && (counts.get(cat) || 0) > 0
    );
    return [...orderedOfficial, ...extras].map((cat) => ({
      name: cat,
      count: counts.get(cat) || 0,
    }));
  }, [apps]);

  // Search and Category filters across name, category, keywords/tags, developer, description
  const filteredApps = useMemo(() => {
    const q = safeTrim(searchQuery).toLowerCase();
    const words = q ? q.split(/\s+/).filter(Boolean) : [];

    return apps.filter((app) => {
      let matchesSearch = true;
      if (words.length > 0) {
        matchesSearch = words.every((word) => {
          const normalizedCat = normalizeStoreCategory(app.category).toLowerCase();
          return (
            (app.name && safeTrim(app.name).toLowerCase().includes(word)) ||
            (app.developer && safeTrim(app.developer).toLowerCase().includes(word)) ||
            (app.category && safeTrim(app.category).toLowerCase().includes(word)) ||
            normalizedCat.includes(word) ||
            (app.packageName && safeTrim(app.packageName).toLowerCase().includes(word)) ||
            (app.shortDescription && safeTrim(app.shortDescription).toLowerCase().includes(word)) ||
            (app.description && safeTrim(app.description).toLowerCase().includes(word)) ||
            (app.id && safeTrim(app.id).toLowerCase().includes(word)) ||
            (app.slug && safeTrim(app.slug).toLowerCase().includes(word)) ||
            (app.keyFeatures && app.keyFeatures.some((f) => typeof f === "string" && f.toLowerCase().includes(word))) ||
            ((app as any).tags &&
              Array.isArray((app as any).tags) &&
              (app as any).tags.some((tag: any) => typeof tag === "string" && tag.toLowerCase().includes(word))) ||
            (app.changelog && safeTrim(app.changelog).toLowerCase().includes(word))
          );
        });
      }

      const normalizedAppCat = normalizeStoreCategory(app.category);
      const matchesCategory =
        selectedCategory === "All" ||
        normalizedAppCat === selectedCategory ||
        app.category === selectedCategory;

      return matchesSearch && matchesCategory;
    });
  }, [apps, searchQuery, selectedCategory]);

  // Pagination calculations (9 apps per page)
  const APPS_PER_PAGE = 9;
  const totalPages = Math.max(1, Math.ceil(filteredApps.length / APPS_PER_PAGE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedApps = filteredApps.slice((safePage - 1) * APPS_PER_PAGE, safePage * APPS_PER_PAGE);

  // Featured App (prioritize isFeatured, fallback to newest)
  const featuredApps = useMemo(() => {
    return [...apps]
      .sort((a, b) => {
        if (a.isFeatured && !b.isFeatured) return -1;
        if (!a.isFeatured && b.isFeatured) return 1;
        return parseAppDateMs(b.updatedAt || b.lastUpdated || b.createdAt) - parseAppDateMs(a.updatedAt || a.lastUpdated || a.createdAt);
      });
  }, [apps]);
  const featuredApp = featuredApps[0];

  // Popular Applications (real download counts)
  const topDownloads = useMemo(
    () => [...apps].sort((a, b) => getAppDownloads(b) - getAppDownloads(a)).slice(0, 4),
    [apps]
  );

  // New Releases (real createdAt dates)
  const newReleases = useMemo(
    () => [...apps].sort((a, b) => parseAppDateMs(b.createdAt) - parseAppDateMs(a.createdAt)).slice(0, 4),
    [apps]
  );

  // Recently Updated (real updatedAt / lastUpdated dates)
  const recentlyUpdated = useMemo(
    () =>
      [...apps]
        .sort(
          (a, b) =>
            parseAppDateMs(b.updatedAt || b.lastUpdated || b.createdAt) -
            parseAppDateMs(a.updatedAt || a.lastUpdated || a.createdAt)
        )
        .slice(0, 4),
    [apps]
  );

  // Tonygists Exclusive Applications (real Tonygists developer/brand entries)
  const tonygistsExclusives = useMemo(
    () =>
      apps
        .filter((a) => {
          const dev = String(a.developer || "").toLowerCase();
          const slugOrId = String(a.slug || a.id || "").toLowerCase();
          return dev.includes("tonygists") || slugOrId.startsWith("tg-") || slugOrId.startsWith("tonygists-");
        })
        .slice(0, 4),
    [apps]
  );

  // Recommended Applications (top-curated non-hero selection)
  const recommendedApps = useMemo(() => {
    const pool = apps.filter((a) => !featuredApp || a.id !== featuredApp.id);
    return pool
      .sort((a, b) => {
        const featScore = (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0);
        if (featScore !== 0) return featScore;
        return getAppDownloads(b) - getAppDownloads(a);
      })
      .slice(0, 4);
  }, [apps, featuredApp]);

  const scrollToCatalog = () => {
    document.getElementById("catalog-listing-section")?.scrollIntoView({ behavior: "smooth" });
  };

  const getAppHref = (app: AppDetails) => `/app/${encodeURIComponent(String(app.slug || app.id))}`;
  const handleAppLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, appId: string) => {
    if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      onSelectApp(appId);
    }
  };

  const topDashboardAds = renderHtmlBlocks?.("top_of_dashboard");
  const belowWelcomeAds = renderHtmlBlocks?.("below_welcome");
  const betweenListingsAds = renderHtmlBlocks?.("between_listings");
  const sidebarAds = renderHtmlBlocks?.("sidebar");
  const dedicatedAds = renderHtmlBlocks?.("dedicated_section");

  return (
    <div className="space-y-6 sm:space-y-8 animate-fade-in" id="landing-page-root">
      {topDashboardAds}
      {searchQuery === "" && selectedCategory === "All" && (
        <GreetingClockCard userProfile={userProfile} />
      )}
      {belowWelcomeAds}
      {searchQuery === "" && selectedCategory === "All" && (
        <StoreHomepageCountdown disabled={hasCustomHomepageCountdown} />
      )}

      {/* Brand Hero + Featured App Spotlight */}
      {searchQuery === "" && selectedCategory === "All" && (
        <section
          className="relative bg-gradient-to-br from-[#170c33] via-[#3b1578] to-[#1e1044] rounded-3xl overflow-hidden shadow-xl border border-violet-700/40"
          id="hero-showcase"
        >
          {/* Ambient Violet & Gold Accents (kept subtle so text never competes with background imagery) */}
          <div className="absolute -top-24 -left-16 h-72 w-72 bg-violet-500/20 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 right-1/4 h-72 w-72 bg-amber-400/15 rounded-full blur-3xl pointer-events-none" />

          <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-8 p-6 sm:p-10 items-center">
            {/* Left: Official Storefront Identity & Value Proposition */}
            <div className="lg:col-span-7 space-y-5 text-white">
              <div className="inline-flex items-center gap-2 px-3 py-1 bg-white/10 text-amber-300 border border-amber-300/30 rounded-full text-[11px] font-black uppercase tracking-widest">
                <Sparkles className="h-3.5 w-3.5" />
                {t("Tonygists App Store", "Tonygists App Store")} • Discover. Download. Experience.
              </div>

              <div className="space-y-3">
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight leading-[1.08]" id="hero-title">
                  {t("Discover Your Next Favourite App.", "Discover Your Next Favourite App.")}
                </h1>
                <p className="text-sm sm:text-base text-violet-100/90 leading-relaxed max-w-2xl">
                  Tonygists App Store is your destination for useful, reliable and engaging Android applications — built for productivity, learning, entertainment, communication and everyday digital living.
                </p>
              </div>

              <div className="flex flex-wrap gap-3 pt-1">
                <button
                  type="button"
                  onClick={scrollToCatalog}
                  className="px-6 py-3 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black rounded-xl text-xs sm:text-sm transition-all shadow-lg shadow-amber-500/20 flex items-center gap-2 cursor-pointer"
                  id="hero-explore-apps-btn"
                >
                  <Zap className="h-4 w-4" />
                  {t("Explore Applications", "Explore Applications")}
                </button>
                {onNavigatePage && (
                  <button
                    type="button"
                    onClick={() => onNavigatePage("about")}
                    className="px-5 py-3 bg-white/10 hover:bg-white/20 text-white border border-white/20 font-bold rounded-xl text-xs sm:text-sm transition-all flex items-center gap-2 cursor-pointer"
                    id="hero-about-btn"
                  >
                    {t("About Tonygists Store", "About Tonygists Store")}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Right: Featured Application Spotlight Card (crisp, non-bleeding card) */}
            {featuredApp && (
              <div className="lg:col-span-5" id="hero-image-frame">
                <a
                  href={getAppHref(featuredApp)}
                  onClick={(e) => handleAppLinkClick(e, featuredApp.id)}
                  className="block bg-slate-950/60 backdrop-blur-md rounded-2xl border border-white/15 hover:border-white/35 p-5 space-y-4 shadow-2xl transition-colors cursor-pointer no-underline"
                  id="hero-featured-app-card"
                >
                  <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-amber-300">
                    <span>{t("Featured Android App", "Featured Android App")}</span>
                    <span className="text-violet-200 font-mono">v{featuredApp.version || "1.0.0"}</span>
                  </div>

                  <div className="flex items-center gap-4">
                    <AppIcon app={featuredApp} size="md" className="rounded-2xl shrink-0 border border-white/15" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <h2 className="text-base sm:text-lg font-black text-white truncate">
                        {featuredApp.name}
                      </h2>
                      <p className="text-xs text-violet-200 font-semibold truncate">
                        {featuredApp.developer || "Tonygists"} • {normalizeStoreCategory(featuredApp.category)}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-violet-100/85 line-clamp-2 leading-relaxed">
                    {featuredApp.shortDescription || featuredApp.description}
                  </p>

                  <div className="flex flex-wrap gap-2 text-[11px] font-bold text-violet-100">
                    {Number(featuredApp.reviewsCount || 0) > 0 && (
                      <span className="inline-flex items-center gap-1 bg-white/10 px-2.5 py-1 rounded-lg">
                        <Star className="h-3.5 w-3.5 text-amber-400 fill-amber-400" /> {featuredApp.averageRating}
                      </span>
                    )}
                    {getAppDownloads(featuredApp) > 0 && (
                      <span className="inline-flex items-center gap-1 bg-white/10 px-2.5 py-1 rounded-lg">
                        <Download className="h-3.5 w-3.5 text-amber-300" /> {getAppDownloads(featuredApp).toLocaleString()} {t("downloads", "Downloads")}
                      </span>
                    )}
                    {featuredApp.apkSize && (
                      <span className="inline-flex items-center gap-1 bg-white/10 px-2.5 py-1 rounded-lg">
                        {featuredApp.apkSize}
                      </span>
                    )}
                  </div>

                  <span
                    className="w-full py-2.5 px-4 bg-white text-violet-950 hover:bg-violet-50 font-black rounded-xl text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    id="hero-view-details-btn"
                  >
                    {t("Browse Specifications", "View App Details")}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </a>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Search, Browse Categories & Main Catalog + Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start" id="toolbar-grid">
        <div className="col-span-1 lg:col-span-3 space-y-8">
          {/* Search bar & Dynamic Category Filters */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-4 shadow-xs" id="filters-panel">
            <div className="relative" id="search-bar-container">
              <Search className="absolute left-4 top-3.5 h-5 w-5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder={t("Search apps by name, category, developer, or keywords...", "Search apps, games, utilities, or keywords...")}
                className="w-full bg-slate-50 dark:bg-slate-800/80 rounded-xl py-3.5 pl-12 pr-4 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-600 border border-slate-200/60 dark:border-slate-700/60 transition-all font-semibold"
                id="main-search-input"
              />
            </div>

            {/* Populated Categories Only */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <span className="flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                  {t("Browse Categories", "Browse Categories")}
                </span>
                <span>{populatedCategories.length} {t("Active Categories", "Active Categories")}</span>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1" id="category-scroller">
                <button
                  onClick={() => setSelectedCategory("All")}
                  className={`px-3.5 py-2 rounded-xl text-xs font-extrabold tracking-tight transition-all shrink-0 cursor-pointer ${
                    selectedCategory === "All"
                      ? "bg-violet-700 text-white shadow-md shadow-violet-600/20"
                      : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-600 dark:text-slate-300"
                  }`}
                  id="cat-tab-all"
                >
                  {t("All Categories")} ({apps.length})
                </button>
                {populatedCategories.map(({ name: cat, count }) => (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-extrabold tracking-tight transition-all shrink-0 cursor-pointer ${
                      selectedCategory === cat
                        ? "bg-violet-700 text-white shadow-md shadow-violet-600/20"
                        : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-600 dark:text-slate-300"
                    }`}
                    id={`cat-tab-${cat.replace(/\s+/g, "-").toLowerCase()}`}
                  >
                    {t(cat, cat)} <span className="opacity-75">({count})</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {betweenListingsAds}

          {/* Application Catalog Grid */}
          <section className="space-y-4" id="catalog-listing-section">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black text-slate-950 dark:text-white flex items-center gap-1.5">
                <Filter className="h-5 w-5 text-violet-600 dark:text-violet-400" />
                {selectedCategory === "All" ? t("Application Catalog", "Application Catalog") : t(selectedCategory, selectedCategory)}
                {searchQuery !== "" && ` ${t("matching", "matching")} "${searchQuery}"`}
              </h2>
              <span className="text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-3 py-1 rounded-full font-bold">
                {filteredApps.length} {t("Apps found")}
              </span>
            </div>

            {filteredApps.length === 0 ? (
              <div className="py-20 text-center space-y-3 bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl" id="no-apps-alert">
                <p className="text-slate-500 dark:text-slate-400 text-sm font-semibold">
                  {apps.length === 0
                    ? t("No apps have been published yet.", "No apps have been published yet.")
                    : t("No applications matching your filter search terms were found.", "No applications matching your filter search terms were found.")}
                </p>
                {apps.length > 0 && (
                  <button
                    onClick={() => {
                      handleSearchChange("");
                      setSelectedCategory("All");
                    }}
                    className="text-xs text-violet-700 dark:text-violet-400 hover:underline font-bold cursor-pointer"
                  >
                    {t("Reset search filters", "Reset search filters")}
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-6" id="catalog-listing-content">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5 animate-fade-in" id="catalog-grid">
                  {paginatedApps.map((app) => {
                    const displayCategory = normalizeStoreCategory(app.category);
                    const hasRealRatings = Number(app.reviewsCount || 0) > 0;
                    return (
                      <article
                        key={app.id}
                        className="group relative bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs hover:shadow-md cursor-pointer transition-all hover:-translate-y-0.5 hover:border-violet-300 dark:hover:border-violet-700 flex flex-col justify-between min-h-[240px] text-left"
                        id={`app-card-${app.id}`}
                      >
                        <a
                          href={getAppHref(app)}
                          onClick={(e) => handleAppLinkClick(e, app.id)}
                          aria-label={app.name}
                          className="block space-y-3 cursor-pointer no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-600 rounded-xl after:content-[''] after:absolute after:inset-0 after:rounded-2xl"
                          id={`app-card-link-${app.id}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <AppIcon app={app} size="md" className="rounded-2xl shrink-0" />
                            <div className="flex items-center gap-1.5 flex-wrap justify-end">
                              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                v{app.version || "1.0.0"}
                              </span>
                              <span className="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400">
                                {app.isFree !== false ? t("Free", "Free") : `$${app.price}`}
                              </span>
                            </div>
                          </div>

                          <div className="space-y-1">
                            <h3 className="text-sm font-black text-slate-900 dark:text-white group-hover:text-violet-700 dark:group-hover:text-violet-400 transition-colors line-clamp-1" id={`app-card-title-${app.id}`}>
                              {app.name}
                            </h3>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1 flex-wrap">
                              <span>{app.developer || "Tonygists"}</span>
                              {app.verifiedDeveloper && (
                                <ShieldCheck className="h-3 w-3 text-violet-600 dark:text-violet-400" title={t("Publisher Profile Verified", "Publisher Profile Verified")} />
                              )}
                              <span>•</span>
                              <span className="text-violet-700 dark:text-violet-400">{displayCategory}</span>
                            </p>
                            <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 mt-1 leading-relaxed">
                              {app.shortDescription || app.description}
                            </p>
                          </div>
                        </a>

                        <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3 gap-2">
                          <div className="flex items-center gap-2 text-[11px] font-bold text-slate-500 dark:text-slate-400 pointer-events-none">
                            {hasRealRatings ? (
                              <span className="flex items-center gap-0.5">
                                <Star className="h-3.5 w-3.5 text-amber-400 fill-amber-400" /> {app.averageRating}
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold text-slate-400">
                                {app.apkSize || t("APK", "APK")}
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              try {
                                setDownloadingAppId(app.id);
                                await downloadApkDirectly(app);
                              } finally {
                                setTimeout(() => setDownloadingAppId(null), 1500);
                              }
                            }}
                            className="relative z-10 px-3.5 py-1.5 bg-violet-700 hover:bg-violet-800 active:scale-95 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
                            id={`card-install-apk-${app.id}`}
                          >
                            <Download className={`h-3.5 w-3.5 ${downloadingAppId === app.id ? "animate-bounce" : ""}`} />
                            <span>{downloadingAppId === app.id ? t("Downloading...", "Downloading...") : t("Download APK", "Download APK")}</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>

                {/* Pagination */}
                {filteredApps.length > 0 && (
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-6 border-t border-slate-100 dark:border-slate-800" id="catalog-pagination">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {t("Showing")} <span className="font-bold text-slate-900 dark:text-white">{(safePage - 1) * APPS_PER_PAGE + 1}</span> -{" "}
                      <span className="font-bold text-slate-900 dark:text-white">{Math.min(safePage * APPS_PER_PAGE, filteredApps.length)}</span> {t("of")}{" "}
                      <span className="font-bold text-slate-900 dark:text-white">{filteredApps.length}</span> {t("apps (Page")} {safePage} {t("of")} {totalPages})
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap justify-center">
                      <button
                        onClick={() => {
                          if (safePage > 1) {
                            setCurrentPage(safePage - 1);
                            scrollToCatalog();
                          }
                        }}
                        disabled={safePage === 1}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
                        id="prev-page-btn"
                      >
                        <ChevronLeft className="h-4 w-4" />
                        {t("Previous")}
                      </button>

                      <div className="flex items-center gap-1">
                        {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                          <button
                            key={pageNum}
                            onClick={() => {
                              setCurrentPage(pageNum);
                              scrollToCatalog();
                            }}
                            className={`h-8 w-8 rounded-xl text-xs font-black transition-all cursor-pointer ${
                              pageNum === safePage
                                ? "bg-violet-700 text-white shadow-md shadow-violet-600/20 scale-105"
                                : "border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                            }`}
                            id={`page-btn-${pageNum}`}
                          >
                            {pageNum}
                          </button>
                        ))}
                      </div>

                      <button
                        onClick={() => {
                          if (safePage < totalPages) {
                            setCurrentPage(safePage + 1);
                            scrollToCatalog();
                          }
                        }}
                        disabled={safePage === totalPages}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
                        id="next-page-btn"
                      >
                        {t("Next Page")}
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Recently Updated, Recommended & Tonygists Exclusive Applications (shown on unfiltered view) */}
          {searchQuery === "" && selectedCategory === "All" && apps.length > 0 && (
            <div className="space-y-8 pt-2">
              {/* Tonygists Exclusive Applications */}
              {tonygistsExclusives.length > 0 && (
                <section className="space-y-3" id="tonygists-exclusives-section">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                      <Award className="h-5 w-5 text-amber-500" />
                      {t("Tonygists Exclusive Applications", "Tonygists Exclusive Applications")}
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {tonygistsExclusives.map((app) => (
                      <a
                        key={`exc-${app.id}`}
                        href={getAppHref(app)}
                        onClick={(e) => handleAppLinkClick(e, app.id)}
                        className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-violet-200/70 dark:border-violet-900/50 hover:border-violet-500 transition-all flex items-center gap-3.5 cursor-pointer shadow-xs no-underline"
                        id={`exclusive-app-card-${app.id}`}
                      >
                        <AppIcon app={app} size="sm" className="rounded-xl shrink-0" />
                        <div className="min-w-0 flex-1">
                          <h3 className="text-xs font-black text-slate-900 dark:text-white truncate">{app.name}</h3>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">{app.shortDescription || app.description}</p>
                          <span className="text-[10px] font-bold text-violet-700 dark:text-violet-400">{normalizeStoreCategory(app.category)}</span>
                        </div>
                        <ArrowRight className="h-4 w-4 text-slate-400 shrink-0" />
                      </a>
                    ))}
                  </div>
                </section>
              )}

              {/* Recommended Applications */}
              {recommendedApps.length > 0 && (
                <section className="space-y-3" id="recommended-apps-section">
                  <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <Sparkles className="h-5 w-5 text-violet-600 dark:text-violet-400" />
                    {t("Recommended Applications", "Recommended Applications")}
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {recommendedApps.map((app) => (
                      <a
                        key={`rec-${app.id}`}
                        href={getAppHref(app)}
                        onClick={(e) => handleAppLinkClick(e, app.id)}
                        className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 hover:border-violet-400 transition-all flex items-center gap-3.5 cursor-pointer shadow-xs no-underline"
                        id={`recommended-app-card-${app.id}`}
                      >
                        <AppIcon app={app} size="sm" className="rounded-xl shrink-0" />
                        <div className="min-w-0 flex-1">
                          <h3 className="text-xs font-black text-slate-900 dark:text-white truncate">{app.name}</h3>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">{app.shortDescription || app.description}</p>
                          <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                            v{app.version || "1.0.0"} {app.apkSize ? `• ${app.apkSize}` : ""}
                          </span>
                        </div>
                        <ArrowRight className="h-4 w-4 text-slate-400 shrink-0" />
                      </a>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>

        {/* Sidebar Column */}
        <aside className="col-span-1 space-y-6" id="landing-sidebar">
          {sidebarAds}

          {/* Activity Center */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-4" id="sidebar-quick-navigation">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-400">{t("Your Activity Center")}</h3>
            <div className="flex flex-col gap-1 text-xs font-bold" id="quick-links">
              <button
                onClick={() => onNavigateToTab("wishlist")}
                className="flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 transition-all text-left cursor-pointer"
                id="link-wishlist"
              >
                <span className="flex items-center gap-2">
                  <Heart className="h-4 w-4 text-rose-500" />
                  {t("Your Wishlist")}
                </span>
                <span className="bg-slate-100 dark:bg-slate-800 text-slate-500 px-2 py-0.5 rounded-full text-[10px]">
                  {userProfile?.wishlist?.length || 0}
                </span>
              </button>

              <button
                onClick={() => onNavigateToTab("downloads")}
                className="flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 transition-all text-left cursor-pointer"
                id="link-downloads"
              >
                <span className="flex items-center gap-2">
                  <Download className="h-4 w-4 text-violet-600 dark:text-violet-400" />
                  {t("Download History")}
                </span>
                <span className="bg-slate-100 dark:bg-slate-800 text-slate-500 px-2 py-0.5 rounded-full text-[10px]">
                  {userProfile?.downloads?.length || 0}
                </span>
              </button>
            </div>
          </div>

          {/* Popular Applications */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-4" id="sidebar-top-downloads">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Flame className="h-4 w-4 text-amber-500" />
              {t("Popular Applications", "Popular Applications")}
            </h3>

            <div className="space-y-3" id="downloads-mini-list">
              {topDownloads.map((app) => (
                <a
                  key={app.id}
                  href={`/app/${app.slug || app.id}`}
                  onClick={(e) => {
                    if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      onSelectApp(app.id);
                    }
                  }}
                  className="flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 p-2 rounded-xl cursor-pointer transition-colors text-left"
                  id={`top-download-item-${app.id}`}
                >
                  <AppIcon app={app} size="sm" className="rounded-xl shrink-0" />
                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-bold text-slate-950 dark:text-white truncate">{app.name}</h4>
                    <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-0.5">
                      {Number(app.reviewsCount || 0) > 0 && (
                        <span className="flex items-center gap-0.5 text-amber-500 font-bold">
                          <Star className="h-3 w-3 fill-current" /> {app.averageRating}
                        </span>
                      )}
                      <span>{getAppDownloads(app).toLocaleString()} {t("dl")}</span>
                    </div>
                  </div>
                </a>
              ))}
            </div>
          </div>

          {/* New Releases */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-4" id="sidebar-new-releases">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-violet-600 dark:text-violet-400" />
              {t("New Releases")}
            </h3>

            <div className="space-y-3" id="new-releases-mini-list">
              {newReleases.map((app) => (
                <a
                  key={app.id}
                  href={`/app/${app.slug || app.id}`}
                  onClick={(e) => {
                    if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      onSelectApp(app.id);
                    }
                  }}
                  className="flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 p-2 rounded-xl cursor-pointer transition-colors text-left"
                  id={`new-release-item-${app.id}`}
                >
                  <AppIcon app={app} size="sm" className="rounded-xl shrink-0" />
                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-bold text-slate-950 dark:text-white truncate">{app.name}</h4>
                    <span className="text-[10px] text-violet-700 dark:text-violet-400 font-bold block mt-0.5 truncate">
                      {normalizeStoreCategory(app.category)}
                    </span>
                  </div>
                </a>
              ))}
            </div>
          </div>

          {/* Recently Updated */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-4" id="sidebar-recently-updated">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              {t("Recently Updated", "Recently Updated")}
            </h3>

            <div className="space-y-3" id="recently-updated-mini-list">
              {recentlyUpdated.map((app) => (
                <a
                  key={`upd-${app.id}`}
                  href={`/app/${app.slug || app.id}`}
                  onClick={(e) => {
                    if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      onSelectApp(app.id);
                    }
                  }}
                  className="flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 p-2 rounded-xl cursor-pointer transition-colors text-left"
                  id={`recently-updated-item-${app.id}`}
                >
                  <AppIcon app={app} size="sm" className="rounded-xl shrink-0" />
                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-bold text-slate-950 dark:text-white truncate">{app.name}</h4>
                    <span className="text-[10px] text-slate-400 font-semibold block mt-0.5">
                      v{app.version || "1.0.0"} {app.lastUpdated ? `• ${app.lastUpdated}` : ""}
                    </span>
                  </div>
                </a>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {/* Why Choose Tonygists App Store? + FAQ Preview + About Summary */}
      {searchQuery === "" && selectedCategory === "All" && (
        <div className="space-y-8 pt-4 border-t border-slate-200/70 dark:border-slate-800">
          {/* Why Choose */}
          <section className="space-y-4" id="why-choose-section">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <span className="text-[11px] font-black uppercase tracking-widest text-violet-700 dark:text-violet-400">
                  Tonygists Media and Tech Hub
                </span>
                <h2 className="text-xl sm:text-2xl font-black text-slate-950 dark:text-white">
                  Why Choose Tonygists App Store?
                </h2>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  title: "Curated Android Catalog",
                  desc: "Discover organized software across productivity, education, entertainment, utilities, and games.",
                },
                {
                  title: "Clear Release Details",
                  desc: "Check real version numbers, APK file sizes, release history, Android compatibility, and developer contacts upfront.",
                },
                {
                  title: "Direct APK Access",
                  desc: "Download Android packages directly with clear progress states and transparent Android install guidance.",
                },
                {
                  title: "Honest Safety Controls",
                  desc: "View available SHA-256 file checksums, declared permissions, and community reporting on every listing.",
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-2 shadow-xs"
                >
                  <CheckCircle2 className="h-5 w-5 text-violet-700 dark:text-violet-400" />
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">{item.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{item.desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* FAQ & About Strip */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6" id="homepage-info-strip">
            {/* Compact FAQ Preview */}
            <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-black text-slate-950 dark:text-white flex items-center gap-2">
                  <HelpCircle className="h-5 w-5 text-violet-700 dark:text-violet-400" />
                  Frequently Asked Questions
                </h2>
                {onNavigatePage && (
                  <button
                    type="button"
                    onClick={() => onNavigatePage("faq")}
                    className="text-xs font-bold text-violet-700 dark:text-violet-400 hover:underline cursor-pointer"
                  >
                    View All FAQ
                  </button>
                )}
              </div>
              <div className="space-y-3">
                {STORE_FAQ_ITEMS.slice(0, 3).map((faq, idx) => (
                  <div key={idx} className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 space-y-1">
                    <h3 className="text-xs font-black text-slate-900 dark:text-white">{faq.q}</h3>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">{faq.a}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Compact About Summary */}
            <div className="bg-gradient-to-br from-[#1e103c] via-[#4c1d95] to-[#2e1065] text-white p-6 sm:p-8 rounded-3xl border border-violet-700/40 flex flex-col justify-between space-y-5 shadow-lg">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 text-amber-300 text-[11px] font-black uppercase tracking-widest">
                  <Compass className="h-4 w-4" /> About Tonygists App Store
                </div>
                <h2 className="text-xl sm:text-2xl font-black leading-snug">
                  Your Apps. Your Digital World. One Marketplace.
                </h2>
                <p className="text-xs sm:text-sm text-violet-100 leading-relaxed">
                  Built by <strong>Tonygists Media and Tech Hub</strong>, Tonygists App Store delivers accessible Android software discovery with transparent metadata, direct APK downloads, and responsive user support.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                {onNavigatePage && (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigatePage("about")}
                      className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black transition-colors cursor-pointer"
                    >
                      Read Our Story &amp; Values
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigatePage("policies")}
                      className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-bold transition-colors cursor-pointer"
                    >
                      Download &amp; Security Policies
                    </button>
                  </>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {dedicatedAds && (
        <section
          aria-label="Sponsored Highlights"
          className="bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-4 sm:p-6 space-y-3 shadow-xs"
          id="dedicated-ads-section"
        >
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest text-slate-400">
            <span>Sponsored Placements</span>
            <span>Partner Content</span>
          </div>
          {dedicatedAds}
        </section>
      )}
    </div>
  );
}
