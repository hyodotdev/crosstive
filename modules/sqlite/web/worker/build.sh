#!/usr/bin/env bash
# Writes web/engine.ts, web/sqlite3.wasm, and web/LICENSE.sqlite-wasm.md from
# worker.ts and SQLite's own WebAssembly package. Metro cannot read that
# package, because it uses `import.meta`, and cannot bundle a worker, so the
# module ships both ready to use and an app needs no bundler setting.
#
# Usage: modules/sqlite/web/worker/build.sh   (needs npm and bun)
set -euo pipefail

version=3.55.0-build1
integrity='sha512-2ajHNbyUy2uYQRSRJzHOV/AofeV2Cf0EuXg/3oCvlvJa7QXurx2BEn5YiDsCpnUcilXbtc178Tf5um1ZpYZ5BA=='

here=$(cd "$(dirname "$0")" && pwd)
web=$(dirname "$here")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cp "$here/worker.ts" "$work/worker.ts"
cat > "$work/package.json" <<JSON
{"private": true, "dependencies": {"@sqlite.org/sqlite-wasm": "$version"}}
JSON
(cd "$work" && npm install --ignore-scripts --no-audit --no-fund --silent)
found=$(node -p "require('$work/package-lock.json').packages['node_modules/@sqlite.org/sqlite-wasm'].integrity")
if [ "$found" != "$integrity" ]; then
  echo "@sqlite.org/sqlite-wasm $version has the integrity $found, not $integrity" >&2
  exit 1
fi

# A worker started from a `blob:` URL is a plain script, which has no `import.meta`.
(cd "$work" && bun build worker.ts --target=browser --format=iife --minify \
  --define import.meta.url=self.location.href --outfile=worker.js > /dev/null)

package="$work/node_modules/@sqlite.org/sqlite-wasm"
cp "$package/dist/sqlite3.wasm" "$web/sqlite3.wasm"
cp "$package/LICENSE.md" "$web/LICENSE.sqlite-wasm.md"
{
  echo "// Written by web/worker/build.sh from worker.ts and @sqlite.org/sqlite-wasm $version"
  echo "// (LICENSE.sqlite-wasm.md). Do not edit."
  echo
  echo "/** The worker's script. */"
  node -e "const text = require('fs').readFileSync('$work/worker.js', 'utf8'); console.log('export const engine: string =\n  ' + JSON.stringify(text) + ';')"
} > "$web/engine.ts"
