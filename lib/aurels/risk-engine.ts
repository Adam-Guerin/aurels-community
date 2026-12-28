import type { AuthorizationRequest, RiskResult } from "./types";

export function scoreRisk(request: AuthorizationRequest, priorActionCount: number): RiskResult {
  const factors: string[] = []; let score = 0;
  const operation = request.action.operation.toLowerCase(); const category = request.action.category.toLowerCase();
  const add = (value: number, reason: string) => { score += value; factors.push(`+${value} ${reason}`); };
  if (request.agent.environment === "production") add(30, "production environment");
  if (/(delete|destroy|revoke)/.test(operation)) add(25, "destructive operation");
  if (/(transfer|payment|refund)/.test(operation) || category === "money") add(20, "financial action");
  if (/(role\.assign|permission\.grant|api_key\.create)/.test(operation)) add(22, "privilege-changing action");
  if (/(email\.send|contract\.send)/.test(operation)) add(12, "external communication");
  const amount = Number(request.action.parameters.amount ?? 0);
  if (amount > 25_000) add(24, "amount exceeds €25,000"); else if (amount > 5_000) add(14, "amount exceeds autonomous limit");
  if (request.action.parameters.beneficiary_is_new === true || request.action.parameters.is_new === true) add(16, "new beneficiary or destination");
  if ((request.agent.trust_level ?? 50) < 40) add(12, "low-trust agent");
  if (!request.agent.owner) add(8, "missing agent owner");
  if (priorActionCount === 0) add(8, "first observed operation");
  if (!request.context?.workflow_id) add(4, "unknown workflow");
  return { score: Math.min(100, score), factors: factors.length ? factors : ["+0 routine action within declared context"] };
}
