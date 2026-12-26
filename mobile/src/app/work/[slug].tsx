import { useState } from "react";
import { Alert, Image, Pressable, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { formatSeenOn, pluralize } from "../../../../src/lib/format.ts";
import type { WorkPage } from "../../core/online";
import { newKey } from "../../device";
import { Body, ListRow, Page, PostRow, Section, Spread, Stale, Waiting, WorkWall } from "../../pieces";
import { picture } from "../../core/picture";
import { Text } from "../../text";
import { color } from "../../theme";
import { Button, Field, LinkText, Notice, Plate, s, Sheet, Stars } from "../../ui";
import { useAct, usePage } from "../../usePage";
import { useVerso } from "../../verso";

export default function Work() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const act = useAct();
  const { user, write } = useVerso();
  const page = usePage<WorkPage>(`/works/${encodeURIComponent(slug)}`);
  const [listing, setListing] = useState(false);
  const data = page.data;
  if (!data) {
    return (
      <Page title="">
        <Waiting page={page} />
      </Page>
    );
  }
  const { work, venue, rating } = data;

  /** Into the diary on this phone first, like any other, so it needs no signal. */
  async function log(here: boolean) {
    const key = newKey();
    await write((store) => store.log({ key, userId: user.id, work, venue: here && venue ? venue : null }));
    router.push(`/entry/${key}`);
  }
  const startLog = () =>
    venue?.onView
      ? Alert.alert("Where did you see it?", undefined, [
          { text: venue.name, onPress: () => void log(true) },
          { text: "Somewhere else", onPress: () => void log(false) },
          { text: "Cancel", style: "cancel" },
        ])
      : void log(false);

  const mark = async (name: "watch" | "favourite", field: "watched" | "favourite", on: boolean) => {
    if (await act(on ? "PUT" : "DELETE", `/works/${work.slug}/${name}`)) page.change((now) => ({ ...now, [field]: on }));
  };
  const reviewed = new Set(data.reviews.map((post) => post.id));
  const others = data.recent.filter((post) => !reviewed.has(post.id) && !post.mine);

  return (
    <Page title="Work">
      <Body busy={page.busy} onRefresh={() => void page.reload()}>
        <Stale page={page} />
        {!data.checked && (
          <Notice>
            <Text style={s.text}>You added this work. Only you can see it until we have checked it.</Text>
          </Notice>
        )}
        <Picture work={work} />
        <View style={[s.slip, { gap: 4 }]}>
          <Text style={s.title}>{work.title}</Text>
          {data.artists.length ? (
            data.artists.map((artist) => (
              <LinkText key={artist.slug} title={artist.name} onPress={() => router.push(`/artist/${artist.slug}`)} />
            ))
          ) : (
            <Text style={s.text}>{work.artist}</Text>
          )}
          {!!work.date && <Text style={s.small}>{work.date}</Text>}
          {!!work.medium && <Text style={s.small}>{work.medium}</Text>}
          <Text style={[s.small, { marginTop: 6 }]}>
            {venue?.onView
              ? `On view at ${[venue.name, venue.room].filter(Boolean).join(", ")}.`
              : `${venue ? `Kept at ${venue.name}. ` : ""}Not currently known to be on view.`}
          </Text>
        </View>

        <View style={{ gap: 10 }}>
          <Button primary title={data.mine.length ? "Log it again" : "Log this work"} onPress={startLog} />
          <View style={[s.row, { flexWrap: "wrap" }]}>
            <Button
              title={data.watched ? "On your list to see" : "Want to see"}
              label={data.watched ? "Take off your list to see" : "Want to see"}
              onPress={() => void mark("watch", "watched", !data.watched)}
            />
            {data.mine.length > 0 && (
              <Button
                title={data.favourite ? "★ A favourite" : "☆ Favourite"}
                label={data.favourite ? "Remove from favourites" : "Add to favourites"}
                onPress={() => void mark("favourite", "favourite", !data.favourite)}
              />
            )}
            <Button title="Add to a list" onPress={() => setListing(true)} />
          </View>
        </View>

        {data.mine.length > 0 && (
          <Section title="You saw it">
            <View>
              {data.mine.map((post) => (
                <Pressable
                  key={post.id}
                  accessibilityRole="button"
                  onPress={() => router.push(`/sighting/${post.id}`)}
                  style={[s.row, { minHeight: 48, flexWrap: "wrap" }]}
                >
                  <Text style={[s.text, { textDecorationLine: "underline" }]}>{formatSeenOn(post.seenOn, post.datePrecision)}</Text>
                  {post.rating == null ? <Text style={s.small}>unrated</Text> : <Stars value={post.rating} />}
                </Pressable>
              ))}
            </View>
          </Section>
        )}

        <Section title="Ratings">
          {rating.average == null ? (
            <Text style={s.text}>No ratings yet.</Text>
          ) : (
            <>
              <View style={s.row}>
                <Stars value={Math.round(rating.average * 2)} />
                <Text style={s.small}>
                  {rating.average.toFixed(1)} · {pluralize(rating.count, "rating")}
                </Text>
              </View>
              <Spread buckets={rating.buckets} />
            </>
          )}
        </Section>

        <Section title="Reviews">
          {data.reviews.length ? (
            <View>
              {data.reviews.map((post) => (
                <PostRow key={post.id} post={post} showWork={false} />
              ))}
            </View>
          ) : (
            <Text style={s.text}>Nobody has written about it yet.</Text>
          )}
        </Section>
        {others.length > 0 && (
          <Section title="Also seen by">
            <View>
              {others.map((post) => (
                <PostRow key={post.id} post={post} showWork={false} />
              ))}
            </View>
          </Section>
        )}
        {data.tags.length > 0 && (
          <Section title="Tags">
            <View style={[s.row, { flexWrap: "wrap", gap: 20 }]}>
              {data.tags.map((tag) => (
                <LinkText key={tag} title={tag} onPress={() => router.navigate({ pathname: "/search", params: { tag } })} />
              ))}
            </View>
          </Section>
        )}
        {data.lists.length > 0 && (
          <Section title="In lists">
            <View>
              {data.lists.map((list) => (
                <ListRow key={`${list.handle}/${list.slug}`} list={list} />
              ))}
            </View>
          </Section>
        )}
        {data.related.length > 0 && (
          <Section title="Near it">
            <WorkWall works={data.related} />
          </Section>
        )}
        <LinkText
          title="Something wrong with this work?"
          onPress={() => router.push({ pathname: "/report", params: { type: "work", id: String(work.id), name: work.title } })}
        />
      </Body>
      {listing && <AddToList work={work} lists={data.myLists} onClose={() => setListing(false)} onAdded={() => void page.reload()} />}
    </Page>
  );
}

