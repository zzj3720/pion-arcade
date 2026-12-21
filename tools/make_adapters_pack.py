#!/usr/bin/env python3
"""Build a deterministic adapters/shim hot-update zip from assets/__gp_shim.js and assets/adapters/*."""
import hashlib
import json
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets")
ADAPTERS = os.path.join(ASSETS, "adapters")
VERSION_FILE = os.path.join(ADAPTERS, "version.json")


def main() -> int:
    ver_obj = json.load(open(VERSION_FILE, "r", encoding="utf-8"))
    rev = int(ver_obj["rev"])
    if rev <= 0:
        print(f"ERROR: invalid adapters rev: {rev}", file=sys.stderr)
        return 1
    out_dir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "out/android")
    os.makedirs(out_dir, exist_ok=True)
    name = f"pion-arcade-adapters-r{rev}.zip"
    out_path = os.path.join(out_dir, name)

    entries = [
        (os.path.join(ASSETS, "__gp_shim.js"), "__gp_shim.js"),
        (VERSION_FILE, "adapters/version.json"),
    ]
    for fn in sorted(os.listdir(ADAPTERS)):
        if fn.endswith(".css"):
            entries.append((os.path.join(ADAPTERS, fn), f"adapters/{fn}"))

    entries.sort(key=lambda pair: pair[1])

    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for src, arc in entries:
            data = open(src, "rb").read()
            zi = zipfile.ZipInfo(arc, date_time=(1980, 1, 1, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            z.writestr(zi, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)

    raw = open(out_path, "rb").read()
    sha = hashlib.sha256(raw).hexdigest()
    print(json.dumps({"rev": rev, "file": name, "path": out_path, "size": len(raw), "sha256": sha, "entries": len(entries)}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
