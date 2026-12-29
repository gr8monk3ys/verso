#!/usr/bin/env bash
# Takes the store's pictures on a Mac: the finished app, in the two iPhone sizes Apple asks for.
# Verso has to be running on this machine with the demo diaries (`PORT=3187 npm run e2e:server`), and Maestro installed.
#
#     bash mobile/store/pictures.sh OUT_FOLDER
set -euo pipefail
mkdir -p "$1"
out=$(cd "$1" && pwd)
export EXPO_PUBLIC_API_URL=http://localhost:3187 EXPO_NO_TELEMETRY=1 CI=1 LANG=en_US.UTF-8

cd "$(dirname "$0")/.."
npx expo prebuild --clean --platform ios
xcodebuild build -quiet -workspace ios/Verso.xcworkspace -scheme Verso -configuration Release \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath ios/build ARCHS=arm64 CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=-
app=ios/build/Build/Products/Release-iphonesimulator/Verso.app

for phone in "iPhone 17 Pro Max" "iPhone 17"; do
  id=$(xcrun simctl create "Verso pictures" "$phone")
  xcrun simctl bootstatus "$id" -b
  xcrun simctl status_bar "$id" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
  xcrun simctl install "$id" "$app"
  shots="$out/${phone// /-}"
  mkdir -p "$shots"
  failed=
  (cd "$shots" && maestro --device "$id" test --test-output-dir "$shots/run" "$OLDPWD/store/pictures.yaml") || failed=1
  xcrun simctl io "$id" screenshot "$shots/last-screen.png"
  xcrun simctl delete "$id"
  [ -z "$failed" ] || exit 1
done
