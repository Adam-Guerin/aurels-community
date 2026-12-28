"use client";

import { useState } from "react";
import { History, Play } from "lucide-react";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";

interface PreviewResult {
  baseline_version: number | null;
  candidate_version: number;
  candidate_enabled: boolean;
  generated_at: string;
  impact: { sample_size: number; newly_matched: number; no_longer_matched: number; decision_changed: number; unchanged: number; warnings: string[] };
}

export function PolicyImpactPreview({ draft, apiKey }: { draft: string; apiKey: string }) {
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function preview() {
    setLoading(true); setError(null); setResult(null);
    let policy: unknown;
    try { policy = JSON.parse(draft); } catch { setError("Corrigez le JSON avant de lancer l’aperçu."); setLoading(false); return; }
    try {
      const response = await fetch("/api/v1/policies/impact", {
        method: "POST",
        headers: { "content-type": "application/json", ...apiKeyHeaders(apiKey.trim() || SESSION_AUTH_VALUE) },
        body: JSON.stringify(policy),
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error?.message ?? `Aperçu impossible (HTTP ${response.status}).`);
      setResult(data as PreviewResult);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Impossible de calculer l’effet sur l’historique."); }
    finally { setLoading(false); }
  }

  return <section aria-labelledby="policy-impact-title" className="mt-5 border border-sky-400/20 bg-sky-400/[.025] p-4 sm:p-5">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div className="flex items-start gap-3"><History className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" aria-hidden/><div><h3 id="policy-impact-title" className="font-mono text-xs uppercase tracking-wider text-sky-200">Aperçu sur l’historique</h3><p className="mt-2 max-w-2xl text-xs leading-5 text-stone-500">Rejoue le brouillon contre les 100 dernières requêtes d’autorisation disponibles et compare uniquement cette règle. Aucun verdict ou permis n’est créé.</p></div></div><button type="button" onClick={() => void preview()} disabled={loading} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 border border-sky-300/30 px-3 font-mono text-[10px] uppercase text-sky-100 hover:bg-sky-300/10 disabled:opacity-50"><Play className="h-3.5 w-3.5" aria-hidden/>{loading ? "Calcul…" : "Calculer l’aperçu"}</button></div>
    {error && <p role="alert" className="mt-4 border border-red-500/25 bg-red-500/5 p-3 text-xs text-red-200">{error}</p>}
    {result && <div className="mt-4" aria-live="polite"><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{[["Échantillon", result.impact.sample_size], ["Nouveaux matchs", result.impact.newly_matched], ["Matchs supprimés", result.impact.no_longer_matched], ["Verdict de règle modifié", result.impact.decision_changed]].map(([label, value]) => <div key={String(label)} className="border border-stone-800 bg-black/50 p-3"><p className="font-mono text-[9px] uppercase text-stone-600">{label}</p><p className="mt-1 font-mono text-xl text-stone-200">{value}</p></div>)}</div><div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-stone-500"><span>Version de départ : {result.baseline_version ?? "nouvelle règle"}</span><span>Brouillon : v{result.candidate_version}{result.candidate_enabled ? " · activé" : " · désactivé"}</span><time dateTime={result.generated_at}>Calculé {new Date(result.generated_at).toLocaleString()}</time></div>{!result.impact.sample_size && <p className="mt-3 text-xs text-amber-200">Aucune requête d’autorisation n’est disponible dans l’échantillon. Les compteurs ne prédisent pas l’effet en production.</p>}{result.impact.warnings.map((warning) => <p key={warning} className="mt-3 border-l border-amber-300/30 pl-3 text-xs leading-5 text-amber-100/70">{warning}</p>)}</div>}
  </section>;
}
