import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { PeoplePage } from "../../../core/online";
import { Body, MemberRow, Page, Section, Stale, Waiting } from "../../../pieces";
import { Text } from "../../../text";
import { Choice, LinkText, s } from "../../../ui";
import { usePage } from "../../../usePage";

export default function People() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const router = useRouter();
  const page = usePage<PeoplePage>(`/members/${encodeURIComponent(handle)}/people`);
  const [side, setSide] = useState<"following" | "followers">("following");
  const open = (kind: string, key: string) =>
    kind === "artist" ? router.push(`/artist/${key}`) : router.navigate({ pathname: "/search", params: { tag: key } });
  return (
    <Page title={`@${handle}`}>
      {page.data ? (
        <Body busy={page.busy} onRefresh={() => void page.reload()}>
          <Stale page={page} />
          <Choice<"following" | "followers">
            label="Which people"
            options={[
              { value: "following", title: `Following ${page.data.following.length}` },
              { value: "followers", title: `Followers ${page.data.followers.length}` },
            ]}
            value={side}
            onChange={setSide}
          />
          {page.data[side].length ? (
            <View>
              {page.data[side].map((person) => (
                <MemberRow key={person.id} member={person} followed={person.followed} />
              ))}
            </View>
          ) : (
            <Text style={s.text}>Nobody yet.</Text>
          )}
          {side === "following" && page.data.interests.length > 0 && (
            <Section title="Artists, venues and tags">
              <View>
                {page.data.interests.map((item) =>
                  item.kind === "venue" ? (
                    <Text key={item.key} style={[s.small, { minHeight: 44, textAlignVertical: "center" }]}>
                      {item.name}
                    </Text>
                  ) : (
                    <LinkText key={`${item.kind}:${item.key}`} title={item.name} onPress={() => open(item.kind, item.key)} />
                  ),
                )}
              </View>
            </Section>
          )}
        </Body>
      ) : (
        <Waiting page={page} />
      )}
    </Page>
  );
}
