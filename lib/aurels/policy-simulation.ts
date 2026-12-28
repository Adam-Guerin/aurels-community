import { evaluatePolicies, type PolicyHistory } from "@/lib/aurels/policy-engine";
import { AuthorizationRequestSchema, type AurelsPolicy } from "@/lib/aurels/types";

export interface PolicySimulationInput {
  agentId: string;
  environment: "development" | "staging" | "production";
  provider: string;
  operation: string;
  category: string;
  resource?: string;
  amount: number;
  currency: string;
  recentActionCount: number;
  riskScore: number;
}

export interface PolicySimulationResult {
  matched: boolean;
  decision: AurelsPolicy["decision"] | null;
  reasons: string[];
}

/** Evaluates one draft policy against a synthetic action without persisting or authorizing it. */
export function simulatePolicy(policy: AurelsPolicy, input: PolicySimulationInput): PolicySimulationResult {
  const parsed = AuthorizationRequestSchema.safeParse({
    agent: { id: input.agentId, environment: input.environment },
    action: {
      provider: input.provider,
      operation: input.operation,
      category: input.category,
      ...(input.resource ? { resource: input.resource } : {}),
      parameters: { amount: input.amount, currency: input.currency },
    },
    context: { metadata: { risk_score: input.riskScore } },
  });

  if (!parsed.success || !Number.isFinite(input.recentActionCount) || input.recentActionCount < 0) {
    return { matched: false, decision: null, reasons: ["Enter valid action details and non-negative simulation values."] };
  }

  const history: PolicyHistory = {
    count: () => input.recentActionCount,
    riskScore: input.riskScore,
  };
  const match = evaluatePolicies(parsed.data, [policy], history)[0];
  return match
    ? { matched: true, decision: policy.decision, reasons: match.reasons }
    : { matched: false, decision: null, reasons: [policy.enabled ? "This action does not match the draft policy." : "This policy is disabled."] };
}
