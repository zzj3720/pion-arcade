import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = await import("playwright");
} catch {
  playwright = require("/opt/homebrew/lib/node_modules/playwright");
}

const ROOT = path.resolve(import.meta.dirname, "..");
const ASSETS = path.join(ROOT, "assets");
const CATALOG_PATH = path.join(ASSETS, "catalog.json");
const SHIM_PATH = path.join(ASSETS, "__gp_shim.js");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".eot": "application/vnd.ms-fontobject",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".wasm": "application/wasm",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

function injectBoot(html, slug, saveObj, mobileFit, defaultLang) {
  const boot = JSON.stringify({ slug, save: saveObj, mobileFit, defaultLang }).replace(/<\//g, "<\\/");
  const tags =
    `<script>window.__GP_BOOT=${boot};</script>` +
    `<script src="/__gp/shim.js"></script>` +
    (mobileFit ? `<link rel="stylesheet" href="/__gp/mobile.css">` : "");
  const m = html.match(/<head[^>]*>/i);
  if (m) {
    const idx = m.index + m[0].length;
    return html.slice(0, idx) + tags + html.slice(idx);
  }
  return tags + html;
}

function createGameServer(slug, entry, saveObj, lang, failed404s) {
  const gameRoot = path.join(ASSETS, "games", slug);
  const shimBytes = fs.readFileSync(SHIM_PATH);
  const baseCssPath = path.join(ASSETS, "adapters", "_base.css");
  const gameCssPath = path.join(ASSETS, "adapters", `${slug}.css`);
  const mobileCss =
    (fs.existsSync(baseCssPath) ? fs.readFileSync(baseCssPath, "utf8") : "") +
    "\n" +
    (fs.existsSync(gameCssPath) ? fs.readFileSync(gameCssPath, "utf8") : "");

  const server = http.createServer((req, res) => {
    const u = new URL(req.url || "/", "http://127.0.0.1");
    let p = decodeURIComponent(u.pathname);
    if (p === "/__gp/shim.js") {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
      res.end(shimBytes);
      return;
    }
    if (p === "/__gp/mobile.css") {
      res.writeHead(200, { "Content-Type": "text/css; charset=utf-8" });
      res.end(mobileCss);
      return;
    }
    if (p === "/" || p === "/index.html") {
      const f = path.join(gameRoot, entry || "index.html");
      if (!fs.existsSync(f)) {
        failed404s.push(p);
        res.writeHead(404);
        res.end("not found");
        return;
      }
      const html = injectBoot(fs.readFileSync(f, "utf8"), slug, saveObj, true, lang === "zh" ? "zh" : "en");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    const rel = p.replace(/^\/+/, "");
    if (rel.includes("..")) {
      res.writeHead(403);
      res.end("forbidden");
      return;
    }
    let file = path.join(gameRoot, rel);
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      file = path.join(file, "index.html");
    }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      if (!rel.endsWith("favicon.ico")) failed404s.push(p);
      res.writeHead(404);
      res.end("not found");
      return;
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return server;
}

const only = process.argv.slice(2);
const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
const targets = catalog.filter((g) => g.playable && (only.length === 0 || only.includes(g.slug)));

const browser = await playwright.chromium.launch({ headless: true });
const report = [];

for (const g of targets) {
  const failed404s = [];
  const pageErrors = [];
  const consoleErrors = [];
  const hostMsgs = [];
  const blockedExt = [];
  const saveObj = { __gp_smoke_key: "smoke_val_" + g.slug };
  const server = createGameServer(g.slug, g.entry, saveObj, g.lang, failed404s);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();

  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(`http://127.0.0.1:${port}`) || url.startsWith("data:") || url.startsWith("blob:") || url.startsWith("about:")) {
      route.continue();
    } else {
      blockedExt.push(url);
      route.abort();
    }
  });
  await page.addInitScript(() => {
    window.__GP_HOST_MSGS = [];
    window.mbuiHost = {
      post(s) {
        try { window.__GP_HOST_MSGS.push(JSON.parse(s)); } catch { window.__GP_HOST_MSGS.push({ raw: s }); }
      },
    };
  });
  page.on("pageerror", (e) => pageErrors.push(String(e.message || e).slice(0, 180)));
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 180));
  });

  let info = {};
  try {
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "domcontentloaded", timeout: 15000 });
    await page.waitForTimeout(2200);
    info = await page.evaluate(() => {
      const hydrated = window.localStorage.getItem("__gp_smoke_key");
      window.localStorage.setItem("__gp_smoke_write", "ok123");
      if (window.__GP_FLUSH) window.__GP_FLUSH();
      const text = (document.body ? document.body.innerText : "").trim();
      const canvases = Array.from(document.querySelectorAll("canvas")).map((c) => c.width * c.height);
      const maxCanvas = canvases.length ? Math.max(...canvases) : 0;
      const savedMsg = (window.__GP_HOST_MSGS || []).find(
        (m) => m && m.type === "save" && m.data && m.data.__gp_smoke_write === "ok123"
      );
      return {
        textLen: text.length,
        sample: text.slice(0, 60).replace(/\s+/g, " "),
        maxCanvas,
        hydrated,
        saveOk: Boolean(savedMsg),
        readyTitle: document.title,
      };
    });
  } catch (e) {
    info = { err: String(e).slice(0, 180), textLen: 0, maxCanvas: 0, saveOk: false };
  }

  const ok = !info.err && (info.textLen > 10 || info.maxCanvas > 1000) && info.saveOk;
  const entry = {
    slug: g.slug,
    tier: g.tier,
    lang: g.lang,
    ok,
    textLen: info.textLen,
    maxCanvas: info.maxCanvas,
    hydrated: info.hydrated === "smoke_val_" + g.slug,
    saveOk: info.saveOk,
    f404: failed404s.slice(0, 6),
    perr: pageErrors.slice(0, 4),
    extCount: blockedExt.length,
    extSample: [...new Set(blockedExt)].slice(0, 4),
    err: info.err || null,
  };
  report.push(entry);
  const tag = ok && entry.f404.length === 0 && entry.perr.length === 0 ? "PASS" : ok ? "WARN" : "FAIL";
  console.log(
    `[${tag}] ${g.slug.padEnd(16)} text=${String(entry.textLen).padStart(5)} cv=${String(entry.maxCanvas).padStart(7)} save=${entry.saveOk} 404=${entry.f404.length} perr=${entry.perr.length} ext=${entry.extCount}` +
      (entry.f404.length ? ` | 404:${entry.f404.join(",")}` : "") +
      (entry.perr.length ? ` | err:${entry.perr[0]}` : "") +
      (entry.extSample.length ? ` | ext:${entry.extSample.join(",")}` : "") +
      (entry.err ? ` | EXC:${entry.err}` : "")
  );

  await ctx.close();
  server.close();
}

await browser.close();
fs.writeFileSync(path.join(ROOT, "out", "verify_games.json"), JSON.stringify(report, null, 2));
const passed = report.filter((r) => r.ok).length;
console.log(`\nSUMMARY: ${passed}/${report.length} games rendered & passed save shim round-trip`);
