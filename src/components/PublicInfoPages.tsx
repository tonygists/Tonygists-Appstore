import React, { useState } from "react";
import {
  ArrowLeft,
  Compass,
  Eye,
  HeartHandshake,
  ShieldCheck,
  Download,
  FileCheck2,
  RefreshCw,
  Mail,
  Phone,
  Globe,
  HelpCircle,
  ChevronDown,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
} from "lucide-react";

type PublicNavigateFn = (
  view: "landing" | "about" | "contact" | "faq" | "policies" | "terms" | "privacy" | "sitemap",
  appId?: string | null
) => void;

interface BasePageProps {
  onBack: () => void;
  onNavigate?: PublicNavigateFn;
}

export function AboutPageView({ onBack, onNavigate }: BasePageProps) {
  const coreValues = [
    {
      title: "Innovation",
      desc: "We embrace practical technology that solves everyday problems and empowers digital progress across mobile platforms.",
    },
    {
      title: "Accessibility",
      desc: "Essential software should be easy to find, download, and use across a wide range of Android devices.",
    },
    {
      title: "User Experience",
      desc: "We design clean, intuitive, and responsive browsing experiences without clutter or unnecessary friction.",
    },
    {
      title: "Transparency",
      desc: "Clear application details, version numbers, file sizes, permissions, and honest safety notes guide every listing.",
    },
    {
      title: "Reliability",
      desc: "Users deserve consistent access to authentic APK releases, accurate metadata, and dependable support.",
    },
    {
      title: "Digital Excellence",
      desc: "We uphold thoughtful engineering, structured software curation, and high presentation standards across the marketplace.",
    },
    {
      title: "Continuous Improvement",
      desc: "We listen to user and developer feedback to steadily refine discovery, safety checks, and platform performance.",
    },
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-8 py-4 animate-fade-in" id="about-page-view">
      <div className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-violet-400 transition-colors cursor-pointer"
          id="about-back-btn"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to App Catalog
        </button>
      </div>

      {/* Brand Hero Header */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1e103c] via-[#4c1d95] to-[#2e1065] text-white p-8 sm:p-12 shadow-xl border border-violet-700/40">
        <div className="absolute -top-20 -right-20 h-72 w-72 rounded-full bg-amber-400/15 blur-3xl pointer-events-none" />
        <div className="relative space-y-4 max-w-3xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-amber-300/30 text-amber-300 text-[11px] font-black uppercase tracking-widest">
            <Sparkles className="h-3.5 w-3.5" />
            Tonygists Media and Tech Hub
          </div>
          <h1 className="text-3xl sm:text-4xl font-black tracking-tight" id="about-page-h1">
            About Tonygists App Store
          </h1>
          <p className="text-sm sm:text-base text-violet-100 leading-relaxed font-medium">
            Discover. Download. Experience. Your Apps. Your Digital World. One Marketplace.
          </p>
          <p className="text-sm text-violet-100/90 leading-relaxed">
            <strong>Tonygists App Store</strong> (<span className="font-mono text-amber-200">appstore.tonygists.name.ng</span>) is an independent Android application marketplace developed and operated by <strong>Tonygists Media and Tech Hub</strong>. Created to give users a fast, organized, and dependable destination for Android software, the platform brings together productivity tools, educational apps, entertainment platforms, utility software, games, and exclusive digital products developed within the Tonygists ecosystem and by participating publishers.
          </p>
        </div>
      </section>

      {/* Mission & Vision */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3" id="about-mission-card">
          <div className="h-11 w-11 rounded-2xl bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 flex items-center justify-center">
            <Compass className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white">Our Mission</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            To make quality Android applications easy to discover, understand, and download through a transparent, accessible, and user-first digital marketplace that empowers both everyday mobile users and independent software creators.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-3" id="about-vision-card">
          <div className="h-11 w-11 rounded-2xl bg-amber-100 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <Eye className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white">Our Vision</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            To grow into a trusted independent African and global digital software distribution hub where technology, creativity, education, and practical mobile tools connect communities and unlock everyday opportunity.
          </p>
        </div>
      </section>

      {/* Core Values */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-6" id="about-values-section">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-2xl bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 flex items-center justify-center">
            <HeartHandshake className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-xl font-black text-slate-900 dark:text-white">Our Core Values</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold">
              Seven principles guiding every application listing and marketplace experience
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {coreValues.map((val) => (
            <div
              key={val.title}
              className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 space-y-1.5"
            >
              <h3 className="text-sm font-black text-violet-800 dark:text-violet-300 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-amber-500 shrink-0" />
                {val.title}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{val.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Quick Navigation & Support Strip */}
      <section className="bg-slate-100/80 dark:bg-slate-900/70 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-black text-slate-900 dark:text-white">
            Want to learn how downloads, app reviews, and safety disclosures work?
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Explore our public policies, answers to common installation questions, or contact Tonygists Media and Tech Hub directly.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          {onNavigate && (
            <>
              <button
                onClick={() => onNavigate("policies")}
                className="px-4 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Platform Policies
              </button>
              <button
                onClick={() => onNavigate("faq")}
                className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:border-violet-400 transition-colors cursor-pointer"
              >
                Read FAQ
              </button>
              <button
                onClick={() => onNavigate("contact")}
                className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:border-violet-400 transition-colors cursor-pointer"
              >
                Contact Us
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

interface PoliciesPageProps extends BasePageProps {
  initialSection?: "all" | "download" | "submission" | "security" | "refund";
}

export function PoliciesPageView({ onBack, onNavigate, initialSection = "all" }: PoliciesPageProps) {
  const [activeTab, setActiveTab] = useState<"all" | "download" | "submission" | "security" | "refund">(initialSection);

  const policyCards = [
    {
      id: "download" as const,
      title: "Download Policy",
      icon: Download,
      summary: "Guidelines for downloading and installing Android APK files safely from Tonygists App Store.",
      points: [
        "All listed free applications can be downloaded directly as Android APK installation packages without third-party download managers.",
        "Before installing, review each app's listed version number, APK file size, required minimum Android version, and declared manifest permissions.",
        "When installing APKs outside Google Play, Android prompts you to allow 'Install unknown apps' for your browser or file manager. Always confirm you intended to download the app from appstore.tonygists.name.ng before approving system prompts.",
        "We never encourage bypassing Android device security warnings. If your device or antivirus raises an alert, stop installation and report the listing immediately.",
      ],
    },
    {
      id: "submission" as const,
      title: "Application Submission Policy",
      icon: FileCheck2,
      summary: "Standards every publisher and developer must meet when listing applications on Tonygists App Store.",
      points: [
        "Publishers must own or hold lawful distribution rights for every submitted APK, icon, screenshot, description, and brand mark.",
        "Listings must provide accurate application names, version numbers, package names, release notes, and functional APK files that match the stated description.",
        "Malicious software, spyware, deceptive clones, hidden adware, misleading download counters, and unauthorized redistribution of copyrighted works are strictly prohibited.",
        "Listings violating these rules may be suspended or permanently removed without prior notice.",
      ],
    },
    {
      id: "security" as const,
      title: "Security Policy",
      icon: ShieldCheck,
      summary: "How Tonygists App Store communicates file integrity, permissions, and community issue reporting.",
      points: [
        "Application pages transparently show whether file integrity metadata (such as a SHA-256 checksum or package signature detail) has been recorded for the release.",
        "Every application page includes its declared Android permissions and a direct 'Report Fraud or Abuse' mechanism so users can flag suspicious behavior, broken links, or policy violations.",
        "Tonygists App Store does not make deceptive universal malware-free guarantees or claim automated Google Play Protect certification unless explicitly earned by the developer's Play Store release.",
        "Security reports can also be sent directly to tonygists@gmail.com for administrative review.",
      ],
    },
    {
      id: "refund" as const,
      title: "Refund Policy",
      icon: RefreshCw,
      summary: "Clear terms governing free downloads, paid software licenses, and support inquiries.",
      points: [
        "Free applications hosted on Tonygists App Store carry no charge and require no payment or refund processing.",
        "For paid application licenses or premium marketplace upgrades, completed digital access purchases are generally final once the license is activated.",
        "Exceptions are reviewed promptly when a verified duplicate transaction occurred or when a paid APK package is demonstrably defective on its stated supported Android versions.",
        "To request a billing review, contact tonygists@gmail.com within 7 days of purchase with your transaction reference and registered account email.",
      ],
    },
  ];

  const visibleCards = activeTab === "all" ? policyCards : policyCards.filter((c) => c.id === activeTab);

  return (
    <div className="max-w-5xl mx-auto space-y-8 py-4 animate-fade-in" id="policies-page-view">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-violet-400 transition-colors cursor-pointer"
          id="policies-back-btn"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to App Catalog
        </button>

        {onNavigate && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onNavigate("privacy")}
              className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-violet-400 cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              onClick={() => onNavigate("terms")}
              className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-violet-400 cursor-pointer"
            >
              Terms of Service
            </button>
          </div>
        )}
      </div>

      <div className="bg-gradient-to-r from-[#1e103c] via-[#4c1d95] to-[#2e1065] text-white rounded-3xl p-8 shadow-xl space-y-3">
        <span className="text-[11px] font-black uppercase tracking-widest text-amber-300">
          Tonygists App Store Governance
        </span>
        <h1 className="text-2xl sm:text-3xl font-black tracking-tight" id="policies-page-h1">
          Marketplace Policies &amp; Safety Standards
        </h1>
        <p className="text-xs sm:text-sm text-violet-100 max-w-2xl leading-relaxed">
          Clear, honest policies governing APK downloads, publisher submissions, file integrity disclosures, and transaction reviews on Tonygists App Store.
        </p>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2" role="tablist">
        {[
          { id: "all" as const, label: "All Policies" },
          { id: "download" as const, label: "Download Policy" },
          { id: "submission" as const, label: "Submission Policy" },
          { id: "security" as const, label: "Security Policy" },
          { id: "refund" as const, label: "Refund Policy" },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
              activeTab === tab.id
                ? "bg-violet-700 text-white shadow-md shadow-violet-600/20"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-violet-400"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {visibleCards.map((card) => {
          const Icon = card.icon;
          return (
            <section
              key={card.id}
              id={`policy-card-${card.id}`}
              className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-7 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4"
            >
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-2xl bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0">
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-black text-slate-900 dark:text-white">{card.title}</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{card.summary}</p>
                </div>
              </div>
              <ul className="space-y-2.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {card.points.map((pt, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2 className="h-4 w-4 text-violet-600 dark:text-violet-400 shrink-0 mt-0.5" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function ContactPageView({ onBack, onNavigate }: BasePageProps) {
  return (
    <div className="max-w-4xl mx-auto space-y-8 py-4 animate-fade-in" id="contact-page-view">
      <div className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-violet-400 transition-colors cursor-pointer"
          id="contact-back-btn"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to App Catalog
        </button>
      </div>

      <section className="bg-gradient-to-br from-[#1e103c] via-[#4c1d95] to-[#2e1065] text-white rounded-3xl p-8 sm:p-10 shadow-xl space-y-3">
        <span className="text-[11px] font-black uppercase tracking-widest text-amber-300">
          Tonygists Media and Tech Hub
        </span>
        <h1 className="text-3xl font-black tracking-tight" id="contact-page-h1">
          Contact &amp; Support
        </h1>
        <p className="text-sm text-violet-100 max-w-2xl leading-relaxed">
          Reach out to the Tonygists App Store team for user assistance, developer app submissions, technical questions, or security reports.
        </p>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <a
          href="mailto:tonygists@gmail.com"
          className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm hover:border-violet-500 transition-all space-y-3 group"
        >
          <div className="h-11 w-11 rounded-2xl bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 flex items-center justify-center">
            <Mail className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-black text-slate-900 dark:text-white group-hover:text-violet-700 dark:group-hover:text-violet-300">
              Email Support
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              For user help, developer inquiries, and policy reviews
            </p>
            <p className="text-xs font-bold text-violet-700 dark:text-violet-400 mt-3 break-all">
              tonygists@gmail.com
            </p>
          </div>
        </a>

        <a
          href="tel:+2347058016223"
          className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm hover:border-violet-500 transition-all space-y-3 group"
        >
          <div className="h-11 w-11 rounded-2xl bg-amber-100 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <Phone className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-black text-slate-900 dark:text-white group-hover:text-violet-700 dark:group-hover:text-violet-300">
              Phone &amp; WhatsApp
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Direct store support &amp; partnership inquiries
            </p>
            <p className="text-xs font-bold text-violet-700 dark:text-violet-400 mt-3">
              +234 705 801 6223
            </p>
          </div>
        </a>

        <a
          href="https://www.tonygists.name.ng"
          target="_blank"
          rel="noopener noreferrer"
          className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm hover:border-violet-500 transition-all space-y-3 group"
        >
          <div className="h-11 w-11 rounded-2xl bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
            <Globe className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1 group-hover:text-violet-700 dark:group-hover:text-violet-300">
              Parent Platform <ExternalLink className="h-3.5 w-3.5" />
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Visit Tonygists Media and Tech Hub online
            </p>
            <p className="text-xs font-bold text-violet-700 dark:text-violet-400 mt-3">
              www.tonygists.name.ng
            </p>
          </div>
        </a>
      </div>

      <section className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-200/80 dark:border-slate-800 space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              Need to report a specific application?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Every app listing includes a built-in <strong>Report Fraud or Abuse</strong> form so our moderation team receives the exact app ID, version, and issue description immediately.
            </p>
            {onNavigate && (
              <div className="pt-2 flex flex-wrap gap-2">
                <button
                  onClick={() => onNavigate("faq")}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-violet-50 dark:hover:bg-violet-950/40 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Browse Frequently Asked Questions
                </button>
                <button
                  onClick={() => onNavigate("policies")}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-violet-50 dark:hover:bg-violet-950/40 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Review Submission &amp; Security Policies
                </button>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

export const STORE_FAQ_ITEMS = [
  {
    q: "What is Tonygists App Store?",
    a: "Tonygists App Store is an independent Android application marketplace developed and operated by Tonygists Media and Tech Hub (https://appstore.tonygists.name.ng), helping users discover, explore, and download useful Android apps directly.",
  },
  {
    q: "Are the Android apps on Tonygists App Store free to download?",
    a: "Most applications in the catalog are available for free APK download. Each listing clearly states its pricing tier, version, APK file size, and compatibility details before you download.",
  },
  {
    q: "How do I install an APK downloaded from Tonygists App Store?",
    a: "Tap Download / Install APK on any application page to save the APK file to your device. Open the downloaded file on Android and grant the 'Install unknown apps' permission for your browser or file manager if prompted by Android Settings, then tap Install.",
  },
  {
    q: "Why does Android show a warning for apps outside Google Play?",
    a: "Android includes built-in safeguards whenever an APK file is installed outside Google Play. We do not encourage bypassing Android security prompts — always inspect app permissions, developer details, and SHA-256 checksum info (when provided) before installing.",
  },
  {
    q: "How can I check an app's version, compatibility, and file integrity?",
    a: "Every app listing displays its current version name, build code, minimum and target Android OS requirements, APK bundle size, release history, declared permissions, and SHA-256 / publisher verification status where supplied.",
  },
  {
    q: "How do I report a broken download or suspicious application?",
    a: "Open the application page and click 'Report Fraud or Abuse' under Store Quality Controls, or email our support team directly at tonygists@gmail.com.",
  },
];

export function FaqPageView({ onBack, onNavigate }: BasePageProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <div className="max-w-4xl mx-auto space-y-8 py-4 animate-fade-in" id="faq-page-view">
      <div className="flex items-center justify-between">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-violet-400 transition-colors cursor-pointer"
          id="faq-back-btn"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to App Catalog
        </button>
      </div>

      <section className="bg-gradient-to-br from-[#1e103c] via-[#4c1d95] to-[#2e1065] text-white rounded-3xl p-8 sm:p-10 shadow-xl space-y-3">
        <div className="inline-flex items-center gap-2 text-amber-300 text-xs font-black uppercase tracking-widest">
          <HelpCircle className="h-4 w-4" /> Help Center
        </div>
        <h1 className="text-3xl font-black tracking-tight" id="faq-page-h1">
          Frequently Asked Questions
        </h1>
        <p className="text-sm text-violet-100 max-w-2xl leading-relaxed">
          Everything you need to know about discovering apps, installing Android APKs, verifying file details, and contacting Tonygists App Store.
        </p>
      </section>

      <div className="space-y-3">
        {STORE_FAQ_ITEMS.map((item, idx) => {
          const isOpen = openIndex === idx;
          return (
            <div
              key={idx}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setOpenIndex(isOpen ? null : idx)}
                className="w-full px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
              >
                <span className="text-sm font-black text-slate-900 dark:text-white">{item.q}</span>
                <ChevronDown
                  className={`h-4 w-4 text-slate-400 shrink-0 transition-transform ${
                    isOpen ? "rotate-180 text-violet-600" : ""
                  }`}
                />
              </button>
              {isOpen && (
                <div className="px-6 pb-5 pt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-100 dark:border-slate-800">
                  {item.a}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {onNavigate && (
        <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-black text-slate-900 dark:text-white">Still have questions?</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Contact Tonygists Media and Tech Hub at tonygists@gmail.com or +234 705 801 6223.
            </p>
          </div>
          <button
            onClick={() => onNavigate("contact")}
            className="px-5 py-2.5 rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
          >
            Contact Support
          </button>
        </div>
      )}
    </div>
  );
}
