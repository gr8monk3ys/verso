import { Pressable, View } from "react-native";
import { Tabs, type BottomTabBarProps } from "expo-router/js-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { Text } from "../../text";
import { color, display } from "../../theme";
import { bar, Button, LinkText, s } from "../../ui";
import { useVerso } from "../../verso";
import { unrated } from "../../screens/ToRate";

// The web's own tab icons (src/components/Nav.tsx).
const TABS = {
  index: { name: "Feed", icon: "M4 5h16v14H4z M8 9h8 M8 13h8" },
  search: { name: "Search", icon: "M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12z M15.5 15.5L20 20" },
  log: { name: "Log", icon: "M12 5v14 M5 12h14" },
  notifications: { name: "Alerts", icon: "M12 4a5 5 0 0 0-5 5v4l-2 3h14l-2-3V9a5 5 0 0 0-5-5z M10 19h4" },
  me: { name: "You", icon: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M4 21c.8-4 4-6 8-6s7.2 2 8 6" },
} as const;

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: color.linen }}>
      <View style={[bar, { paddingTop: insets.top + 6 }]}>
        <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: display, fontSize: 24, letterSpacing: 1.5, color: color.ink }}>
          VERSO
        </Text>
      </View>
      <SyncBar />
      <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: color.linen } }} tabBar={(props) => <TabRail {...props} />}>
        {Object.keys(TABS).map((route) => (
          <Tabs.Screen key={route} name={route} />
        ))}
      </Tabs>
    </View>
  );
}

function TabRail({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { entries, unread } = useVerso();
  const counts: Partial<Record<string, number>> = { notifications: unread, me: entries.filter(unrated).length };
  const says: Partial<Record<string, string>> = { notifications: "unread", me: "to rate" };
  return (
    <View
      accessibilityRole="tablist"
      style={{ flexDirection: "row", backgroundColor: color.pine, borderTopWidth: 1, borderTopColor: color.edge, paddingBottom: insets.bottom }}
    >
      {state.routes.map((route, index) => {
        const tab = TABS[route.name as keyof typeof TABS];
        if (!tab) return null;
        const current = state.index === index;
        const count = counts[route.name] ?? 0;
        const main = route.name === "log";
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityLabel={count ? `${tab.name}, ${count} ${says[route.name]}` : tab.name}
            accessibilityState={{ selected: current }}
            onPress={() => {
              const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
              if (!current && !event.defaultPrevented) navigateToTab(route.key);
            }}
            style={{ flex: 1, alignItems: "center", paddingVertical: 6, minHeight: 56 }}
          >
            <View
              style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: main ? color.ink : "transparent" }}
            >
              <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={main ? color.label : color.ink} strokeWidth={current ? 2.4 : 1.8} strokeLinecap="round" strokeLinejoin="round">
                <Path d={tab.icon} />
              </Svg>
            </View>
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.4}
              style={{ fontSize: 12, color: color.ink, fontWeight: current ? "700" : "400", textDecorationLine: current ? "underline" : "none" }}
            >
              {tab.name}
              {count ? ` ${count > 99 ? "99+" : count}` : ""}
            </Text>
          </Pressable>
        );
      })}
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
