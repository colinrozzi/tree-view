#!/usr/bin/env bash
# package.sh — build the tree as one bundled package (experiment 0350): tree.wisp, its files
# (assets.wisp and assets/, generated from web/ by tools/assets.sh) and package-start.wisp, built
# into the Wisp actor with `theater-repl bundle --manifest package/tree-view.toml`, so the package
# imports only the interfaces that manifest grants and evaluates nothing sent to it. The package
# carries that theater-repl's own interpreter: the release is built with the one WISP names
# (flake.nix); the bytes depend only on it and the sources. Writes dist/tree-view.wasm.
#   ./package.sh [OUT]    (THEATER_REPL: the theater-repl to build with; binaryen's wasm-merge on PATH)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); TR=${THEATER_REPL:-theater-repl}
out=$(mkdir -p "${1:-$here/dist}" && cd "${1:-$here/dist}" && pwd)
cd "$here"
"$TR" bundle --manifest package/tree-view.toml "$out/tree-view" . \
  package-start.wisp tree.wisp assets.wisp assets/part-*.wisp >/dev/null
rm -f "$out/tree-view.wisp"
echo "$out/tree-view.wasm"
