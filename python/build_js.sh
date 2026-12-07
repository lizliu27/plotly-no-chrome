#!/bin/sh
# Vendor the Node package (JS only, no native addons) into the Python package before building the wheel.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); ROOT=$(dirname "$HERE"); JS=$HERE/src/plotly_no_chrome/_js
rm -rf "$JS" && mkdir -p "$JS"
cp "$ROOT/LICENSE" "$ROOT/NOTICE.md" "$HERE/" # wheel metadata picks up LICENSE*/NOTICE* here
cp -R "$ROOT/lib" "$ROOT/bin" "$ROOT/fonts" "$ROOT/topojson" "$ROOT/LICENSE" "$ROOT/NOTICE.md" "$ROOT/package.json" "$ROOT/package-lock.json" "$JS/"
cd "$JS" && npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund >/dev/null
rm -f package-lock.json
node "$HERE/third_party_licenses.js" "$JS"
echo "vendored into $JS ($(du -sh "$JS" | cut -f1))"
