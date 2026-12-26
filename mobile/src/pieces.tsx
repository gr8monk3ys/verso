import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from "react";
import { ActivityIndicator, FlatList, Image, Keyboard, Platform, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, TextInput, View, type ScrollViewProps } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatRelative, formatSeenOn, pluralize } from "../../src/lib/format.ts";
import type { ListCard, Member, Post, WorkCard } from "./core/online";
import { serverPhoto } from "./device";
import { Text } from "./text";
import { color } from "./theme";
import { Button, Hung, LinkText, Plate, s, Stars, TopBar } from "./ui";
import { useAct } from "./usePage";
import { useVerso } from "./verso";

/** Back, also when a link opened this page with nothing behind it. */
export function useBack() {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace("/"));
}

/** A page opened from another: the rail with Back on it, and what is under it. */
export function Page(props: { title: string; onBack?(): void; backTitle?: string; card?: boolean; children: ReactNode }) {
  const back = useBack();
  return (
    <View style={{ flex: 1, backgroundColor: color.wall }}>
      <TopBar title={props.title} onBack={props.onBack ?? back} backTitle={props.backTitle} card={props.card} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="height" enabled={Platform.OS !== "ios"}>
        {props.children}
      </KeyboardAvoidingView>
    </View>
  );
}

/** The scrolling body of a page that is not a long list. An iPhone scrolls it itself, to keep what is being typed above the keyboard. */
export function Body({ children, busy, onRefresh, onScroll, ref }: { children: ReactNode; busy?: boolean; onRefresh?(): void; onScroll?: ScrollViewProps["onScroll"]; ref?: Ref<ComponentRef<typeof ScrollView>> }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      ref={ref}
      onScroll={onScroll}
      scrollEventThrottle={16}
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 20, gap: 28, paddingBottom: insets.bottom + 40 }}
      refreshControl={onRefresh && <RefreshControl refreshing={!!busy} onRefresh={onRefresh} tintColor={color.ink} />}
    >
      {children}
    </ScrollView>
  );
}

/**
 * For a page that ends in something to write and a button to send it: both stay
 * above the keyboard, also while the writing grows. Give `body` to Body and
 * `field` and `onContentSizeChange` to the Field.
 */
export function useWritingLast() {
  const body = useRef<ComponentRef<typeof ScrollView>>(null);
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const follow = () => {
    if (field.current?.isFocused()) body.current?.scrollToEnd();
  };
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", follow);
    return () => shown.remove();
  }, []);
  return { body, field, onContentSizeChange: () => void requestAnimationFrame(follow) };
}

type Asked = { data: unknown; busy: boolean; error: string | null; reload(): Promise<void> };

/** What stands where a page would be until there is one to show. `inset` is the margin, for where there is none yet. */
export function Waiting({ page, inset = 20 }: { page: Asked; inset?: number }) {
  if (!page.error) return <ActivityIndicator accessibilityLabel="Loading" color={color.ink} style={{ marginTop: 32 }} />;
  return (
    <View style={{ paddingVertical: 16, paddingHorizontal: inset, gap: 16, alignItems: "flex-start" }}>
      <Text accessibilityRole="alert" style={s.text}>
        {page.error}
      </Text>
      <Button title="Try again" onPress={() => void page.reload()} />
    </View>
  );
}

/** Said above what was kept from last time, so nobody takes it for what is there now. */
export function Stale({ page }: { page: Asked }) {
  if (!page.error || !page.data) return null;
  return (
    <View accessibilityLiveRegion="polite" style={[s.slip, s.row, { flexWrap: "wrap", justifyContent: "space-between" }]}>
      <Text style={[s.small, { flexShrink: 1 }]}>{page.error}</Text>
      <LinkText title="Try again" onPress={() => void page.reload()} />
    </View>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 14 }}>
      <Text accessibilityRole="header" style={s.section}>
        {title}
      </Text>
      {children}
    </View>
  );
}

const rule = { borderBottomWidth: 1, borderBottomColor: color.line } as const;

