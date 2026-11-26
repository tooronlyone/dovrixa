import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import BoardShell from "./BoardShell";

export const dynamic = "force-dynamic";

export default async function ChatPage() {
  const currentUser = await getCurrentUser();
  if (!currentUser) redirect("/login");
  return <BoardShell initialUser={currentUser} />;
}
