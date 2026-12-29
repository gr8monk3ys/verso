#!/usr/bin/env bash
# Takes the store's pictures on a Mac: the finished app, on one iPhone. Apple asks for two sizes.
# Verso has to be running on this machine with the demo diaries (`PORT=3187 npm run e2e:server`), and Maestro installed.
#
#     bash mobile/store/pictures.sh OUT_FOLDER "iPhone 17 Pro Max"      1320 x 2868
#     bash mobile/store/pictures.sh OUT_FOLDER "iPhone 17"              1206 x 2622
#     bash mobile/store/pictures.sh              only builds the app, if store/simulator does not hold it yet
set -euo pipefail
if [ -n "${1:-}" ]; then
  mkdir -p "$1"
  out=$(cd "$1" && pwd)
fi
export EXPO_PUBLIC_API_URL=http://localhost:3187 EXPO_NO_TELEMETRY=1 CI=1 LANG=en_US.UTF-8

cd "$(dirname "$0")/.."
app=store/simulator/Verso.app
if [ ! -d "$app" ]; then
  npx expo prebuild --clean --platform ios
  xcodebuild build -quiet -workspace ios/Verso.xcworkspace -scheme Verso -configuration Release \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath ios/build ARCHS=arm64 CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=-
  mkdir -p store/simulator
  cp -R ios/build/Build/Products/Release-iphonesimulator/Verso.app "$app"
fi
[ -n "${out:-}" ] || exit 0
node store/stage.mjs "$EXPO_PUBLIC_API_URL"

phone=$2
id=$(xcrun simctl create "Verso pictures" "$phone")
xcrun simctl bootstatus "$id" -b
xcrun simctl status_bar "$id" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
xcrun simctl install "$id" "$app"
shots="$out/${phone// /-}"
mkdir -p "$shots"
# A new simulator is slow for its first minutes, so one more go before giving up.
for _ in 1 2; do
  failed=
  run=$(mktemp -d)
  maestro --device "$id" test --test-output-dir "$run" store/pictures.yaml && break
  failed=1
done
find "$run" \( -name '*.png' -o -name maestro.log \) -exec cp {} "$shots" \;
xcrun simctl io "$id" screenshot "$shots/last-screen.png"
xcrun simctl delete "$id"
[ -z "$failed" ] || exit 1
