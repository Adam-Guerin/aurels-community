import { evaluatePolicies } from "@/lib/aurels/policy-engine";
import { AuthorizationRequestSchema, type AurelsPolicy } from "@/lib/aurels/types";

export interface PolicyImpactSample {
  request: unknown;
  risk_score?: number;
}

export interface PolicyImpactResult {
  sample_size: number;
  newly_matched: number;
  no_longer_matched: number;
  decision_changed: number;
  unchanged: number;
  warnings: string[];
}

/** Retrospectively compares one policy's match outcome; it does not replay the full authorization stack. */
export function comparePolicyImpact(baseline: AurelsPolicy | null, candidate: AurelsPolicy, samples: PolicyImpactSample[]): PolicyImpactResult {
  const historyDependent = [baseline, candidate].some((policy) => policy?.conditions.some((condition) => condition.operator === "rate_gt"));
  const warnings = [
    "This is a policy-only replay of stored authorization requests; it does not recalculate the full risk, semantic, approval, or permit pipeline.",
    ...(historyDependent ? ["At least one version uses rate_gt. Historical velocity is not replayed, so those match counts are inconclusive."] : []),
  ];
  const result: PolicyImpactResult = { sample_size: 0, newly_matched: 0, no_longer_matched: 0, decision_changed: 0, unchanged: 0, warnings };
  const history = { count: () => 0 };

  for (const sample of samples) {
    const parsed = AuthorizationRequestSchema.safeParse(sample.request);
    if (!parsed.success) continue;
    result.sample_size += 1;
    const riskScore = typeof sample.risk_score === "number" && Number.isFinite(sample.risk_score) ? sample.risk_score : 0;
    const before = baseline ? evaluatePolicies(parsed.data, [baseline], { ...history, riskScore }).length > 0 : false;
    const after = evaluatePolicies(parsed.data, [candidate], { ...history, riskScore }).length > 0;
    if (!before && after) result.newly_matched += 1;
    else if (before && !after) result.no_longer_matched += 1;
    else if (before && after && baseline?.decision !== candidate.decision) result.decision_changed += 1;
    else result.unchanged += 1;
  }
  return result;
}
