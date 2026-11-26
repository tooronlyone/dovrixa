import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getCurrentUser()) redirect("/chat");
  const { error } = await searchParams;
  return <LoginForm initialError={typeof error === "string" ? error.slice(0, 240) : ""} />;
}
