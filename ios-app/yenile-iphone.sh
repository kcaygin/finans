#!/usr/bin/env bash
set -euo pipefail

IOS_DIR="$(cd "$(dirname "$0")" && pwd)"
DERIVED_DATA="/tmp/kelofinans-build"
DEVICES_JSON="/tmp/kft-devices.json"
STAMP_FILE="$HOME/Library/Logs/kelofinans-last-refresh.txt"
AUTO_MODE="${1:-}"
TODAY="$(date +%Y-%m-%d)"

if [ "$AUTO_MODE" = "--auto" ] && [ -f "$STAMP_FILE" ] && [ "$(cat "$STAMP_FILE" 2>/dev/null || true)" = "$TODAY" ]; then
  exit 0
fi

if [ ! -d "/Applications/Xcode.app" ]; then
  echo "Hata: /Applications/Xcode.app bulunamadı. Önce Mac App Store'dan Xcode'u kurun."
  exit 1
fi

export DEVELOPER_DIR="/Applications/Xcode.app/Contents/Developer"

echo "1/4 Bağlı iPhone/iPad aranıyor..."
xcrun devicectl list devices --json-output "$DEVICES_JSON" >/dev/null 2>&1 || true

DEVICE_ID="$(node -e '
  const fs = require("fs");
  try {
    const j = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const list = (j.result && j.result.devices) || [];
    const ios = list.find(d => {
      const p = (d.hardwareProperties && d.hardwareProperties.platform) || "";
      const state = (d.connectionProperties && d.connectionProperties.tunnelState) || "";
      return /iOS/i.test(p) && state && state !== "unavailable";
    });
    if (ios && ios.identifier) console.log(ios.identifier);
  } catch {}
' "$DEVICES_JSON")"

if [ -z "$DEVICE_ID" ]; then
  if [ "$AUTO_MODE" = "--auto" ]; then
    exit 0
  fi
  echo "Hata: Bağlı ve erişilebilir bir iPhone/iPad bulunamadı. Kabloyla bağlayın veya aynı Wi-Fi'da ekranı açın."
  exit 1
fi

echo "Bulunan cihaz ID: $DEVICE_ID ($TODAY)"

echo "2/4 Web paketi güncelleniyor..."
"$IOS_DIR/sync-web.sh"

echo "3/4 Uygulama derleniyor ve imzalanıyor..."
xcodebuild \
  -project "$IOS_DIR/KeloFinans.xcodeproj" \
  -scheme "KeloFinans" \
  -configuration Debug \
  -destination "generic/platform=iOS" \
  -derivedDataPath "$DERIVED_DATA" \
  -allowProvisioningUpdates \
  build

APP_PATH="$DERIVED_DATA/Build/Products/Debug-iphoneos/KeloFinans.app"
if [ ! -d "$APP_PATH" ]; then
  echo "Hata: Derlenen KeloFinans.app bulunamadı: $APP_PATH"
  exit 1
fi

echo "4/4 iPhone'a yükleniyor..."
xcrun devicectl device install app --device "$DEVICE_ID" "$APP_PATH"

mkdir -p "$HOME/Library/Logs"
echo "$TODAY" > "$STAMP_FILE"
echo "Tamamlandı! ($TODAY) KeloFinans iPhone'a yüklendi ve 7 günlük imza yenilendi."
