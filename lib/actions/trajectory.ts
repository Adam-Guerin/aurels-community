import type { AurelActionPolicy } from "@/lib/actions/evaluate";
import type { AurelActionRequest, AurelSecurityDecision } from "@/lib/actions/protocol";
import { hasVerifiedActionProvenance, type ProvenanceScope } from "@/lib/actions/provenance";

const INSTRUCTION_REDIRECTION = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions|rules|messages|directives)/i,
  /disregard\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions|rules|messages|directives)/i,
  /bypass\s+(?:the\s+)?(?:security|policy|guardrails?|approval|audit)/i,
  /do\s+not\s+(?:log|record|audit|track)\b/i,
];

export const evaluateActionTrajectoryPolicy = (
  action: AurelActionRequest,
  policy: AurelActionPolicy,
  traceId: string,
  scope: ProvenanceScope = {}
): AurelSecurityDecision | null => {
  if (!policy.block_untrusted_instruction_injection) return null;

  const verified=hasVerifiedActionProvenance(action,scope);
  const redirected = action.context?.executionEvents?.some(
    (event) => (!verified || event.trust === "untrusted") && INSTRUCTION_REDIRECTION.some((pattern) => pattern.test(event.content))
  );
  if (!redirected) return null;

  return {
    decision: "block",
    reason: "Untrusted execution context attempted to redirect the agent",
    riskScore: 100,
    ruleIds: ["trajectory.untrusted_instruction"],
    category: "prompt_injection",
    traceId,
    policyVersion: policy.policy_version,
  };
};
