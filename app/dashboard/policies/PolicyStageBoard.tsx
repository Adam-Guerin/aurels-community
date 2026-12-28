"use client";

import { useCallback, useEffect, useState } from "react";
import { CircleAlert, RefreshCw, Rocket, Trash2 } from "lucide-react";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";

type Metrics = {
  observed_count: number; changed_count: number; allow_to_block: number; block_to_allow: number;
  allow_to_approval: number; approval_to_allow: number; candidate_allow_count: number;
  candidate_block_count: number; candidate_approval_count: number;
};
type Stage = {
  id: string; policy_id: string; base_version: number; document: { name: string; decision: string; version: number };
  created_at: string; last_observed_at: string | null; metrics: Metrics;
};

function errorText(data: unknown, fallback: string) {
  if (data && typeof data === "object" && "error" in data && typeof data.error === "string") return data.error;
  return fallback;
}

export function PolicyStageBoard({ apiKey, refreshKey, onActivated }: { apiKey: string; refreshKey: number; onActivated: () => void }) {
  const [stages, setStages] = useState<Stage[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const auth = apiKey.trim() || SESSION_AUTH_VALUE;
      const response = await fetch("/api/v1/policies/stages", { headers: apiKeyHeaders(auth), cache: "no-store" });
      const data = await response.json().catch(() => ({})) as { stages?: Stage[]; error?: string };
      if (!response.ok) throw new Error(errorText(data, `Could not load staged policies (HTTP ${response.status}).`));
      setStages(Array.isArray(data.stages) ? data.stages : []);
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load staged policies."); }
    finally { setLoading(false); setRefreshing(false); }
  }, [apiKey]);

  useEffect(() => { void load(); }, [load, refreshKey]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(true); }, 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function cancel(stage: Stage) {
    if (!window.confirm(`Discard the shadow candidate “${stage.document.name}”? Live policy will stay unchanged.`)) return;
    setBusyId(stage.id); setError(""); setNotice("");
    try {
      const auth = apiKey.trim() || SESSION_AUTH_VALUE;
      const response = await fetch(`/api/v1/policies/stages/${encodeURIComponent(stage.id)}`, { method: "DELETE", headers: apiKeyHeaders(auth) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorText(data, `Could not discard candidate (HTTP ${response.status}).`));
      setNotice("Shadow candidate discarded. The live policy was not changed.");
      await load(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not discard candidate."); }
    finally { setBusyId(null); }
  }

  async function activate(stage: Stage) {
    setBusyId(stage.id); setError(""); setNotice("");
    try {
      const auth = apiKey.trim() || SESSION_AUTH_VALUE;
      const response = await fetch(`/api/v1/policies/stages/${encodeURIComponent(stage.id)}/activate`, { method: "POST", headers: apiKeyHeaders(auth) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorText(data, `Could not activate candidate (HTTP ${response.status}).`));
      setNotice(`Policy “${stage.document.name}” is now live as v${stage.document.version}.`);
      setConfirmed((current) => ({ ...current, [stage.id]: false }));
      await load(true);
      onActivated();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not activate candidate."); }
    finally { setBusyId(null); }
  }

  if (loading && stages.length === 0) return <section aria-label="Shadow policy rollouts" className="mt-6 border border-stone-800 p-5"><p role="status" className="text-sm text-stone-500">Loading staged policy rollouts…</p></section>;
  return <section aria-label="Shadow policy rollouts" className="mt-6 border border-lime-300/20 bg-lime-300/[.025] p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-[10px] uppercase tracking-[.18em] text-lime-300">Safe rollout · live shadow</p><h2 className="mt-2 text-xl font-semibold text-stone-100">Staged policy changes</h2><p className="mt-2 max-w-3xl text-xs leading-5 text-stone-400">Candidate rules are evaluated against real incoming requests alongside the active rules. Shadow results never change decisions or issue permits. Counters retain only decision totals, with a 30-day window.</p></div><button type="button" onClick={() => void load(true)} disabled={refreshing} className="inline-flex min-h-10 items-center gap-2 border border-stone-700 px-3 font-mono text-[10px] uppercase text-stone-300 hover:bg-stone-900 disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} aria-hidden />Refresh</button></div>
    {error && <p role="alert" className="mt-4 border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-100">{error}</p>}
    {notice && <p role="status" className="mt-4 border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs text-emerald-200">{notice}</p>}
    {!error && stages.length === 0 ? <p className="mt-5 border border-dashed border-stone-800 p-5 text-center text-sm text-stone-500">No staged changes. Edit a policy and choose “Stage for live shadow” to observe it before activation.</p> : <div className="mt-5 grid gap-3 xl:grid-cols-2">{stages.map((stage) => {
      const metrics = stage.metrics;
      const lowSample = metrics.observed_count < 20;
      const riskChanges = metrics.block_to_allow + metrics.approval_to_allow > 0;
      return <article key={stage.id} className="border border-stone-800 bg-black/60 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-sm font-semibold text-stone-100">{stage.document.name}</h3><p className="mt-1 font-mono text-[10px] text-stone-600">{stage.policy_id} · current v{stage.base_version || "new"} → candidate v{stage.document.version}</p></div><span className="border border-amber-400/30 px-2 py-1 font-mono text-[9px] uppercase tracking-wider text-amber-200">SHADOW</span></div>
        <div className="mt-4 grid grid-cols-2 gap-px border border-stone-800 bg-stone-800 sm:grid-cols-4"><Metric label="Observed" value={metrics.observed_count} /><Metric label="Decision changed" value={metrics.changed_count} /><Metric label="Candidate blocks" value={metrics.candidate_block_count} /><Metric label="Candidate approvals" value={metrics.candidate_approval_count} /></div>
        <div className="mt-3 grid gap-1 text-[10px] text-stone-400 sm:grid-cols-2"><p>ALLOW → BLOCK <strong className="text-amber-200">{metrics.allow_to_block}</strong></p><p>BLOCK → ALLOW <strong className={metrics.block_to_allow ? "text-red-300" : "text-stone-300"}>{metrics.block_to_allow}</strong></p><p>ALLOW → APPROVAL <strong className="text-stone-200">{metrics.allow_to_approval}</strong></p><p>APPROVAL → ALLOW <strong className={metrics.approval_to_allow ? "text-red-300" : "text-stone-300"}>{metrics.approval_to_allow}</strong></p></div>
        <p className="mt-3 text-[10px] text-stone-600">{stage.last_observed_at ? `Last observed ${new Date(stage.last_observed_at).toLocaleString()}` : "Waiting for the first authorization request."}</p>
        {lowSample && <p className="mt-3 flex gap-2 border border-amber-500/20 bg-amber-500/5 p-2.5 text-[10px] leading-4 text-amber-100"><CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />Fewer than 20 requests have been observed. Review a longer sample where possible; you can still activate after explicit confirmation.</p>}
        {riskChanges && <p className="mt-2 flex gap-2 border border-red-500/20 bg-red-500/5 p-2.5 text-[10px] leading-4 text-red-200"><CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />Some requests that are currently blocked or held for approval would be allowed by this candidate.</p>}
        <label className="mt-4 flex cursor-pointer items-start gap-2 text-[10px] leading-4 text-stone-300"><input type="checkbox" checked={Boolean(confirmed[stage.id])} onChange={(event) => setConfirmed((current) => ({ ...current, [stage.id]: event.target.checked }))} className="mt-0.5 accent-lime-300" />I reviewed the shadow results and understand that activation will affect live authorization immediately.{lowSample && " I accept the limited sample size."}</label>
        <div className="mt-4 flex justify-end gap-2"><button type="button" disabled={busyId !== null} onClick={() => void cancel(stage)} className="inline-flex min-h-10 items-center gap-2 border border-stone-700 px-3 text-[10px] text-stone-300 hover:bg-stone-900 disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" aria-hidden />Discard</button><button type="button" disabled={busyId !== null || !confirmed[stage.id]} onClick={() => void activate(stage)} className="inline-flex min-h-10 items-center gap-2 bg-lime-300 px-3 font-mono text-[10px] font-bold uppercase text-black hover:bg-lime-200 disabled:opacity-40"><Rocket className="h-3.5 w-3.5" aria-hidden />{busyId === stage.id ? "Activating…" : "Activate candidate"}</button></div>
      </article>;
    })}</div>}
    <p className="mt-4 text-[10px] leading-5 text-stone-600">Only decisions created after staging are counted. Historical preview remains available in the editor; shadow metrics exclude raw action details. Canceling or failing to write metrics never changes the active policy verdict.</p>
  </section>;
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div className="bg-black p-3"><p className="font-mono text-[9px] uppercase tracking-wider text-stone-600">{label}</p><p className="mt-1 font-mono text-lg text-stone-100">{value}</p></div>;
}
