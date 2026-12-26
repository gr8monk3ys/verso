import { DatabaseSync } from "node:sqlite";
import { openStore, type Db, type ServerSighting, type Value } from "../src/core/store.ts";
import type { Api, Reply } from "../src/core/sync.ts";

/** Real SQLite behind the same small interface the app uses. Open the same path again to restart the app. */
export function sqlite(path = ":memory:"): Db & { close(): void } {
  const db = new DatabaseSync(path);
  return {
    exec: async (sql) => db.exec(sql),
    run: async (sql, params: Value[] = []) => Number(db.prepare(sql).run(...params).changes),
    all: async <T>(sql: string, params: Value[] = []) => db.prepare(sql).all(...params).map((row) => ({ ...row })) as T[],
    close: () => db.close(),
  };
}

export const newStore = () => openStore(sqlite());

export const ME = 7;
export const MET = { id: 1, name: "The Met Fifth Avenue" };
export const work = (id: number, title = `Work ${id}`) => ({ id, title, artist: "Somebody", date: "1890" });

type Row = ServerSighting & { userId: number };

/** Stands in for /api/v1 with the rules its own tests hold it to, and goes wrong on demand. */
export class Server implements Api {
  rows: Row[] = [];
  asked: string[] = [];
  /** Runs before each request; return a reply, or throw, to answer in the server's place. */
  before: (method: string, path: string, json: any) => Reply | void | Promise<Reply | void> = () => undefined;
  /** Runs once the server has acted; throw to lose the reply. */
  after: (method: string, path: string) => void | Promise<void> = () => undefined;
  userId = ME;

  row(id: number) {
    return this.rows.find((row) => row.id === id)!;
  }

  add(fields: Partial<Row> = {}): Row {
    const id = this.rows.length + 101;
    const row: Row = {
      id, userId: this.userId, clientUuid: null, work: { ...work(id), image: null }, venue: MET, seenOn: "2026-12-01",
      datePrecision: "day", rating: null, review: null, photo: null, createdAt: "2026-12-01 10:00:00", ...fields,
    };
    this.rows.push(row);
    return row;
  }

  async send(method: string, path: string, json?: any): Promise<Reply> {
    this.asked.push(`${method} ${path.split("?")[0]}`);
    const instead = await this.before(method, path, json);
    if (instead) return instead;
    const reply = this.act(method, path, json);
    await this.after(method, path);
    return structuredClone(reply);
  }

  sendPhoto(path: string, file: string) {
    return this.send("PUT", path, file);
  }

  private act(method: string, path: string, json: any): Reply {
    const id = Number(/^\/sightings\/(\d+)/.exec(path)?.[1]);
    const row = this.rows.find((item) => item.id === id && item.userId === this.userId);
    if (method === "GET") {
      const params = new URL(path, "http://x").searchParams;
      const from = Number(params.get("offset"));
      const mine = this.rows.filter((item) => item.userId === this.userId);
      return { status: 200, body: { sightings: mine.slice(from, from + Number(params.get("limit"))) } };
    }
    if (method === "POST") {
      const known = this.rows.find((item) => item.clientUuid === json.clientUuid && item.userId === this.userId);
      if (known) return { status: 200, body: { sighting: known } };
      const { clientUuid, seenOn, rating, review } = json;
      const what = json.missing ? { ...work(900, json.missing.title), image: null } : { ...work(json.workId), image: null };
      return { status: 200, body: { sighting: this.add({ clientUuid, seenOn, rating, review, work: what }) } };
    }
    if (!row) return { status: 404, body: { error: "There is no such sighting." } };
    if (method === "PUT") {
      row.photo ??= `/api/media/${json}`;
      return { status: 200, body: { sighting: row } };
    }
    const fields = Object.keys(json.changes) as ("rating" | "review")[];
    const clashes = fields.filter((f) => json.base[f] !== row[f] && json.changes[f] !== row[f]);
    if (clashes.length) return { status: 409, body: { error: "Changed somewhere else too.", clashes, sighting: row } };
    Object.assign(row, json.changes);
    return { status: 200, body: { sighting: row } };
  }
}

export const lost = () => {
  throw new TypeError("Network request failed");
};
