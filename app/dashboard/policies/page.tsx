"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, FileCode2, Plus, RefreshCw, Rocket, Search, ShieldCheck } from "lucide-react";
import { Sidebar } from "@/app/components/Sidebar";
import { PolicyBuilder } from "@/app/dashboard/policies/PolicyBuilder";
import { PolicyIntent } from "@/app/dashboard/policies/PolicyIntent";
import { PolicySimulator } from "@/app/dashboard/policies/PolicySimulator";
import { PolicyHistoryPanel } from "@/app/dashboard/policies/PolicyHistoryPanel";
import { PolicyChangeReview } from "@/app/dashboard/policies/PolicyChangeReview";
import { PolicyImpactPreview } from "@/app/dashboard/policies/PolicyImpactPreview";
import { PolicyStageBoard } from "@/app/dashboard/policies/PolicyStageBoard";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";
import { createPolicyDraft } from "@/lib/aurels/policy-draft";
import { reviewPolicyChange } from "@/lib/aurels/policy-change-review";
import type { AurelsPolicy } from "@/lib/aurels/types";

function messageFrom(data: unknown, fallback: string) {
  if (!data || typeof data !== "object" || !("error" in data)) return fallback;
  const error = data.error;
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  return fallback;
}

export default function PoliciesPage() {
  const apiKey = SESSION_AUTH_VALUE;
  const [policies, setPolicies] = useState<AurelsPolicy[]>([]);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [editorMode, setEditorMode] = useState<"guided" | "json">("guided");
  const [example, setExample] = useState<AurelsPolicy["match"]>();
  const [changeReviewed, setChangeReviewed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshIndex, setRefreshIndex] = useState(0);
  const [stageRefreshIndex, setStageRefreshIndex] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const auth = apiKey.trim() || SESSION_AUTH_VALUE;
      const response = await fetch("/api/v1/policies", { headers: apiKeyHeaders(auth), cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(messageFrom(data, `Could not load policies (HTTP ${response.status}).`));
      setPolicies(Array.isArray(data.policies) ? data.policies : []);
      setError(null);
    } catch (cause) { setPolicies([]); setError(cause instanceof Error ? cause.message : "Could not load workspace policies."); }
    finally { setLoading(false); }
  }, [apiKey]);
  useEffect(() => { void load(); }, [load, refreshIndex]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return policies;
    return policies.filter((policy) => `${policy.id} ${policy.name} ${policy.description ?? ""} ${policy.decision} ${policy.severity}`.toLowerCase().includes(query));
  }, [policies, search]);
  const baseline = isNew ? null : policies.find((item) => item.id === editingId) ?? null;
  const changeReview = useMemo(() => reviewPolicyChange(baseline, draft), [baseline, draft]);

  const edit = (policy: AurelsPolicy) => { setExample(undefined); setDraft(JSON.stringify(policy, null, 2)); setEditingId(policy.id); setIsNew(false); setEditorMode("guided"); setChangeReviewed(false); setError(null); setNotice(null); };
  const create = () => {
    const policy: AurelsPolicy = createPolicyDraft(`custom-${crypto.randomUUID()}`);
    setExample(undefined); setDraft(JSON.stringify(policy, null, 2)); setEditingId(policy.id); setIsNew(true); setEditorMode("guided"); setChangeReviewed(false); setError(null); setNotice(null);
  };
  const updateDraft = (next: string) => { setDraft(next); setChangeReviewed(false); };
  const builder = <PolicyBuilder value={draft} onChange={updateDraft} />;
  const save = async () => {
    let policy: AurelsPolicy;
    try { policy = JSON.parse(draft) as AurelsPolicy; }
    catch { setError("Policy JSON is invalid. Check commas, quotes, and braces."); return; }
    if (!policy || typeof policy.id !== "string" || !policy.id.trim()) { setError("The policy needs a non-empty id."); return; }
    if (changeReview.valid && changeReview.changes.length > 0 && !changeReviewed) { setError("Review and confirm the policy changes before saving."); return; }
    setSaving(true); setError(null); setNotice(null);
    try {
      const auth = apiKey.trim() || SESSION_AUTH_VALUE;
      const response = await fetch("/api/v1/policies/stages", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...apiKeyHeaders(auth) },
        body: JSON.stringify(policy),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(messageFrom(data, `Could not save policy (HTTP ${response.status}).`));
      setNotice("Candidate staged. Live decisions are unchanged while Aurels observes incoming requests.");
      setEditingId(null); setIsNew(false); setDraft("");
      setStageRefreshIndex((index) => index + 1);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save this policy."); }
    finally { setSaving(false); }
  };

  return <div className="min-h-screen bg-black text-stone-100"><Sidebar /><main id="aurel-workspace-content" tabIndex={-1} className="mx-auto max-w-7xl px-5 py-8 sm:px-8 lg:ml-64">
    <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between"><div><p className="font-mono text-[10px] uppercase tracking-[.2em] text-lime-300">Deterministic guardrails</p><h1 className="mt-3 font-serif text-4xl sm:text-5xl">Policies</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-stone-400">Read the rules evaluated for agent actions. Stage policy changes against live traffic, inspect decision differences, then explicitly activate a version.</p></div>
      <button type="button" onClick={() => setRefreshIndex((index) => index + 1)} disabled={loading} className="inline-flex min-h-11 items-center justify-center gap-2 border border-stone-700 px-4 font-mono text-xs uppercase tracking-wider hover:bg-stone-900 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Refresh</button>
    </header>
    {error && <div role="alert" className="mt-6 border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-100">{error}{/admin|role|permission|forbidden/i.test(error) && <span className="mt-2 block text-xs text-amber-200/70">Policy changes require an administrator role. Ask a workspace admin to update the policy or your access.</span>} <Link href="/dashboard/api-keys" className="ml-1 underline underline-offset-4">Manage access</Link></div>}
    {notice && <div role="status" className="mt-6 border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm text-emerald-200">{notice}</div>}

    <PolicyStageBoard apiKey={apiKey} refreshKey={stageRefreshIndex} onActivated={() => setRefreshIndex((index) => index + 1)} />

    <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center"><div className="flex min-h-11 flex-1 items-center gap-3 border border-stone-800 px-4"><Search className="h-4 w-4 text-stone-500"/><label className="sr-only" htmlFor="policy-search">Search policies</label><input id="policy-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, decision, severity…" className="min-w-0 flex-1 bg-transparent py-3 text-sm outline-none placeholder:text-stone-600"/></div><button type="button" onClick={create} className="inline-flex min-h-11 items-center justify-center gap-2 bg-lime-300 px-4 font-mono text-xs font-bold uppercase tracking-wider text-black hover:bg-lime-200"><Plus className="h-4 w-4"/>New policy</button></div>

    {editingId && <section aria-label={isNew ? "Create policy" : "Edit policy"} className="mt-5 border border-lime-300/25 bg-lime-300/[.025] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><FileCode2 className="h-4 w-4 text-lime-300" aria-hidden="true" />
          <h2 className="font-mono text-xs uppercase tracking-wider">{isNew ? "Create policy" : `Edit ${editingId}`}</h2>
        </div>
        <button type="button" onClick={() => { setEditingId(null); setIsNew(false); setDraft(""); setError(null); }}
          className="min-h-10 border border-stone-700 px-3 text-xs text-stone-300 hover:bg-stone-900">Cancel</button>
      </div>
      <p className="mt-2 text-sm text-stone-400">Stage a draft to review its effect before you activate it.</p>
      <div role="group" aria-label="Policy editor mode" className="mt-4 inline-flex border border-stone-700 p-1">
        {(["guided", "json"] as const).map(mode => <button key={mode} type="button" aria-pressed={editorMode === mode}
          onClick={() => setEditorMode(mode)}
          className={`min-h-9 px-3 text-xs ${editorMode === mode ? "bg-stone-200 text-black" : "text-stone-400 hover:text-white"}`}>
          {mode === "guided" ? "Guided editor" : "JSON"}
        </button>)}
      </div>
      {isNew && editorMode === "guided" && <PolicyIntent id={editingId} onDraft={policy => {
        updateDraft(JSON.stringify(policy, null, 2)); setExample(policy.match);
      }} />}
      {editorMode === "guided" ? (isNew
        ? <details className="mt-4 border border-stone-700 p-3"><summary className="cursor-pointer text-sm text-stone-200">Conditions and advanced scope</summary>{builder}</details>
        : builder) : <>
          <label htmlFor="policy-json" className="sr-only">Policy JSON document</label>
          <textarea id="policy-json" spellCheck={false} value={draft} onChange={event => updateDraft(event.target.value)}
            className="mt-4 min-h-72 w-full resize-y border border-stone-800 bg-black p-4 font-mono text-xs leading-5 text-stone-200 outline-none focus:border-lime-300/50" />
        </>}
      <PolicySimulator key={JSON.stringify([editingId, example])} draft={draft} scope={example} />
      {example && <h3 className="mt-5 font-semibold">3. Review and stage</h3>}
      <PolicyImpactPreview draft={draft} apiKey={apiKey} />
      <PolicyChangeReview baseline={baseline} draft={draft} reviewed={changeReviewed} onReviewedChange={setChangeReviewed} />
      <div className="mt-3 flex justify-end">
        <button type="button" onClick={() => void save()} disabled={saving || (changeReview.valid && changeReview.changes.length > 0 && !changeReviewed)}
          className="inline-flex min-h-11 items-center gap-2 bg-lime-300 px-4 font-mono text-xs font-bold uppercase text-black hover:bg-lime-200 disabled:cursor-not-allowed disabled:opacity-50">
          <Rocket className="h-4 w-4" aria-hidden="true" />{saving ? "Staging…" : "Stage for live shadow"}
        </button>
      </div>
    </section>}

    <section aria-label="Workspace policies" className="mt-5">{loading ? <p role="status" className="border border-stone-800 p-8 text-center text-sm text-stone-500">Loading policies…</p> : visible.length === 0 ? <div className="border border-stone-800 p-9 text-center"><ShieldCheck className="mx-auto h-6 w-6 text-stone-600"/><p className="mt-3 text-sm text-stone-300">{error ? "Connect your workspace to load its policies." : policies.length ? "No policies match this search." : "No policies are configured for this workspace."}</p>{!error && policies.length === 0 && <p className="mt-2 text-xs text-stone-500">Create a policy to define which actions Aurels allows, blocks, or sends for approval.</p>}</div> : <div className="grid gap-3 lg:grid-cols-2">{visible.map((policy) => <article key={policy.id} className="border border-stone-800 bg-stone-950/50 p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2 className="font-mono text-sm text-stone-100">{policy.name}</h2><p className="mt-1 break-all font-mono text-[10px] text-stone-600">{policy.id}</p></div><div className="flex items-center gap-2"><span className={`border px-2 py-1 font-mono text-[10px] ${policy.enabled ? "border-emerald-500/25 text-emerald-300" : "border-stone-700 text-stone-500"}`}>{policy.enabled ? "ENABLED" : "DISABLED"}</span><span className="font-mono text-[10px] text-stone-500">v{policy.version}</span></div></div><p className="mt-4 font-mono text-xs uppercase tracking-wider text-lime-300">{policy.decision}</p>{policy.description && <p className="mt-2 text-xs leading-5 text-stone-400">{policy.description}</p>}<div className="mt-4 grid grid-cols-3 gap-2 border-y border-stone-800 py-3"><div><p className="font-mono text-[9px] uppercase text-stone-600">Severity</p><p className="mt-1 text-xs text-stone-300">{policy.severity}</p></div><div><p className="font-mono text-[9px] uppercase text-stone-600">Conditions</p><p className="mt-1 text-xs text-stone-300">{policy.conditions.length}</p></div><div><p className="font-mono text-[9px] uppercase text-stone-600">Scope</p><p className="mt-1 truncate text-xs text-stone-300">{policy.match.category ?? policy.match.provider ?? policy.match.agent_id ?? "All actions"}</p></div></div><div className="mt-3 flex items-center justify-between"><span className="text-[10px] text-stone-600">Match {policy.condition_logic}</span><button type="button" onClick={() => edit(policy)} className="inline-flex min-h-10 items-center gap-2 border border-stone-700 px-3 text-xs text-stone-300 hover:border-lime-300/40 hover:text-lime-200">Edit policy <ArrowUpRight className="h-3.5 w-3.5"/></button></div><PolicyHistoryPanel policy={policy} apiKey={apiKey} onStaged={(sourceVersion) => { setStageRefreshIndex((index) => index + 1); setNotice(`Version ${sourceVersion} staged. Review its live shadow results before activation.`); }}/></article>)}</div>}</section>
  </main></div>;
}
