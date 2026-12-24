#!/usr/bin/env bash
# Writes web/pdfjs*.txt and web/LICENSE.pdfjs.txt from pdf.js's own package.
# Metro cannot read that package, because it uses `import.meta`, and cannot
# bundle a worker. As assets, they load with the first file and not with the
# app, and a server compresses `.txt`.
#
# Usage: modules/pdf/web/engine/build.sh   (needs npm, node, and bun)
set -euo pipefail

version=6.5.438
integrity='sha512-vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA=='

here=$(cd "$(dirname "$0")" && pwd)
web=$(dirname "$here")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cp "$here/engine.js" "$work/engine.js"
cat > "$work/package.json" <<JSON
{"private": true, "dependencies": {"pdfjs-dist": "$version"}}
JSON
(cd "$work" && npm install --ignore-scripts --omit=optional --no-audit --no-fund --silent)
found=$(node -p "require('$work/package-lock.json').packages['node_modules/pdfjs-dist'].integrity")
if [ "$found" != "$integrity" ]; then
  echo "pdfjs-dist $version has the integrity $found, not $integrity" >&2
  exit 1
fi

package="$work/node_modules/pdfjs-dist"
# Both start from a `blob:` URL as plain scripts, which have no `import.meta`.
bundle() {
  (cd "$work" && bun build "$1" --target=browser --format=iife --minify \
    --define import.meta.url=self.location.href --outfile=out.js > /dev/null)
  cp "$work/out.js" "$web/$2"
}
bundle engine.js pdfjs.txt
bundle "$package/legacy/build/pdf.worker.mjs" pdfjs-worker.txt

# The files pdf.js asks for by name, as one JSON object of base64 texts each.
pack() {
  local out=$1
  shift
  node -e '
    const {readFileSync, writeFileSync} = require("node:fs");
    const {basename} = require("node:path");
    const [out, ...files] = process.argv.slice(1);
    writeFileSync(out, JSON.stringify(Object.fromEntries(
      files.map((file) => [basename(file), readFileSync(file, "base64")]))));
  ' "$web/$out" "$@"
}
pack pdfjs-cmaps.txt "$package"/cmaps/*.bcmap
pack pdfjs-fonts.txt "$package"/standard_fonts/*.{pfb,ttf}
pack pdfjs-wasm.txt "$package"/wasm/{jbig2,openjpeg}.wasm

{
  cat "$package/LICENSE"
  for license in "$package"/cmaps/LICENSE "$package"/standard_fonts/LICENSE* \
    "$package"/wasm/LICENSE*{JBIG2,OPENJPEG}; do
    printf '\n\n==== %s ====\n\n' "${license#"$package"/}"
    cat "$license"
  done
} > "$web/LICENSE.pdfjs.txt"
