import type { AurelsPolicy } from "./types";

const OPERATORS: AurelsPolicy["conditions"][number]["operator"][] = ["eq", "neq", "gt", "gte", "lt", "lte", "in", "not_in", "contains", "matches", "exists", "rate_gt", "risk_gte"];

/** Parse editable JSON while tolerating temporarily incomplete form values. */
export function readPolicyDraft(source: string): AurelsPolicy | null {
  try {
    const value: unknown = JSON.parse(source);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const raw = value as Record<string, unknown>;
    const match = raw.match && typeof raw.match === "object" && !Array.isArray(raw.match) ? raw.match as AurelsPolicy["match"] : {};
    const conditions = Array.isArray(raw.conditions) ? raw.conditions.map((entry) => {
      const condition = entry && typeof entry === "object" && !Array.isArray(entry) ? entry as Record<string, unknown> : {};
      return {
        ...condition,
        field: typeof condition.field === "string" ? condition.field : "",
        operator: OPERATORS.includes(condition.operator as typeof OPERATORS[number]) ? condition.operator as AurelsPolicy["conditions"][number]["operator"] : "eq",
      } as AurelsPolicy["conditions"][number];
    }) : [];
    return {
      id: typeof raw.id === "string" ? raw.id : "",
      name: typeof raw.name === "string" ? raw.name : "",
      description: typeof raw.description === "string" ? raw.description : "",
      version: typeof raw.version === "number" ? raw.version : 1,
      enabled: typeof raw.enabled === "boolean" ? raw.enabled : false,
      severity: ["low", "medium", "high", "critical"].includes(String(raw.severity)) ? raw.severity as AurelsPolicy["severity"] : "medium",
      decision: ["ALLOW", "BLOCK", "REQUIRE_APPROVAL"].includes(String(raw.decision)) ? raw.decision as AurelsPolicy["decision"] : "REQUIRE_APPROVAL",
      match,
      conditions,
      condition_logic: raw.condition_logic === "OR" ? "OR" : "AND",
    };
  } catch { return null; }
}

export function updatePolicyDraft(source: string, transform: (policy: AurelsPolicy) => AurelsPolicy): string | null {
  const policy = readPolicyDraft(source);
  return policy ? JSON.stringify(transform(policy), null, 2) : null;
}
