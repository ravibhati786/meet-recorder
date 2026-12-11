#!/usr/bin/env bash
# Builds dist/meet-recorder-<version>.zip for the Chrome Web Store (extension files only).
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(python3 -c "import json; print(json.load(open('manifest.json'))['version'])")
mkdir -p dist
out="dist/meet-recorder-${version}.zip"
rm -f "$out"
zip -q -X -r "$out" manifest.json background.js offscreen.html offscreen.js popup.html popup.css popup.js content icons -x '*.DS_Store'
echo "Built $out"
unzip -l "$out" | tail -1
