import React, { useState, useEffect, useRef, useCallback } from "react";
import type { WebsitePopup } from "../types";
import { PromoPopupModalCard } from "./PromoPopupModalCard";

interface PublicWebsitePopupProps {
  disabled?: boolean;
}

function getSessionDismissKey(popupId: string): string {
  return `tg_popup_dismissed_session_${popupId}`;
}

function getVisitorDismissKey(popupId: string): string {
  return `tg_popup_dismissed_visitor_${popupId}`;
}

function isPopupSuppressedForVisitor(popup: WebsitePopup): boolean {
  if (typeof window === "undefined") return true;
  if (popup.displayFrequency === "once_per_visitor") {
    try {
      return Boolean(window.localStorage.getItem(getVisitorDismissKey(popup.id)));
    } catch {
      return false;
    }
  }
  if (popup.displayFrequency === "once_per_session") {
    try {
      return Boolean(window.sessionStorage.getItem(getSessionDismissKey(popup.id)));
    } catch {
      return false;
    }
  }
  return false;
}

function markPopupDismissedForVisitor(popup: WebsitePopup): void {
  if (typeof window === "undefined") return;
  if (popup.displayFrequency === "once_per_visitor") {
    try {
      window.localStorage.setItem(getVisitorDismissKey(popup.id), String(Date.now()));
    } catch {}
  } else if (popup.displayFrequency === "once_per_session") {
    try {
      window.sessionStorage.setItem(getSessionDismissKey(popup.id), String(Date.now()));
    } catch {}
  }
}

export const PublicWebsitePopup: React.FC<PublicWebsitePopupProps> = ({ disabled = false }) => {
  const [activePopup, setActivePopup] = useState<WebsitePopup | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const dismissedThisVisitRef = useRef<Set<string>>(new Set());
  const delayTimerRef = useRef<number | null>(null);
  const activePopupRef = useRef<WebsitePopup | null>(null);

  useEffect(() => {
    activePopupRef.current = activePopup;
  }, [activePopup]);

  const clearDelayTimer = () => {
    if (delayTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(delayTimerRef.current);
      delayTimerRef.current = null;
    }
  };

  const fetchActivePopup = useCallback(async () => {
    if (disabled || typeof window === "undefined") return;
    try {
      const res = await fetch("/api/popups/public/active", {
        method: "GET",
        cache: "no-store",
        headers: {
          "Cache-Control": "no-cache",
        },
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      const nextPopup: WebsitePopup | null = data?.success && data?.popup ? data.popup : null;

      if (!nextPopup) {
        clearDelayTimer();
        setActivePopup(null);
        setIsOpen(false);
        return;
      }

      const prevPopup = activePopupRef.current;
      const isDifferentPopupOrVersion =
        !prevPopup ||
        prevPopup.id !== nextPopup.id ||
        prevPopup.version !== nextPopup.version ||
        prevPopup.updatedAt !== nextPopup.updatedAt;

      if (isDifferentPopupOrVersion) {
        setActivePopup(nextPopup);
      }
    } catch {
      // Fail silently on transient network glitches
    }
  }, [disabled]);

  // Real-time synchronization: initial load, 15s polling, visibility focus, and instant admin broadcast
  useEffect(() => {
    if (disabled) {
      clearDelayTimer();
      setIsOpen(false);
      return;
    }

    fetchActivePopup();

    let lastPopupFetchMs = Date.now();
    const intervalId = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      lastPopupFetchMs = Date.now();
      fetchActivePopup();
    }, 300000);

    const handlePopupSync = () => {
      lastPopupFetchMs = Date.now();
      fetchActivePopup();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && Date.now() - lastPopupFetchMs >= 120000) {
        lastPopupFetchMs = Date.now();
        fetchActivePopup();
      }
    };
    const handleFocus = () => {
      if (Date.now() - lastPopupFetchMs >= 120000) {
        lastPopupFetchMs = Date.now();
        fetchActivePopup();
      }
    };

    window.addEventListener("tonygists:popup-updated", handlePopupSync);
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel("tonygists-popups");
        channel.onmessage = () => {
          lastPopupFetchMs = Date.now();
          fetchActivePopup();
        };
      }
    } catch {}

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("tonygists:popup-updated", handlePopupSync);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (channel) {
        try {
          channel.close();
        } catch {}
      }
    };
  }, [disabled, fetchActivePopup]);

  // Evaluate display delay & frequency rules whenever activePopup updates
  useEffect(() => {
    clearDelayTimer();

    if (disabled || !activePopup) {
      setIsOpen(false);
      return;
    }

    if (dismissedThisVisitRef.current.has(activePopup.id)) {
      return;
    }

    if (isPopupSuppressedForVisitor(activePopup)) {
      setIsOpen(false);
      return;
    }

    // If popup is already open (e.g. live-edited), keep it open without re-delaying
    if (isOpen) return;

    const delayMs = Math.max(0, Number(activePopup.displayDelay ?? 0)) * 1000;
    if (delayMs === 0) {
      setIsOpen(true);
      return;
    }

    delayTimerRef.current = window.setTimeout(() => {
      setIsOpen(true);
      delayTimerRef.current = null;
    }, delayMs);

    return () => {
      clearDelayTimer();
    };
  }, [disabled, activePopup?.id, activePopup?.version, activePopup?.displayDelay, activePopup?.displayFrequency]);

  const handleClose = useCallback(() => {
    const current = activePopupRef.current;
    if (current) {
      dismissedThisVisitRef.current.add(current.id);
      markPopupDismissedForVisitor(current);
    }
    setIsOpen(false);
  }, []);

  const handleCtaClick = useCallback(() => {
    const current = activePopupRef.current;
    if (current) {
      dismissedThisVisitRef.current.add(current.id);
      markPopupDismissedForVisitor(current);
    }
    setIsOpen(false);
  }, []);

  // Escape key & scroll lock while popup is open
  useEffect(() => {
    if (disabled || !isOpen || !activePopup) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && activePopup.closeOnEscape) {
        handleClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [disabled, isOpen, activePopup, handleClose]);

  if (disabled || !activePopup || !isOpen) {
    return null;
  }

  return (
    <PromoPopupModalCard
      popup={activePopup}
      isOpen={isOpen}
      onClose={handleClose}
      onCtaClick={handleCtaClick}
    />
  );
};
