import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Alert, Image, Keyboard, Pressable, ScrollView, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { formatRelative, formatSeenOn } from "../../../../src/lib/format.ts";
import type { Comment, SightingPage } from "../../core/online";
import { serverPhoto } from "../../device";
import { Body, Like, Page, Section, Stale, useBack, Waiting } from "../../pieces";
import { Text } from "../../text";
import { color } from "../../theme";
import { Button, Check, Field, LinkText, Plate, s, Stars } from "../../ui";
import { useAct, usePage } from "../../usePage";
import { useVerso } from "../../verso";

export default function Sighting() {
  const { id, reply: replying } = useLocalSearchParams<{ id: string; reply?: string }>();
  const router = useRouter();
  const back = useBack();
  const act = useAct();
  const { token, entries, syncNow, forgetPages } = useVerso();
  const path = `/sightings/${encodeURIComponent(id)}`;
  const page = usePage<SightingPage>(path);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const body = useRef<ComponentRef<typeof ScrollView>>(null);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  // The field and the button under it, above the keyboard together.
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () => {
      if (field.current?.isFocused()) body.current?.scrollToEnd();
    });
    return () => shown.remove();
  }, []);
  if (!page.data) {
    return (
      <Page title="">
        <Waiting page={page} />
      </Page>
    );
  }
  const { sighting, comments } = page.data;
  const { work, member } = sighting;
  const photo = sighting.photo ? serverPhoto(sighting.photo, token) : null;
  const local = sighting.mine ? entries.find((entry) => entry.server_id === sighting.id) : undefined;

  async function send() {
    if (sending || !reply.trim()) return;
    setSending(true);
    const result = await act<SightingPage>("POST", `${path}/comments`, { body: reply.trim() });
    setSending(false);
    if (!result) return;
    Keyboard.dismiss();
    setReply("");
    page.change(() => result.answer);
  }

  const remove = () =>
    Alert.alert("Delete this sighting?", "Its review, photo and replies go too. It cannot be brought back.", [
      { text: "Keep it", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          void act("DELETE", path).then((done) => {
            if (!done) return;
            forgetPages();
            // The copy in the diary on this phone goes with the next sync, which is now.
            void syncNow();
            back();
          }),
      },
    ]);

  return (
    <Page title={sighting.mine ? "Your sighting" : member.displayName}>
      <Body ref={body} busy={page.busy} onRefresh={() => void page.reload()}>
        <Stale page={page} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${work.title}, ${work.artist}`}
          accessibilityHint="Opens the work"
          onPress={() => router.push(`/work/${work.slug}`)}
          style={[s.slip, { flexDirection: "row", gap: 14 }]}
        >
          <Plate title={work.title} artist={work.artist} image={work.image} width={72} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.section}>{work.title}</Text>
            <Text style={s.small}>{[work.artist, work.date].filter(Boolean).join(" · ")}</Text>
          </View>
        </Pressable>
        <View style={{ gap: 6 }}>
          <LinkText title={`${member.displayName} @${member.handle}`} onPress={() => router.push(`/u/${member.handle}`)} />
          <Text style={s.small}>
            {[formatSeenOn(sighting.seenOn, sighting.datePrecision), sighting.venue?.name, sighting.isPrivate && "only you can see this"]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          <Stars value={sighting.rating} />
          {sighting.review && <Text style={[s.text, { fontSize: 17, lineHeight: 26 }]}>{sighting.review}</Text>}
          {sighting.tags.length > 0 && <Text style={s.small}>Tagged {sighting.tags.join(", ")}</Text>}
        </View>
        {photo && (
          <Image
            source={photo}
            resizeMode="contain"
            accessibilityRole="image"
            accessibilityLabel={`${member.displayName}'s photo of ${work.title}`}
            style={{ width: "100%", height: 320, backgroundColor: color.label, borderWidth: 1, borderColor: color.line }}
          />
        )}
        <Like post={sighting} />
        {local && <Button title="Rate, review or add a photo" onPress={() => router.push(`/entry/${encodeURIComponent(local.key)}`)} />}
        {sighting.mine && <Details page={page.data} onChange={(answer) => page.change(() => answer)} />}

        <Section title="Replies">
          {comments.length ? (
            <View>
              {comments.map((comment) => (
                <Reply key={comment.id} comment={comment} />
              ))}
            </View>
          ) : (
            <Text style={s.text}>No replies yet.</Text>
          )}
          <Field ref={field} autoFocus={!!replying} label="Your reply" value={reply} onChangeText={setReply} multiline maxLength={2000} style={{ minHeight: 80, textAlignVertical: "top" }} />
          <Button primary title={sending ? "Sending…" : "Reply"} disabled={sending || !reply.trim()} onPress={() => void send()} />
        </Section>
        {sighting.mine ? (
          <LinkText title="Delete this sighting" onPress={remove} />
        ) : (
          <LinkText
            title="Report this"
            label={`Report this sighting by ${member.displayName}`}
            onPress={() => router.push({ pathname: "/report", params: { type: "sighting", id: String(sighting.id), name: `${member.displayName} on ${work.title}` } })}
          />
        )}
      </Body>
    </Page>
  );
}

