import { createHash } from "node:crypto";
import type { AuditEvent } from "./types";

type AuditReadRow = Omit<AuditEvent, "tenant_id" | "approval"> & {
  tenant_id?: string;
  workspace_id?: string;
  authorization_request_id?: string | null;
  decision_id?: string | null;
  approval?: AuditEvent["approval"] | null;
};

/** Project stored evidence for workspace readers. Verify the original event bytes. */
export function auditEventForReading(event: AuditReadRow) {
  const { request, result, approval } = event;
  return {
    id: event.id, sequence: event.sequence, created_at: event.created_at,
    tenant_id: event.tenant_id, workspace_id: event.workspace_id,
    authorization_request_id: event.authorization_request_id, decision_id: event.decision_id,
    previous_hash: event.previous_hash, hash: event.hash, execution_result: event.execution_result,
    request: request && {
      request_id: request.request_id, timestamp: request.timestamp,
      agent: request.agent && { id: request.agent.id, name: request.agent.name, environment: request.agent.environment },
      action: request.action && { provider: request.action.provider, operation: request.action.operation, category: request.action.category },
    },
    result: result && {
      decision: result.decision, risk_score: result.risk_score, risk_factors: result.risk_factors,
      reasons: result.reasons, approval_id: result.approval_id, audit_id: result.audit_id, policy_version: result.policy_version,
      matched_policies: result.matched_policies?.map(({ id, name, version, decision }) => ({ id, name, version, decision })),
      execution_permit_id: result.execution_permit?.permit_id,
    },
    approval: approval && {
      approval_id: approval.approval_id, decision: approval.decision, approver: approval.approver,
      decided_at: approval.decided_at, rationale: approval.rationale, authorization_event_id: approval.authorization_event_id,
    },
  };
}

export type AuditEventSummary = ReturnType<typeof auditEventForReading>;

export function canonicalize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${canonicalize((value as Record<string, unknown>)[key])}`).join(",")}}`;
  return JSON.stringify(value);
}
export function hashAuditEvent(previousHash: string, payload: Omit<AuditEvent, "hash" | "previous_hash">): string {
  return createHash("sha256").update(`${previousHash}${canonicalize(payload)}`).digest("hex");
}
export function verifyAuditChain(events: AuditEvent[]): { valid: boolean; verified_events: number; error?: string } {
  let previous = "GENESIS";
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index];
    if (event.previous_hash !== previous) return { valid: false, verified_events: index, error: `Broken previous hash at sequence ${event.sequence}` };
    const { hash, previous_hash, ...payload } = event;
    if (hashAuditEvent(previous_hash, payload) !== hash) return { valid: false, verified_events: index, error: `Invalid hash at sequence ${event.sequence}` };
    previous = hash;
  }
  return { valid: true, verified_events: events.length };
}
