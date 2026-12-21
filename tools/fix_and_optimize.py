#!/usr/bin/env python3
"""Fix all offline issues detected by Playwright and compress assets to fit < 48 MB APK."""
import json
import os
import re
import shutil
import subprocess
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
GAMES = ASSETS / "games"
THUMBS = ASSETS / "thumbs"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"

def fetch(url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()

def strip_noise_urls(html: str) -> str:
    pats = [
        r'<script[^>]+src=["\'][^"\']*(?:googletagmanager|google-analytics|gtag|cutercounter|hm\.baidu\.com|g8hh\.github\.io/static|g8hh\.com/static|cdn-cgi/challenge-platform|cloudflareinsights|beacon\.min|fonts\.googleapis|fonts\.gstatic|adsbygoogle|googlesyndication|kf\.js|kf-evolve\.js)[^"\']*["\'][^>]*>\s*</script>',
        r'<link[^>]+href=["\'][^"\']*(?:fonts\.googleapis\.com|fonts\.gstatic\.com|g8hh\.github\.io/static|g8hh\.com/static|kf\.css)[^"\']*["\'][^>]*>',
        r'<script[^>]*>[^<]*(?:gtag\(|GoogleAnalyticsObject|_hmt\.push|googletagmanager|cutercounter)[^<]*</script>',
    ]
    for p in pats:
        html = re.sub(p, "", html, flags=re.I | re.S)
    return html

def fix_games():
    print("==> [1/3] Applying per-game offline fixes...")

    # 1. paperclips: move public/* up to root
    pc = GAMES / "paperclips"
    pub = pc / "public"
    if pub.is_dir():
        for item in list(pub.iterdir()):
            dst = pc / item.name
            if dst.exists():
                if dst.is_dir(): shutil.rmtree(dst)
                else: dst.unlink()
            shutil.move(str(item), str(dst))
        shutil.rmtree(pub, ignore_errors=True)
        for extra in ("docs", "package.json", "package-lock.json", ".gitignore"):
            ep = pc / extra
            if ep.is_dir(): shutil.rmtree(ep, ignore_errors=True)
            elif ep.exists(): ep.unlink()
        print("  fixed paperclips (flattened public/)")

    # 2. candybox2: fetch compiled candybox2.js
    cb = GAMES / "candybox2"
    if not (cb / "candybox2.js").exists():
        for u in ("https://candybox2.github.io/candybox2.js", "https://candybox2.g8hh.com.cn/candybox2.js"):
            try:
                data = fetch(u)
                if len(data) > 10000:
                    (cb / "candybox2.js").write_bytes(data)
                    print(f"  fixed candybox2 (fetched candybox2.js {len(data)//1024} KB)")
                    break
            except Exception as e:
                print(f"  candybox2 fetch {u} err: {e}")

    # 3. swarmsim: disable http->https forced redirect in scripts/*.js
    sw = GAMES / "swarmsim"
    for jf in (sw / "scripts").glob("*.js") if (sw / "scripts").exists() else []:
        txt = jf.read_text("utf-8", "ignore")
        patched = re.sub(r'window\.location\.href\s*=\s*["\']https:["\']\s*\+\s*window\.location\.href\.substring\([^)]+\)', 'void 0', txt)
        patched = re.sub(r'location\.protocol\s*=\s*["\']https:["\']', 'void 0', patched)
        patched = re.sub(r'window\.location\.protocol\s*!==\s*["\']https:["\']', 'false', patched)
        patched = re.sub(r'["\']http:["\']\s*===?\s*window\.location\.protocol', 'false', patched)
        patched = re.sub(r'location\.protocol\s*===?\s*["\']http:["\']', 'false', patched)
        if patched != txt:
            jf.write_text(patched, "utf-8")
            print(f"  fixed swarmsim redirect in {jf.name}")

    # 4. god-tree, gods-inc, plant-tree: bundle Vue 2.6.12 locally + check god-tree js/game.js
    vue_bytes = None
    for u in ("https://cdn.jsdelivr.net/npm/vue@2.6.12/dist/vue.min.js", "https://unpkg.com/vue@2.6.12/dist/vue.min.js"):
        try:
            vue_bytes = fetch(u)
            if len(vue_bytes) > 50000:
                break
        except Exception as e:
            print(f"  vue fetch {u} err: {e}")
    if vue_bytes:
        for slug in ("god-tree", "gods-inc", "plant-tree"):
            gd = GAMES / slug
            (gd / "vendor").mkdir(parents=True, exist_ok=True)
            (gd / "vendor" / "vue.min.js").write_bytes(vue_bytes)
            idx = gd / "index.html"
            h = idx.read_text("utf-8", "ignore")
            h = re.sub(r'https://cdn\.jsdelivr\.net/npm/vue@[^"\']+', 'vendor/vue.min.js', h)
            idx.write_text(h, "utf-8")
            print(f"  bundled vue.min.js into {slug}")
    # Check god-tree missing js/game.js
    gt = GAMES / "god-tree"
    if not (gt / "js" / "game.js").exists():
        print("  god-tree js/ contents:", [f.name for f in (gt / "js").glob("*")] if (gt / "js").exists() else "none")
        idx = gt / "index.html"
        h = idx.read_text("utf-8", "ignore")
        # Remove dead script tag for js/game.js only if it doesn't exist in repo
        try:
            data = fetch("https://icecreamdudes.github.io/Incremental-God-Tree/js/game.js")
            if data:
                (gt / "js" / "game.js").write_bytes(data)
                print(f"  fetched god-tree js/game.js ({len(data)}B)")
        except Exception:
            h = re.sub(r'<script[^>]+src=["\']js/game\.js["\'][^>]*>\s*</script>', '', h, flags=re.I)
            idx.write_text(h, "utf-8")
            print("  removed missing js/game.js tag from god-tree index.html")

    # 5. gooboo: rewrite /gooboo/ in css/*.css as well as js/*.js and index.html
    gb = GAMES / "gooboo"
    for pat in ("*.html", "css/*.css", "js/*.js"):
        for f in gb.glob(pat):
            txt = f.read_text("utf-8", "ignore")
            if "/gooboo/" in txt:
                f.write_text(txt.replace("/gooboo/", "/"), "utf-8")
                print(f"  rewrote /gooboo/ -> / in gooboo/{f.relative_to(gb)}")

    # 6. theresmore: rewrite /play/ in css/*.css, fetch missing static/media/*, remove service-worker registration
    tm = GAMES / "theresmore"
    for pat in ("*.html", "static/css/*.css", "static/js/*.js"):
        for f in tm.glob(pat):
            txt = f.read_text("utf-8", "ignore")
            nt = txt.replace("/play/", "/")
            nt = re.sub(r'navigator\.serviceWorker\.register\([^)]*\)', 'Promise.resolve()', nt)
            if nt != txt:
                f.write_text(nt, "utf-8")
                print(f"  patched theresmore/{f.relative_to(tm)}")
    missing_tm = [
        "static/media/logo_bg_dark.2d3d608e51dcb1446407.webp",
        "static/media/CinzelDecorative-Bold.4701e9921703cb64dfce.ttf",
        "static/media/Ubuntu-Regular.1cbb1b79a23478cc89ad.ttf",
        "static/media/Ubuntu-Bold.fec2d0f1431a6114a6ce.ttf",
    ]
    for rel in missing_tm:
        dst = tm / rel
        if not dst.exists():
            try:
                data = fetch(f"https://www.theresmoregame.com/play/{rel}")
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(data)
                print(f"  fetched theresmore/{rel} ({len(data)//1024} KB)")
            except Exception as e:
                print(f"  theresmore {rel} err: {e}")

    # 7. kittens: mirror zh.json/en.json into res/i18n/crowdin/
    kt = GAMES / "kittens"
    cr = kt / "res" / "i18n" / "crowdin"
    cr.mkdir(parents=True, exist_ok=True)
    for fn in ("zh.json", "zht.json", "en.json"):
        src = kt / "res" / "i18n" / fn
        if src.exists() and not (cr / fn).exists():
            shutil.copy2(src, cr / fn)
    print("  fixed kittens res/i18n/crowdin/")

    # 8. dodecadragons: fetch missing audio clips
    dd = GAMES / "dodecadragons"
    for fn in ("img/timeStop.mp3", "img/timeResume.mp3"):
        dst = dd / fn
        if not dst.exists():
            try:
                data = fetch(f"https://demonin.com/games/dodecaDragons/{fn}")
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(data)
                print(f"  fetched dodecadragons/{fn} ({len(data)//1024} KB)")
            except Exception as e:
                print(f"  dodecadragons {fn} err: {e}")

    # 9. Strip external trackers/ads/cf-challenge/g8hh dead scripts across ALL games' index.html
    for idx in GAMES.glob("*/index.html"):
        h = idx.read_text("utf-8", "ignore")
        nh = strip_noise_urls(h)
        # Also remove inline cloudflare challenge snippet if present
        nh = re.sub(r'<script[^>]*>[^<]*challenge-platform[^<]*</script>', '', nh, flags=re.I | re.S)
        # Neutralize runtime g8hh/baidu/gtag injections in js if tiny (keep it safe: HTML only first)
        if nh != h:
            idx.write_text(nh, "utf-8")
            print(f"  stripped external tags in {idx.parent.name}/index.html")

    # 10. Clean known unreachable g8hh/baidu/google references in game JS/CSS loaders
    for slug in ("adarkroom",):
        # Provide tiny silent audio? Better: check if adarkroom ignores missing flac cleanly — leave audio out
        pass
    for slug in ("synergism", "prestige-tree", "imr", "evolve"):
        for jf in (GAMES / slug).rglob("*.js"):
            if jf.stat().st_size > 2 * 1024 * 1024: continue
            txt = jf.read_text("utf-8", "ignore")
            if "g8hh.github.io/static" in txt or "hm.baidu.com" in txt or "www.g8hh.com/static" in txt:
                nt = txt.replace("http://g8hh.github.io/static/", "/__gp/noop/")
                nt = nt.replace("https://g8hh.github.io/static/", "/__gp/noop/")
                nt = nt.replace("http://www.g8hh.com/static/", "/__gp/noop/")
                nt = nt.replace("https://hm.baidu.com/", "/__gp/noop/")
                jf.write_text(nt, "utf-8")

def optimize_assets():
    print("\n==> [2/3] Optimizing fonts, PNGs, GIFs, and thumbnails...")

    # Delete duplicate legacy fonts (.eot, and .ttf/.woff/.svg when .woff2 sibling exists)
    removed_bytes = 0
    for f in list(GAMES.rglob("*")):
        if not f.is_file(): continue
        ext = f.suffix.lower()
        if ext == ".eot":
            removed_bytes += f.stat().st_size
            f.unlink()
        elif ext in (".ttf", ".woff", ".svg") and f.with_suffix(".woff2").exists():
            removed_bytes += f.stat().st_size
            f.unlink()
    print(f"  removed redundant legacy fonts: {removed_bytes/1024/1024:.2f} MB")

    # Synergism: shrink icon.gif and drop electron-logo.ico
    syn_ico = GAMES / "synergism/Pictures/electron-logo.ico"
    if syn_ico.exists():
        syn_ico.unlink()
    syn_gif = GAMES / "synergism/Pictures/icon.gif"
    if syn_gif.exists() and syn_gif.stat().st_size > 200*1024:
        tmp = syn_gif.with_suffix(".opt.gif")
        r = subprocess.run(["ffmpeg", "-y", "-i", str(syn_gif), "-t", "1", "-vf", "scale=128:-1,fps=6", str(tmp)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if r.returncode == 0 and tmp.exists() and tmp.stat().st_size < syn_gif.stat().st_size:
            print(f"  shrank synergism/Pictures/icon.gif: {syn_gif.stat().st_size//1024}KB -> {tmp.stat().st_size//1024}KB")
            tmp.replace(syn_gif)
        elif tmp.exists():
            tmp.unlink()

    # Palette-quantize PNGs > 40 KB with ffmpeg (EXACT same width x height & alpha!)
    png_saved = 0
    png_count = 0
    for p in sorted(GAMES.rglob("*.png")):
        if not p.is_file(): continue
        sz = p.stat().st_size
        if sz < 40 * 1024: continue
        pal = p.with_suffix(".pal.png")
        out = p.with_suffix(".q.png")
        r1 = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(p), "-vf", "palettegen=max_colors=128:reserve_transparent=1", str(pal)])
        if r1.returncode != 0 or not pal.exists():
            if pal.exists(): pal.unlink()
            continue
        r2 = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(p), "-i", str(pal), "-lavfi", "paletteuse=dither=bayer:bayer_scale=4", str(out)])
        pal.unlink(missing_ok=True)
        if r2.returncode == 0 and out.exists():
            nsz = out.stat().st_size
            if nsz > 0 and nsz < sz * 0.88:
                png_saved += (sz - nsz)
                png_count += 1
                out.replace(p)
            else:
                out.unlink()
        elif out.exists():
            out.unlink()
    print(f"  palette-quantized {png_count} PNGs: saved {png_saved/1024/1024:.2f} MB")

    # Shrink JPGs > 150 KB slightly (keep dimensions, qscale 7)
    jpg_saved = 0
    for p in sorted(GAMES.rglob("*.jpg")) + sorted(GAMES.rglob("*.jpeg")):
        if not p.is_file(): continue
        sz = p.stat().st_size
        if sz < 150 * 1024: continue
        out = p.with_suffix(".q.jpg")
        r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(p), "-q:v", "9", str(out)])
        if r.returncode == 0 and out.exists() and out.stat().st_size < sz * 0.85:
            jpg_saved += (sz - out.stat().st_size)
            out.replace(p)
        elif out.exists():
            out.unlink()
    print(f"  recompressed large JPGs: saved {jpg_saved/1024/1024:.2f} MB")

    # Re-compress thumbnails to 320px max, q68
    for tp in sorted(THUMBS.glob("*.jpg")):
        subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "65", "-Z", "320", str(tp)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    th_sz = sum(f.stat().st_size for f in THUMBS.glob("*") if f.is_file())
    print(f"  recompressed thumbnails: {th_sz/1024/1024:.2f} MB")

