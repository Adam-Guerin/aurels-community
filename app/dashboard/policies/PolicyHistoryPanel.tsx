"use client";

import { useState } from "react";
import { History, RotateCcw } from "lucide-react";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";
import type { AurelsPolicy } from "@/lib/aurels/types";

interface PolicyVersion {
  id: number;
  policy_id: string;
  version: number;
  operation: "created" | "updated" | "deleted";
  document: AurelsPolicy;
  changed_at: string;
}

function errorMessage(body: unknown, fallback: string) {
  if (body && typeof body === "object" && "error" in body) {
    const error = body.error;
    if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  }
  return fallback;
}

export function PolicyHistoryPanel({ policy, apiKey, onStaged }: { policy: AurelsPolicy; apiKey: string; onStaged: (sourceVersion: number) => void }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState<number | null>(null);
  const [versions, setVersions] = useState<PolicyVersion[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    if (open) { setOpen(false); return; }
    setOpen(true);
    setLoading(true);
    setError(null);
    try {
      const auth = apiKey.trim() || SESSION_AUTH_VALUE;
      const response = await fetch(`/api/v1/policies/${encodeURIComponent(policy.id)}/history`, { headers: apiKeyHeaders(auth), cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorMessage(body, `Could not load policy history (HTTP ${response.status}).`));
      setVersions(Array.isArray(body.versions) ? body.versions : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load policy history.");
    } finally { setLoading(false); }
  };

  const restore = async (version: number) => {
    if (!window.confirm(`Stage version ${version} of “${policy.name}” for shadow review? Live decisions will not change until you activate the candidate.`)) return;
    setRestoring(version);
    setError(null);
    try {
      const auth = apiKey.trim() || SESSION_AUTH_VALUE;
      const response = await fetch(`/api/v1/policies/${encodeURIComponent(policy.id)}/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...apiKeyHeaders(auth) },
        body: JSON.stringify({ version }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorMessage(body, `Could not restore policy version (HTTP ${response.status}).`));
      onStaged(version);
      setNotice(`Version ${version} staged. The live policy remains unchanged until activation.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not restore this policy version.");
    } finally { setRestoring(null); }
  };

  return <div className="mt-2">
    <button type="button" onClick={() => void load()} aria-expanded={open} aria-controls={`policy-history-${policy.id}`} className="inline-flex min-h-10 items-center gap-2 border border-stone-700 px-3 text-xs text-stone-300 hover:border-sky-300/40 hover:text-sky-200"><History className="h-3.5 w-3.5"/>{open ? "Hide history" : "Version history"}</button>
    {open && <div id={`policy-history-${policy.id}`} className="mt-3 border border-stone-800 bg-black/60 p-4">
      <h3 className="font-mono text-[10px] uppercase tracking-wider text-stone-400">Saved versions · latest 100</h3>
      {error && <p role="alert" className="mt-3 text-xs text-amber-200">{error}</p>}
      {notice && <p role="status" className="mt-3 text-xs text-emerald-200">{notice}</p>}
      {loading ? <p role="status" className="mt-3 text-xs text-stone-500">Loading policy history…</p> : versions.length === 0 ? <p className="mt-3 text-xs text-stone-500">No version history is available for this policy.</p> : <ol className="mt-3 space-y-3">{versions.map((entry) => <li key={entry.id} className="border-l border-stone-700 pl-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-mono text-xs text-stone-200">v{entry.version} · {entry.operation}</p><time className="text-[10px] text-stone-600" dateTime={entry.changed_at}>{new Date(entry.changed_at).toLocaleString()}</time></div><p className="mt-1 text-xs text-stone-400">{entry.document.name} · {entry.document.decision} · {entry.document.enabled ? "enabled" : "disabled"}</p><details className="mt-2"><summary className="cursor-pointer text-[10px] text-stone-500 hover:text-stone-300">View saved policy</summary><pre className="mt-2 max-h-64 overflow-auto border border-stone-800 bg-black p-3 text-[10px] leading-4 text-stone-400">{JSON.stringify(entry.document, null, 2)}</pre></details>{entry.operation !== "deleted" && entry.version !== policy.version && <button type="button" onClick={() => void restore(entry.version)} disabled={restoring !== null} className="mt-2 inline-flex min-h-9 items-center gap-2 border border-sky-400/30 px-3 text-[10px] uppercase tracking-wide text-sky-200 hover:bg-sky-400/10 disabled:opacity-40"><RotateCcw className="h-3 w-3"/>{restoring === entry.version ? "Staging…" : `Stage restore v${entry.version}`}</button>}</li>)}</ol>}
      {versions.length >= 100 && <p className="mt-3 text-[10px] text-stone-600">Showing the 100 most recent saved versions.</p>}
    </div>}
  </div>;
}
