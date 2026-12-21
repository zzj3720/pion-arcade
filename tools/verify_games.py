#!/opt/homebrew/opt/python@3.14/bin/python3.14
"""Offline headless Chromium (390x844 mobile) smoke test for all bundled games + save shim round-trip."""
import functools
import http.server
import json
import mimetypes
import os
import re
import socketserver
import sys
import threading
import urllib.parse
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
CATALOG_PATH = ASSETS / "catalog.json"
SHIM_PATH = ASSETS / "__gp_shim.js"

EXTRA_MIME = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".wasm": "application/wasm",
    ".txt": "text/plain; charset=utf-8",
    ".xml": "application/xml",
}

def inject_boot(html: str, slug: str, save_obj: dict, mobile_fit: bool, default_lang: str) -> str:
    boot = json.dumps({"slug": slug, "save": save_obj, "mobileFit": mobile_fit, "defaultLang": default_lang}).replace("</", "<\\/")
    tags = (
        f'<script>window.__GP_BOOT={boot};</script>'
        f'<script src="/__gp/shim.js"></script>'
        + ('<link rel="stylesheet" href="/__gp/mobile.css">' if mobile_fit else "")
    )
    m = re.search(r"<head[^>]*>", html, re.I)
    if m:
        return html[: m.end()] + tags + html[m.end() :]
    return tags + html

def make_handler(game_root: Path, slug: str, entry: str, save_obj: dict, lang: str, shim_bytes: bytes, mobile_css: bytes, failed_404s: list):
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def do_GET(self):
            u = urllib.parse.urlparse(self.path)
            p = urllib.parse.unquote(u.path)
            if p == "/__gp/shim.js":
                self.send_response(200)
                self.send_header("Content-Type", "application/javascript; charset=utf-8")
                self.end_headers()
                self.wfile.write(shim_bytes)
                return
            if p == "/__gp/mobile.css":
                self.send_response(200)
                self.send_header("Content-Type", "text/css; charset=utf-8")
                self.end_headers()
                self.wfile.write(mobile_css)
                return
            if p.startswith("/__gp/noop"):
                self.send_response(204)
                self.end_headers()
                return
            if p in ("", "/", "/index.html"):
                f = game_root / (entry or "index.html")
                if not f.is_file():
                    failed_404s.append(p)
                    self.send_response(404)
                    self.end_headers()
                    return
                html = inject_boot(f.read_text("utf-8", "ignore"), slug, save_obj, True, "zh" if lang == "zh" else "en")
                body = html.encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            rel = p.lstrip("/")
            if ".." in rel or "\\" in rel:
                self.send_response(403)
                self.end_headers()
                return
            target = game_root / rel
            if target.is_dir():
                target = target / "index.html"
            if not target.is_file():
                if not rel.endswith("favicon.ico"):
                    failed_404s.append(p)
                self.send_response(404)
                self.end_headers()
                return
            data = target.read_bytes()
            ext = target.suffix.lower()
            ctype = EXTRA_MIME.get(ext) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
    return Handler

class ReuseServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True

