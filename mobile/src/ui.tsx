import { useState, type ComponentRef, type ReactNode, type Ref } from "react";
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
  type TextInputProps,
} from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { Text } from "./text";
import { color, display } from "./theme";

/**
 * A picture from a museum or Wikimedia. Wikimedia turns away Android's own name
 * for itself and asks an app to say which one it is; Chicago turns away a name
 * with a web address in it.
 */
export const picture = (uri: string) => ({ uri, headers: { "User-Agent": "Verso/1.0 (gr8monk3ys/verso)" } });

// Besley stands far apart by itself. Only on an iPhone: Android scales a line height less than the letters, and cuts the tails off g and y.
// The padding is room for an accent on a capital, which the closer line would cut.
const lines = (lineHeight: number) => (Platform.OS === "ios" ? { lineHeight, paddingTop: 16, marginTop: -16 } : null);

export const s = StyleSheet.create({
  text: { color: color.ink, fontSize: 16 },
  small: { color: color.muted, fontSize: 14 },
  caption: { color: color.muted, fontSize: 13 },
  title: { color: color.ink, fontFamily: display, fontSize: 32, letterSpacing: -0.6, ...lines(37) },
  section: { color: color.ink, fontFamily: display, fontSize: 21, letterSpacing: -0.2, ...lines(26) },
  work: { color: color.ink, fontFamily: display, fontSize: 18, ...(Platform.OS === "ios" ? { lineHeight: 26 } : null) },
  slip: { backgroundColor: color.panel, borderRadius: 10, padding: 16 },
  field: {
    backgroundColor: color.field,
    borderColor: color.edge,
    borderWidth: 1,
    borderRadius: 10,
    color: color.ink,
    fontSize: 17,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  button: {
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: color.edge,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  primary: { backgroundColor: color.ink, borderColor: color.ink },
  post: { color: color.ink, fontFamily: display, fontSize: 25, letterSpacing: -0.4, ...lines(30) },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
});

export function Button(props: {
  title: string;
  onPress(): void;
  primary?: boolean;
  disabled?: boolean;
  /** What a screen reader says, when the words alone do not say what they act on. */
  label?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label ?? props.title}
      accessibilityState={{ disabled: !!props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={({ pressed }) => [s.button, props.primary && s.primary, (pressed || props.disabled) && { opacity: 0.6 }]}
    >
      <Text style={[s.text, { textAlign: "center", fontWeight: "600" }, props.primary && { color: color.wall }]}>{props.title}</Text>
    </Pressable>
  );
}

export function LinkText({ title, onPress, label }: { title: string; onPress(): void; label?: string }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label ?? title}
      onPress={onPress}
      style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
    >
      <Text style={[s.small, { textDecorationLine: "underline" }]}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, style, ...input }: TextInputProps & { label: string; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={s.caption} aria-hidden importantForAccessibility="no">
        {label}
      </Text>
      <TextInput accessibilityLabel={label} maxFontSizeMultiplier={2} placeholderTextColor={color.muted} selectionColor={color.gilt} cursorColor={color.gilt} keyboardAppearance="dark" style={[s.field, style]} {...input} />
    </View>
  );
}

const STAR = "M12 1.8l3.1 6.5 7.1.9-5.2 4.9 1.3 7.1L12 17.7l-6.3 3.5L7 14.1 1.8 9.2l7.1-.9z";

/** One star, filled 0, half or whole, the way the web draws it: a gilt star clipped over a dim one. */
function Star({ fill, size }: { fill: number; size: number }) {
  const star = (fillColor: string) => (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={STAR} fill={fillColor} />
    </Svg>
  );
  return (
    <View style={{ width: size, height: size }}>
      {star(color.line)}
      {fill > 0 && (
        <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: fill >= 2 ? size : size / 2, overflow: "hidden" }}>{star(color.gilt)}</View>
      )}
    </View>
  );
}

const STARS = [0, 1, 2, 3, 4];
const said = (value: number | null) => (value == null ? "unrated" : `${value / 2} out of 5 stars`);

export function Stars({ value }: { value: number | null }) {
  const { fontScale } = useWindowDimensions();
  if (value == null) return null;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={said(value)} style={{ flexDirection: "row", gap: 2 }}>
      {STARS.map((index) => (
        <Star key={index} fill={value - index * 2} size={17 * Math.min(2, fontScale)} />
      ))}
    </View>
  );
}

/**
 * Tap a half or a whole star; tap the same one again to leave it unrated. To a
 * screen reader it is one control that goes up and down, not ten small buttons.
 */
export function StarInput({ value, onChange, of }: { value: number | null; onChange(value: number | null): void; of: string }) {
  const step = (by: number) => {
    const next = Math.min(10, Math.max(0, (value ?? 0) + by));
    onChange(next || null);
  };
  return (
    <View style={[s.row, { flexWrap: "wrap" }]}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`Rating of ${of}`}
        accessibilityValue={{ text: said(value) }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={({ nativeEvent }) => step(nativeEvent.actionName === "increment" ? 1 : -1)}
        style={{ flexDirection: "row", marginLeft: -7 }}
      >
        {STARS.map((index) => (
          <View key={index} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}>
            <Star fill={(value ?? 0) - index * 2} size={34} />
            {[1, 2].map((half) => {
              const mine = index * 2 + half;
              return (
                <Pressable
                  key={half}
                  testID={`${mine / 2} stars`}
                  onPress={() => onChange(value === mine ? null : mine)}
                  style={{ position: "absolute", top: 0, bottom: 0, width: 24, left: half === 1 ? 0 : 24 }}
                />
              );
            })}
          </View>
        ))}
      </View>
      <Text style={s.small} aria-hidden importantForAccessibility="no">
        {value == null ? "unrated" : `${value / 2} / 5`}
      </Text>
    </View>
  );
}

