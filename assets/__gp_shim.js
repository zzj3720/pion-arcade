/* Pion Arcade universal offline game runtime shim (/__gp/shim.js)
 * Injected synchronously before any game script runs.
 * Provides:
 *   1. Per-game isolated localStorage & sessionStorage backed by window.__GP_BOOT.save
 *      and persisted to native Pion via window.mbuiHost.post({type:"save",...}).
 *   2. Guaranteed mobile viewport meta tag (rewrites desktop-locked metas when mobileFit=true).
 *   3. Unified mobile bottom-tab / panel switchers for multi-column desktop games & TMT trees.
 *   4. window.__GP_FLUSH() & window.__GP_IMPORT(obj) & window.__GP_EXPORT() & window.__GP_RESET() hooks.
 *   5. Optional default Chinese locale hints for games that read localStorage on boot.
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
  // when offline (Google Analytics script is absent/blocked).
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

  // Unified mobile bottom-tab switcher for multi-column desktop games & TMT trees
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

  function isTmtTreeSlug() {
    return slug === "prestige-tree" || slug === "god-tree" || slug === "gods-inc" || slug === "plant-tree";
  }

  function tmtLayerIds() {
    if (Array.isArray(window.LAYERS) && window.LAYERS.length > 0) return window.LAYERS;
    if (window.layers && typeof window.layers === "object") return Object.keys(window.layers);
    return [];
  }

  function tmtIsSystemId(id) {
    return id === "options-tab" || id === "info-tab" || id === "changelog-tab" || id === "tree-tab";
  }

  function tmtIsLayerVisible(id) {
    if (!id || tmtIsSystemId(id)) return false;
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

  function tmtGoTab(name) {
    try {
      if (typeof window.showTab === "function") {
        window.showTab(name);
      } else if (window.player) {
        window.player.tab = name;
      }
    } catch (_) {}
    setTimeout(function () {
      try { if (typeof window.resizeCanvas === "function") window.resizeCanvas(); } catch (_) {}
      try { syncTmtMobile(); } catch (_) {}
    }, 60);
  }

  function normalizeTmtRows() {
    var rows = document.querySelectorAll(".upgRow");
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var hasCard = !!row.querySelector(".upg, .buyable, .upgBig");
      var hasAch = !!row.querySelector(".achievement");
      var hasReset = !!row.querySelector(".reset");
      if (!hasCard && !hasAch) {
        row.classList.remove("pa-tmt-grid", "pa-tmt-ach-row");
        if (!hasReset && row.parentElement && row.parentElement.classList.contains("upgTable")) {
          var text = (row.textContent || "").replace(/\s+/g, "");
          var hasAnyCtrl = !!row.querySelector("button, input, select, a, img, table, canvas, .milestone, .milestoneDone, .hChallenge, .challenge, .story, .barBase, .barBorder");
          if (text === "" && !hasAnyCtrl) {
            row.classList.add("pa-tmt-row-empty");
          } else {
            row.classList.remove("pa-tmt-row-empty");
          }
        }
        continue;
      }
      row.classList.remove("pa-tmt-row-empty");
      if (hasCard) {
        row.classList.add("pa-tmt-grid");
        row.classList.remove("pa-tmt-ach-row");
      } else {
        row.classList.add("pa-tmt-ach-row");
        row.classList.remove("pa-tmt-grid");
      }
      var kids = row.children;
      var visible = [];
      for (var k = 0; k < kids.length; k++) {
        var el = kids[k];
        el.classList.remove("pa-tmt-span2");
        var keep = hasCard
          ? !!el.querySelector(".upg, .buyable, .upgBig")
          : !!el.querySelector(".achievement");
        if (keep) {
          el.classList.remove("pa-tmt-empty");
          visible.push(el);
        } else {
          el.classList.add("pa-tmt-empty");
        }
      }
      if (hasCard && visible.length > 0 && (visible.length === 1 || visible.length % 2 === 1)) {
        visible[visible.length - 1].classList.add("pa-tmt-span2");
      }
    }
  }

  function syncTmtMobile() {
    if (!isTmtTreeSlug() || !document.body) return;
    normalizeTmtRows();

    var p = window.player;
    var curTab = p ? String(p.tab || "none") : "none";
    if (window.__PA_TMT_LAST_TAB !== curTab) {
      window.__PA_TMT_LAST_TAB = curTab;
      if (typeof window.resizeCanvas === "function") {
        try { window.resizeCanvas(); } catch (_) {}
      }
    }

    var nav = document.getElementById("pa-tmt-nav");
    if (!nav) {
      nav = document.createElement("div");
      nav.id = "pa-tmt-nav";
      nav.setAttribute("role", "navigation");
      nav.setAttribute("aria-label", "层级导航");
      document.body.appendChild(nav);
    }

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
      var sym = String(t.symbol || id.toUpperCase()).replace(/<[^>]+>/g, "").trim();
      if (!sym) sym = id.toUpperCase();
      var res = String(t.resource || "").replace(/<[^>]+>/g, "").trim();
      if (!res && typeof t.tooltip === "string") {
        var tt = t.tooltip.replace(/<[^>]+>/g, "").trim();
        if (tt.length > 0 && tt.length <= 4) res = tt;
      }
      var label = (res && res.length <= 4) ? (sym + " " + res) : sym;
      var item = { id: id, label: label, unlocked: unlocked, ready: ready, active: curTab === id };
      if (isSide) sideItems.push(item);
      else mainItems.push(item);
    }

    var allItems = mainItems.concat(sideItems);
    var treeLabel = slug === "prestige-tree" ? "声望树" : "Tree";
    var treeActive = (curTab === "none" || curTab === "tree" || curTab === "");
    var sig = curTab + "|" + (treeActive ? "1" : "0") + "|" + (anyOtherReady ? "1" : "0");
    for (var j = 0; j < allItems.length; j++) {
      var it = allItems[j];
      sig += ";" + it.id + ":" + it.label + ":" + (it.unlocked ? "1" : "0") + (it.ready ? "1" : "0") + (it.active ? "1" : "0");
    }

    if (nav.getAttribute("data-pa-sig") === sig) return;
    nav.setAttribute("data-pa-sig", sig);
    nav.innerHTML = "";

    var treeBtn = document.createElement("button");
    treeBtn.type = "button";
    treeBtn.className = "pa-tmt-chip" + (treeActive ? " active" : "") + (anyOtherReady ? " ready" : "");
    treeBtn.textContent = treeLabel;
    treeBtn.addEventListener("click", function () { tmtGoTab("none"); });
    nav.appendChild(treeBtn);

    for (var m = 0; m < allItems.length; m++) {
      (function (entry) {
        var btn = document.createElement("button");
        btn.type = "button";
        var cls = "pa-tmt-chip";
        if (entry.active) cls += " active";
        if (!entry.unlocked) cls += " locked";
        if (entry.ready && !entry.active) cls += " ready";
        btn.className = cls;
        btn.textContent = entry.label;
        btn.setAttribute("aria-label", entry.label + (entry.unlocked ? "" : " (未解锁)"));
        btn.addEventListener("click", function () {
          if (entry.unlocked) tmtGoTab(entry.id);
          else tmtGoTab("none");
        });
        nav.appendChild(btn);
      })(allItems[m]);
    }
  }

  function initTmtMobile() {
    if (!document.body) return;
    syncTmtMobile();
    if (window.__PA_TMT_BOUND) return;
    window.__PA_TMT_BOUND = true;
    document.addEventListener("click", function () {
      setTimeout(function () {
        if (typeof window.resizeCanvas === "function") {
          try { window.resizeCanvas(); } catch (_) {}
        }
        try { syncTmtMobile(); } catch (_) {}
      }, 60);
    });
    window.__PA_TMT_TIMER = setInterval(function () {
      try { syncTmtMobile(); } catch (_) {}
    }, 350);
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
    } else if (slug === "prestige-tree" || slug === "god-tree" || slug === "gods-inc" || slug === "plant-tree") {
      initTmtMobile();
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    initMobileSwitcher();
    setTimeout(initMobileSwitcher, 600);
    setTimeout(initMobileSwitcher, 1800);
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
