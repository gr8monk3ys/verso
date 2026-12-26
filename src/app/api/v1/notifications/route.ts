import { markNotificationsRead, notificationsFor } from "@/lib/domain/social";
import { forMember } from "@/lib/phone-route";

/** The member's alerts, newest first. `path` is a path on the web, and the app has the same ones. */
export const GET = forMember(async ({ user }) => ({
  alerts: (await notificationsFor(user.id, 50)).map((alert) => ({
    id: alert.id,
    body: alert.body,
    path: alert.href,
    createdAt: alert.created_at,
    read: alert.read_at != null,
  })),
}));

/** Marks everything read. */
export const POST = forMember(({ user }) => markNotificationsRead(user.id));
