import Link from "next/link";
import { KeyRound, Mail, ShieldCheck } from "lucide-react";
import { AurelAuthHeader } from "@/app/components/AurelPublicShell";
import { WorkspaceSignupForm } from "@/app/auth/signup/WorkspaceSignupForm";
import { isWorkspaceSelfServeEnabled } from "@/lib/self-serve";

export const dynamic = "force-dynamic";

export default function SignupPage() {
  const selfServeEnabled = isWorkspaceSelfServeEnabled();
  return (
    <div className="aurel-bg min-h-screen">
      <AurelAuthHeader />
      <main id="aurel-auth-main" tabIndex={-1} className="flex items-center justify-center p-4 py-10 sm:py-12">
      <div className="w-full max-w-md">
        <div className="mb-6">
          <h1 lang={selfServeEnabled ? "fr" : undefined} className="text-3xl font-bold tracking-tight">{selfServeEnabled ? "Créez votre espace Aurels" : "Get private beta access"}</h1>
        </div>

        <div className="aurel-panel p-5 sm:p-8">
          {selfServeEnabled ? <>
            <div className="mb-6 flex items-start gap-3 border border-lime-500/25 bg-lime-500/5 p-4">
              <ShieldCheck className="mt-0.5 h-5 w-5 flex-shrink-0 text-lime-300" />
              <p className="text-sm leading-6 text-stone-300">Confirmez votre adresse e-mail pour créer un espace isolé et recevoir un accès administrateur.</p>
            </div>
            <WorkspaceSignupForm />
            <Link href="/auth/login" className="aurel-button-ghost mt-4 flex items-center justify-center gap-2 py-3"><Mail className="h-4 w-4" />J’ai déjà un compte</Link>
          </> : <>
            <div className="mb-6 flex items-start gap-3 border border-amber-500/30 bg-amber-500/10 p-4">
              <ShieldCheck className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-300" />
              <p className="text-sm leading-6 text-amber-100/75">Dashboard identity uses Supabase Auth. Your email must be linked to a workspace member before the secure sign-in link can open the dashboard.</p>
            </div>
            <div className="space-y-3">
              <Link href="/auth/login" className="aurel-button flex items-center justify-center gap-2 py-3"><Mail className="h-4 w-4" />Sign in with email</Link>
              <Link href="/support" className="aurel-button-ghost flex items-center justify-center gap-2 py-3"><KeyRound className="h-4 w-4" />Request pilot access</Link>
            </div>
          </>}
        </div>

        <p className="mt-6 text-sm text-stone-300">
          Workspace admins can keep API keys for agent integrations while operators use first-party dashboard identity.
        </p>
      </div>
      </main>
    </div>
  );
}
