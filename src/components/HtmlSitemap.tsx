import React from "react";
import { AppDetails, normalizeStoreCategory } from "../types";
import { Globe, ArrowRight, Layers, FileText, Rss, Download, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import AppIcon from "./AppIcon";

interface HtmlSitemapProps {
  apps: AppDetails[];
  customTitle?: string;
  onSelectApp: (appId: string) => void;
  onSelectCategory?: (category: string) => void;
  onNavigateCategory?: (category: string) => void;
  onNavigate?: (view: any) => void;
  onBack?: () => void;
}

export default function HtmlSitemap({
  apps,
  customTitle,
  onSelectApp,
  onSelectCategory,
  onNavigateCategory,
  onNavigate,
  onBack,
}: HtmlSitemapProps) {
  const { t } = useTranslation();
  const categories = Array.from(new Set(apps.map((a) => normalizeStoreCategory(a.category)))).sort();
  const sortedApps = [...apps].sort((a, b) => a.name.localeCompare(b.name));

  const handleCategoryClick = (cat: string) => {
    if (onSelectCategory) onSelectCategory(cat);
    if (onNavigateCategory) onNavigateCategory(cat);
  };

  const handleNavigateClick = (view: any) => {
    if (onNavigate) onNavigate(view);
    else if (onBack) onBack();
  };

  const popularCategories = [
    { label: "Productivity Applications", query: "productivity" },
    { label: "Education & Learning Tools", query: "education" },
    { label: "Business & Finance Utilities", query: "finance" },
    { label: "Communication & Social Apps", query: "social" },
    { label: "Android Games & Entertainment", query: "games" },
    { label: "Utilities & Digital Tools", query: "utilities" },
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-12 py-6 animate-fade-in" id="html-sitemap-container">
      {/* Header Banner */}
      <div
        className="bg-gradient-to-r from-[#1e103c] via-[#4c1d95] to-[#2e1065] text-white p-8 rounded-3xl shadow-xl space-y-4 border border-violet-800/50"
        id="sitemap-header"
      >
        <div className="flex items-center gap-2 text-amber-300 font-extrabold text-xs uppercase tracking-widest">
          <Globe className="h-4 w-4" /> {t("Index & Site Directory", "Index & Site Directory")}
        </div>
        <h1 className="text-3xl sm:text-4xl font-black tracking-tight" id="sitemap-h1">
          {customTitle || t("Tonygists App Store Directory", "Tonygists App Store Directory")}
        </h1>
        <p className="text-sm text-violet-100 max-w-2xl leading-relaxed font-semibold">
          Complete directory indexing published Android applications, organized marketplace categories, direct APK download pages, and official store policies.
        </p>
      </div>

      {/* Grid Layout of Sitemap Sections */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Main Column: All Applications */}
        <div className="lg:col-span-2 space-y-6" id="sitemap-apps-column">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <h2 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2" id="apps-index-h2">
              <Download className="h-5 w-5 text-violet-600 dark:text-violet-400" />
              {t("Published Android Applications", "Published Android Applications")} ({sortedApps.length})
            </h2>
            <span className="text-xs text-slate-400 font-mono font-bold">Direct APK Catalog</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4" id="sitemap-apps-grid">
            {sortedApps.map((app) => (
              <a
                key={app.id}
                href={`/app/${app.slug || app.id}`}
                onClick={(e) => {
                  if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    onSelectApp(app.id);
                  }
                }}
                className="group p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-violet-500 dark:hover:border-violet-500 shadow-sm hover:shadow-md transition-all flex items-start gap-3.5"
                id={`sitemap-link-app-${app.id}`}
              >
                <AppIcon app={app} size="sm" className="rounded-xl shrink-0" />
                <div className="space-y-1 min-w-0 flex-1">
                  <h3 className="text-xs font-black text-slate-900 dark:text-white group-hover:text-violet-700 dark:group-hover:text-violet-400 transition-colors line-clamp-1">
                    {app.name}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-snug">
                    {app.shortDescription || app.description}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-[9px] font-extrabold uppercase px-2 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-md">
                      {normalizeStoreCategory(app.category)}
                    </span>
                    <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      <Download className="h-2.5 w-2.5" /> {Number(app.downloadsCount || 0).toLocaleString()}
                    </span>
                  </div>
                </div>
              </a>
            ))}
          </div>
        </div>

        {/* Sidebar Column: Categories & Pages */}
        <div className="space-y-8" id="sitemap-sidebar-column">
          {/* Categories */}
          <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2" id="categories-h2">
              <Layers className="h-4 w-4 text-violet-600 dark:text-violet-400" />
              {t("App Store Categories", "App Store Categories")}
            </h2>
            <div className="space-y-2">
              {categories.map((cat) => (
                <a
                  key={cat}
                  href={`/category/${cat.toLowerCase().replace(/\s+/g, "-")}`}
                  onClick={(e) => {
                    if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      handleCategoryClick(cat);
                    }
                  }}
                  className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs font-bold text-slate-700 dark:text-slate-300 hover:text-violet-700 transition-colors"
                  id={`sitemap-cat-${cat}`}
                >
                  <span>{t(cat, cat)}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                </a>
              ))}
            </div>
          </div>

          {/* Discovery Topics */}
          <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2" id="trending-topics-h2">
              <Sparkles className="h-4 w-4 text-amber-500" />
              {t("Explore Topics", "Explore Topics")}
            </h2>
            <div className="space-y-2">
              {popularCategories.map((item) => (
                <a
                  key={item.query}
                  href={`/search?q=${encodeURIComponent(item.query)}`}
                  className="block p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 hover:bg-violet-50 dark:hover:bg-violet-950/40 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:text-violet-700 transition-colors"
                  id={`sitemap-topic-${item.query.replace(/\s+/g, "-")}`}
                >
                  {item.label}
                </a>
              ))}
            </div>
          </div>

          {/* Store & Policy Pages */}
          <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2" id="system-feeds-h2">
              <FileText className="h-4 w-4 text-emerald-500" />
              {t("Store Pages & Feeds", "Store Pages & Feeds")}
            </h2>
            <div className="space-y-2 text-xs font-bold">
              <a
                href="/"
                onClick={(e) => {
                  if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    handleNavigateClick("landing");
                  }
                }}
                className="flex items-center gap-2 p-2 hover:text-violet-700 transition-colors"
              >
                {t("Store Homepage", "Store Homepage")}
              </a>
              <a
                href="/about"
                onClick={(e) => {
                  if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    handleNavigateClick("about");
                  }
                }}
                className="flex items-center gap-2 p-2 hover:text-violet-700 transition-colors"
              >
                About Tonygists App Store
              </a>
              <a
                href="/policies"
                onClick={(e) => {
                  if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    handleNavigateClick("policies");
                  }
                }}
                className="flex items-center gap-2 p-2 hover:text-violet-700 transition-colors"
              >
                Download, Submission &amp; Security Policies
              </a>
              <a
                href="/faq"
                onClick={(e) => {
                  if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    handleNavigateClick("faq");
                  }
                }}
                className="flex items-center gap-2 p-2 hover:text-violet-700 transition-colors"
              >
                Frequently Asked Questions
              </a>
              <a
                href="/contact"
                onClick={(e) => {
                  if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    handleNavigateClick("contact");
                  }
                }}
                className="flex items-center gap-2 p-2 hover:text-violet-700 transition-colors"
              >
                Contact &amp; Support
              </a>
              <a
                href="/terms"
                onClick={(e) => {
                  if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    handleNavigateClick("terms");
                  }
                }}
                className="flex items-center gap-2 p-2 hover:text-violet-700 transition-colors"
              >
                Terms of Service
              </a>
              <a
                href="/privacy"
                onClick={(e) => {
                  if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    handleNavigateClick("privacy");
                  }
                }}
                className="flex items-center gap-2 p-2 hover:text-violet-700 transition-colors"
              >
                Privacy Policy
              </a>
              <a
                href="/sitemap.xml"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 p-2 text-violet-700 dark:text-violet-400 hover:underline"
              >
                <FileText className="h-3.5 w-3.5" /> XML Sitemap
              </a>
              <a
                href="/rss.xml"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 p-2 text-amber-600 dark:text-amber-400 hover:underline"
              >
                <Rss className="h-3.5 w-3.5" /> RSS App Feed
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
