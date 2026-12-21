#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT"
source "$ROOT/scripts/env.sh"

OUT="$ROOT/out/android"
BUILD_TOOLS="$ANDROID_SDK/build-tools/36.0.0"
PLATFORM_JAR="$ANDROID_SDK/platforms/android-36/android.jar"
LLVM_STRIP="$ANDROID_NDK/toolchains/llvm/prebuilt/darwin-x86_64/bin/llvm-strip"
KEYSTORE="$HOME/.android/debug.keystore"
BUNDLE_GAMES="${BUNDLE_GAMES:-0}"
VERSION_NAME="$(python3 - <<'PY' "$ROOT/android/app/src/main/AndroidManifest.xml"
import re, sys
xml = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r'android:versionName="([^"]+)"', xml)
print(m.group(1) if m else "0.0.0")
PY
)"
FINAL_APK="$OUT/pion-arcade-v${VERSION_NAME}.apk"

mkdir -p "$OUT" "$ROOT/android/app/src/main/jniLibs/arm64-v8a"

if [[ "${SKIP_SO:-0}" != "1" ]]; then
  echo "==> [1/6] Building Android ARM64 libinvar_android.so..."
  "$PIONC" build --release --target android_arm64 --entry-symbol invar_main \
    --emit-cdylib "$OUT/libinvar_android_unstripped.so" packages/app
  "$LLVM_STRIP" --strip-unneeded \
    "$OUT/libinvar_android_unstripped.so" \
    -o "$ROOT/android/app/src/main/jniLibs/arm64-v8a/libinvar_android.so"
fi
ls -lh "$ROOT/android/app/src/main/jniLibs/arm64-v8a/libinvar_android.so"

echo "==> [2/6] Compiling resources with aapt2..."
rm -rf "$OUT/res-compiled" "$OUT/gen" "$OUT/classes" "$OUT/dex" "$OUT/jars"
mkdir -p "$OUT/res-compiled" "$OUT/gen" "$OUT/classes" "$OUT/dex" "$OUT/jars"

"$BUILD_TOOLS/aapt2" compile --dir "$ROOT/deps/invar/android/app/src/main/res" -o "$OUT/res-compiled/invar.zip"
"$BUILD_TOOLS/aapt2" compile --dir "$ROOT/android/app/src/main/res" -o "$OUT/res-compiled/app.zip"
"$BUILD_TOOLS/aapt2" link \
  -I "$PLATFORM_JAR" \
  --manifest "$ROOT/android/app/src/main/AndroidManifest.xml" \
  --extra-packages dev.invar \
  --java "$OUT/gen" \
  --min-sdk-version 30 \
  --target-sdk-version 36 \
  --auto-add-overlay \
  -o "$OUT/res.apk" \
  -R "$OUT/res-compiled/app.zip" \
  "$OUT/res-compiled/invar.zip"

echo "==> [3/6] Gathering deduplicated runtime JARs..."
COMPILE_JARS_DIR="$HOME/.cache/invar/android-compile-jars"
python3 "$ROOT/deps/invar/scripts/fetch-android-compile-jars.py" --out "$COMPILE_JARS_DIR"
python3 - <<'PY' "$ROOT" "$OUT/jars" "$OUT/jars_list.txt" "$COMPILE_JARS_DIR"
import os, re, shutil, sys, zipfile

root, out_dir, list_path, cache_comp = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
m2 = os.path.expanduser("~/.cache/mbui-apk/m2")
comp_dirs = [cache_comp, os.path.join(root, "out/android/compile-jars")]

