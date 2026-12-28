import Link from "next/link";
import type { ReactNode } from "react";
import { Mail, Scale, ShieldCheck } from "lucide-react";
import { AurelBrandMark } from "./AurelBrandMark";
import { PublicNavbar } from "./PublicNavbar";

export function AurelPublicHeader({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="border-b border-stone-800/80 py-12 md:py-16">
      <div className="aurel-shell">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)] lg:items-end lg:gap-8">
          <div>
            <div className="aurel-kicker mb-4">{eyebrow}</div>
            <h1 className="aurel-title max-w-4xl text-4xl md:text-6xl">{title}</h1>
          </div>
          <div className="max-w-2xl text-lg leading-8 text-stone-400">{children}</div>
        </div>
      </div>
    </section>
  );
}

const community = process.env.NEXT_PUBLIC_AURELS_COMMUNITY === "1";

function CommunityNav() {
  return <nav aria-label="Community navigation" className="aurel-shell flex flex-wrap gap-5 py-6">
    <Link href="/dashboard" className="aurel-public-brand"><AurelBrandMark className="h-6 w-6" />Aurels Community</Link>
    <Link href="/auth/login" className="aurel-link">Sign in</Link>
    <Link href="/docs" className="aurel-link">Docs</Link>
  </nav>;
}

export function AurelPublicMain({ children }: { children: ReactNode }) {
  if (community) return <>
    <a href="#aurel-public-main" className="au-skip aurel-public-skip">Skip to content</a>
    <CommunityNav />
    <main id="aurel-public-main" className="aurel-main" tabIndex={-1}>{children}</main>
  </>;
  return (
    <>
      <a href="#aurel-public-main" className="au-skip aurel-public-skip">Skip to content</a>
      <PublicNavbar />
      <main id="aurel-public-main" className="aurel-main" tabIndex={-1}>{children}</main>
      <footer className="aurel-public-footer border-t border-stone-800/80 py-12 md:py-16">
        <div className="aurel-shell">
          <div className="grid gap-10 border-b border-stone-800/80 pb-10 sm:grid-cols-2 lg:grid-cols-[1.35fr_1fr_1fr_1fr]">
            <div>
              <div className="aurel-public-brand mb-4"><AurelBrandMark className="h-6 w-6" /><span>AURELS<b>.</b></span></div>
              <p className="max-w-xs text-sm leading-6">The open infrastructure for trusted AI agents.</p>
            </div>
            <div>
              <div className="mb-4 font-mono text-xs font-semibold uppercase tracking-wider text-stone-300">Product</div>
              <div className="grid gap-2 text-sm">
                <Link href="/capabilities" className="transition-colors hover:text-stone-200">Capabilities</Link>
                <Link href="/use-cases" className="transition-colors hover:text-stone-200">Use cases</Link>
                <Link href="/platform" className="transition-colors hover:text-stone-200">Platform and architecture</Link>
                <Link href="/plugins" className="transition-colors hover:text-stone-200">Plugins</Link>
                <Link href="/certification" className="transition-colors hover:text-stone-200">Certification</Link>
                <Link href="/pricing" className="transition-colors hover:text-stone-200">Pricing</Link>
                <Link href="/playground" className="transition-colors hover:text-stone-200">Live playground</Link>
                <Link href="/dashboard-demo" className="transition-colors hover:text-stone-200">Dashboard demo</Link>
              </div>
            </div>
            <div>
              <div className="mb-4 font-mono text-xs font-semibold uppercase tracking-wider text-stone-300">Resources</div>
              <div className="grid gap-2 text-sm">
                <Link href="/docs" className="transition-colors hover:text-stone-200">Documentation</Link>
                <Link href="/api-reference" className="transition-colors hover:text-stone-200">API reference</Link>
                <Link href="/benchmark" className="transition-colors hover:text-stone-200">Benchmark</Link>
                <Link href="/security" className="transition-colors hover:text-stone-200">Security</Link>
                <Link href="/status" className="transition-colors hover:text-stone-200">Status</Link>
                <Link href="/changelog" className="transition-colors hover:text-stone-200">Changelog</Link>
              </div>
            </div>
            <div>
              <div className="mb-4 font-mono text-xs font-semibold uppercase tracking-wider text-stone-300">Company</div>
              <div className="grid gap-2 text-sm">
                <Link href="/startup" className="transition-colors hover:text-stone-200">Startup</Link>
                <Link href="/presse" className="transition-colors hover:text-stone-200">Press</Link>
                <Link href="/support" className="transition-colors hover:text-stone-200">Support</Link>
                <Link href="/contact" className="transition-colors hover:text-stone-200">Request a demo</Link>
                <Link href="/mentions-legales" className="inline-flex items-center gap-1.5 transition-colors hover:text-stone-200"><Scale className="h-3.5 w-3.5" />Legal notice</Link>
                <Link href="/politique-de-confidentialite" className="inline-flex items-center gap-1.5 transition-colors hover:text-stone-200"><ShieldCheck className="h-3.5 w-3.5" />Privacy</Link>
                <Link href="/terms" className="transition-colors hover:text-stone-200">Terms</Link>
                <Link href="/dpa" className="transition-colors hover:text-stone-200">Data processing</Link>
                <Link href="/cookies" className="transition-colors hover:text-stone-200">Cookies</Link>
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-3 pt-6 font-mono text-xs tracking-wide sm:flex-row sm:items-center sm:justify-between">
            <span>© {new Date().getFullYear()} Aurels</span>
            <Link href="mailto:aurels.dev@gmail.com" className="inline-flex items-center gap-1.5 transition-colors hover:text-stone-300"><Mail className="h-3.5 w-3.5" />Contact aurels.dev@gmail.com</Link>
          </div>
        </div>
      </footer>
    </>
  );
}

export function AurelAuthHeader() {
  return <>
    <a href="#aurel-auth-main" className="au-skip aurel-public-skip">Skip to content</a>
    {community ? <CommunityNav /> : <PublicNavbar />}
  </>;
}

export function AurelGridSection({ children }: { children: ReactNode }) {
  return (
    <section className="border-b border-stone-800/80 py-12">
      <div className="aurel-shell">{children}</div>
    </section>
  );
}

