import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Sidebar } from "@/app/components/Sidebar";
import { DASHBOARD_SESSION_COOKIE, validateDashboardSessionToken } from "@/lib/dashboard-session";
import { createServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Your account", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const token = (await cookies()).get(DASHBOARD_SESSION_COOKIE)?.value;
  if (!token) redirect("/auth/login");
  const db = createServerClient();
  const session = await validateDashboardSessionToken(token, db);
  if (!session.valid) redirect("/auth/login");
  const user = session.supabase_user_id ? await db.auth.admin.getUserById(session.supabase_user_id) : null;
  const email = user?.data.user?.email ?? null;
  return <div className="min-h-screen bg-[#111129] text-white"><Sidebar/><main id="aurel-workspace-content" tabIndex={-1} className="mx-auto max-w-5xl px-5 py-10 lg:ml-64"><p className="aurel-kicker text-[#d9ff43]">Workspace / identity</p><h1 className="aurel-title mt-4 text-5xl">Your account.</h1><p className="mt-4 max-w-2xl text-stone-400">The identity and access scope for this dashboard session.</p><div className="mt-10 grid gap-5 md:grid-cols-2"><section className="aurel-panel p-7"><p className="aurel-kicker text-[#d9ff43]">Signed-in identity</p><h2 className="mt-5 break-all text-xl font-bold">{email ?? (session.supabase_user_id ? "Verified user" : "API key session")}</h2><p className="mt-3 text-sm text-stone-400">{session.supabase_user_id ? "Supabase user account" : "This dashboard session was created with an API key. Sign in with an invited email to manage a personal identity."}</p><p className="mt-6 break-all font-mono text-xs text-stone-500">{session.supabase_user_id ?? session.api_key_id}</p></section><section className="aurel-panel p-7"><p className="aurel-kicker text-[#d9ff43]">Access scope</p><dl className="mt-5 space-y-4 text-sm"><div><dt className="text-stone-500">Role</dt><dd className="mt-1 font-semibold uppercase">{session.role}</dd></div><div><dt className="text-stone-500">Workspace ID</dt><dd className="mt-1 break-all font-mono">{session.workspace_id}</dd></div></dl></section></div><div className="aurel-panel mt-5 p-7"><h2 className="text-xl font-bold">Session & security</h2><p className="mt-3 max-w-2xl text-sm leading-7 text-stone-400">Email sign-in is handled through a verified link. This interface does not currently manage MFA factors, remote sessions, profile edits or account deletion. Contact support for identity or data requests.</p><div className="mt-6 flex flex-wrap gap-3"><Link href="/auth/logout" className="aurel-button px-5 py-3">Sign out</Link><Link href={process.env.NEXT_PUBLIC_AURELS_COMMUNITY === "1" ? "/docs" : "/dashboard/support"} className="aurel-button-ghost px-5 py-3">Contact support</Link><Link href="/dashboard/workspaces" className="aurel-button-ghost px-5 py-3">Workspaces</Link></div></div></main></div>;
}