/** The one screen where the picture is the subject: whole, never cropped. */
function Picture({ work }: { work: WorkPage["work"] }) {
  const [ratio, setRatio] = useState(1);
  const [failed, setFailed] = useState(false);
  if (!work.image || failed) {
    return (
      <View style={{ alignItems: "center" }}>
        <Plate title={work.title} artist={work.artist} image={null} width={140} />
      </View>
    );
  }
  return (
    <Image
      source={picture(work.image)}
      accessibilityRole="image"
      accessibilityLabel={`${work.title}, ${work.artist}`}
      resizeMode="contain"
      onLoad={({ nativeEvent }) => {
        const { width, height } = nativeEvent.source;
        // A scroll or a frieze would fill several screens at its own shape.
        if (width && height) setRatio(Math.min(3, Math.max(0.6, width / height)));
      }}
      onError={() => setFailed(true)}
      style={{ width: "100%", aspectRatio: ratio, backgroundColor: color.label, borderWidth: 1, borderColor: color.line }}
    />
  );
}

function AddToList(props: { work: WorkPage["work"]; lists: WorkPage["myLists"]; onClose(): void; onAdded(): void }) {
  const { work, lists, onClose, onAdded } = props;
  const act = useAct();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const finish = async (doing: Promise<unknown>) => {
    setBusy(true);
    const done = await doing;
    setBusy(false);
    if (done) {
      onAdded();
      onClose();
    }
  };
  return (
    <Sheet title="Add to a list" onClose={onClose}>
      {lists.map((list) => (
        <Button key={list.id} title={list.title} label={`Add to ${list.title}`} disabled={busy} onPress={() => void finish(act("PUT", `/lists/${list.id}/works/${work.id}`))} />
      ))}
      <Field label="Or start a new list" placeholder="Quiet rooms" value={title} onChangeText={setTitle} maxLength={120} />
      <Button
        primary
        title="Start it with this work"
        disabled={busy || !title.trim()}
        onPress={() => void finish(act("POST", "/lists", { title: title.trim(), workId: work.id }))}
      />
      <Text style={s.small}>A new list is public. You can make a private one under Lists.</Text>
    </Sheet>
  );
}
