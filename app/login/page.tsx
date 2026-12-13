import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign In or Create Workspace",
  description:
    "Sign in or create your organization workspace on Dovrixa by D-HAG. Connect your team and custom AI leaders securely.",
  alternates: { canonical: "/login" },
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; reset?: string; email?: string; loggedOutAll?: string }>;
}) {
  if (await getCurrentUser()) redirect("/chat");
  const { error, reset, email, loggedOutAll } = await searchParams;
  const initialNotice =
    reset === "1"
      ? loggedOutAll === "1"
        ? "Password updated and signed out from all devices. Sign in with your new password."
        : "Password reset successful. Sign in with your new password."
      : "";
  return (
    <LoginForm
      initialError={typeof error === "string" ? error.slice(0, 240) : ""}
      initialNotice={initialNotice}
      initialEmail={typeof email === "string" ? email.slice(0, 180) : ""}
    />
  );
}
