#!/usr/bin/env bash
# Builds dist/meet-recorder-<version>.zip for the Chrome Web Store (extension files only).
# - Refuses to build while the Google Drive OAuth client ID is still a placeholder.
# - Leaves out the manifest "key" field (only for local testing; the store rejects it).
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(python3 -c "import json; print(json.load(open('manifest.json'))['version'])")
client_id=$(python3 -c "import json; print(json.load(open('manifest.json')).get('oauth2', {}).get('client_id', ''))")
if [[ -z "$client_id" || "$client_id" == REPLACE_* ]]; then
  echo "manifest.json: oauth2.client_id is not set – add the Google Cloud OAuth client ID first." >&2
  exit 1
fi

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp -R background.js offscreen.html offscreen.js webm-duration.js popup.html popup.css popup.js content icons "$stage/"
python3 - "$stage/manifest.json" <<'EOF'
import json, sys
m = json.load(open('manifest.json'))
m.pop('key', None)
open(sys.argv[1], 'w').write(json.dumps(m, indent=2, ensure_ascii=False) + '\n')
EOF

mkdir -p dist
out="$PWD/dist/meet-recorder-${version}.zip"
rm -f "$out"
(cd "$stage" && zip -q -X -r "$out" . -x '*.DS_Store')
echo "Built dist/meet-recorder-${version}.zip"
unzip -l "$out" | tail -1
