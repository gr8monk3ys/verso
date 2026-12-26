import { Platform } from "react-native";

/** The web app's colours (src/app/globals.css, docs/BRAND.md). One theme, as there. */
export const color = {
  wall: "#13221c",
  panel: "#1c3028",
  field: "#0d1814",
  ink: "#f5f2e9",
  muted: "#a9bab0",
  line: "#30483d",
  edge: "#728c7f",
  gilt: "#f2bd57",
};

/** Titles only; everything else is the phone's own typeface. iOS knows the font by its own name, Android by its file's. */
export const display = Platform.select({ ios: "Besley-SemiBold", default: "Besley_600SemiBold" });
