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
      }, ms || 280);
    } catch (_) {}
  }

  function paToast(msg, tone) {
    if (!document.body || !msg) return;
    var el = document.getElementById("pa-tmt-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "pa-tmt-toast";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      document.body.appendChild(el);
    }
    var txt = String(msg).replace(/\s+/g, " ").trim();
    if (txt.length > 64) txt = txt.slice(0, 63) + "…";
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
    }, 1650);
  }

  function initPressFeedback() {
    if (window.__PA_PRESS_BOUND) return;
    window.__PA_PRESS_BOUND = true;
    var sel = "button, .upg, .buyable, .upgBig, .reset, .pa-tmt-chip, #pa-tmt-action-btn, .treeNode, .treeButton, .smallNode, .opt, .back, .other-back, .tabButton, .longUpg, .smallUpg, #optionWheel, #info, #help";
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

  function isTmtTreeSlug() {
    return slug === "prestige-tree" || slug === "god-tree" || slug === "gods-inc" || slug === "plant-tree";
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
    }, 40);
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
        setCls(row, "pa-tmt-row-done", false);
        setCls(row, "pa-tmt-row-done-3", false);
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
      var visible = [];
      for (var k = 0; k < kids.length; k++) {
        var el = kids[k];
        var keep = hasCard
          ? !!el.querySelector(".upg, .buyable, .upgBig")
          : !!el.querySelector(".achievement");
        setCls(el, "pa-tmt-empty", !keep);
        if (keep) visible.push(el);
        else setCls(el, "pa-tmt-span2", false);
      }
      if (hasCard) {
        var cards = row.querySelectorAll(".upg, .buyable, .upgBig");
        for (var c = 0; c < cards.length; c++) {
          tagUpgCostLines(cards[c]);
        }
        var allBought = visible.length > 0;
        for (var v = 0; v < visible.length; v++) {
          if (!visible[v].querySelector(".upg.bought, .buyable.bought")) {
            allBought = false;
            break;
          }
        }
        setCls(row, "pa-tmt-row-done", allBought);
        setCls(row, "pa-tmt-row-done-3", allBought && visible.length >= 3);
        var lastVis = visible.length > 0 ? visible[visible.length - 1] : null;
        var wantSpanLast = !allBought && visible.length > 0 && (visible.length === 1 || visible.length % 2 === 1) && lastVis && !lastVis.querySelector(".bought");
        for (var s = 0; s < visible.length; s++) {
          setCls(visible[s], "pa-tmt-span2", wantSpanLast && visible[s] === lastVis);
        }
      } else {
        setCls(row, "pa-tmt-row-done", false);
        setCls(row, "pa-tmt-row-done-3", false);
      }
    }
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
          if (typeof window.goBack === "function") {
            try { window.goBack(); } catch (_) { tmtGoTab("none"); }
          } else {
            tmtGoTab("none");
          }
          setTimeout(function () { try { syncTmtMobile(); } catch (_) {} }, 45);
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
          var gStr = "+" + tmtFmtWhole(t.resetGain) + (t.resource ? " " + t.resource : "");
          try { window.doReset(curId); } catch (_) {}
          gpHaptic("confirm");
          paTriggerAnim(btn, "pa-flash-ok", 320);
          paToast((isZh ? "重置成功 " : "Reset ") + gStr, "ok");
          setTimeout(function () { try { syncTmtMobile(); } catch (_) {} }, 40);
        } else {
          gpHaptic("reject");
          paTriggerAnim(btn, "pa-shake", 260);
          var m = document.getElementById("pa-tmt-act-main");
          var needTxt = m ? m.textContent : "";
          paToast((isZh ? "条件未满足 · " : "Locked · ") + needTxt, "warn");
        }
      });
      act.appendChild(btn);
      document.body.appendChild(act);
    }
    var nav = document.getElementById("pa-tmt-nav");
    if (!nav) {
      nav = document.createElement("div");
      nav.id = "pa-tmt-nav";
      nav.setAttribute("role", "navigation");
      nav.setAttribute("aria-label", "层级导航");
      document.body.appendChild(nav);
    }
    return { hud: hud, act: act, nav: nav };
  }

  function syncTmtDedupe(layerId, hasHud, hasAct) {
    var root = document.querySelector(".col.right") || document.querySelector(".tab.fullWidth");
    if (!root) return;

    var prevResets = root.querySelectorAll(".pa-tmt-hide-dup");
    for (var i = 0; i < prevResets.length; i++) {
      setCls(prevResets[i], "pa-tmt-hide-dup", false);
    }
    var effBar = document.getElementById("pa-tmt-effect");

    if (hasAct && layerId) {
      var btns = root.querySelectorAll(layerId === "ma" ? "button.reset" : "button.reset:not(.ma)");
      if (btns.length > 0) {
        var rbtn = btns[0];
        setCls(rbtn, "pa-tmt-hide-dup", true);
        var rrow = rbtn.closest ? rbtn.closest(".upgRow") : rbtn.parentElement;
        if (rrow) {
          var otherVisible = rrow.querySelector("button.reset:not(.pa-tmt-hide-dup)");
          if (!otherVisible) setCls(rrow, "pa-tmt-hide-dup", true);
        }
      }
    }

    var effText = "";
    if (hasHud && layerId && window.tmp && window.tmp[layerId]) {
      var h2s = root.querySelectorAll("h2");
      for (var h = 0; h < h2s.length; h++) {
        var h2 = h2s[h];
        if (h2.closest && h2.closest(".upg, .buyable, .upgBig, .achievement, .hChallenge, .challenge, .story, .opt")) continue;
        var wrap = h2.parentElement;
        if (!wrap || wrap === root) continue;
        var raw = wrap.textContent || "";
        if (raw.indexOf("你有") >= 0 || raw.indexOf("You have") >= 0 || raw.indexOf("You ") >= 0) {
          setCls(wrap, "pa-tmt-hide-dup", true);
          var td = window.tmp[layerId].effectDescription;
          if (td !== undefined && td !== null && td !== "") {
            effText = tmtStripHtml(td);
          } else {
            var commaIdx = raw.indexOf(",");
            if (commaIdx < 0) commaIdx = raw.indexOf("，");
            if (commaIdx >= 0) {
              effText = raw.slice(commaIdx + 1).replace(/\s+/g, " ").trim();
            }
          }
          break;
        }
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
      effBar.style.display = "block";
    } else if (effBar) {
      effBar.style.display = "none";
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

    var ui = ensureTmtChrome();
    var isZh = slug === "prestige-tree";
    var isLayerTab = !tmtIsSystemId(curTab) && !!(window.tmp && window.tmp[curTab]);
    var tCur = isLayerTab ? window.tmp[curTab] : null;
    var pCur = isLayerTab && p ? p[curTab] : null;
    var hasAct = isLayerTab && tCur && (tCur.type === "normal" || tCur.type === "static");

    if (document.body.getAttribute("data-pa-tmt-hud") !== (isLayerTab ? "1" : "0")) {
      document.body.setAttribute("data-pa-tmt-hud", isLayerTab ? "1" : "0");
    }
    if (document.body.getAttribute("data-pa-tmt-act") !== (hasAct ? "1" : "0")) {
      document.body.setAttribute("data-pa-tmt-act", hasAct ? "1" : "0");
    }

    if (isLayerTab && tCur) {
      var hMain = document.getElementById("pa-tmt-hud-main");
      var hSub = document.getElementById("pa-tmt-hud-sub");
      var mainStr = "";
      var subStr = "";
      if (pCur && pCur.points !== undefined && tCur.resource) {
        mainStr = tmtFmtWhole(pCur.points) + " " + tmtStripHtml(tCur.resource);
        if (tCur.baseResource && tCur.baseAmount !== undefined && tCur.type !== "none") {
          subStr = tmtFmtWhole(tCur.baseAmount) + " " + tmtStripHtml(tCur.baseResource);
        }
      } else {
        var tt = (typeof tCur.tooltip === "string") ? tmtStripHtml(tCur.tooltip) : "";
        mainStr = (tt && tt.length <= 12) ? tt : (tCur.name ? tmtStripHtml(tCur.name) : tmtStripHtml(tCur.symbol || curTab.toUpperCase()));
      }
      setText(hMain, mainStr);
      setText(hSub, subStr);
    }

    if (hasAct && tCur) {
      if (ui.act.getAttribute("data-pa-layer") !== curTab) {
        ui.act.setAttribute("data-pa-layer", curTab);
      }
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

    syncTmtDedupe(curTab, isLayerTab, hasAct);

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
      var label = (r && r.length <= 4) ? (sym + " " + r) : sym;
      var item = { id: id, label: label, unlocked: unlocked, ready: ready, active: curTab === id };
      if (isSide) sideItems.push(item);
      else mainItems.push(item);
    }

    var allItems = mainItems.concat(sideItems);
    var treeLabel = isZh ? "声望树" : "Tree";
    var treeActive = (curTab === "none" || curTab === "tree" || curTab === "");
    var idKey = allItems.map(function (x) { return x.id + ":" + x.label; }).join(",");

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

      for (var m = 0; m < allItems.length; m++) {
        (function (entry) {
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "pa-tmt-chip";
          btn.setAttribute("data-pa-layer", entry.id);
          btn.textContent = entry.label;
          btn.__paEntry = entry;
          btn.addEventListener("click", function () {
            var cur = btn.__paEntry || entry;
            if (cur.unlocked) {
              gpHaptic("select");
              tmtGoTab(cur.id);
            } else {
              gpHaptic("reject");
              paTriggerAnim(btn, "pa-shake", 260);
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
      setCls(tBtn, "active", treeActive);
      setCls(tBtn, "ready", anyOtherReady);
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
      var wantAria = en.label + (en.unlocked ? "" : (isZh ? " (未解锁)" : " (locked)"));
      if (cb.getAttribute("aria-label") !== wantAria) cb.setAttribute("aria-label", wantAria);
    }
  }

  function initTmtTapFeedback() {
    if (window.__PA_TMT_TAP_BOUND) return;
    window.__PA_TMT_TAP_BOUND = true;
    document.addEventListener("click", function (e) {
      var btn = e.target && e.target.closest ? e.target.closest(".upg, .buyable, .upgBig, .treeNode, .treeButton, .smallNode") : null;
      if (!btn) return;
      var isZh = slug === "prestige-tree";
      if (btn.classList.contains("treeNode") || btn.classList.contains("treeButton") || btn.classList.contains("smallNode")) {
        if (btn.classList.contains("locked")) {
          gpHaptic("reject");
          paTriggerAnim(btn, "pa-shake", 260);
          var tip = btn.getAttribute("tooltip");
          if (tip) paToast(tmtStripHtml(tip), "warn");
        } else {
          gpHaptic("select");
        }
        return;
      }
      var h = btn.querySelector("h3, h2");
      var title = h ? tmtStripHtml(h.textContent) : "";
      if (btn.classList.contains("bought")) {
        gpHaptic("select");
        var rawB = tmtStripHtml(btn.textContent);
        var effM = rawB.match(/(当前[:：]\s*[^价\s]+|Currently:\s*[^C\s]+)/);
        paToast("✓ " + (title || (isZh ? "已购买" : "Owned")) + (effM ? " · " + effM[1] : ""), "note");
      } else if (btn.classList.contains("locked") || btn.classList.contains("plocked")) {
        gpHaptic("reject");
        paTriggerAnim(btn, "pa-shake", 260);
        var costEl = btn.querySelector(".pa-tmt-cost-line");
        var costTxt = costEl ? tmtStripHtml(costEl.textContent) : "";
        paToast((isZh ? "资源不足" : "Not enough") + (costTxt ? " · " + costTxt : ""), "warn");
      } else if (btn.classList.contains("can")) {
        var prevTxt = btn.textContent || "";
        setTimeout(function () {
          if (btn.classList.contains("bought") || (btn.textContent || "") !== prevTxt) {
            gpHaptic("confirm");
            paTriggerAnim(btn, "pa-flash-ok", 280);
            paToast((isZh ? "已购买 · " : "Bought · ") + (title || ""), "ok");
          }
          try { syncTmtMobile(); } catch (_) {}
        }, 45);
      }
    }, true);
  }

  function initTmtMobile() {
    if (!document.body) return;
    initPressFeedback();
    initTmtTapFeedback();
    syncTmtMobile();
    if (window.__PA_TMT_BOUND) return;
    window.__PA_TMT_BOUND = true;
    document.addEventListener("click", function () {
      setTimeout(function () {
        if (typeof window.resizeCanvas === "function") {
          try { window.resizeCanvas(); } catch (_) {}
        }
        try { syncTmtMobile(); } catch (_) {}
      }, 45);
    });
    window.__PA_TMT_TIMER = setInterval(function () {
      try { syncTmtMobile(); } catch (_) {}
    }, 180);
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