# Required runtime groups/artifacts for dev.invar.*
WANT = {
    "androidx.annotation:annotation",
    "androidx.annotation:annotation-experimental",
    "androidx.annotation:annotation-jvm",
    "androidx.arch.core:core-common",
    "androidx.arch.core:core-runtime",
    "androidx.collection:collection",
    "androidx.collection:collection-jvm",
    "androidx.concurrent:concurrent-futures",
    "androidx.core:core",
    "androidx.core:core-ktx",
    "androidx.core:core-viewtree",
    "androidx.interpolator:interpolator",
    "androidx.lifecycle:lifecycle-common",
    "androidx.lifecycle:lifecycle-common-jvm",
    "androidx.lifecycle:lifecycle-livedata",
    "androidx.lifecycle:lifecycle-livedata-core",
    "androidx.lifecycle:lifecycle-livedata-core-ktx",
    "androidx.lifecycle:lifecycle-runtime",
    "androidx.lifecycle:lifecycle-runtime-android",
    "androidx.lifecycle:lifecycle-viewmodel",
    "androidx.lifecycle:lifecycle-viewmodel-android",
    "androidx.lifecycle:lifecycle-viewmodel-savedstate",
    "androidx.lifecycle:lifecycle-viewmodel-savedstate-android",
    "androidx.media3:media3-common",
    "androidx.media3:media3-container",
    "androidx.media3:media3-database",
    "androidx.media3:media3-datasource",
    "androidx.media3:media3-decoder",
    "androidx.media3:media3-exoplayer",
    "androidx.media3:media3-extractor",
    "androidx.savedstate:savedstate",
    "androidx.savedstate:savedstate-android",
    "androidx.startup:startup-runtime",
    "androidx.tracing:tracing",
    "androidx.tracing:tracing-android",
    "androidx.versionedparcelable:versionedparcelable",
    "androidx.webkit:webkit",
    "androidx.window:window",
    "androidx.window:window-core",
    "androidx.window:window-core-android",
    "androidx.window:window-java",
    "com.google.guava:failureaccess",
    "com.google.guava:guava",
    "com.google.guava:listenablefuture",
    "org.jetbrains:annotations",
    "org.jetbrains.kotlin:kotlin-stdlib",
    "org.jetbrains.kotlin:kotlin-stdlib-jdk7",
    "org.jetbrains.kotlin:kotlin-stdlib-jdk8",
    "org.jetbrains.kotlinx:kotlinx-coroutines-android",
    "org.jetbrains.kotlinx:kotlinx-coroutines-core",
    "org.jetbrains.kotlinx:kotlinx-coroutines-core-jvm",
    "org.jetbrains.kotlinx:kotlinx-serialization-core",
    "org.jetbrains.kotlinx:kotlinx-serialization-core-jvm",
}

def ver_key(v):
    nums = [int(x) for x in re.findall(r'\d+', v)]
    return tuple(nums)

# Collect candidates (group:artifact -> (ver, path, is_aar))
found = {}
if os.path.isdir(m2):
    for fn in os.listdir(m2):
        if not (fn.endswith(".aar") or fn.endswith(".jar")):
            continue
        stem = fn[:-4]
        parts = stem.split("_")
        if len(parts) < 3:
            continue
        grp, art, ver = parts[0], parts[1], "_".join(parts[2:])
        key = f"{grp}:{art}"
        if key not in WANT:
            continue
        p = os.path.join(m2, fn)
        prev = found.get(key)
        if prev is None or ver_key(ver) > ver_key(prev[0]):
            found[key] = (ver, p, fn.endswith(".aar"))

# Always include verified compile-jars (takes precedence for matching artifacts, esp. androidx.webkit)
for comp in comp_dirs:
    if os.path.isdir(comp):
        for fn in os.listdir(comp):
            if not fn.endswith(".jar"):
                continue
            m = re.match(r'^([^_]+)_(.+)-([0-9][^-]*)\.jar$', fn)
            if not m:
                continue
            grp, art, ver = m.group(1), m.group(2), m.group(3)
            key = f"{grp}:{art}"
            found[key] = (ver, os.path.join(comp, fn), False)

jars = []
for key in sorted(found):
    ver, p, is_aar = found[key]
    dest = os.path.join(out_dir, f"{key.replace(':', '_')}-{ver}.jar")
    if is_aar:
        with zipfile.ZipFile(p) as z:
            if "classes.jar" in z.namelist():
                with open(dest, "wb") as f:
                    f.write(z.read("classes.jar"))
                if os.path.getsize(dest) > 22:
                    jars.append(dest)
    else:
        if os.path.getsize(p) > 22:
            shutil.copy2(p, dest)
            jars.append(dest)

