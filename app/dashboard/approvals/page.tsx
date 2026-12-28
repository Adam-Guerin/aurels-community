"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { WorkspaceFrame } from "@/app/components/design-system/workspace-frame";
import { Button, Field, PageHeading, Panel, Status, SurfaceState, TextArea } from "@/app/components/design-system/primitives";
import { dashboardAuditDetailHref } from "@/lib/aurels/dashboard-overview";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";
import { formatApprovalAge } from "@/lib/aurels/approval-age";
import type { projectApprovalReview } from "@/lib/aurels/approval-review";
import type { ApprovalStatus } from "@/lib/aurels/types";
import "./review.css";

type ApprovalView = "PENDING" | "RESOLVED";
interface ApprovalItem {
  id: string; audit_event_id: string; status: ApprovalStatus; created_at: string;
  resolved_at?: string | null; resolved_by?: string | null; rationale?: string | null;
  review?: ReturnType<typeof projectApprovalReview> | null;
}
interface ApprovalPage {
  approvals: ApprovalItem[];
  pagination: { limit: number; has_more: boolean; next_cursor: string | null };
  capabilities: { can_resolve: boolean };
}
const initialPage: ApprovalPage = { approvals: [], pagination: { limit: 25, has_more: false, next_cursor: null }, capabilities: { can_resolve: false } };
const actionTitle = (item: ApprovalItem) => item.review ? item.review.action.provider + "." + item.review.action.operation : "Action details unavailable";

