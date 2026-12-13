import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import ResetPasswordClient from "./ResetPasswordClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Set New Password",
  description: "Choose a new password for your Dovrixa account.",
  alternates: { canonical: "/reset-password" },
};

export default async function ResetPasswordPage() {
  if (await getCurrentUser()) redirect("/chat");
  return <ResetPasswordClient />;
}
