/** The parts of a phone that Node does not have. Everything else is the app's own code. */

jest.mock("expo-sqlite", () => ({
  openDatabaseAsync: async () => {
    const { DatabaseSync } = jest.requireActual<typeof import("node:sqlite")>("node:sqlite");
    const db = new DatabaseSync(":memory:");
    return {
      execAsync: async (sql: string) => db.exec(sql),
      runAsync: async (sql: string, params: never[]) => ({ changes: Number(db.prepare(sql).run(...params).changes) }),
      getAllAsync: async (sql: string, params: never[]) =>
        db
          .prepare(sql)
          .all(...params)
          .map((row) => ({ ...row })),
    };
  },
}));

jest.mock("expo-secure-store", () => {
  const kept = new Map<string, string>();
  return {
    getItemAsync: async (key: string) => kept.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void kept.set(key, value),
    deleteItemAsync: async (key: string) => void kept.delete(key),
  };
});

jest.mock("expo-crypto", () => ({
  randomUUID: () => jest.requireActual<typeof import("node:crypto")>("node:crypto").randomUUID(),
}));

jest.mock("expo-splash-screen", () => ({ preventAutoHideAsync: async () => true, hideAsync: async () => undefined }));
