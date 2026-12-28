"use client";

import { ErrorFeedback, SuccessCheck, TextSwap } from "@/app/components/design-system/motion/presentation";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, KeyRound, Mail } from "lucide-react";
import { storeSessionAuth } from "@/app/dashboard/api-key";
import { requestSupabaseDashboardMagicLink, requestSupabaseDashboardSso } from "@/lib/supabase/dashboard-auth";
import { AurelAuthHeader } from "@/app/components/AurelPublicShell";

export function LoginForm() {
  const router = useRouter();
  const [isApiKeyLoading, setIsApiKeyLoading] = useState(false);
  const [isMagicLinkLoading, setIsMagicLinkLoading] = useState(false);
  const [isSsoLoading, setIsSsoLoading] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [email, setEmail] = useState("");
  const [ssoDomain, setSsoDomain] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const callbackUrl = () => `${window.location.origin}/auth/callback${new URLSearchParams(window.location.search).get("next") === "/admin" ? "?next=/admin" : ""}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setIsApiKeyLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ api_key: apiKey }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Invalid API key");
      if (typeof data.csrf_token !== "string") throw new Error("Login did not return a CSRF token");
      storeSessionAuth(data.csrf_token);
      router.replace("/dashboard");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid API key");
    } finally {
      setIsApiKeyLoading(false);
    }
  };

  const handleSso = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setIsSsoLoading(true);
    try {
      await requestSupabaseDashboardSso(ssoDomain, callbackUrl());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to start enterprise SSO");
      setIsSsoLoading(false);
    }
  };

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setIsMagicLinkLoading(true);

    try {
      await requestSupabaseDashboardMagicLink(email, callbackUrl());
      setNotice("Check your email for the secure sign-in link.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to send magic link");
    } finally {
      setIsMagicLinkLoading(false);
    }
  };

  return (
    <div className="aurel-bg min-h-screen">
      <AurelAuthHeader />
      <main id="aurel-auth-main" tabIndex={-1} className="flex items-center justify-center p-4 py-10 sm:py-12">
      <div className="w-full max-w-md">
        <div className="mb-6">
          <h1 className="text-3xl font-bold tracking-tight">Sign in to Aurels</h1>
          <p className="mt-2 text-stone-300">
            Sign in with your workspace identity. Agent integrations still use scoped API keys.
          </p>
        </div>

        <div className="aurel-panel p-5 sm:p-8">
          <form onSubmit={handleMagicLink} className="space-y-5">
            {error && (
              <ErrorFeedback message={error} className="border border-red-500/30 bg-red-950/20 px-4 py-3 text-sm text-red-400" />
            )}
            {notice && (
              <div role="status" className="border border-emerald-500/30 bg-emerald-950/20 px-4 py-3 text-sm text-emerald-300">
                <SuccessCheck /> {notice}
              </div>
            )}

            <div>
              <label htmlFor="email" className="mb-2 block text-sm font-medium text-stone-400">
                Work email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="aurel-field w-full px-4 py-3 placeholder-zinc-500"
                placeholder="ops@example.com"
              />
            </div>

            <button
              type="submit"
              disabled={isMagicLinkLoading}
              className="aurel-button flex w-full items-center justify-center gap-2 py-3 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Mail className="h-4 w-4" />
              <TextSwap state={isMagicLinkLoading ? "pending" : "idle"} labels={{ pending: "Sending link…", idle: "Email secure link" }} />
            </button>
          </form>

          <div className="my-6 border-t border-[#514273]" />

          <form onSubmit={handleSso} className="space-y-5">
            <div>
              <label htmlFor="sso-domain" className="mb-2 block text-sm font-medium text-stone-400">
                Company domain
              </label>
              <input
                id="sso-domain"
                type="text"
                required
                value={ssoDomain}
                onChange={(e) => setSsoDomain(e.target.value)}
                className="aurel-field w-full px-4 py-3 placeholder-zinc-500"
                placeholder="acme.com"
                autoCapitalize="none"
                autoCorrect="off"
              />
            </div>

            <button
              type="submit"
              disabled={isSsoLoading}
              className="aurel-button-ghost flex w-full items-center justify-center gap-2 py-3 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Building2 className="h-4 w-4" />
              {isSsoLoading ? "Redirecting…" : "Continue with SSO"}
            </button>
          </form>

          <div className="my-6 border-t border-[#514273]" />

          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label htmlFor="api-key" className="mb-2 block text-sm font-medium text-stone-400">
                Workspace API key
              </label>
              <input
                id="api-key"
                type="password"
                required
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="aurel-field w-full px-4 py-3 placeholder-zinc-500"
                placeholder="ig_live_..."
              />
            </div>

            <button
              type="submit"
              disabled={isApiKeyLoading}
              className="aurel-button-ghost flex w-full items-center justify-center gap-2 py-3 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" />
              <TextSwap state={isApiKeyLoading ? "pending" : "idle"} labels={{ pending: "Signing in…", idle: "Sign in with API key" }} />
            </button>
          </form>
        </div>
        <p className="mt-5 text-sm text-stone-300">
          New to Aurels?{" "}
          <Link href={process.env.NEXT_PUBLIC_AURELS_COMMUNITY === "1" ? "/docs" : "/support"} className="aurel-link font-medium">
            Request pilot access
          </Link>
        </p>
        {process.env.NEXT_PUBLIC_AURELS_COMMUNITY !== "1" && <p className="mt-3 text-sm text-stone-300">Want to see the workspace first? <Link href="/dashboard-demo" className="aurel-link font-medium">Explore the dashboard demo</Link></p>}
      </div>
      </main>
    </div>
  );
}
