#!/usr/bin/env bash
# Renders every picture on the site. Needs Python 3.13 with `pip install bpy pillow`.
set -euo pipefail
cd "$(dirname "$0")"
py=${PYTHON:-python3}
mkdir -p out
while read -r shot w h samples; do
  "$py" scene.py "$shot" "out/$shot.png" "$w" "$h" "$samples" > /dev/null 2>&1
  echo "$shot"
done <<'LIST'
coin-honey 480 480 64
coin-rose 480 480 64
coin-indigo 480 480 64
key-honey 480 480 64
lock 840 840 64
goods 840 840 64
key 840 840 64
back 840 840 64
hero 1920 1080 72
hero-phone 900 900 64
LIST
