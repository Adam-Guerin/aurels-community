"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Clipboard, Loader2, ShieldCheck } from "lucide-react";
import { storeSessionAuth } from "@/app/dashboard/api-key";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";

const WORKSPACE_NAME_STORAGE_KEY = "aurels.pendingWorkspaceName";
type ProvisionResult = { success?: boolean; workspace_id?: string; api_key?: string; error?: string };

export function WorkspaceProvisioning({ enabled }: { enabled: boolean }) {
  const [workspaceName, setWorkspaceName] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setWorkspaceName(window.sessionStorage.getItem(WORKSPACE_NAME_STORAGE_KEY) ?? "");
    void createBrowserSupabaseClient().auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) setError("La session de vérification n’est plus disponible. Recommencez depuis la page de création.");
      else if (data.session?.access_token) setAccessToken(data.session.access_token);
      else setError("Ouvrez le lien de vérification reçu par e-mail sur ce navigateur, puis réessayez.");
    }).catch(() => setError("Impossible de vérifier la session. Recommencez depuis la page de création."));
  }, []);

  async function provision(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken) { setError("Vérifiez d’abord votre adresse e-mail avec le lien reçu."); return; }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/workspace/provision", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ workspace_name: workspaceName }),
      });
      const result = await response.json() as ProvisionResult;
      if (!response.ok || result.success !== true || !result.workspace_id || !result.api_key) {
        throw new Error(result.error ?? "La création de l’espace a échoué.");
      }

      // Keep the one-time secret only in component memory; never persist it in storage or a URL.
      setApiKey(result.api_key);
      setWorkspaceId(result.workspace_id);
      window.sessionStorage.removeItem(WORKSPACE_NAME_STORAGE_KEY);

      const sessionResponse = await fetch("/api/auth/supabase/session", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ workspace_id: result.workspace_id }),
      });
      const session = await sessionResponse.json() as { success?: boolean; csrf_token?: string; error?: string };
      if (!sessionResponse.ok || session.success !== true || typeof session.csrf_token !== "string") {
        throw new Error(session.error ?? "L’espace est créé, mais la connexion au dashboard a échoué. Copiez la clé et reconnectez-vous.");
      }
      storeSessionAuth(session.csrf_token);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La création de l’espace a échoué.");
    } finally {
      setBusy(false);
    }
  }

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(apiKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch { setError("La copie automatique a échoué. Sélectionnez et copiez la clé manuellement."); }
  }

  if (!enabled) return <div className="aurel-panel p-8"><h1 className="text-xl font-semibold text-white">Création autonome indisponible</h1><p className="mt-3 text-sm leading-6 text-stone-400">La création d’espace n’est pas ouverte sur cette instance Aurels.</p><Link href="/auth/signup" className="aurel-button mt-6 inline-flex px-5 py-3">Retour</Link></div>;

  if (apiKey) return <section className="aurel-panel space-y-6 p-8">
    <div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 text-lime-300" aria-hidden /><div><h1 className="text-xl font-semibold text-white">Votre espace est prêt</h1><p className="mt-2 text-sm leading-6 text-stone-400">L’accès administrateur a été créé. Cette clé secrète ne pourra plus être affichée après avoir quitté cette page.</p></div></div>
    <div><label htmlFor="workspace-admin-key" className="mb-2 block text-xs uppercase tracking-wider text-stone-400">Clé API administrateur · à conserver maintenant</label><input id="workspace-admin-key" type="password" readOnly value={apiKey} onFocus={(event) => event.currentTarget.select()} className="aurel-field w-full px-4 py-3 font-mono text-xs" /></div>
    <div className="flex flex-wrap gap-3"><button type="button" onClick={() => { const input = document.getElementById("workspace-admin-key") as HTMLInputElement | null; if (input) input.type = input.type === "password" ? "text" : "password"; }} className="aurel-button-ghost px-4 py-3 text-xs">Afficher / masquer</button><button type="button" onClick={() => void copyKey()} className="aurel-button-ghost inline-flex items-center gap-2 px-4 py-3 text-xs">{copied ? <Check className="h-4 w-4" aria-hidden /> : <Clipboard className="h-4 w-4" aria-hidden />}{copied ? "Clé copiée" : "Copier la clé"}</button><Link href="/dashboard" className="aurel-button ml-auto inline-flex items-center px-5 py-3 text-xs">Ouvrir le dashboard</Link></div>
    <p className="break-all font-mono text-[10px] text-stone-600">Workspace · {workspaceId}</p>
    {error && <div className="space-y-3"><p role="alert" className="text-sm text-amber-200">{error}</p><Link href="/auth/login" className="text-sm text-lime-200 underline underline-offset-4">Se connecter pour récupérer l’accès à cet espace</Link></div>}
  </section>;

  return <form onSubmit={provision} className="aurel-panel space-y-5 p-8">
    <div><p className="aurel-kicker mb-3">E-mail confirmé</p><h1 className="text-xl font-semibold text-white">Finaliser votre espace</h1><p className="mt-2 text-sm leading-6 text-stone-400">Le premier membre reçoit le rôle administrateur. Une clé d’administration sera émise une seule fois.</p></div>
    <div><label htmlFor="workspace-name" className="mb-2 block text-sm font-medium text-stone-300">Nom de l’espace</label><input id="workspace-name" required minLength={2} maxLength={80} value={workspaceName} onChange={(event) => setWorkspaceName(event.target.value)} className="aurel-field w-full px-4 py-3" autoComplete="organization" /></div>
    {!accessToken && !error && <p role="status" className="text-xs text-stone-500"><Loader2 className="mr-2 inline h-3.5 w-3.5 animate-spin" aria-hidden />Vérification de votre session…</p>}
    {error && <p role="alert" className="border border-red-500/30 bg-red-950/20 p-3 text-sm text-red-200">{error}</p>}
    <button type="submit" disabled={busy || !accessToken || workspaceName.trim().length < 2} className="aurel-button flex w-full items-center justify-center gap-2 py-3 disabled:opacity-50">{busy ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Création en cours…</> : "Créer mon espace"}</button>
    <Link href="/auth/signup" className="block text-center text-xs text-stone-500 underline underline-offset-4">Recommencer la vérification par e-mail</Link>
  </form>;
}
