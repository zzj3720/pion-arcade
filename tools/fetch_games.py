#!/usr/bin/env python3
"""Fetch idle130 catalog, thumbnails, and all offline-playable incremental games into assets/."""
import concurrent.futures
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
GAMES_DIR = ASSETS / "games"
THUMBS_DIR = ASSETS / "thumbs"
TMP_CLONES = ROOT / ".tmp_fetch"

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"

SLUG_MAP = {
    1: "adarkroom",
    2: "antimatter",
    3: "candybox2",
    4: "cookieclicker",
    11: "paperclips",
    15: "calcevo",
    18: "evolve",
    20: "gooboo",
    30: "shark",
    32: "synergism",
    33: "prestige-tree",
    34: "theresmore",
    37: "trimps",
    52: "dodecadragons",
    62: "idle-superpowers",
    66: "imr",
    68: "kittens",
    76: "pylon-mass",
    79: "swarmsim",
    80: "god-tree",
    81: "gods-inc",
    82: "plant-tree",
    129: "primordial",
}

def http_get(url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()

def save_file(path: Path, data: bytes):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)

def git_clone_shallow(repo, dest: Path, branch=None):
    if dest.exists():
        shutil.rmtree(dest)
    cmd = ["git", "clone", "--depth", "1"]
    if branch:
        cmd += ["-b", branch]
    cmd += [f"https://github.com/{repo}.git", str(dest)]
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode != 0:
        raise RuntimeError(f"git clone {repo} ({branch}) failed: {p.stderr.strip()[:300]}")
    shutil.rmtree(dest / ".git", ignore_errors=True)

def strip_noise(d: Path):
    for root, dirs, files in os.walk(d):
        for name in list(dirs):
            if name in (".git", ".github", ".vscode", ".husky", "node_modules", "test", "tests", "__tests__", "Sample_Saves"):
                shutil.rmtree(Path(root) / name, ignore_errors=True)
                dirs.remove(name)
        for name in files:
            low = name.lower()
            if low.endswith((".map", ".md", ".tsbuildinfo", ".d.ts")) and low not in ("readme.txt",):
                try: (Path(root) / name).unlink()
                except OSError: pass

def strip_external_tags(html: str) -> str:
    # Remove known ads / analytics / widgets / unreachable g8hh counters / rocket-loader
    bad_patterns = [
        r'<script[^>]+src=["\'][^"\']*(?:googlesyndication|googletagmanager|google-analytics|gtag|sodar2|cloudflareinsights|beacon\.min|kongregate_api|freshwidget|rocket-loader|//g8hh\.com/static|//g8hh\.com/zh/core|adsbygoogle|statcounter|cnzz|baidu\.com/hm)[^"\']*["\'][^>]*>\s*</script>',
        r'<link[^>]+href=["\'][^"\']*(?:fonts\.googleapis\.com|fonts\.gstatic\.com|freshwidget|//g8hh\.com/static)[^"\']*["\'][^>]*>',
        r'<script[^>]*>[^<]*(?:adsbygoogle|gtag\(|GoogleAnalyticsObject|_hmt\.push|cloudflareinsights)[^<]*</script>',
    ]
    for pat in bad_patterns:
        html = re.sub(pat, "", html, flags=re.I | re.S)
    # Remove integrity & crossorigin attributes on local scripts that might block offline loading
    html = re.sub(r'\s+data-cfasync=["\'][^"\']*["\']', "", html, flags=re.I)
    return html

