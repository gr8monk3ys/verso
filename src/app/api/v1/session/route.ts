import { NextResponse } from "next/server";
import { currentUser, endPresentedSession, signIn } from "@/lib/auth/session";
import { get } from "@/lib/db";
import { userJson } from "@/lib/domain/phone-api";
import type { User } from "@/lib/auth/session";

/** Sign a phone in. The token is a session like the browser's, so everything that ends one ends the other. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { identifier?: unknown; password?: unknown } | null;
  if (typeof body?.identifier !== "string" || typeof body.password !== "string") {
    return NextResponse.json({ error: "Enter your handle and password." }, { status: 400 });
  }
  const result = await signIn(body.identifier, body.password);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.retryAfterMs ? 429 : 401 });
  }
  const user = await get<User>("SELECT id, handle, display_name FROM users WHERE id = ?", result.userId);
  return NextResponse.json(
    { token: result.sessionId, user: userJson(user!) },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  return NextResponse.json({ user: userJson(user) });
}

export async function DELETE() {
  await endPresentedSession();
  return new Response(null, { status: 204 });
}