def measure_and_update_catalog():
    print("\n==> [3/3] Measuring final ZIP-compressed sizes & updating catalog.json...")
    cat_path = ASSETS / "catalog.json"
    cat = json.loads(cat_path.read_text("utf-8"))
    tot_raw = tot_zip = 0
    sizes = {}
    for gdir in sorted(GAMES.iterdir()):
        if not gdir.is_dir(): continue
        raw = 0
        tmpz = ROOT / "out" / "_sz.zip"
        with zipfile.ZipFile(tmpz, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
            for f in gdir.rglob("*"):
                if f.is_file():
                    raw += f.stat().st_size
                    zf.write(f, f.relative_to(gdir))
        zsz = tmpz.stat().st_size
        tmpz.unlink()
        sizes[gdir.name] = (raw + 1023) // 1024
        tot_raw += raw
        tot_zip += zsz
        print(f"  {gdir.name:18s}: raw={raw/1024/1024:5.2f} MB  zip={zsz/1024/1024:5.2f} MB")
    th_zip = 0
    tmpz = ROOT / "out" / "_th.zip"
    with zipfile.ZipFile(tmpz, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for f in THUMBS.rglob("*"):
            if f.is_file():
                zf.write(f, f.relative_to(THUMBS))
    th_zip = tmpz.stat().st_size
    tmpz.unlink()
    print(f"  {'thumbs':18s}: zip={th_zip/1024/1024:5.2f} MB")
    print(f"  TOTAL ASSETS ZIP  : {(tot_zip + th_zip)/1024/1024:5.2f} MB (games raw={tot_raw/1024/1024:.2f} MB)")
    for g in cat:
        if g["slug"] in sizes:
            g["size_kb"] = sizes[g["slug"]]
    cat_path.write_text(json.dumps(cat, ensure_ascii=False, indent=2), "utf-8")

if __name__ == "__main__":
    fix_games()
    optimize_assets()
    measure_and_update_catalog()