/** The work's picture, cropped to stand in a row, or the artist's initials where it would hang. */
export function Plate({ title, artist, image, width = 64 }: { title: string; artist: string; image: string | null; width?: number }) {
  const [failed, setFailed] = useState(false);
  const [shape, setShape] = useState(0);
  const height = width * 1.25;
  const initials = (artist && artist !== "Unattributed" ? artist : title)
    .replace(/[^\p{L}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width, height, overflow: "hidden", backgroundColor: color.panel, alignItems: "center", justifyContent: image && !failed ? "flex-start" : "center" }}
    >
      {image && !failed ? (
        // A tall picture is cropped at its foot, so that a figure keeps its head.
        <Image
          source={picture(image)}
          onError={() => setFailed(true)}
          onLoad={({ nativeEvent: { source } }) => setShape(source.height / source.width || 0)}
          style={{ width, height: Math.max(height, width * shape), flexShrink: 0 }}
        />
      ) : (
        <Text allowFontScaling={false} style={{ fontSize: width * 0.3, fontFamily: display, color: color.edge }}>
          {initials || "—"}
        </Text>
      )}
    </View>
  );
}

/**
 * A picture at its own shape, whole, as wide as it is let and no taller than
 * `tallest`. `none` stands in when there is no picture to show.
 */
export function Hung({ image, tallest, none = null }: { image: string | null; tallest: number; none?: ReactNode }) {
  const [wide, setWide] = useState(0);
  const [ratio, setRatio] = useState(1);
  const [failed, setFailed] = useState(false);
  if (!image || failed) return none;
  const width = Math.min(wide, tallest * ratio);
  return (
    <View onLayout={({ nativeEvent }) => setWide(nativeEvent.layout.width)}>
      {wide > 0 && (
        <Image
          source={picture(image)}
          accessible={false}
          importantForAccessibility="no"
          onLoad={({ nativeEvent }) => {
            const { width: w, height: h } = nativeEvent.source;
            // A scroll or a frieze would fill several screens at its own shape.
            if (w && h) setRatio(Math.min(3, Math.max(0.5, w / h)));
          }}
          onError={() => setFailed(true)}
          style={{ width, height: width / ratio, backgroundColor: color.panel }}
        />
      )}
    </View>
  );
}

/** Announced when it appears, for something that went wrong or needs an answer. */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[s.slip, { borderWidth: 1, borderColor: color.gilt, gap: 10 }]}>
      {children}
    </View>
  );
}

/** A page over the tabs. Android's back button and the button at its top both close it. */
export function Sheet(props: { title: string; onClose(): void; closeTitle?: string; scroll?: boolean; children: ReactNode }) {
  return (
    <Modal animationType="slide" onRequestClose={props.onClose} statusBarTranslucent navigationBarTranslucent>
      <SafeAreaProvider>
        <SheetBody {...props} />
      </SafeAreaProvider>
    </Modal>
  );
}

function SheetBody({ title, onClose, closeTitle = "Back", scroll = true, children }: Parameters<typeof Sheet>[0]) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: color.wall }} accessibilityViewIsModal>
      <TopBar title={title} onBack={onClose} backTitle={closeTitle} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"} enabled={!scroll || Platform.OS !== "ios"}>
        {scroll ? (
          <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: insets.bottom + 32 }}>
            {children}
          </ScrollView>
        ) : (
          children
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

/** The rail at the top of a page that was opened from another. */
export function TopBar(props: { title: string; onBack(): void; backTitle?: string; card?: boolean }) {
  const { title, onBack, backTitle = "Back", card } = props;
  const insets = useSafeAreaInsets();
  // An iPhone shows a card below the clock, not under it.
  const top = card && Platform.OS === "ios" ? 6 : insets.top + 6;
  return (
    <View style={[bar, { paddingTop: top, flexDirection: "row", alignItems: "center", gap: backTitle === "Back" ? 0 : 12 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={backTitle} onPress={onBack} style={{ minHeight: 44, minWidth: 44, marginLeft: backTitle === "Back" ? -6 : 0, justifyContent: "center" }}>
        {backTitle === "Back" ? (
          <Svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke={color.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M15 5l-7 7 7 7" />
          </Svg>
        ) : (
          <Text style={[s.text, { fontWeight: "600" }]}>{backTitle}</Text>
        )}
      </Pressable>
      <Text accessibilityRole="header" numberOfLines={2} style={[s.text, { flex: 1, fontWeight: "600" }]}>
        {title}
      </Text>
    </View>
  );
}

/** A few ways to see one thing; one of them is on. */
export function Choice<V>(props: { label: string; options: { value: V; title: string }[]; value: V; onChange(value: V): void }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={props.label} style={[s.row, { flexWrap: "wrap", gap: 20 }]}>
      {props.options.map(({ value, title }) => {
        const on = value === props.value;
        return (
          <Pressable
            key={title}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => props.onChange(value)}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={[s.text, { fontWeight: on ? "600" : "400", color: on ? color.ink : color.muted }]}>{title}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A setting that is on or off. */
export function Check({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange(value: boolean): void }) {
  return (
    <View style={[s.row, { justifyContent: "space-between" }]}>
      <View style={{ flex: 1 }} aria-hidden importantForAccessibility="no-hide-descendants">
        <Text style={s.text}>{label}</Text>
        {hint && <Text style={s.small}>{hint}</Text>}
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityHint={hint}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: color.gilt, false: color.line }}
        thumbColor={color.ink}
        ios_backgroundColor={color.line}
      />
    </View>
  );
}

export const bar = {
  backgroundColor: color.wall,
  paddingHorizontal: 20,
  paddingBottom: 6,
} as const;
