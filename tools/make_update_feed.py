#!/usr/bin/env python3
"""Generate out/android/latest.json from AndroidManifest.xml and the built APK."""
import hashlib
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, "android/app/src/main/AndroidManifest.xml")


def main() -> int:
    xml = open(MANIFEST, "r", encoding="utf-8").read()
    m_code = re.search(r'android:versionCode="(\d+)"', xml)
    m_name = re.search(r'android:versionName="([^"]+)"', xml)
    if not m_code or not m_name:
        print("ERROR: missing versionCode/versionName in AndroidManifest.xml", file=sys.stderr)
        return 1
    version_code = int(m_code.group(1))
    version = m_name.group(1)
    filename = f"pion-arcade-v{version}.apk"
    apk_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "out/android", filename)
    out_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, "out/android/latest.json")
    if not os.path.isfile(apk_path):
        print(f"ERROR: APK not found: {apk_path}", file=sys.stderr)
        return 1
    data = open(apk_path, "rb").read()
    sha256 = hashlib.sha256(data).hexdigest()
    feed = {
        "version": version,
        "version_code": version_code,
        "file": filename,
        "url": f"https://github.com/zzj3720/pion-arcade/releases/download/v{version}/{filename}",
        "sha256": sha256,
        "size": len(data),
        "notes": f"Pion Arcade v{version}",
    }
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(feed, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"Wrote {out_path} (v{version} code={version_code} size={len(data)} sha256={sha256})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
