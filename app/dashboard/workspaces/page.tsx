"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Sidebar } from "@/app/components/Sidebar";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";
import { Building2, KeyRound, ShieldCheck } from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { storeSessionAuth } from "@/app/dashboard/api-key";
import { useDashboardRole } from "@/app/dashboard/SessionBootstrap";
import { WorkspaceOperations } from "./WorkspaceOperations";

interface WorkspaceSettings {
  webhook_url?: string;
  webhook_threshold?: number;
  semantic_fail_mode?: "allow" | "flag" | "block";
}
interface Membership { workspace_id: string; name: string; role: string }

export default function WorkspacesPage() {
  const apiKey = SESSION_AUTH_VALUE;
  const isAdmin = useDashboardRole() === "admin";
  const [settings, setSettings] = useState<WorkspaceSettings | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [currentWorkspaceId, setCurrentWorkspaceId] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);

  const loadMemberships = useCallback(async () => {
    const response = await fetch("/api/workspace/memberships", { cache: "no-store" });
    if (!response.ok) return;
    const body = await response.json();
    setMemberships(Array.isArray(body.memberships) ? body.memberships : []);
    setCurrentWorkspaceId(body.current_workspace_id ?? null);
  }, []);
  async function switchWorkspace(workspaceId: string) {
    if (workspaceId === currentWorkspaceId) return;
    setSwitching(true); setError(null);
    try {
      const supabase = createBrowserSupabaseClient();
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !data.session?.access_token) throw new Error("Sign in with email again to switch workspaces.");
      const response = await fetch("/api/auth/supabase/session", { method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${data.session.access_token}` }, body: JSON.stringify({ workspace_id: workspaceId }) });
      const body = await response.json();
      if (!response.ok || body.success !== true || typeof body.csrf_token !== "string") throw new Error(body.error ?? "Unable to switch workspace");
      storeSessionAuth(body.csrf_token);
      window.location.assign("/dashboard");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to switch workspace"); setSwitching(false); }
  }

  const loadWorkspace = useCallback(async (key = apiKey) => {
    if (!key.trim()) {
      setSettings(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/workspace/settings", { headers: apiKeyHeaders(key) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setSettings(data.settings ?? {});
    } catch (e) {
      setSettings(null);
      setError(e instanceof Error ? e.message : "Failed to load workspace");
    } finally {
      setLoading(false);
    }
  }, [apiKey]);

  useEffect(() => {
    void loadWorkspace(apiKey);
  }, [apiKey, loadWorkspace]);
  useEffect(() => { void loadMemberships(); }, [loadMemberships]);

  return (
    <div className="flex min-h-screen flex-col aurel-bg lg:flex-row">
      <Sidebar />

      <main id="aurel-workspace-content" tabIndex={-1} className="flex-1 p-4 sm:p-8 lg:ml-64">
        <div className="mx-auto max-w-5xl">
          <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <div className="aurel-kicker mb-3">Workspace / access</div>
              <h1 className="text-3xl font-bold text-white">Workspace</h1>
              <p className="mt-2 max-w-2xl text-stone-400">
                Review your signed-in workspace and switch between your active memberships below.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => loadWorkspace()}
                disabled={!apiKey.trim() || loading}
                className="bg-stone-100 px-4 py-2 text-sm font-medium text-black transition-colors hover:bg-white disabled:cursor-not-allowed disabled:bg-zinc-900 disabled:text-zinc-600"
              >
                {loading ? "Loading..." : "Refresh"}
              </button>
            </div>
          </div>

          {error && <div className="mb-6 border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">{error}</div>}

          {isAdmin && <nav aria-label="Manage this workspace" className="mb-6 flex flex-wrap gap-3">
            <Link href="/dashboard/members" className="inline-flex min-h-11 items-center border border-stone-600 px-4 text-sm text-stone-100 hover:bg-stone-800">Manage members</Link>
            <Link href="/dashboard/settings" className="inline-flex min-h-11 items-center border border-stone-600 px-4 text-sm text-stone-100 hover:bg-stone-800">Workspace settings</Link>
          </nav>}

          {memberships.length > 0 && <section className="aurel-panel mb-6 p-6"><h2 className="text-lg font-semibold text-white">Your workspaces</h2><p className="mt-2 text-sm text-stone-400">Switch to another active workspace linked to your email identity.</p><div className="mt-5 grid gap-3 sm:grid-cols-2">{memberships.map((membership) => <button type="button" key={membership.workspace_id} disabled={switching || membership.workspace_id === currentWorkspaceId} onClick={() => void switchWorkspace(membership.workspace_id)} className={`min-h-16 border px-4 py-3 text-left disabled:cursor-default ${membership.workspace_id === currentWorkspaceId ? "border-[#d9ff43] bg-[#d9ff43]/10" : "border-[#62538d] bg-[#211841] hover:border-[#d9ff43]"}`}><strong className="block text-sm text-white">{membership.name}</strong><span className="mt-1 block text-xs text-stone-400">{membership.role} · {membership.workspace_id === currentWorkspaceId ? "Current workspace" : "Switch workspace ↗"}</span></button>)}</div></section>}

          <div className="grid gap-4 md:grid-cols-3">
            <div className="aurel-panel p-5">
              <Building2 className="mb-4 h-5 w-5 text-stone-300" />
              <div className="text-xs uppercase tracking-[0.18em] text-zinc-600">Scope</div>
              <div className="mt-2 text-lg font-semibold text-white">
                {settings ? "Current workspace" : "No workspace loaded"}
              </div>
            </div>
            <div className="aurel-panel p-5">
              <ShieldCheck className="mb-4 h-5 w-5 text-stone-300" />
              <div className="text-xs uppercase tracking-[0.18em] text-zinc-600">Semantic fail mode</div>
              <div className="mt-2 text-lg font-semibold text-white">{settings?.semantic_fail_mode ?? "-"}</div>
            </div>
            <div className="aurel-panel p-5">
              <KeyRound className="mb-4 h-5 w-5 text-stone-300" />
              <div className="text-xs uppercase tracking-[0.18em] text-zinc-600">Webhook</div>
              <div className="mt-2 text-lg font-semibold text-white">{settings?.webhook_url ? "Configured" : "Not configured"}</div>
            </div>
          </div>

          <div className="mt-6"><WorkspaceOperations /></div>

          <div className="mt-6 aurel-panel p-6">
            <h2 className="text-lg font-semibold text-white">Workspace administration</h2>
            <div className="mt-5 grid gap-3 md:grid-cols-2">
              {[
                ...(isAdmin ? [
                  ["Manage API credentials", "/dashboard/api-keys"],
                  ["Manage workspace members", "/dashboard/members"],
                  ["Stage and activate policies", "/dashboard/policies"],
                  ["Configure webhook and SIEM delivery", "/dashboard/integrations"],
                ] : []),
                ["Register and inspect identities", "/dashboard/agent-inventory"],
                ["Open authorization evidence", "/dashboard/decisions"],
              ].map(([label, href]) => (
                <Link
                  key={label}
                  href={href}
                  className="border border-stone-800 bg-black/40 p-4 text-sm text-stone-300 transition-colors hover:border-stone-500"
                >
                  {label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
