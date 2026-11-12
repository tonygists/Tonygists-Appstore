/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import { AppDetails } from "../types";
import { toPermanentHttpsUrl } from "../firebase";
import { safeTrim } from "../lib/safeTrim";

interface AppIconProps {
  app: AppDetails;
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
}

export default function AppIcon({ app, className = "", size = "md" }: AppIconProps) {
  const [hasError, setHasError] = useState(false);

  // Reset state if app id or icon URL changes
  useEffect(() => {
    setHasError(false);
  }, [app?.id, app?.icon, app?.iconUrl]);

  const dimensions = {
    sm: "h-10 w-10 text-xs rounded-xl",
    md: "h-14 w-14 text-sm rounded-2xl",
    lg: "h-20 w-20 text-lg rounded-3xl",
    xl: "h-28 w-28 text-2xl rounded-[2rem]",
  }[size];

  // Helper to extract clean initials from app name
  const getInitials = (rawName?: string): string => {
    const name = safeTrim(rawName);
    if (!name) return "AP";
    const cleanName = name.replace(/^(TG|Tonygists)\s+/i, ""); // Strip branding prefix for cleaner initials
    const parts = cleanName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "AP";
    }
    return (parts[0] || name).slice(0, 2).toUpperCase() || "AP";
  };

  // Helper to get a stable custom gradient based on app id or name
  const getGradientClass = (rawName?: string, rawId?: string): string => {
    const combined = (safeTrim(rawName) + safeTrim(rawId)).toLowerCase();
    
    if (combined.includes("vpn") || combined.includes("secure")) {
      return "from-indigo-600 to-violet-600 text-indigo-50";
    }
    if (combined.includes("chess") || combined.includes("game") || combined.includes("whot")) {
      return "from-emerald-500 to-teal-600 text-emerald-50";
    }
    if (combined.includes("player") || combined.includes("media") || combined.includes("audio")) {
      return "from-blue-500 to-indigo-600 text-blue-50";
    }
    if (combined.includes("cleaner") || combined.includes("booster") || combined.includes("tool")) {
      return "from-orange-500 to-amber-600 text-amber-50";
    }
    if (combined.includes("picture") || combined.includes("reseizer") || combined.includes("pixel")) {
      return "from-rose-500 to-pink-600 text-rose-50";
    }
    if (combined.includes("chat") || combined.includes("messenger") || combined.includes("social")) {
      return "from-sky-500 to-blue-600 text-sky-50";
    }

    // Default pseudorandom gradient based on string hash
    let hash = 0;
    for (let i = 0; i < combined.length; i++) {
      hash = combined.charCodeAt(i) + ((hash << 5) - hash);
    }
    
    const gradients = [
      "from-indigo-500 to-purple-600 text-indigo-50",
      "from-violet-500 to-fuchsia-600 text-violet-50",
      "from-pink-500 to-rose-600 text-pink-50",
      "from-emerald-500 to-teal-600 text-emerald-50",
      "from-blue-500 to-cyan-600 text-blue-50",
      "from-amber-500 to-orange-600 text-amber-50"
    ];

    return gradients[Math.abs(hash) % gradients.length];
  };

  const gradient = getGradientClass(app.name, app.id);
  const initials = getInitials(app.name);

  // Build resilient ordered candidates list
  const candidates = React.useMemo(() => {
    const list: string[] = [];
    const rawIcon = app.iconUrl || app.icon || (app as any).iconStoragePath || (app as any).appIcon || (app as any).logoUrl || (app as any).logo;
    
    // 1. Data URI / Blob preview directly
    if (rawIcon && (rawIcon.startsWith("data:") || rawIcon.startsWith("blob:"))) {
      list.push(rawIcon);
      return list;
    }

    const versionTag = app.updatedAt ? new Date(app.updatedAt).getTime() : undefined;
    if (rawIcon) {
      const primaryUrl = toPermanentHttpsUrl(rawIcon, versionTag);
      if (primaryUrl && !list.includes(primaryUrl)) list.push(primaryUrl);

      // Alternate extension candidate (without getting thrown off by ?v=...)
      const [basePart, queryPart] = primaryUrl.split("?");
      const q = queryPart ? `?${queryPart}` : "";
      if (basePart.toLowerCase().endsWith(".png")) {
        const alt = `${basePart.replace(/\.png$/i, ".jpg")}${q}`;
        if (!list.includes(alt)) list.push(alt);
      } else if (basePart.toLowerCase().endsWith(".jpg") || basePart.toLowerCase().endsWith(".jpeg")) {
        const alt = `${basePart.replace(/\.jpe?g$/i, ".png")}${q}`;
        if (!list.includes(alt)) list.push(alt);
      }
    }

    // Canonical R2 URLs
    if (app.id) {
      const r2Jpg = `https://download.tonygists.name.ng/apps/${app.id}/icon.jpg${versionTag ? `?v=${versionTag}` : ""}`;
      const r2Png = `https://download.tonygists.name.ng/apps/${app.id}/icon.png${versionTag ? `?v=${versionTag}` : ""}`;
      if (!list.includes(r2Jpg)) list.push(r2Jpg);
      if (!list.includes(r2Png)) list.push(r2Png);

      // Server proxy fallback
      const serverProxy = `/api/app-icon/${app.id}`;
      if (!list.includes(serverProxy)) list.push(serverProxy);
    }

    return list;
  }, [app?.id, app?.icon, app?.iconUrl, app?.updatedAt]);

  const [candidateIndex, setCandidateIndex] = useState(0);

  // Reset state if candidates change
  useEffect(() => {
    setCandidateIndex(0);
    setHasError(false);
  }, [candidates]);

  const currentSrc = candidates[candidateIndex];

  const handleError = () => {
    if (candidateIndex + 1 < candidates.length) {
      setCandidateIndex((prev) => prev + 1);
    } else {
      setHasError(true);
    }
  };

  if (hasError || !currentSrc) {
    return (
      <div 
        className={`${dimensions} bg-gradient-to-br ${gradient} flex flex-col items-center justify-center font-black tracking-tighter shadow-md border border-white/10 shrink-0 select-none relative overflow-hidden ${className}`}
        id={`app-icon-fallback-${app.id}`}
      >
        {/* Subtle grid pattern inside */}
        <div className="absolute inset-0 opacity-10 bg-[linear-gradient(to_right,#808080_1px,transparent_1px),linear-gradient(to_bottom,#808080_1px,transparent_1px)] bg-[size:8px_8px]" />
        <span className="relative z-10 leading-none">{initials}</span>
      </div>
    );
  }

  return (
    <img
      src={currentSrc}
      alt={app.name}
      onError={handleError}
      referrerPolicy="no-referrer"
      loading={size === "xl" || size === "lg" ? "eager" : "lazy"}
      decoding="async"
      className={`${dimensions} object-cover border border-slate-150 dark:border-slate-800 shrink-0 shadow-sm ${className}`}
      id={`app-icon-img-${app.id}`}
    />
  );
}
