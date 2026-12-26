import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { pluralize } from "../../../../src/lib/format.ts";
import type { PopularPage, SearchPage } from "../../core/online";
import { Body, ListRow, MemberRow, Section, Stale, Waiting, WorkRow, WorkWall } from "../../pieces";
import { Text } from "../../text";
import { Field, LinkText, s, Stars } from "../../ui";
import { usePage } from "../../usePage";

export default function Search() {
  const router = useRouter();
  const { tag } = useLocalSearchParams<{ tag?: string }>();
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  // Asked once the typing pauses, not at every letter.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 350);
    return () => clearTimeout(timer);
  }, [typed]);

  const searching = query.length >= 2;
  const found = usePage<SearchPage>(
    searching ? `/search?q=${encodeURIComponent(query)}` : tag ? `/search?tag=${encodeURIComponent(tag)}` : null,
  );
  const popular = usePage<PopularPage>(searching || tag ? null : "/popular");
  const results = found.data;
  const nothing = results && !results.works.length && !results.artists.length && !results.members.length && !results.lists.length;

  return (
    <Body busy={popular.busy && !!popular.data} onRefresh={searching ? undefined : () => void popular.reload()}>
      <Field
        label="Search works, artists, people and lists"
        value={typed}
        onChangeText={setTyped}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        onSubmitEditing={() => setQuery(typed.trim())}
        clearButtonMode="while-editing"
      />
      {searching || tag ? (
        <>
          {tag && !searching && (
            <View>
              <Text style={s.text}>Works tagged {tag}</Text>
              <LinkText title="Clear the tag" onPress={() => router.setParams({ tag: undefined })} />
            </View>
          )}
          <Stale page={found} />
          {!results && <Waiting page={found} inset={0} />}
          {nothing && <Text style={s.text}>Nothing matching. If you are standing in front of it, you can still log it under Log.</Text>}
          {!!results?.artists.length && (
            <Section title="Artists">
              <View>
                {results.artists.map((artist) => (
                  <Pressable
                    key={artist.slug}
                    accessibilityRole="button"
                    onPress={() => router.push(`/artist/${artist.slug}`)}
                    style={{ minHeight: 48, justifyContent: "center" }}
                  >
                    <Text style={s.work}>{artist.name}</Text>
                    <Text style={s.small}>{pluralize(artist.works, "work")}</Text>
                  </Pressable>
                ))}
              </View>
            </Section>
          )}
          {!!results?.members.length && (
            <Section title="People">
              <View>
                {results.members.map((member) => (
                  <MemberRow key={member.id} member={member} />
                ))}
              </View>
            </Section>
          )}
          {!!results?.lists.length && (
            <Section title="Lists">
              <View>
                {results.lists.map((list) => (
                  <ListRow key={`${list.handle}/${list.slug}`} list={list} />
                ))}
              </View>
            </Section>
          )}
          {!!results?.works.length && (
            <Section title="Works">
              <View>
                {results.works.map((work) => (
                  <WorkRow key={work.id} work={work} note={work.average == null ? undefined : <Stars value={Math.round(work.average * 2)} />} />
                ))}
              </View>
            </Section>
          )}
        </>
      ) : (
        <>
          <LinkText title="Lists people keep" onPress={() => router.push("/lists")} />
          <Stale page={popular} />
          {popular.data ? (
            <Section title={`Popular ${popular.data.label}`}>
              <WorkWall works={popular.data.works} under={(work) => <Text style={s.caption}>{pluralize(work.loggers, "person", "people")}</Text>} />
            </Section>
          ) : (
            <Waiting page={popular} inset={0} />
          )}
        </>
      )}
    </Body>
  );
}
