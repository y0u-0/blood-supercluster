#!/bin/sh
# Builds build/wasm.js, and on macOS and Linux the native library build/libsupercluster.
#
# Needs Blood 0.0.24, and a clang with the wasm32 target and wasm-ld, from LLVM or the WASI SDK.
# Set BLOOD, BLOOD_WASM_CC and BLOOD_WASM_LD if they are not on PATH.
set -eu
cd "$(dirname "$0")"
blood="${BLOOD:-blood}"
version=$("$blood" --version | cut -d' ' -f2)
[ "$version" = 0.0.24 ] || { echo "Expected Blood 0.0.24, got ${version:-none}. Set BLOOD to its path." >&2; exit 1; }
mkdir -p build
"$blood" check --all-errors

BLOOD_CC="${BLOOD_WASM_CC:-clang}" BLOOD_WASM_LD="${BLOOD_WASM_LD:-wasm-ld}" \
  "$blood" build supercluster.root --target wasm32-unknown-unknown --emit cdylib -o build/supercluster.wasm
# As text inside a module, the code loads the same way in Node, browsers and bundlers.
printf 'export default "%s";\n' "$(base64 < build/supercluster.wasm | tr -d '\n')" > build/wasm.js

case "$(uname -s)" in Darwin) library=libsupercluster.dylib ;; Linux) library=libsupercluster.so ;; *) exit 0 ;; esac
# Without `--lto full`, Blood leaves some `@inline(always)` functions as calls, which makes searches
# 1.7 times slower: https://github.com/anomalyco/blood/issues/2423
"$blood" build supercluster.root --emit cdylib --lto full -o "build/$library"
