import type { AurelActionPolicy } from "@/lib/actions/evaluate";
import type { AurelActionRequest, AurelSecurityDecision } from "@/lib/actions/protocol";
import { hasVerifiedActionProvenance, type ProvenanceScope } from "@/lib/actions/provenance";

export const evaluateActionIdentityPolicy = (
  action: AurelActionRequest,
  policy: AurelActionPolicy,
  traceId: string,
  scope: ProvenanceScope = {}
): AurelSecurityDecision | null => {
  const identity = action.agent.identity;
  if (policy.require_agent_identity && (!identity?.id || !identity.ownerId || !identity.credentialId)) {
    return {
      decision: "block",
      reason: "Workspace policy requires an agent identity, owner, and scoped credential",
      riskScore: 95,
      ruleIds: ["identity.incomplete_agent_identity"],
      category: "identity",
      traceId,
      policyVersion: policy.policy_version,
    };
  }
  const verified=hasVerifiedActionProvenance(action,scope);
  if(policy.require_agent_identity && !verified)return {decision:"block",reason:"Agent identity requires server-issued provenance bound to this credential and action",riskScore:95,ruleIds:["identity.unverified_agent_identity"],category:"identity",traceId,policyVersion:policy.policy_version};
  if (!policy.require_verified_delegation) return null;

  const delegation = action.requester?.delegation;
  const expiresAt = delegation?.expiresAt ? Date.parse(delegation.expiresAt) : Number.NaN;
  const expired = delegation?.expiresAt!==undefined && (!Number.isFinite(expiresAt) || expiresAt <= Date.now());

  if (verified && delegation?.verified === true && !expired) return null;

  return {
    decision: "block",
    reason: expired
      ? "Requester delegation expired before this action"
      : "Workspace policy requires a verified requester delegation",
    riskScore: 95,
    ruleIds: ["identity.unverified_delegation"],
    category: "identity",
    traceId,
    policyVersion: policy.policy_version,
  };
};
