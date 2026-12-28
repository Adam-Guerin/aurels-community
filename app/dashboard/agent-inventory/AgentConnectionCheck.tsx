"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { IconSwap, SuccessCheck, TextSwap } from "@/app/components/design-system/motion/presentation";
import Link from "next/link";
import { Button, DecisionStatus, Field, Input, Status } from "@/app/components/design-system/primitives";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";
import { dashboardAuditDetailHref } from "@/lib/aurels/dashboard-overview";
import type { AurelsDecision } from "@/lib/aurels/types";

const proposal = (agentId: string) => ({
  agent: { id: agentId },
  action: { provider: "aurels", operation: "connection.check", category: "read", parameters: {} },
});
const isDecision = (value: unknown): value is AurelsDecision => value === "ALLOW" || value === "BLOCK" || value === "REQUIRE_APPROVAL";

export function AgentConnectionCheck({ agentId, rawKey }: { agentId: string; rawKey?: string }) {
  const [key, setKey] = useState(rawKey ?? "");
  const [showKey, setShowKey] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ id: string; decision: AurelsDecision } | null>(null);
  const requestBody = JSON.stringify(proposal(agentId)).replaceAll("'", "'\\''");
  const command = 'curl -sS "${AURELS_URL%/}/api/v1/authorize" -H "x-api-key: $AURELS_API_KEY" -H "Content-Type: application/json" --data ' + "'" + requestBody + "'";

  async function copy(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); setCopyStatus(label + " copied."); }
    catch { setCopyStatus("Clipboard unavailable. Select and copy the text manually."); }
  }

  async function check(send: boolean) {
    if (busy) return;
    setBusy(true); setNotice("");
    try {
      const params = new URLSearchParams({ agent_id: agentId, kind: "decision", limit: "1" });
      const response = send
        ? await fetch("/api/v1/authorize", {
          method: "POST", credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(12_000),
          headers: { "Content-Type": "application/json", "x-api-key": key.trim() },
          body: JSON.stringify(proposal(agentId)),
        })
        : await fetch("/api/v1/audit?" + params, { headers: apiKeyHeaders(SESSION_AUTH_VALUE), cache: "no-store", signal: AbortSignal.timeout(12_000) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error?.message ?? "Check the key and try again.");
      const id = send ? body?.audit_id : body?.events?.[0]?.id;
      const decision = send ? body?.decision : body?.events?.[0]?.result?.decision;
      if (!send && body?.events?.length === 0) {
        setNotice("No decision received yet. Run the command from your runtime, then check again.");
        return;
      }
      if (typeof id !== "string" || !isDecision(decision)) throw new Error("Aurels did not return a valid decision.");
      if (send) {
        const evidence = await fetch("/api/v1/audit/events/" + encodeURIComponent(id), {
          headers: apiKeyHeaders(SESSION_AUTH_VALUE), cache: "no-store", signal: AbortSignal.timeout(12_000),
        });
        const recorded = evidence.ok ? (await evidence.json()).event : null;
        if (recorded?.request?.agent?.id !== agentId) {
          throw new Error("The decision could not be verified in this workspace. Use the credential bound to this agent.");
        }
      }
      setResult({ id, decision });
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "The connection could not be verified. Try again.");
    } finally { setBusy(false); }
  }

  return <div className="au-stack">
    <p>Agent <code className="au-mono">{agentId}</code> is registered. Check that Aurels can record a decision for its credential.</p>
    <Field id="connection-key" label="Operator API key" hint={rawKey ? "Save this key securely now. Aurels will not show it again." : "Paste the credential bound to this agent to run a check here."}>
      <Input id="connection-key" type={showKey ? "text" : "password"} value={key} onChange={event => setKey(event.target.value)}
        readOnly={Boolean(rawKey)} autoComplete="off" spellCheck={false} aria-describedby="connection-key-message" />
    </Field>
    <div className="au-actions">
      <Button onClick={() => setShowKey(value => !value)}>{showKey ? "Hide key" : "Show key"}</Button>
      {rawKey && <Button onClick={() => void copy(rawKey, "Key")}>
        <IconSwap active={copyStatus === "Key copied."} idle={<Copy size={15} />} selected={<Check size={15} />} />
        <TextSwap state={copyStatus === "Key copied." ? "copied" : "idle"} labels={{ idle: "Copy key", copied: "Key copied" }} />
      </Button>}
      <Button variant="primary" onClick={() => void check(true)} disabled={busy || Boolean(result) || !key.trim()}>
        <TextSwap state={result ? "done" : busy ? "busy" : "idle"} labels={{ idle: "Run connection check", busy: "Checking…", done: "Check complete" }} />
      </Button>
    </div>
    <details>
      <summary>Run from your runtime</summary>
      <p className="au-muted">In Bash or a compatible shell, set AURELS_URL to this instance and AURELS_API_KEY to the bound key. Keep the key out of your source code.</p>
      <pre className="au-panel au-mono overflow-x-auto whitespace-pre-wrap break-all" tabIndex={0}>{command}</pre>
      <div className="au-actions">
        <Button onClick={() => void copy(command, "Command")}>Copy command</Button>
        <Button disabled={busy} onClick={() => void check(false)}>Check for a decision</Button>
      </div>
    </details>
    <p className="au-muted">The check requests authorization. It does not claim a permit or call an external tool.</p>
    {copyStatus && <p role="status">{copyStatus}</p>}
    {notice && <p role="status">{notice}</p>}
    {result && <div className="au-panel au-actions" role="status">
      <SuccessCheck /><Status tone="positive">Decision recorded</Status>
      <DecisionStatus decision={result.decision} />
      <Link className="au-link" href={dashboardAuditDetailHref(result.id)}>View decision</Link>
    </div>}
  </div>;
}