/** Somebody's Sighting. The whole of it opens it; the name opens the member. */
export function PostRow({ post, showWork = true, showMember = true }: { post: Post; showWork?: boolean; showMember?: boolean }) {
  const router = useRouter();
  const { token } = useVerso();
  const { work, member } = post;
  const place = [formatSeenOn(post.seenOn, post.datePrecision), post.venue?.name].filter(Boolean).join(" · ");
  const photo = post.photo ? serverPhoto(post.photo, token) : null;
  const open = () => router.push(`/sighting/${post.id}`);
  return (
    <View style={[rule, { paddingTop: 22, paddingBottom: 12, gap: 12 }]}>
      {showMember && (
        <View style={[s.row, { justifyContent: "space-between", flexWrap: "wrap", rowGap: 0 }]}>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`${member.displayName}, @${member.handle}`}
            hitSlop={12}
            onPress={() => router.push(`/u/${member.handle}`)}
            style={{ flexShrink: 1 }}
          >
            <Text style={[s.text, { fontWeight: "600" }]}>
              {member.displayName} <Text style={s.small}>@{member.handle}</Text>
            </Text>
          </Pressable>
          <Text style={s.caption}>{formatRelative(post.createdAt)}</Text>
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          showWork && `${work.title}, ${work.artist}`,
          !showMember && place,
          post.rating == null ? "unrated" : `${post.rating / 2} out of 5 stars`,
          post.review,
        ]
          .filter(Boolean)
          .join(". ")}
        accessibilityHint="Opens this sighting"
        onPress={open}
        style={{ gap: 14 }}
      >
        {showWork && <Hung image={work.image} tallest={440} />}
        <View style={{ gap: 5 }}>
          {showWork && (
            <>
              <Text style={s.post}>{work.title}</Text>
              <Text style={s.small}>{[work.artist, work.date].filter(Boolean).join(", ")}</Text>
            </>
          )}
          <Text style={s.small}>{place}</Text>
          {post.encounter === "reproduction" && <Text style={s.small}>Seen as a reproduction</Text>}
          <Stars value={post.rating} />
          {post.review && (
            <Text numberOfLines={6} style={[s.text, { marginTop: 6, fontSize: 17, lineHeight: 25 }]}>
              {post.review}
            </Text>
          )}
        </View>
        {photo && <Image source={photo} style={{ width: 96, height: 120 }} />}
      </Pressable>
      <View style={[s.row, { gap: 20 }]}>
        <Like post={post} />
        <LinkText
          title={post.comments ? pluralize(post.comments, "reply", "replies") : "Reply"}
          label={`${pluralize(post.comments, "reply", "replies")} to ${member.displayName} on ${work.title}`}
          onPress={() => router.push(`/sighting/${post.id}?reply=yes`)}
        />
      </View>
    </View>
  );
}

export function Like({ post }: { post: Post }) {
  const act = useAct();
  const [like, setLike] = useState({ on: post.liked, count: post.likes });
  useEffect(() => setLike({ on: post.liked, count: post.likes }), [post.liked, post.likes]);

  async function press() {
    const before = like;
    const on = !like.on;
    setLike({ on, count: like.count + (on ? 1 : -1) });
    if (!(await act(on ? "PUT" : "DELETE", `/sightings/${post.id}/like`))) setLike(before);
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: like.on }}
      accessibilityLabel={`Like ${post.member.displayName} on ${post.work.title}, ${pluralize(like.count, "like")}`}
      onPress={() => void press()}
      style={{ minHeight: 44, minWidth: 44, justifyContent: "center" }}
    >
      <Text style={[s.small, like.on && { color: color.gilt, fontWeight: "700" }]}>
        {like.on ? "♥" : "♡"} {like.count ? pluralize(like.count, "like") : "Like"}
      </Text>
    </Pressable>
  );
}

/** Works as a wall of pictures, three across, each with a line of its own under it. */
export function WorkWall<W extends WorkCard>({ works, under }: { works: W[]; under?(work: W): ReactNode }) {
  const router = useRouter();
  const [wide, setWide] = useState(0);
  const gap = 14;
  const width = Math.floor((wide - gap * 2) / 3);
  return (
    <View onLayout={({ nativeEvent }) => setWide(nativeEvent.layout.width)} style={{ flexDirection: "row", flexWrap: "wrap", columnGap: gap, rowGap: 22 }}>
      {wide > 0 &&
        works.map((work) => (
          <Pressable
            key={work.id}
            accessibilityRole="button"
            accessibilityLabel={`${work.title}, ${work.artist}`}
            onPress={() => router.push(`/work/${work.slug}`)}
            style={{ width, gap: 5 }}
          >
            <Plate title={work.title} artist={work.artist} image={work.image} width={width} />
            <Text numberOfLines={2} style={{ fontSize: 14, color: color.ink }}>
              {work.title}
            </Text>
            {under?.(work)}
          </Pressable>
        ))}
    </View>
  );
}

