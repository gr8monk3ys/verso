import { FlatList, RefreshControl, View } from "react-native";
import { pluralize } from "../../../src/lib/format.ts";
import { Text } from "../text";
import { color } from "../theme";
import { Button, s } from "../ui";
import { useVerso } from "../verso";
import { SightingRow } from "./Row";

export function Diary({ onOpen, onLog }: { onOpen(key: string): void; onLog(): void }) {
  const { entries, syncing, syncNow } = useVerso();
  return (
    <FlatList
      data={entries}
      keyExtractor={(entry) => entry.key}
      contentContainerStyle={{ padding: 16 }}
      refreshControl={<RefreshControl refreshing={syncing} onRefresh={() => void syncNow()} tintColor={color.ink} />}
      ListHeaderComponent={
        <View style={{ gap: 6 }}>
          <Text accessibilityRole="header" style={s.title}>
            Diary
          </Text>
          {entries.length > 0 && <Text style={s.small}>{pluralize(entries.length, "sighting")}</Text>}
        </View>
      }
      ListEmptyComponent={
        <View style={{ marginTop: 24, gap: 16, alignItems: "flex-start" }}>
          <Text style={s.text}>Nothing logged yet.</Text>
          <Button primary title="Log something" onPress={onLog} />
        </View>
      }
      renderItem={({ item }) => <SightingRow entry={item} onOpen={onOpen} />}
    />
  );
}
