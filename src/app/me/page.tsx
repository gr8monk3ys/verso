import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";

export default async function MePage() {
  const user = await requireUser("/me");
  redirect(`/u/${user.handle}`);
}
