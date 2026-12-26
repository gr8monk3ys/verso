import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { formatSeenOn } from "../../../../../src/lib/format.ts";
import type { StatsPage } from "../../../core/online";
import { Body, Page, Section, Spread, Stale, Waiting } from "../../../pieces";
import { Text } from "../../../text";
import { color } from "../../../theme";
import { LinkText, s } from "../../../ui";
import { usePage } from "../../../usePage";

export default function Stats() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const router = useRouter();
  const page = usePage<StatsPage>(`/members/${encodeURIComponent(handle)}/stats`);
  const data = page.data;
  if (!data) {
    return (
      <Page title={`@${handle}, numbers`}>
        <Waiting page={page} />
      </Page>
    );
  }
  const most = Math.max(1, ...data.months.map((month) => month.sightings));
  const totals = [
    [data.works, "works"],
    [data.sightings, "sightings"],
    [data.days, "days out"],
    [data.venues, "venues"],
  ] as const;
  return (
    <Page title={`@${handle}, numbers`}>
      <Body busy={page.busy} onRefresh={() => void page.reload()}>
        <Stale page={page} />
        <View style={[s.slip, { flexDirection: "row", flexWrap: "wrap", gap: 20 }]}>
          {totals.map(([n, of]) => (
            <View key={of} accessible accessibilityLabel={`${n} ${of}`}>
              <Text style={s.title}>{n.toLocaleString()}</Text>
              <Text style={s.caption}>{of}</Text>
            </View>
          ))}
        </View>
        {data.months.length > 1 && (
          <Section title="Logging by month">
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={data.months.map((month) => `${formatSeenOn(month.month, "month")}: ${month.sightings}`).join(", ")}
              style={{ gap: 4 }}
            >
              <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 3, height: 80 }}>
                {data.months.map((month) => (
                  <View key={month.month} style={{ flex: 1, height: Math.max(2, (month.sightings / most) * 80), backgroundColor: color.stamp }} />
                ))}
              </View>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={s.caption}>{formatSeenOn(data.months[0]!.month, "month")}</Text>
                <Text style={s.caption}>{formatSeenOn(data.months.at(-1)!.month, "month")}</Text>
              </View>
            </View>
          </Section>
        )}
        {data.average != null && (
          <Section title={`Ratings, ${data.average.toFixed(1)} on average`}>
            <Spread buckets={data.buckets} />
          </Section>
        )}
        {data.artists.length > 0 && (
          <Section title="Most seen artists">
            <View>
              {data.artists.map((artist) => (
                <LinkText key={artist.slug} title={`${artist.name}, ${artist.sightings}`} onPress={() => router.push(`/artist/${artist.slug}`)} />
              ))}
            </View>
          </Section>
        )}
        {data.revisited.length > 0 && (
          <Section title="Gone back to">
            <View>
              {data.revisited.map((work) => (
                <LinkText key={work.slug} title={`${work.title}, ${work.times} times`} onPress={() => router.push(`/work/${work.slug}`)} />
              ))}
            </View>
          </Section>
        )}
        {data.places.length > 0 && (
          <Section title="Where">
            {data.places.map((place) => (
              <Text key={place.name} style={s.text}>
                {place.name} <Text style={s.small}>{place.sightings}</Text>
              </Text>
            ))}
          </Section>
        )}
      </Body>
    </Page>
  );
}