def download_assets_from_html(base_url: str, dest: Path, extra_urls=None, max_files=250):
    """Lightweight recursive static mirror for simple HTML/CSS/JS sites."""
    dest.mkdir(parents=True, exist_ok=True)
    html_bytes = http_get(base_url, timeout=20)
    html = html_bytes.decode("utf-8", "ignore")
    html = strip_external_tags(html)
    parsed_base = urllib.parse.urlparse(base_url)
    base_dir = base_url if base_url.endswith("/") else base_url.rsplit("/", 1)[0] + "/"
    base_prefix = urllib.parse.urlparse(base_dir).path

    def norm_rel(ref: str):
        ref = ref.strip()
        if not ref or ref.startswith(("data:", "blob:", "javascript:", "mailto:", "#", "http://", "https://", "//")):
            if ref.startswith(parsed_base.scheme + "://" + parsed_base.netloc + base_prefix):
                ref = ref[len(parsed_base.scheme + "://" + parsed_base.netloc + base_prefix):]
            else:
                return None
        full = urllib.parse.urljoin(base_dir, ref)
        pu = urllib.parse.urlparse(full)
        if pu.netloc != parsed_base.netloc:
            return None
        rel = pu.path
        if rel.startswith(base_prefix):
            rel = rel[len(base_prefix):]
        rel = rel.lstrip("/")
        if not rel or ".." in rel or rel.endswith("/"):
            return None
        return (full, rel)

    refs = set()
    for m in re.finditer(r'(?:src|href)=["\']([^"\']+)["\']', html, re.I):
        refs.add(m.group(1))
    for m in re.finditer(r'url\(["\']?([^"\')]+)["\']?\)', html, re.I):
        refs.add(m.group(1))
    if extra_urls:
        refs.update(extra_urls)

    queue = []
    seen = set()
    for r in refs:
        nr = norm_rel(r)
        if nr and nr[1] not in seen:
            seen.add(nr[1])
            queue.append(nr)

    save_file(dest / "index.html", html.encode("utf-8"))
    fetched = 1
    failed = []
    while queue and fetched < max_files:
        batch = queue[:12]
        queue = queue[12:]
        def grab(item):
            full, rel = item
            try:
                data = http_get(full, timeout=20)
                return (full, rel, data, None)
            except Exception as e:
                return (full, rel, None, str(e))
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
            for full, rel, data, err in ex.map(grab, batch):
                if err or data is None:
                    failed.append((rel, err))
                    continue
                save_file(dest / rel, data)
                fetched += 1
                low = rel.lower()
                if low.endswith(".css"):
                    txt = data.decode("utf-8", "ignore")
                    css_dir = full.rsplit("/", 1)[0] + "/"
                    for cm in re.finditer(r'url\(["\']?([^"\')]+)["\']?\)', txt, re.I):
                        u = cm.group(1).strip()
                        if u.startswith(("data:", "http:", "https:", "//")):
                            continue
                        j = urllib.parse.urljoin(css_dir, u)
                        pu = urllib.parse.urlparse(j)
                        if pu.netloc == parsed_base.netloc and pu.path.startswith(base_prefix):
                            nr2 = pu.path[len(base_prefix):].lstrip("/")
                            if nr2 and ".." not in nr2 and nr2 not in seen:
                                seen.add(nr2)
                                queue.append((j.split("?")[0].split("#")[0], nr2))
    return fetched, failed

def dir_size_kb(d: Path) -> int:
    total = 0
    for r, _, fs in os.walk(d):
        for f in fs:
            try: total += (Path(r) / f).stat().st_size
            except OSError: pass
    return (total + 1023) // 1024

