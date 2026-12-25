import { Platform } from "react-native";

/** The web app's colours (src/app/globals.css, docs/BRAND.md). One theme, as there. */
export const color = {
  linen: "#c5b9a0",
  pine: "#bb925e",
  label: "#ece7d8",
  field: "#f8f5ec",
  ink: "#241a12",
  muted: "#4a4033",
  line: "#9d8e73",
  edge: "#786a51",
  stamp: "#4b2a86",
};

/** Titles only; everything else is the phone's own typeface. iOS knows the font by its own name, Android by its file's. */
export const display = Platform.select({ ios: "Besley-SemiBold", default: "Besley_600SemiBold" });
