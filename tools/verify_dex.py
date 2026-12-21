#!/usr/bin/env python3
"""Verify DEX class completeness of an APK against its own classes*.dex + android.jar."""
import os, re, subprocess, sys, zipfile

def dex_classes(dex_path, dexdump):
    out = subprocess.check_output([dexdump, "-f", dex_path], text=True, errors="ignore")
    defs = set()
    refs = set()
    for line in out.splitlines():
        s = line.strip()
        if s.startswith("Class descriptor"):
            m = re.search(r"'L([^;]+);'", s)
            if m:
                defs.add(m.group(1))
    # Also dump full headers/bytecode via -d for type/class refs
    out_d = subprocess.check_output([dexdump, dex_path], text=True, errors="ignore")
    for m in re.finditer(r"L([a-zA-Z0-9_$/]+);", out_d):
        cls = m.group(1)
        refs.add(cls)
    return defs, refs

def main():
    apk = sys.argv[1]
    android_jar = sys.argv[2]
    dexdump = sys.argv[3]

    with zipfile.ZipFile(android_jar) as z:
        sdk_classes = {n[:-6] for n in z.namelist() if n.endswith(".class")}

    work = os.path.dirname(apk) + "/dex_check_tmp"
    os.makedirs(work, exist_ok=True)
    all_defs = set()
    all_refs = set()
    with zipfile.ZipFile(apk) as z:
        dex_names = sorted(n for n in z.namelist() if re.match(r"classes\d*\.dex$", n))
        for dn in dex_names:
            p = os.path.join(work, dn)
            with open(p, "wb") as f:
                f.write(z.read(dn))
            defs, refs = dex_classes(p, dexdump)
            print(f"{dn}: {len(defs)} defined classes")
            all_defs |= defs
            all_refs |= refs

    # Filter out strictly optional / compile-only / JDK-internal descriptors
    IGNORE_PREFIXES = (
        "java/", "javax/", "android/", "dalvik/", "sun/", "org/w3c/", "org/xml/",
        "org/json/", "org/apache/", "junit/",
        "androidx/window/extensions/",
        "androidx/window/sidecar/",
        "org/jspecify/",
        "com/google/errorprone/",
        "org/checkerframework/",
        "org/codehaus/mojo/animal_sniffer/",
        "com/google/j2objc/",
        "kotlin/jvm/internal/SerializedIr",
    )
    missing = []
    for r in sorted(all_refs):
        if r in all_defs or r in sdk_classes:
            continue
        if any(r.startswith(pfx) for pfx in IGNORE_PREFIXES):
            continue
        # Only care about real app/library packages (ignore bogus string matches ending in non-class text)
        if not any(r.startswith(p) for p in ("dev/invar/", "dev/zzj/", "androidx/", "kotlin/", "kotlinx/", "com/google/", "com/jcraft/", "org/jetbrains/")):
            continue
        missing.append(r)

    print(f"Total defined: {len(all_defs)}, SDK: {len(sdk_classes)}, missing runtime refs: {len(missing)}")
    for m in missing[:60]:
        print("  MISSING:", m)
    # Clean tmp
    for fn in os.listdir(work):
        os.remove(os.path.join(work, fn))
    os.rmdir(work)
    if missing:
        sys.exit(1)

if __name__ == "__main__":
    main()