def fetch_catalog_and_thumbs():
    print("==> Fetching idle130 catalog & thumbnails...")
    html = http_get("https://idle130.deed.page/").decode("utf-8")
    m = re.search(r"const GAMES\s*=\s*(\[.*?\]);", html, re.S) or re.search(r"GAMES\s*=\s*(\[.*?\]);", html, re.S)
    games = json.loads(m.group(1))
    THUMBS_DIR.mkdir(parents=True, exist_ok=True)

    def fetch_thumb(g):
        gid = g["i"]
        src_rel = g.get("cover") or g.get("pic")
        if not src_rel:
            return None
        ext = os.path.splitext(src_rel)[1].lower() or ".jpg"
        raw_path = THUMBS_DIR / f"g{gid:03d}_raw{ext}"
        out_path = THUMBS_DIR / f"g{gid:03d}.jpg"
        if out_path.exists() and out_path.stat().st_size > 1000:
            return f"thumbs/g{gid:03d}.jpg"
        try:
            data = http_get(f"https://idle130.deed.page/{src_rel}", timeout=15)
            raw_path.write_bytes(data)
            # Resize & convert to compact JPEG via sips (macOS built-in)
            subprocess.run(
                ["sips", "-s", "format", "jpeg", "-s", "formatOptions", "72", "-Z", "380", str(raw_path), "--out", str(out_path)],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False,
            )
            if raw_path.exists():
                raw_path.unlink()
            if out_path.exists() and out_path.stat().st_size > 500:
                return f"thumbs/g{gid:03d}.jpg"
        except Exception as e:
            if raw_path.exists():
                raw_path.unlink()
        return None

    # Fetch all 130 thumbnails (compact ~15KB each => ~1.9MB total)
    thumb_map = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
        results = list(ex.map(fetch_thumb, games))
    for g, t in zip(games, results):
        if t:
            thumb_map[g["i"]] = t
    print(f"  Fetched {len(thumb_map)}/130 thumbnails ({dir_size_kb(THUMBS_DIR)} KB)")
    return games, thumb_map

def localize_jquery(html: str, dest: Path, url="https://code.jquery.com/jquery-3.6.0.min.js", local="vendor/jquery-3.6.0.min.js"):
    target = dest / local
    if not target.exists():
        data = http_get(url, timeout=15)
        save_file(target, data)
    return re.sub(r'https://code\.jquery\.com/jquery-[^"\']+\.js', local, html, flags=re.I)

