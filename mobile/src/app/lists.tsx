import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import type { ListCard, ListsPage } from "../core/online";
import { Body, ListRow, Page, Section, Stale, Waiting } from "../pieces";
import { Text } from "../text";
import { Button, Check, Field, s, Sheet } from "../ui";
import { useAct, usePage } from "../usePage";

export default function Lists() {
  const page = usePage<ListsPage>("/lists");
  const [starting, setStarting] = useState(false);
  return (
    <Page title="Lists">
      {page.data ? (
        <Body busy={page.busy} onRefresh={() => void page.reload()}>
          <Stale page={page} />
          <Section title="Yours">
            {page.data.mine.length > 0 && (
              <View>
                {page.data.mine.map((list) => (
                  <ListRow key={list.slug} list={list} note={list.isPublic ? undefined : "private"} />
                ))}
              </View>
            )}
            <Button title="Start a list" onPress={() => setStarting(true)} />
          </Section>
          <Section title="Everyone's">
            {page.data.lists.length ? (
              <View>
                {page.data.lists.map((list) => (
                  <ListRow key={`${list.handle}/${list.slug}`} list={list} />
                ))}
              </View>
            ) : (
              <Text style={s.text}>No public lists yet.</Text>
            )}
          </Section>
        </Body>
      ) : (
        <Waiting page={page} />
      )}
      {starting && <Start onClose={() => setStarting(false)} />}
    </Page>
  );
}

function Start({ onClose }: { onClose(): void }) {
  const router = useRouter();
  const act = useAct();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [isPublic, setPublic] = useState(true);
  const [isRanked, setRanked] = useState(false);
  const [busy, setBusy] = useState(false);
  async function start() {
    setBusy(true);
    const made = await act<{ list: ListCard }>("POST", "/lists", { title: title.trim(), description, isPublic, isRanked });
    setBusy(false);
    if (!made) return;
    onClose();
    router.push(`/u/${made.answer.list.handle}/list/${made.answer.list.slug}`);
  }
  return (
    <Sheet title="Start a list" onClose={onClose}>
      <Field label="Name" value={title} onChangeText={setTitle} maxLength={120} autoFocus />
      <Field label="What it is for (optional)" value={description} onChangeText={setDescription} multiline maxLength={2000} style={{ minHeight: 80, textAlignVertical: "top" }} />
      <Check label="Anyone can see it" value={isPublic} onChange={setPublic} />
      <Check label="In order" hint="Number the works, best first" value={isRanked} onChange={setRanked} />
      <Button primary title={busy ? "Starting…" : "Start it"} disabled={busy || !title.trim()} onPress={() => void start()} />
    </Sheet>
  );
}
