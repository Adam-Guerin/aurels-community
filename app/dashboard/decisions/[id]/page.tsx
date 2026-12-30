"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { WorkspaceFrame } from "@/app/components/design-system/workspace-frame";
import { Timeline } from "@/app/components/design-system/data";
import { Button, DecisionStatus, PageHeading, Panel, Status, SurfaceState } from "@/app/components/design-system/primitives";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";
import type { AuditEventSummary } from "@/lib/aurels/audit";
import { describeDecisionTrace, type DecisionTraceEvidence } from "@/lib/aurels/decision-trace";

type Verification = { valid: boolean; verified_events?: number; error?: string };

function EvidenceField({ label, value }: { label: string; value: string | number | undefined }) {
  return <div><dt>{label}</dt><dd>{value ?? "—"}</dd></div>;
}

export default function DecisionDetailPage() {
  const params = useParams<{ id: string }>();
  const [event, setEvent] = useState<AuditEventSummary | null>(null);
  const [trace, setTrace] = useState<DecisionTraceEvidence | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/v1/audit/events/${encodeURIComponent(params.id)}?trace=1`, { headers: apiKeyHeaders(SESSION_AUTH_VALUE), cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body?.error?.message ?? `Unable to load this decision (HTTP ${response.status}).`);
        if (controller.signal.aborted) return;
        setEvent(body.event as AuditEventSummary);
        setTrace(body.trace ?? null);
        setError(null);
      }).catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load this decision."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [params.id]);

  async function verifyChain() {
    setVerifying(true);
    setVerification(null);
    try {
      const response = await fetch("/api/v1/audit/verify", { method: "POST", headers: { "Content-Type": "application/json", ...apiKeyHeaders(SESSION_AUTH_VALUE) }, body: "{}", cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error?.message ?? `Verification unavailable (HTTP ${response.status}).`);
      setVerification(body as Verification);
    } catch (cause) {
      setVerification({ valid: false, error: cause instanceof Error ? cause.message : "Verification unavailable." });
    } finally { setVerifying(false); }
  }

  const lifecycle = event ? describeDecisionTrace(event.result.decision, trace) : null;
  const rationale = trace?.approval?.rationale ?? event?.approval?.rationale;
  const blockingRules = event?.result.decision === "BLOCK"
    ? event.result.matched_policies.filter(policy => policy.decision === "BLOCK")
    : [];
  const riskSignals = event?.result.risk_factors ?? [];
  const decisionReasons = event?.result.reasons.filter(reason => !riskSignals.includes(reason)) ?? [];

  return <WorkspaceFrame page="Decision inspector">
    <PageHeading title="Decision inspector" description="Trace the recorded action, authorization outcome and audit evidence."
      actions={<Link href="/dashboard/decisions" className="au-button"><ArrowLeft size={16} aria-hidden="true" /> All decisions</Link>} />
    <div className="au-stack">
      {loading && <SurfaceState kind="loading" title="Loading the audit record" />}
      {error && <SurfaceState kind="error" title="Decision unavailable" detail={error} />}
      {event && lifecycle && <>
        <Panel title="Decision summary" description={`Authorization record #${event.sequence}`} action={<DecisionStatus decision={event.result.decision} />}>
          <div className="au-summary-lead"><strong>{event.request.action.provider}.{event.request.action.operation}</strong>
            <p>{event.request.agent.name || event.request.agent.id} · Risk {event.result.risk_score} / 100</p></div>
        </Panel>
        <div className="au-split">
          <Panel title="Authorization trace">
            <Timeline items={[
              { id: "proposal", title: "Action recorded", detail: event.request.action.category, tone: "accent" },
              { id: "policy", title: "Policy evaluated", detail: event.result.matched_policies.length
                ? event.result.matched_policies.map(policy => `${policy.name} · v${policy.version}`).join(", ")
                : "No policy matched.", tone: "accent" },
              { id: "verdict", title: "Authorization decision", detail: <DecisionStatus decision={event.result.decision} /> },
              { id: "approval", title: "Human review", detail: <>{lifecycle.approval}
                {trace?.approval?.status === "PENDING" && <> · <Link className="au-link" href="/dashboard/approvals">Open approvals</Link></>}
              </> },
              { id: "permit", title: "Execution permit", detail: <>{lifecycle.permit}
                {trace?.permit?.consumed_at && <> · <time dateTime={trace.permit.consumed_at}>{new Date(trace.permit.consumed_at).toLocaleString()}</time></>}
                {trace?.permit && !trace.permit.consumed_at && <> · Expiry <time dateTime={trace.permit.expires_at}>{new Date(trace.permit.expires_at).toLocaleString()}</time></>}
              </> },
              { id: "outcome", title: "External execution", detail: <>{lifecycle.outcome}
                {lifecycle.outcome === "Execution outcome unknown" && <p className="au-muted">A permit claim records authorization to dispatch. This view has no linked provider result.</p>}
              </> },
            ]} />
            {trace?.unavailable && <p role="status" className="au-muted">Some review or permit evidence is unavailable.</p>}
            {blockingRules.length > 0 && <div className="au-evidence-notes"><h3>Blocking rules</h3>
              <ul>{blockingRules.map(policy => <li key={policy.id}>{policy.name} · v{policy.version}</li>)}</ul>
            </div>}
            <div className="au-evidence-notes"><h3>Decision reasons</h3>
              {decisionReasons.length ? <ul>{decisionReasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul> : <p>No additional reason provided.</p>}
            </div>
            {riskSignals.length > 0 && <div className="au-evidence-notes"><h3>Risk signals</h3>
              <ul>{riskSignals.map((signal, index) => <li key={index}>{signal}</li>)}</ul>
            </div>}
          </Panel>
          <Panel title="Evidence">
            <dl className="au-evidence">
              <EvidenceField label="Environment" value={event.request.agent.environment} />
              <EvidenceField label="Agent ID" value={event.request.agent.id} />
              {rationale && <EvidenceField label="Review justification" value={rationale} />}
              <EvidenceField label="Recorded (UTC)" value={new Date(event.created_at).toLocaleString("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} />
              <EvidenceField label="Event ID" value={event.id} />
            </dl>
          </Panel>
        </div>
        <Panel title="Audit integrity" description="Verify the stored authorization hash chain for this workspace."
          action={<div className="au-actions">
            <a className="au-button" href={`/api/v1/audit/events/${encodeURIComponent(event.id)}?format=evidence`}>Export evidence</a>
            <Button variant="primary" disabled={verifying} onClick={verifyChain}><RefreshCw size={16} aria-hidden="true" /> Verify chain</Button>
          </div>}>
          <dl className="au-evidence">
            <EvidenceField label="Event hash" value={event.hash} />
            <EvidenceField label="Previous hash" value={event.previous_hash} />
          </dl>
          {verification && <div role="status" className="au-space-top"><Status tone={verification.valid ? "positive" : "critical"}>
            {verification.valid ? `Chain valid · ${verification.verified_events ?? 0} events verified` : verification.error ?? "Audit chain verification failed"}
          </Status></div>}
        </Panel>
      </>}
    </div>
  </WorkspaceFrame>;
}
