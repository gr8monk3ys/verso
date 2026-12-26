import { useRef } from "react";
import { FlatList, View } from "react-native";
import type { Entry } from "../core/store";
import { Text } from "../text";
import { LinkText, s, StarInput } from "../ui";
import { useVerso } from "../verso";
import { SightingRow } from "./Row";

export const unrated = (entry: Entry) => entry.rating == null && !entry.review;

export function ToRate({ onOpen }: { onOpen(key: string): void }) {
  const { entries, write } = useVerso();
  // One rated here stays until the member leaves, so a slip of the thumb can be put right.
  const shown = useRef(new Set<string>());
  for (const entry of entries) if (unrated(entry)) shown.current.add(entry.key);
  const rows = entries.filter((entry) => shown.current.has(entry.key));
  return (
    <FlatList
      data={rows}
      keyExtractor={(entry) => entry.key}
      contentContainerStyle={{ padding: 16 }}
      ListHeaderComponent={
        <View style={{ gap: 6 }}>
          <Text accessibilityRole="header" style={s.title}>
            To rate
          </Text>
          <Text style={s.small}>
            Logged in the gallery, left unrated. No obligation — an unrated sighting is still a record.
          </Text>
        </View>
      }
      ListEmptyComponent={<Text style={[s.text, { marginTop: 24 }]}>Nothing waiting.</Text>}
      renderItem={({ item }) => (
        <SightingRow entry={item} onOpen={onOpen}>
          <StarInput of={item.title} value={item.rating} onChange={(rating) => void write((store) => store.rate(item.key, rating))} />
          <LinkText title="Add a review" label={`Add a review of ${item.title}`} onPress={() => onOpen(item.key)} />
        </SightingRow>
      )}
    />
  );
}
