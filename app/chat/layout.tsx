import { and, eq } from "drizzle-orm";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { TERMS_VERSION } from "@/lib/legal";
import { termsAcceptances } from "@/lib/schema";
import AccountNotices from "./AccountNotices";

export default async function ChatLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) return children; // each page redirects to the login page itself

  let needsTerms = false;
  try {
    const accepted = await getDb()
      .select({ id: termsAcceptances.id })
      .from(termsAcceptances)
      .where(and(eq(termsAcceptances.userId, user.id), eq(termsAcceptances.termsVersion, TERMS_VERSION)))
      .limit(1);
    needsTerms = !accepted[0];
  } catch (error) {
    console.error("[terms] could not check acceptance:", error instanceof Error ? error.message : error);
  }

  return (
    <>
      {children}
      <AccountNotices needsTerms={needsTerms} notice={user.adminNotice && !user.adminNoticeReadAt ? user.adminNotice : null} />
    </>
  );
}
