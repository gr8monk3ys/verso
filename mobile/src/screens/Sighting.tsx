import { useEffect, useRef, useState } from "react";
import { Alert, AppState, Image, Keyboard, View } from "react-native";
import { useRouter } from "expo-router";
import { clashes, type Entry, type Field as EntryField } from "../core/store";
import { photoSource, removePhoto } from "../device";
import { addPhoto } from "../photo";
import { Text } from "../text";
import { color } from "../theme";
import { Body, Page } from "../pieces";
import { Button, Field, LinkText, Notice, s, StarInput } from "../ui";
import { useVerso } from "../verso";
import { day } from "./Row";

const inWords = (field: EntryField, value: string | number | null) =>
  value == null ? (field === "rating" ? "No rating" : "No review") : field === "rating" ? `${Number(value) / 2} / 5` : String(value);

export function Sighting({ entry, onClose }: { entry: Entry; onClose(): void }) {
  const router = useRouter();
  const { token, write } = useVerso();
  const [review, setReview] = useState(entry.review ?? "");
  const saved = useRef(entry.review ?? "");
  const typed = useRef(review);
  typed.current = review;

  // What the sync brings in is shown, unless the member is in the middle of writing.
  useEffect(() => {
    const now = entry.review ?? "";
    if (typed.current === saved.current) setReview(now);
    saved.current = now;
  }, [entry.review]);

  const dirty = review.trim() !== (entry.review ?? "");
  const save = (options?: { send?: boolean }) =>
    typed.current.trim() === saved.current
      ? Promise.resolve()
      : write((store) => store.review(entry.key, typed.current), options);
  const saveRef = useRef(save);
  saveRef.current = save;
  // Leaving the app must not lose half a review; it is sent once they are done with it.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => state !== "active" && void saveRef.current({ send: false }));
    return () => {
      subscription.remove();
      // However it was left: Done, a swipe back, or Android's back button.
      void saveRef.current();
    };
  }, []);

  const photo = photoSource(entry, token);
  const disagree = clashes(entry);
  const canAddPhoto = !entry.server_photo && (!entry.photo_file || entry.photo_problem != null);

  return (
    <Page title={entry.title} onBack={onClose} backTitle="Done">
      <Body>
      <View style={{ gap: 2 }}>
        <Text style={s.text}>{[entry.artist, entry.work_date].filter(Boolean).join(" · ")}</Text>
        <Text style={s.small}>{[day(entry), entry.venue_name].filter(Boolean).join(" · ")}</Text>
      </View>

      {entry.problem && (
        <Notice>
          <Text style={s.text}>{entry.problem}</Text>
          {entry.server_id == null && <Button title="Try again" onPress={() => void write((store) => store.tryAgain(entry.key))} />}
          <Button
            title="Remove from this phone"
            onPress={() =>
              Alert.alert("Remove this sighting?", "It is only on this phone. It cannot be brought back.", [
                { text: "Keep it", style: "cancel" },
                {
                  text: "Remove",
                  style: "destructive",
                  onPress: () =>
                    void write(async (store) => {
                      const file = await store.removeRefused(entry.key);
                      if (file) removePhoto(file);
                    }),
                },
              ])
            }
          />
        </Notice>
      )}

      {disagree.map((field) => (
        <Notice key={field}>
          <Text style={s.text}>You changed this {field} on the web too. Which one stays?</Text>
          <Text style={s.small}>On this phone</Text>
          <Text style={s.text}>{inWords(field, entry[field])}</Text>
          <Button title="Keep this one" label={`Keep this phone's ${field}`} onPress={() => void write((store) => store.settle(entry.key, field, "phone"))} />
          <Text style={s.small}>On the web</Text>
          <Text style={s.text}>{inWords(field, entry[`web_${field}`])}</Text>
          <Button title="Keep the web's" label={`Keep the web's ${field}`} onPress={() => void write((store) => store.settle(entry.key, field, "web"))} />
        </Notice>
      ))}

      <View style={{ gap: 4 }}>
        <Text style={s.caption}>Rating</Text>
        <StarInput of={entry.title} value={entry.rating} onChange={(rating) => void write((store) => store.rate(entry.key, rating))} />
      </View>

      <Field
        label="Review"
        value={review}
        onChangeText={setReview}
        multiline
        maxLength={20000}
        placeholder="What did you think, now you've slept on it?"
        style={{ minHeight: 130, textAlignVertical: "top" }}
      />
      {dirty && (
        <Button
          primary
          title="Save"
          label="Save the review"
          onPress={() => {
            Keyboard.dismiss();
            void save();
          }}
        />
      )}

      <View style={{ gap: 10 }}>
        <Text style={s.caption}>Your photo</Text>
        {photo && (
          <Image
            source={photo}
            resizeMode="contain"
            accessibilityRole="image"
            accessibilityLabel={`Your photo of ${entry.title}`}
            style={{ width: "100%", height: 280, backgroundColor: color.label, borderWidth: 1, borderColor: color.line }}
          />
        )}
        {entry.photo_problem && (
          <Notice>
            <Text style={s.text}>{entry.photo_problem}</Text>
          </Notice>
        )}
        {canAddPhoto && (
          <>
            <Button title="Take a photo" onPress={() => void write((store) => addPhoto(store, entry.key, "camera"))} />
            <Button title="Choose a photo" onPress={() => void write((store) => addPhoto(store, entry.key, "library"))} />
          </>
        )}
      </View>
        <Text style={s.caption}>Saved on this device and synced when there&apos;s signal.</Text>
        {entry.server_id != null && (
          <LinkText title="Likes, replies, the date, and deleting it" onPress={() => router.push(`/sighting/${entry.server_id}`)} />
        )}
      </Body>
    </Page>
  );
}
