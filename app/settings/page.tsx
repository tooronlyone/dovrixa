import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import SettingsShell from "./SettingsShell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Settings & Billing",
  robots: { index: false, follow: false },
};

export default async function SettingsPage() {
  const currentUser = await getCurrentUser();
  if (!currentUser) redirect("/login");
  return <SettingsShell initialUser={currentUser} />;
}
