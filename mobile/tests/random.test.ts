import assert from "node:assert/strict";
import test from "node:test";
import { sync } from "../src/core/sync.ts";
import { lost, ME, MET, newStore, Server, work } from "./helpers.ts";

/** The same run every time for a seed, so a failure can be repeated. */
function random(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

test("whatever the signal does, every Sighting arrives once and as it was left", async () => {
  for (let seed = 1; seed <= 200; seed++) {
    const next = random(seed);
    const store = await newStore();
    const server = new Server();
    const left = new Map<string, number | null>();
    const act = async () => {
      const keys = [...left.keys()];
      if (!keys.length || next() < 0.4) {
        const key = `k${left.size}`;
        left.set(key, null);
        await store.log({ key, userId: ME, work: work(left.size), venue: MET });
      } else {
        const key = keys[Math.floor(next() * keys.length)]!;
        const rating = next() < 0.2 ? null : 1 + Math.floor(next() * 10);
        left.set(key, rating);
        await store.rate(key, rating);
      }
    };
    const badly = async () => {
      if (next() < 0.3) await act();
      if (next() < 0.35) lost();
    };
    server.before = badly;
    server.after = badly;
    for (let step = 0; step < 25; step++) {
      await act();
      if (next() < 0.6) await sync(store, server, ME, { pull: next() < 0.5 });
    }
    server.before = () => undefined;
    server.after = () => undefined;
    await sync(store, server, ME, { pull: true });

    const where = `seed ${seed}`;
    assert.equal(await store.unsyncedCount(ME), 0, where);
    assert.deepEqual(new Map(server.rows.map((row) => [row.clientUuid, row.rating])), left, where);
    assert.deepEqual(new Map((await store.diary(ME)).map((entry) => [entry.key, entry.rating])), left, where);
  }
});
