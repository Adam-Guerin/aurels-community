import type { AuthorizationRequest, AurelsPolicy } from "./types";
import { compilePolicyRegex } from "@/lib/actions/policy-patterns";

export interface PolicyHistory { count(agentId: string, operation: string, since: Date): number; riskScore?: number; now?: number; }
export interface PolicyEvaluation { policy: AurelsPolicy; reasons: string[]; }

function getPath(request: AuthorizationRequest, path: string): unknown {
  const root: Record<string, unknown> = { ...request, environment: request.agent.environment };
  return path.split(".").reduce<unknown>((value, key) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    return Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
  }, root);
}

function matchesText(value: unknown, expected: string | undefined): boolean {
  if (!expected) return true;
  return typeof value === "string" && (expected.includes("*") ? new RegExp(`^${expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("\\*", ".*")}$`, "i").test(value) : value === expected);
}

function matchesScope(policy: AurelsPolicy, request: AuthorizationRequest): boolean {
  const m = policy.match;
  return matchesText(request.action.category, m.category) && matchesText(request.action.provider, m.provider) &&
    matchesText(request.action.operation, m.operation) && matchesText(request.action.resource, m.resource) &&
    matchesText(request.agent.environment, m.environment) && matchesText(request.agent.id, m.agent_id);
}

function conditionMatches(condition: AurelsPolicy["conditions"][number], request: AuthorizationRequest, history: PolicyHistory): boolean {
  const actual = getPath(request, condition.field);
  const expected = condition.value;
  if (condition.operator === "exists") return expected === false ? actual === undefined || actual === null : actual !== undefined && actual !== null;
  if (condition.operator === "rate_gt") {
    const count = history.count(request.agent.id, request.action.operation, new Date((history.now ?? Date.now()) - (condition.window_seconds ?? 600) * 1_000));
    return count > Number(expected);
  }
  if (condition.operator === "risk_gte") return (history.riskScore ?? Number(getPath(request, "context.metadata.risk_score") ?? 0)) >= Number(expected);
  if (condition.operator === "eq") return expected === "__agent__" ? actual === request.agent.id : actual === expected;
  if (condition.operator === "neq") return actual !== expected;
  if (condition.operator === "gt") return typeof actual === "number" && actual > Number(expected);
  if (condition.operator === "gte") return typeof actual === "number" && actual >= Number(expected);
  if (condition.operator === "lt") return typeof actual === "number" && actual < Number(expected);
  if (condition.operator === "lte") return typeof actual === "number" && actual <= Number(expected);
  if (condition.operator === "in") return Array.isArray(expected) && expected.includes(actual);
  if (condition.operator === "not_in") return Array.isArray(expected) && !expected.includes(actual);
  if (condition.operator === "contains") return typeof actual === "string" && String(expected).length > 0 && actual.toLowerCase().includes(String(expected).toLowerCase());
  if (condition.operator === "matches") {
    const expression = compilePolicyRegex(expected);
    return typeof actual === "string" && expression.test(actual);
  }
  return false;
}

export function evaluatePolicies(request: AuthorizationRequest, policies: AurelsPolicy[], history: PolicyHistory): PolicyEvaluation[] {
  return policies.filter((policy) => {
    if (!policy.enabled || !matchesScope(policy, request)) return false;
    if (!policy.conditions.length) return true;
    const values = policy.conditions.map((condition) => conditionMatches(condition, request, history));
    return policy.condition_logic === "OR" ? values.some(Boolean) : values.every(Boolean);
  }).map((policy) => ({ policy, reasons: [policy.description ?? policy.name] }));
}
