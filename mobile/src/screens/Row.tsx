import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { formatSeenOn } from "../../../src/lib/format.ts";
import { clashes, waiting, type Entry } from "../core/store";
import { Text } from "../text";
import { color } from "../theme";
import { Plate, s, Stars } from "../ui";

/** What the member should know about how this Sighting stands with the web. */
export function standing(entry: Entry): string | null {
  if (entry.problem) return "Not on the web: see why";
  if (clashes(entry).length) return "Changed on the web too: choose one";
  if (entry.photo_problem) return "The photo was not accepted: see why";
  if (waiting(entry)) return "Saved here, will sync";
  return null;
}

export const day = (entry: Entry) => formatSeenOn(entry.seen_on, entry.date_precision);

/** A Sighting in a list. The whole of it opens the Sighting; `children` sit under it and do not. */
export function SightingRow({ entry, onOpen, children }: { entry: Entry; onOpen(key: string): void; children?: ReactNode }) {
  const state = standing(entry);
  const place = [day(entry), entry.venue_name].filter(Boolean).join(" · ");
  return (
    <View style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: color.line, gap: 10 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[entry.title, entry.artist, entry.rating == null ? "unrated" : `${entry.rating / 2} out of 5 stars`, place, state]
          .filter(Boolean)
          .join(", ")}
        accessibilityHint="Opens this sighting"
        onPress={() => onOpen(entry.key)}
        style={{ flexDirection: "row", gap: 14 }}
      >
        <Plate title={entry.title} artist={entry.artist} image={entry.image} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.work}>{entry.title}</Text>
          <Text style={s.small}>{[entry.artist, entry.work_date].filter(Boolean).join(" · ")}</Text>
          <Text style={s.small}>{place}</Text>
          <Stars value={entry.rating} />
          {entry.review && (
            <Text numberOfLines={3} style={[s.text, { marginTop: 4 }]}>
              {entry.review}
            </Text>
          )}
          {state && <Text style={[s.small, { color: color.stamp, fontWeight: "600" }]}>{state}</Text>}
        </View>
      </Pressable>
      {children}
    </View>
  );
}
