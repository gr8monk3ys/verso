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

type NewSession = { token: string; user: User } | { error: string };

async function enter(path: string, details: object, unreachable: string): Promise<NewSession> {
  try {
    const { status, body } = await request("POST", path, null, details);
    const answer = body as { token?: string; user?: User; error?: string } | null;
    if (status < 300 && answer?.token && answer.user) return { token: answer.token, user: answer.user };
    if (answer?.error) return { error: answer.error };
  } catch {
    // no answer: said below
  }
  return { error: unreachable };
}

export const signIn = (identifier: string, password: string) =>
  enter(
    "/session",
    { identifier, password },
    "Verso cannot be reached. Signing in needs signal; after that, logging does not.",
  );

export const signUp = (details: { handle: string; displayName: string; email: string; password: string }) =>
  enter(
    "/account",
    details,
    "Verso cannot be reached. Starting a diary needs signal; after that, logging does not.",
  );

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

/** A member's photo on the server, which it shows only to those who may see it. */
export const serverPhoto = (path: string, token: string | null) =>
  token ? { uri: SERVER + path, headers: authorised(token) } : null;

/** This phone's own copy first, because it needs no signal. */
export function photoSource(entry: { photo_file: string | null; server_photo: string | null }, token: string | null) {
  if (entry.photo_file && photo(entry.photo_file).exists) return { uri: photo(entry.photo_file).uri };
  return entry.server_photo ? serverPhoto(entry.server_photo, token) : null;
}
