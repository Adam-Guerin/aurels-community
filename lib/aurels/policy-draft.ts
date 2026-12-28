import type { AurelsDecision, AurelsPolicy } from "./types";

export const policyIntentLabels = {
  REQUIRE_APPROVAL: "Require human approval",
  BLOCK: "Block the action",
  ALLOW: "Allow the action",
} satisfies Record<AurelsDecision, string>;

export function createScopedPolicyDraft(id: string, decision: AurelsDecision, provider: string, operation: string): AurelsPolicy | null {
  const scope = { provider: provider.trim(), operation: operation.trim() };
  if (!scope.provider || !scope.operation || scope.provider.length > 80 || scope.operation.length > 128
    || scope.provider.includes("*") || scope.operation.includes("*")) return null;
  return {
    ...createPolicyDraft(id),
    name: `${policyIntentLabels[decision]} · ${scope.provider}.${scope.operation}`.slice(0, 160),
    description: undefined,
    enabled: true,
    decision,
    match: scope,
  };
}

/** A new rule starts disabled so an incomplete global match cannot affect live actions. */
export function createPolicyDraft(id: string): AurelsPolicy {
  return {
    id,
    name: "New authorization policy",
    description: "Configure the scope and conditions before enabling this policy.",
    version: 1,
    enabled: false,
    severity: "medium",
    decision: "REQUIRE_APPROVAL",
    match: {},
    conditions: [],
    condition_logic: "AND",
  };
}
