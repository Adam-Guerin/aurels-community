"use client";

import { useState, type FormEvent } from "react";
import { FlaskConical } from "lucide-react";
import { PolicySchema, type AurelsPolicy } from "@/lib/aurels/types";
import { simulatePolicy, type PolicySimulationInput, type PolicySimulationResult } from "@/lib/aurels/policy-simulation";

const initialInput: PolicySimulationInput = {
  agentId: "sample-agent",
  environment: "staging",
  provider: "stripe",
  operation: "payment.create",
  category: "money",
  resource: "invoice_123",
  amount: 250,
  currency: "USD",
  recentActionCount: 0,
  riskScore: 0,
};

const textInputClass = "min-h-10 w-full border border-stone-700 bg-black px-3 text-sm text-stone-200 outline-none focus:border-lime-300/50";
const labelClass = "block text-[10px] font-mono uppercase tracking-wider text-stone-500";

export function PolicySimulator({ draft, scope }: { draft: string; scope?: AurelsPolicy["match"] }) {
  const [input, setInput] = useState<PolicySimulationInput>(() => ({
    ...initialInput,
    provider: scope?.provider ?? initialInput.provider,
    operation: scope?.operation ?? initialInput.operation,
    category: scope?.category ?? (scope ? "other" : initialInput.category),
  }));
  const [simulation, setSimulation] = useState<{ draft: string; result: PolicySimulationResult } | null>(null);
  const result = simulation?.draft === draft ? simulation.result : null;
  const [error, setError] = useState<string | null>(null);
  const update = <K extends keyof PolicySimulationInput>(key: K, value: PolicySimulationInput[K]) => {
    setInput((current) => ({ ...current, [key]: value }));
    setSimulation(null);
    setError(null);
  };

  const run = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    let raw: unknown;
    try { raw = JSON.parse(draft); }
    catch { setError("Fix the policy JSON before running a simulation."); setSimulation(null); return; }
    const parsedPolicy = PolicySchema.safeParse(raw);
    if (!parsedPolicy.success) { setError("The draft is incomplete or invalid. Correct it before simulating."); setSimulation(null); return; }
    if (!input.agentId.trim() || !input.provider.trim() || !input.operation.trim() || !input.category.trim() || !input.currency.trim() || input.amount < 0 || input.recentActionCount < 0 || input.riskScore < 0 || input.riskScore > 100) {
      setError("Complete the action fields. Risk score must be between 0 and 100; counts and amount cannot be negative."); setSimulation(null); return;
    }
    setError(null);
    setSimulation({ draft, result: simulatePolicy(parsedPolicy.data as AurelsPolicy, input) });
  };

  return <section aria-labelledby="policy-simulator-title" className="mt-5 border border-sky-500/20 bg-sky-500/[.025] p-4 sm:p-5">
    <div className="flex items-start gap-3"><FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" aria-hidden/><div><h3 id="policy-simulator-title" className="font-semibold text-sky-200">{scope ? "2. Test an example" : "Test this draft"}</h3><p className="mt-1 text-sm leading-5 text-stone-400">See whether this draft matches an example action. The simulation leaves authorization and live policies unchanged.</p></div></div>
    <form onSubmit={run} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label className={labelClass}>Provider<input className={textInputClass} value={input.provider} onChange={(event) => update("provider", event.target.value)}/></label>
      <label className={labelClass}>Operation<input className={textInputClass} value={input.operation} onChange={(event) => update("operation", event.target.value)}/></label>
      <label className={labelClass}>Category<input className={textInputClass} value={input.category} onChange={(event) => update("category", event.target.value)}/></label>
      <details className="sm:col-span-2 lg:col-span-3">
        <summary className="cursor-pointer py-2 text-sm text-stone-200">Additional test inputs</summary>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label className={labelClass}>Agent ID<input className={textInputClass} value={input.agentId} onChange={(event) => update("agentId", event.target.value)}/></label>
      <label className={labelClass}>Environment<select className={textInputClass} value={input.environment} onChange={(event) => update("environment", event.target.value as PolicySimulationInput["environment"])}><option value="development">Development</option><option value="staging">Staging</option><option value="production">Production</option></select></label>
      <label className={labelClass}>Resource<input className={textInputClass} value={input.resource ?? ""} onChange={(event) => update("resource", event.target.value)}/></label>
      <label className={labelClass}>Amount<input className={textInputClass} type="number" min="0" step="any" value={input.amount} onChange={(event) => update("amount", Number(event.target.value))}/></label>
      <label className={labelClass}>Currency<input className={textInputClass} value={input.currency} onChange={(event) => update("currency", event.target.value)}/></label>
      <label className={labelClass}>Recent matching actions<input className={textInputClass} type="number" min="0" step="1" value={input.recentActionCount} onChange={(event) => update("recentActionCount", Number(event.target.value))}/></label>
      <label className={labelClass}>Risk score<input className={textInputClass} type="number" min="0" max="100" step="1" value={input.riskScore} onChange={(event) => update("riskScore", Number(event.target.value))}/></label>
        </div>
      </details>
      <div className="flex items-end"><button type="submit" className="min-h-10 w-full bg-sky-200 px-4 font-mono text-[10px] font-bold uppercase tracking-wider text-black hover:bg-white sm:w-auto">Run simulation</button></div>
    </form>
    {error && <p role="alert" className="mt-3 text-xs text-amber-200">{error}</p>}
    {result && <div role="status" aria-live="polite" className={`mt-4 border p-4 ${result.matched ? "border-lime-300/25 bg-lime-300/[.04]" : "border-stone-700 bg-black/40"}`}><p className={`font-mono text-xs font-bold uppercase tracking-wider ${result.matched ? "text-lime-200" : "text-stone-300"}`}>{result.matched ? `MATCH · ${result.decision}` : "NO MATCH"}</p><p className="mt-1 text-xs leading-5 text-stone-400">{result.reasons.join(" · ")}</p></div>}
    <p className="mt-3 text-[10px] leading-4 text-stone-600">The action count and risk score above are sample inputs. Real velocity history and full authorization signals are not loaded here.</p>
  </section>;
}
