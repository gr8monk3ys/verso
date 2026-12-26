import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Store } from "./core/store";
import { keepToken, type User } from "./device";

/** Who is using the app is kept with the diary, so opening it never needs the server. */
export type Session = { user: User | null; token: string | null };

type Enter = (token: string, user: User) => Promise<void>;
const Context = createContext<Enter | null>(null);
/** Start using the app as somebody, once the server has said who. */
export const useEnter = () => useContext(Context)!;

export function SessionProvider(props: { store: Store; onSession(session: Session): void; children: ReactNode }) {
  const { store, onSession } = props;
  const enter = useMemo<Enter>(
    () => async (token, user) => {
      await keepToken(token);
      await store.set("user", user);
      onSession({ token, user });
    },
    // The first `onSession` sets state and nothing else, so it stays good.
    [store],
  );
  return <Context.Provider value={enter}>{props.children}</Context.Provider>;
}
