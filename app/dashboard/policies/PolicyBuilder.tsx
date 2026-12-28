"use client";

import { Checkbox } from "@/app/components/design-system/motion/controls";
import { Plus, Trash2 } from "lucide-react";
import { readPolicyDraft, updatePolicyDraft } from "@/lib/aurels/policy-builder";
import type { AurelsPolicy } from "@/lib/aurels/types";

const matchFields = [
  ["category", "Action category"],
  ["provider", "Provider"],
  ["operation", "Operation"],
  ["agent_id", "Agent ID"],
  ["environment", "Environment"],
  ["resource", "Resource"],
] as const;

const operators: AurelsPolicy["conditions"][number]["operator"][] = ["eq", "neq", "gt", "gte", "lt", "lte", "in", "not_in", "contains", "matches", "exists", "rate_gt", "risk_gte"];

export function PolicyBuilder({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const policy = readPolicyDraft(value);
  const update = (transform: (current: AurelsPolicy) => AurelsPolicy) => {
    const next = updatePolicyDraft(value, transform);
    if (next) onChange(next);
  };
  const inputClass = "mt-1 min-h-10 w-full border border-stone-700 bg-black px-3 text-sm text-stone-200 outline-none focus:border-lime-300/50";
  const labelClass = "block text-[10px] font-mono uppercase tracking-wider text-stone-500";

  if (!policy) return <div role="status" className="mt-4 border border-amber-500/25 bg-amber-500/5 p-4 text-xs leading-5 text-amber-100">The JSON is incomplete or invalid, so the guided form cannot edit it yet. Fix the document in JSON mode, then return to the guided editor.</div>;

  return <div className="mt-4 space-y-5">
    <section className="grid gap-4 border border-stone-800 p-4 sm:grid-cols-2">
      <label className={labelClass}>Policy name<input className={inputClass} maxLength={160} value={policy.name} onChange={(event) => update((current) => ({ ...current, name: event.target.value }))}/></label>
      <label className={labelClass}>Decision<select className={inputClass} value={policy.decision} onChange={(event) => update((current) => ({ ...current, decision: event.target.value as AurelsPolicy["decision"] }))}><option value="ALLOW">Allow</option><option value="REQUIRE_APPROVAL">Require approval</option><option value="BLOCK">Block</option></select></label>
      <label className={labelClass}>Severity<select className={inputClass} value={policy.severity} onChange={(event) => update((current) => ({ ...current, severity: event.target.value as AurelsPolicy["severity"] }))}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select></label>
      <label className="flex min-h-10 items-center gap-3 self-end border border-stone-800 px-3 text-sm text-stone-300"><Checkbox checked={policy.enabled} onChange={(event) => update((current) => ({ ...current, enabled: event.target.checked }))} className="h-4 w-4 accent-lime-300"/>Enable this policy</label>
      <label className={`${labelClass} sm:col-span-2`}>Description<textarea className={`${inputClass} min-h-20 py-2`} maxLength={500} value={policy.description ?? ""} onChange={(event) => update((current) => ({ ...current, description: event.target.value }))}/></label>
      <p className="text-[10px] text-stone-600 sm:col-span-2">Policy ID: <code className="text-stone-400">{policy.id}</code> · version {policy.version}</p>
    </section>

    <section className="border border-stone-800 p-4"><div><h3 className="font-mono text-[10px] uppercase tracking-wider text-stone-400">Apply to actions that match</h3><p className="mt-1 text-xs text-stone-600">Leave a field empty to match any value. Use * as a wildcard.</p></div><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{matchFields.map(([field, title]) => <label key={field} className={labelClass}>{title}<input className={inputClass} value={policy.match[field] ?? ""} placeholder={field === "environment" ? "e.g. production" : "Any"} onChange={(event) => update((current) => { const match = { ...current.match }; const next = event.target.value.trim(); if (next) match[field] = next; else delete match[field]; return { ...current, match }; })}/></label>)}</div></section>

    <section className="border border-stone-800 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-mono text-[10px] uppercase tracking-wider text-stone-400">Conditions</h3><p className="mt-1 text-xs text-stone-600">With no conditions, the scope above alone determines a match. Values accept JSON, such as numbers, true/false, or arrays.</p></div><label className={`${labelClass} flex items-center gap-2`}>Combine<select aria-label="Combine conditions" className="min-h-9 border border-stone-700 bg-black px-2 text-xs text-stone-200" value={policy.condition_logic} onChange={(event) => update((current) => ({ ...current, condition_logic: event.target.value as "AND" | "OR" }))}><option value="AND">All (AND)</option><option value="OR">Any (OR)</option></select></label></div>
      <div className="mt-4 space-y-3">{policy.conditions.map((condition, index) => <div key={`${index}-${condition.field}`} className="grid gap-3 border border-stone-800 p-3 sm:grid-cols-[minmax(0,1fr)_130px_minmax(0,.7fr)_110px_40px] sm:items-end"><label className={labelClass}>Field<input className={inputClass} value={condition.field} onChange={(event) => update((current) => ({ ...current, conditions: current.conditions.map((item, itemIndex) => itemIndex === index ? { ...item, field: event.target.value } : item) }))}/></label><label className={labelClass}>Operator<select className={inputClass} value={condition.operator} onChange={(event) => update((current) => ({ ...current, conditions: current.conditions.map((item, itemIndex) => itemIndex === index ? { ...item, operator: event.target.value as typeof item.operator } : item) }))}>{operators.map((operator) => <option key={operator} value={operator}>{operator}</option>)}</select></label><label className={labelClass}>Value<input className={inputClass} value={condition.value === undefined ? "" : typeof condition.value === "string" ? condition.value : JSON.stringify(condition.value)} placeholder={condition.operator === "exists" ? "true / false" : "e.g. 1000"} onChange={(event) => { const raw = event.target.value; let next: unknown = raw; try { next = raw === "" ? undefined : JSON.parse(raw); } catch { /* preserve free text as a string */ } update((current) => ({ ...current, conditions: current.conditions.map((item, itemIndex) => { if (itemIndex !== index) return item; const nextItem = { ...item }; if (next === undefined) delete nextItem.value; else nextItem.value = next; return nextItem; }) })); }}/></label>{condition.operator === "rate_gt" ? <label className={labelClass}>Window (sec)<input type="number" min={1} max={86400} className={inputClass} value={condition.window_seconds ?? 600} onChange={(event) => update((current) => ({ ...current, conditions: current.conditions.map((item, itemIndex) => itemIndex === index ? { ...item, window_seconds: Number(event.target.value) } : item) }))}/></label> : <span aria-hidden="true"/>}<button type="button" aria-label={`Remove condition ${index + 1}`} onClick={() => update((current) => ({ ...current, conditions: current.conditions.filter((_, itemIndex) => itemIndex !== index) }))} className="flex min-h-10 items-center justify-center border border-stone-800 text-stone-500 hover:border-red-400/40 hover:text-red-300"><Trash2 className="h-4 w-4"/></button></div>)}</div>
      <button type="button" disabled={policy.conditions.length >= 32} onClick={() => update((current) => ({ ...current, conditions: [...current.conditions, { field: "action.parameters.amount", operator: "gt", value: 0 }] }))} className="mt-3 inline-flex min-h-10 items-center gap-2 border border-stone-700 px-3 text-xs text-stone-300 hover:border-lime-300/40 hover:text-lime-200 disabled:opacity-40"><Plus className="h-3.5 w-3.5"/>Add condition</button>
    </section>
  </div>;
}
