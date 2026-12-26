import { NextResponse } from "next/server";
import { z } from "zod";
import { signUp, type User } from "@/lib/auth/session";
import { db, get } from "@/lib/db";
import { deleteAccount, updateProfile } from "@/lib/domain/account";
import { blockedByUser } from "@/lib/domain/moderation.mjs";
import { memberJson, phoneProfileSchema, phoneSignUpSchema, userJson } from "@/lib/domain/phone-api";
import { bodyOf, forMember, memberAt, Refusal, sayNo } from "@/lib/phone-route";

/** Start an account and sign this phone in, as POST /session does for one that exists. */
export async function POST(request: Request) {
  const input = phoneSignUpSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return sayNo(422, "Enter a handle and a password.");
  const result = await signUp(input.data, request.headers.get("x-forwarded-for"));
  if (!result.ok) return sayNo(result.retryAfterMs ? 429 : 422, result.error);
  const user = await get<User>("SELECT id, handle, display_name FROM users WHERE id = ?", result.userId);
  return NextResponse.json(
    { token: result.sessionId, user: userJson(user!) },
    { status: 201, headers: { "cache-control": "no-store" } },
  );
}

const settings = async (user: User) => {
  const me = await memberAt(user.handle);
  return {
    profile: {
      displayName: me.display_name,
      bio: me.bio,
      homeCity: me.home_city ?? "",
      isPrivate: Boolean(me.is_private),
    },
    blocked: (await blockedByUser(await db(), user.id)).map(memberJson),
  };
};

export const GET = forMember(({ user }) => settings(user));

export const PATCH = forMember(async ({ user, request }) => {
  await updateProfile(user.id, await bodyOf(request, phoneProfileSchema));
  return settings(user);
});

/** Deletes the account and everything in it, at once. Asks for the password, as the web does. */
export const DELETE = forMember(async ({ user, request }) => {
  const { password } = await bodyOf(request, z.object({ password: z.string().min(1, "Enter your password.").max(1000) }));
  const result = await deleteAccount(user.id, password);
  if (!result.ok) throw new Refusal(403, result.error);
});
