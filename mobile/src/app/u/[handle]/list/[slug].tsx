import { useState } from "react";
import { Alert, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { pluralize } from "../../../../../../src/lib/format.ts";
import type { ListPage } from "../../../../core/online";
import { Body, Page, Stale, useBack, Waiting, WorkRow } from "../../../../pieces";
import { Button, LinkText, s } from "../../../../ui";
import { useAct, usePage } from "../../../../usePage";
import { useVerso } from "../../../../verso";

export default function List() {
  const { handle, slug } = useLocalSearchParams<{ handle: string; slug: string }>();
  const router = useRouter();
  const back = useBack();
  const act = useAct();
  const { forgetPages } = useVerso();
  const page = usePage<ListPage>(`/members/${encodeURIComponent(handle)}/lists/${encodeURIComponent(slug)}`);
  const [editing, setEditing] = useState(false);
  if (!page.data) {
    return (
      <Page title="">
        <Waiting page={page} />
      </Page>
    );
  }
  const { list, mine, works } = page.data;

  const move = async (index: number, by: 1 | -1) => {
    const work = works[index]!;
    if (!(await act("PATCH", `/lists/${list.id}/works/${work.id}`, { direction: by < 0 ? "up" : "down" }))) return;
    page.change((now) => {
      const next = [...now.works];
      [next[index], next[index + by]] = [next[index + by]!, next[index]!];
      return { ...now, works: next };
    });
  };
  const takeOut = async (id: number) => {
    if (await act("DELETE", `/lists/${list.id}/works/${id}`)) {
      page.change((now) => ({ ...now, works: now.works.filter((work) => work.id !== id) }));
    }
  };
  const remove = () =>
    Alert.alert(`Delete ${list.title}?`, "The list goes. The works and what you logged stay.", [
      { text: "Keep it", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          void act("DELETE", `/lists/${list.id}`).then((done) => {
            if (!done) return;
            forgetPages();
            back();
          }),
      },
    ]);

  return (
    <Page title={list.title}>
      <Body busy={page.busy} onRefresh={() => void page.reload()}>
        <Stale page={page} />
        <View style={{ gap: 4 }}>
          <Text style={s.title}>{list.title}</Text>
          <LinkText title={`@${list.handle}`} onPress={() => router.push(`/u/${list.handle}`)} />
          <Text style={s.small}>
            {[pluralize(works.length, "work"), list.isRanked && "in order", !list.isPublic && "private"].filter(Boolean).join(" · ")}
          </Text>
          {!!list.description && <Text style={[s.text, { lineHeight: 23, marginTop: 6 }]}>{list.description}</Text>}
        </View>
        {works.length ? (
          <View>
            {works.map((work, index) => (
              <WorkRow key={work.id} work={work} note={[list.isRanked && `${index + 1}.`, work.note].filter(Boolean).join(" ") || undefined}>
                {editing && (
                  <View style={[s.row, { flexWrap: "wrap" }]}>
                    <Button title="Up" label={`Move ${work.title} up`} disabled={index === 0} onPress={() => void move(index, -1)} />
                    <Button title="Down" label={`Move ${work.title} down`} disabled={index === works.length - 1} onPress={() => void move(index, 1)} />
                    <Button title="Take out" label={`Take ${work.title} out of the list`} onPress={() => void takeOut(work.id)} />
                  </View>
                )}
              </WorkRow>
            ))}
          </View>
        ) : (
          <Text style={s.text}>{mine ? "Empty so far. Open a work and choose Add to a list." : "Empty so far."}</Text>
        )}
        {mine && (
          <View style={{ gap: 10 }}>
            {works.length > 0 && <Button title={editing ? "Done" : "Change the list"} onPress={() => setEditing(!editing)} />}
            <LinkText title="Delete this list" onPress={remove} />
          </View>
        )}
      </Body>
    </Page>
  );
}
