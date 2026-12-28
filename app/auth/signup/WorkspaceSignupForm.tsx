"use client";

import { useState } from "react";
import { Mail } from "lucide-react";
import { requestSupabaseWorkspaceSignup } from "@/lib/supabase/dashboard-auth";

const WORKSPACE_NAME_STORAGE_KEY = "aurels.pendingWorkspaceName";

export function WorkspaceSignupForm() {
  const [email, setEmail] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      window.sessionStorage.setItem(WORKSPACE_NAME_STORAGE_KEY, workspaceName.trim());
      await requestSupabaseWorkspaceSignup(email.trim(), `${window.location.origin}/auth/callback?next=%2Fonboarding%2Fworkspace`);
      setNotice("Consultez votre boîte mail pour confirmer l’adresse et continuer la création de l’espace.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’envoyer le lien de vérification.");
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit} className="space-y-5">
    <div>
      <label htmlFor="signup-workspace" className="mb-2 block text-sm font-medium text-stone-300">Nom de l’espace</label>
      <input id="signup-workspace" required minLength={2} maxLength={80} value={workspaceName} onChange={(event) => setWorkspaceName(event.target.value)} className="aurel-field w-full px-4 py-3" placeholder="Acme Finance" autoComplete="organization" />
    </div>
    <div>
      <label htmlFor="signup-email" className="mb-2 block text-sm font-medium text-stone-300">E-mail professionnel</label>
      <input id="signup-email" type="email" required maxLength={256} value={email} onChange={(event) => setEmail(event.target.value)} className="aurel-field w-full px-4 py-3" placeholder="vous@entreprise.com" autoComplete="email" />
    </div>
    {error && <p role="alert" className="border border-red-500/30 bg-red-950/20 p-3 text-sm text-red-200">{error}</p>}
    {notice && <p role="status" className="border border-emerald-500/30 bg-emerald-950/20 p-3 text-sm text-emerald-200">{notice}</p>}
    <button type="submit" disabled={busy} className="aurel-button flex w-full items-center justify-center gap-2 py-3 disabled:opacity-50">
      <Mail className="h-4 w-4" aria-hidden />{busy ? "Envoi du lien…" : "Vérifier mon e-mail"}
    </button>
    <p className="text-xs leading-5 text-stone-500">La création de l’espace et de sa clé administrateur intervient après vérification de l’e-mail. La clé ne sera affichée qu’une fois.</p>
  </form>;
}
