/* Pion Arcade universal offline game runtime shim (/__gp/shim.js) — r7 (Scheme B Tabletop Baize)
 * Injected synchronously before any game script runs.
 * Provides:
 *   1. Per-game isolated localStorage & sessionStorage backed by window.__GP_BOOT.save
 *      and persisted to native Pion via window.mbuiHost.post({type:"save",...}).
 *   2. Guaranteed mobile viewport meta tag (rewrites desktop-locked metas when mobileFit=true)
 *      plus synchronous dark color-scheme marker.
 *   3. Unified mobile bottom-tab / panel switchers for multi-column desktop games & TMT trees
 *      with zero-flash synchronous tab hooks, zero layout shift, per-layer OLED accents,
 *      and dedicated Achievement inspector dock.
 *   4. window.__GP_FLUSH() & window.__GP_IMPORT(obj) & window.__GP_EXPORT() & window.__GP_RESET() hooks.
 *   5. Optional default Chinese locale hints & Gooboo dark-mode bootstrap.
 *   6. Non-fatal error forwarding to native host logs.
 */
(function () {
  "use strict";
  var boot = window.__GP_BOOT || { slug: "unknown", save: {}, mobileFit: true, defaultLang: "zh" };
  var slug = String(boot.slug || "unknown");
  var mobileFit = boot.mobileFit !== false;
  var prefix = "__gp__" + slug + "::";
  var origLS = null;
  var origSS = null;

  try { origLS = window.localStorage; } catch (_) {}
  try { origSS = window.sessionStorage; } catch (_) {}

  var mem = Object.create(null);
  var initSave = (boot.save && typeof boot.save === "object") ? boot.save : {};
  var initKeys = Object.keys(initSave);
  for (var i = 0; i < initKeys.length; i++) {
    var k = initKeys[i];
    if (initSave[k] !== undefined && initSave[k] !== null) {
      mem[k] = String(initSave[k]);
    }
  }

  // Apply default language seeds ONLY on fresh save (no keys yet)
  if (initKeys.length === 0 && boot.defaultLang === "zh") {
    if (slug === "adarkroom") {
      mem["lang"] = "zh_cn";
    } else if (slug === "evolve") {
      mem["evolveLocale"] = "zh-CN";
    } else if (slug === "kittens") {
      mem["com.nuclearunicorn.kittensgame.language"] = "zh";
    } else if (slug === "cookieclicker") {
      mem["CookieClickerLang"] = "ZH-CN";
    } else if (slug === "synergism") {
      mem["language"] = "zh";
    }
  }

  // Prevent Swarm Simulator AngularJS analytics factory from throwing [$injector:undef]
  if (slug === "swarmsim" && typeof window.ga !== "function") {
    window.ga = function () {};
  }

  // Offline stubs for Google H5 Games Ads (prevents Theresmore crash on Android UA).
  try {
    window.adsbygoogle = window.adsbygoogle || [];
    if (typeof window.adConfig !== "function") {
      window.adConfig = function (o) { try { window.adsbygoogle.push(o); } catch (_) {} };
    }
    if (typeof window.adBreak !== "function") {
      window.adBreak = function (o) { try { window.adsbygoogle.push(o); } catch (_) {} };
    }
  } catch (_) {}

  // Prevent A Dark Room from redirecting Android/iOS UAs to mobileWarning.html.
  if (slug === "adarkroom" && typeof location !== "undefined" && location.search.indexOf("ignorebrowser=true") < 0) {
    try {
      var sep = location.search ? "&" : "?";
      history.replaceState(null, "", location.pathname + location.search + sep + "ignorebrowser=true" + location.hash);
    } catch (_) {}
  }

  // Mirror hydrated keys into real Storage under isolated prefix when possible
  var protoGet = null, protoSet = null, protoRemove = null, protoClear = null, protoKey = null, protoLenDesc = null;
  if (typeof Storage !== "undefined" && Storage.prototype) {
    protoGet = Storage.prototype.getItem;
    protoSet = Storage.prototype.setItem;
    protoRemove = Storage.prototype.removeItem;
    protoClear = Storage.prototype.clear;
    protoKey = Storage.prototype.key;
    protoLenDesc = Object.getOwnPropertyDescriptor(Storage.prototype, "length");
  }

  function postHost(obj) {
    try {
      if (window.mbuiHost && typeof window.mbuiHost.post === "function") {
        window.mbuiHost.post(JSON.stringify(obj));
      }
    } catch (_) {}
  }

  var flushTimer = null;
  var dirty = false;

  function snapshot() {
    var out = Object.create(null);
    var ks = Object.keys(mem);
    for (var j = 0; j < ks.length; j++) {
      out[ks[j]] = mem[ks[j]];
    }
    return out;
  }

  function flushNow(force) {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (!dirty && !force) return;
    dirty = false;
    postHost({ type: "save", slug: slug, data: snapshot() });
  }

  function scheduleFlush() {
    dirty = true;
    if (flushTimer) return;
    flushTimer = setTimeout(function () {
      flushTimer = null;
      flushNow(false);
    }, 450);
  }

  function isTargetLS(self) {
    return origLS && self === origLS;
  }

  if (typeof Storage !== "undefined" && Storage.prototype && protoGet) {
    try {
      Storage.prototype.getItem = function (key) {
        if (isTargetLS(this)) {
          var sk = String(key);
          return Object.prototype.hasOwnProperty.call(mem, sk) ? mem[sk] : null;
        }
        return protoGet.apply(this, arguments);
      };
      Storage.prototype.setItem = function (key, val) {
        if (isTargetLS(this)) {
          var sk = String(key);
          var sv = String(val);
          if (mem[sk] !== sv) {
            mem[sk] = sv;
            scheduleFlush();
          }
          try { protoSet.call(this, prefix + sk, sv); } catch (_) {}
          return;
        }
        return protoSet.apply(this, arguments);
      };
      Storage.prototype.removeItem = function (key) {
        if (isTargetLS(this)) {
          var sk = String(key);
          if (Object.prototype.hasOwnProperty.call(mem, sk)) {
            delete mem[sk];
            scheduleFlush();
          }
          try { protoRemove.call(this, prefix + sk); } catch (_) {}
          return;
        }
        return protoRemove.apply(this, arguments);
      };
      Storage.prototype.clear = function () {
        if (isTargetLS(this)) {
          var ks = Object.keys(mem);
          if (ks.length > 0) {
            for (var j = 0; j < ks.length; j++) {
              try { protoRemove.call(this, prefix + ks[j]); } catch (_) {}
            }
            mem = Object.create(null);
            scheduleFlush();
          }
          return;
        }
        return protoClear.apply(this, arguments);
      };
      Storage.prototype.key = function (idx) {
        if (isTargetLS(this)) {
          var ks = Object.keys(mem);
          var n = idx | 0;
          return (n >= 0 && n < ks.length) ? ks[n] : null;
        }
        return protoKey.apply(this, arguments);
      };
      if (protoLenDesc && protoLenDesc.configurable) {
        Object.defineProperty(Storage.prototype, "length", {
          configurable: true,
          enumerable: protoLenDesc.enumerable,
          get: function () {
            if (isTargetLS(this)) {
              return Object.keys(mem).length;
            }
            return protoLenDesc.get.call(this);
          }
        });
      }
    } catch (e) {
      postHost({ type: "error", slug: slug, msg: "storage-patch: " + String(e) });
    }
  }

  try {
    var desc = Object.getOwnPropertyDescriptor(window, "localStorage");
    if (desc && desc.configurable && typeof Proxy !== "undefined") {
      var methods = {
        getItem: function (k) {
          var sk = String(k);
          return Object.prototype.hasOwnProperty.call(mem, sk) ? mem[sk] : null;
        },
        setItem: function (k, v) {
          var sk = String(k), sv = String(v);
          if (mem[sk] !== sv) { mem[sk] = sv; scheduleFlush(); }
          try { if (origLS && protoSet) protoSet.call(origLS, prefix + sk, sv); } catch (_) {}
        },
        removeItem: function (k) {
          var sk = String(k);
          if (Object.prototype.hasOwnProperty.call(mem, sk)) { delete mem[sk]; scheduleFlush(); }
          try { if (origLS && protoRemove) protoRemove.call(origLS, prefix + sk); } catch (_) {}
        },
        clear: function () {
          var ks = Object.keys(mem);
          if (ks.length > 0) {
            for (var j = 0; j < ks.length; j++) {
              try { if (origLS && protoRemove) protoRemove.call(origLS, prefix + ks[j]); } catch (_) {}
            }
            mem = Object.create(null);
            scheduleFlush();
          }
        },
        key: function (idx) {
          var ks = Object.keys(mem);
          var n = idx | 0;
          return (n >= 0 && n < ks.length) ? ks[n] : null;
        }
      };
      var lsProxy = new Proxy(Object.create(null), {
        get: function (_t, prop) {
          if (prop === "length") return Object.keys(mem).length;
          if (Object.prototype.hasOwnProperty.call(methods, prop)) return methods[prop];
          if (typeof prop === "symbol") return undefined;
          return Object.prototype.hasOwnProperty.call(mem, prop) ? mem[prop] : undefined;
        },
        set: function (_t, prop, val) {
          if (typeof prop === "symbol") return false;
          if (Object.prototype.hasOwnProperty.call(methods, prop) || prop === "length") return false;
          methods.setItem(String(prop), String(val));
          return true;
        },
        deleteProperty: function (_t, prop) {
          if (typeof prop === "string") methods.removeItem(prop);
          return true;
        },
        has: function (_t, prop) {
          if (prop === "length" || Object.prototype.hasOwnProperty.call(methods, prop)) return true;
          return typeof prop === "string" && Object.prototype.hasOwnProperty.call(mem, prop);
        },
        ownKeys: function () {
          return Object.keys(mem);
        },
        getOwnPropertyDescriptor: function (_t, prop) {
          if (typeof prop === "string" && Object.prototype.hasOwnProperty.call(mem, prop)) {
            return { enumerable: true, configurable: true, writable: true, value: mem[prop] };
          }
          return undefined;
        }
      });
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        enumerable: true,
        get: function () { return lsProxy; }
      });
    }
  } catch (_) {}

  var MOBILE_VP = "width=device-width, initial-scale=1, maximum-scale=3, user-scalable=yes, viewport-fit=cover";

  function ensureViewport() {
    var root = document.documentElement;
    if (root && mobileFit) {
      root.setAttribute("data-gp-mobile", "1");
      root.setAttribute("data-gp-slug", slug);
      root.style.colorScheme = "dark";
      root.style.backgroundColor = "#1a2622";
      if (slug === "synergism") {
        root.setAttribute("data-mobile", "true");
      }
    }
    if (!document.head) return;
    var metas = document.querySelectorAll('meta[name="viewport"]');
    if (metas.length === 0) {
      var m = document.createElement("meta");
      m.name = "viewport";
      m.content = MOBILE_VP;
      document.head.appendChild(m);
    } else if (mobileFit) {
      for (var j = 0; j < metas.length; j++) {
        var c = metas[j].getAttribute("content") || "";
        if (!/width\s*=\s*device-width/i.test(c) || /user-scalable\s*=\s*(no|0)/i.test(c) || /viewport-fit/i.test(c) === false) {
          metas[j].setAttribute("content", MOBILE_VP);
        }
      }
    }
  }
  if (document.documentElement) ensureViewport();
  document.addEventListener("DOMContentLoaded", ensureViewport);

  // Force Gooboo Vuetify + Vuex + setting-item switch dark mode cleanly on fresh boot
  function ensureGoobooDark() {
    if (slug !== "gooboo" || !mobileFit) return;
    try {
      var appEl = document.getElementById("app");
      var vm = appEl && appEl.__vue__;
      if (vm && vm.$store) {
        var st = vm.$store.state;
        var darkItem = st && st.system && st.system.settings && st.system.settings.general && st.system.settings.general.items && st.system.settings.general.items.dark;
        if (darkItem) {
          if (initKeys.length === 0 && !darkItem.value) {
            vm.$store.dispatch("system/updateSetting", { category: "general", name: "dark", value: true });
          }
          window.__PA_GOOBOO_DARK_SYNCED = true;
          if (initKeys.length === 0 && darkItem.value) {
            var swEl = document.querySelector('[data-cy="setting-general-dark"]');
            var swHost = (swEl && swEl.closest && swEl.closest(".v-input--switch")) || swEl;
            var cur = swHost && swHost.__vue__;
            for (var hops = 0; cur && hops < 5; hops++) {
              if (cur.category === "general" && cur.name === "dark" && "value" in cur) {
                if (cur.value !== true) cur.value = true;
                break;
              }
              cur = cur.$parent;
            }
          }
        }
      }
      if (vm && vm.$vuetify && vm.$vuetify.theme && !window.__PA_GOOBOO_DARK_SYNCED) {
        vm.$vuetify.theme.dark = true;
      }
      if (!window.__PA_GOOBOO_DARK_SYNCED) {
        var apps = document.querySelectorAll(".v-application.theme--light");
        for (var i = 0; i < apps.length; i++) {
          apps[i].classList.remove("theme--light");
          apps[i].classList.add("theme--dark");
        }
      }
    } catch (_) {}
  }

  // Unified mobile bottom-tab switcher for multi-column desktop games
  function mountTabBar(items, initialTab, onSwitch) {
    if (!document.body || document.getElementById("pa-mob-tabs")) return;
    document.body.setAttribute("data-pa-tab", initialTab);
    var bar = document.createElement("div");
    bar.id = "pa-mob-tabs";
    bar.setAttribute("role", "tablist");
    items.forEach(function (it, idx) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", idx === 0 ? "true" : "false");
      btn.textContent = it[1];
      if (idx === 0) btn.className = "active";
      btn.addEventListener("click", function () {
        document.body.setAttribute("data-pa-tab", it[0]);
        for (var k = 0; k < bar.children.length; k++) {
          var child = bar.children[k];
          var isAct = child === btn;
          child.className = isAct ? "active" : "";
          child.setAttribute("aria-selected", isAct ? "true" : "false");
        }
        if (onSwitch) {
          try { onSwitch(it[0]); } catch (_) {}
        }
        try { window.dispatchEvent(new Event("resize")); } catch (_) {}
      });
      bar.appendChild(btn);
    });
    document.body.appendChild(bar);
  }

  function applyCookieClickerReset() {
    var g = document.getElementById("game");
    if (g) {
      g.style.transform = "none";
      g.style.zoom = "1";
      g.style.width = "100vw";
    }
    var l = document.getElementById("sectionLeft");
    if (l) {
      l.style.width = "100vw";
      l.style.left = "0";
      l.style.transform = "none";
    }
  }

  function gpHaptic(kind) {
    postHost({ type: "haptic", kind: kind });
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        if (kind === "reject") navigator.vibrate([8, 26, 8]);
        else if (kind === "confirm" || kind === "rigid") navigator.vibrate(14);
        else if (kind === "select") navigator.vibrate(6);
        else navigator.vibrate(10);
      }
    } catch (_) {}
  }

  function paTriggerAnim(el, cls, ms) {
    if (!el) return;
    try {
      if (el.__paAnimT) {
        clearTimeout(el.__paAnimT);
        el.__paAnimT = null;
      }
      el.classList.remove(cls);
      void el.offsetWidth;
      el.classList.add(cls);
      el.__paAnimT = setTimeout(function () {
        el.classList.remove(cls);
        el.__paAnimT = null;
      }, ms || 220);
    } catch (_) {}
  }

  function paClearToast() {
    if (window.__PA_TOAST_T) {
      clearTimeout(window.__PA_TOAST_T);
      window.__PA_TOAST_T = null;
    }
    var el = document.getElementById("pa-tmt-toast");
    if (el) el.classList.remove("show");
  }

  function hasActiveGameNotification() {
    var n = document.querySelector(".notification-container .notification, .popup-container .popup");
    return !!n;
  }

  function paToast(msg, tone) {
    if (!document.body || !msg) return;
    // Never overlap an active native game achievement/milestone notification pill
    if (hasActiveGameNotification()) return;
    var el = document.getElementById("pa-tmt-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "pa-tmt-toast";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      document.body.appendChild(el);
    }
    var txt = String(msg).replace(/\s+/g, " ").trim();
    if (txt.length > 56) txt = txt.slice(0, 55) + "…";
    el.textContent = txt;
    el.setAttribute("data-tone", tone || "note");
    if (window.__PA_TOAST_T) {
      clearTimeout(window.__PA_TOAST_T);
      window.__PA_TOAST_T = null;
    }
    el.classList.remove("show");
    void el.offsetWidth;
    el.classList.add("show");
    window.__PA_TOAST_T = setTimeout(function () {
      el.classList.remove("show");
      window.__PA_TOAST_T = null;
    }, 1500);
  }

  function initPressFeedback() {
    if (window.__PA_PRESS_BOUND) return;
    window.__PA_PRESS_BOUND = true;
    var sel = "button, .upg, .buyable, .upgBig, .reset, .pa-tmt-chip, #pa-tmt-action-btn, #pa-tmt-back, .treeNode, .treeButton, .smallNode, .opt, .back, .other-back, .tabButton, .longUpg, .smallUpg, #optionWheel, #info, #help, .achievement";
    var cur = null;
    var sx = 0, sy = 0;
    var clear = function () {
      if (cur) {
        cur.classList.remove("pa-pressed");
        cur = null;
      }
    };
    document.addEventListener("pointerdown", function (e) {
      clear();
      var t = e.target && e.target.closest ? e.target.closest(sel) : null;
      if (!t) return;
      cur = t;
      sx = e.clientX || 0;
      sy = e.clientY || 0;
      t.classList.add("pa-pressed");
    }, true);
    document.addEventListener("pointermove", function (e) {
      if (!cur) return;
      var dx = (e.clientX || 0) - sx;
      var dy = (e.clientY || 0) - sy;
      if (dx * dx + dy * dy > 100) clear();
    }, true);
    document.addEventListener("pointerup", clear, true);
    document.addEventListener("pointercancel", clear, true);
    document.addEventListener("pointerleave", clear, true);
  }

  function setCls(el, cls, want) {
    if (!el) return;
    var has = el.classList.contains(cls);
    if (want && !has) el.classList.add(cls);
    else if (!want && has) el.classList.remove(cls);
  }

  function setText(el, txt) {
    if (!el) return;
    var s = String(txt == null ? "" : txt);
    if (el.textContent !== s) el.textContent = s;
  }

  function setAttr(el, name, val) {
    if (!el) return;
    if (el.getAttribute(name) !== val) el.setAttribute(name, val);
  }

  function isTmtTreeSlug() {
    return slug === "prestige-tree" || slug === "god-tree" || slug === "gods-inc" || slug === "plant-tree";
  }

  // ---- Per-layer Scheme B matte tabletop palettes (Balatro x Tower Wizard, zero neon/glow) ----
  var PT_PALETTES = {
    p:  { accent: "#4992d6", btn: "#4992d6", soft: "#20302a", border: "#4992d6" },
    b:  { accent: "#d95a4c", btn: "#d95a4c", soft: "#20302a", border: "#d95a4c" },
    g:  { accent: "#df9f38", btn: "#df9f38", soft: "#20302a", border: "#df9f38" },
    t:  { accent: "#56b4c8", btn: "#56b4c8", soft: "#20302a", border: "#56b4c8" },
    e:  { accent: "#b57edc", btn: "#b57edc", soft: "#20302a", border: "#b57edc" },
    s:  { accent: "#d6a346", btn: "#d6a346", soft: "#20302a", border: "#d6a346" },
    a:  { accent: "#df9f38", btn: "#df9f38", soft: "#20302a", border: "#df9f38" }
  };

  var DEFAULT_PALETTE = {
    accent: "#df9f38",
    btn: "#df9f38",
    soft: "#20302a",
    border: "#efe8d6"
  };

  function parseHexToRgb(hex) {
    if (typeof hex !== "string") return null;
    var s = hex.trim().toLowerCase();
    var named = {
      yellow: "#eab308", gold: "#eab308", white: "#94a3b8", black: "#64748b",
      red: "#f87171", green: "#4ade80", blue: "#38bdf8", cyan: "#22d3ee",
      purple: "#a855f7", magenta: "#e879f9", orange: "#fb923c", pink: "#f472b6",
      aqua: "#2dd4bf", lime: "#84cc16", teal: "#2dd4bf", grey: "#94a3b8", gray: "#94a3b8"
    };
    if (named[s]) s = named[s];
    var m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
    if (!m) return null;
    var h = m[1];
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
  }

  function hslToRgba(h, s, l, a) {
    s /= 100; l /= 100;
    var c = (1 - Math.abs(2 * l - 1)) * s;
    var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    var m = l - c / 2;
    var r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    var R = Math.round((r + m) * 255);
    var G = Math.round((g + m) * 255);
    var B = Math.round((b + m) * 255);
    if (a === undefined) return "rgb(" + R + "," + G + "," + B + ")";
    return "rgba(" + R + "," + G + "," + B + "," + a + ")";
  }

  function tmtLayerPalette(layerId) {
    if (!layerId || tmtIsSystemId(layerId)) return DEFAULT_PALETTE;
    if (slug === "prestige-tree" && PT_PALETTES[layerId]) return PT_PALETTES[layerId];
    var t = window.tmp && window.tmp[layerId];
    var rawCol = t && t.color ? String(t.color) : "";
    var rgb = parseHexToRgb(rawCol);
    if (!rgb) return DEFAULT_PALETTE;
    var hsl = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    var hue = hsl[0];
    var sat = hsl[1] < 16 ? 18 : Math.min(58, Math.max(36, hsl[1]));
    var acc = hslToRgba(hue, sat, 58);
    return {
      accent: acc,
      btn: acc,
      soft: "#20302a",
      border: acc
    };
  }

  var lastPalKey = "";
  function applyLayerPalette(layerId) {
    if (!document.body) return;
    var key = String(layerId || "__default__");
    if (lastPalKey === key) return;
    lastPalKey = key;
    var pal = tmtLayerPalette(layerId);
    var st = document.body.style;
    st.setProperty("--pa-accent", pal.accent);
    st.setProperty("--pa-accent-btn", pal.btn);
    st.setProperty("--pa-accent-soft", pal.soft);
    st.setProperty("--pa-accent-border", pal.border);
  }

  function tmtLayerIds() {
    if (Array.isArray(window.LAYERS) && window.LAYERS.length > 0) return window.LAYERS;
    if (window.layers && typeof window.layers === "object") return Object.keys(window.layers);
    return [];
  }

  function tmtIsSystemId(id) {
    return !id || id === "none" || id === "tree" || id === "options" || id === "options-tab" || id === "info" || id === "info-tab" || id === "changelog" || id === "changelog-tab" || id === "tree-tab";
  }

  function tmtIsLayerVisible(id) {
    if (tmtIsSystemId(id)) return false;
    var t = window.tmp && window.tmp[id];
    if (!t) return false;
    var ls = t.layerShown;
    if (!ls || ls === "ghost") return false;
    return true;
  }

  function tmtIsLayerUnlocked(id) {
    if (typeof window.layerunlocked === "function") {
      try { return !!window.layerunlocked(id); } catch (_) {}
    }
    var p = window.player && window.player[id];
    var t = window.tmp && window.tmp[id];
    return !!((p && p.unlocked) || (t && t.canReset));
  }

  function tmtLayerReady(id) {
    var t = window.tmp && window.tmp[id];
    if (!t) return false;
    return !!(t.canReset || t.notify || t.prestigeNotify);
  }

  function tmtStripHtml(s) {
    return String(s == null ? "" : s).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }

  function tmtFmtWhole(val) {
    try {
      if (val === undefined || val === null) return "0";
      if (typeof window.formatWhole === "function") return String(window.formatWhole(val));
      return String(val);
    } catch (_) {
      return String(val == null ? "0" : val);
    }
  }

  function tmtFmt(val) {
    try {
      if (val === undefined || val === null) return "0";
      if (typeof window.format === "function") return String(window.format(val));
      return String(val);
    } catch (_) {
      return String(val == null ? "0" : val);
    }
  }

  function tmtProgress(baseAmt, nextAt) {
    if (!baseAmt || !nextAt) return 0;
    try {
      if (typeof baseAmt.gte === "function" && baseAmt.gte(nextAt)) return 1;
      if (typeof baseAmt.lte === "function" && baseAmt.lte(0)) return 0;
      if (typeof baseAmt.div === "function") {
        var r = baseAmt.div(nextAt).toNumber();
        if (isFinite(r)) return Math.max(0, Math.min(1, r));
      }
      var nb = Number(baseAmt), nn = Number(nextAt);
      if (isFinite(nb) && isFinite(nn) && nn > 0) return Math.max(0, Math.min(1, nb / nn));
    } catch (_) {}
    return 0;
  }

  // Synchronously update body flags for zero-flash CSS rules BEFORE Vue repaints
  function applyTabBodyFlags(tabName) {
    if (!document.body) return;
    var cur = String(tabName || "none");
    var isTree = (cur === "none" || cur === "tree" || cur === "tree-tab" || cur === "");
    var isLayerTab = !tmtIsSystemId(cur) && !!(window.tmp && window.tmp[cur]);
    var tCur = isLayerTab ? window.tmp[cur] : null;
    var hasAct = isLayerTab && tCur && (tCur.type === "normal" || tCur.type === "static");
    var isAch = isLayerTab && tCur && !!tCur.achievements;
    setAttr(document.body, "data-pa-tmt-hud", isTree ? "0" : "1");
    setAttr(document.body, "data-pa-tmt-layer", isLayerTab ? "1" : "0");
    setAttr(document.body, "data-pa-tmt-act", hasAct ? "1" : "0");
    setAttr(document.body, "data-pa-tmt-ach", isAch ? "1" : "0");
    applyLayerPalette(isLayerTab ? cur : "");
  }

  function tmtGoTab(name) {
    paClearToast();
    applyTabBodyFlags(name);
    try {
      if (typeof window.__PA_ORIG_SHOWTAB === "function") {
        window.__PA_ORIG_SHOWTAB(name);
      } else if (typeof window.showTab === "function") {
        window.showTab(name);
      } else if (window.player) {
        window.player.tab = name;
      }
    } catch (_) {}
    syncTmtMobile();
    setTimeout(function () {
      try { if (typeof window.resizeCanvas === "function") window.resizeCanvas(); } catch (_) {}
      try { syncTmtMobile(); } catch (_) {}
    }, 16);
  }

  // Wrap upstream showTab / goBack / doReset / drawTreeBranch once available
  function wrapTmtHooks() {
    if (typeof window.showTab === "function" && !window.showTab.__paWrapped) {
      var origShow = window.showTab;
      window.__PA_ORIG_SHOWTAB = origShow;
      var wShow = function (name) {
        paClearToast();
        applyTabBodyFlags(name);
        var r = origShow.apply(this, arguments);
        scheduleTmtSync();
        return r;
      };
      wShow.__paWrapped = true;
      window.showTab = wShow;
    }
    if (typeof window.goBack === "function" && !window.goBack.__paWrapped) {
      var origBack = window.goBack;
      var wBack = function () {
        paClearToast();
        var r = origBack.apply(this, arguments);
        if (window.player) applyTabBodyFlags(window.player.tab);
        scheduleTmtSync();
        return r;
      };
      wBack.__paWrapped = true;
      window.goBack = wBack;
    }
    if (typeof window.doReset === "function" && !window.doReset.__paWrapped) {
      var origReset = window.doReset;
      var wReset = function () {
        var r = origReset.apply(this, arguments);
        scheduleTmtSync();
        return r;
      };
      wReset.__paWrapped = true;
      window.doReset = wReset;
    }
    if (typeof window.drawTreeBranch === "function" && !window.drawTreeBranch.__paWrapped) {
      var origBranch = window.drawTreeBranch;
      var wBranch = function (num1, data) {
        if (!mobileFit || window.innerWidth > 760) return origBranch.apply(this, arguments);
        try {
          if (!window.ctx || !document.getElementById("treeCanvas")) return;
          var num2 = Array.isArray(data) ? data[0] : data;
          var el1 = document.getElementById(num1);
          var el2 = document.getElementById(num2);
          if (!el1 || !el2) return;
          var s = el1.getBoundingClientRect();
          var e = el2.getBoundingClientRect();
          if (!s.width || !e.width) return;
          var x1 = s.left + s.width / 2, y1 = s.top + s.height / 2;
          var x2 = e.left + e.width / 2, y2 = e.top + e.height / 2;
          var dx = x2 - x1, dy = y2 - y1;
          var hw1 = s.width / 2 + 3, hh1 = s.height / 2 + 3;
          var hw2 = e.width / 2 + 3, hh2 = e.height / 2 + 3;
          var t1 = Math.min(Math.abs(dx) > 1e-4 ? hw1 / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-4 ? hh1 / Math.abs(dy) : Infinity);
          var t2 = Math.min(Math.abs(dx) > 1e-4 ? hw2 / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-4 ? hh2 / Math.abs(dy) : Infinity);
          if (t1 + t2 >= 0.96) return;
          var sx = x1 + dx * t1, sy = y1 + dy * t1;
          var ex = x2 - dx * t2, ey = y2 - dy * t2;
          var unlocked = !el1.classList.contains("locked") && !el2.classList.contains("locked");
          var c = window.ctx;
          c.save();
          if (unlocked) {
            c.strokeStyle = "#0b110f";
            c.lineWidth = 5;
            c.beginPath(); c.moveTo(sx, sy); c.lineTo(ex, ey); c.stroke();
            c.strokeStyle = "#d8cfbe";
            c.lineWidth = 2.2;
            c.beginPath(); c.moveTo(sx, sy); c.lineTo(ex, ey); c.stroke();
          } else {
            c.setLineDash([5, 5]);
            c.strokeStyle = "#6c887d";
            c.lineWidth = 1.6;
            c.beginPath(); c.moveTo(sx, sy); c.lineTo(ex, ey); c.stroke();
          }
          c.restore();
        } catch (_) {}
      };
      wBranch.__paWrapped = true;
      window.drawTreeBranch = wBranch;
    }
  }

  function tagUpgCostLines(btn) {
    var spans = btn.querySelectorAll("span");
    for (var i = 0; i < spans.length; i++) {
      var sp = spans[i];
      if (sp.parentElement !== btn) continue;
      var txt = (sp.textContent || "").trim();
      var isCost = txt.indexOf("价格:") === 0 || txt.indexOf("价格公式:") === 0 || txt.indexOf("Cost:") === 0 || txt.indexOf("Cost formula:") === 0;
      if (isCost) {
        setCls(sp, "pa-tmt-cost-line", true);
        var prev = sp.previousSibling;
        while (prev && prev.nodeType === 3 && !(prev.nodeValue || "").trim()) {
          prev = prev.previousSibling;
        }
        if (prev && prev.nodeType === 1 && prev.tagName === "BR") {
          setCls(prev, "pa-tmt-cost-br", true);
        }
      }
    }
  }

  function classifyTmtMetaText() {
    var root = document.querySelector(".col.right") || document.querySelector(".tab.fullWidth");
    if (!root) return;
    // Tag custom display-text ambient stat blocks (e.g. G 生成器's "你有 X GP..." / "你最多拥有 X 生成器")
    var spans = root.querySelectorAll(".instant");
    for (var i = 0; i < spans.length; i++) {
      var sp = spans[i];
      if (sp.closest && sp.closest(".upg, .buyable, .upgBig, .hChallenge, .challenge, .milestone, .milestoneDone, .achievement, .story, .opt")) continue;
      var t = (sp.textContent || "").replace(/\s+/g, " ").trim();
      if (!t || t.length > 140) continue;
      if (t.indexOf("成就:") === 0 || t.indexOf("成就：") === 0 || t.indexOf("Achievements:") === 0) {
        setCls(sp, "pa-tmt-ach-count-dup", true);
        setCls(sp, "pa-tmt-ambient-stat", false);
        setCls(sp, "pa-tmt-sub-callout", false);
      } else if (t.indexOf("你最多拥有") === 0 || t.indexOf("你总共拥有") === 0 || t.indexOf("Your best") === 0 || t.indexOf("You have made a total") === 0) {
        setCls(sp, "pa-tmt-ambient-stat", true);
        setCls(sp, "pa-tmt-sub-callout", false);
        var brs = sp.querySelectorAll("br");
        for (var bi = 0; bi < brs.length; bi++) {
          var sep = document.createElement("span");
          sep.className = "pa-tmt-stat-sep";
          sep.textContent = "·";
          if (brs[bi].parentNode) brs[bi].parentNode.replaceChild(sep, brs[bi]);
        }
      } else if ((t.indexOf("GP") >= 0 && t.indexOf("增幅") >= 0) || (t.indexOf("GP") >= 0 && t.indexOf("boost") >= 0) || (t.indexOf("你有 ") === 0 && t.indexOf("，") >= 0)) {
        setCls(sp, "pa-tmt-sub-callout", true);
        setCls(sp, "pa-tmt-ambient-stat", false);
      }
    }
  }

  // Strictly uniform grid tagging — ZERO span2, ZERO 3-col morph, ZERO height collapse
  function normalizeTmtRows() {
    var rows = document.querySelectorAll(".upgRow");
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var hasCard = !!row.querySelector(".upg, .buyable, .upgBig");
      var hasAch = !!row.querySelector(".achievement");
      var hasReset = !!row.querySelector(".reset");
      if (!hasCard && !hasAch) {
        setCls(row, "pa-tmt-grid", false);
        setCls(row, "pa-tmt-ach-row", false);
        if (!hasReset && row.parentElement && row.parentElement.classList.contains("upgTable")) {
          var text = (row.textContent || "").replace(/\s+/g, "");
          var hasAnyCtrl = !!row.querySelector("button, input, select, a, img, table, canvas, .milestone, .milestoneDone, .hChallenge, .challenge, .story, .barBase, .barBorder");
          setCls(row, "pa-tmt-row-empty", text === "" && !hasAnyCtrl);
        } else {
          setCls(row, "pa-tmt-row-empty", false);
        }
        continue;
      }
      setCls(row, "pa-tmt-row-empty", false);
      setCls(row, "pa-tmt-grid", hasCard);
      setCls(row, "pa-tmt-ach-row", !hasCard);
      var kids = row.children;
      for (var k = 0; k < kids.length; k++) {
        var el = kids[k];
        var keep = hasCard
          ? !!el.querySelector(".upg, .buyable, .upgBig")
          : !!el.querySelector(".achievement");
        setCls(el, "pa-tmt-empty", !keep);
        // Clean up any legacy span classes if ever present
        if (el.classList.contains("pa-tmt-span2")) el.classList.remove("pa-tmt-span2");
      }
      if (hasCard) {
        var cards = row.querySelectorAll(".upg, .buyable, .upgBig");
        for (var c = 0; c < cards.length; c++) {
          tagUpgCostLines(cards[c]);
        }
      }
    }
    classifyTmtMetaText();
  }

  // ---- Achievement Inspector Bar ----
  var selectedAchEl = null;
  function updateAchInspector(el) {
    var bar = document.getElementById("pa-tmt-ach-bar");
    if (!bar) return;
    var titleEl = document.getElementById("pa-tmt-ach-title");
    var statusEl = document.getElementById("pa-tmt-ach-status");
    var descEl = document.getElementById("pa-tmt-ach-desc");
    var isZh = slug === "prestige-tree";
    if (!el || !el.isConnected) {
      var prevSel = document.querySelector(".achievement.pa-ach-selected");
      if (prevSel) {
        el = prevSel;
      } else {
        var earned = document.querySelectorAll(".achievement.bought");
        el = earned.length > 0 ? earned[earned.length - 1] : document.querySelector(".achievement");
      }
    }
    if (!el) return;
    if (selectedAchEl && selectedAchEl !== el) selectedAchEl.classList.remove("pa-ach-selected");
    selectedAchEl = el;
    setCls(el, "pa-ach-selected", true);
    var h = el.querySelector("h3, h2");
    var title = h ? tmtStripHtml(h.textContent) : (isZh ? "成就" : "Achievement");
    var done = el.classList.contains("bought");
    var tip = el.getAttribute("tooltip") || "";
    if (!tip) {
      var ttNode = el.querySelector(".tooltip");
      if (ttNode) tip = ttNode.textContent || "";
    }
    tip = tmtStripHtml(tip);
    setText(titleEl, (done ? "★ " : "") + title);
    setText(statusEl, done ? (isZh ? "已达成" : "Earned") : (isZh ? "未达成" : "Locked"));
    setCls(statusEl, "done", done);
    setText(descEl, tip || (done ? (isZh ? "已完成此成就" : "Completed") : (isZh ? "轻点其他成就查看条件" : "Tap any badge to inspect")));
  }

  function tmtFmtCompact(val) {
    try {
      if (val === undefined || val === null) return "0";
      var n = (typeof val.toNumber === "function") ? val.toNumber() : Number(val);
      if (isFinite(n)) {
        if (Math.abs(n) >= 1e9) return tmtFmtWhole(val);
        if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(1) + "M";
        if (Math.abs(n) >= 1e4) return (n / 1e3).toFixed(1) + "K";
        if (Math.abs(n) >= 1000) return Math.round(n).toLocaleString("en-US");
        if (Math.floor(n) === n) return String(n);
        return n.toFixed(Math.abs(n) < 10 ? 2 : 1);
      }
      return tmtFmtWhole(val);
    } catch (_) { return "0"; }
  }

  function tmtPolishCopy(s) {
    return String(s || "")
      .replace("点数获取基于你已购买的声望升级更快", "已购声望升级越多，点数获取越快")
      .replace("允许最大购买生成器", "解锁生成器一键最大购买")
      .replace("最多生成器加成声望获取", "按最高生成器数量加成声望获取");
  }

  function tmtParseCostNum(costStr) {
    var m = String(costStr || "").replace(/,/g, "").match(/([0-9]+(?:\.[0-9]+)?(?:e[+\-]?[0-9]+)?)/i);
    if (!m) return 0;
    var n = Number(m[1]);
    return isFinite(n) ? n : 0;
  }

  function tmtSetHtml(el, html) {
    if (!el) return;
    if (el.__paH !== html) {
      el.__paH = html;
      el.innerHTML = html;
    }
  }

  function tmtParseUpg(btn, isZh) {
    var clone = btn.cloneNode(true);
    var old = clone.querySelectorAll(".pa-n-upg");
    for (var oi = 0; oi < old.length; oi++) old[oi].remove();
    var h = clone.querySelector("h3, h2");
    var title = h ? h.textContent.replace(/\s+/g, " ").trim() : (isZh ? "升级" : "Upgrade");
    if (h) h.remove();
    var raw = clone.textContent.replace(/\s+/g, " ").trim();
    var stat = "", cost = "", desc = raw;
    var cm = raw.match(/(?:价格|Cost|费用)\s*[:：]\s*(.+)$/i);
    if (cm) {
      cost = cm[1].trim();
      desc = raw.slice(0, cm.index).trim();
    }
    var sm = desc.match(/(?:当前|Currently|Effect|效果)\s*[:：]\s*([+\-x×]?[0-9.,eE+]+[x×%]?)/i);
    if (sm) {
      var sVal = sm[1].trim();
      if (sVal.slice(-1) === "x" || sVal.slice(-1) === "X") sVal = "×" + sVal.slice(0, -1);
      stat = sVal;
      desc = desc.slice(0, sm.index).trim();
    }
    desc = desc.replace(/[。，；.;,]+$/, "").trim() || (isZh ? "基础能力提升" : "Passive boost");
    if (isZh) desc = tmtPolishCopy(desc);
    return { title: title, desc: desc, stat: stat, cost: cost };
  }

  function tmtParseMs(td, isZh) {
    var clone = td.cloneNode(true);
    var old = clone.querySelectorAll(".pa-n-ms, .smallUpg");
    for (var oi = 0; oi < old.length; oi++) old[oi].remove();
    var h = clone.querySelector("h3, h2");
    var title = h ? h.textContent.replace(/\s+/g, " ").trim() : "";
    if (h) h.remove();
    var desc = clone.textContent.replace(/\s+/g, " ").trim().replace(/[。.]$/, "");
    if (isZh) desc = tmtPolishCopy(desc);
    var m = title.match(/(\d+(?:\.\d+)?)/);
    return { title: title, desc: desc, target: m ? Number(m[1]) : 0 };
  }

  function tmtShortTabLabel(id, isZh) {
    if (id === "tree") return isZh ? "星图" : "Tree";
    if (isZh) {
      var zhMap = { p: "声望", b: "增幅器", g: "生成器", t: "时间", e: "增强", s: "空间", a: "成就" };
      if (zhMap[id]) return zhMap[id];
    }
    var t = window.tmp && window.tmp[id];
    if (t) {
      if (t.achievements) return isZh ? "成就" : "Ach";
      var res = tmtStripHtml(t.resource || "");
      if (res && res.length <= 8) return res;
      var sym = tmtStripHtml(t.symbol || "");
      if (sym && sym.length <= 6) return sym;
    }
    return String(id || "").toUpperCase();
  }

  function tmtNodeName(id, isZh) {
    if (isZh) {
      var zhNames = { p: "声望", b: "增幅器", g: "生成器", t: "时间胶囊", e: "增强", s: "空间能量" };
      if (zhNames[id]) return zhNames[id];
    }
    var t = window.tmp && window.tmp[id];
    if (t) {
      var r = tmtStripHtml(t.resource || "");
      if (r && r.length <= 12) return r;
      if (typeof t.name === "string" && t.name.length <= 12) return tmtStripHtml(t.name);
      if (typeof t.tooltip === "string") {
        var tt = tmtStripHtml(t.tooltip);
        if (tt.length > 0 && tt.length <= 12) return tt;
      }
    }
    return String(id || "").toUpperCase();
  }

  function tmtLayerRoot() {
    return document.querySelector(".col.right") || document.querySelector(".tab.fullWidth");
  }

  function ensureTmtChrome() {
    var isZh = slug === "prestige-tree";
    var treeHud = document.getElementById("pa-ns-tree-hud");
    if (!treeHud) {
      treeHud = document.createElement("div");
      treeHud.id = "pa-ns-tree-hud";
      treeHud.innerHTML =
        '<div class="pa-nth-left">' +
          '<div class="pa-nth-lbl">' + (isZh ? "点数" : "POINTS") + '</div>' +
          '<div class="pa-nth-numline"><span id="pa-nth-pts">0</span><span id="pa-nth-rate">+0/s</span></div>' +
        '</div>' +
        '<div class="pa-nth-utils">' +
          '<button type="button" class="pa-n-util" data-fwd="optionWheel">' + (isZh ? "设置" : "Opt") + '</button>' +
          '<button type="button" class="pa-n-util" data-fwd="info">' + (isZh ? "说明" : "Info") + '</button>' +
        '</div>';
      var utils = treeHud.querySelectorAll(".pa-n-util");
      for (var ui = 0; ui < utils.length; ui++) {
        (function (ub) {
          ub.addEventListener("click", function () {
            gpHaptic("select");
            var tgt = document.getElementById(ub.getAttribute("data-fwd"));
            if (tgt) tgt.click();
          });
        })(utils[ui]);
      }
      document.body.appendChild(treeHud);
    }
    var infoBtn = treeHud.querySelector('[data-fwd="info"]');
    if (infoBtn) {
      var hasInfo = !!document.getElementById("info");
      if (infoBtn.style.display !== (hasInfo ? "" : "none")) infoBtn.style.display = hasInfo ? "" : "none";
    }

    var hud = document.getElementById("pa-tmt-hud");
    if (!hud) {
      hud = document.createElement("div");
      hud.id = "pa-tmt-hud";
      hud.innerHTML =
        '<button type="button" id="pa-tmt-back" aria-label="' + (isZh ? "返回" : "Back") + '">←</button>' +
        '<div id="pa-nh-title"></div>' +
        '<div id="pa-nh-pts"></div>';
      var backBtn = hud.querySelector("#pa-tmt-back");
      if (backBtn) {
        backBtn.addEventListener("click", function () {
          gpHaptic("select");
          paClearToast();
          if (typeof window.goBack === "function") {
            try { window.goBack(); } catch (_) { tmtGoTab("none"); }
          } else {
            tmtGoTab("none");
          }
          if (window.player) applyTabBodyFlags(window.player.tab);
          scheduleTmtSync();
        });
      }
      document.body.appendChild(hud);
    } else if (!document.getElementById("pa-nh-title")) {
      var rt = document.createElement("div");
      rt.id = "pa-nh-title";
      var rp = document.createElement("div");
      rp.id = "pa-nh-pts";
      hud.appendChild(rt);
      hud.appendChild(rp);
    }

    var act = document.getElementById("pa-tmt-action");
    if (!act) {
      act = document.createElement("div");
      act.id = "pa-tmt-action";
      act.innerHTML =
        '<div id="pa-na-bar">' +
          '<div class="pa-na-info"><div id="pa-na-main"></div><div id="pa-na-sub"></div></div>' +
          '<button type="button" id="pa-na-btn">' + (isZh ? "立即重置" : "Reset") + '</button>' +
        '</div>';
      var rBtn = act.querySelector("#pa-na-btn");
      if (rBtn) {
        rBtn.addEventListener("click", function () {
          var curId = act.getAttribute("data-pa-layer") || "";
          if (!curId || !window.tmp || !window.tmp[curId]) return;
          var t = window.tmp[curId];
          if (t.canReset && typeof window.doReset === "function") {
            try { window.doReset(curId); } catch (_) {}
            gpHaptic("confirm");
            paTriggerAnim(rBtn, "pa-flash-ok", 180);
            scheduleTmtSync();
          } else {
            gpHaptic("reject");
            paTriggerAnim(rBtn, "pa-shake", 220);
            var m = document.getElementById("pa-na-main");
            var needTxt = m ? m.textContent : "";
            paToast((isZh ? "条件未满足 · " : "Locked · ") + needTxt, "warn");
          }
        });
      }
      document.body.appendChild(act);
    }

    var achBar = document.getElementById("pa-tmt-ach-bar");
    if (!achBar) {
      achBar = document.createElement("div");
      achBar.id = "pa-tmt-ach-bar";
      achBar.innerHTML = '<div id="pa-tmt-ach-card"><div id="pa-tmt-ach-head"><div id="pa-tmt-ach-title"></div><div id="pa-tmt-ach-status"></div></div><div id="pa-tmt-ach-desc"></div></div>';
      document.body.appendChild(achBar);
    }

    var nav = document.getElementById("pa-ns-bar");
    if (!nav) {
      nav = document.createElement("nav");
      nav.id = "pa-ns-bar";
      nav.setAttribute("aria-label", isZh ? "主导航" : "Navigation");
      document.body.appendChild(nav);
    }
    return { treeHud: treeHud, hud: hud, act: act, achBar: achBar, nav: nav };
  }

  function syncTreeNodes(isZh) {
    var p = window.player;
    var treeTab = document.getElementById("treeTab");
    if (treeTab) {
      var empties = treeTab.querySelectorAll(".upgTable, .nodeRow");
      for (var ei = 0; ei < empties.length; ei++) {
        var el = empties[ei];
        var wantHide = !el.querySelector(".treeNode, .treeButton, .smallNode");
        if (wantHide && el.style.display !== "none") el.style.display = "none";
      }
    }
    var nodes = document.querySelectorAll(".treeNode, .treeButton");
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var id = node.id;
      if (!id || !window.tmp || !window.tmp[id]) continue;
      if (node.classList.contains("smallNode")) continue;
      var pal = tmtLayerPalette(id);
      if (node.style.getPropertyValue("--pa-node-accent") !== pal.accent) {
        node.style.setProperty("--pa-node-accent", pal.accent);
      }
      setAttr(node, "data-ns", "1");
      var sh = node.querySelector(":scope > .pa-n-node");
      if (!sh) {
        sh = document.createElement("div");
        sh.className = "pa-n-node";
        sh.innerHTML = '<span class="pa-n-code"></span><span class="pa-n-rdy"></span><div class="pa-n-num"></div><div class="pa-n-name"></div>';
        node.appendChild(sh);
      }
      var locked = node.classList.contains("locked");
      var t = window.tmp[id] || {};
      var sym = tmtStripHtml(t.symbol || id.toUpperCase());
      if (sym.length > 3) sym = id.toUpperCase();
      setText(sh.querySelector(".pa-n-code"), sym.toUpperCase());
      setText(sh.querySelector(".pa-n-name"), tmtNodeName(id, isZh));
      var valTxt = (!locked && p && p[id] && p[id].points !== undefined)
        ? tmtFmtCompact(p[id].points)
        : ((t && t.canReset) ? (isZh ? "可解锁" : "Unlock") : (isZh ? "未解锁" : "Locked"));
      setText(sh.querySelector(".pa-n-num"), valTxt);
    }
  }

  function sysTabTitle(curTab, isZh) {
    if (curTab === "options" || curTab === "options-tab") return isZh ? "设置" : "Options";
    if (curTab === "info" || curTab === "info-tab") return isZh ? "说明" : "Info";
    if (curTab === "help") return isZh ? "帮助" : "Help";
    if (curTab === "changelog" || curTab === "changelog-tab") return isZh ? "更新记录" : "Changelog";
    return curTab;
  }

  function syncTmtMobile() {
    if (!isTmtTreeSlug() || !document.body) return;
    wrapTmtHooks();
    setAttr(document.body, "data-ns", "1");

    var p = window.player;
    var curTab = p ? String(p.tab || "none") : "none";
    var isTree = (curTab === "none" || curTab === "tree" || curTab === "tree-tab" || curTab === "");
    if (window.__PA_TMT_LAST_TAB !== curTab) {
      window.__PA_TMT_LAST_TAB = curTab;
      paClearToast();
      selectedAchEl = null;
      if (typeof window.resizeCanvas === "function") {
        try { window.resizeCanvas(); } catch (_) {}
      }
    }

    var ui = ensureTmtChrome();
    var isZh = slug === "prestige-tree";
    var isLayerTab = !tmtIsSystemId(curTab) && !!(window.tmp && window.tmp[curTab]);
    var tCur = isLayerTab ? window.tmp[curTab] : null;
    var pCur = isLayerTab && p ? p[curTab] : null;
    var hasAct = isLayerTab && tCur && (tCur.type === "normal" || tCur.type === "static");
    var isAch = isLayerTab && tCur && !!tCur.achievements;

    setAttr(document.body, "data-pa-tmt-hud", isTree ? "0" : "1");
    setAttr(document.body, "data-pa-tmt-layer", isLayerTab ? "1" : "0");
    setAttr(document.body, "data-pa-tmt-act", hasAct ? "1" : "0");
    setAttr(document.body, "data-pa-tmt-ach", isAch ? "1" : "0");
    applyLayerPalette(isLayerTab ? curTab : "");

    if (p && p.points !== undefined) {
      setText(document.getElementById("pa-nth-pts"), tmtFmtCompact(p.points));
      var gen = 0;
      try { gen = (typeof window.getPointGen === "function") ? window.getPointGen() : 0; } catch (_) {}
      setText(document.getElementById("pa-nth-rate"), "+" + tmtFmtCompact(gen) + "/s");
    }

    var layerRoot = tmtLayerRoot();

    if (!isTree) {
      var titleStr = "";
      var ptsStr = "";
      if (isLayerTab && tCur) {
        if (isAch) {
          var earnedN = (pCur && Array.isArray(pCur.achievements)) ? pCur.achievements.length : document.querySelectorAll(".achievement.bought").length;
          var totalN = document.querySelectorAll(".achievement").length;
          var achRatio = layerRoot ? (layerRoot.textContent || "").match(/(\d+)\s*\/\s*(\d+)/) : null;
          titleStr = isZh ? "成就图鉴" : "Achievements";
          if (achRatio) ptsStr = (isZh ? "已达成 " : "Earned ") + achRatio[1] + "/" + achRatio[2];
          else if (totalN > 0) ptsStr = (isZh ? "已达成 " : "Earned ") + earnedN + "/" + totalN;
        } else {
          var resTitle = tmtStripHtml(tCur.resource || tCur.name || tCur.symbol || curTab.toUpperCase());
          titleStr = resTitle;
          if (p && p.points !== undefined) {
            ptsStr = tmtFmtCompact(p.points) + (isZh ? " 点数" : " pts");
          }
        }
      } else {
        titleStr = sysTabTitle(curTab, isZh);
      }
      setText(document.getElementById("pa-nh-title"), titleStr);
      setText(document.getElementById("pa-nh-pts"), ptsStr);
    }

    // Hero scorewell ONLY on non-achievement layer tabs
    var existingHero = document.getElementById("pa-ns-hero");
    if (isLayerTab && !isAch && layerRoot && pCur && tCur && tCur.resource) {
      var hero = existingHero;
      if (!hero || hero.parentElement !== layerRoot) {
        if (hero) hero.remove();
        hero = document.createElement("div");
        hero.id = "pa-ns-hero";
        hero.innerHTML =
          '<div class="pa-nh-big"><span class="pa-nh-val"></span><span class="pa-nh-unit"></span></div>' +
          '<div class="pa-nh-side"><span class="pa-nh-side-hi"></span><span class="pa-nh-side-lo"></span></div>';
        layerRoot.insertBefore(hero, layerRoot.firstChild);
      }
      var resName = tmtStripHtml(tCur.resource || "");
      setText(hero.querySelector(".pa-nh-val"), tmtFmtCompact(pCur.points));
      setText(hero.querySelector(".pa-nh-unit"), resName);
      if (slug === "prestige-tree" && curTab === "g") {
        var effStr = tmtStripHtml(tCur.effectDescription || "").replace("/sec", "/s").replace(/^生成\s*/, "+");
        var gp = pCur.power !== undefined ? tmtFmtCompact(pCur.power) : "0";
        var boostStr = "1";
        if (tCur.powerEff !== undefined && tCur.powerEff !== null) {
          boostStr = tmtFmtCompact(tCur.powerEff);
        } else {
          var bm = (layerRoot.textContent || "").replace(/\s+/g, " ").match(/增幅点数获取\s*([0-9.,eE+]+)x?/);
          if (bm) boostStr = bm[1];
        }
        setText(hero.querySelector(".pa-nh-side-hi"), effStr || "+0 GP/s");
        setText(hero.querySelector(".pa-nh-side-lo"), gp + " 能量(GP) · ×" + boostStr);
      } else {
        var upgBought = Array.isArray(pCur.upgrades) ? pCur.upgrades.length : 0;
        var upgTotal = tCur.upgrades ? Object.keys(tCur.upgrades).filter(function (k) { return /^\d+$/.test(k); }).length : 0;
        var effDesc = tCur.effectDescription ? tmtStripHtml(tCur.effectDescription) : "";
        if (effDesc && effDesc.length <= 24) {
          setText(hero.querySelector(".pa-nh-side-hi"), effDesc);
        } else if (upgTotal > 0) {
          setText(hero.querySelector(".pa-nh-side-hi"), (isZh ? "已购 " : "Owned ") + upgBought + "/" + upgTotal);
        } else {
          setText(hero.querySelector(".pa-nh-side-hi"), (isZh ? "已购 " : "Owned ") + upgBought);
        }
        var bestVal = pCur.best !== undefined ? tmtFmtCompact(pCur.best) : tmtFmtCompact(pCur.points);
        setText(hero.querySelector(".pa-nh-side-lo"), (isZh ? "最高 " : "Best ") + bestVal);
      }
      // Hide ONLY leaf duplicate top-of-layer text spans (never container divs!)
      var rawSpans = layerRoot.querySelectorAll("span.instant");
      for (var ri = 0; ri < rawSpans.length; ri++) {
        var sp = rawSpans[ri];
        if (sp.closest && sp.closest(".upg, .buyable, .upgBig, .milestone, .milestoneDone, .achievement, #pa-ns-hero")) continue;
        if (sp.querySelector(".upg, .upgTable, .milestone, .milestoneDone, table, button")) continue;
        var tx = (sp.textContent || "").replace(/\s+/g, " ").trim();
        if (tx.length > 0 && tx.length <= 140 && (
          tx.indexOf("你有 ") === 0 ||
          tx.indexOf("你最多拥有") === 0 ||
          tx.indexOf("你总共拥有") === 0 ||
          tx.indexOf("GP，增幅") >= 0 ||
          tx.indexOf("You have ") === 0 ||
          tx.indexOf("Your best ") === 0 ||
          tx.indexOf("You have made a total") === 0
        )) {
          setCls(sp, "pa-hidden-raw", true);
        }
      }
    } else if (existingHero) {
      existingHero.remove();
    }

    // Slim flat reset dock
    if (hasAct && tCur) {
      setAttr(ui.act, "data-pa-layer", curTab);
      var rBtn = document.getElementById("pa-na-btn");
      var can = !!tCur.canReset;
      var resL = tmtStripHtml(tCur.resource || "");
      var baseRes = tmtStripHtml(tCur.baseResource || "");
      var baseAmt = tCur.baseAmount;
      var nextAt = (tCur.type === "static" && tCur.nextAtDisp !== undefined) ? tCur.nextAtDisp : tCur.nextAt;
      var am = "", as = "";
      if (can) {
        var gainNum = tCur.resetGain ? tmtFmtCompact(tCur.resetGain) : "0";
        am = (isZh ? "重置 +" : "Reset +") + gainNum + (resL ? " " + resL : "");
        if (isZh && curTab === "g" && pCur) {
          var curBestN = pCur.best ? (typeof pCur.best.toNumber === "function" ? pCur.best.toNumber() : Number(pCur.best)) : 0;
          var addN = tCur.resetGain ? (typeof tCur.resetGain.toNumber === "function" ? tCur.resetGain.toNumber() : Number(tCur.resetGain)) : 0;
          var nextBest = Math.floor(curBestN + addN);
          var nextMsTarget = 0;
          if (layerRoot) {
            var pendingMs = layerRoot.querySelectorAll(".milestone:not(.milestoneDone)");
            for (var pmi = 0; pmi < pendingMs.length; pmi++) {
              var pmh = pendingMs[pmi].querySelector(".pa-nms-t, h3, h2");
              var pmMatch = pmh ? (pmh.textContent || "").match(/(\d+)/) : null;
              var pmVal = pmMatch ? Number(pmMatch[1]) : 0;
              if (pmVal > curBestN && (!nextMsTarget || pmVal < nextMsTarget)) nextMsTarget = pmVal;
            }
          }
          as = nextMsTarget > 0
            ? ("最高 " + Math.floor(curBestN) + "→" + nextBest + " · 下个里程碑 " + nextMsTarget)
            : ("最高 " + Math.floor(curBestN) + "→" + nextBest + " 生成器");
        } else {
          as = isZh ? "保留已解锁层级" : "Keeps unlocked layers";
        }
      } else {
        var target = nextAt ? nextAt : tCur.requires;
        am = (isZh ? "需要 " : "Req ") + (target !== undefined ? tmtFmtCompact(target) : "?") + (baseRes ? " " + baseRes : "");
        as = (baseAmt !== undefined ? tmtFmtCompact(baseAmt) : "0") + " / " + (target !== undefined ? tmtFmtCompact(target) : "?");
      }
      setCls(rBtn, "can", can);
      setCls(rBtn, "locked", !can);
      setText(rBtn, can ? (isZh ? "立即重置" : "Reset") : (isZh ? "未就绪" : "Locked"));
      setText(document.getElementById("pa-na-main"), am);
      setText(document.getElementById("pa-na-sub"), as);
    }

    if (isTree) syncTreeNodes(isZh);
    normalizeTmtRows();

    // Milestones (Scheme B flat progress rows; keep .smallUpg intact!)
    if (isLayerTab && !isAch && layerRoot) {
      var curAmt = (pCur && pCur.best !== undefined)
        ? (typeof pCur.best.toNumber === "function" ? pCur.best.toNumber() : Number(pCur.best))
        : ((pCur && pCur.points !== undefined) ? (typeof pCur.points.toNumber === "function" ? pCur.points.toNumber() : Number(pCur.points)) : 0);
      if (!isFinite(curAmt)) curAmt = 0;
      var msCells = layerRoot.querySelectorAll(".milestone, .milestoneDone");
      for (var mi = 0; mi < msCells.length; mi++) {
        var td = msCells[mi];
        setAttr(td, "data-ns", "1");
        var minfo = tmtParseMs(td, isZh);
        var done = td.classList.contains("milestoneDone");
        var tgt = minfo.target > 0 ? minfo.target : 1;
        var mpct = done ? 100 : Math.min(100, Math.max(0, Math.round((curAmt / tgt) * 100)));
        var msh = td.querySelector(":scope > .pa-n-ms");
        if (!msh) {
          msh = document.createElement("div");
          msh.className = "pa-n-ms";
          msh.innerHTML =
            '<div class="pa-nms-txt"><div class="pa-nms-t"></div><div class="pa-nms-d"></div></div>' +
            '<div class="pa-nms-frac"></div>' +
            '<div class="pa-nms-bar"><div class="pa-nms-fill"></div></div>';
          td.appendChild(msh);
        }
        setText(msh.querySelector(".pa-nms-t"), minfo.title);
        setText(msh.querySelector(".pa-nms-d"), minfo.desc);
        setText(msh.querySelector(".pa-nms-frac"), done ? (isZh ? "完成" : "Done") : (Math.min(Math.floor(curAmt), tgt) + "/" + tgt));
        var mfl = msh.querySelector(".pa-nms-fill");
        if (mfl && mfl.style.width !== mpct + "%") mfl.style.width = mpct + "%";
      }

      // Upgrades (Scheme B flat matte rows; zero border-left, zero icon squares!)
      var curPts = (pCur && pCur.points !== undefined)
        ? (typeof pCur.points.toNumber === "function" ? pCur.points.toNumber() : Number(pCur.points))
        : 0;
      if (!isFinite(curPts)) curPts = 0;
      var upgBtns = layerRoot.querySelectorAll(".upg");
      for (var bi = 0; bi < upgBtns.length; bi++) {
        var ub = upgBtns[bi];
        setAttr(ub, "data-ns", "1");
        var uinfo = tmtParseUpg(ub, isZh);
        var ush = ub.querySelector(":scope > .pa-n-upg");
        if (!ush) {
          ush = document.createElement("div");
          ush.className = "pa-n-upg";
          ush.innerHTML =
            '<div class="pa-nu-left"><div class="pa-nu-top"><span class="pa-nu-title"></span><span class="pa-nu-stat"></span></div><div class="pa-nu-desc"></div></div>' +
            '<div class="pa-nu-act"></div>';
          ub.appendChild(ush);
        }
        setText(ush.querySelector(".pa-nu-title"), uinfo.title);
        setText(ush.querySelector(".pa-nu-stat"), uinfo.stat);
        setText(ush.querySelector(".pa-nu-desc"), uinfo.desc);
        var actEl = ush.querySelector(".pa-nu-act");
        if (ub.classList.contains("bought")) {
          tmtSetHtml(actEl, "<span>" + (isZh ? "已购" : "Owned") + "</span>");
        } else if (ub.classList.contains("can")) {
          tmtSetHtml(actEl, "<span>" + (isZh ? "花 " : "Buy ") + (uinfo.cost || (isZh ? "购买" : "Now")) + "</span>");
        } else {
          var cNum = tmtParseCostNum(uinfo.cost);
          var pct = cNum > 0 ? Math.min(99, Math.max(4, Math.round((curPts / cNum) * 100))) : 0;
          tmtSetHtml(
            actEl,
            '<span class="pa-nu-txt">' + (isZh ? "需 " : "Need ") + (uinfo.cost || (isZh ? "资源" : "Res")) + '</span>' +
            '<span class="pa-nu-sub">' + pct + '%</span>' +
            '<span class="pa-nu-prog"><span class="pa-nu-prog-fill" style="width:' + pct + '%"></span></span>'
          );
        }
      }
    }

    if (isAch) updateAchInspector(selectedAchEl);
    if (hasActiveGameNotification()) paClearToast();

    // Slim text-first bottom game tab strip (#pa-ns-bar, ready mark anchored top-right!)
    var ids = tmtLayerIds();
    var mainTabs = ["tree"];
    var sideTabs = [];
    for (var ii = 0; ii < ids.length; ii++) {
      var id = ids[ii];
      if (!tmtIsLayerVisible(id)) continue;
      var t = window.tmp[id] || {};
      var isSide = t.row === "side" || t.row === "otherside";
      if (!tmtIsLayerUnlocked(id)) continue;
      if (isSide) {
        if (t.achievements) sideTabs.push(id);
      } else {
        mainTabs.push(id);
      }
    }
    var tabs = mainTabs.concat(sideTabs);
    var tabKey = tabs.map(function (lid) { return lid + ":" + tmtShortTabLabel(lid, isZh); }).join(",");
    var nsBar = ui.nav;
    if (nsBar.getAttribute("data-pa-tabs") !== tabKey) {
      nsBar.setAttribute("data-pa-tabs", tabKey);
      nsBar.innerHTML = tabs.map(function (lid) {
        var pal = tmtLayerPalette(lid);
        var accent = lid === "tree" ? "#efe8d6" : pal.accent;
        return '<button type="button" class="pa-ns-tab" data-pa-layer="' + lid + '" style="--pa-tab-accent:' + accent + '"><span class="pa-ns-mark"></span><span>' + tmtShortTabLabel(lid, isZh) + '</span></button>';
      }).join("");
      var tBtns = nsBar.querySelectorAll(".pa-ns-tab");
      for (var ti = 0; ti < tBtns.length; ti++) {
        (function (tb) {
          tb.addEventListener("click", function () {
            var lid = tb.getAttribute("data-pa-layer") || "tree";
            gpHaptic("select");
            tmtGoTab(lid === "tree" ? "none" : lid);
          });
        })(tBtns[ti]);
      }
    }
    setAttr(nsBar, "data-scroll", tabs.length > 6 ? "1" : "0");
    var barBtns = nsBar.querySelectorAll(".pa-ns-tab");
    for (var ni = 0; ni < barBtns.length; ni++) {
      var nb = barBtns[ni];
      var lid = nb.getAttribute("data-pa-layer") || "tree";
      var active = (lid === "tree" && isTree) || curTab === lid;
      var ready = lid !== "tree" && !(window.tmp && window.tmp[lid] && window.tmp[lid].achievements) && tmtLayerReady(lid);
      setCls(nb, "active", active);
      setCls(nb, "ready", ready && !active);
    }
  }

  var tmtSyncRaf = false;
  function scheduleTmtSync() {
    if (tmtSyncRaf) return;
    tmtSyncRaf = true;
    var run = function () {
      tmtSyncRaf = false;
      try { syncTmtMobile(); } catch (_) {}
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
    else setTimeout(run, 16);
  }

  function initTmtTapFeedback() {
    if (window.__PA_TMT_TAP_BOUND) return;
    window.__PA_TMT_TAP_BOUND = true;
    document.addEventListener("click", function (e) {
      var ach = e.target && e.target.closest ? e.target.closest(".achievement") : null;
      if (ach) {
        gpHaptic("select");
        updateAchInspector(ach);
        return;
      }
      var btn = e.target && e.target.closest ? e.target.closest(".upg, .buyable, .upgBig, .treeNode, .treeButton, .smallNode") : null;
      if (!btn) return;
      var isZh = slug === "prestige-tree";
      if (btn.classList.contains("treeNode") || btn.classList.contains("treeButton") || btn.classList.contains("smallNode")) {
        if (btn.classList.contains("locked")) {
          gpHaptic("reject");
          paTriggerAnim(btn, "pa-shake", 220);
          var tip = btn.getAttribute("tooltip");
          if (tip) paToast(tmtStripHtml(tip), "warn");
        } else {
          gpHaptic("select");
        }
        return;
      }
      if (btn.classList.contains("bought")) {
        gpHaptic("select");
        return;
      }
      if (btn.classList.contains("locked") || btn.classList.contains("plocked")) {
        gpHaptic("reject");
        paTriggerAnim(btn, "pa-shake", 220);
        var costEl = btn.querySelector(".pa-nu-txt, .pa-tmt-cost-line");
        var costTxt = costEl ? tmtStripHtml(costEl.textContent) : "";
        paToast((isZh ? "资源不足" : "Not enough") + (costTxt ? " · " + costTxt : ""), "warn");
      } else if (btn.classList.contains("can")) {
        var prevTxt = btn.textContent || "";
        setTimeout(function () {
          if (btn.classList.contains("bought") || (btn.textContent || "") !== prevTxt) {
            gpHaptic("confirm");
            paTriggerAnim(btn, "pa-flash-ok", 180);
          }
          scheduleTmtSync();
        }, 20);
      }
    }, true);
  }

  function initTmtMobile() {
    if (!document.body) return;
    initPressFeedback();
    initTmtTapFeedback();
    wrapTmtHooks();
    syncTmtMobile();
    var appEl = document.getElementById("app");
    if (appEl && !window.__PA_TMT_OBS && typeof MutationObserver !== "undefined") {
      var obs = new MutationObserver(function () {
        scheduleTmtSync();
      });
      obs.observe(appEl, { childList: true, subtree: true });
      window.__PA_TMT_OBS = obs;
    }
    if (window.__PA_TMT_BOUND) return;
    window.__PA_TMT_BOUND = true;
    document.addEventListener("click", function () {
      scheduleTmtSync();
      setTimeout(function () {
        if (typeof window.resizeCanvas === "function") {
          try { window.resizeCanvas(); } catch (_) {}
        }
        scheduleTmtSync();
      }, 60);
    });
    window.__PA_TMT_TIMER = setInterval(function () {
      try { syncTmtMobile(); } catch (_) {}
    }, 200);
  }

  function syncAdarkroom() {
    var scrim = document.getElementById("pa-adr-scrim");
    if (scrim) {
      var hasEvent = !!document.getElementById("event");
      if (hasEvent !== scrim.classList.contains("open")) {
        scrim.classList.toggle("open", hasEvent);
      }
    }

    var menuSpans = document.querySelectorAll(".menu span");
    for (var i = 0; i < menuSpans.length; i++) {
      var sp = menuSpans[i];
      var txt = (sp.textContent || "").trim().toLowerCase();
      if (txt === "github." || txt === "github" || txt === "share." || txt === "share" || txt === "分享") {
        if (!sp.classList.contains("pa-adr-hide-menu")) {
          sp.classList.add("pa-adr-hide-menu");
        }
      }
    }

    var sc = document.getElementById("storesContainer");
    var main = document.getElementById("main");
    var ls = document.getElementById("locationSlider");
    if (sc && main && ls && sc.parentElement !== main) {
      main.insertBefore(sc, ls.nextSibling);
    }

    var eng = window.Engine;
    if (eng && eng.travelTo && !eng.travelTo.__paWrapped) {
      var origTravel = eng.travelTo;
      var wrapped = function () {
        var r = origTravel.apply(this, arguments);
        try { syncAdarkroom(); } catch (_) {}
        setTimeout(syncAdarkroom, 50);
        return r;
      };
      wrapped.__paWrapped = true;
      eng.travelTo = wrapped;
    }

    var active = eng && eng.activeModule;
    var outerKids = document.querySelectorAll("#outerSlider > div");
    var targetOuter = null;
    if (active && window.World && active === window.World) {
      targetOuter = document.getElementById("worldPanel");
    } else if (active && window.Space && active === window.Space) {
      targetOuter = document.getElementById("spacePanel");
    } else {
      targetOuter = main;
    }
    if (targetOuter && outerKids.length > 0) {
      for (var o = 0; o < outerKids.length; o++) {
        var shouldOuter = outerKids[o] === targetOuter;
        if (shouldOuter !== outerKids[o].classList.contains("pa-adr-outer-active")) {
          outerKids[o].classList.toggle("pa-adr-outer-active", shouldOuter);
        }
      }
    }

    if (targetOuter === main) {
      var locs = document.querySelectorAll("#locationSlider > .location");
      var targetLoc = (active && active.panel && active.panel[0]) || document.getElementById("roomPanel") || locs[0];
      if (targetLoc && locs.length > 0) {
        for (var l = 0; l < locs.length; l++) {
          var shouldLoc = locs[l] === targetLoc;
          if (shouldLoc !== locs[l].classList.contains("pa-adr-loc-active")) {
            locs[l].classList.toggle("pa-adr-loc-active", shouldLoc);
          }
        }
      }
    }
  }

  function initAdarkroomMobile() {
    if (!document.body) return;
    if (!document.getElementById("pa-adr-scrim")) {
      var scrim = document.createElement("div");
      scrim.id = "pa-adr-scrim";
      document.body.appendChild(scrim);
    }
    syncAdarkroom();
    var wrapper = document.getElementById("wrapper");
    if (wrapper && !window.__PA_ADR_OBS && typeof MutationObserver !== "undefined") {
      var obs = new MutationObserver(function () {
        syncAdarkroom();
      });
      obs.observe(wrapper, { childList: true, subtree: true });
      window.__PA_ADR_OBS = obs;
    }
    if (!window.__PA_ADR_TIMER) {
      window.__PA_ADR_TIMER = setInterval(syncAdarkroom, 350);
    }
  }

  function mountAdarkroomDpad() {
    if (!document.body || document.getElementById("pa-adr-dpad")) return;
    var pad = document.createElement("div");
    pad.id = "pa-adr-dpad";
    pad.style.display = "none";
    var layout = [
      null, ["▲", "ArrowUp", 38], null,
      ["◀", "ArrowLeft", 37], ["▼", "ArrowDown", 40], ["▶", "ArrowRight", 39]
    ];
    function fireKey(type, key, code) {
      try {
        var ev = new KeyboardEvent(type, { key: key, code: key, keyCode: code, which: code, bubbles: true, cancelable: true });
        try {
          Object.defineProperty(ev, "keyCode", { get: function () { return code; } });
          Object.defineProperty(ev, "which", { get: function () { return code; } });
        } catch (_) {}
        (document.body || document).dispatchEvent(ev);
      } catch (_) {}
    }
    layout.forEach(function (spec) {
      if (!spec) {
        var sp = document.createElement("div");
        pad.appendChild(sp);
        return;
      }
      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = spec[0];
      btn.setAttribute("aria-label", spec[1]);
      var down = false;
      var onDown = function (e) {
        e.preventDefault();
        if (down) return;
        down = true;
        fireKey("keydown", spec[1], spec[2]);
      };
      var onUp = function (e) {
        if (!down) return;
        e.preventDefault();
        down = false;
        fireKey("keyup", spec[1], spec[2]);
      };
      btn.addEventListener("pointerdown", onDown);
      btn.addEventListener("pointerup", onUp);
      btn.addEventListener("pointercancel", onUp);
      btn.addEventListener("pointerleave", onUp);
      btn.addEventListener("touchstart", onDown, { passive: false });
      btn.addEventListener("touchend", onUp, { passive: false });
      btn.addEventListener("touchcancel", onUp, { passive: false });
      pad.appendChild(btn);
    });
    document.body.appendChild(pad);
    setInterval(function () {
      var active = window.Engine && window.Engine.activeModule;
      var show = !!(active && ((window.World && active === window.World) || (window.Space && active === window.Space)));
      pad.style.display = show ? "grid" : "none";
    }, 500);
  }

  function initMobileSwitcher() {
    if (!mobileFit || !document.body) return;
    if (slug === "gooboo") ensureGoobooDark();
    if (window.innerWidth > 760) return;
    if (slug === "adarkroom") {
      mountAdarkroomDpad();
      initAdarkroomMobile();
    } else if (slug === "cookieclicker") {
      applyCookieClickerReset();
      mountTabBar(
        [["left", "饼干"], ["right", "商店"], ["middle", "建筑"]],
        "left",
        applyCookieClickerReset
      );
      try { window.dispatchEvent(new Event("resize")); } catch (_) {}
    } else if (slug === "kittens") {
      mountTabBar(
        [["mid", "营火"], ["left", "资源"], ["right", "日志"]],
        "mid"
      );
    } else if (slug === "trimps") {
      mountTabBar(
        [["buy", "建筑"], ["battle", "战斗"], ["res", "资源"]],
        "buy"
      );
    } else if (slug === "evolve") {
      mountTabBar(
        [["main", "文明"], ["res", "资源"], ["log", "日志"]],
        "main"
      );
    } else if (isTmtTreeSlug()) {
      initTmtMobile();
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    initMobileSwitcher();
    setTimeout(initMobileSwitcher, 400);
    setTimeout(initMobileSwitcher, 1200);
    if (slug === "gooboo" && mobileFit) {
      setTimeout(ensureGoobooDark, 150);
      setTimeout(ensureGoobooDark, 800);
      setTimeout(ensureGoobooDark, 2000);
    }
    if (slug === "cookieclicker" && mobileFit && window.innerWidth <= 760) {
      setTimeout(applyCookieClickerReset, 500);
      setTimeout(applyCookieClickerReset, 1500);
      setTimeout(applyCookieClickerReset, 3000);
    }
  });

  // Lifecycle flushes
  window.addEventListener("pagehide", function () { flushNow(true); });
  window.addEventListener("beforeunload", function () { flushNow(true); });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") flushNow(true);
  });

  // Explicit hooks invoked by Pion Arcade native overlay menu
  window.__GP_FLUSH = function () {
    flushNow(true);
    return true;
  };
  window.__GP_EXPORT = function () {
    var payload = JSON.stringify({ gp_slug: slug, version: 1, data: snapshot() });
    postHost({ type: "export", slug: slug, payload: payload });
    return payload;
  };
  window.__GP_IMPORT = function (obj) {
    try {
      var parsed = (typeof obj === "string") ? JSON.parse(obj) : obj;
      var data = (parsed && parsed.data && typeof parsed.data === "object") ? parsed.data : parsed;
      if (!data || typeof data !== "object") return false;
      mem = Object.create(null);
      var ks = Object.keys(data);
      for (var j = 0; j < ks.length; j++) {
        if (data[ks[j]] !== undefined && data[ks[j]] !== null) {
          mem[ks[j]] = String(data[ks[j]]);
        }
      }
      flushNow(true);
      location.reload();
      return true;
    } catch (e) {
      postHost({ type: "error", slug: slug, msg: "import: " + String(e) });
      return false;
    }
  };
  window.__GP_RESET = function () {
    mem = Object.create(null);
    flushNow(true);
    location.reload();
    return true;
  };

  window.addEventListener("error", function (ev) {
    var msg = ev && ev.message ? String(ev.message) : "error";
    if (msg.indexOf("Script error") === 0) return;
    postHost({ type: "error", slug: slug, msg: msg + (ev.filename ? " @" + ev.filename + ":" + ev.lineno : "") });
  });
  window.addEventListener("unhandledrejection", function (ev) {
    var r = ev && ev.reason ? String(ev.reason) : "rejection";
    postHost({ type: "error", slug: slug, msg: "reject: " + r });
  });

  document.addEventListener("DOMContentLoaded", function () {
    postHost({ type: "ready", slug: slug, title: document.title || "" });
  });
})();
