import { randomUUID } from "node:crypto";
import { evaluateAuthorization } from "@/lib/aurels/evaluate-authorization";
import { addApproval, addAudit, countActions, registerPermit, tenant } from "./store";
import { authorizationFingerprint, AuthorizationConflict } from "./request-identity";
import type { AuthorizationRequest, AuthorizationResult, AurelsDecision, AurelsPolicy } from "./types";

export interface PolicyShadowCandidate { stage_id: string; policy: AurelsPolicy; }
export interface PolicyShadowObservation {
  stage_id: string;
  active_decision: AurelsDecision;
  shadow_decision: AurelsDecision;
}

function authorizeInternal(tenantId: string, input: AuthorizationRequest, policyVersion?: string, candidates: PolicyShadowCandidate[] = []): { result: AuthorizationResult; observations: PolicyShadowObservation[] } {
  const state = tenant(tenantId); const request = { ...input, request_id: input.request_id ?? randomUUID(), timestamp: input.timestamp ?? new Date().toISOString() };
  const existing = state.idempotency.get(request.request_id);
  const fingerprint = authorizationFingerprint(input);
  if (existing) {
    if (state.idempotencyHashes.get(request.request_id) !== fingerprint) throw new AuthorizationConflict();
    return { result: existing, observations: [] };
  }
  const evaluation = evaluateAuthorization(tenantId, request, state.policies, { now: Date.now(), count: (agent, operation, since) => countActions(tenantId, agent, operation, since) },
    policyVersion ?? `policy-set:${Math.max(1, ...state.policies.map((policy) => policy.version))}`, candidates);
  const { result } = evaluation;
  if (result.execution_permit) registerPermit(tenantId, result.execution_permit);
  if (result.approval_id) addApproval(tenantId, result.audit_id, result.approval_id);
  addAudit(tenantId, request, result, result.audit_id);
  state.idempotency.set(request.request_id, result);
  state.idempotencyHashes.set(request.request_id, fingerprint);
  return evaluation;
}

/** Ephemeral demo/test API. Production uses authorizePersisted and authoritative SQL state. */
export function authorize(tenantId: string, input: AuthorizationRequest, policyVersion?: string): AuthorizationResult {
  return authorizeInternal(tenantId, input, policyVersion).result;
}

export function authorizeWithPolicyShadows(
  tenantId: string,
  input: AuthorizationRequest,
  policyVersion: string | undefined,
  candidates: PolicyShadowCandidate[],
): { result: AuthorizationResult; observations: PolicyShadowObservation[] } {
  return authorizeInternal(tenantId, input, policyVersion, candidates);
}
