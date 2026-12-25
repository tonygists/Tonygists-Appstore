/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";

interface AppLogoProps {
  className?: string;
  showText?: boolean;
  size?: "sm" | "md" | "lg" | "xl";
  hideTaglineOnMobile?: boolean;
}

export default function AppLogo({
  className = "",
  showText = true,
  size = "md",
  hideTaglineOnMobile = false,
}: AppLogoProps) {
  const dimensions = {
    sm: hideTaglineOnMobile ? "h-7 w-7 sm:h-8 sm:w-8" : "h-8 w-8",
    md: "h-12 w-12",
    lg: "h-20 w-20",
    xl: "h-32 w-32"
  }[size];

  return (
    <div className={`flex items-center ${hideTaglineOnMobile ? "gap-1.5 sm:gap-2.5 min-w-0" : "gap-2 sm:gap-3"} ${className}`}>
      {/* High-fidelity SVG of the Tonygists App Store Shopping Bag Logo */}
      <svg
        className={`${dimensions} shrink-0 filter drop-shadow-md select-none transition-transform hover:scale-105 duration-300`}
        viewBox="0 0 500 500"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        id="tonygists-logo-svg"
      >
        {/* Background rounded squircle */}
        <rect width="500" height="500" rx="100" fill="url(#bg-gradient)" />
        
        {/* Subtle grid elements in background */}
        <circle cx="100" cy="150" r="10" fill="white" fillOpacity="0.2" />
        <circle cx="100" cy="200" r="10" fill="white" fillOpacity="0.2" />
        <circle cx="150" cy="150" r="10" fill="white" fillOpacity="0.2" />
        <circle cx="150" cy="200" r="10" fill="white" fillOpacity="0.2" />
        
        <circle cx="400" cy="150" r="10" fill="white" fillOpacity="0.2" />
        <circle cx="400" cy="200" r="10" fill="white" fillOpacity="0.2" />
        <circle cx="350" cy="150" r="10" fill="white" fillOpacity="0.2" />
        <circle cx="350" cy="200" r="10" fill="white" fillOpacity="0.2" />

        {/* Decorative Play triangle in top right */}
        <path d="M430 110L430 170L380 140Z" fill="url(#play-gradient)" />

        {/* Bag Handles */}
        <path
          d="M170 180V140C170 95.8 205.8 60 250 60C294.2 60 330 95.8 330 140V180"
          stroke="#111827"
          strokeWidth="24"
          strokeLinecap="round"
        />

        {/* Outer Bag Body */}
        <path
          d="M110 180C110 163.4 123.4 150 140 150H360C376.6 150 390 163.4 390 180V410C390 426.6 376.6 440 360 440H140C123.4 440 110 426.6 110 410V180Z"
          fill="white"
          stroke="#F3F4F6"
          strokeWidth="6"
        />
        
        {/* Shadow Fold on Bag */}
        <path
          d="M350 150L390 180V410L350 440V150Z"
          fill="#E5E7EB"
          fillOpacity="0.5"
        />

        {/* TG Monogram Inside Bag */}
        <g id="tg-monogram">
          {/* T-Bar */}
          <path
            d="M170 215H270"
            stroke="url(#tg-gradient)"
            strokeWidth="28"
            strokeLinecap="round"
          />
          {/* T-Stem blending into G */}
          <path
            d="M220 215V320"
            stroke="url(#tg-gradient)"
            strokeWidth="28"
            strokeLinecap="round"
          />
          {/* G Loop */}
          <path
            d="M315 260C315 220 280 200 240 200C180 200 170 250 170 290C170 340 210 365 260 365C310 365 320 325 320 300H260"
            stroke="url(#tg-gradient)"
            strokeWidth="28"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        {/* Text Inside Bag: TONYGISTS */}
        <text
          x="250"
          y="405"
          fill="#1E1B4B"
          fontSize="36"
          fontWeight="800"
          textAnchor="middle"
          fontFamily="system-ui, -apple-system, sans-serif"
          letterSpacing="1"
        >
          Tonygists
        </text>

        {/* Banner text at the bottom: APP STORE */}
        <rect x="160" y="415" width="180" height="40" rx="12" fill="url(#btn-gradient)" />
        <text
          x="250"
          y="441"
          fill="white"
          fontSize="20"
          fontWeight="900"
          textAnchor="middle"
          fontFamily="system-ui, -apple-system, sans-serif"
          letterSpacing="2"
        >
          APP STORE
        </text>

        {/* Linear Gradient Definitions */}
        <defs>
          <linearGradient id="bg-gradient" x1="0" y1="0" x2="500" y2="500" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4F46E5" /> {/* Indigo */}
            <stop offset="50%" stopColor="#3B82F6" /> {/* Blue */}
            <stop offset="100%" stopColor="#9333EA" /> {/* Purple */}
          </linearGradient>
          
          <linearGradient id="play-gradient" x1="380" y1="110" x2="430" y2="170" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FB923C" /> {/* Orange */}
            <stop offset="100%" stopColor="#EC4899" /> {/* Pink */}
          </linearGradient>

          <linearGradient id="tg-gradient" x1="170" y1="200" x2="320" y2="360" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4F46E5" />
            <stop offset="60%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#8B5CF6" />
          </linearGradient>

          <linearGradient id="btn-gradient" x1="160" y1="415" x2="340" y2="455" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2563EB" />
            <stop offset="100%" stopColor="#4F46E5" />
          </linearGradient>
        </defs>
      </svg>
      {showText && (
        <div className={`flex flex-col text-left ${hideTaglineOnMobile ? "min-w-0" : ""}`}>
          <span
            className={`font-sans font-extrabold tracking-tight leading-none text-gray-900 dark:text-white flex items-center whitespace-nowrap ${
              hideTaglineOnMobile
                ? "gap-0.5 sm:gap-1 text-[12.5px] min-[390px]:text-[13.5px] sm:text-lg"
                : "gap-1 text-sm sm:text-lg"
            }`}
          >
            Tonygists <span className="text-violet-700 dark:text-violet-400">App Store</span>
          </span>
          <span
            className={`${
              hideTaglineOnMobile ? "hidden sm:block" : "block"
            } text-[8px] sm:text-[9px] font-semibold text-gray-500 dark:text-gray-400 tracking-wider uppercase mt-0.5 whitespace-nowrap`}
          >
            Discover. Download. Experience.
          </span>
        </div>
      )}
    </div>
  );
}
