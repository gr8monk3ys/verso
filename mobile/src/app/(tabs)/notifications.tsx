import { useEffect } from "react";
import { FlatList, Pressable, RefreshControl } from "react-native";
import { useIsFocused, useRouter } from "expo-router";
import { formatRelative } from "../../../../src/lib/format.ts";
import { screenFor, type AlertsPage } from "../../core/online";
import { Stale, Waiting } from "../../pieces";
import { Text } from "../../text";
import { color } from "../../theme";
import { s } from "../../ui";
import { usePage } from "../../usePage";
import { useVerso } from "../../verso";

export default function Alerts() {
  const router = useRouter();
  const { call, setUnread } = useVerso();
  const page = usePage<AlertsPage>("/notifications");
  const alerts = page.data?.alerts;
  const fresh = alerts?.some((alert) => !alert.read);

  // Seen once they have been on screen. They stay bold until the member comes back.
  const focused = useIsFocused();
  useEffect(() => {
    if (!fresh || !focused) return;
    call("POST", "/notifications").then(
      () => setUnread(0),
      () => undefined,
    );
  }, [fresh, focused, call, setUnread]);

  return (
    <FlatList
      data={alerts ?? []}
      keyExtractor={(alert) => String(alert.id)}
      contentContainerStyle={{ padding: 16 }}
      refreshControl={<RefreshControl refreshing={page.busy && !!page.data} onRefresh={() => void page.reload()} tintColor={color.ink} />}
      ListHeaderComponent={
        <>
          <Text accessibilityRole="header" style={s.title}>
            Alerts
          </Text>
          <Stale page={page} />
        </>
      }
      ListEmptyComponent={
        alerts ? (
          <Text style={[s.text, { marginTop: 16 }]}>Nothing yet. Likes, replies, and works you want to see going on view arrive here.</Text>
        ) : (
          <Waiting page={page} inset={0} />
        )
      }
      renderItem={({ item }) => {
        const to = screenFor(item.path);
        return (
          <Pressable
            accessibilityRole={to ? "button" : "text"}
            accessibilityLabel={`${item.read ? "" : "New. "}${item.body} ${formatRelative(item.createdAt)}`}
            disabled={!to}
            onPress={() => to && router.push(to)}
            style={{ paddingVertical: 12, minHeight: 52, borderBottomWidth: 1, borderBottomColor: color.line }}
          >
            <Text style={[s.text, !item.read && { fontWeight: "700" }]}>{item.body}</Text>
            <Text style={s.caption}>{formatRelative(item.createdAt)}</Text>
          </Pressable>
        );
      }}
    />
  );
}
