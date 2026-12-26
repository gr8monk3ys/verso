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
import { Text } from "./text";
import { color, display } from "./theme";

/**
 * A picture from a museum or Wikimedia. Wikimedia turns away Android's own name
 * for itself and asks an app to say which one it is.
 */
export const picture = (uri: string) => ({ uri, headers: { "User-Agent": "Verso/1.0 (https://github.com/gr8monk3ys/verso)" } });

// No line height on titles: Android scales it less than the letters, and cuts the tails off g and y.
export const s = StyleSheet.create({
  text: { color: color.ink, fontSize: 16 },
  small: { color: color.muted, fontSize: 14 },
  caption: { color: color.muted, fontSize: 13 },
  title: { color: color.ink, fontFamily: display, fontSize: 26 },
  section: { color: color.ink, fontFamily: display, fontSize: 19 },
  work: { color: color.ink, fontFamily: display, fontSize: 17 },
  slip: { backgroundColor: color.label, borderColor: color.line, borderWidth: 1, borderRadius: 2, padding: 14 },
  field: {
    backgroundColor: color.field,
    borderColor: color.edge,
    borderWidth: 1,
    borderRadius: 2,
    color: color.ink,
    fontSize: 17,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  button: {
    minHeight: 44,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: color.edge,
    backgroundColor: color.label,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  primary: { backgroundColor: color.ink, borderColor: color.ink },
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
      <Text style={[s.text, { textAlign: "center" }, props.primary && { color: color.label }]}>{props.title}</Text>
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
      <TextInput accessibilityLabel={label} maxFontSizeMultiplier={2} placeholderTextColor={color.muted} style={[s.field, style]} {...input} />
    </View>
  );
}

/** One star, filled 0, half or whole, the way the web draws it: a violet star clipped over a pale one. */
function Star({ fill, size }: { fill: number; size: number }) {
  const glyph = { fontSize: size, lineHeight: size * 1.2 };
  return (
    <View>
      <Text allowFontScaling={false} style={[glyph, { color: color.line }]}>
        ★
      </Text>
      {fill > 0 && (
        <View style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: fill >= 2 ? "100%" : "50%", overflow: "hidden" }}>
          <Text allowFontScaling={false} numberOfLines={1} ellipsizeMode="clip" style={[glyph, { color: color.stamp, width: size * 1.5 }]}>
            ★
          </Text>
        </View>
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
    <View accessible accessibilityRole="image" accessibilityLabel={said(value)} style={{ flexDirection: "row" }}>
      {STARS.map((index) => (
        <Star key={index} fill={value - index * 2} size={16 * Math.min(2, fontScale)} />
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
        style={{ flexDirection: "row", marginLeft: -4 }}
      >
        {STARS.map((index) => (
          <View key={index} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}>
            <Star fill={(value ?? 0) - index * 2} size={38} />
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

/** The work's picture, or the back of the canvas with the artist's initials when there is none to show. */
export function Plate({ title, artist, image, width = 56 }: { title: string; artist: string; image: string | null; width?: number }) {
  const [failed, setFailed] = useState(false);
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
      style={{ width, height: width * 1.25, backgroundColor: "#b5a98e", borderWidth: 5, borderColor: color.pine }}
    >
      <View style={{ position: "absolute", top: "46%", left: 0, right: 0, height: 5, backgroundColor: color.pine }} />
      <Text
        allowFontScaling={false}
        style={{ position: "absolute", left: 4, bottom: 3, paddingHorizontal: 4, fontSize: 11, fontFamily: display, backgroundColor: color.label, color: color.ink }}
      >
        {initials || "—"}
      </Text>
      {image && !failed && (
        <Image source={picture(image)} onError={() => setFailed(true)} style={{ position: "absolute", top: -5, left: -5, width, height: width * 1.25 }} />
      )}
    </View>
  );
}

/** Announced when it appears, for something that went wrong or needs an answer. */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[s.slip, { borderColor: color.stamp, gap: 10 }]}>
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
    <View style={{ flex: 1, backgroundColor: color.linen }} accessibilityViewIsModal>
      <TopBar title={title} onBack={onClose} backTitle={closeTitle} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"} enabled={!scroll || Platform.OS !== "ios"}>
        {scroll ? (
          <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: insets.bottom + 32 }}>
            {children}
          </ScrollView>
        ) : (
          children
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

/** The pine rail at the top of a page that was opened from another. */
export function TopBar(props: { title: string; onBack(): void; backTitle?: string; card?: boolean }) {
  const { title, onBack, backTitle = "Back", card } = props;
  const insets = useSafeAreaInsets();
  // An iPhone shows a card below the clock, not under it.
  const top = card && Platform.OS === "ios" ? 6 : insets.top + 6;
  return (
    <View style={[bar, { paddingTop: top, flexDirection: "row", alignItems: "center", gap: 12 }]}>
      <Pressable accessibilityRole="button" onPress={onBack} style={{ minHeight: 44, minWidth: 44, justifyContent: "center" }}>
        <Text style={[s.text, { fontWeight: "600" }]}>{backTitle}</Text>
      </Pressable>
      <Text accessibilityRole="header" numberOfLines={2} style={[s.section, { flex: 1 }]}>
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
            <Text style={[s.text, { textDecorationLine: on ? "underline" : "none", color: on ? color.ink : color.muted }]}>{title}</Text>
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
        trackColor={{ true: color.stamp, false: color.line }}
        thumbColor={color.field}
        ios_backgroundColor={color.line}
      />
    </View>
  );
}

export const bar = {
  backgroundColor: color.pine,
  paddingHorizontal: 16,
  paddingBottom: 6,
  borderBottomWidth: 1,
  borderBottomColor: color.edge,
} as const;
