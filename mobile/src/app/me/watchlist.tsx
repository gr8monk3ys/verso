import { View } from "react-native";
import type { WatchPage } from "../../core/online";
import { Body, Page, Stale, Waiting, WorkRow } from "../../pieces";
import { Text } from "../../text";
import { LinkText, s } from "../../ui";
import { useAct, usePage } from "../../usePage";

export default function Watchlist() {
  const act = useAct();
  const page = usePage<WatchPage>("/watchlist");
  const works = page.data?.works;
  return (
    <Page title="Want to see">
      {works ? (
        <Body busy={page.busy} onRefresh={() => void page.reload()}>
          <Stale page={page} />
          {works.length ? (
            <View>
              {works.map((work) => (
                <WorkRow key={work.id} work={work} note={work.onView ? `On view at ${work.onView}` : "Not known to be on view"}>
                  <LinkText
                    title="Take off"
                    label={`Take ${work.title} off your list to see`}
                    onPress={() =>
                      void act("DELETE", `/works/${work.slug}/watch`).then(
                        (done) => done && page.change((now) => ({ works: now.works.filter((item) => item.id !== work.id) })),
                      )
                    }
                  />
                </WorkRow>
              ))}
            </View>
          ) : (
            <Text style={s.text}>Nothing yet. Choose Want to see on a work, and you are told when it goes on view.</Text>
          )}
        </Body>
      ) : (
        <Waiting page={page} />
      )}
    </Page>
  );
}
