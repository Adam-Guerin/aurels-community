import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import type { ApiKeyRole } from "@/types";

export interface DashboardAuthExchange {
  success: true;
  workspace_id: string;
  role: ApiKeyRole;
  csrf_token: string;
  expires_at?: string;
}

export async function requestSupabaseDashboardMagicLink(
  email: string,
  emailRedirectTo: string
): Promise<{ ok: true }> {
  const supabase = createBrowserSupabaseClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    // Aurels is invite-only: do not turn a public login form into sign-up.
    options: { emailRedirectTo, shouldCreateUser: false },
  });
  if (error) throw new Error(error.message);
  return { ok: true };
}

/** Starts opt-in email-confirmed account creation for workspace self-service. */
export async function requestSupabaseWorkspaceSignup(email: string, emailRedirectTo: string): Promise<{ ok: true }> {
  const supabase = createBrowserSupabaseClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo, shouldCreateUser: true },
  });
  if (error) throw new Error(error.message);
  return { ok: true };
}

async function exchangeSupabaseMagicLinkSession(currentUrl: string): Promise<string> {
  const supabase = createBrowserSupabaseClient();
  const url = new URL(currentUrl);
  const code = url.searchParams.get("code");
  if (code && typeof window !== "undefined") {
    // Supabase's browser client initializes from the callback URL. It removes
    // the code after a successful PKCE exchange and then persists the session.
    const initialized = await supabase.auth.getSession();
    if (!new URL(window.location.href).searchParams.has("code")) {
      if (initialized.error) throw new Error(initialized.error.message);
      if (!initialized.data.session?.access_token) throw new Error("Supabase session was not found");
      return initialized.data.session.access_token;
    }
  }
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw new Error(error.message);
  }
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(error.message);
  if (!data.session?.access_token) throw new Error("Supabase session was not found");
  return data.session.access_token;
}

/** Exchanges a signup link without requiring a workspace membership first. */
export async function completeSupabaseWorkspaceSignup(currentUrl: string): Promise<void> {
  await exchangeSupabaseMagicLinkSession(currentUrl);
}

/** Starts the Supabase SAML SSO flow configured for the supplied company domain. */
export async function requestSupabaseDashboardSso(domain: string, redirectTo: string): Promise<{ ok: true }> {
  const normalizedDomain = domain.trim().toLowerCase().replace(/^@/, "");
  if (!normalizedDomain || normalizedDomain.includes("/") || !normalizedDomain.includes(".")) {
    throw new Error("Enter a valid company domain, for example acme.com");
  }
  const supabase = createBrowserSupabaseClient();
  const { error } = await supabase.auth.signInWithSSO({
    domain: normalizedDomain,
    options: { redirectTo },
  });
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function completeSupabaseDashboardAuth(currentUrl: string): Promise<DashboardAuthExchange> {
  const accessToken = await exchangeSupabaseMagicLinkSession(currentUrl);

  const response = await fetch("/api/auth/supabase/session", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({}),
  });
  const body = (await response.json().catch(() => null)) as Partial<DashboardAuthExchange> & { error?: string } | null;
  if (!response.ok || body?.success !== true || typeof body.csrf_token !== "string") {
    throw new Error(body?.error ?? "Unable to create dashboard session");
  }
  return body as DashboardAuthExchange;
}

/** Removes the browser-held Supabase session during dashboard logout. */
export async function signOutSupabaseDashboard(): Promise<void> {
  const supabase = createBrowserSupabaseClient();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) throw new Error(error.message);
}
