import { Alert, Linking, Pressable, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { pluralize } from "../../../../src/lib/format.ts";
import { SERVER } from "../../device";
import { unrated } from "../../screens/ToRate";
import { Text } from "../../text";
import { color } from "../../theme";
import { Button, LinkText, s } from "../../ui";
import { useVerso } from "../../verso";

export default function You() {
  const router = useRouter();
  const { user, store, token, entries, outcome, syncing, waitingCount, syncNow, signOut, askToSignIn } = useVerso();
  const toRate = entries.filter(unrated).length;
  const state = !token
    ? "Your session has ended. Sign in again to sync."
    : syncing
      ? "Syncing…"
      : outcome === "no-signal"
        ? "No signal. What you log is saved on this phone and goes by itself later."
        : waitingCount
          ? `${pluralize(waitingCount, "sighting")} still to sync.`
          : outcome === "done"
            ? "Everything here is on the web too."
            : "Not synced yet.";

  async function leave() {
    const unsynced = await store.unsyncedCount(user.id);
    if (!unsynced) return signOut();
    Alert.alert(
      `${pluralize(unsynced, "sighting")} not on the web yet`,
      `What has not synced stays on this phone, and goes when @${user.handle} signs in here again. Deleting the app would lose it.`,
      [
        { text: "Stay signed in", style: "cancel" },
        { text: "Sign out", style: "destructive", onPress: () => void signOut() },
      ],
    );
  }

  const links = [
    { title: "Diary", note: pluralize(entries.length, "sighting"), to: "/me/diary" },
    { title: "To rate", note: toRate ? String(toRate) : "", to: "/me/queue" },
    { title: "Your profile", note: "", to: `/u/${user.handle}` },
    { title: "Want to see", note: "", to: "/me/watchlist" },
    { title: "Lists", note: "", to: "/lists" },
    { title: "Your numbers", note: "", to: `/u/${user.handle}/stats` },
    { title: "Settings", note: "", to: "/me/settings" },
  ];

  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 28 }}>
      <View>
        <Text accessibilityRole="header" style={s.title}>
          {user.displayName}
        </Text>
        <Text style={s.small}>@{user.handle}</Text>
      </View>
      <View style={{ borderTopWidth: 1, borderTopColor: color.line }}>
        {links.map(({ title, note, to }) => (
          <Pressable
            key={to}
            accessibilityRole="button"
            accessibilityLabel={[title, note].filter(Boolean).join(", ")}
            onPress={() => router.push(to)}
            style={[s.row, { minHeight: 52, paddingVertical: 6, flexWrap: "wrap", alignContent: "center", rowGap: 0, justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: color.line }]}
          >
            <Text style={s.work}>{title}</Text>
            <Text style={s.small}>{note}</Text>
          </Pressable>
        ))}
      </View>
      <View style={[s.slip, { gap: 12 }]}>
        <Text accessibilityLiveRegion="polite" style={s.text}>
          {state}
        </Text>
        {token ? (
          <Button title="Sync now" disabled={syncing} onPress={() => void syncNow()} />
        ) : (
          <Button primary title="Sign in" onPress={askToSignIn} />
        )}
      </View>
      <View>
        <LinkText title="Open Verso on the web" onPress={() => void Linking.openURL(SERVER)} />
        <Text style={s.small}>Bringing a diary in or taking it out as a file is there.</Text>
      </View>
      <Button title="Sign out" onPress={() => void leave()} />
    </ScrollView>
  );
}