/** `place` is the work's number in a list kept in order. */
export function WorkRow({ work, place, note, children }: { work: WorkCard; place?: number; note?: ReactNode; children?: ReactNode }) {
  const router = useRouter();
  const title = place ? `${place}. ${work.title}` : work.title;
  return (
    <View style={[rule, { paddingVertical: 10, gap: 6 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, work.artist, typeof note === "string" && note].filter(Boolean).join(", ")}
        onPress={() => router.push(`/work/${work.slug}`)}
        style={[s.row, { gap: 14 }]}
      >
        <Plate title={work.title} artist={work.artist} image={work.image} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.work}>{title}</Text>
          <Text style={s.small}>{[work.artist, work.date].filter(Boolean).join(" · ")}</Text>
          {typeof note === "string" ? <Text style={s.small}>{note}</Text> : note}
        </View>
      </Pressable>
      {children}
    </View>
  );
}

export function MemberRow({ member, note, followed }: { member: Omit<Member, "bio"> & { bio?: string }; note?: string; followed?: boolean }) {
  const router = useRouter();
  const { user } = useVerso();
  return (
    <View style={[rule, s.row, { paddingVertical: 10, justifyContent: "space-between" }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${member.displayName}, @${member.handle}`}
        onPress={() => router.push(`/u/${member.handle}`)}
        style={{ flex: 1, minHeight: 44, justifyContent: "center" }}
      >
        <Text style={s.text}>
          {member.displayName} <Text style={s.small}>@{member.handle}</Text>
        </Text>
        {(note ?? member.bio) ? (
          <Text numberOfLines={2} style={s.small}>
            {note ?? member.bio}
          </Text>
        ) : null}
      </Pressable>
      {followed !== undefined && member.id !== user.id && (
        <Follow path={`/members/${member.handle}/follow`} name={member.displayName} followed={followed} />
      )}
    </View>
  );
}

/** Follow a member, an artist or a tag, or stop. */
export function Follow({ path, name, followed, onChange }: { path: string; name: string; followed: boolean; onChange?(on: boolean): void }) {
  const act = useAct();
  const [on, setOn] = useState(followed);
  useEffect(() => setOn(followed), [followed]);
  async function press() {
    setOn(!on);
    const result = await act<{ on: boolean }>(on ? "DELETE" : "PUT", path);
    const now = result ? result.answer.on : on;
    setOn(now);
    if (result) onChange?.(now);
  }
  return <Button primary={!on} title={on ? "Following" : "Follow"} label={on ? `Stop following ${name}` : `Follow ${name}`} onPress={() => void press()} />;
}

export function ListRow({ list, note }: { list: ListCard; note?: string }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/u/${list.handle}/list/${list.slug}`)}
      style={[rule, { paddingVertical: 10, minHeight: 52 }]}
    >
      <Text style={s.work}>{list.title}</Text>
      <Text style={s.small}>{[pluralize(list.works, "work"), `@${list.handle}`, note].filter(Boolean).join(" · ")}</Text>
    </Pressable>
  );
}

/** How ratings are spread, half a star to five. */
export function Spread({ buckets }: { buckets: number[] }) {
  const most = Math.max(1, ...buckets);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={buckets
        .map((count, index) => (count ? `${(index + 1) / 2} stars: ${count}` : ""))
        .filter(Boolean)
        .join(", ")}
      style={{ gap: 4 }}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 3, height: 56 }}>
        {buckets.map((count, index) => (
          <View key={index} style={{ flex: 1, height: Math.max(2, (count / most) * 56), backgroundColor: count ? color.gilt : color.line }} />
        ))}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={s.caption}>½</Text>
        <Text style={s.caption}>5</Text>
      </View>
    </View>
  );
}

/** Sightings that go on as the member scrolls. */
export function PostList(props: {
  posts: Post[];
  page: Asked;
  onMore(): void;
  header?: ReactNode;
  empty: ReactNode;
  showMember?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <FlatList
      data={props.posts}
      keyExtractor={(post) => String(post.id)}
      contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 24 }}
      refreshControl={<RefreshControl refreshing={props.page.busy && !!props.page.data} onRefresh={() => void props.page.reload()} tintColor={color.ink} />}
      ListHeaderComponent={
        <View style={{ gap: 12 }}>
          {props.header}
          <Stale page={props.page} />
        </View>
      }
      ListEmptyComponent={props.page.data ? <>{props.empty}</> : <Waiting page={props.page} inset={0} />}
      onEndReached={props.onMore}
      onEndReachedThreshold={0.6}
      renderItem={({ item }) => <PostRow post={item} showMember={props.showMember} />}
    />
  );
}
