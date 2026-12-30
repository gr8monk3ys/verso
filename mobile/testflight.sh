#!/usr/bin/env bash
# Builds the iPhone app on this Mac and sends it to TestFlight, Apple's own app for trying one out.
#
#     bash mobile/testflight.sh TEAM_ID ISSUER_ID path/to/AuthKey_KEYID.p8
#     bash mobile/testflight.sh --check      builds it and stops there: no account, nothing sent
#
# The key is handed to Apple's own xcodebuild by its path. Nothing here reads, copies or prints it.
set -euo pipefail
stop() { echo "Stopped: $1" >&2; exit 1; }

check=
if [ "${1:-}" = --check ]; then check=1; else
  [ $# -eq 3 ] || stop "give the Team ID, the Issuer ID and the path of the .p8 file"
  team=$1 issuer=$2 key=$3
  [ -f "$key" ] || stop "there is no key file at $key. Run it again with the place it is in now."
  key="$(cd "$(dirname "$key")" && pwd)/$(basename "$key")"
  key_id=$(basename "$key" .p8)
  key_id=${key_id#AuthKey_}
fi

xcode=$(xcodebuild -version 2>/dev/null | awk 'NR == 1 { print $2 }') || true
[ -n "$xcode" ] || stop "Xcode is not ready. Install it from the App Store, open it once, then run: sudo xcode-select -s /Applications/Xcode.app"
[ "${xcode%%.*}" -ge 26 ] || stop "this is Xcode $xcode, and Apple takes no builds from before Xcode 26. Update it in the App Store."
node -e 'process.exit(+process.versions.node.split(".")[0] >= 24 ? 0 : 1)' 2>/dev/null || stop "Node 24 or later is missing. Install it with: brew install node"
command -v pod > /dev/null || stop "CocoaPods is missing. Install it with: brew install cocoapods"

# Built into the app: a phone that has it can only be pointed elsewhere by an update.
export EXPO_PUBLIC_API_URL=https://verso-diary.vercel.app
# Apple wants each upload of a version to have a higher number than the last: the minutes since 1970.
VERSO_BUILD="1.$(($(date +%s) / 60))"
export VERSO_BUILD
export EXPO_NO_TELEMETRY=1 CI=1 SKIP_SIMPLE_GIT_HOOKS=1 LANG=en_US.UTF-8

cd "$(dirname "$0")"
work=$(mktemp -d)
echo "Making the project (Xcode $xcode)"
(cd .. && npm ci --no-audit --no-fund)
npm ci --no-audit --no-fund
npx expo prebuild --clean --platform ios

echo "Building $VERSO_BUILD, which takes a while"
xcodebuild archive -quiet -workspace ios/Verso.xcworkspace -scheme Verso -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$work/Verso.xcarchive" CODE_SIGNING_ALLOWED=NO

app="$work/Verso.xcarchive/Products/Applications/Verso.app"
says() { /usr/libexec/PlistBuddy -c "Print :$1" "$app/Info.plist"; }
[ "$(says CFBundleVersion)" = "$VERSO_BUILD" ] || stop "the build has the wrong number"
[ -f "$app/PrivacyInfo.xcprivacy" ] || stop "the build is missing Apple's privacy file"
grep -aq "$EXPO_PUBLIC_API_URL" "$app/main.jsbundle" || stop "the build does not know Verso's address"
echo "Built $(says CFBundleIdentifier) $(says CFBundleShortVersionString) ($VERSO_BUILD), $(du -sh "$app" | cut -f1)"
[ -z "$check" ] || exit 0

cat > "$work/options.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>signingStyle</key><string>automatic</string>
  <key>teamID</key><string>$team</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict></plist>
PLIST
echo "Signing it and sending it to Apple"
xcodebuild -exportArchive -archivePath "$work/Verso.xcarchive" -exportOptionsPlist "$work/options.plist" \
  -exportPath "$work/out" -allowProvisioningUpdates \
  -authenticationKeyPath "$key" -authenticationKeyID "$key_id" -authenticationKeyIssuerID "$issuer"
echo "Sent. Build $VERSO_BUILD shows in App Store Connect, under TestFlight, once Apple has gone through it."
