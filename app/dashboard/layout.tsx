import type { ReactNode } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DASHBOARD_SESSION_COOKIE, validateDashboardSessionToken } from "@/lib/dashboard-session";
import { createServerClient } from "@/lib/supabase/server";
import { SessionBootstrap } from "./SessionBootstrap";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const token = cookieStore.get(DASHBOARD_SESSION_COOKIE)?.value;

  if (!token) {
    redirect("/auth/login");
  }

  const db = createServerClient();
  const session = await validateDashboardSessionToken(token, db);

  if (!session.valid) {
    redirect("/auth/login");
  }

  return <SessionBootstrap csrfToken={session.csrf_token} role={session.role}>{children}</SessionBootstrap>;
}
