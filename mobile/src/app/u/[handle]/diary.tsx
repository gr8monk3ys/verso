import { useLocalSearchParams } from "expo-router";
import type { Post } from "../../../core/online";
import { Page, PostList } from "../../../pieces";
import { Text } from "../../../text";
import { s } from "../../../ui";
import { useMore, usePage } from "../../../usePage";

export default function MemberDiary() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const path = `/members/${encodeURIComponent(handle)}/posts`;
  const page = usePage<{ posts: Post[] }>(path);
  const { posts, load } = useMore(page.data?.posts, path);
  return (
    <Page title={`@${handle}, diary`}>
      <PostList posts={posts} page={page} onMore={() => void load()} showMember={false} empty={<Text style={s.text}>Nothing logged yet.</Text>} />
    </Page>
  );
}
