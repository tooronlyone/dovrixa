import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isMasterAdminAuthenticated } from "@/lib/admin-auth";
import AdminDashboard from "./AdminDashboard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Master Administration",
  robots: { index: false, follow: false },
};

export default async function AdminPage() {
  const isAuthed = await isMasterAdminAuthenticated();

  if (!isAuthed) {
    redirect("/admin/login");
  }

  return <AdminDashboard />;
}
