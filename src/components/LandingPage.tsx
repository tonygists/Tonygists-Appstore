/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import { toPermanentHttpsUrl } from "../firebase";
import { 
  Search, 
  Star, 
  Download, 
  Sparkles, 
  Flame, 
  Clock, 
  CheckCircle, 
  ChevronLeft,
  ChevronRight,
  Filter, 
  ArrowRight,
  TrendingUp,
  Heart,
  History,
  ShieldCheck,
  Zap
} from "lucide-react";
import { AppDetails, AppCategory, UserProfile } from "../types";
import { motion } from "motion/react";
import AppIcon from "./AppIcon";

import { useDownload } from "../context/DownloadContext";
import { safeTrim } from "../lib/safeTrim";
import StoreHomepageCountdown from "./StoreHomepageCountdown";

interface LandingPageProps {
  apps: AppDetails[];
  userProfile: UserProfile | null;
  onSelectApp: (appId: string) => void;
  onNavigateToTab: (tab: "wishlist" | "downloads") => void;
  exchangeRate?: number;
  renderHtmlBlocks?: (placement: string) => React.ReactNode;
  hasCustomHomepageCountdown?: boolean;
}

import { useTranslation } from 'react-i18next';

export default function LandingPage({ apps, userProfile, onSelectApp, onNavigateToTab, renderHtmlBlocks, hasCustomHomepageCountdown = false }: LandingPageProps) {
  const { t } = useTranslation();
  const { downloadApkDirectly } = useDownload();
  const [downloadingAppId, setDownloadingAppId] = useState<string | null>(null);

  const getAppDownloads = (app: AppDetails) => {
    return app.downloadsCount || 0;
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

  // Reset page when filter or search changes
  React.useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedCategory]);

  // Keep URL in sync when search query changes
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

  // Search and Category filters with robust keyword matching
  const filteredApps = apps.filter((app) => {
    const q = safeTrim(searchQuery).toLowerCase();
    
    let matchesSearch = true;
    if (q) {
      const words = q.split(/\s+/).filter(Boolean);
      matchesSearch = words.every((word) => {
        return (
          (app.name && safeTrim(app.name).toLowerCase().includes(word)) ||
          (app.developer && safeTrim(app.developer).toLowerCase().includes(word)) ||
          (app.category && safeTrim(app.category).toLowerCase().includes(word)) ||
          (app.packageName && safeTrim(app.packageName).toLowerCase().includes(word)) ||
          (app.shortDescription && safeTrim(app.shortDescription).toLowerCase().includes(word)) ||
          (app.description && safeTrim(app.description).toLowerCase().includes(word)) ||
          (app.id && safeTrim(app.id).toLowerCase().includes(word)) ||
          (app.slug && safeTrim(app.slug).toLowerCase().includes(word)) ||
          (app.keyFeatures && app.keyFeatures.some(f => typeof f === "string" && f.toLowerCase().includes(word))) ||
          ((app as any).tags && Array.isArray((app as any).tags) && (app as any).tags.some((t: any) => typeof t === "string" && t.toLowerCase().includes(word))) ||
          (app.changelog && safeTrim(app.changelog).toLowerCase().includes(word))
        );
      });
    }
    
    const matchesCategory = selectedCategory === "All" || app.category === selectedCategory;
    
    return matchesSearch && matchesCategory;
  });

  // Pagination calculations (9 apps per page)
  const APPS_PER_PAGE = 9;
  const totalPages = Math.max(1, Math.ceil(filteredApps.length / APPS_PER_PAGE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedApps = filteredApps.slice((safePage - 1) * APPS_PER_PAGE, safePage * APPS_PER_PAGE);

  // Featured Apps (prioritize isFeatured, fallback to newest app)
  const featuredApp = [...apps].sort((a, b) => {
    if (a.isFeatured && !b.isFeatured) return -1;
    if (!a.isFeatured && b.isFeatured) return 1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  })[0] || apps[0];

  // Top Downloads
  const topDownloads = [...apps].sort((a, b) => b.downloadsCount - a.downloadsCount).slice(0, 4);

  // New Releases
  const newReleases = [...apps].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 4);

  // Recently Updated
  const recentlyUpdated = [...apps].slice(0, 3); // Seed apps already mock recent dates

  return (
    <div className="space-y-10 animate-fade-in" id="landing-page-root">
      {renderHtmlBlocks?.("homepage")}
      {searchQuery === "" && selectedCategory === "All" && (
        <StoreHomepageCountdown disabled={hasCustomHomepageCountdown} />
      )}
      {/* Featured Banner Hero - Beautiful design showcasing the Tonygists branding */}
      {featuredApp && searchQuery === "" && selectedCategory === "All" && (
        <div className="relative bg-gradient-to-r from-indigo-900 via-indigo-950 to-purple-950 rounded-3xl overflow-hidden shadow-xl" id="hero-showcase">
          <div className="absolute inset-0 opacity-40 mix-blend-overlay">
            {(featuredApp.promoBanner || featuredApp.featureGraphic) && (
              <img 
                src={toPermanentHttpsUrl(featuredApp.promoBanner || featuredApp.featureGraphic)} 
                alt="Promo background" 
                className="h-full w-full object-cover filter blur-[2px]" 
                onError={(e) => {
                  const target = e.currentTarget;
                  const fallback1 = featuredApp.featureGraphic ? toPermanentHttpsUrl(featuredApp.featureGraphic) : "";
                  const fallback2 = featuredApp.screenshots?.[0] ? toPermanentHttpsUrl(featuredApp.screenshots[0]) : "";
                  if (fallback1 && target.src !== fallback1) {
                    target.src = fallback1;
                  } else if (fallback2 && target.src !== fallback2) {
                    target.src = fallback2;
                  }
                }}
              />
            )}
          </div>
          {/* Decorative gradients */}
          <div className="absolute top-0 right-0 h-64 w-64 bg-indigo-500/20 rounded-full filter blur-3xl animate-pulse" />
          <div className="absolute bottom-0 left-1/3 h-64 w-64 bg-purple-500/15 rounded-full filter blur-3xl" />

          <div className="relative grid grid-cols-1 md:grid-cols-2 gap-8 p-6 sm:p-10 items-center">
            <div className="space-y-6 text-center md:text-left text-white">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 rounded-full text-xs font-black uppercase tracking-widest animate-bounce">
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                {t("Featured Android App", "Featured Android App")}
              </span>
              
              <div className="space-y-2">
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight leading-none" id="hero-title">
                  {featuredApp.name}
                </h1>
                <p className="text-sm text-indigo-200 font-semibold max-w-md mx-auto md:mx-0">
                  {featuredApp.shortDescription}
                </p>
              </div>

              <div className="flex flex-wrap gap-4 justify-center md:justify-start text-xs font-bold text-indigo-200">
                <span className="flex items-center gap-1 bg-white/5 px-2.5 py-1 rounded-lg">
                  <Star className="h-4 w-4 text-amber-400 fill-amber-400" /> {featuredApp.averageRating}
                </span>
                <span className="flex items-center gap-1 bg-white/5 px-2.5 py-1 rounded-lg">
                  <Download className="h-4 w-4" /> {getAppDownloads(featuredApp).toLocaleString()}+ {t("downloads", "Downloads")}
                </span>
                <span className="flex items-center gap-1 bg-white/5 px-2.5 py-1 rounded-lg">
                  {featuredApp.apkSize}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 justify-center md:justify-start">
                <button
                  onClick={() => onSelectApp(featuredApp.id)}
                  className="px-6 py-3 bg-white text-indigo-950 hover:bg-slate-50 font-bold rounded-xl text-sm transition-all transform hover:scale-105 active:scale-95 shadow-md flex items-center justify-center gap-1.5"
                  id="hero-view-details-btn"
                >
                  <Zap className="h-4 w-4 text-indigo-600 fill-indigo-100" /> {t("Browse Specifications", "Browse Specifications")}
                </button>
              </div>
            </div>

            {/* Banner Right Image mockup */}
            <div className="hidden md:flex justify-center" id="hero-image-frame">
              <div className="relative group p-4 bg-white/5 rounded-3xl border border-white/10 shadow-2xl overflow-hidden max-w-sm">
                {(featuredApp.screenshots[0] || featuredApp.icon || featuredApp.featureGraphic) && (
                  <img 
                    src={toPermanentHttpsUrl(featuredApp.screenshots[0] || featuredApp.icon || featuredApp.featureGraphic)} 
                    alt="App mockup" 
                    className="rounded-2xl h-64 w-80 object-cover shadow-lg transition-transform duration-500 group-hover:scale-102"
                    onError={(e) => {
                      const target = e.currentTarget;
                      const fallback1 = featuredApp.icon ? toPermanentHttpsUrl(featuredApp.icon) : "";
                      const fallback2 = featuredApp.featureGraphic ? toPermanentHttpsUrl(featuredApp.featureGraphic) : "";
                      if (fallback1 && target.src !== fallback1) {
                        target.src = fallback1;
                      } else if (fallback2 && target.src !== fallback2) {
                        target.src = fallback2;
                      }
                    }}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Toolbar: Search, Filters & Quick Navigation panels */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start" id="toolbar-grid">
        {/* Core items columns */}
        <div className="col-span-1 lg:col-span-3 space-y-8">
          
          {/* Search bar & Category filters */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4" id="filters-panel">
            <div className="relative" id="search-bar-container">
              <Search className="absolute left-4 top-3.5 h-5 w-5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder={t("search")}
                className="w-full bg-slate-50 dark:bg-slate-850 rounded-xl py-3.5 pl-12 pr-4 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 border border-transparent focus:border-transparent transition-all font-semibold"
                id="main-search-input"
              />
            </div>

            {/* Category tabs pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1" id="category-scroller">
              <button
                onClick={() => setSelectedCategory("All")}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold tracking-tight transition-all shrink-0 ${
                  selectedCategory === "All"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/10"
                    : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-600 dark:text-slate-350"
                }`}
                id="cat-tab-all"
              >
                {t("All Categories")}
              </button>
              {Object.values(AppCategory).map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-4 py-2 rounded-xl text-xs font-extrabold tracking-tight transition-all shrink-0 ${
                    selectedCategory === cat
                      ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/10"
                      : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-600 dark:text-slate-350"
                  }`}
                  id={`cat-tab-${cat.replace(/\s+/g, "-").toLowerCase()}`}
                >
                  {t(cat, cat)}
                </button>
              ))}
            </div>
          </div>

          {renderHtmlBlocks?.("between_content")}

          {/* Catalog Listing */}
          <div className="space-y-4" id="catalog-listing-section">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black text-slate-950 dark:text-white flex items-center gap-1.5">
                <Filter className="h-5 w-5 text-indigo-500" />
                {selectedCategory === "All" ? t("Application Catalog", "Application Catalog") : t(selectedCategory, selectedCategory)}
                {searchQuery !== "" && ` ${t("matching", "matching")} "${searchQuery}"`}
              </h2>
              <span className="text-xs bg-slate-100 dark:bg-slate-800 text-slate-500 px-3 py-1 rounded-full font-bold">
                {filteredApps.length} {t("Apps found")}
              </span>
            </div>

            {filteredApps.length === 0 ? (
              <div className="py-20 text-center space-y-3 bg-white dark:bg-slate-900 border border-dashed border-slate-150 dark:border-slate-800 rounded-2xl" id="no-apps-alert">
                <p className="text-slate-400 text-sm font-semibold">
                  {apps.length === 0 ? t("No apps have been published yet.", "No apps have been published yet.") : t("No applications matching your filter search terms were found.", "No applications matching your filter search terms were found.")}
                </p>
                {apps.length > 0 && (
                  <button 
                    onClick={() => { setSearchQuery(""); setSelectedCategory("All"); }}
                    className="text-xs text-indigo-600 hover:underline font-bold"
                  >
                    {t("Reset search filters", "Reset search filters")}
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-6" id="catalog-listing-content">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6 animate-fade-in" id="catalog-grid">
                  {paginatedApps.map((app) => (
                    <div
                      key={app.id}
                      onClick={() => onSelectApp(app.id)}
                      className="group bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-850 shadow-sm hover:shadow-md cursor-pointer transition-all hover:-translate-y-1 hover:border-indigo-200 dark:hover:border-indigo-900 flex flex-col justify-between min-h-[240px] text-left"
                      id={`app-card-${app.id}`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          {/* App icon */}
                          <AppIcon app={app} size="md" className="rounded-2xl shrink-0" />
                          <div className="flex items-center gap-1.5 flex-wrap justify-end">
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              v{app.version || "1.0.0"}
                            </span>
                            <span className="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400">
                              {t("Free", "Free")}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <h4 className="text-xs font-black text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors line-clamp-1" id={`app-card-title-${app.id}`}>
                            {app.name}
                          </h4>
                          <p className="text-[10px] text-slate-400 font-bold flex items-center gap-1">
                            {t("by", "by")} {app.developer}
                            {app.verifiedDeveloper && (
                              <span className="h-1.5 w-1.5 bg-indigo-500 rounded-full" title={t("Verified Developer", "Verified Developer")} />
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-1 leading-relaxed">
                            {app.shortDescription || app.description}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between border-t border-slate-50 dark:border-slate-800 pt-3 gap-2">
                        <span className="flex items-center gap-0.5 text-[10px] font-bold text-slate-500 dark:text-slate-400">
                          <Star className="h-3.5 w-3.5 text-amber-400 fill-amber-400" /> {app.averageRating}
                        </span>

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
                          className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 shrink-0"
                          id={`card-install-apk-${app.id}`}
                        >
                          <Download className={`h-3.5 w-3.5 ${downloadingAppId === app.id ? "animate-bounce" : ""}`} />
                          <span>{downloadingAppId === app.id ? t("Downloading...", "Downloading...") : t("Install APK", "Install APK")}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Pagination Controls at the end of all apps */}
                {filteredApps.length > 0 && (
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-6 border-t border-slate-100 dark:border-slate-800" id="catalog-pagination">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {t("Showing")} <span className="font-bold text-slate-900 dark:text-white">{((safePage - 1) * APPS_PER_PAGE) + 1}</span> - <span className="font-bold text-slate-900 dark:text-white">{Math.min(safePage * APPS_PER_PAGE, filteredApps.length)}</span> {t("of")} <span className="font-bold text-slate-900 dark:text-white">{filteredApps.length}</span> {t("apps (Page")} {safePage} {t("of")} {totalPages})
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => {
                          if (safePage > 1) {
                            setCurrentPage(safePage - 1);
                            document.getElementById("catalog-listing-section")?.scrollIntoView({ behavior: "smooth" });
                          }
                        }}
                        disabled={safePage === 1}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 transition-all shadow-xs"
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
                              document.getElementById("catalog-listing-section")?.scrollIntoView({ behavior: "smooth" });
                            }}
                            className={`h-8 w-8 rounded-xl text-xs font-black transition-all ${
                              pageNum === safePage
                                ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20 scale-105"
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
                            document.getElementById("catalog-listing-section")?.scrollIntoView({ behavior: "smooth" });
                          }
                        }}
                        disabled={safePage === totalPages}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 transition-all shadow-xs"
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
          </div>
        </div>

        {/* Sidebar panels Column (wishlist, downloads summaries) */}
        <div className="col-span-1 space-y-6" id="landing-sidebar">
          {renderHtmlBlocks?.("sidebar")}
          
          {/* Quick Access Sidebar Navigation */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4" id="sidebar-quick-navigation">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-400">{t("Your Activity Center")}</h3>
            
            <div className="flex flex-col gap-1 text-xs font-bold" id="quick-links">
              <button
                onClick={() => onNavigateToTab("wishlist")}
                className="flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-850 text-slate-700 dark:text-slate-300 transition-all text-left"
                id="link-wishlist"
              >
                <span className="flex items-center gap-2">
                  <Heart className="h-4.5 w-4.5 text-rose-500" />
                  {t("Your Wishlist")}
                </span>
                <span className="bg-slate-100 dark:bg-slate-800 text-slate-500 px-2 py-0.5 rounded-full text-[10px]">
                  {userProfile?.wishlist?.length || 0}
                </span>
              </button>

              <button
                onClick={() => onNavigateToTab("downloads")}
                className="flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-850 text-slate-700 dark:text-slate-300 transition-all text-left"
                id="link-downloads"
              >
                <span className="flex items-center gap-2">
                  <Download className="h-4.5 w-4.5 text-blue-500" />
                  {t("Download History")}
                </span>
                <span className="bg-slate-100 dark:bg-slate-800 text-slate-500 px-2 py-0.5 rounded-full text-[10px]">
                  {userProfile?.downloads?.length || 0}
                </span>
              </button>
            </div>
          </div>

          {/* Standard Top Downloads shelf */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4" id="sidebar-top-downloads">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Flame className="h-4 w-4 text-orange-500 fill-orange-100" />
              {t("Popular Downloads")}
            </h3>

            <div className="space-y-4" id="downloads-mini-list">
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
                  className="flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-850/50 p-2 rounded-xl cursor-pointer transition-colors text-left"
                  id={`top-download-item-${app.id}`}
                >
                  <AppIcon app={app} size="sm" className="rounded-xl" />
                  <div className="flex-1">
                    <h5 className="text-xs font-bold text-slate-950 dark:text-white line-clamp-1">{app.name}</h5>
                    <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-0.5">
                      <span className="flex items-center gap-0.5 text-amber-500 font-bold"><Star className="h-3 w-3 fill-current" /> {app.averageRating}</span>
                      <span>{getAppDownloads(app).toLocaleString()} {t("dl")}</span>
                    </div>
                  </div>
                </a>
              ))}
            </div>
          </div>

          {/* New Releases Shelf */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4" id="sidebar-new-releases">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-indigo-500" />
              {t("New Releases")}
            </h3>

            <div className="space-y-4" id="new-releases-mini-list">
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
                  className="flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-850/50 p-2 rounded-xl cursor-pointer transition-colors text-left"
                  id={`new-release-item-${app.id}`}
                >
                  <AppIcon app={app} size="sm" className="rounded-xl" />
                  <div className="flex-1">
                    <h5 className="text-xs font-bold text-slate-950 dark:text-white line-clamp-1">{app.name}</h5>
                    <span className="text-[10px] text-indigo-500 dark:text-indigo-400 font-bold block mt-0.5 uppercase tracking-wide">{t(app.category, app.category)}</span>
                  </div>
                </a>
              ))}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
