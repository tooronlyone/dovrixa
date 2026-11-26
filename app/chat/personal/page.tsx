import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { users } from "@/lib/schema";
import { FOUNDER_EMAILS, isFounderUser } from "@/lib/founders";
import ChatShell from "../ChatShell";

export const dynamic = "force-dynamic";

export default async function PersonalChatPage() {
  const currentUser = await getCurrentUser();
  if (!currentUser) redirect("/login");
  const email = currentUser.email.toLowerCase();
  if (!isFounderUser(currentUser)) redirect("/chat");
  const partnerEmail = email === FOUNDER_EMAILS[0] ? FOUNDER_EMAILS[1] : FOUNDER_EMAILS[0];
  const partner = await getDb().select({
    id: users.id,
    displayName: users.displayName,
    email: users.email,
    avatarColor: users.avatarColor,
    avatarUrl: users.avatarUrl,
  }).from(users).where(and(eq(users.email, partnerEmail), eq(users.isActive, true))).limit(1);
  if (!partner[0]) return <main className="personal-chat-missing">Founder chat partner is unavailable.</main>;
  return <ChatShell currentUser={currentUser} partner={partner[0]} />;
}
