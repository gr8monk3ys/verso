import "server-only";
import { NextResponse } from "next/server";
import type { ZodType } from "zod";
import { currentUser, type User } from "@/lib/auth/session";
import { userByHandle } from "@/lib/domain/social";

/** Thrown inside a route to answer with a reason. */
export class Refusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const sayNo = (status: number, error: string) => NextResponse.json({ error }, { status });

/**
 * A route of /api/v1 for a signed-in member. What the handler returns is sent
 * as JSON, and nothing keeps a copy, because every answer is about one member;
 * returning nothing answers 204.
 */
export function forMember<Params = Record<string, never>>(
  handle: (context: { user: User; request: Request; params: Params }) => Promise<object | void>,
) {
  return async (request: Request, { params }: { params: Promise<Params> }): Promise<Response> => {
    const user = await currentUser();
    if (!user) return sayNo(401, "not signed in");
    try {
      const answer = await handle({ user, request, params: await params });
      return answer
        ? NextResponse.json(answer, { headers: { "cache-control": "no-store" } })
        : new Response(null, { status: 204 });
    } catch (error) {
      if (error instanceof Refusal) return sayNo(error.status, error.message);
      throw error;
    }
  };
}

/** The request's body, or a 422 that says what is wrong with it. */
export async function bodyOf<T>(request: Request, schema: ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw new Refusal(422, parsed.error.issues[0]?.message ?? "Those details didn't validate.");
  return parsed.data;
}

/** A row id out of the address. Anything else is a page that does not exist. */
export function idOf(value: string): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) throw new Refusal(404, "Not found.");
  return id;
}

export const PAGE = 30;

/** ?offset=, for a list that goes on. A page shorter than PAGE is the last. */
export function offsetOf(request: Request): number {
  const offset = Number(new URL(request.url).searchParams.get("offset") ?? 0);
  return Number.isSafeInteger(offset) && offset > 0 && offset < 1_000_000 ? offset : 0;
}

/** Answers 429 once the member has done this too often within the hour. */
export function within(limit: { ok: true } | { ok: false; error: string }) {
  if (!limit.ok) throw new Refusal(429, limit.error);
}

/** The member at a handle, or 404. */
export async function memberAt(handle: string) {
  const member = await userByHandle(handle);
  if (!member) throw new Refusal(404, "There is nobody by that handle.");
  return member;
}

/** The same, when what is asked for is part of a diary: 403 if that diary is private. */
export async function openMemberAt(handle: string, viewerId: number) {
  const member = await memberAt(handle);
  if (member.is_private && member.id !== viewerId) throw new Refusal(403, "This diary is private.");
  return member;
}
