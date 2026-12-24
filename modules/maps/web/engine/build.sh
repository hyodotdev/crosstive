#!/usr/bin/env bash
# Writes web/maplibre.txt, web/maplibre-worker.txt, and
# web/LICENSE.maplibre-gl.txt from MapLibre's own package. Metro cannot read
# that package, because it uses `import.meta`, and cannot bundle a worker. As
# assets, they load with the first map and not with the app, and a server
# compresses `.txt`.
#
# Usage: modules/maps/web/engine/build.sh   (needs npm and bun)
set -euo pipefail

version=6.23.1
integrity='sha512-9vAWeyIugeEHxp64//YDmnQmM7jEBzpxrw6iZVqwYrDo8BSz1/9H5Dy3OzlaizwDVaZEXP5pf3BvNHZOlkMm9Q=='

here=$(cd "$(dirname "$0")" && pwd)
web=$(dirname "$here")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cp "$here/engine.js" "$work/engine.js"
cat > "$work/package.json" <<JSON
{"private": true, "dependencies": {"maplibre-gl": "$version"}}
JSON
(cd "$work" && npm install --ignore-scripts --no-audit --no-fund --silent)
found=$(node -p "require('$work/package-lock.json').packages['node_modules/maplibre-gl'].integrity")
if [ "$found" != "$integrity" ]; then
  echo "maplibre-gl $version has the integrity $found, not $integrity" >&2
  exit 1
fi

package="$work/node_modules/maplibre-gl"
# Both start from a `blob:` URL as plain scripts, which have no `import.meta`.
bundle() {
  (cd "$work" && bun build "$1" --target=browser --format=iife --minify \
    --define import.meta.url=self.location.href --outfile=out.js > /dev/null)
  cp "$work/out.js" "$web/$2"
}
bundle engine.js maplibre.txt
bundle "$package/dist/maplibre-gl-worker.mjs" maplibre-worker.txt
cp "$package/LICENSE.txt" "$web/LICENSE.maplibre-gl.txt"
