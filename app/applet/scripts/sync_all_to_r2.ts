import fs from "fs";
import { DEFAULT_APPS } from "../src/data/initialApps";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import dotenv from "dotenv";

dotenv.config();

const s3 = new S3Client({
  region: "auto",
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || ""
  }
});

const bucketName = process.env.R2_BUCKET_NAME || "tonygists-appstore";

const customDescriptions: { [id: string]: { short: string; desc: string } } = {
  "smes": {
    short: "Empowering Small and Medium Enterprises with digital management, sales tracking, and business growth tools.",
    desc: "SMES is a comprehensive business management application designed for Small and Medium Enterprises. Track sales, manage inventory, record customer data, and streamline daily business operations efficiently from your Android device."
  },
  "tg-chess": {
    short: "Play classic chess against AI or friends with sleek graphics and smooth gameplay.",
    desc: "TG Chess delivers the timeless strategy board game experience with multiple difficulty levels, sleek chess sets, timed matches, and smooth touch controls. Play solo against smart AI or pass-and-play with friends."
  },
  "tg-church-management-platform": {
    short: "Comprehensive church management platform for tracking members, attendance, tithes, events, and announcements.",
    desc: "Tony Gists Church Management Platform is designed to help churches and ministries organize their congregation, manage tithes and offerings, track attendance, coordinate events, and broadcast announcements seamlessly."
  },
  "tg-multiplication": {
    short: "Fun and interactive multiplication math table trainer for students and kids to sharpen arithmetic skills.",
    desc: "TG Multiplication makes learning math tables fun and engaging. Featuring timed quizzes, progress tracking, and interactive flashcards designed to help students master multiplication effortlessly."
  },
  "tg-pic-enhancer": {
    short: "Instantly enhance, sharpen, and upscale your pictures with high-quality AI processing tools.",
    desc: "Tony Gists Pic Enhancer gives your photos new life by sharpening details, correcting colors, reducing blur, and upscaling resolution instantly with advanced image processing."
  },
  "tg-picture-reseizer": {
    short: "Crop, compress, and resize your images quickly without losing quality.",
    desc: "Tony Gists Picture Resizer allows you to resize, crop, and compress batch images to exact dimensions or file sizes while preserving crystal-clear image quality."
  },
  "tg-typing-speed": {
    short: "Test and improve your typing speed and accuracy with professional typing exercises and tests.",
    desc: "TG Typing Speed helps you build faster and more accurate keyboard typing skills through timed tests, practice paragraphs, WPM statistics, and real-time error tracking."
  },
  "tg-word-pdf": {
    short: "Convert Word documents to PDF and manage files effortlessly on your Android device.",
    desc: "Tony Gists Word PDF provides fast, offline document conversion from Microsoft Word (DOC/DOCX) to professional PDF format with layout preservation and secure file management."
  },
  "tonygists-2fa": {
    short: "Secure your accounts with fast and reliable two-factor authentication (2FA) code generation.",
    desc: "Tonygists 2FA provides secure Time-based One-Time Password (TOTP) generation to protect your online accounts with enterprise-grade security right on your phone."
  },
  "tonygists-bible": {
    short: "Read, study, and search the Holy Bible with devotionals, daily verses, and offline support.",
    desc: "Tonygists Bible is your complete digital companion for scripture study. Featuring multiple Bible translations, search tools, bookmarks, daily devotionals, and offline access."
  },
  "tonygists-bible-quiz": {
    short: "Test your biblical knowledge with engaging Bible trivia and quizzes for all ages.",
    desc: "Tonygists Bible Quiz offers hundreds of fun and challenging trivia questions covering both Old and New Testaments to test and expand your scriptural knowledge."
  },
  "tonygists-browser": {
    short: "Fast, private, and secure web browser with ad-blocking and lightning-fast page loading.",
    desc: "TonyGists Browser delivers a secure, lightning-fast web browsing experience with built-in ad blocking, incognito privacy mode, multi-tab management, and fast downloads."
  },
  "tonygists-call-blocker": {
    short: "Block spam calls, telemarketers, and unwanted numbers automatically with Tonygists Call Blocker.",
    desc: "Tonygists Call Blocker protects your peace of mind by automatically filtering and blocking spam calls, robocalls, and custom blacklist numbers with instant notification logs."
  },
  "tonygists-collage-maker": {
    short: "Combine multiple photos into stunning photo collages with custom layouts, frames, and filters.",
    desc: "Tonygists Collage Maker lets you blend up to 9 photos into gorgeous collages with customizable grid layouts, background patterns, stickers, and artistic photo filters."
  },
  "tonygists-converter": {
    short: "Convert video, audio, image, and document formats quickly and easily on your device.",
    desc: "Tonygists File and Media Converter is a versatile utility supporting fast conversions between multiple media and document formats without needing external cloud uploads."
  },
  "tonygists-hyperdrive": {
    short: "Lightning-fast file manager and cloud synchronization tool for secure media storage.",
    desc: "Tonygists Hyperdrive organizes your device storage efficiently with built-in search, file compression, secure folder locking, and seamless cloud backup capabilities."
  },
  "tonygists-kids-abc-learning": {
    short: "Engaging educational app helping kids learn the alphabet, phonics, numbers, and spelling through fun games.",
    desc: "Tonygists Kids ABC Learning provides a delightful, interactive early learning environment where children can master letters, phonics, counting, and spelling through colorful mini-games."
  },
  "tonygists-location-tracker": {
    short: "Share and track location securely with family and friends in real-time.",
    desc: "TonyGists Location Tracker provides peace of mind with real-time GPS location sharing, geofence alerts, and secure tracking history for family safety."
  },
  "tonygists-mail": {
    short: "Secure, lightweight, and modern email client for managing your inbox with ease.",
    desc: "TonyGists Mail is a lightning-fast email client supporting multiple accounts, instant push notifications, rich-text composing, and advanced spam protection."
  },
  "tonygists-math-challenge": {
    short: "Sharpen your mathematical skills with daily math puzzles, arithmetic drills, and brain teasers.",
    desc: "Tonygists Math Challenge boosts your mental agility with fun arithmetic exercises, timed problem solving, algebra challenges, and score leaderboards."
  },
  "tonygists-memory": {
    short: "Boost your brain power and cognitive memory with fun matching and recall card games.",
    desc: "Tonygists Memory trains your brain through classic card matching and pattern recall games designed for all age groups with progressive difficulty levels."
  },
  "tonygists-multi-currency-converter": {
    short: "Real-time currency exchange rates and multi-currency converter for travelers and global traders.",
    desc: "Tonygists Multi-Currency Converter delivers accurate exchange rates for over 150+ world currencies with offline rate caching and instant calculation tools."
  },
  "tonygists-puzzle-game": {
    short: "Challenging jigsaw puzzles and brain teasers to keep your mind sharp and entertained.",
    desc: "Tonygists Puzzle Game offers immersive picture puzzles and brain teasers with customizable piece counts, beautiful imagery, and relaxing gameplay."
  },
  "tonygists-qr-code-scanner": {
    short: "Instant QR code and barcode scanner with history, link opening, and sharing capabilities.",
    desc: "Tonygists QR Code Scanner reads all standard QR and barcode formats instantly using your device camera with automatic link detection, history export, and code generation."
  },
  "tonygists-social": {
    short: "Connect with friends, share updates, photos, and chat in a vibrant community.",
    desc: "Tonygists Social is an engaging community platform where you can share posts, upload photos, interact with friends, and follow trending topics."
  },
  "tonygists-special": {
    short: "Exclusive special utilities, devotionals, and curated content by Tonygists.",
    desc: "Tonygists Special brings you hand-picked premium utilities, daily devotionals, inspirational articles, and exclusive mobile releases in one app."
  },
  "tonygists-store": {
    short: "Discover, download, and manage verified Android APK applications in one official store.",
    desc: "Tonygists Store is your official marketplace for discovering, reviewing, and downloading secure Android APK apps directly with high-speed delivery and automatic version updates."
  },
  "tonygists-video-call": {
    short: "High-definition video calls and secure messaging to stay connected with anyone, anywhere.",
    desc: "TonyGists Video Call delivers crystal-clear VoIP video and audio calling with secure end-to-end encryption and low-bandwidth optimization."
  },
  "tonygists-whot": {
    short: "Play the classic Nigerian Whot card game against smart AI opponents for hours of fun.",
    desc: "Tonygists Whot brings the beloved Nigerian card game to your phone with authentic rules, multiplayer bots, sleek card designs, and competitive matches."
  },
  "tonygists-radio": {
    short: "Stream live radio stations, music, and podcasts with crystal-clear audio quality.",
    desc: "Tonygists Radio lets you stream your favorite live radio broadcasts, music mixes, talk shows, and podcasts seamlessly with background playback support."
  },
  "cleaner-booster": {
    short: "Clean junk files, boost RAM performance, and optimize your Android device speed with one tap.",
    desc: "Tonygists Cleaner & Booster sweeps away unnecessary cache and junk files, cools down your CPU, frees up RAM memory, and accelerates your phone's overall performance instantly."
  }
};

async function run() {
  const dbApps: { [id: string]: any } = {};
  
  for (const app of DEFAULT_APPS) {
    if (customDescriptions[app.id]) {
      app.shortDescription = customDescriptions[app.id].short;
      app.description = customDescriptions[app.id].desc;
    }

    dbApps[app.id] = {
      ...app,
      savedPermanentlyToR2At: new Date().toISOString()
    };
    
    // Upload metadata.json to R2
    const metaKey = `appstore/apps/${app.id}/metadata.json`;
    try {
      await s3.send(new PutObjectCommand({
        Bucket: bucketName,
        Key: metaKey,
        Body: Buffer.from(JSON.stringify(dbApps[app.id], null, 2), "utf8"),
        ContentType: "application/json"
      }));
      console.log(`Synced R2 metadata for: ${app.id}`);
    } catch (e: any) {
      console.warn(`Failed to sync R2 metadata for ${app.id}:`, e.message);
    }
  }

  fs.writeFileSync("data/db_apps.json", JSON.stringify(dbApps, null, 2), "utf8");
  console.log("Successfully updated db_apps.json and synced all R2 metadata.");
}

run().catch(console.error);
