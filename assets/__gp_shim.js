/* Pion Arcade universal offline game runtime shim (/__gp/shim.js) — r6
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
      root.style.backgroundColor = "#000000";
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

  // ---- Per-layer OLED-calibrated accent palettes (zero neon glare, distinct identity) ----
  var PT_PALETTES = {
    p:  { accent: "#2dd4bf", btn: "#0f766e", soft: "#0a1c1b", border: "rgba(45, 212, 191, 0.42)" },
    b:  { accent: "#818cf8", btn: "#4338ca", soft: "#121528", border: "rgba(129, 140, 248, 0.44)" },
    g:  { accent: "#4ade80", btn: "#15803d", soft: "#0b1e14", border: "rgba(74, 222, 128, 0.42)" },
    t:  { accent: "#38bdf8", btn: "#0369a1", soft: "#0a1924", border: "rgba(56, 189, 248, 0.42)" },
    e:  { accent: "#e879f9", btn: "#a21caf", soft: "#1e0f24", border: "rgba(232, 121, 249, 0.42)" },
    s:  { accent: "#fbbf24", btn: "#b45309", soft: "#1f1809", border: "rgba(251, 191, 36, 0.42)" },
    a:  { accent: "#eab308", btn: "#a16207", soft: "#1c1608", border: "rgba(234, 179, 8, 0.46)" }
  };

  var DEFAULT_PALETTE = {
    accent: "#38bdf8",
    btn: "#0369a1",
    soft: "#0a1924",
    border: "rgba(56, 189, 248, 0.40)"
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
    var sat = hsl[1] < 16 ? 20 : Math.min(72, Math.max(46, hsl[1]));
    return {
      accent: hslToRgba(hue, sat, 62),
      btn: hslToRgba(hue, Math.min(68, sat), 34),
      soft: hslToRgba(hue, Math.min(52, sat), 11),
      border: hslToRgba(hue, sat, 58, 0.42)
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
          if (s.width === 0 || e.width === 0) return;
          var c = window.ctx;
          c.save();
          c.lineWidth = 2.5;
          c.lineCap = "round";
          c.strokeStyle = "rgba(148, 163, 184, 0.38)";
          c.beginPath();
          c.moveTo(s.left + s.width / 2, s.top + s.height / 2);
          c.lineTo(e.left + e.width / 2, e.top + e.height / 2);
          c.stroke();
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

  function ensureTmtChrome() {
    var hud = document.getElementById("pa-tmt-hud");
    if (!hud) {
      hud = document.createElement("div");
      hud.id = "pa-tmt-hud";
      hud.innerHTML = '<button type="button" id="pa-tmt-back" aria-label="返回">←</button><div id="pa-tmt-hud-main"></div><div id="pa-tmt-hud-sub"></div>';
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
    }
    var act = document.getElementById("pa-tmt-action");
    if (!act) {
      act = document.createElement("div");
      act.id = "pa-tmt-action";
      var btn = document.createElement("button");
      btn.type = "button";
      btn.id = "pa-tmt-action-btn";
      btn.innerHTML = '<span id="pa-tmt-act-main"></span><span id="pa-tmt-act-sub"></span><span id="pa-tmt-act-bar"></span>';
      btn.addEventListener("click", function () {
        var curId = act.getAttribute("data-pa-layer") || "";
        if (!curId || !window.tmp || !window.tmp[curId]) return;
        var t = window.tmp[curId];
        var isZh = slug === "prestige-tree";
        if (t.canReset && typeof window.doReset === "function") {
          try { window.doReset(curId); } catch (_) {}
          gpHaptic("confirm");
          paTriggerAnim(btn, "pa-flash-ok", 180);
          scheduleTmtSync();
        } else {
          gpHaptic("reject");
          paTriggerAnim(btn, "pa-shake", 220);
          var m = document.getElementById("pa-tmt-act-main");
          var needTxt = m ? m.textContent : "";
          paToast((isZh ? "条件未满足 · " : "Locked · ") + needTxt, "warn");
        }
      });
      act.appendChild(btn);
      document.body.appendChild(act);
    }
    var achBar = document.getElementById("pa-tmt-ach-bar");
    if (!achBar) {
      achBar = document.createElement("div");
      achBar.id = "pa-tmt-ach-bar";
      achBar.innerHTML = '<div id="pa-tmt-ach-card"><div id="pa-tmt-ach-head"><div id="pa-tmt-ach-title"></div><div id="pa-tmt-ach-status"></div></div><div id="pa-tmt-ach-desc"></div></div>';
      document.body.appendChild(achBar);
    }
    var nav = document.getElementById("pa-tmt-nav");
    if (!nav) {
      nav = document.createElement("div");
      nav.id = "pa-tmt-nav";
      nav.setAttribute("role", "navigation");
      nav.setAttribute("aria-label", "层级导航");
      nav.addEventListener("scroll", function () { updateNavScrollFade(nav); }, { passive: true });
      document.body.appendChild(nav);
    }
    return { hud: hud, act: act, achBar: achBar, nav: nav };
  }

  function updateNavScrollFade(nav) {
    if (!nav) return;
    var sl = nav.scrollLeft || 0;
    var maxScroll = Math.max(0, (nav.scrollWidth || 0) - (nav.clientWidth || 0));
    setAttr(nav, "data-scroll-l", sl > 4 ? "1" : "0");
    setAttr(nav, "data-scroll-r", (maxScroll - sl) > 4 ? "1" : "0");
  }

  function syncTreeNodes() {
    var nodes = document.querySelectorAll(".treeNode, .treeButton, .smallNode");
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var id = node.id;
      if (!id || !window.tmp || !window.tmp[id]) continue;
      var t = window.tmp[id];
      var pal = tmtLayerPalette(id);
      if (node.style.getPropertyValue("--pa-node-accent") !== pal.accent) {
        node.style.setProperty("--pa-node-accent", pal.accent);
        node.style.setProperty("--pa-node-soft", pal.soft);
        node.style.setProperty("--pa-node-border", pal.border);
      }
      if (!node.classList.contains("smallNode")) {
        var name = tmtStripHtml(t.resource || "");
        if (!name && typeof t.tooltip === "string") {
          var tt = tmtStripHtml(t.tooltip);
          if (tt.length > 0 && tt.length <= 5) name = tt;
        }
        if (name && name.length <= 6) {
          setAttr(node, "data-pa-name", name);
        }
      }
    }
  }

  function syncTmtEffect(layerId, isLayerTab) {
    var root = document.querySelector(".col.right") || document.querySelector(".tab.fullWidth");
    var effBar = document.getElementById("pa-tmt-effect");
    if (!root) return;
    var effText = "";
    // NEVER slice raw text at "," — ONLY read explicit tmp[layerId].effectDescription!
    if (isLayerTab && layerId && window.tmp && window.tmp[layerId]) {
      var td = window.tmp[layerId].effectDescription;
      if (td !== undefined && td !== null && td !== "") {
        effText = tmtStripHtml(td);
      }
    }
    if (effText) {
      if (!effBar) {
        effBar = document.createElement("div");
        effBar.id = "pa-tmt-effect";
        root.insertBefore(effBar, root.firstChild);
      } else if (effBar.parentElement !== root) {
        root.insertBefore(effBar, root.firstChild);
      }
      setText(effBar, effText);
      if (effBar.style.display !== "block") effBar.style.display = "block";
    } else if (effBar && effBar.style.display !== "none") {
      effBar.style.display = "none";
    }
  }

  function sysTabTitle(curTab, isZh) {
    if (curTab === "options" || curTab === "options-tab") return isZh ? "选项" : "Options";
    if (curTab === "info" || curTab === "info-tab") return isZh ? "信息" : "Info";
    if (curTab === "help") return isZh ? "帮助" : "Help";
    if (curTab === "changelog" || curTab === "changelog-tab") return isZh ? "更新记录" : "Changelog";
    return curTab;
  }

  function syncTmtMobile() {
    if (!isTmtTreeSlug() || !document.body) return;
    wrapTmtHooks();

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

    if (!isTree) {
      var hMain = document.getElementById("pa-tmt-hud-main");
      var hSub = document.getElementById("pa-tmt-hud-sub");
      var mainStr = "";
      var subStr = "";
      if (isLayerTab && tCur) {
        if (isAch) {
          var earnedN = (pCur && Array.isArray(pCur.achievements)) ? pCur.achievements.length : document.querySelectorAll(".achievement.bought").length;
          var totalN = document.querySelectorAll(".achievement").length;
          var achRoot = document.querySelector(".col.right") || document.querySelector(".tab.fullWidth");
          var achRatio = achRoot ? (achRoot.textContent || "").match(/(\d+)\s*\/\s*(\d+)/) : null;
          mainStr = isZh ? "★ 成就图鉴" : "★ Achievements";
          if (achRatio) {
            subStr = (isZh ? "已达成 " : "Earned ") + achRatio[1] + " / " + achRatio[2];
          } else {
            subStr = totalN > 0 ? ((isZh ? "已达成 " : "Earned ") + earnedN + " / " + totalN) : "";
          }
        } else if (pCur && pCur.points !== undefined && tCur.resource) {
          mainStr = tmtFmtWhole(pCur.points) + " " + tmtStripHtml(tCur.resource);
          if (tCur.baseResource && tCur.baseAmount !== undefined && tCur.type !== "none") {
            subStr = tmtFmtWhole(tCur.baseAmount) + " " + tmtStripHtml(tCur.baseResource);
          }
        } else {
          var tt = (typeof tCur.tooltip === "string") ? tmtStripHtml(tCur.tooltip) : "";
          mainStr = (tt && tt.length <= 12) ? tt : (tCur.name ? tmtStripHtml(tCur.name) : tmtStripHtml(tCur.symbol || curTab.toUpperCase()));
        }
      } else {
        mainStr = sysTabTitle(curTab, isZh);
      }
      setText(hMain, mainStr);
      setText(hSub, subStr);
    }

    if (hasAct && tCur) {
      setAttr(ui.act, "data-pa-layer", curTab);
      var actBtn = document.getElementById("pa-tmt-action-btn");
      var aMain = document.getElementById("pa-tmt-act-main");
      var aSub = document.getElementById("pa-tmt-act-sub");
      var aBar = document.getElementById("pa-tmt-act-bar");
      var can = !!tCur.canReset;
      var gain = tCur.resetGain;
      var res = tmtStripHtml(tCur.resource || "");
      var baseRes = tmtStripHtml(tCur.baseResource || "");
      var baseAmt = tCur.baseAmount;
      var nextAt = (tCur.type === "static" && tCur.nextAtDisp !== undefined) ? tCur.nextAtDisp : tCur.nextAt;
      var am = "", as = "";
      if (can) {
        am = (isZh ? "重置获得 +" : "Reset +") + tmtFmtWhole(gain) + (res ? " " + res : "");
        if (tCur.type === "normal" && gain && typeof gain.lt === "function" && gain.lt(100) && nextAt) {
          as = (isZh ? "下个 " : "Next ") + tmtFmt(nextAt);
        } else {
          as = isZh ? "点击重置" : "Ready";
        }
      } else {
        var target = nextAt ? nextAt : tCur.requires;
        am = (isZh ? "需要 " : "Req ") + (target !== undefined ? tmtFmt(target) : "?") + (baseRes ? " " + baseRes : "");
        as = (baseAmt !== undefined ? tmtFmtWhole(baseAmt) : "0") + " / " + (target !== undefined ? tmtFmtWhole(target) : "?");
      }
      setCls(actBtn, "can", can);
      setCls(actBtn, "locked", !can);
      setText(aMain, am);
      setText(aSub, as);
      if (aBar) {
        var pct = can ? 100 : Math.round(tmtProgress(baseAmt, nextAt || tCur.requires) * 1000) / 10;
        var wStr = pct + "%";
        if (aBar.style.width !== wStr) aBar.style.width = wStr;
      }
    }

    syncTmtEffect(curTab, isLayerTab && !isAch);
    if (isTree) syncTreeNodes();
    normalizeTmtRows();
    if (isAch) updateAchInspector(selectedAchEl);

    if (hasActiveGameNotification()) paClearToast();

    var ids = tmtLayerIds();
    var mainItems = [];
    var sideItems = [];
    var anyOtherReady = false;

    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      if (!tmtIsLayerVisible(id)) continue;
      var t = window.tmp[id] || {};
      var unlocked = tmtIsLayerUnlocked(id);
      var ready = tmtLayerReady(id);
      var isSide = t.row === "side" || t.row === "otherside";
      if (ready && curTab !== id) anyOtherReady = true;
      var sym = tmtStripHtml(t.symbol || id.toUpperCase());
      if (!sym) sym = id.toUpperCase();
      var r = tmtStripHtml(t.resource || "");
      if (!r && typeof t.tooltip === "string") {
        var tt2 = tmtStripHtml(t.tooltip);
        if (tt2.length > 0 && tt2.length <= 4) r = tt2;
      }
      var label = isSide
        ? ("★ " + (r && r.length <= 4 ? r : sym))
        : ((r && r.length <= 4) ? (sym + " " + r) : sym);
      var item = { id: id, label: label, unlocked: unlocked, ready: ready, active: curTab === id, isSide: isSide };
      if (isSide) sideItems.push(item);
      else mainItems.push(item);
    }

    var allItems = mainItems.concat(sideItems);
    var treeLabel = isZh ? "声望树" : "Tree";
    var idKey = allItems.map(function (x) { return x.id + ":" + x.label + (x.isSide ? "S" : "M"); }).join(",");

    if (ui.nav.getAttribute("data-pa-ids") !== idKey) {
      var prevScroll = ui.nav.scrollLeft || 0;
      ui.nav.setAttribute("data-pa-ids", idKey);
      ui.nav.innerHTML = "";

      var treeBtn = document.createElement("button");
      treeBtn.type = "button";
      treeBtn.id = "pa-tmt-chip-tree";
      treeBtn.className = "pa-tmt-chip";
      treeBtn.textContent = treeLabel;
      treeBtn.addEventListener("click", function () {
        gpHaptic("select");
        tmtGoTab("none");
      });
      ui.nav.appendChild(treeBtn);

      var addedSep = false;
      for (var m = 0; m < allItems.length; m++) {
        (function (entry) {
          if (entry.isSide && !addedSep && mainItems.length > 0) {
            addedSep = true;
            var sep = document.createElement("div");
            sep.className = "pa-tmt-nav-sep";
            ui.nav.appendChild(sep);
          }
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "pa-tmt-chip" + (entry.isSide ? " pa-tmt-side" : "");
          btn.setAttribute("data-pa-layer", entry.id);
          btn.style.setProperty("--pa-chip-accent", tmtLayerPalette(entry.id).accent);
          btn.textContent = entry.label;
          btn.__paEntry = entry;
          btn.addEventListener("click", function () {
            var cur = btn.__paEntry || entry;
            if (cur.unlocked) {
              gpHaptic("select");
              tmtGoTab(cur.id);
            } else {
              gpHaptic("reject");
              paTriggerAnim(btn, "pa-shake", 220);
              var lt = window.tmp && window.tmp[cur.id];
              if (lt && lt.requires !== undefined && lt.baseResource) {
                paToast((isZh ? "需要 " : "Req ") + tmtFmtWhole(lt.requires) + " " + tmtStripHtml(lt.baseResource) + (isZh ? " 解锁 " : " for ") + cur.label, "warn");
              } else {
                paToast(cur.label + (isZh ? " 尚未解锁" : " is locked"), "warn");
              }
            }
          });
          ui.nav.appendChild(btn);
        })(allItems[m]);
      }
      ui.nav.scrollLeft = prevScroll;
    }

    var tBtn = document.getElementById("pa-tmt-chip-tree");
    if (tBtn) {
      setCls(tBtn, "active", isTree);
      setCls(tBtn, "ready", false);
    }
    var byId = Object.create(null);
    for (var j = 0; j < allItems.length; j++) byId[allItems[j].id] = allItems[j];
    var kids = ui.nav.children;
    for (var n = 0; n < kids.length; n++) {
      var cb = kids[n];
      var lid = cb.getAttribute("data-pa-layer");
      if (!lid || !byId[lid]) continue;
      var en = byId[lid];
      cb.__paEntry = en;
      setCls(cb, "active", en.active);
      setCls(cb, "locked", !en.unlocked);
      setCls(cb, "ready", en.ready && !en.active);
      var palDot = tmtLayerPalette(lid).accent;
      if (cb.style.getPropertyValue("--pa-chip-accent") !== palDot) {
        cb.style.setProperty("--pa-chip-accent", palDot);
      }
      var wantAria = en.label + (en.unlocked ? "" : (isZh ? " (未解锁)" : " (locked)"));
      setAttr(cb, "aria-label", wantAria);
    }
    updateNavScrollFade(ui.nav);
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
        var costEl = btn.querySelector(".pa-tmt-cost-line");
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
