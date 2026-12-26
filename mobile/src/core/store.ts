/**
 * The diary as this phone holds it.
 *
 * A Sighting is written here before the app says "Logged", and sent afterwards
 * (sync.ts). Each editable field is kept four times: what the member sees, what
 * the server last had (`base_`), what was last sent (`sent_`) and what the
 * server has now (`web_`). Whether something waits, and whether web and phone
 * disagree, is read off those and never stored, so no crash can leave a flag
 * that is wrong. Every write is one statement, so the screen and a sync running
 * underneath it cannot overwrite each other.
 */

export type Value = string | number | null;

/** The part of SQLite this needs: expo-sqlite in the app, node:sqlite in the tests. */
export interface Db {
  exec(sql: string): Promise<void>;
  /** Resolves with the number of rows changed. */
  run(sql: string, params?: Value[]): Promise<number>;
  all<T>(sql: string, params?: Value[]): Promise<T[]>;
}

export type Work = {
  id: number;
  title: string;
  artist: string;
  date: string;
  gallery: string | null;
  haystack: string;
};

export type Venue = { id: number; slug: string; name: string; city: string; country: string; works: number };

export type Entry = {
  key: string;
  user_id: number;
  server_id: number | null;
  /** 1 once an upload was started: from then on the server may have it. */
  tried: 0 | 1;
  work_id: number | null;
  title: string;
  artist: string;
  work_date: string;
  image: string | null;
  venue_id: number | null;
  venue_name: string | null;
  seen_on: string | null;
  date_precision: string;
  created_at: string;
  rating: number | null;
  base_rating: number | null;
  sent_rating: number | null;
  web_rating: number | null;
  review: string | null;
  base_review: string | null;
  sent_review: string | null;
  web_review: string | null;
  /** File name of a photo taken on this phone; the app's folder moves on an update, so never a path. */
  photo_file: string | null;
  photo_state: "waiting" | "sent" | null;
  photo_problem: string | null;
  server_photo: string | null;
  /** Why the server will not take this as it stands. */
  problem: string | null;
};

/** A Sighting as /api/v1 gives it. */
export type ServerSighting = {
  id: number;
  clientUuid: string | null;
  work: { id: number; title: string; artist: string; date: string; image: string | null };
  venue: { id: number; name: string } | null;
  seenOn: string | null;
  datePrecision: string;
  rating: number | null;
  review: string | null;
  photo: string | null;
  createdAt: string;
};

export type Field = "rating" | "review";
export const FIELDS: Field[] = ["rating", "review"];

const SCHEMA = `
  CREATE TABLE entries (
    key TEXT PRIMARY KEY, user_id INTEGER NOT NULL, server_id INTEGER, tried INTEGER NOT NULL DEFAULT 0,
    work_id INTEGER, title TEXT NOT NULL, artist TEXT NOT NULL DEFAULT '', work_date TEXT NOT NULL DEFAULT '', image TEXT,
    venue_id INTEGER, venue_name TEXT, seen_on TEXT, date_precision TEXT NOT NULL DEFAULT 'day', created_at TEXT NOT NULL,
    rating INTEGER, base_rating INTEGER, sent_rating INTEGER, web_rating INTEGER,
    review TEXT, base_review TEXT, sent_review TEXT, web_review TEXT,
    photo_file TEXT, photo_state TEXT, photo_problem TEXT, server_photo TEXT, problem TEXT
  );
  CREATE UNIQUE INDEX entries_server ON entries(user_id, server_id) WHERE server_id IS NOT NULL;
  CREATE TABLE venues (
    id INTEGER PRIMARY KEY, slug TEXT NOT NULL, name TEXT NOT NULL, city TEXT NOT NULL, country TEXT NOT NULL,
    works INTEGER NOT NULL, kept TEXT
  );
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  PRAGMA user_version = 1;
`;

export async function openStore(db: Db): Promise<Store> {
  await db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
  const [row] = await db.all<{ user_version: number }>("PRAGMA user_version");
  if (!row?.user_version) await db.exec(`BEGIN; ${SCHEMA} COMMIT;`);
  return new Store(db);
}

/** Changed here, or sent and never answered: either way the server's word on it is still to come. */
const changedSql = (f: Field) => `(${f} IS NOT base_${f} OR sent_${f} IS NOT base_${f})`;
/** Both changed, to different things: the member has to choose. */
const clashSql = (f: Field) =>
  `(${changedSql(f)} AND web_${f} IS NOT base_${f} AND web_${f} IS NOT ${f} AND web_${f} IS NOT sent_${f})`;
