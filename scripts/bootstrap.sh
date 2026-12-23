#!/usr/bin/env bash
set -euo pipefail

# Bootstrap pinned Pion compiler & Invar UI dependencies for Pion Arcade.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PION_COMMIT="${PION_COMMIT:-062d379dab58da5ad1d0272fed712c28c1f6a4d9}"
INVAR_COMMIT="${INVAR_COMMIT:-23cfce02894c65e1cba4af861e5d3a2842bcc573}"
WASM_VM_TAG="${WASM_VM_TAG:-wasm_vm-v0.1.7}"

mkdir -p deps

if [[ ! -d deps/invar ]]; then
  git clone https://github.com/AFK-surf/invar.git deps/invar
  git -C deps/invar checkout "$INVAR_COMMIT"
fi

if [[ ! -d deps/wasm_vm ]]; then
  tmp_pkgs="$(mktemp -d)"
  git clone --depth 1 --branch "$WASM_VM_TAG" https://github.com/AFK-surf/pion-packages.git "$tmp_pkgs"
  mv "$tmp_pkgs/packages/wasm_vm" deps/wasm_vm
  rm -rf "$tmp_pkgs"
fi

if grep -q "if rpc < 0L" deps/wasm_vm/src/exec.pion deps/wasm_vm/src/exec_cold.pion 2>/dev/null; then
  patch -d deps/wasm_vm -p1 < scripts/wasm-vm-tagged-ptr.patch
fi

if [[ ! -d .pion ]]; then
  echo "Clone AFK-surf/pion at $PION_COMMIT, build pionc2 + qbe + libpionrt.a into .pion/out, and copy std/ + runtime/ into .pion/."
  echo "Expected exports in scripts/env.sh: PIONC, PION_QBE, PION_RT_LIB, PION_STD, PION_RUNTIME_DIR, ANDROID_SDK, ANDROID_NDK."
  exit 1
fi

echo "Dependencies ready. Run: source scripts/env.sh && \$PIONC test packages/core && \$PIONC test packages/app"
