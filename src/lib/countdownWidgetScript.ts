import { COUNTDOWN_GRADIENT_PRESETS } from "./countdownPresets";

/**
 * Generates the standalone, Shadow-DOM-isolated, XSS-safe vanilla JS widget
 * served from GET /countdown-widget.js across Cloudflare Workers, Pages, and Express.
 */
export function buildCountdownWidgetScript(): string {
  const presetsMap = Object.fromEntries(
    COUNTDOWN_GRADIENT_PRESETS.map((p) => [
      p.id,
      {
        dark: p.darkBackground,
        light: p.lightBackground,
        accentDark: p.defaultAccentDark,
        accentLight: p.defaultAccentLight,
      },
    ])
  );

  return `(function(win, doc){
  "use strict";
  if (!win || !doc) return;

  var PRESETS = ${JSON.stringify(presetsMap)};
  var SAFE_COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\\(\\s*\\d{1,3}\\s*,\\s*\\d{1,3}\\s*,\\s*\\d{1,3}(?:\\s*,\\s*(?:0|1|0?\\.\\d+))?\\s*\\))$/;
  var SAFE_GRAD_RE = /^(linear|radial)-gradient\\(\\s*[#0-9a-zA-Z.,%\\s()-]+\\)$/;

  function safeColor(v, fallback) {
    var s = typeof v === "string" ? v.trim() : "";
    return SAFE_COLOR_RE.test(s) ? s : fallback;
  }

  function safeGrad(v) {
    var s = typeof v === "string" ? v.trim() : "";
    if (!s || s.length > 280 || /[;{}<>\\\\]|url\\s*\\(|expression\\s*\\(/i.test(s)) return "";
    return SAFE_GRAD_RE.test(s) ? s : "";
  }

  function safeImgUrl(v, origin) {
    var s = typeof v === "string" ? v.trim() : "";
    if (!s || /[\\r\\n"'<>\\\\()]/.test(s)) return "";
    if (s.indexOf("/uploads/") === 0) return origin + s;
    try {
      var u = new URL(s);
      if (u.protocol === "https:" || u.protocol === "http:") return u.toString();
    } catch (_) {}
    return "";
  }

  function safeHref(v) {
    var s = typeof v === "string" ? v.trim() : "";
    try {
      var u = new URL(s);
      if (u.protocol === "https:" || u.protocol === "http:") return u.toString();
    } catch (_) {}
    return "https://appstore.tonygists.name.ng";
  }

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function formatTargetDate(iso, tz) {
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return iso || "";
      var opts = { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" };
      if (tz && tz !== "UTC") {
        try {
          return new Intl.DateTimeFormat(undefined, Object.assign({}, opts, { timeZone: tz })).format(d) + " (" + tz + ")";
        } catch (_) {}
      }
      return new Intl.DateTimeFormat(undefined, opts).format(d);
    } catch (_) {
      return iso || "";
    }
  }

  var STYLES = [
    ":host{display:block;width:100%;max-width:100%;box-sizing:border-box;font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;overflow-x:hidden;}",
    ".tg-cd-stage{width:100%;max-width:100%;}",
    "*,*::before,*::after{box-sizing:border-box;}",
    "@keyframes tgCdGradientShift{0%{background-position:0% 50%;}50%{background-position:100% 50%;}100%{background-position:0% 50%;}}",
    "@keyframes tgCdTick{0%{transform:translateY(-3px) scale(0.96);opacity:0.78;}100%{transform:translateY(0) scale(1);opacity:1;}}",
    ".tg-cd-card{position:relative;width:100%;max-width:100%;border-radius:20px;overflow:hidden;padding:clamp(16px,3vw,28px);box-shadow:0 16px 40px -14px rgba(15,23,42,0.38);background-size:220% 220%;animation:tgCdGradientShift 12s ease infinite;border:1px solid rgba(255,255,255,0.18);word-wrap:break-word;}",
    ".tg-cd-card.tg-cd-light{border:1px solid rgba(15,23,42,0.1);box-shadow:0 14px 36px -14px rgba(15,23,42,0.14);}",
    ".tg-cd-bg-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0.28;pointer-events:none;z-index:0;}",
    ".tg-cd-scrim{position:absolute;inset:0;pointer-events:none;z-index:1;background:linear-gradient(180deg,rgba(2,6,23,0.22) 0%,rgba(2,6,23,0.42) 100%);}",
    ".tg-cd-light .tg-cd-scrim{background:linear-gradient(180deg,rgba(255,255,255,0.34) 0%,rgba(255,255,255,0.52) 100%);}",
    ".tg-cd-inner{position:relative;z-index:2;display:flex;flex-direction:column;gap:clamp(12px,2.2vw,18px);}",
    ".tg-cd-header{display:flex;flex-direction:column;gap:6px;text-align:center;align-items:center;}",
    ".tg-cd-badge{display:inline-flex;align-items:center;gap:6px;padding:4px 12px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;background:rgba(255,255,255,0.16);backdrop-filter:blur(8px);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
    ".tg-cd-light .tg-cd-badge{background:rgba(15,23,42,0.08);}",
    ".tg-cd-title{margin:0;font-size:clamp(1.2rem,2.6vw,1.9rem);line-height:1.2;font-weight:800;letter-spacing:-0.02em;max-width:100%;}",
    ".tg-cd-desc{margin:0;font-size:clamp(0.84rem,1.5vw,0.98rem);line-height:1.5;opacity:0.9;max-width:62ch;}",
    ".tg-cd-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:clamp(8px,2vw,14px);width:100%;max-width:640px;margin:0 auto;}",
    "@media(max-width:480px){.tg-cd-grid{grid-template-columns:repeat(2,minmax(0,1fr));}}",
    ".tg-cd-unit{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:clamp(10px,2.2vw,18px) 8px;border-radius:16px;background:rgba(2,6,23,0.32);border:1px solid rgba(255,255,255,0.18);backdrop-filter:blur(10px);min-width:0;}",
    ".tg-cd-light .tg-cd-unit{background:rgba(255,255,255,0.72);border:1px solid rgba(15,23,42,0.1);}",
    ".tg-cd-num{font-variant-numeric:tabular-nums;font-size:clamp(1.5rem,4vw,2.45rem);font-weight:900;line-height:1.05;letter-spacing:-0.03em;display:block;}",
    ".tg-cd-num.tg-cd-flip{animation:tgCdTick 240ms cubic-bezier(0.22,1,0.36,1);}",
    ".tg-cd-label{margin-top:5px;font-size:clamp(10px,1.2vw,12px);font-weight:700;text-transform:uppercase;letter-spacing:0.1em;opacity:0.82;}",
    ".tg-cd-done{padding:clamp(14px,2.6vw,22px);border-radius:16px;text-align:center;font-size:clamp(1rem,2vw,1.25rem);font-weight:800;background:rgba(2,6,23,0.34);border:1px solid rgba(255,255,255,0.22);backdrop-filter:blur(10px);}",
    ".tg-cd-light .tg-cd-done{background:rgba(255,255,255,0.78);border:1px solid rgba(15,23,42,0.12);}",
    ".tg-cd-footer{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px 18px;font-size:12px;opacity:0.88;padding-top:2px;}",
    ".tg-cd-date{font-weight:600;}",
    ".tg-cd-brand{font-weight:700;text-decoration:none;color:inherit;padding:3px 10px;border-radius:999px;background:rgba(255,255,255,0.14);border:1px solid rgba(255,255,255,0.2);transition:opacity 0.2s ease;}",
    ".tg-cd-light .tg-cd-brand{background:rgba(15,23,42,0.06);border:1px solid rgba(15,23,42,0.12);}",
    ".tg-cd-brand:hover{opacity:0.85;}",
    ".tg-cd-status{text-align:center;padding:18px;font-size:13px;font-weight:600;opacity:0.85;}",
    "@media(prefers-reduced-motion:reduce){.tg-cd-card{animation:none;}.tg-cd-num.tg-cd-flip{animation:none;}}"
  ].join("");

  var instances = [];

  function resolveStyle(data) {
    var isLight = String(data.theme || "dark").toLowerCase() === "light";
    var preset = PRESETS[data.gradientPreset] || PRESETS["blue-purple"];
    var textColor = safeColor(data.textColor, isLight ? "#0f172a" : "#ffffff");
    var accentColor = safeColor(data.accentColor, isLight ? preset.accentLight : preset.accentDark);
    var bg = "";
    if (data.gradientPreset === "custom") {
      bg = safeGrad(data.customGradient) || safeColor(data.backgroundColor, isLight ? "#f8fafc" : "#0f172a");
    } else {
      bg = isLight ? preset.light : preset.dark;
    }
    return { isLight: isLight, textColor: textColor, accentColor: accentColor, bg: bg };
  }

  function createInstance(container, eventId, apiOrigin) {
    if (!container || container.getAttribute("data-tg-cd-mounted") === "1") return null;
    container.setAttribute("data-tg-cd-mounted", "1");

    var root = container.shadowRoot || (container.attachShadow ? container.attachShadow({ mode: "open" }) : container);
    var styleEl = doc.createElement("style");
    styleEl.textContent = STYLES;
    root.appendChild(styleEl);

    var stage = doc.createElement("div");
    stage.className = "tg-cd-stage";
    root.appendChild(stage);

    var state = {
      eventId: eventId || "active",
      apiOrigin: apiOrigin,
      data: null,
      etag: "",
      clockOffsetMs: 0,
      lastVals: { d: "", h: "", m: "", s: "" },
      nodes: null,
      tickTimer: null,
      pollTimer: null
    };

    function renderSkeleton() {
      stage.textContent = "";
      var card = doc.createElement("div");
      card.className = "tg-cd-card";
      card.style.background = PRESETS["blue-purple"].dark;
      card.style.color = "#ffffff";
      var p = doc.createElement("div");
      p.className = "tg-cd-status";
      p.textContent = "Loading countdown...";
      card.appendChild(p);
      stage.appendChild(card);
    }

    function renderEmpty(msg) {
      if (!msg) {
        stage.textContent = "";
        return;
      }
      stage.textContent = "";
      var card = doc.createElement("div");
      card.className = "tg-cd-card";
      card.style.background = PRESETS["blue-purple"].dark;
      card.style.color = "#ffffff";
      var p = doc.createElement("div");
      p.className = "tg-cd-status";
      p.textContent = msg;
      card.appendChild(p);
      stage.appendChild(card);
    }

    function buildUi(data) {
      state.data = data;
      state.lastVals = { d: "", h: "", m: "", s: "" };
      stage.textContent = "";

      var st = resolveStyle(data);
      var card = doc.createElement("section");
      card.className = "tg-cd-card" + (st.isLight ? " tg-cd-light" : "");
      card.setAttribute("aria-label", data.title || "Countdown Timer");
      card.style.background = st.bg;
      card.style.color = st.textColor;

      var imgSrc = safeImgUrl(data.backgroundImageUrl, state.apiOrigin);
      if (imgSrc) {
        var img = doc.createElement("img");
        img.className = "tg-cd-bg-img";
        img.alt = "";
        img.src = imgSrc;
        img.loading = "lazy";
        card.appendChild(img);
        var scrim = doc.createElement("div");
        scrim.className = "tg-cd-scrim";
        card.appendChild(scrim);
      }

      var inner = doc.createElement("div");
      inner.className = "tg-cd-inner";

      var header = doc.createElement("div");
      header.className = "tg-cd-header";

      if (data.category) {
        var badge = doc.createElement("span");
        badge.className = "tg-cd-badge";
        badge.style.color = st.accentColor;
        badge.textContent = String(data.category);
        header.appendChild(badge);
      }

      var h2 = doc.createElement("h2");
      h2.className = "tg-cd-title";
      h2.textContent = String(data.title || "");
      header.appendChild(h2);

      if (data.description) {
        var desc = doc.createElement("p");
        desc.className = "tg-cd-desc";
        desc.textContent = String(data.description);
        header.appendChild(desc);
      }
      inner.appendChild(header);

      var grid = doc.createElement("div");
      grid.className = "tg-cd-grid";
      var unitDefs = [
        { key: "d", label: "Days" },
        { key: "h", label: "Hours" },
        { key: "m", label: "Minutes" },
        { key: "s", label: "Seconds" }
      ];
      var numNodes = {};
      for (var i = 0; i < unitDefs.length; i++) {
        var u = unitDefs[i];
        var box = doc.createElement("div");
        box.className = "tg-cd-unit";
        var num = doc.createElement("span");
        num.className = "tg-cd-num";
        num.style.color = st.accentColor;
        num.textContent = "00";
        var lbl = doc.createElement("span");
        lbl.className = "tg-cd-label";
        lbl.textContent = u.label;
        box.appendChild(num);
        box.appendChild(lbl);
        grid.appendChild(box);
        numNodes[u.key] = num;
      }
      inner.appendChild(grid);

      var doneBox = doc.createElement("div");
      doneBox.className = "tg-cd-done";
      doneBox.style.display = "none";
      doneBox.style.color = st.accentColor;
      doneBox.textContent = String(data.completionMessage || "The countdown has ended!");
      inner.appendChild(doneBox);

      var footer = doc.createElement("div");
      footer.className = "tg-cd-footer";
      var dateEl = doc.createElement("span");
      dateEl.className = "tg-cd-date";
      dateEl.textContent = formatTargetDate(data.targetDate, data.timezone);
      footer.appendChild(dateEl);

      if (data.showBranding !== false) {
        var brandLink = doc.createElement("a");
        brandLink.className = "tg-cd-brand";
        brandLink.href = safeHref(data.brandingUrl);
        brandLink.target = "_blank";
        brandLink.rel = "noopener noreferrer";
        brandLink.textContent = String(data.brandingText || "Powered by Tonygists");
        footer.appendChild(brandLink);
      }

      inner.appendChild(footer);
      card.appendChild(inner);
      stage.appendChild(card);

      state.nodes = { grid: grid, doneBox: doneBox, numNodes: numNodes };
      updateDigits();
    }

    function updateUnit(node, nextVal, prevVal) {
      if (!node || nextVal === prevVal) return nextVal;
      node.textContent = nextVal;
      node.classList.remove("tg-cd-flip");
      void node.offsetWidth;
      node.classList.add("tg-cd-flip");
      return nextVal;
    }

    function updateDigits() {
      if (!state.data || !state.nodes) return;
      var targetMs = Date.parse(state.data.targetDate || "");
      var nowMs = Date.now() + state.clockOffsetMs;
      var diff = isNaN(targetMs) ? 0 : targetMs - nowMs;

      if (diff <= 0) {
        state.nodes.grid.style.display = "none";
        state.nodes.doneBox.style.display = "block";
        return;
      }

      state.nodes.grid.style.display = "grid";
      state.nodes.doneBox.style.display = "none";

      var totalSec = Math.floor(diff / 1000);
      var days = Math.floor(totalSec / 86400);
      var hours = Math.floor((totalSec % 86400) / 3600);
      var mins = Math.floor((totalSec % 3600) / 60);
      var secs = totalSec % 60;

      var dStr = String(days);
      var hStr = pad2(hours);
      var mStr = pad2(mins);
      var sStr = pad2(secs);

      state.lastVals.d = updateUnit(state.nodes.numNodes.d, dStr, state.lastVals.d);
      state.lastVals.h = updateUnit(state.nodes.numNodes.h, hStr, state.lastVals.h);
      state.lastVals.m = updateUnit(state.nodes.numNodes.m, mStr, state.lastVals.m);
      state.lastVals.s = updateUnit(state.nodes.numNodes.s, sStr, state.lastVals.s);
    }

    function resolveWidgetHost() {
      if (win.__TG_PARENT_HOST__) return String(win.__TG_PARENT_HOST__);
      if (win.location && win.location.hostname) return win.location.hostname;
      try {
        if (win.parent && win.parent !== win && win.parent.location && win.parent.location.hostname) {
          return win.parent.location.hostname;
        }
      } catch (_) {}
      try {
        if (doc.referrer) return new URL(doc.referrer).hostname || "";
      } catch (_) {}
      return "";
    }

    function fetchConfig(initial) {
      if (initial) renderSkeleton();
      var host = resolveWidgetHost();
      var endpoint = state.apiOrigin + "/api/countdowns/public/" + encodeURIComponent(state.eventId || "active") +
        "?host=" + encodeURIComponent(host);
      var headers = {};
      if (state.etag) headers["If-None-Match"] = state.etag;

      fetch(endpoint, { method: "GET", mode: "cors", headers: headers })
        .then(function(res) {
          if (res.status === 304) return null;
          var newEtag = res.headers && res.headers.get ? res.headers.get("ETag") : "";
          if (newEtag) state.etag = newEtag;
          return res.json().then(function(json) { return { ok: res.ok, status: res.status, json: json }; });
        })
        .then(function(result) {
          if (!result) return;
          if (!result.ok || !result.json || !result.json.success || !result.json.countdown) {
            state.data = null;
            renderEmpty("");
            return;
          }
          if (result.json.serverNow) {
            var srvMs = Date.parse(result.json.serverNow);
            if (!isNaN(srvMs)) {
              state.clockOffsetMs = srvMs - Date.now();
            }
          }
          var cd = result.json.countdown;
          var prev = state.data;
          if (!prev || prev.version !== cd.version || prev.updatedAt !== cd.updatedAt || prev.id !== cd.id) {
            buildUi(cd);
          } else {
            updateDigits();
          }
        })
        .catch(function() {
          if (initial && !state.data) {
            renderEmpty("Countdown temporarily unavailable.");
          }
        });
    }

    fetchConfig(true);
    state.tickTimer = win.setInterval(updateDigits, 1000);
    state.pollTimer = win.setInterval(function() {
      if (doc && doc.hidden) return;
      fetchConfig(false);
    }, 300000);

    var instance = {
      refresh: function() { fetchConfig(false); },
      destroy: function() {
        if (state.tickTimer) win.clearInterval(state.tickTimer);
        if (state.pollTimer) win.clearInterval(state.pollTimer);
      }
    };
    instances.push(instance);
    return instance;
  }

  function autoMount() {
    var scripts = doc.querySelectorAll("script[src*='countdown-widget.js']");
    for (var i = 0; i < scripts.length; i++) {
      var sc = scripts[i];
      if (sc.getAttribute("data-tg-cd-init") === "1") continue;
      sc.setAttribute("data-tg-cd-init", "1");

      var origin = (win.location && win.location.origin) || "";
      try {
        if (sc.src) origin = new URL(sc.src, win.location.href).origin;
      } catch (_) {}

      var eventId = sc.getAttribute("data-event-id") || "active";
      var targetSel = sc.getAttribute("data-target") || "";
      var container = null;
      if (targetSel) {
        try { container = doc.querySelector(targetSel); } catch (_) {}
      }
      if (!container) {
        var defaultEl = doc.getElementById("tonygists-countdown");
        if (defaultEl && defaultEl.getAttribute("data-tg-cd-mounted") !== "1") {
          container = defaultEl;
        }
      }
      if (!container) {
        container = doc.createElement("div");
        if (sc.parentNode) sc.parentNode.insertBefore(container, sc);
        else if (doc.body) doc.body.appendChild(container);
      }
      createInstance(container, eventId, origin);
    }

    var slotEls = doc.querySelectorAll("[data-tonygists-countdown]:not([data-tg-cd-mounted='1'])");
    for (var j = 0; j < slotEls.length; j++) {
      var slot = slotEls[j];
      var slotOrigin = slot.getAttribute("data-api-origin") || (win.location && win.location.origin) || "";
      var slotEvent = slot.getAttribute("data-event-id") || "active";
      createInstance(slot, slotEvent, slotOrigin);
    }
  }

  doc.addEventListener("visibilitychange", function() {
    if (!doc.hidden) {
      for (var i = 0; i < instances.length; i++) {
        instances[i].refresh();
      }
    }
  });

  win.TonygistsCountdown = {
    version: "1.0.0",
    mount: createInstance,
    refreshAll: function() {
      for (var i = 0; i < instances.length; i++) instances[i].refresh();
    }
  };

  if (doc.readyState === "loading") {
    doc.addEventListener("DOMContentLoaded", autoMount);
  } else {
    autoMount();
  }
})(window, document);
`;
}