def main():
    only = set(sys.argv[1:])
    catalog = json.loads(CATALOG_PATH.read_text("utf-8"))
    targets = [g for g in catalog if g["playable"] and (not only or g["slug"] in only)]
    shim_bytes = SHIM_PATH.read_bytes()
    base_css = (ASSETS / "adapters" / "_base.css").read_bytes() if (ASSETS / "adapters" / "_base.css").exists() else b""
    report = []

    with sync_playwright() as pw:
        import glob
        exec_path = None
        cands = sorted(glob.glob(os.path.expanduser("~/Library/Caches/ms-playwright/chromium-*/chrome-mac-*/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing")))
        if cands:
            exec_path = cands[-1]
        browser = pw.chromium.launch(
            headless=True,
            executable_path=exec_path,
            args=["--disable-dev-shm-usage", "--no-sandbox"],
        )
        for g in targets:
            slug = g["slug"]
            game_root = ASSETS / "games" / slug
            game_css_path = ASSETS / "adapters" / f"{slug}.css"
            mobile_css = base_css + b"\n" + (game_css_path.read_bytes() if game_css_path.exists() else b"")
            failed_404s = []
            page_errors = []
            blocked_ext = []
            save_obj = {"__gp_smoke_key": f"smoke_val_{slug}"}

            handler = make_handler(game_root, slug, g.get("entry", "index.html"), save_obj, g.get("lang", "en"), shim_bytes, mobile_css, failed_404s)
            srv = ReuseServer(("127.0.0.1", 0), handler)
            port = srv.server_address[1]
            t = threading.Thread(target=srv.serve_forever, daemon=True)
            t.start()

            ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
            page = ctx.new_page()

            def intercept(route):
                url = route.request.url
                if url.startswith(f"http://127.0.0.1:{port}") or url.startswith(("data:", "blob:", "about:")):
                    route.continue_()
                else:
                    blocked_ext.append(url)
                    route.abort()

            page.route("**/*", intercept)
            page.add_init_script("""
                window.__GP_HOST_MSGS = [];
                window.mbuiHost = {
                    post(s) {
                        try { window.__GP_HOST_MSGS.push(JSON.parse(s)); }
                        catch (e) { window.__GP_HOST_MSGS.push({ raw: String(s) }); }
                    }
                };
            """)
            page.on("pageerror", lambda e: page_errors.append(str(e)[:160]))

            info = {}
            try:
                page.goto(f"http://127.0.0.1:{port}/", wait_until="domcontentloaded", timeout=15000)
                page.wait_for_timeout(2200)
                info = page.evaluate("""() => {
                    const hydrated = window.localStorage.getItem("__gp_smoke_key");
                    window.localStorage.setItem("__gp_smoke_write", "ok123");
                    if (window.__GP_FLUSH) window.__GP_FLUSH();
                    const text = (document.body ? document.body.innerText : "").trim();
                    const cvs = Array.from(document.querySelectorAll("canvas")).map(c => c.width * c.height);
                    const maxCanvas = cvs.length ? Math.max(...cvs) : 0;
                    const savedMsg = (window.__GP_HOST_MSGS || []).find(
                        m => m && m.type === "save" && m.data && m.data.__gp_smoke_write === "ok123"
                    );
                    return {
                        textLen: text.length,
                        sample: text.slice(0, 50).replace(/\\s+/g, " "),
                        maxCanvas,
                        hydrated,
                        saveOk: Boolean(savedMsg),
                    };
                }""")
            except Exception as e:
                info = {"err": str(e)[:160], "textLen": 0, "maxCanvas": 0, "saveOk": False}

            ok = ("err" not in info) and (info["textLen"] > 10 or info["maxCanvas"] > 1000) and info["saveOk"]
            uniq_404 = list(dict.fromkeys(failed_404s))[:6]
            uniq_ext = list(dict.fromkeys(blocked_ext))[:4]
            rec = {
                "slug": slug,
                "tier": g["tier"],
                "lang": g.get("lang", ""),
                "ok": ok,
                "textLen": info.get("textLen", 0),
                "maxCanvas": info.get("maxCanvas", 0),
                "hydrated": info.get("hydrated") == f"smoke_val_{slug}",
                "saveOk": info.get("saveOk", False),
                "f404": uniq_404,
                "perr": page_errors[:3],
                "extCount": len(blocked_ext),
                "extSample": uniq_ext,
                "err": info.get("err"),
                "sample": info.get("sample", ""),
            }
            report.append(rec)
            tag = "PASS" if (ok and not uniq_404 and not page_errors) else ("WARN" if ok else "FAIL")
            extra = ""
            if uniq_404: extra += f" | 404:{','.join(uniq_404)}"
            if page_errors: extra += f" | err:{page_errors[0]}"
            if uniq_ext: extra += f" | ext:{','.join(uniq_ext[:2])}"
            if rec["err"]: extra += f" | EXC:{rec['err']}"
            print(f"[{tag}] {slug:16s} txt={rec['textLen']:5d} cv={rec['maxCanvas']:7d} hyd={rec['hydrated']} sav={rec['saveOk']} 404={len(uniq_404)} perr={len(page_errors)} ext={len(blocked_ext)}{extra}", flush=True)

            ctx.close()
            srv.shutdown()
            srv.server_close()

        browser.close()

    (ROOT / "out" / "verify_games.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), "utf-8")
    passed = sum(1 for r in report if r["ok"])
    clean = sum(1 for r in report if r["ok"] and not r["f404"] and not r["perr"])
    print(f"\nSUMMARY: {passed}/{len(report)} rendered+saveOK, {clean}/{len(report)} zero-404 zero-pageerror")

if __name__ == "__main__":
    main()
