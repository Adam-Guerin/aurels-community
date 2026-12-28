"use client";

import { AlertTriangle, Eye } from "lucide-react";
import { reviewPolicyChange } from "@/lib/aurels/policy-change-review";
import type { AurelsPolicy } from "@/lib/aurels/types";

export function PolicyChangeReview({ baseline, draft, reviewed, onReviewedChange }: { baseline: AurelsPolicy | null; draft: string; reviewed: boolean; onReviewedChange: (reviewed: boolean) => void }) {
  const review = reviewPolicyChange(baseline, draft);
  if (!review.valid) return <div role="status" className="mt-5 border border-stone-800 p-4 text-xs text-stone-500">A valid policy document is required before Aurels can show the change review.</div>;
  if (review.changes.length === 0) return <div role="status" className="mt-5 border border-stone-800 p-4 text-xs text-stone-500">No changes detected.</div>;
  return <section aria-labelledby="policy-change-review-title" className="mt-5 border border-amber-300/25 bg-amber-300/[.035] p-4 sm:p-5">
    <div className="flex items-start gap-3"><Eye className="mt-0.5 h-4 w-4 shrink-0 text-amber-200" aria-hidden/><div className="min-w-0"><h3 id="policy-change-review-title" className="font-mono text-xs uppercase tracking-wider text-amber-100">Review policy changes · {review.changes.length}</h3><p className="mt-2 flex items-start gap-2 text-xs leading-5 text-amber-100/70"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden/>Saving applies this policy immediately to new authorization requests. Review the differences; you can restore a previous version from policy history.</p></div></div>
    <div className="mt-4 max-h-72 space-y-2 overflow-y-auto">{review.changes.map((change) => <div key={change.path} className="grid gap-2 border border-stone-800 bg-black/50 p-3 sm:grid-cols-[minmax(8rem,.6fr)_minmax(0,1fr)_minmax(0,1fr)]"><code className="break-all text-[10px] text-stone-400">{change.path}</code><div className="min-w-0"><span className="font-mono text-[9px] uppercase text-red-300/70">Before</span><p className="mt-1 break-all text-xs text-stone-500">{change.before}</p></div><div className="min-w-0"><span className="font-mono text-[9px] uppercase text-lime-300/70">After</span><p className="mt-1 break-all text-xs text-stone-200">{change.after}</p></div></div>)}</div>
    <label className="mt-4 flex cursor-pointer items-start gap-3 border-t border-amber-300/15 pt-4 text-xs leading-5 text-stone-300"><input type="checkbox" checked={reviewed} onChange={(event) => onReviewedChange(event.target.checked)} className="mt-0.5 h-4 w-4 accent-amber-200"/>I reviewed these changes. The candidate takes effect only after activation.</label>
  </section>;
}
