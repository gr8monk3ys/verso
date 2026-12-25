import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { color, display } from "../theme";
import { bar, Button, LinkText, s } from "../ui";
import { useVerso } from "../verso";
import { Diary } from "./Diary";
import { Log } from "./Log";
import { Sighting } from "./Sighting";
import { ToRate, unrated } from "./ToRate";
import { You } from "./You";

// The web's own tab icons (src/components/Nav.tsx).
const TABS = [
  { name: "Log", icon: "M12 5v14 M5 12h14" },
  { name: "To rate", icon: "M12 4l2.5 5.2 5.5.8-4 4 .9 5.7L12 17l-4.9 2.7.9-5.7-4-4 5.5-.8z" },
  { name: "Diary", icon: "M4 5h16v14H4z M8 9h8 M8 13h8" },
  { name: "You", icon: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M4 21c.8-4 4-6 8-6s7.2 2 8 6" },
] as const;
type Tab = (typeof TABS)[number]["name"];

export function Home() {
  const insets = useSafeAreaInsets();
  const { entries } = useVerso();
  const [tab, setTab] = useState<Tab>("Log");
  const [open, setOpen] = useState<string | null>(null);
  const toRate = entries.filter(unrated).length;
  const opened = entries.find((entry) => entry.key === open);

  return (
    <View style={{ flex: 1, backgroundColor: color.linen }}>
      <View style={[bar, { paddingTop: insets.top + 6 }]}>
        <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: display, fontSize: 24, lineHeight: 32, letterSpacing: 1.5, color: color.ink }}>
          VERSO
        </Text>
      </View>
      <SyncBar />
      <View style={{ flex: 1 }}>
        {tab === "Log" && <Log onOpen={setOpen} />}
        {tab === "To rate" && <ToRate onOpen={setOpen} />}
        {tab === "Diary" && <Diary onOpen={setOpen} onLog={() => setTab("Log")} />}
        {tab === "You" && <You />}
      </View>
      <View
        accessibilityRole="tablist"
        style={{ flexDirection: "row", backgroundColor: color.pine, borderTopWidth: 1, borderTopColor: color.edge, paddingBottom: insets.bottom }}
      >
        {TABS.map(({ name, icon }) => {
          const current = tab === name;
          const count = name === "To rate" && toRate > 0 ? ` ${toRate}` : "";
          const main = name === "Log";
          return (
            <Pressable
              key={name}
              accessibilityRole="tab"
              accessibilityLabel={name + count}
              accessibilityState={{ selected: current }}
              onPress={() => setTab(name)}
              style={{ flex: 1, alignItems: "center", paddingVertical: 6, minHeight: 56 }}
            >
              <View
                style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: main ? color.ink : "transparent" }}
              >
                <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={main ? color.label : color.ink} strokeWidth={current ? 2.4 : 1.8} strokeLinecap="round" strokeLinejoin="round">
                  <Path d={icon} />
                </Svg>
              </View>
              <Text maxFontSizeMultiplier={1.4} style={{ fontSize: 12, color: color.ink, fontWeight: current ? "700" : "400", textDecorationLine: current ? "underline" : "none" }}>
                {name + count}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {opened && <Sighting key={opened.key} entry={opened} onClose={() => setOpen(null)} />}
    </View>
  );
}

/** Says only what the member can use: what waits, and why. */
function SyncBar() {
  const { token, waitingCount, outcome, syncing, askToSignIn, syncNow } = useVerso();
  if (!token) {
    return (
      <View style={[s.slip, s.row, { borderWidth: 0, borderBottomWidth: 1, borderRadius: 0, flexWrap: "wrap" }]}>
        <Text style={[s.small, { flexShrink: 1 }]}>
          {waitingCount ? `${waitingCount} saved here. ` : ""}Your session has ended. You can keep logging.
        </Text>
        <Button title="Sign in again to sync" onPress={askToSignIn} />
      </View>
    );
  }
  if (!waitingCount) return null;
  const text =
    outcome === "no-signal"
      ? `Offline · ${waitingCount} saved here, will sync`
      : syncing
        ? `Syncing ${waitingCount}…`
        : `${waitingCount} saved here, will sync`;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[s.row, { backgroundColor: color.label, borderBottomWidth: 1, borderBottomColor: color.line, paddingHorizontal: 16, flexWrap: "wrap", justifyContent: "space-between" }]}
    >
      <Text style={[s.small, { flexShrink: 1, paddingVertical: 8 }]}>{text}</Text>
      <LinkText title="Sync now" onPress={() => void syncNow()} />
    </View>
  );
}
