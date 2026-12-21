#!/usr/bin/env python3
"""Pack all 22 playable games under assets/games/<slug>/ into deterministic DEFLATE
archives in out/packs/<slug>.zip and update assets/catalog.json + out/packs/catalog.json
with pack_url, pack_sha256, pack_size, pack_rev, and honest compressed size_kb."""

import hashlib
import json
import os
import shutil
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets")
GAMES_DIR = os.path.join(ASSETS, "games")
CAT_PATH = os.path.join(ASSETS, "catalog.json")
OUT_PACKS = os.path.join(ROOT, "out", "packs")
BASE_URL = "https://github.com/zzj3720/pion-arcade/releases/download/games-v1"
PACK_REV = 1


def zip_game(slug):
    src = os.path.join(GAMES_DIR, slug)
    if not os.path.isdir(src):
        raise FileNotFoundError(f"missing game dir: {src}")
    dest = os.path.join(OUT_PACKS, f"{slug}.zip")
    with zipfile.ZipFile(dest, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for dirpath, dirnames, filenames in os.walk(src):
            dirnames.sort()
            filenames.sort()
            for fn in filenames:
                if fn == ".DS_Store" or fn.endswith(".tmp"):
                    continue
                full = os.path.join(dirpath, fn)
                rel = os.path.relpath(full, src).replace(os.sep, "/")
                zi = zipfile.ZipInfo(rel, date_time=(2026, 1, 1, 0, 0, 0))
                zi.compress_type = zipfile.ZIP_DEFLATED
                with open(full, "rb") as f:
                    zf.writestr(zi, f.read(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    h = hashlib.sha256()
    with open(dest, "rb") as f:
        while True:
            chunk = f.read(65536)
            if not chunk:
                break
            h.update(chunk)
    return dest, os.path.getsize(dest), h.hexdigest()


def main():
    os.makedirs(OUT_PACKS, exist_ok=True)
    cat = json.load(open(CAT_PATH, encoding="utf-8"))
    total_bytes = 0
    count = 0
    for g in cat:
        if g.get("playable"):
            slug = g["slug"]
            dest, sz, sha = zip_game(slug)
            g["pack_url"] = f"{BASE_URL}/{slug}.zip"
            g["pack_sha256"] = sha
            g["pack_size"] = sz
            g["pack_rev"] = PACK_REV
            g["size_kb"] = max(1, (sz + 512) // 1024)
            total_bytes += sz
            count += 1
            print(f"  {slug:16s} {sz / 1024:7.1f} KB  {sha[:12]}...")
        else:
            g.pop("pack_url", None)
            g.pop("pack_sha256", None)
            g.pop("pack_size", None)
            g.pop("pack_rev", None)

    with open(CAT_PATH, "w", encoding="utf-8") as f:
        json.dump(cat, f, ensure_ascii=False, indent=2)
    shutil.copy2(CAT_PATH, os.path.join(OUT_PACKS, "catalog.json"))
    print(f"Packed {count} games -> {OUT_PACKS} ({total_bytes / (1024 * 1024):.2f} MB total)")


if __name__ == "__main__":
    main()
