import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// Safely unregister legacy non-messaging service workers while preserving FCM push worker
if (typeof window !== "undefined") {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.getRegistrations().then(registrations => {
      for (const registration of registrations) {
        const scriptUrl =
          registration.active?.scriptURL ||
          registration.waiting?.scriptURL ||
          registration.installing?.scriptURL ||
          "";
        if (!scriptUrl.includes("firebase-messaging-sw.js")) {
          registration.unregister().catch(() => {});
        }
      }
    }).catch(() => {});
  }
  if ("caches" in window) {
    caches.keys().then(cacheNames => {
      for (const cacheName of cacheNames) {
        if (!cacheName.includes("fcm")) {
          caches.delete(cacheName).catch(() => {});
        }
      }
    }).catch(() => {});
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