function Reply({ comment }: { comment: Comment }) {
  const router = useRouter();
  const { member } = comment;
  return (
    <View style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: color.line, gap: 4 }}>
      <View style={[s.row, { justifyContent: "space-between", flexWrap: "wrap", rowGap: 0 }]}>
        <Pressable accessibilityRole="link" hitSlop={12} onPress={() => router.push(`/u/${member.handle}`)} style={{ flexShrink: 1 }}>
          <Text style={[s.text, { fontWeight: "600" }]}>
            {member.displayName} <Text style={s.small}>@{member.handle}</Text>
          </Text>
        </Pressable>
        <Text style={s.caption}>{formatRelative(comment.createdAt)}</Text>
      </View>
      <Text style={[s.text, { lineHeight: 23 }]}>{comment.body}</Text>
      {comment.removed && <Text style={s.small}>We removed this. Only you can see it. You can ask us to look again on the web.</Text>}
      {!comment.mine && (
        <LinkText
          title="Report"
          label={`Report this reply by ${member.displayName}`}
          onPress={() => router.push({ pathname: "/report", params: { type: "comment", id: String(comment.id), name: `${member.displayName}'s reply` } })}
        />
      )}
    </View>
  );
}

/** What can be put right with signal: the day, the tags, and who may see it. */
function Details({ page, onChange }: { page: SightingPage; onChange(page: SightingPage): void }) {
  const { sighting } = page;
  const act = useAct();
  const { syncNow, forgetPages } = useVerso();
  const [open, setOpen] = useState(false);
  const [seenOn, setSeenOn] = useState(sighting.seenOn ?? "");
  const [tags, setTags] = useState(sighting.tags.join(", "));
  const [isPrivate, setPrivate] = useState(sighting.isPrivate);
  const [busy, setBusy] = useState(false);
  if (!open) return <Button title="Change the date, tags or who sees it" onPress={() => setOpen(true)} />;

  async function save() {
    setBusy(true);
    const day = seenOn.trim();
    const result = await act<SightingPage>("PATCH", `/sightings/${sighting.id}/details`, {
      // Left as it was, a month or a year stays only that.
      ...(day !== (sighting.seenOn ?? "") && { seenOn: day || null, datePrecision: day ? "day" : "unknown" }),
      tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
      isPrivate,
    });
    setBusy(false);
    if (!result) return;
    onChange(result.answer);
    setOpen(false);
    forgetPages(`/sightings/${sighting.id}`);
    void syncNow();
  }

  return (
    <View style={[s.slip, { gap: 14 }]}>
      <Field label="Day you saw it, like 2026-07-29" value={seenOn} onChangeText={setSeenOn} keyboardType="numbers-and-punctuation" autoCorrect={false} maxLength={10} />
      <Field label="Tags, with commas between" value={tags} onChangeText={setTags} autoCapitalize="none" />
      <Check label="Only you can see it" value={isPrivate} onChange={setPrivate} />
      <Button primary title={busy ? "Saving…" : "Save changes"} disabled={busy} onPress={() => void save()} />
      <LinkText title="Leave it as it was" onPress={() => setOpen(false)} />
    </View>
  );
}