function ReviewDetails({ item, now, canResolve, busy, onDecide }: {
  item: ApprovalItem; now: number; canResolve: boolean; busy: boolean;
  onDecide: (decision: "approve" | "deny", rationale: string) => void;
}) {
  const [rationale, setRationale] = useState("");
  const review = item.review;
  const reviewPolicies = review?.matched_policies.filter(policy => policy.decision === "REQUIRE_APPROVAL") ?? [];
  const matchedNames = new Set(review?.matched_policies.map(policy => policy.name));
  const otherReasons = [...new Set(review?.reasons.filter(reason => !matchedNames.has(reason)))];
  const pending = item.status === "PENDING";
  const expired = pending && now - Date.parse(item.created_at) >= 900_000;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const button = (event.nativeEvent as SubmitEvent).submitter;
    if (!(button instanceof HTMLButtonElement) || busy || !canResolve || expired || rationale.trim().length < 3) return;
    if (button.value === "approve" && review) onDecide("approve", rationale.trim());
    if (button.value === "deny") onDecide("deny", rationale.trim());
  }
  return <Panel title={actionTitle(item)} description={review ? review.agent.name || review.agent.id : undefined} className="au-approval-detail">
    <div className="au-stack">
      <Status tone={expired || item.status === "DENIED" ? "critical" : pending ? "warning" : "positive"}>
        {expired ? "Approval window expired" : pending ? "Awaiting review" : item.status}
      </Status>
      {review && <>
        <dl className="au-evidence">
          <div><dt>Agent ID</dt><dd>{review.agent.id}</dd></div>
          <div><dt>Resource</dt><dd>{review.action.resource ?? (review.action.resource_withheld ? "Resource value hidden" : "No resource specified")}</dd></div>
          <div><dt>Category</dt><dd>{review.action.category}</dd></div>
        </dl>
        <section aria-label="Action parameters">
          <h3>Action parameters</h3>
          {review.parameters.length > 0 && <dl className="au-summary-list">{review.parameters.map(parameter =>
            <div key={parameter.name}><dt>{parameter.name}</dt><dd>{parameter.value}</dd></div>)}</dl>}
          {review.withheld_count > 0 ? <p className="au-muted">{review.withheld_count} {review.withheld_count === 1 ? "parameter is" : "parameters are"} hidden for safe review.</p>
            : review.parameters.length === 0 && <p className="au-muted">No parameters were supplied.</p>}
        </section>
        <section aria-label="Policy context">
          <h3>Why this needs review</h3>
          {reviewPolicies.length > 0 && <p>Required by {reviewPolicies.map(policy => policy.name).join(", ")}.</p>}
          {otherReasons.length > 0 && <ul className="list-disc pl-5">{otherReasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
          {!reviewPolicies.length && !otherReasons.length && <p className="au-muted">No detailed reason was recorded.</p>}
        </section>
        <details><summary>Action fingerprint</summary><code className="au-mono break-all">{review.action_hash}</code></details>
        <Link className="au-link" href={dashboardAuditDetailHref(item.audit_event_id)}>Inspect decision evidence</Link>
      </>}
      {expired && <SurfaceState kind="pending" title="This request expired after 15 minutes" detail="Ask the agent to propose the action again to start a new review." />}
      {pending && !expired && !review && <SurfaceState kind="error" title="Action evidence unavailable"
        detail="Refresh to recover the evidence before resolving this request." />}
      {pending && !expired && canResolve && review && <form onSubmit={submit} className="au-stack">
        <Field id="approval-rationale" label="Justification" hint="Record your reason for the workspace history. Leave out credentials and sensitive values.">
          <TextArea id="approval-rationale" value={rationale} onChange={event => setRationale(event.target.value)}
            aria-describedby="approval-rationale-message" required minLength={3} maxLength={500} rows={3} disabled={busy} />
        </Field>
        <div className="au-actions">
          <Button type="submit" value="approve" variant="primary" disabled={busy || rationale.trim().length < 3}>Approve once</Button>
          <Button type="submit" value="deny" disabled={busy || rationale.trim().length < 3}>Deny</Button>
        </div>
      </form>}
      {!pending && <dl className="au-evidence">
        <div><dt>Justification</dt><dd>{item.rationale || "No justification recorded"}</dd></div>
        <div><dt>Reviewed by</dt><dd>{item.resolved_by || "Reviewer unavailable"}</dd></div>
        {item.resolved_at && <div><dt>Resolved</dt><dd><time dateTime={item.resolved_at}>{new Date(item.resolved_at).toLocaleString()}</time></dd></div>}
      </dl>}
    </div>
  </Panel>;
}

export default function ApprovalsPage() {
  const [page, setPage] = useState(initialPage);
  const [view, setView] = useState<ApprovalView>("PENDING");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<string | null>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const selected = page.approvals.find(item => item.id === selectedId) ?? page.approvals[0];

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null);
    const params = new URLSearchParams({ status: view, limit: "25", projection: "review" });
    if (cursor) params.set("cursor", cursor);
    fetch("/api/v1/approvals?" + params, { headers: apiKeyHeaders(SESSION_AUTH_VALUE), cache: "no-store", signal: controller.signal })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data?.error?.message ?? "Could not load approvals.");
        if (!controller.signal.aborted) setPage(data as ApprovalPage);
      }).catch(cause => {
        if (!controller.signal.aborted) { setError(cause.message); setPage(initialPage); }
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [cursor, view, refresh]);

  const decide = useCallback(async (id: string, decision: "approve" | "deny", rationale: string) => {
    setBusy(true); setError(null); setConfirmation("");
    try {
      const response = await fetch("/api/v1/approvals/" + encodeURIComponent(id) + "/" + decision, {
        method: "POST", headers: { ...apiKeyHeaders(SESSION_AUTH_VALUE), "Content-Type": "application/json" }, body: JSON.stringify({ rationale }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error?.message ?? "Could not save your decision.");
      setConfirmation(decision === "approve" ? "Approval recorded. The bound runtime can retrieve its permit." : "Denial recorded. No permit was issued.");
      setSelectedId(null);
      setLoading(true);
      setRefresh(value => value + 1);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save your decision."); }
    finally { setBusy(false); }
  }, []);

  function switchView(next: ApprovalView) {
    setView(next); setCursor(null); setHistory([]); setSelectedId(null);
  }

  return <WorkspaceFrame page="Approvals">
    <PageHeading title="Approvals" description="Review the proposed action before it runs."
      actions={<Button onClick={() => setRefresh(index => index + 1)} disabled={loading || busy}><RefreshCw size={16} aria-hidden="true" /> Refresh</Button>} />
    <div className="au-stack">
      <div className="au-actions" role="group" aria-label="Approval status filter">
        <Button aria-pressed={view === "PENDING"} variant={view === "PENDING" ? "primary" : "secondary"} disabled={busy} onClick={() => switchView("PENDING")}>Waiting for decision</Button>
        <Button aria-pressed={view === "RESOLVED"} variant={view === "RESOLVED" ? "primary" : "secondary"} disabled={busy} onClick={() => switchView("RESOLVED")}>Decision history</Button>
      </div>
      {error && <SurfaceState kind="error" title="Approvals unavailable" detail={error} />}
      {confirmation && <p role="status">{confirmation}</p>}
      {loading ? <SurfaceState kind="loading" title="Loading approvals" /> : !selected ?
        (!error && <SurfaceState kind="empty" title={view === "PENDING" ? "No actions are waiting for approval." : "No resolved approvals yet."} />)
        : <div className="au-approval-layout">
          <Panel title={view === "PENDING" ? "Pending queue" : "Resolved requests"}>
            <ul className="au-approval-queue">{page.approvals.map(item => <li key={item.id}>
              <Button aria-pressed={item.id === selected.id} onClick={() => setSelectedId(item.id)} disabled={busy}>
                <strong>{actionTitle(item)}</strong>
                <span>{item.review?.agent.name || item.review?.agent.id || "Unknown agent"} · {view === "PENDING" ? formatApprovalAge(item.created_at, now) : item.status}</span>
              </Button>
            </li>)}</ul>
          </Panel>
          <div className="au-stack">
            {view === "PENDING" && !page.capabilities.can_resolve && <SurfaceState kind="denied" title="Review is read-only" detail="A personal workspace operator or administrator must resolve the request." />}
            <ReviewDetails key={selected.id} item={selected} now={now} canResolve={page.capabilities.can_resolve} busy={busy}
              onDecide={(decision, rationale) => void decide(selected.id, decision, rationale)} />
          </div>
        </div>}
      {(history.length > 0 || page.pagination.has_more) && <nav aria-label="Approval pagination" className="au-actions">
        <Button disabled={!history.length || loading || busy} onClick={() => { setCursor(history.at(-1) ?? null); setHistory(previous => previous.slice(0, -1)); }}>Previous</Button>
        <span>Page {history.length + 1}</span>
        <Button disabled={!page.pagination.has_more || loading || busy} onClick={() => { setHistory(previous => [...previous, cursor]); setCursor(page.pagination.next_cursor); }}>Next</Button>
      </nav>}
    </div>
  </WorkspaceFrame>;
}
