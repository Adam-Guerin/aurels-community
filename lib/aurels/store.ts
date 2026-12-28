import { randomUUID } from "node:crypto";
import { defaultPolicies } from "./policy-packs";
import { hashAuditEvent } from "./audit";
import { issuePermit } from "./permits";
import type { Approval, AuditEvent, AurelsPolicy, AuthorizationRequest, AuthorizationResult, ExecutionPermit } from "./types";

export interface PolicyShadowMetrics { observed_count: number; changed_count: number; allow_to_block: number; block_to_allow: number; allow_to_approval: number; approval_to_allow: number; candidate_allow_count: number; candidate_block_count: number; candidate_approval_count: number; }
export interface PolicyStage { id: string; policy_id: string; base_version: number; document: AurelsPolicy; created_at: string; updated_at: string; metrics: PolicyShadowMetrics; }
export interface TenantState { policies: AurelsPolicy[]; policyHistory: Array<{ policy_id: string; version: number; operation: "created" | "updated" | "deleted"; document: AurelsPolicy; changed_at: string }>; policyStages: PolicyStage[]; audit: AuditEvent[]; approvals: Approval[]; idempotency: Map<string, AuthorizationResult>; idempotencyHashes: Map<string, string>; permits: Map<string, ExecutionPermit>; usedPermitNonces: Set<string>; agents: Array<{ id: string; owner: string; trust_level: number; environment: "development" | "staging" | "production" }>; }
const globalStore = globalThis as typeof globalThis & { __aurelsStore?: Map<string, TenantState> };
const tenants = globalStore.__aurelsStore ?? (globalStore.__aurelsStore = new Map());

export function tenant(tenantId: string): TenantState {
  let state = tenants.get(tenantId);
  if (!state) {
    const policies = structuredClone(defaultPolicies);
    state = { policies, policyHistory: policies.map((document) => ({ policy_id: document.id, version: document.version, operation: "created", document: structuredClone(document), changed_at: new Date().toISOString() })), policyStages: [], audit: [], approvals: [], idempotency: new Map(), idempotencyHashes: new Map(), permits: new Map(), usedPermitNonces: new Set(), agents: [
      { id: "finance-agent", owner: "Finance Operations", trust_level: 72, environment: "production" },
      { id: "sales-agent", owner: "Revenue Operations", trust_level: 78, environment: "production" },
      { id: "identity-agent", owner: "IT Security", trust_level: 64, environment: "production" },
      { id: "devops-agent", owner: "Platform Engineering", trust_level: 82, environment: "staging" },
    ] };
    tenants.set(tenantId, state);
  }
  state.policyStages ??= [];
  state.idempotencyHashes ??= new Map();
  return state;
}
export function registerPermit(tenantId: string, permit: ExecutionPermit) { tenant(tenantId).permits.set(permit.permit_id, permit); }
export function consumePermit(tenantId: string, permitId: string): boolean { const state = tenant(tenantId); const permit = state.permits.get(permitId); if (!permit || state.usedPermitNonces.has(permit.nonce)) return false; state.usedPermitNonces.add(permit.nonce); return true; }
export function addAudit(tenantId: string, request: AuthorizationRequest, result: AuthorizationResult, auditId: string = randomUUID()): AuditEvent {
  const state = tenant(tenantId); const previous = state.audit.at(-1)?.hash ?? "GENESIS";
  const eventBase = { id: auditId, tenant_id: tenantId, sequence: state.audit.length + 1, created_at: new Date().toISOString(), request, result: structuredClone(result) };
  const event: AuditEvent = { ...eventBase, previous_hash: previous, hash: hashAuditEvent(previous, eventBase) };
  state.audit.push(event); return event;
}
export function recordDemoPolicyShadowObservations(tenantId: string, observations: Array<{ stage_id: string; active_decision: string; shadow_decision: string }>): void {
  for (const observation of observations) {
    const stage = tenant(tenantId).policyStages.find((candidate) => candidate.id === observation.stage_id);
    if (!stage) continue;
    const metrics = stage.metrics;
    metrics.observed_count++;
    if (observation.active_decision !== observation.shadow_decision) metrics.changed_count++;
    if (observation.active_decision === "ALLOW" && observation.shadow_decision === "BLOCK") metrics.allow_to_block++;
    if (observation.active_decision === "BLOCK" && observation.shadow_decision === "ALLOW") metrics.block_to_allow++;
    if (observation.active_decision === "ALLOW" && observation.shadow_decision === "REQUIRE_APPROVAL") metrics.allow_to_approval++;
    if (observation.active_decision === "REQUIRE_APPROVAL" && observation.shadow_decision === "ALLOW") metrics.approval_to_allow++;
    if (observation.shadow_decision === "ALLOW") metrics.candidate_allow_count++;
    if (observation.shadow_decision === "BLOCK") metrics.candidate_block_count++;
    if (observation.shadow_decision === "REQUIRE_APPROVAL") metrics.candidate_approval_count++;
    stage.updated_at = new Date().toISOString();
  }
}
export function countActions(tenantId: string, agentId: string, operation: string, since: Date): number {
  return tenant(tenantId).audit.filter((event) => event.request.agent.id === agentId && event.request.action.operation === operation && new Date(event.created_at) >= since).length;
}
export function addApproval(tenantId: string, auditId: string, id: string = randomUUID()): Approval {
  const approval: Approval = { id, tenant_id: tenantId, audit_id: auditId, status: "PENDING", created_at: new Date().toISOString() };
  tenant(tenantId).approvals.push(approval); return approval;
}
export function resolveApproval(tenantId: string, id: string, status: "APPROVED" | "DENIED", actor: string): Approval | undefined {
  const approval = tenant(tenantId).approvals.find((entry) => entry.id === id);
  if (!approval || approval.status !== "PENDING") return undefined;
  approval.status = status; approval.resolved_at = new Date().toISOString(); approval.resolved_by = actor;
  if (status === "APPROVED") {
    approval.authorization_token = `aur_${randomUUID().replaceAll("-", "")}`;
    const event = tenant(tenantId).audit.find((entry) => entry.id === approval.audit_id);
    if (!event) throw new Error("Approval has no corresponding authorization event");
    approval.execution_permit = issuePermit(tenantId, event.request, event.result.policy_version, event.id);
    registerPermit(tenantId, approval.execution_permit);
  }
  return approval;
}
export function recordApprovalDecision(tenantId: string, approval: Approval, decision: "APPROVED" | "DENIED", actor: string): void {
  const state = tenant(tenantId); const original = state.audit.find((event) => event.id === approval.audit_id);
  if (!original) return;
  const previous = state.audit.at(-1)?.hash ?? "GENESIS";
  const eventBase = {
    id: randomUUID(), tenant_id: tenantId, sequence: state.audit.length + 1, created_at: new Date().toISOString(),
    request: original.request, result: original.result,
    approval: { approval_id: approval.id, decision, approver: actor, decided_at: approval.resolved_at ?? new Date().toISOString(),
      ...(approval.rationale ? { rationale: approval.rationale, authorization_event_id: original.id } : {}) },
  };
  state.audit.push({ ...eventBase, previous_hash: previous, hash: hashAuditEvent(previous, eventBase) });
}
