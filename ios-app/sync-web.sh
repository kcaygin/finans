#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
WEB_DST="$ROOT_DIR/ios-app/KeloFinans/WebApp"

SEED_BAK=""
if [ -f "$WEB_DST/seed-data.json" ]; then
  SEED_BAK="/tmp/kft-seed-data-bak.json"
  cp "$WEB_DST/seed-data.json" "$SEED_BAK"
fi

rm -rf "$WEB_DST"
mkdir -p "$WEB_DST"

cp "$ROOT_DIR/gemini/index.html" "$WEB_DST/index.html"
cp "$ROOT_DIR/gemini/manifest.json" "$WEB_DST/manifest.json"
cp -R "$ROOT_DIR/gemini/css" "$WEB_DST/css"
cp -R "$ROOT_DIR/gemini/js" "$WEB_DST/js"
cp -R "$ROOT_DIR/gemini/assets" "$WEB_DST/assets"
cp "$ROOT_DIR/prices.json" "$WEB_DST/prices.json"

if [ -n "$SEED_BAK" ] && [ -f "$SEED_BAK" ]; then
  mv "$SEED_BAK" "$WEB_DST/seed-data.json"
fi

echo "WebApp senkronize edildi -> $WEB_DST"
ls -lh "$WEB_DST"
