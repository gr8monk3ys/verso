import { Alert, Linking, ScrollView, Text, View } from "react-native";
import { pluralize } from "../../../src/lib/format.ts";
import { SERVER } from "../device";
import { Button, LinkText, s } from "../ui";
import { useVerso } from "../verso";

export function You() {
  const { user, store, token, outcome, syncing, waitingCount, syncNow, signOut, askToSignIn } = useVerso();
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

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 20 }}>
      <View>
        <Text accessibilityRole="header" style={s.title}>
          {user.displayName}
        </Text>
        <Text style={s.small}>@{user.handle}</Text>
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
        <Text style={s.small}>
          Lists, people you follow, your account and deleting it are on the web.
        </Text>
      </View>
      <Button title="Sign out" onPress={() => void leave()} />
    </ScrollView>
  );
}
