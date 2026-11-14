/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DICTIONARIES, normalizeLangCode, translateText } from "../i18n";

// Elements and tags that should NOT be touched by auto-translation
const IGNORE_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "CODE",
  "PRE",
  "SVG",
  "PATH",
  "IFRAME"
]);

// Known protected brands & app technical tokens that should stay invariant
const PROTECTED_TOKENS = new Set([
  "tonygists",
  "tonygists app store",
  "tonygists market manager",
  "whatsapp",
  "facebook",
  "instagram",
  "tiktok",
  "telegram",
  "youtube",
  "paystack",
  "flutterwave",
  "gemini",
  "google",
  "google play",
  "play store",
  "android",
  "apk",
  "sha-256",
  "sha256",
  "ndpr",
  "gdpr"
]);

let currentObserver: MutationObserver | null = null;
let currentLanguage = "en";
let translationDebounceTimeout: any = null;

/**
 * Checks if text is purely numbers, symbols, currency, emails, or protected tokens
 */
function shouldSkipText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;

  // Pure numbers, dates, times, versions (e.g. "1.0.4", "2026-09-01", "12:45", "12,400", "₦5,000")
  if (/^[\d\s.,:/%#+*~★☆_()\-–—₦$€£¥]+$/.test(trimmed)) return true;

  // Pure URLs or Emails
  if (/^(https?:\/\/|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i.test(trimmed)) return true;

  // Pure Package Names (e.g. "com.tonygists.market")
  if (/^[a-z0-9_]+\.[a-z0-9_]+(\.[a-z0-9_]+)+$/i.test(trimmed)) return true;

  // Single word that is a known protected brand
  if (PROTECTED_TOKENS.has(trimmed.toLowerCase())) return true;

  return false;
}

/**
 * Translates a single text string into target language
 */
export function translateString(text: string, lang: string): string {
  if (!text || !lang || lang === "en") return text;
  return translateText(text, lang);
}

/**
 * Performs translation on a single DOM Node
 */
function translateNode(node: Node, lang: string) {
  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentElement;
    if (!parent || IGNORE_TAGS.has(parent.tagName)) return;
    if (parent.closest("[data-no-translate]")) return;
    if (parent.isContentEditable) return;

    const rawText = node.nodeValue || "";
    const trimmed = rawText.trim();
    if (!trimmed || shouldSkipText(trimmed)) return;

    // Check if we previously stored the original English text
    let original = (node as any).__origText;
    if (!original) {
      original = rawText;
      (node as any).__origText = original;
    }

    if (lang === "en") {
      // Only restore if current text matches a previously translated value
      if (node.nodeValue !== original && (node as any).__lastTranslated === node.nodeValue) {
        node.nodeValue = original;
      }
      (node as any).__lastTranslated = null;
    } else {
      const translated = translateString(original, lang);
      if (translated && translated !== original) {
        if (node.nodeValue !== translated) {
          node.nodeValue = translated;
        }
        (node as any).__lastTranslated = translated;
      } else {
        // Also try translating rawText directly in case React changed text dynamically
        const directTranslated = translateString(rawText, lang);
        if (directTranslated && directTranslated !== rawText) {
          (node as any).__origText = rawText;
          (node as any).__lastTranslated = directTranslated;
          node.nodeValue = directTranslated;
        }
      }
    }
  } else if (node.nodeType === Node.ELEMENT_NODE) {
    const elem = node as HTMLElement;
    if (IGNORE_TAGS.has(elem.tagName)) return;
    if (elem.closest("[data-no-translate]")) return;

    // Translate placeholder attributes
    if (elem instanceof HTMLInputElement || elem instanceof HTMLTextAreaElement) {
      const ph = elem.getAttribute("placeholder");
      if (ph && !shouldSkipText(ph)) {
        let origPh = elem.getAttribute("data-orig-placeholder");
        if (!origPh) {
          origPh = ph;
          elem.setAttribute("data-orig-placeholder", origPh);
        }

        if (lang === "en") {
          elem.setAttribute("placeholder", origPh);
        } else {
          const transPh = translateString(origPh, lang);
          if (transPh && transPh !== ph) {
            elem.setAttribute("placeholder", transPh);
          }
        }
      }
    }

    // Translate title attribute
    const title = elem.getAttribute("title");
    if (title && !shouldSkipText(title)) {
      let origTitle = elem.getAttribute("data-orig-title");
      if (!origTitle) {
        origTitle = title;
        elem.setAttribute("data-orig-title", origTitle);
      }

      if (lang === "en") {
        elem.setAttribute("title", origTitle);
      } else {
        const transTitle = translateString(origTitle, lang);
        if (transTitle && transTitle !== title) {
          elem.setAttribute("title", transTitle);
        }
      }
    }

    // Translate aria-label attribute
    const ariaLabel = elem.getAttribute("aria-label");
    if (ariaLabel && !shouldSkipText(ariaLabel)) {
      let origAria = elem.getAttribute("data-orig-aria-label");
      if (!origAria) {
        origAria = ariaLabel;
        elem.setAttribute("data-orig-aria-label", origAria);
      }

      if (lang === "en") {
        elem.setAttribute("aria-label", origAria);
      } else {
        const transAria = translateString(origAria, lang);
        if (transAria && transAria !== ariaLabel) {
          elem.setAttribute("aria-label", transAria);
        }
      }
    }

    // Recurse into child nodes (including <option> elements)
    const children = Array.from(elem.childNodes);
    for (const child of children) {
      translateNode(child, lang);
    }
  }
}

/**
 * Runs a complete translation pass over the entire document body
 */
export function applyGlobalTranslation(lang: string) {
  const norm = normalizeLangCode(lang);
  currentLanguage = norm;

  if (typeof document === "undefined" || !document.body) return;

  // Set HTML element language and direction (RTL for Arabic)
  document.documentElement.lang = norm;
  document.documentElement.dir = (norm === "ar") ? "rtl" : "ltr";

  // Translate document title if set
  if (document.title) {
    if (!(window as any).__origDocTitle) {
      (window as any).__origDocTitle = document.title;
    }
    const orig = (window as any).__origDocTitle;
    if (norm === "en") {
      document.title = orig;
    } else {
      document.title = translateString(orig, norm);
    }
  }

  // Translate all DOM nodes
  translateNode(document.body, norm);
}

/**
 * Initializes DOM MutationObserver so new elements (modals, search results, tabs)
 * are translated automatically and seamlessly in real time.
 */
export function initAutoTranslator(initialLang: string) {
  currentLanguage = normalizeLangCode(initialLang);

  if (typeof window === "undefined" || typeof document === "undefined") return;

  // Run initial pass
  applyGlobalTranslation(currentLanguage);

  // Clean up existing observer
  if (currentObserver) {
    currentObserver.disconnect();
    currentObserver = null;
  }

  // Set up MutationObserver
  currentObserver = new MutationObserver((mutations) => {
    if (currentLanguage === "en") return;

    if (translationDebounceTimeout) {
      clearTimeout(translationDebounceTimeout);
    }

    translationDebounceTimeout = setTimeout(() => {
      for (const mutation of mutations) {
        if (mutation.type === "childList") {
          mutation.addedNodes.forEach((node) => {
            translateNode(node, currentLanguage);
          });
        } else if (mutation.type === "characterData" && mutation.target) {
          translateNode(mutation.target, currentLanguage);
        } else if (mutation.type === "attributes" && mutation.target) {
          translateNode(mutation.target, currentLanguage);
        }
      }
    }, 35);
  });

  currentObserver.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["placeholder", "title", "aria-label"]
  });
}

/**
 * Triggers a language change for the auto-translator
 */
export function setAutoTranslatorLanguage(lang: string) {
  const norm = normalizeLangCode(lang);
  currentLanguage = norm;
  applyGlobalTranslation(norm);
}
