#!/usr/bin/env python3
"""Generate out/android/latest.json from AndroidManifest.xml, built APK, optional deltas and adapters pack."""
import argparse
import hashlib
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, "android/app/src/main/AndroidManifest.xml")


def file_sha_size(path: str) -> tuple[str, int]:
    data = open(path, "rb").read()
    return hashlib.sha256(data).hexdigest(), len(data)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("apk_path", nargs="?")
    parser.add_argument("out_path", nargs="?")
    parser.add_argument("--delta", action="append", default=[], help="from_code:delta_path")
    parser.add_argument("--adapters", default="", help="rev:adapters_zip_path")
    args = parser.parse_args()

    xml = open(MANIFEST, "r", encoding="utf-8").read()
    m_code = re.search(r'android:versionCode="(\d+)"', xml)
    m_name = re.search(r'android:versionName="([^"]+)"', xml)
    if not m_code or not m_name:
        print("ERROR: missing versionCode/versionName in AndroidManifest.xml", file=sys.stderr)
        return 1
    version_code = int(m_code.group(1))
    version = m_name.group(1)
    filename = f"pion-arcade-v{version}.apk"
    apk_path = args.apk_path or os.path.join(ROOT, "out/android", filename)
    out_path = args.out_path or os.path.join(ROOT, "out/android/latest.json")
    if not os.path.isfile(apk_path):
        print(f"ERROR: APK not found: {apk_path}", file=sys.stderr)
        return 1

    apk_sha256, apk_size = file_sha_size(apk_path)
    base_dl = f"https://github.com/zzj3720/pion-arcade/releases/download/v{version}"
    feed: dict = {
        "version": version,
        "version_code": version_code,
        "file": filename,
        "url": f"{base_dl}/{filename}",
        "sha256": apk_sha256,
        "size": apk_size,
        "notes": f"Pion Arcade v{version}",
    }

    deltas: dict = {}
    for spec in args.delta:
        if ":" not in spec:
            print(f"ERROR: invalid --delta spec: {spec}", file=sys.stderr)
            return 1
        code_s, dpath = spec.split(":", 1)
        code = int(code_s)
        if code <= 0 or not os.path.isfile(dpath):
            print(f"ERROR: missing delta file for code {code_s}: {dpath}", file=sys.stderr)
            return 1
        dsha, dsz = file_sha_size(dpath)
        if dsz >= int(apk_size * 0.85):
            print(f"WARN: skipping oversized delta {dpath} ({dsz} >= 85% of {apk_size})", file=sys.stderr)
            continue
        deltas[str(code)] = {
            "url": os.path.basename(dpath),
            "sha256": dsha,
            "size": dsz,
            "makes_sha256": apk_sha256,
            "makes_size": apk_size,
        }
    if deltas:
        feed["deltas"] = deltas

    if args.adapters:
        if ":" not in args.adapters:
            print(f"ERROR: invalid --adapters spec: {args.adapters}", file=sys.stderr)
            return 1
        rev_s, apath = args.adapters.split(":", 1)
        rev = int(rev_s)
        if rev <= 0 or not os.path.isfile(apath):
            print(f"ERROR: missing adapters zip: {apath}", file=sys.stderr)
            return 1
        asha, asz = file_sha_size(apath)
        feed["adapters"] = {
            "rev": rev,
            "url": f"{base_dl}/{os.path.basename(apath)}",
            "sha256": asha,
            "size": asz,
        }

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(feed, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(
        f"Wrote {out_path} (v{version} code={version_code} size={apk_size} "
        f"sha256={apk_sha256} deltas={list(deltas.keys())} adapters={'yes' if 'adapters' in feed else 'no'})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