# Drop empty jars that contain zero .class files (e.g. multiplatform shells or listenablefuture marker)
real_jars = []
for j in jars:
    try:
        with zipfile.ZipFile(j) as z:
            if any(n.endswith(".class") for n in z.namelist()):
                real_jars.append(j)
    except Exception:
        pass

missing = sorted(WANT - set(found.keys()))
print(f"Collected {len(real_jars)} non-empty runtime JARs.")
if missing:
    print("Note: not in local cache:", missing)

with open(list_path, "w") as f:
    for j in real_jars:
        f.write(j + "\n")
PY

echo "==> [4/6] Compiling Java sources with javac..."
CP="$PLATFORM_JAR:$(paste -sd ':' "$OUT/jars_list.txt")"
find "$ROOT/deps/invar/android/app/src/main/java" \
     "$ROOT/deps/invar/android/jzlib/src" \
     "$ROOT/android/app/src/main/java" \
     "$OUT/gen" \
     -name "*.java" | sort > "$OUT/java_sources.txt"
javac --release 17 -Xlint:-deprecation -encoding UTF-8 \
  -cp "$CP" -d "$OUT/classes" @"$OUT/java_sources.txt"

echo "==> [5/6] Dexing app classes + runtime JARs with d8..."
jar cf "$OUT/app_classes.jar" -C "$OUT/classes" .
mapfile_jars=()
while IFS= read -r line; do
  [[ -n "$line" ]] && mapfile_jars+=("$line")
done < "$OUT/jars_list.txt"

"$BUILD_TOOLS/d8" --release --min-api 30 \
  --lib "$PLATFORM_JAR" \
  --output "$OUT/dex" \
  "$OUT/app_classes.jar" \
  "${mapfile_jars[@]}"

echo "==> [6/6] Deterministic JZlib repack (dev.invar.Delta), zipalign (16KB), and signing APK..."
python3 - <<'PY' "$ROOT" "$OUT/res.apk" "$OUT/dex" "$OUT/unsigned.apk" "$BUNDLE_GAMES"
import os, sys, zipfile

root, res_apk, dex_dir, out_apk, bundle_games = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5] == "1"
so_path = os.path.join(root, "android/app/src/main/jniLibs/arm64-v8a/libinvar_android.so")
assets_dir = os.path.join(root, "assets")

with zipfile.ZipFile(out_apk, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zout:
    # 1. Resources + binary AndroidManifest (resources.arsc MUST be STORED on Android 11+)
    with zipfile.ZipFile(res_apk, "r") as zin:
        for info in zin.infolist():
            data = zin.read(info.filename)
            if info.filename == "resources.arsc":
                zi = zipfile.ZipInfo(info.filename)
                zi.compress_type = zipfile.ZIP_STORED
                zout.writestr(zi, data)
            else:
                zout.writestr(info.filename, data, compress_type=zipfile.ZIP_DEFLATED)

    # 2. DEX files
    for fn in sorted(os.listdir(dex_dir)):
        if fn.endswith(".dex"):
            zout.write(os.path.join(dex_dir, fn), fn, compress_type=zipfile.ZIP_DEFLATED)

    # 3. Native library (DEFLATE; android:extractNativeLibs="true", ELF already 16KB aligned)
    zout.write(so_path, "lib/arm64-v8a/libinvar_android.so", compress_type=zipfile.ZIP_DEFLATED)

    # 4. Assets (catalog.json, __gp_shim.js, adapters/*, thumbs/*; games/* only when BUNDLE_GAMES=1)
    count = 0
    for dirpath, dirnames, filenames in os.walk(assets_dir):
        if not bundle_games and os.path.abspath(dirpath) == os.path.abspath(assets_dir) and "games" in dirnames:
            dirnames.remove("games")
        dirnames.sort()
        filenames.sort()
        for fn in filenames:
            if fn == ".DS_Store" or fn.endswith(".tmp"):
                continue
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, assets_dir).replace(os.sep, "/")
            zout.write(full, f"assets/{rel}", compress_type=zipfile.ZIP_DEFLATED)
            count += 1
    print(f"Packed {count} asset files (bundle_games={bundle_games}) into {out_apk}")
