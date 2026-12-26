import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { formatSeenOn } from "../../../src/lib/format.ts";
import { searchOffline } from "../../../src/lib/offline/search.mjs";
import { localDay, type Venue, type Work } from "../core/store";
import { newKey } from "../device";
import { addPhoto } from "../photo";
import { Text } from "../text";
import { color } from "../theme";
import { Button, Field, LinkText, Notice, s, Sheet, StarInput } from "../ui";
import { useVerso } from "../verso";
import { Venues } from "./Venues";

type ToLog = { id?: number; title: string; artist: string; date?: string };

/** Everything here reads and writes the phone alone, so it is the same with and without signal. */
export function Log({ onOpen }: { onOpen(key: string): void }) {
  const { store, user, entries, venueId, listsVersion, write } = useVerso();
  const [venue, setVenue] = useState<(Venue & { isKept: 0 | 1 }) | null>(null);
  /** Null until it has been read, so nothing is said about it too early. */
  const [works, setWorks] = useState<Work[] | null>(null);
  const [query, setQuery] = useState("");
  const [last, setLast] = useState<string | null>(null);
  const [unsaved, setUnsaved] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"venues" | "label" | null>(null);
  const saving = useRef(new Set<number>());

  useEffect(() => {
    let current = true;
    void (async () => {
      const found = (await store.venues()).find((item) => item.id === venueId) ?? null;
      const list = found ? await store.works(found.id) : [];
      if (!current) return;
      setVenue(found);
      setWorks(list);
    })();
    return () => {
      current = false;
    };
  }, [store, venueId, listsVersion]);

  const today = localDay();
  const visit = useMemo(
    () => entries.filter((entry) => entry.seen_on === today && entry.venue_id === venueId),
    [entries, today, venueId],
  );
  const loggedToday = useMemo(() => new Map(visit.map((entry) => [entry.work_id, entry.key])), [visit]);
  // The list follows the typing instead of holding it up.
  const searched = useDeferredValue(query.trim());
  const shown = useMemo(() => searchOffline(works ?? [], searched, searched ? 40 : 20), [works, searched]);
  const justLogged = entries.find((entry) => entry.key === last);

  async function log(work: ToLog) {
    // A second tap while the first is being written is the same tap.
    if (work.id != null && saving.current.has(work.id)) return;
    if (work.id != null) saving.current.add(work.id);
    const key = newKey();
    setUnsaved(null);
    try {
      await write((to) => to.log({ key, userId: user.id, work, venue }));
      setLast(key);
      setQuery("");
      setSheet(null);
    } catch (error) {
      console.error(error);
      setUnsaved(work.title);
    } finally {
      if (work.id != null) saving.current.delete(work.id);
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={shown}
        keyExtractor={(work) => String(work.id)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        ListHeaderComponent={
          <View style={{ gap: 14, paddingBottom: 6 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Venue: ${venue?.name ?? "not chosen"}`}
              accessibilityHint="Choose another venue"
              onPress={() => setSheet("venues")}
              style={[s.field, s.row, { justifyContent: "space-between" }]}
            >
              <Text style={[s.text, { flex: 1, fontWeight: "600" }]}>{venue?.name ?? (works ? "Choose a venue" : "")}</Text>
              <Text style={s.small}>Change</Text>
            </Pressable>
            <Text style={s.small}>
              {visit.length ? `${visit.length} logged today` : formatSeenOn(today)}
            </Text>

            {unsaved && (
              <Notice>
                <Text style={s.text}>{unsaved} could not be saved on this device.</Text>
              </Notice>
            )}
            {justLogged && (
              <View accessibilityLiveRegion="polite" style={[s.slip, { gap: 10 }]}>
                <Text style={s.text}>
                  Logged <Text style={{ fontWeight: "700" }}>{justLogged.title}</Text>. Rate it now, or leave it — you&apos;ll find it under To rate.
                </Text>
                <StarInput
                  of={justLogged.title}
                  value={justLogged.rating}
                  onChange={(rating) => void write((to) => to.rate(justLogged.key, rating))}
                />
                {justLogged.photo_file ? (
                  <Text style={s.small}>Photo saved with it.</Text>
                ) : (
                  <Button
                    title="Take a photo"
                    label={`Take a photo of ${justLogged.title}`}
                    onPress={() => void write((to) => addPhoto(to, justLogged.key, "camera"))}
                  />
                )}
              </View>
            )}

            <Field
              label="Search this venue — title or artist"
              value={query}
              onChangeText={setQuery}
              autoCorrect={false}
              returnKeyType="search"
              clearButtonMode="while-editing"
            />
            {visit.length > 0 && !searched && (
              <View>
                <Text accessibilityRole="header" style={s.section}>
                  This visit
                </Text>
                {visit.slice(0, 5).map((entry) => (
                  <LinkText
                    key={entry.key}
                    title={`${entry.title} — ${entry.rating == null ? "unrated" : `${entry.rating / 2} / 5`}`}
                    onPress={() => onOpen(entry.key)}
                  />
                ))}
              </View>
            )}
            {shown.length > 0 && !searched && (
              <Text accessibilityRole="header" style={s.section}>
                {shown.some((work) => work.gallery) ? "On the wall here" : "Kept here"}
              </Text>
            )}
          </View>
        }
        renderItem={({ item }) => {
          const logged = loggedToday.get(item.id);
          return (
            <View style={[s.row, { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: color.line }]}>
              <View style={{ flex: 1 }}>
                <Text style={s.work}>{item.title}</Text>
                <Text style={s.small}>{[item.artist, item.date, item.gallery].filter(Boolean).join(" · ")}</Text>
              </View>
              {logged ? (
                <Button title="Logged" label={`Logged ${item.title} today. Open it`} onPress={() => onOpen(logged)} />
              ) : (
                <Button primary title="Log" label={`Log ${item.title}`} onPress={() => void log(item)} />
              )}
            </View>
          );
        }}
        ListFooterComponent={
          <View style={{ gap: 12, paddingTop: 16, alignItems: "flex-start" }}>
            {works && !shown.length && (
              <Text style={s.text}>
                {works.length
                  ? "Nothing matching here."
                  : "This venue's list is not on this phone yet. It comes with the next signal. You can log without it."}
              </Text>
            )}
            <Button title="Not in the list? Copy the label" onPress={() => setSheet("label")} />
          </View>
        }
      />
      {sheet === "venues" && <Venues onClose={() => setSheet(null)} />}
      {sheet === "label" && <Label title={query.trim()} unsaved={unsaved} onClose={() => setSheet(null)} onLog={log} />}
    </View>
  );
}

function Label(props: { title: string; unsaved: string | null; onClose(): void; onLog(work: ToLog): Promise<void> }) {
  const [title, setTitle] = useState(props.title);
  const [artist, setArtist] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title="Not in the list?" onClose={props.onClose}>
      <Text style={s.text}>
        Copy what the label says and it goes in your diary now. Other people see it once we have checked it.
      </Text>
      {props.unsaved && (
        <Notice>
          <Text style={s.text}>{props.unsaved} could not be saved on this device.</Text>
        </Notice>
      )}
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={300} autoFocus={!title} />
      <Field label="Artist" value={artist} onChangeText={setArtist} maxLength={300} />
      <Button
        primary
        title="Add it and log it"
        disabled={busy || !title.trim()}
        onPress={() => {
          setBusy(true);
          void props.onLog({ title: title.trim(), artist: artist.trim() }).finally(() => setBusy(false));
        }}
      />
    </Sheet>
  );
}
