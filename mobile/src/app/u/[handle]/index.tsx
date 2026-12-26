import { Alert, Pressable, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { MemberPage } from "../../../core/online";
import { Body, Follow, ListRow, Page, PostRow, Section, Stale, Waiting, WorkWall } from "../../../pieces";
import { Text } from "../../../text";
import { Button, LinkText, s, Stars } from "../../../ui";
import { useAct, usePage } from "../../../usePage";
import { useVerso } from "../../../verso";

export default function Profile() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const router = useRouter();
  const act = useAct();
  const { forgetPages } = useVerso();
  const page = usePage<MemberPage>(`/members/${encodeURIComponent(handle)}`);
  if (!page.data) {
    return (
      <Page title={`@${handle}`}>
        <Waiting page={page} />
      </Page>
    );
  }
  const { member, mine, blocked, followed, profile } = page.data;
  const at = `/u/${member.handle}`;

  const setBlocked = async (on: boolean) => {
    // Everything kept from before may show what a block hides, or miss what it hid.
    if (await act(on ? "PUT" : "DELETE", `/members/${member.handle}/block`)) forgetPages();
  };
  const block = () =>
    Alert.alert(`Block @${member.handle}?`, "They are not told. You stop seeing each other, and any follows between you end.", [
      { text: "Cancel", style: "cancel" },
      { text: "Block", style: "destructive", onPress: () => void setBlocked(true) },
    ]);

  return (
    <Page title={`@${member.handle}`}>
      <Body busy={page.busy} onRefresh={() => void page.reload()}>
        <Stale page={page} />
        {blocked ? (
          <View style={[s.slip, { gap: 12 }]}>
            <Text style={s.text}>You blocked @{member.handle}. You do not see each other.</Text>
            <Button title="Unblock" label={`Unblock @${member.handle}`} onPress={() => void setBlocked(false)} />
          </View>
        ) : !profile ? (
          <Text style={s.text}>This diary is private.</Text>
        ) : (
          <>
            <View style={{ gap: 10 }}>
              <Text style={s.title}>{member.displayName}</Text>
              <Text style={s.small}>{[`@${member.handle}`, profile.homeCity].filter(Boolean).join(" · ")}</Text>
              {!!member.bio && <Text style={[s.text, { lineHeight: 23 }]}>{member.bio}</Text>}
              <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 26, rowGap: 14, paddingVertical: 8 }}>
                <Count n={profile.works} of="works" />
                <Count n={profile.days} of="days out" />
                <Count n={profile.reviews} of="reviews" />
                <Count n={profile.following} of="following" onPress={() => router.push(`${at}/people`)} />
                <Count n={profile.followers} of="followers" onPress={() => router.push(`${at}/people`)} />
              </View>
              {!mine && (
                <Follow
                  path={`/members/${member.handle}/follow`}
                  name={member.displayName}
                  followed={followed}
                  onChange={(on) =>
                    page.change((now) => ({ ...now, followed: on, profile: now.profile && { ...now.profile, followers: now.profile.followers + (on ? 1 : -1) } }))
                  }
                />
              )}
            </View>
            {(profile.favourites.length > 0 || mine) && (
              <Section title="Favourites">
                {profile.favourites.length ? (
                  <WorkWall works={profile.favourites} under={(work) => <Stars value={work.rating} />} />
                ) : (
                  <Text style={s.text}>Four works, chosen. Add one from the page of any work you have logged.</Text>
                )}
              </Section>
            )}
            {profile.artists.length > 0 && (
              <Section title="Most seen artists">
                <View>
                  {profile.artists.slice(0, 5).map((artist) => (
                    <LinkText key={artist.slug} title={`${artist.name}, ${artist.sightings}`} onPress={() => router.push(`/artist/${artist.slug}`)} />
                  ))}
                </View>
              </Section>
            )}
            {profile.lists.length > 0 && (
              <Section title="Lists">
                <View>
                  {profile.lists.map((list) => (
                    <ListRow key={list.slug} list={list} />
                  ))}
                </View>
              </Section>
            )}
            <LinkText title="All the numbers" onPress={() => router.push(`${at}/stats`)} />
            <Section title="Diary">
              {profile.posts.length ? (
                <View>
                  {profile.posts.slice(0, 10).map((post) => (
                    <PostRow key={post.id} post={post} showMember={false} />
                  ))}
                </View>
              ) : (
                <Text style={s.text}>Nothing logged yet.</Text>
              )}
              {profile.posts.length > 10 && <Button title="The whole diary" onPress={() => router.push(`${at}/diary`)} />}
            </Section>
          </>
        )}
        {!mine && !blocked && (
          <View>
            <LinkText title={`Block @${member.handle}`} onPress={block} />
            <LinkText
              title="Report this account"
              onPress={() => router.push({ pathname: "/report", params: { type: "user", id: String(member.id), name: `@${member.handle}` } })}
            />
          </View>
        )}
      </Body>
    </Page>
  );
}

function Count({ n, of, onPress }: { n: number; of: string; onPress?(): void }) {
  const inside = (
    <>
      <Text style={s.post}>{n.toLocaleString()}</Text>
      <Text style={[s.caption, onPress && { textDecorationLine: "underline" }]}>{of}</Text>
    </>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={`${n} ${of}`} onPress={onPress} style={{ minHeight: 44 }}>
      {inside}
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={`${n} ${of}`}>
      {inside}
    </View>
  );
}