PY

java -cp "$OUT/classes" dev.invar.Delta repack "$OUT/unsigned.apk" "$OUT/repacked.apk"
"$BUILD_TOOLS/zipalign" -f -P 16 4 "$OUT/repacked.apk" "$OUT/aligned.apk"

if [[ ! -f "$KEYSTORE" ]]; then
  KEYSTORE="$OUT/pion-arcade.keystore"
  if [[ ! -f "$KEYSTORE" ]]; then
    keytool -genkeypair -v -keystore "$KEYSTORE" \
      -storepass android -keypass android -alias androiddebugkey \
      -keyalg RSA -keysize 2048 -validity 10000 \
      -dname "CN=Pion Arcade,O=ZZJ,C=CN" >/dev/null 2>&1
  fi
fi

"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-pass pass:android \
  --key-pass pass:android \
  --ks-key-alias androiddebugkey \
  --v1-signing-enabled false \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --out "$FINAL_APK" \
  "$OUT/aligned.apk"

ADAPTERS_META="$(python3 "$ROOT/tools/make_adapters_pack.py" "$OUT")"
ADAPTERS_REV="$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["rev"])' "$ADAPTERS_META")"
ADAPTERS_ZIP="$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["path"])' "$ADAPTERS_META")"
echo "Built adapters pack: $ADAPTERS_META"

FEED_ARGS=(--adapters "${ADAPTERS_REV}:${ADAPTERS_ZIP}")
if [[ -n "${DELTA_BASES:-}" ]]; then
  FINAL_SHA="$(shasum -a 256 "$FINAL_APK" | awk '{print $1}')"
  for spec in $DELTA_BASES; do
    BASE_CODE="${spec%%:*}"
    BASE_APK="${spec#*:}"
    if [[ ! -f "$BASE_APK" ]]; then
      echo "ERROR: delta base APK not found: $BASE_APK" >&2
      exit 1
    fi
    DELTA_FILE="$OUT/pion-arcade-v${VERSION_NAME}-from-${BASE_CODE}.delta"
    VERIFY_APK="$OUT/delta-verify-${BASE_CODE}.apk"
    echo "==> Making SFDELTA1 delta from versionCode=${BASE_CODE} ($BASE_APK)..."
    node "$ROOT/tools/delta.ts" make --old-apk "$BASE_APK" --new "$FINAL_APK" --out "$DELTA_FILE" --deflate-check none
    echo "==> Verifying delta via dev.invar.Delta apply..."
    java -cp "$OUT/classes" dev.invar.Delta apply "$BASE_APK" "$DELTA_FILE" "$VERIFY_APK"
    MADE_SHA="$(shasum -a 256 "$VERIFY_APK" | awk '{print $1}')"
    rm -f "$VERIFY_APK"
    if [[ "$MADE_SHA" != "$FINAL_SHA" ]]; then
      echo "ERROR: delta round-trip SHA-256 mismatch! made=$MADE_SHA want=$FINAL_SHA" >&2
      exit 1
    fi
    echo "    VERIFIED delta SHA-256 match ($MADE_SHA) -> $(ls -lh "$DELTA_FILE" | awk '{print $5, $9}')"
    FEED_ARGS+=(--delta "${BASE_CODE}:${DELTA_FILE}")
  done
fi

python3 "$ROOT/tools/make_update_feed.py" "$FINAL_APK" "$OUT/latest.json" "${FEED_ARGS[@]}"
ls -lh "$FINAL_APK" "$ADAPTERS_ZIP" "$OUT/latest.json"
echo "APK BUILD DONE: $FINAL_APK"
