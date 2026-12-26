import { useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import type { Venue } from "../core/store";
import { Text } from "../text";
import { color } from "../theme";
import { Field, s, Sheet } from "../ui";
import { useVerso } from "../verso";

export function Venues({ onClose }: { onClose(): void }) {
  const { store, venueId, listsVersion, chooseVenue } = useVerso();
  const [venues, setVenues] = useState<(Venue & { isKept: 0 | 1 })[] | null>(null);
  const [query, setQuery] = useState("");
  useEffect(() => void store.venues().then(setVenues), [store, listsVersion]);

  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const found = (venues ?? []).filter((venue) => {
      const text = `${venue.name} ${venue.city} ${venue.country}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
    // The ones that work with no signal first.
    return found.sort((a, b) => b.isKept - a.isKept);
  }, [venues, query]);

  return (
    <Sheet title="Choose a venue" onClose={onClose} scroll={false}>
      <View style={{ padding: 16, paddingBottom: 8 }}>
        <Field label="Name or city" value={query} onChangeText={setQuery} autoCorrect={false} />
      </View>
      <FlatList
        data={shown}
        keyExtractor={(venue) => String(venue.id)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 48 }}
        ListEmptyComponent={
          venues === null ? undefined : (
            <Text style={[s.text, { marginTop: 16 }]}>
              {venues.length ? "No venue by that name." : "The venues come to this phone the first time it has signal."}
            </Text>
          )
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: item.id === venueId }}
            onPress={() => {
              void chooseVenue(item.id);
              onClose();
            }}
            style={{ paddingVertical: 12, minHeight: 56, borderBottomWidth: 1, borderBottomColor: color.line }}
          >
            <Text style={[s.text, item.id === venueId && { fontWeight: "700" }]}>{item.name}</Text>
            <Text style={s.small}>
              {[item.city, `${item.works.toLocaleString()} ${item.works === 1 ? "work" : "works"}`, item.isKept ? "on this phone" : ""]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </Pressable>
        )}
      />
    </Sheet>
  );
}