const ANY_CHANGE = `(${FIELDS.map(changedSql).join(" OR ")})`;
const TO_UPLOAD = "(server_id IS NULL AND problem IS NULL)";
const TO_EDIT = `(server_id IS NOT NULL AND problem IS NULL AND (${FIELDS.map((f) => `(${changedSql(f)} AND NOT ${clashSql(f)})`).join(" OR ")}))`;
const PHOTO_WAITS = "(photo_state = 'waiting' AND photo_problem IS NULL AND problem IS NULL)";
const WAITING = `(${TO_UPLOAD} OR ${TO_EDIT} OR ${PHOTO_WAITS})`;

export const changed = (entry: Entry, field: Field) =>
  entry[field] !== entry[`base_${field}`] || entry[`sent_${field}`] !== entry[`base_${field}`];
export const clashes = (entry: Entry) =>
  FIELDS.filter(
    (field) =>
      changed(entry, field) &&
      ![entry[`base_${field}`], entry[field], entry[`sent_${field}`]].includes(entry[`web_${field}`]),
  );
export const waiting = (entry: Entry) =>
  entry.problem == null &&
  (entry.server_id == null ||
    (entry.photo_state === "waiting" && entry.photo_problem == null) ||
    FIELDS.some((field) => changed(entry, field) && !clashes(entry).includes(field)));

const tidy = (text: string | null) => text?.trim() || null;
const stamp = (now: Date) => now.toISOString().slice(0, 19).replace("T", " ");

