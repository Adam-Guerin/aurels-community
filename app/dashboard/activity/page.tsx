"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Activity, ArrowUpRight, Clock3, RefreshCw, ShieldAlert, ShieldCheck, TriangleAlert } from "lucide-react";
import { Sidebar } from "@/app/components/Sidebar";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";
import { buildActivityTimeline, type ActivityActionAudit, type ActivityTelemetry } from "@/lib/aurels/activity-timeline";
import type { AuditEvent } from "@/lib/aurels/types";
import { ActivityInsights } from "./ActivityInsights";

type ActivityRange = "24h" | "7d" | "30d" | "all";
type ActivitySource = "decisions" | "actions" | "outcomes";
type SourceState = Record<ActivitySource, { cursor: string | null; hasMore: boolean }>;
const PAGE_SIZE = 50;

function pageUrl(path: string, cursor: string | null) {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (cursor) params.set("cursor", cursor);
  return `${path}?${params.toString()}`;
}

function appendUnique<T extends { id: string }>(current: T[], incoming: T[]) {
  const ids = new Set(current.map((item) => item.id));
  return [...current, ...incoming.filter((item) => !ids.has(item.id))];
}

export default function ActivityPage() {
  const apiKey = SESSION_AUTH_VALUE;
  const [audits, setAudits] = useState<AuditEvent[]>([]);
  const [actionAudits, setActionAudits] = useState<ActivityActionAudit[]>([]);
  const [telemetry, setTelemetry] = useState<ActivityTelemetry[]>([]);
  const [sources, setSources] = useState<SourceState>({
    decisions: { cursor: null, hasMore: true },
    actions: { cursor: null, hasMore: true },
    outcomes: { cursor: null, hasMore: true },
  });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [showInsights, setShowInsights] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [range, setRange] = useState<ActivityRange>("7d");
  const [live, setLive] = useState(false);
  const [polling, setPolling] = useState(false);


  const loadPage = useCallback(async (firstPage: boolean) => {
    const auth = apiKey.trim() || SESSION_AUTH_VALUE;
    const headers = apiKeyHeaders(auth);
    const selected = firstPage
      ? { decisions: true, actions: true, outcomes: true }
      : {
          decisions: sources.decisions.hasMore,
          actions: sources.actions.hasMore,
          outcomes: sources.outcomes.hasMore,
        };
    const settled = await Promise.allSettled([
      selected.decisions ? fetch(pageUrl("/api/v1/audit", firstPage ? null : sources.decisions.cursor), { headers, cache: "no-store" }) : null,
      selected.actions ? fetch(pageUrl("/api/workspace/action-audit", firstPage ? null : sources.actions.cursor), { headers, cache: "no-store" }) : null,
      selected.outcomes ? fetch(pageUrl("/api/workspace/action-telemetry", firstPage ? null : sources.outcomes.cursor), { headers, cache: "no-store" }) : null,
    ]);
    const requests = settled.map(result => result.status === "fulfilled" ? result.value : null);
    const payloads = await Promise.all(requests.map((response) => response?.json().catch(() => ({})) ?? Promise.resolve({})));
    let failures = settled.filter(result => result.status === "rejected").length;

    const [decisionResponse, actionResponse, outcomeResponse] = requests;
    const [decisionData, actionData, outcomeData] = payloads;
    const updates: Partial<SourceState> = {};
    if (decisionResponse) {
      if (decisionResponse.ok && Array.isArray(decisionData.events)) {
        setAudits((current) => firstPage ? decisionData.events : appendUnique(current, decisionData.events));
        updates.decisions = { cursor: decisionData.pagination?.next_cursor ?? null, hasMore: decisionData.pagination?.has_more === true };
      } else failures++;
    }
    if (actionResponse) {
      if (actionResponse.ok && Array.isArray(actionData.logs)) {
        setActionAudits((current) => firstPage ? actionData.logs : appendUnique(current, actionData.logs));
        updates.actions = { cursor: actionData.pagination?.next_cursor ?? null, hasMore: actionData.pagination?.has_more === true };
      } else failures++;
    }
    if (outcomeResponse) {
      if (outcomeResponse.ok && Array.isArray(outcomeData.events)) {
        setTelemetry((current) => firstPage ? outcomeData.events : appendUnique(current, outcomeData.events));
        updates.outcomes = { cursor: outcomeData.pagination?.next_cursor ?? null, hasMore: outcomeData.pagination?.has_more === true };
      } else failures++;
    }
    if (Object.keys(updates).length) setSources((current) => ({ ...current, ...updates }));
    if (failures) setError(`${failures} activity source(s) could not load this page. Available results are still shown.`);
    else setError(null);
  }, [apiKey, sources]);

  useEffect(() => {
    setAudits([]);
    setActionAudits([]);
    setTelemetry([]);
    setSources({
      decisions: { cursor: null, hasMore: true },
      actions: { cursor: null, hasMore: true },
      outcomes: { cursor: null, hasMore: true },
    });
    let active = true;
    setLoading(true);
    void loadPage(true).catch(() => {
      if (active) setError("Unable to load workspace activity. Check the connection and retry.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // First-page requests always use null cursors; loadPage is recreated when a cursor changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey, refresh]);

  useEffect(() => {
    if (!live || loading || loadingMore || polling) return;
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      setPolling(true);
      try { await loadPage(true); }
      catch { setError("Unable to refresh live activity. Previous results are still shown."); }
      finally { setPolling(false); }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [live, loadPage, loading, loadingMore, polling]);

  const timeline = useMemo(() => {
    const cutoff = range === "all" ? 0 : Date.now() - ({ "24h": 86_400_000, "7d": 604_800_000, "30d": 2_592_000_000 }[range]);
    const search = query.trim().toLowerCase();
    return buildActivityTimeline(audits, actionAudits, telemetry).filter((item) => {
      const matchesTime = Date.parse(item.created_at) >= cutoff;
      if (!search) return matchesTime;
      if (item.kind === "authorization") {
        return matchesTime && `${item.audit.request.agent.id} ${item.audit.request.agent.name ?? ""} ${item.audit.request.action.provider} ${item.audit.request.action.operation} ${item.audit.request.action.category} ${item.audit.result.decision}`.toLowerCase().includes(search);
      }
      return matchesTime && `${item.action_id} ${item.audits.map((row) => `${row.integration} ${row.agent_id ?? ""} ${row.decision}`).join(" ")} ${item.telemetry.map((row) => `${row.integration} ${row.agent_id ?? ""} ${row.outcome_status}`).join(" ")}`.toLowerCase().includes(search);
    });
  }, [actionAudits, audits, query, range, telemetry]);

  const hasMore = Object.values(sources).some((source) => source.hasMore);
  const loadedCount = audits.length + actionAudits.length + telemetry.length;

  return <div className="min-h-screen bg-black text-stone-100"><Sidebar/><main id="aurel-workspace-content" tabIndex={-1} className="mx-auto max-w-6xl px-5 py-8 sm:px-8 lg:ml-64">
    <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between"><div><p className="font-mono text-[10px] uppercase tracking-[.2em] text-lime-300">Workspace timeline</p><h1 className="mt-3 font-serif text-4xl sm:text-5xl">Activity</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-stone-400">Follow authorization decisions and agent actions through to their reported outcome. An outcome is linked to an action only when its identifier matches exactly. Missing telemetry does not prove execution succeeded or failed.</p></div>
      <button type="button" onClick={() => setRefresh((value) => value + 1)} disabled={loading || loadingMore || polling} className="inline-flex min-h-11 items-center justify-center gap-2 border border-stone-700 px-4 font-mono text-xs uppercase hover:bg-stone-900 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}/>Refresh</button>
    </header>
    <div className="mt-5 flex flex-wrap items-center gap-3">
      <button type="button" aria-expanded={showInsights} aria-controls={showInsights ? "activity-insights" : undefined}
        onClick={() => setShowInsights(value => !value)} className="min-h-11 border border-stone-700 px-4 text-sm">
        Authorization analytics
      </button>
      <button type="button" aria-pressed={live} disabled={loading || loadingMore || polling}
        onClick={() => setLive(value => !value)} className="min-h-11 border border-stone-700 px-4 text-sm">
        Live updates
      </button>
      <span className="text-sm text-stone-400">{live ? "Refreshes the latest page every 15 seconds while visible. Turn off to browse older events." : "Live updates are paused."}</span>
    </div>
    {showInsights && <div id="activity-insights"><ActivityInsights refresh={refresh} /></div>}
    <div className="mt-7 grid gap-3 sm:grid-cols-3"><div className="border border-stone-800 p-4"><p className="font-mono text-[10px] uppercase text-stone-500">Loaded decisions</p><p className="mt-2 font-mono text-3xl">{audits.length}</p></div><div className="border border-stone-800 p-4"><p className="font-mono text-[10px] uppercase text-stone-500">Loaded protected actions</p><p className="mt-2 font-mono text-3xl">{actionAudits.length}</p></div><div className="border border-stone-800 p-4"><p className="font-mono text-[10px] uppercase text-stone-500">Loaded reported outcomes</p><p className="mt-2 font-mono text-3xl">{telemetry.length}</p></div></div>
    <div className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]"><label className="flex min-h-11 items-center gap-3 border border-stone-800 px-3"><Activity className="h-4 w-4 text-stone-500"/><span className="sr-only">Search loaded activity</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Loaded activity: agent, action…" className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-stone-600"/></label><label className="sr-only" htmlFor="activity-range">Period</label><select id="activity-range" value={range} onChange={(event) => setRange(event.target.value as ActivityRange)} className="min-h-11 border border-stone-800 bg-black px-3 text-sm text-stone-300"><option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="all">All loaded activity</option></select></div>
    {error && <div role="status" className="mt-4 border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-100">{error}</div>}
    <section aria-label="Event timeline" className="mt-5 border border-stone-800">{loading ? <p role="status" className="p-10 text-center text-sm text-stone-500">Loading activity…</p> : timeline.length === 0 ? <div className="p-10 text-center"><Clock3 className="mx-auto h-6 w-6 text-stone-600"/><p className="mt-3 text-sm text-stone-300">No loaded events match these filters.</p><Link href="/api-reference" className="mt-2 inline-block text-xs text-lime-300 underline underline-offset-4">Try an authorization request in the API explorer</Link></div> : <ol className="divide-y divide-stone-800">{timeline.map((item) => item.kind === "authorization" ? <li key={`auth-${item.id}`} className="p-4 sm:p-5"><div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="border border-sky-400/25 bg-sky-400/5 px-2 py-1 font-mono text-[9px] uppercase text-sky-200">Prior authorization</span><span className="text-xs text-stone-500">{new Date(item.created_at).toLocaleString()}</span></div><h2 className="mt-3 font-mono text-sm">{item.audit.request.agent.name || item.audit.request.agent.id}</h2><p className="mt-1 text-sm text-stone-300">{item.audit.request.action.provider}.{item.audit.request.action.operation} · {item.audit.request.action.category}</p><p className="mt-2 text-xs text-stone-500">Risk {item.audit.result.risk_score}/100 · {item.audit.result.matched_policies.map((policy) => policy.name).join(", ") || "no named policy"}</p></div><span className="font-mono text-xs text-stone-300">{item.audit.result.decision}</span></div></li> : <li key={`action-${item.action_id}`} className="p-4 sm:p-5"><div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="border border-violet-400/25 bg-violet-400/5 px-2 py-1 font-mono text-[9px] uppercase text-violet-200">Agent action</span><time className="text-xs text-stone-500" dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time></div><h2 className="mt-3 break-all font-mono text-sm">{item.action_id}</h2><div className="mt-3 space-y-2">{item.audits.map((audit) => <div key={audit.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"><ShieldCheck className="h-3.5 w-3.5 text-emerald-300"/><span className="text-stone-300">Prior decision · {audit.decision}</span><span className="text-stone-500">{audit.integration} · {audit.agent_id ?? "unknown agent"} · risk {audit.risk_score}</span><time className="text-stone-600" dateTime={audit.created_at}>{new Date(audit.created_at).toLocaleString()}</time></div>)}{item.telemetry.map((event) => <div key={event.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"><span className={`h-2 w-2 rounded-full ${event.outcome_status === "failure" ? "bg-rose-300" : "bg-amber-300"}`}/><span className="text-stone-300">Reported outcome · {event.outcome_status}</span><span className="text-stone-500">{event.integration}{event.agent_id ? ` · ${event.agent_id}` : ""}{event.duration_ms != null ? ` · ${event.duration_ms} ms` : ""}{event.error_category ? ` · ${event.error_category}` : ""}</span><time className="text-stone-600" dateTime={event.created_at}>{new Date(event.created_at).toLocaleString()}</time></div>)}{item.audits.some((audit) => audit.decision.toUpperCase() === "ALLOW" && !audit.has_execution_outcome) && <div className="mt-3 flex items-start gap-2 border border-amber-500/25 bg-amber-500/[.04] p-3 text-xs leading-5 text-amber-100/80"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300"/><span><strong className="font-medium text-amber-100">No final execution outcome was received for this action.</strong> Its execution state remains unknown; an approval request or decision does not prove the action ran.</span></div>}{item.audits.some((audit) => audit.decision.toUpperCase() === "ALLOW" && audit.has_execution_outcome && item.telemetry.length === 0) && <div className="mt-3 flex items-start gap-2 border border-sky-500/25 bg-sky-500/[.04] p-3 text-xs leading-5 text-sky-100/80"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-sky-300"/><span>An outcome exists for this action ID, but its details are outside the loaded pages.</span></div>}</div></div><Link href="/dashboard/audit" className="inline-flex min-h-9 shrink-0 items-center gap-2 border border-stone-700 px-3 text-xs text-stone-400 hover:text-white">Open audit trail <ArrowUpRight className="h-3.5 w-3.5"/></Link></div></li>)}</ol>}</section>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className="text-xs leading-5 text-stone-600">{loadedCount} loaded events. Decisions, actions and outcomes have separate cursors; pages are merged by date. Search and period filters apply only to loaded events.</p>{hasMore && <button type="button" onClick={() => { setLoadingMore(true); void loadPage(false).catch(() => setError("Unable to load the next page. Retry." )).finally(() => setLoadingMore(false)); }} disabled={live || loading || loadingMore || polling} className="inline-flex min-h-10 items-center gap-2 border border-stone-700 px-4 font-mono text-[10px] uppercase tracking-[.12em] text-stone-300 hover:border-lime-300/60 hover:text-lime-200 disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${loadingMore ? "animate-spin" : ""}`}/>{loadingMore ? "Loading…" : "Load more"}</button>}</div>
    <p className="mt-3 text-xs leading-5 text-stone-600">Open <Link href="/dashboard/decisions" className="text-stone-400 underline underline-offset-4">Decisions</Link> for authorization evidence and <Link href="/dashboard/audit" className="text-stone-400 underline underline-offset-4">Payment audit</Link> for payment records.</p>
  </main></div>;
}