def fetch_one_game(slug: str):
    dest = GAMES_DIR / slug
    if dest.exists():
        shutil.rmtree(dest)
    lang = "en"
    mobile_mode = "fit"

    if slug == "paperclips":
        git_clone_shallow("zhang-astronaut/paperclips-zh", dest)
        strip_noise(dest)
        # Keep only web game files
        for extra in ("android", "ios", "scripts", "build"):
            if (dest / extra).exists():
                shutil.rmtree(dest / extra, ignore_errors=True)
        idx = dest / "index.html"
        if not idx.exists():
            # fallback index2.html
            if (dest / "index2.html").exists():
                shutil.copy2(dest / "index2.html", idx)
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        idx.write_text(html, "utf-8")
        lang = "zh"
        mobile_mode = "native"

    elif slug == "adarkroom":
        git_clone_shallow("doublespeakgames/adarkroom", dest)
        strip_noise(dest)
        # Keep only en, zh_cn, zh_tw languages to save space
        lang_dir = dest / "lang"
        if lang_dir.exists():
            for child in lang_dir.iterdir():
                if child.is_dir() and child.name not in ("zh_cn", "zh_tw", "en"):
                    shutil.rmtree(child, ignore_errors=True)
        # Prune large unused audio if > 5 MB
        audio_dir = dest / "audio"
        if audio_dir.exists() and dir_size_kb(audio_dir) > 3500:
            shutil.rmtree(audio_dir, ignore_errors=True)
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        # Remove broken CDN fallback if offline
        html = re.sub(r'https://ajax\.googleapis\.com/[^"\']+', 'lib/jquery.min.js', html)
        idx.write_text(html, "utf-8")
        lang = "zh"
        mobile_mode = "fit"

    elif slug == "antimatter":
        git_clone_shallow("IvarK/AntimatterDimensionsSourceCode", dest, branch="gh-pages")
        strip_noise(dest)
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        idx.write_text(html, "utf-8")
        lang = "en"
        mobile_mode = "fit"

    elif slug == "candybox2":
        git_clone_shallow("candybox2/candybox2.github.io", dest)
        strip_noise(dest)
        # Overlay Chinese chs.js from candybox2.g8hh.com.cn if accessible
        try:
            chs = http_get("https://candybox2.g8hh.com.cn/chs.js", timeout=12)
            save_file(dest / "chs.js", chs)
            idx = dest / "index.html"
            html = strip_external_tags(idx.read_text("utf-8", "ignore"))
            # Add chs.js right before </body> (note: strip g8hh external core.js dependency)
            if "chs.js" not in html:
                # Minimal inline CN_REGEXP_FILTER fallback + chs.js
                stub = '<script src="chs.js"></script>'
                # Actually fetch core.js from g8hh and keep locally!
                try:
                    core = http_get("https://g8hh.com/zh/core.js", timeout=12)
                    save_file(dest / "g8hh_core.js", core)
                    stub = '<script src="chs.js"></script><script src="g8hh_core.js"></script>'
                except Exception:
                    pass
                html = html.replace("</body>", stub + "</body>")
            idx.write_text(html, "utf-8")
            lang = "zh"
        except Exception as e:
            print(f"    candybox2 zh overlay skipped: {e}")
            lang = "en"
        mobile_mode = "wide"

    elif slug == "cookieclicker":
        # Use ozh/cookieclicker gh-pages (2026 up to date, has built-in loc/ZH-CN.js!)
        git_clone_shallow("ozh/cookieclicker", dest, branch="gh-pages")
        strip_noise(dest)
        # Keep only EN and ZH-CN / ZH-TW loc files
        loc_dir = dest / "loc"
        if loc_dir.exists():
            for f in list(loc_dir.iterdir()):
                if f.is_file() and f.name not in ("EN.js", "ZH-CN.js", "ZH-TW.js"):
                    f.unlink()
        # Prune snd/ if bulky (optional sound)
        snd_dir = dest / "snd"
        if snd_dir.exists() and dir_size_kb(snd_dir) > 3500:
            shutil.rmtree(snd_dir, ignore_errors=True)
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        html = html.replace("showads.js", "")
        idx.write_text(html, "utf-8")
        lang = "zh"
        mobile_mode = "wide"

    elif slug == "calcevo":
        git_clone_shallow("spotky1004/Calculator-Evolution", dest)
        strip_noise(dest)
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        idx.write_text(html, "utf-8")
        lang = "en"
        mobile_mode = "fit"

    elif slug == "evolve":
        # g8hh/evolve is 2026-06 updated and Chinese!
        git_clone_shallow("g8hh/evolve", dest)
        strip_noise(dest)
        # Remove docs/wiki if present to save space
        for x in ("wiki.html", "buildWiki.js", "buildWikiDebug.js", "buildEvolve.js", "buildEvolveDebug.js", "Dockerfile"):
            p = dest / x
            if p.exists():
                p.unlink()
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        idx.write_text(html, "utf-8")
        lang = "zh"
        mobile_mode = "fit"

    elif slug == "gooboo":
        git_clone_shallow("Tendsty/gooboo", dest, branch="gh-pages")
        strip_noise(dest)
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        # Strip /gooboo/ base prefix so root-relative /js/... /css/... work at /
        html = html.replace('"/gooboo/', '"/').replace("'/gooboo/", "'/")
        idx.write_text(html, "utf-8")
        # Also replace /gooboo/ public path in js bundles if present
        for js in (dest / "js").glob("*.js") if (dest / "js").exists() else []:
            txt = js.read_text("utf-8", "ignore")
            if '"/gooboo/"' in txt:
                js.write_text(txt.replace('"/gooboo/"', '"/"'), "utf-8")
        lang = "en"
        mobile_mode = "native"

    elif slug == "shark":
        git_clone_shallow("MrRedShark77/shark-incremental", dest)
        strip_noise(dest)
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        idx.write_text(html, "utf-8")
        lang = "en"
        mobile_mode = "fit"

    elif slug == "synergism":
        # Use g8hh/Synergism (updated 2026-12-07, Chinese!)
        git_clone_shallow("g8hh/Synergism", dest)
        strip_noise(dest)
        idx = dest / "index.html"
        if not idx.exists():
            # Maybe files are in dist/ or root
            raise RuntimeError("g8hh/Synergism missing index.html")
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        idx.write_text(html, "utf-8")
        lang = "zh"
        mobile_mode = "fit"

    elif slug == "prestige-tree":
        git_clone_shallow("g8hh/prestige-tree", dest)
        strip_noise(dest)
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        idx.write_text(html, "utf-8")
        lang = "zh"
        mobile_mode = "fit"

    elif slug == "theresmore":
        # Mirror SPA from https://www.theresmoregame.com/play/
        fetched, failed = download_assets_from_html("https://www.theresmoregame.com/play/", dest, max_files=180)
        idx = dest / "index.html"
        html = idx.read_text("utf-8", "ignore")
        # Strip /play/ prefix so static/js/... works at /
        html = html.replace('"/play/', '"/').replace("'/play/", "'/")
        idx.write_text(html, "utf-8")
        # Check if main.js references /play/static/ or remote API
        js_dir = dest / "static" / "js"
        if js_dir.exists():
            for jf in js_dir.glob("*.js"):
                txt = jf.read_text("utf-8", "ignore")
                if "/play/" in txt:
                    jf.write_text(txt.replace('"/play/', '"/'), "utf-8")
        lang = "en"
        mobile_mode = "native"
        print(f"    theresmore mirrored {fetched} files, failed={len(failed)}")

    elif slug == "trimps":
        git_clone_shallow("Trimps/Trimps.github.io", dest)
        strip_noise(dest)
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        idx.write_text(html, "utf-8")
        lang = "en"
        mobile_mode = "wide"

    elif slug == "dodecadragons":
        fetched, failed = download_assets_from_html("https://demonin.com/games/dodecaDragons/", dest, max_files=200)
        idx = dest / "index.html"
        html = idx.read_text("utf-8", "ignore")
        html = localize_jquery(html, dest, "https://code.jquery.com/jquery-3.6.0.min.js", "vendor/jquery-3.6.0.min.js")
        idx.write_text(html, "utf-8")
        lang = "en"
        mobile_mode = "fit"
        print(f"    dodecadragons mirrored {fetched} files, failed={len(failed)}")

    elif slug == "imr":
        git_clone_shallow("g8hh/incremental-mass-rewritten", dest)
        strip_noise(dest)
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        idx.write_text(html, "utf-8")
        lang = "zh"
        mobile_mode = "fit"

    elif slug == "kittens":
        git_clone_shallow("bloodrizer/kittensgame", dest)
        strip_noise(dest)
        # Keep only en, zh, zht i18n
        i18n_dir = dest / "res" / "i18n"
        if i18n_dir.exists():
            for f in list(i18n_dir.iterdir()):
                if f.is_file() and f.name not in ("en.json", "zh.json", "zht.json"):
                    f.unlink()
                elif f.is_dir():
                    shutil.rmtree(f, ignore_errors=True)
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        idx.write_text(html, "utf-8")
        lang = "zh"
        mobile_mode = "wide"

    elif slug == "pylon-mass":
        git_clone_shallow("MrRedShark77/Pylon-of-the-Mass", dest)
        strip_noise(dest)
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        idx.write_text(html, "utf-8")
        lang = "en"
        mobile_mode = "fit"

    elif slug == "swarmsim":
        fetched, failed = download_assets_from_html("https://www.swarmsim.com/", dest, max_files=200)
        idx = dest / "index.html"
        html = idx.read_text("utf-8", "ignore")
        idx.write_text(html, "utf-8")
        lang = "en"
        mobile_mode = "native"
        print(f"    swarmsim mirrored {fetched} files, failed={len(failed)}")

    elif slug == "god-tree":
        git_clone_shallow("Icecreamdudes/Incremental-God-Tree", dest)
        strip_noise(dest)
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        idx.write_text(html, "utf-8")
        lang = "en"
        mobile_mode = "fit"

    elif slug == "gods-inc":
        git_clone_shallow("Icecreamdudes/godsofincremental", dest)
        strip_noise(dest)
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        idx.write_text(html, "utf-8")
        lang = "en"
        mobile_mode = "fit"

    elif slug == "plant-tree":
        git_clone_shallow("thenonymous/The-Plant-Tree-Rewritten", dest, branch="the-generic-tree")
        strip_noise(dest)
        idx = dest / "index.html"
        html = strip_external_tags(idx.read_text("utf-8", "ignore"))
        idx.write_text(html, "utf-8")
        lang = "en"
        mobile_mode = "fit"

    elif slug == "primordial":
        fetched, failed = download_assets_from_html("https://louigiverona.com/primordial/0.2/", dest, max_files=80)
        lang = "en"
        mobile_mode = "fit"
        print(f"    primordial mirrored {fetched} files, failed={len(failed)}")

    elif slug == "idle-superpowers":
        # Probe Unity WebGL Build size first!
        raise RuntimeError("Unity WebGL (.br compressed wasm/data) — skip unless tiny")

    else:
        raise RuntimeError(f"Unknown slug: {slug}")

    # Verify index.html exists
    if not (dest / "index.html").exists():
        raise RuntimeError(f"{slug} has no index.html after fetch")
    sz = dir_size_kb(dest)
    return {"slug": slug, "lang": lang, "mobile_mode": mobile_mode, "size_kb": sz, "entry": "index.html"}

