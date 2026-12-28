import { randomUUID } from "node:crypto";
import { evaluatePolicies, type PolicyHistory } from "@/lib/aurels/policy-engine";
import { scoreRisk } from "@/lib/aurels/risk-engine";
import { issuePermit } from "@/lib/aurels/permits";
import { lacksProtectedNotesAllow, protectedNotesAllowRequired } from "@/lib/aurels/protected-notes";
import type { AuthorizationRequest, AuthorizationResult, AurelsDecision, AurelsPolicy } from "@/lib/aurels/types";
import type { PolicyShadowCandidate, PolicyShadowObservation } from "@/lib/aurels/service";

const rank: Record<AurelsDecision, number> = { ALLOW: 0, REQUIRE_APPROVAL: 1, BLOCK: 2 };
/** Pure request-scoped evaluation. No tenant cache, audit, approval or permit mutation. */
export function evaluateAuthorization(tenantId: string, request: AuthorizationRequest, policies: AurelsPolicy[], history: PolicyHistory, policyVersion: string, candidates: PolicyShadowCandidate[] = []) {
  const now = history.now ?? Date.now();
  const risk = scoreRisk(request, history.count(request.agent.id, request.action.operation, new Date(now - 86_400_000)));
  const fixedHistory = { ...history, now, riskScore: risk.score };
  const evaluate = (documents: AurelsPolicy[]) => {
    const matches = evaluatePolicies(request, documents, fixedHistory);
    const matchedPolicies = matches.map(({ policy }) => ({ id: policy.id, name: policy.name, version: policy.version, decision: policy.decision }));
    const missingAllow = lacksProtectedNotesAllow(request.action, matchedPolicies);
    let decision: AurelsDecision = "ALLOW";
    for (const match of matches) if (rank[match.policy.decision] > rank[decision]) decision = match.policy.decision;
    if (missingAllow) decision = "BLOCK";
    if (decision === "ALLOW" && risk.score >= 85) decision = "REQUIRE_APPROVAL";
    return { matches, matchedPolicies, missingAllow, decision };
  };
  const active = evaluate(policies);
  const observations: PolicyShadowObservation[] = candidates.map(({ stage_id, policy }) => {
    const documents = policies.some((p) => p.id === policy.id) ? policies.map((p) => p.id === policy.id ? policy : p) : [...policies, policy];
    return { stage_id, active_decision: active.decision, shadow_decision: evaluate(documents).decision };
  });
  const auditId = randomUUID();
  const result: AuthorizationResult = { decision: active.decision, risk_score: risk.score, risk_factors: risk.factors,
    matched_policies: active.matchedPolicies,
    reasons: [...active.matches.flatMap((match) => match.reasons), ...risk.factors, ...(active.missingAllow ? [protectedNotesAllowRequired] : [])], audit_id: auditId, policy_version: policyVersion };
  if (result.decision === "ALLOW") result.execution_permit = issuePermit(tenantId, request, policyVersion, auditId, 30, now);
  if (result.decision === "REQUIRE_APPROVAL") result.approval_id = randomUUID();
  return { result, observations };
}
