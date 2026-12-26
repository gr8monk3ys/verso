import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import { useIsFocused } from "expo-router";
import { inWords, joined, type Post } from "./core/online";
import { useVerso } from "./verso";

/**
 * One page of /api/v1. What it last showed appears at once, also with no
 * signal, and is asked for again each time the screen comes to the front.
 */
export function usePage<T>(path: string | null) {
  const { call, pages, pagesVersion } = useVerso();
  const [, redraw] = useState(0);
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  // Which path the newest request was for, so a slow answer to an older one is dropped.
  const asked = useRef(0);

  const change = useCallback(
    (next: (now: T) => T) => {
      if (path == null || !pages.has(path)) return;
      pages.set(path, next(pages.get(path) as T));
      redraw((n) => n + 1);
    },
    [pages, path],
  );

  const reload = useCallback(async () => {
    if (path == null) return;
    const mine = ++asked.current;
    setState({ busy: true, error: null });
    try {
      const answer = await call<T>("GET", path);
      pages.set(path, answer);
      if (mine === asked.current) setState({ busy: false, error: null });
    } catch (error) {
      if (mine === asked.current) setState({ busy: false, error: inWords(error) });
    }
  }, [call, pages, path]);

  // Not useFocusEffect: it misses the first focus of a tab that opens right after signing in.
  const focused = useIsFocused();
  // `pagesVersion` goes up when what is kept was thrown away.
  useEffect(() => {
    if (focused) void reload();
  }, [focused, reload, pagesVersion]);

  return { data: path == null ? undefined : (pages.get(path) as T | undefined), ...state, reload, change };
}

/** A list of Sightings that goes on: `first` is what its page opened with, the rest comes as the member scrolls. */
export function useMore(first: Post[] | undefined, path: string, size = 30) {
  const { call } = useVerso();
  const [more, setMore] = useState<Post[]>([]);
  const [ended, setEnded] = useState(false);
  const running = useRef(false);

  // Another list, or another filter on it.
  useEffect(() => {
    setMore([]);
    setEnded(false);
  }, [path]);

  const posts = joined(first ?? [], more);
  const load = useCallback(async () => {
    if (running.current || ended || (first?.length ?? 0) < size) return;
    running.current = true;
    try {
      const { posts: next } = await call<{ posts: Post[] }>("GET", `${path}${path.includes("?") ? "&" : "?"}offset=${posts.length}`);
      setMore((now) => joined(now, next));
      if (next.length < size) setEnded(true);
    } catch {
      // scrolling again asks again
    } finally {
      running.current = false;
    }
  }, [call, ended, first?.length, path, posts.length, size]);

  return { posts, load };
}

/** Do something that needs signal. When it cannot be done, says why and resolves false. */
export function useAct() {
  const { call } = useVerso();
  return useCallback(
    async <T,>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, json?: unknown): Promise<{ answer: T } | false> => {
      try {
        return { answer: await call<T>(method, path, json) };
      } catch (error) {
        Alert.alert("That did not work", inWords(error));
        return false;
      }
    },
    [call],
  );
}
