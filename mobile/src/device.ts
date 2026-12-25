import { randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import { openDatabaseAsync } from "expo-sqlite";
import { openStore, type Db } from "./core/store";
import type { Api, Reply } from "./core/sync";

/** Where the web app is. Checked in app.config.ts when the app is built. */
export const SERVER = process.env.EXPO_PUBLIC_API_URL ?? (__DEV__ ? "http://localhost:3000" : "");

export const newKey = () => randomUUID();

export async function openDiary() {
  const sqlite = await openDatabaseAsync("verso.db");
  const db: Db = {
    exec: (sql) => sqlite.execAsync(sql),
    run: async (sql, params = []) => (await sqlite.runAsync(sql, params)).changes,
    all: (sql, params = []) => sqlite.getAllAsync(sql, params),
  };
  return openStore(db);
}

// ----------------------------------------------------------------- session --

const TOKEN = "verso.token";
export const readToken = () => SecureStore.getItemAsync(TOKEN);
export const keepToken = (token: string | null) =>
  token ? SecureStore.setItemAsync(TOKEN, token) : SecureStore.deleteItemAsync(TOKEN);

export type User = { id: number; handle: string; displayName: string };

const authorised = (token: string) => ({ authorization: `Bearer ${token}` });

/** A page that is not JSON comes back as null: the callers do not take that for Verso. */
async function request(method: string, path: string, token: string | null, json?: unknown): Promise<Reply> {
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), 20_000);
  try {
    const response = await fetch(`${SERVER}/api/v1${path}`, {
      method,
      signal: giveUp.signal,
      credentials: "omit",
      headers: { ...(token && authorised(token)), ...(json !== undefined && { "content-type": "application/json" }) },
      body: json === undefined ? undefined : JSON.stringify(json),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  } finally {
    clearTimeout(timer);
  }
}

export function apiFor(token: string): Api {
  return {
    send: (method, path, json) => request(method, path, token, json),
    async sendPhoto(path, file) {
      const giveUp = new AbortController();
      const timer = setTimeout(() => giveUp.abort(), 120_000);
      try {
        const { status, body } = await photo(file).upload(`${SERVER}/api/v1${path}`, {
          httpMethod: "PUT",
          headers: authorised(token),
          mimeType: "image/jpeg",
          sessionType: "foreground",
          signal: giveUp.signal,
        });
        return { status, body: parse(body) };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function signIn(
  identifier: string,
  password: string,
): Promise<{ token: string; user: User } | { error: string }> {
  try {
    const { status, body } = await request("POST", "/session", null, { identifier, password });
    const answer = body as { token?: string; user?: User; error?: string } | null;
    if (status === 200 && answer?.token && answer.user) return { token: answer.token, user: answer.user };
    if (answer?.error) return { error: answer.error };
  } catch {
    // no answer: said below
  }
  return { error: "Verso cannot be reached. Signing in needs signal; after that, logging does not." };
}

/** Best effort: with no signal the server's session runs out by itself. */
export const endSession = (token: string) => request("DELETE", "/session", token).catch(() => undefined);

// ------------------------------------------------------------------ photos --

const folder = new Directory(Paths.document, "photos");
const photo = (name: string) => new File(folder, name);

/** Copies a picture the system may delete at any time into the app's own folder. */
export async function keepPhoto(uri: string): Promise<string> {
  folder.create({ intermediates: true, idempotent: true });
  const name = `${newKey()}.jpg`;
  await new File(uri).copy(photo(name));
  return name;
}

export function removePhoto(name: string) {
  try {
    photo(name).delete();
  } catch {
    // already gone
  }
}

/** This phone's own copy first, because it needs no signal. */
export function photoSource(entry: { photo_file: string | null; server_photo: string | null }, token: string | null) {
  if (entry.photo_file && photo(entry.photo_file).exists) return { uri: photo(entry.photo_file).uri };
  if (entry.server_photo && token) return { uri: SERVER + entry.server_photo, headers: authorised(token) };
  return null;
}
