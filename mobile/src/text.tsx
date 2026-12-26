import { StyleSheet, Text as Plain, type TextProps } from "react-native";
import { display } from "./theme";

/**
 * Text at the size the phone is set to, up to twice Verso's own. Titles are
 * large already and stop at half as much again: past that a name like
 * Raghunathan no longer fits across the screen and breaks in the middle.
 */
export function Text(props: TextProps) {
  const title = StyleSheet.flatten(props.style)?.fontFamily === display;
  return <Plain maxFontSizeMultiplier={title ? 1.5 : 2} {...props} />;
}