/** The day it is where the phone is, which is the day on the ticket. */
export function localDay(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export class Store {
  private db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  // ------------------------------------------------------------- logging --

  /** Resolves once the Sighting is on disk. `work` without an id is one typed off the label. */
  async log(input: {
    key: string;
    userId: number;
    work: { id?: number; title: string; artist: string; date?: string };
    venue: { id: number; name: string } | null;
    now?: Date;
  }): Promise<void> {
    const now = input.now ?? new Date();
    await this.db.run(
      `INSERT INTO entries (key, user_id, work_id, title, artist, work_date, venue_id, venue_name, seen_on, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        input.key,
        input.userId,
        input.work.id ?? null,
        input.work.title,
        input.work.artist,
        input.work.date ?? "",
        input.venue?.id ?? null,
        input.venue?.name ?? null,
        localDay(now),
        stamp(now),
      ],
    );
  }

  async rate(key: string, rating: number | null) {
    await this.db.run("UPDATE entries SET rating = ? WHERE key = ?", [rating, key]);
  }

  async review(key: string, review: string | null) {
    await this.db.run("UPDATE entries SET review = ? WHERE key = ?", [tidy(review), key]);
  }

  /** The file is already in the app's folder when this is called. */
  async addPhoto(key: string, file: string) {
    await this.db.run(
      "UPDATE entries SET photo_file = ?, photo_state = 'waiting', photo_problem = NULL WHERE key = ? AND photo_state IS NOT 'sent'",
      [file, key],
    );
  }

  // ------------------------------------------------------------- reading --

  async diary(userId: number): Promise<Entry[]> {
    return this.db.all<Entry>(
      `SELECT * FROM entries WHERE user_id = ?
        ORDER BY COALESCE(seen_on, substr(created_at, 1, 10)) DESC, created_at DESC, server_id DESC`,
      [userId],
    );
  }

  async entry(key: string): Promise<Entry | undefined> {
    return (await this.db.all<Entry>("SELECT * FROM entries WHERE key = ?", [key]))[0];
  }

  /** What will go by itself once there is signal. */
  async waitingCount(userId: number): Promise<number> {
    const [row] = await this.db.all<{ n: number }>(`SELECT COUNT(*) AS n FROM entries WHERE user_id = ? AND ${WAITING}`, [userId]);
    return row!.n;
  }

  /** Everything only this phone has, including what needs the member to decide. */
  async unsyncedCount(userId: number): Promise<number> {
    const [row] = await this.db.all<{ n: number }>(
      `SELECT COUNT(*) AS n FROM entries
        WHERE user_id = ? AND (server_id IS NULL OR problem IS NOT NULL OR ${ANY_CHANGE} OR photo_state = 'waiting')`,
      [userId],
    );
    return row!.n;
  }

  // ------------------------------------------------------------- settling --

  /** Both sides changed `field`: keep this phone's, or the web's. */
  async settle(key: string, field: Field, keep: "phone" | "web") {
    await this.db.run(
      `UPDATE entries SET base_${field} = web_${field}, sent_${field} = web_${field}
        ${keep === "web" ? `, ${field} = web_${field}` : ""} WHERE key = ?`,
      [key],
    );
  }

  /** Let a refused Sighting or photo go again. A refused upload was never stored, so it may be changed first. */
  async tryAgain(key: string) {
    await this.db.run(
      "UPDATE entries SET problem = NULL, photo_problem = NULL, tried = CASE WHEN server_id IS NULL THEN 0 ELSE tried END WHERE key = ?",
      [key],
    );
  }

  /** Only for one the server will not take: everything else is still on its way. Returns its photo's file. */
  async removeRefused(key: string): Promise<string | null> {
    const entry = await this.entry(key);
    const gone = await this.db.run("DELETE FROM entries WHERE key = ? AND problem IS NOT NULL", [key]);
    return gone ? (entry?.photo_file ?? null) : null;
  }

  // ------------------------------------------------------------ for sync --

  toUpload = (userId: number) => this.list(userId, TO_UPLOAD);
  toEdit = (userId: number) => this.list(userId, TO_EDIT);
  photosToSend = (userId: number) => this.list(userId, `(server_id IS NOT NULL AND ${PHOTO_WAITS})`);

  private list(userId: number, where: string) {
    return this.db.all<Entry>(`SELECT * FROM entries WHERE user_id = ? AND ${where} ORDER BY created_at, rowid`, [userId]);
  }

  /**
   * Fix what the upload says, at its first attempt. The server may have it from
   * now on whatever the reply, so a change after this goes as an edit.
   */
  async freeze(key: string): Promise<Entry> {
    await this.db.run(
      `UPDATE entries SET tried = 1, ${FIELDS.map((f) => `base_${f} = ${f}, sent_${f} = ${f}, web_${f} = ${f}`).join(", ")}
        WHERE key = ? AND tried = 0`,
      [key],
    );
    return (await this.entry(key))!;
  }

  /**
   * Fix what the next edit says, so its lost reply is not mistaken for somebody
   * else's change. One already sent and not answered is sent again as it was;
   * what the member changed since goes after it.
   */
  async sending(key: string): Promise<Entry> {
    await this.db.run(
      `UPDATE entries SET ${FIELDS.map((f) => `sent_${f} = CASE WHEN sent_${f} IS base_${f} AND NOT ${clashSql(f)} THEN ${f} ELSE sent_${f} END`).join(", ")}
        WHERE key = ?`,
      [key],
    );
    return (await this.entry(key))!;
  }

  async refuse(key: string, problem: string) {
    await this.db.run("UPDATE entries SET problem = ? WHERE key = ?", [problem, key]);
  }

  async refusePhoto(key: string, problem: string) {
    await this.db.run("UPDATE entries SET photo_problem = ? WHERE key = ?", [problem, key]);
  }

  async photoSent(key: string) {
    await this.db.run("UPDATE entries SET photo_state = 'sent' WHERE key = ?", [key]);
  }

  /** Take in what the server has. A field the member changed here stays as they left it. */
  async absorb(userId: number, server: ServerSighting, key?: string) {
    // One this phone uploaded is found by its Client UUID, also when the reply that carried its id was lost.
    const [known] = await this.db.all<{ key: string }>(
      "SELECT key FROM entries WHERE user_id = ? AND (key = ? OR server_id = ? OR key = ?) LIMIT 1",
      [userId, key ?? null, server.id, server.clientUuid],
    );
    const shown: [string, Value][] = [
      ["server_id", server.id],
      ["tried", 1],
      ["work_id", server.work.id],
      ["title", server.work.title],
      ["artist", server.work.artist],
      ["work_date", server.work.date ?? ""],
      ["image", server.work.image],
      ["venue_id", server.venue?.id ?? null],
      ["venue_name", server.venue?.name ?? null],
      ["seen_on", server.seenOn],
      ["date_precision", server.datePrecision],
      ["server_photo", server.photo],
    ];
    if (!known) {
      const row: [string, Value][] = [
        ["key", `web-${userId}-${server.id}`],
        ["user_id", userId],
        ["created_at", server.createdAt],
        ...shown,
        ...FIELDS.flatMap((f) => ["", "base_", "sent_", "web_"].map((p): [string, Value] => [p + f, server[f]])),
      ];
      await this.db.run(
        `INSERT INTO entries (${row.map(([name]) => name).join(", ")}) VALUES (${row.map(() => "?").join(", ")})`,
        row.map(([, value]) => value),
      );
      return;
    }
    const params: Value[] = shown.map(([, value]) => value);
    const merged = FIELDS.map((f) => {
      const now = server[f];
      // Nothing changed here, or what the server has is where we started, what we sent or what we have.
      const ours = `(NOT ${changedSql(f)} OR ? IS ${f} OR ? IS base_${f} OR ? IS sent_${f})`;
      params.push(now, now, now, now, now, now, now, now, now, now);
      return `${f} = CASE WHEN NOT ${changedSql(f)} THEN ? ELSE ${f} END,
              base_${f} = CASE WHEN ${ours} THEN ? ELSE base_${f} END,
              sent_${f} = CASE WHEN ${ours} THEN ? ELSE sent_${f} END,
              web_${f} = ?`;
    });
    await this.db.run(
      `UPDATE entries SET ${shown.map(([name]) => `${name} = ?`).join(", ")}, ${merged.join(", ")} WHERE key = ?`,
      [...params, known.key],
    );
  }

  /** After reading the whole diary: drop what is gone from the web and unchanged here. Returns their photo files. */
  async dropMissing(userId: number, serverIds: Set<number>): Promise<string[]> {
    const settled = `server_id IS NOT NULL AND problem IS NULL AND NOT ${ANY_CHANGE} AND photo_state IS NOT 'waiting'`;
    const files: string[] = [];
    for (const entry of await this.list(userId, `(${settled})`)) {
      if (serverIds.has(entry.server_id!)) continue;
      const gone = await this.db.run(`DELETE FROM entries WHERE key = ? AND ${settled}`, [entry.key]);
      if (gone && entry.photo_file) files.push(entry.photo_file);
    }
    return files;
  }

  /** The account is gone, and what it kept here goes with it. Returns its photo files. */
  async forgetMember(userId: number): Promise<string[]> {
    const files = await this.db.all<{ photo_file: string }>(
      "SELECT photo_file FROM entries WHERE user_id = ? AND photo_file IS NOT NULL",
      [userId],
    );
    await this.db.run("DELETE FROM entries WHERE user_id = ?", [userId]);
    return files.map((row) => row.photo_file);
  }

  // ------------------------------------------------ venues and settings --

  async keepVenues(venues: Venue[]) {
    // One statement, so a list that is cut off half way never replaces a whole one.
    await this.db.run(
      `INSERT INTO venues (id, slug, name, city, country, works)
       SELECT value ->> 'id', value ->> 'slug', value ->> 'name', value ->> 'city', value ->> 'country', value ->> 'works'
         FROM json_each(?) WHERE true
       ON CONFLICT (id) DO UPDATE SET slug = excluded.slug, name = excluded.name, city = excluded.city,
                                      country = excluded.country, works = excluded.works`,
      [JSON.stringify(venues)],
    );
  }

  async venues(): Promise<(Venue & { isKept: 0 | 1 })[]> {
    return this.db.all(
      "SELECT id, slug, name, city, country, works, kept IS NOT NULL AS isKept FROM venues ORDER BY works DESC, name",
    );
  }

  async keepWorks(venueId: number, works: Work[]) {
    await this.db.run("UPDATE venues SET kept = ? WHERE id = ?", [JSON.stringify(works), venueId]);
  }

  async works(venueId: number): Promise<Work[]> {
    const [row] = await this.db.all<{ kept: string | null }>("SELECT kept FROM venues WHERE id = ?", [venueId]);
    return row?.kept ? (JSON.parse(row.kept) as Work[]) : [];
  }

  async setting<T>(key: string): Promise<T | null> {
    const [row] = await this.db.all<{ value: string }>("SELECT value FROM settings WHERE key = ?", [key]);
    return row ? (JSON.parse(row.value) as T) : null;
  }

  async set(key: string, value: unknown) {
    if (value == null) await this.db.run("DELETE FROM settings WHERE key = ?", [key]);
    else {
      await this.db.run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [
        key,
        JSON.stringify(value),
      ]);
    }
  }
}
