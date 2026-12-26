import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import type { Entry, Store } from "./core/store";
import { waiting } from "./core/store";
import { call } from "./core/online";
import { keepForLater, keepVenue, SignedOut, sync, type Method, type Outcome } from "./core/sync";
import { finishInterruptedPhoto } from "./photo";
import { apiFor, endSession, keepToken, readToken, removePhoto, type User } from "./device";

type Verso = {
  store: Store;
  user: User;
  /** Null while the session has ended: the diary stays open and nothing is sent. */
  token: string | null;
  entries: Entry[];
  /** How the last sync ended; null while none has. */
  outcome: Outcome | null;
  syncing: boolean;
  waitingCount: number;
  venueId: number | null;
  /** Goes up when the kept museums or works change. */
  listsVersion: number;
  chooseVenue(id: number): Promise<void>;
  /** Write to the phone first, show it, then send it. */
  write(change: (store: Store) => Promise<unknown>, options?: { send?: boolean }): Promise<void>;
  syncNow(): Promise<void>;
  signOut(): Promise<void>;
  /** The account is deleted: its diary leaves this phone too. */
  forgetMe(): Promise<void>;
  askToSignIn(): void;
  /** Ask Verso something that needs signal. Rejects with what core/online.ts knows how to say. */
  call<T>(method: Method, path: string, json?: unknown): Promise<T>;
  /** What the online screens last showed, by path, so going back is instant and works with no signal. */
  pages: Map<string, unknown>;
  /** Throw those away, after something that changes who may be seen. */
  forgetPages(but?: string): void;
  pagesVersion: number;
  unread: number;
  setUnread(count: number): void;
};

const Context = createContext<Verso | null>(null);
export const useVerso = () => useContext(Context)!;

export function VersoProvider(props: {
  store: Store;
  user: User;
  token: string | null;
  onSignedOut(): void;
  onSignIn(): void;
  children: ReactNode;
}) {
  const { store, user, token, onSignedOut, onSignIn } = props;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [venueId, setVenueId] = useState<number | null>(null);
  const [listsVersion, setListsVersion] = useState(0);
  const [unread, setUnread] = useState(0);
  const [pagesVersion, setPagesVersion] = useState(0);
  const pages = useRef(new Map<string, unknown>()).current;
  const running = useRef<Promise<void> | null>(null);
  const again = useRef<"no" | "send" | "pull">("no");
  const alive = useRef(true);

  const show = useCallback(async () => {
    const diary = await store.diary(user.id);
    if (alive.current) setEntries(diary);
  }, [store, user.id]);

  /** One at a time. A request made while one runs is served by a further round, never by a second one beside it. */
  const run = useCallback(
    (pull: boolean): Promise<void> => {
      if (!token) return Promise.resolve();
      if (running.current) {
        if (again.current !== "pull") again.current = pull ? "pull" : "send";
        return running.current;
      }
      const work = async () => {
        setSyncing(true);
        let next: "no" | "send" | "pull" = pull ? "pull" : "send";
        while (next !== "no" && alive.current) {
          again.current = "no";
          const result = await sync(store, apiFor(token), user.id, { pull: next === "pull", removeFile: removePhoto });
          await show();
          if (alive.current) setOutcome(result);
          next = result === "done" || result === "later" ? again.current : "no";
        }
      };
      running.current = work()
        .catch((error) => console.warn("sync failed", error))
        .finally(() => {
          running.current = null;
          if (alive.current) setSyncing(false);
        });
      return running.current;
    },
    [store, token, user.id, show],
  );

  const refreshLists = useCallback(async () => {
    if (!token) return;
    try {
      const chosen = await store.setting<number>("venue");
      await keepForLater(store, apiFor(token), chosen);
      if (chosen == null) {
        // The largest one, as on the web, until they choose.
        const [first] = await store.venues();
        if (first) {
          await store.set("venue", first.id);
          setVenueId(first.id);
          await keepVenue(store, apiFor(token), first);
        }
      }
    } catch {
      // no signal: what is kept is the answer
    } finally {
      if (alive.current) setListsVersion((n) => n + 1);
    }
  }, [store, token]);

  useEffect(() => {
    alive.current = true;
    void store.setting<number>("venue").then(setVenueId);
    void show();
    finishInterruptedPhoto(store)
      .then((found) => (found ? show() : undefined))
      .catch((error: unknown) => console.warn("interrupted photo not found", error));
    const open = () => {
      void run(true);
      void refreshLists();
    };
    open();
    const subscription = AppState.addEventListener("change", (state) => state === "active" && open());
    return () => {
      alive.current = false;
      subscription.remove();
    };
  }, [store, show, run, refreshLists]);

  const callVerso = useCallback(
    async function <T>(method: Method, path: string, json?: unknown): Promise<T> {
      try {
        if (!token) throw new SignedOut("not signed in");
        return await call<T>(apiFor(token), method, path, json);
      } catch (error) {
        if (error instanceof SignedOut && alive.current) setOutcome("signed-out");
        throw error;
      }
    },
    [token],
  );
  const forgetPages = useCallback((but?: string) => {
    for (const path of pages.keys()) if (path !== but) pages.delete(path);
    setPagesVersion((n) => n + 1);
  }, [pages]);

  const waitingCount = useMemo(() => entries.filter(waiting).length, [entries]);
  useEffect(() => {
    if (!waitingCount || !token || outcome === "signed-out") return;
    const timer = setInterval(() => AppState.currentState === "active" && void run(false), 15_000);
    return () => clearInterval(timer);
  }, [waitingCount, token, outcome, run]);

  const value: Verso = {
    store,
    user,
    token: outcome === "signed-out" ? null : token,
    entries,
    outcome,
    syncing,
    waitingCount,
    venueId,
    listsVersion,
    async chooseVenue(id) {
      await store.set("venue", id);
      setVenueId(id);
      const venue = (await store.venues()).find((item) => item.id === id);
      if (!venue || !token) return;
      await keepVenue(store, apiFor(token), venue).catch(() => undefined);
      if (alive.current) setListsVersion((n) => n + 1);
    },
    async write(change, { send = true } = {}) {
      await change(store);
      await show();
      if (send) void run(false);
    },
    async syncNow() {
      await Promise.all([run(true), refreshLists()]);
    },
    async signOut() {
      await store.set("user", null);
      const old = await readToken();
      await keepToken(null);
      if (old) void endSession(old);
      onSignedOut();
    },
    async forgetMe() {
      for (const file of await store.forgetMember(user.id)) removePhoto(file);
      await store.set("user", null);
      await keepToken(null);
      onSignedOut();
    },
    askToSignIn: onSignIn,
    call: callVerso,
    pages,
    forgetPages,
    pagesVersion,
    unread,
    setUnread,
  };
  return <Context.Provider value={value}>{props.children}</Context.Provider>;
}
