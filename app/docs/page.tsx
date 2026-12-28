import Link from "next/link";
export default function Docs() {
  return <main className="aurel-main mx-auto max-w-2xl space-y-5 px-6 py-16">
    <h1 className="aurel-display text-4xl">Aurels Community</h1>
    <p>Register an agent, activate a policy and inspect its decisions from the dashboard.</p>
    <nav aria-label="Community resources" className="flex flex-wrap gap-4 underline">
      <Link href="/dashboard">Dashboard</Link>
      <Link href="/onboarding/workspace">Create a workspace</Link>
      <a href="/api/openapi">API schema</a>
    </nav>
  </main>;
}
