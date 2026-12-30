import type { ExpoConfig } from "expo/config";
import { withAndroidStyles } from "expo/config-plugins";

// The address of the web app, fixed when the app is built. Only a server on
// this machine may be reached without https (10.0.2.2 is this machine as an
// Android emulator sees it), so a build for the stores never sends a password in the clear.
const api = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3000";
const local = /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?$/.test(api);
if (!local && !/^https:\/\/[^/]+$/.test(api)) {
  throw new Error("EXPO_PUBLIC_API_URL must be the web app's origin, like https://verso.example, with no path.");
}

// The app's id is the GitHub account it lives in, backwards. The stores tie an app to its id for good.
const config: ExpoConfig = {
  name: "Verso",
  slug: "verso",
  scheme: "verso",
  version: "1.0.0",
  orientation: "portrait",
  userInterfaceStyle: "dark",
  icon: "./assets/icon.png",
  ios: {
    bundleIdentifier: "io.github.gr8monk3ys.verso",
    buildNumber: process.env.VERSO_BUILD ?? "1",
    supportsTablet: false,
    config: { usesNonExemptEncryption: false },
  },
  android: {
    package: "io.github.gr8monk3ys.verso",
    // Asked for by the template, used by nothing here.
    blockedPermissions: ["android.permission.SYSTEM_ALERT_WINDOW", "android.permission.VIBRATE"],
    adaptiveIcon: { foregroundImage: "./assets/icon.png", backgroundColor: "#13221c" },
  },
  plugins: [
    "expo-router",
    ["expo-build-properties", { android: { usesCleartextTraffic: local } }],
    ["expo-font", { fonts: ["./node_modules/@expo-google-fonts/besley/600SemiBold/Besley_600SemiBold.ttf"] }],
    [
      "expo-image-picker",
      {
        cameraPermission: "Take a photo of a work you saw, to keep with it in your diary.",
        photosPermission: "Choose a photo of a work you saw, to keep with it in your diary.",
        microphonePermission: false,
      },
    ],
    ["expo-secure-store", { faceIDPermission: false }],
    ["expo-splash-screen", { image: "./assets/splash.png", imageWidth: 120, backgroundColor: "#13221c" }],
    "expo-sqlite",
  ],
};

// userInterfaceStyle reaches Android only through expo-system-ui. Without a dark
// parent theme its own questions ("Where did you see it?") are drawn in white.
export default withAndroidStyles(config, (styled) => {
  const theme = styled.modResults.resources.style?.find((style) => style.$.name === "AppTheme");
  if (!theme) throw new Error("The Android template no longer has an AppTheme to darken.");
  theme.$.parent = "Theme.AppCompat.NoActionBar";
  return styled;
});
