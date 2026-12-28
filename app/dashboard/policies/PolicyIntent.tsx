"use client";

import { useState, type FormEvent } from "react";
import { createScopedPolicyDraft, policyIntentLabels } from "@/lib/aurels/policy-draft";
import type { AurelsDecision, AurelsPolicy } from "@/lib/aurels/types";

export function PolicyIntent({ id, onDraft }: { id: string; onDraft: (policy: AurelsPolicy) => void }) {
  const [decision, setDecision] = useState<AurelsDecision>("REQUIRE_APPROVAL");
  const [error, setError] = useState("");

  function build(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const policy = createScopedPolicyDraft(id, decision, String(fields.get("provider") ?? ""), String(fields.get("operation") ?? ""));
    if (!policy) { setError("Enter an exact provider and operation. Use the advanced editor for wildcard rules."); return; }
    setError("");
    onDraft(policy);
  }

  const control = "mt-1 block min-h-11 w-full border border-stone-600 bg-black px-3 text-stone-100";
  return <section className="mt-4 border border-stone-700 p-4" aria-labelledby="policy-intent-title">
    <h3 id="policy-intent-title" className="font-semibold">1. Choose what should happen</h3>
    <p className="mt-1 text-sm text-stone-400">Choose an outcome for one tool operation. The draft stays here until you stage it for review.</p>
    <form className="mt-3 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={build}>
      <label className="text-sm">When this action matches
        <select className={control} value={decision} onChange={event => setDecision(event.target.value as AurelsDecision)}>
          {Object.entries(policyIntentLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="text-sm">Tool provider<input name="provider" className={control} required maxLength={80} placeholder="stripe" /></label>
      <label className="text-sm">Tool operation<input name="operation" className={control} required maxLength={128} placeholder="payment.create" /></label>
      <button className="min-h-11 border border-lime-300 px-4 text-sm font-semibold text-lime-200 hover:bg-lime-300/10" type="submit">Use this rule</button>
    </form>
    {error && <p role="alert" className="mt-2 text-sm text-amber-200">{error}</p>}
  </section>;
}
