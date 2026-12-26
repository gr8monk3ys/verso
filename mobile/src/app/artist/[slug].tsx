import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { ArtistPage } from "../../core/online";
import { Body, Follow, Page, Stale, Waiting, WorkWall } from "../../pieces";
import { Text } from "../../text";
import { s, Stars } from "../../ui";
import { usePage } from "../../usePage";

export default function Artist() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const page = usePage<ArtistPage>(`/artists/${encodeURIComponent(slug)}`);
  if (!page.data) {
    return (
      <Page title="">
        <Waiting page={page} />
      </Page>
    );
  }
  const { artist, seen, total, average, followed, works } = page.data;
  const life = artist.born || artist.died ? `${artist.born ?? "?"}–${artist.died ?? ""}` : "";
  return (
    <Page title="Artist">
      <Body busy={page.busy} onRefresh={() => void page.reload()}>
        <Stale page={page} />
        <View style={[s.slip, { gap: 8 }]}>
          <Text style={s.title}>{artist.name}</Text>
          {!!life && <Text style={s.small}>{life}</Text>}
          <Text style={s.text}>
            You have seen {seen} of {total}.
          </Text>
          {average != null && <Stars value={Math.round(average * 2)} />}
          <Follow
            path={`/interests/artist/${encodeURIComponent(artist.slug)}`}
            name={artist.name}
            followed={followed}
            onChange={(on) => page.change((now) => ({ ...now, followed: on }))}
          />
        </View>
        <WorkWall
          works={works}
          under={(work) =>
            work.myRating != null ? <Stars value={work.myRating} /> : work.onView ? <Text style={s.caption}>on view</Text> : null
          }
        />
      </Body>
    </Page>
  );
}
