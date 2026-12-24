import React, { useState, useEffect } from "react";
import { X, ExternalLink, Mail, PhoneCall, Sparkles } from "lucide-react";
import type { WebsitePopup } from "../types";
import {
  buildPopupActionHref,
  DEFAULT_POPUP_BANNER_URL,
  resolveFontCssStack,
  sanitizeCssColor,
  sanitizePopupImageUrl,
} from "../lib/popupConfig";

interface PromoPopupModalCardProps {
  popup: WebsitePopup;
  isOpen: boolean;
  onClose: () => void;
  onCtaClick?: () => void;
  previewMode?: "desktop" | "mobile";
  isPreview?: boolean;
}

export const PromoPopupModalCard: React.FC<PromoPopupModalCardProps> = ({
  popup,
  isOpen,
  onClose,
  onCtaClick,
  previewMode = "desktop",
  isPreview = false,
}) => {
  const [bannerError, setBannerError] = useState(false);
  const [logoError, setLogoError] = useState(false);

  const safeBanner = sanitizePopupImageUrl(popup.bannerImage) || DEFAULT_POPUP_BANNER_URL;
  const safeLogo = sanitizePopupImageUrl(popup.logo);

  useEffect(() => {
    setBannerError(false);
  }, [safeBanner]);

  useEffect(() => {
    setLogoError(false);
  }, [safeLogo]);

  if (!isOpen) return null;

  const bgColor = sanitizeCssColor(popup.backgroundColor, "#ffffff");
  const textColor = sanitizeCssColor(popup.textColor, "#0f172a");
  const btnColor = sanitizeCssColor(popup.buttonColor, "#4f46e5");
  const btnTextColor = sanitizeCssColor(popup.buttonTextColor, "#ffffff");
  const fontStack = resolveFontCssStack(popup.fontFamily);
  const radiusPx = Math.min(48, Math.max(0, Number(popup.borderRadius ?? 24)));
  const maxWidthPx =
    previewMode === "mobile"
      ? 340
      : Math.min(880, Math.max(300, Number(popup.popupWidth ?? 560)));
  const maxHeightVh = Math.min(96, Math.max(40, Number(popup.popupMaxHeight ?? 90)));
  const overlayAlpha = Math.min(0.95, Math.max(0.1, Number(popup.overlayOpacity ?? 68) / 100));

  const actionHref = buildPopupActionHref(
    popup.buttonActionType,
    popup.buttonDestination,
    popup.emailSubject
  );
  const isExternalWeb = popup.buttonActionType === "website" && popup.openInNewTab;

  const renderActionIcon = () => {
    if (popup.buttonActionType === "email") {
      return <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />;
    }
    if (popup.buttonActionType === "phone") {
      return <PhoneCall className="w-4 h-4 shrink-0" aria-hidden="true" />;
    }
    return <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />;
  };

  return (
    <div
      role="dialog"
      aria-modal={!isPreview}
      aria-label={popup.headline || popup.title || "Promotional Announcement"}
      onClick={() => {
        if (popup.closeOnBackdrop) {
          onClose();
        }
      }}
      className={`${
        isPreview ? "relative w-full min-h-[460px] rounded-2xl" : "fixed inset-0 z-[120]"
      } flex items-center justify-center p-3 sm:p-5 overflow-y-auto transition-opacity duration-300`}
      style={{
        backgroundColor: `rgba(2, 6, 23, ${overlayAlpha})`,
        backdropFilter: "blur(6px)",
        WebkitBackdropFilter: "blur(6px)",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full flex flex-col overflow-hidden shadow-2xl border border-black/10 transition-transform duration-300"
        style={{
          maxWidth: isPreview && previewMode === "mobile" ? "340px" : `min(100%, ${maxWidthPx}px)`,
          maxHeight: isPreview ? "none" : `${maxHeightVh}vh`,
          backgroundColor: bgColor,
          color: textColor,
          borderRadius: `${radiusPx}px`,
          fontFamily: fontStack,
        }}
      >
        {/* Top-Right Circular Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close promotional popup"
          className="absolute top-3 right-3 z-20 w-10 h-10 rounded-full flex items-center justify-center bg-slate-950/70 hover:bg-slate-950 text-white border border-white/25 shadow-lg transition-transform hover:scale-105 active:scale-95 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Scrollable Inner Container */}
        <div className="flex flex-col overflow-y-auto">
          {/* Promotional Banner Hero */}
          <div className="relative w-full aspect-[16/9] shrink-0 bg-gradient-to-br from-indigo-950 via-purple-900 to-amber-700 overflow-hidden">
            {!bannerError && safeBanner ? (
              <img
                src={safeBanner}
                alt={popup.headline || popup.title || "Promotional banner"}
                referrerPolicy="no-referrer"
                onError={() => setBannerError(true)}
                className="w-full h-full object-cover object-center block"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-white/90 px-6 text-center bg-gradient-to-br from-indigo-900 via-violet-800 to-amber-600">
                <Sparkles className="w-9 h-9 mb-2 text-amber-300" />
                <span className="text-sm font-semibold tracking-wide uppercase">
                  {popup.businessName || "Tonygists App Store"}
                </span>
              </div>
            )}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-16"
              style={{
                background: `linear-gradient(to top, ${bgColor}24, transparent)`,
              }}
            />
          </div>

          {/* Content Body */}
          <div className="px-6 pt-5 pb-6 sm:px-8 sm:pt-6 sm:pb-7 text-center flex flex-col items-center">
            {(popup.showBusinessHeader || safeLogo) && (
              <div className="flex items-center justify-center gap-2.5 mb-3">
                {safeLogo && !logoError ? (
                  <img
                    src={safeLogo}
                    alt={popup.businessName || "Brand logo"}
                    referrerPolicy="no-referrer"
                    onError={() => setLogoError(true)}
                    className="w-8 h-8 rounded-lg object-cover border border-black/10 shadow-xs shrink-0"
                  />
                ) : null}
                {popup.businessName ? (
                  <span
                    className="text-xs font-bold uppercase tracking-widest opacity-75"
                    style={{ color: textColor }}
                  >
                    {popup.businessName}
                  </span>
                ) : null}
              </div>
            )}

            <h2
              className="text-xl sm:text-2xl font-extrabold tracking-tight leading-snug max-w-md"
              style={{ color: textColor }}
            >
              {popup.headline || "Special Announcement"}
            </h2>

            {popup.description ? (
              <p
                className="mt-2.5 text-sm sm:text-base leading-relaxed opacity-85 max-w-md whitespace-pre-line"
                style={{ color: textColor }}
              >
                {popup.description}
              </p>
            ) : null}

            {/* Primary CTA Button */}
            <div className="mt-6 w-full max-w-xs flex flex-col items-center gap-2.5">
              <a
                href={actionHref}
                target={isExternalWeb ? "_blank" : undefined}
                rel={isExternalWeb ? "noopener noreferrer" : undefined}
                onClick={(e) => {
                  if (actionHref === "#") {
                    e.preventDefault();
                  }
                  if (onCtaClick) onCtaClick();
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-bold text-sm sm:text-base shadow-md hover:brightness-105 active:scale-[0.99] transition-all"
                style={{
                  backgroundColor: btnColor,
                  color: btnTextColor,
                }}
              >
                <span>{popup.buttonText || "Learn More"}</span>
                {renderActionIcon()}
              </a>

              <button
                type="button"
                onClick={onClose}
                className="text-xs font-medium opacity-60 hover:opacity-90 py-1 px-3 transition-opacity cursor-pointer"
                style={{ color: textColor }}
              >
                No thanks, dismiss
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
