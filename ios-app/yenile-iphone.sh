#!/usr/bin/env bash
set -euo pipefail

IOS_DIR="$(cd "$(dirname "$0")" && pwd)"
DERIVED_DATA="/tmp/kelofinans-build"
DEVICES_JSON="/tmp/kft-devices.json"

if [ ! -d "/Applications/Xcode.app" ]; then
  echo "Hata: /Applications/Xcode.app bulunamadı. Önce Mac App Store'dan Xcode'u kurun."
  exit 1
fi

export DEVELOPER_DIR="/Applications/Xcode.app/Contents/Developer"

echo "1/4 Web paketi güncelleniyor..."
"$IOS_DIR/sync-web.sh"

echo "2/4 Bağlı iPhone/iPad aranıyor..."
xcrun devicectl list devices --json-output "$DEVICES_JSON" >/dev/null 2>&1 || true

DEVICE_ID="$(node -e '
  const fs = require("fs");
  try {
    const j = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const list = (j.result && j.result.devices) || [];
    const ios = list.find(d => {
      const p = (d.hardwareProperties && d.hardwareProperties.platform) || "";
      const state = (d.connectionProperties && d.connectionProperties.tunnelState) || "";
      return /iOS/i.test(p) && state !== "unavailable";
    }) || list.find(d => /iOS/i.test((d.hardwareProperties && d.hardwareProperties.platform) || ""));
    if (ios && ios.identifier) console.log(ios.identifier);
  } catch {}
' "$DEVICES_JSON")"

if [ -z "$DEVICE_ID" ]; then
  echo "Hata: Bağlı bir iPhone veya iPad bulunamadı. Kabloyla bağlayıp 'Bu Bilgisayara Güven' onayını verin."
  exit 1
fi

echo "Bulunan cihaz ID: $DEVICE_ID"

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

echo "Tamamlandı! KeloFinans başarıyla iPhone'a yüklendi ve imza süresi 7 güne yenilendi."
