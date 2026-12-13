import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import VerifyOtpClient from "./VerifyOtpClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Verify Your Email",
  description: "Enter the 6-digit verification code sent to your email address to continue.",
  alternates: { canonical: "/verify-otp" },
};

export default async function VerifyOtpPage() {
  if (await getCurrentUser()) redirect("/chat");
  return <VerifyOtpClient />;
}
