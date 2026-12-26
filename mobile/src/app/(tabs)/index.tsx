import { useEffect, useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { pluralize } from "../../../../src/lib/format.ts";
import type { FeedPage } from "../../core/online";
import { MemberRow, PostList, Section } from "../../pieces";
import { Text } from "../../text";
import { Button, Choice, s } from "../../ui";
import { useMore, usePage } from "../../usePage";
import { useVerso } from "../../verso";

export default function Feed() {
  const router = useRouter();
  const { setUnread } = useVerso();
  const [reviewsOnly, setReviewsOnly] = useState(false);
  const path = reviewsOnly ? "/feed?reviews" : "/feed";
  const page = usePage<FeedPage>(path);
  const { posts, load } = useMore(page.data?.posts, path);
  const unread = page.data?.unread;
  useEffect(() => {
    if (unread !== undefined) setUnread(unread);
  }, [unread, setUnread]);

  return (
    <PostList
      posts={posts}
      page={page}
      onMore={() => void load()}
      header={
        <>
          <Text accessibilityRole="header" style={s.title}>
            Recent
          </Text>
          <Choice
            label="What the feed shows"
            options={[
              { value: false, title: "Everything" },
              { value: true, title: "Reviews only" },
            ]}
            value={reviewsOnly}
            onChange={setReviewsOnly}
          />
          {!!page.data?.suggested.length && (
            <Section title="People who see what you see">
              <View>
                {page.data.suggested.map((person) => (
                  <MemberRow key={person.id} member={person} note={`${pluralize(person.overlap, "work")} in common`} followed={false} />
                ))}
              </View>
            </Section>
          )}
        </>
      }
      empty={
        <View style={{ marginTop: 16, gap: 16, alignItems: "flex-start" }}>
          <Text style={s.text}>
            {reviewsOnly
              ? "No reviews from anyone you follow yet."
              : "Follow people and artists, and what they see comes here."}
          </Text>
          {!reviewsOnly && <Button primary title="Find someone to follow" onPress={() => router.navigate("/search")} />}
        </View>
      }
    />
  );
}