def main():
    GAMES_DIR.mkdir(parents=True, exist_ok=True)
    raw_games, thumb_map = fetch_catalog_and_thumbs()

    only_slugs = set(sys.argv[1:]) if len(sys.argv) > 1 else None
    results = {}
    for gid, slug in SLUG_MAP.items():
        if only_slugs and slug not in only_slugs:
            continue
        if slug == "idle-superpowers":
            print(f"  SKIP {slug}: Unity WebGL (.br)")
            continue
        print(f"==> Fetching [{gid:3d}] {slug} ...")
        try:
            info = fetch_one_game(slug)
            results[gid] = info
            print(f"  OK {slug}: {info['size_kb']} KB, lang={info['lang']}, mobile={info['mobile_mode']}")
        except Exception as e:
            print(f"  FAIL {slug}: {e}")

    # Build catalog.json keeping all 130 games
    catalog = []
    for g in raw_games:
        gid = g["i"]
        info = results.get(gid)
        # Preserve existing info if running partial refetch
        entry = {
            "id": gid,
            "slug": info["slug"] if info else SLUG_MAP.get(gid, f"g{gid:03d}"),
            "name": g["name"],
            "cn": g.get("cn", ""),
            "tier": g["tier"],
            "kind": g["kind"],
            "note": g.get("note", ""),
            "about": g.get("about", ""),
            "tags": g.get("tags", []),
            "url": g.get("url", ""),
            "thumb": thumb_map.get(gid, ""),
            "playable": info is not None,
            "lang": info["lang"] if info else "",
            "entry": info["entry"] if info else "",
            "size_kb": info["size_kb"] if info else 0,
            "mobile_mode": info["mobile_mode"] if info else "",
        }
        catalog.append(entry)

    out_json = ASSETS / "catalog.json"
    out_json.write_text(json.dumps(catalog, ensure_ascii=False, indent=2), "utf-8")
    total_kb = sum(r["size_kb"] for r in results.values())
    print(f"\nDONE! Playable={len(results)}/22, total games raw size={total_kb/1024:.2f} MB, thumbs={dir_size_kb(THUMBS_DIR)/1024:.2f} MB")

if __name__ == "__main__":
    main()
