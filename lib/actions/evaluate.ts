import type { WorkspacePolicy } from "@/lib/policies/evaluate";
import type { AurelActionRequest, AurelSecurityDecision, AurelActionDecisionKind } from "@/lib/actions/protocol";
import { classifyActionRisk, type LocalRiskClassification } from "@/lib/actions/risk";
import { evaluateActionIdentityPolicy } from "@/lib/actions/identity";
import { evaluateActionTrajectoryPolicy } from "@/lib/actions/trajectory";
import { evaluateIntentContract } from "@/lib/aurels/intent-contracts";
import { snapshotInspectedAction } from "@/lib/actions/inspection";
import { assertActionPolicyPatterns, matchesActionPattern } from "@/lib/actions/policy-patterns";
import { snapshotJson } from "@/packages/sdk/src/exact-json";

export interface AurelActionPolicy {
  default_decision?: "allow" | "require_approval" | "block";
  allowed_tools?: string[];
  blocked_tools?: string[];
  approval_required_tools?: string[];
  strict_tools?: boolean;
  high_risk?: "allow" | "require_approval" | "block";
  medium_risk?: "allow" | "require_approval" | "block";
  blocked_argument_patterns?: string[];
  approval_argument_patterns?: string[];
  blocked_paths?: string[];
  approval_paths?: string[];
  max_risk_score?: number;
  policy_version?: string;
  require_verified_delegation?: boolean;
  block_untrusted_instruction_injection?: boolean;
  require_sanctioned_mcp_servers?: boolean;
  require_agent_identity?: boolean;
  /** Require an expiring, signed task-specific approval before protected actions run. */
  require_intent_contract?: boolean;
  /** Optional local RAG analyst. It can raise caution but cannot lower a verdict. */
  local_rag_action_analysis?: "off" | "advisory" | "enforce";
  /** Opt-in LLM evaluation of a redacted action trajectory before enforcement. */
  semantic_action_analysis?: "off" | "advisory" | "enforce";
}

export interface AurelActionEvaluation {
  decision: AurelSecurityDecision;
  risk: LocalRiskClassification;
}

export function evaluateAurelAction(
  action: AurelActionRequest,
  workspacePolicy?: WorkspacePolicy | null,
  traceId = crypto.randomUUID(),
  workspaceId?: string
): AurelActionEvaluation {
  // API callers are already bounded, but local Arena/SDK/domain callers also
  // reach this boundary. Refuse incomplete inspection instead of truncating.
  try {
    action = snapshotInspectedAction(action);
  } catch {
    return { decision: { decision: "block", reason: "Action cannot be inspected completely within the supported JSON budget", riskScore: 100, ruleIds: ["action.incomplete_inspection"], traceId }, risk: { category: "high", score: 100, matched: ["incomplete_inspection"] } };
  }
  const risk = classifyActionRisk(action);
  let policy: AurelActionPolicy | undefined;
  try {
    policy = workspacePolicy == null ? undefined : snapshotJson(workspacePolicy, true).action_security;
    assertActionPolicyPatterns(policy);
  } catch {
    return { decision: decision("block", "Action security policy cannot be inspected completely; correct its patterns before retrying", 100, ["action.invalid_policy"], "policy", traceId), risk };
  }
  const contractViolation = evaluateIntentContract(
    action.context?.intentContract,
    {
      integration: action.integration,
      action: action.action,
      targetPaths: action.context?.targetPaths,
      agentId: action.agent.id,
      riskScore: risk.score,
    },
    { required: policy?.require_intent_contract, workspaceId }
  );
  if (contractViolation) {
    return {
      decision: decision("block", contractViolation.reason, contractViolation.riskScore, [contractViolation.ruleId], "intent_contract", traceId, policy),
      risk,
    };
  }
  const evaluatedDecision = evaluateConfiguredPolicy(action, risk, policy, traceId) ?? evaluateDefaultPolicy(action, risk, traceId);
  return { decision: evaluatedDecision, risk };
}

function evaluateConfiguredPolicy(
  action: AurelActionRequest,
  risk: LocalRiskClassification,
  policy: AurelActionPolicy | undefined,
  traceId: string
): AurelSecurityDecision | null {
  if (!policy) return null;
  const tool = action.action.name;

  const identityViolation = evaluateActionIdentityPolicy(action, policy, traceId);
  if (identityViolation) return identityViolation;

  const trajectoryViolation = evaluateActionTrajectoryPolicy(action, policy, traceId);
  if (trajectoryViolation) return trajectoryViolation;

  if (matchesAny(tool, policy.blocked_tools)) {
    return decision("block", "Action tool is blocked by workspace policy", 100, ["action.blocked_tool"], "tool", traceId, policy);
  }

  if (policy.strict_tools && !matchesAny(tool, policy.allowed_tools)) {
    return decision("block", "Action tool is outside the workspace allowlist", 95, ["action.strict_tools"], "tool", traceId, policy);
  }

  const paths = action.context?.targetPaths ?? [];
  if (paths.some((path) => matchesAny(path, policy.blocked_paths))) {
    return decision("block", "Action targets a blocked path", 95, ["action.blocked_path"], "path", traceId, policy);
  }

  const args = JSON.stringify(action.action.arguments);
  if (matchesAny(args, policy.blocked_argument_patterns)) {
    return decision("block", "Action arguments match a blocked policy pattern", 95, ["action.blocked_arguments"], "arguments", traceId, policy);
  }

  if (typeof policy.max_risk_score === "number" && risk.score > policy.max_risk_score) {
    return decision("block", "Action risk exceeds workspace policy threshold", risk.score, ["action.max_risk_score"], risk.category, traceId, policy);
  }

  if (matchesAny(tool, policy.approval_required_tools)) {
    return decision("require_approval", "Action tool requires approval by workspace policy", Math.max(risk.score, 60), ["action.approval_tool"], "tool", traceId, policy);
  }

  if (paths.some((path) => matchesAny(path, policy.approval_paths))) {
    return decision("require_approval", "Action targets a path that requires approval", Math.max(risk.score, 60), ["action.approval_path"], "path", traceId, policy);
  }

  if (matchesAny(args, policy.approval_argument_patterns)) {
    return decision("require_approval", "Action arguments require approval by workspace policy", Math.max(risk.score, 60), ["action.approval_arguments"], "arguments", traceId, policy);
  }

  const riskPolicy = risk.category === "high" ? policy.high_risk : risk.category === "medium" ? policy.medium_risk : undefined;
  if (riskPolicy && riskPolicy !== "allow") {
    return decision(riskPolicy, "Action risk category matched workspace policy", risk.score, [`action.${risk.category}_risk`], risk.category, traceId, policy);
  }

  if (policy.default_decision && policy.default_decision !== "allow") {
    return decision(policy.default_decision, "Workspace action policy requires additional control", risk.score, ["action.default"], risk.category, traceId, policy);
  }

  return {
    decision: "allow",
    reason: "Action allowed by workspace policy",
    riskScore: risk.score,
    ruleIds: risk.matched.length ? [`risk.${risk.category}`] : undefined,
    category: risk.category === "low" ? undefined : risk.category,
    traceId,
    policyVersion: policy.policy_version,
  };
}

function evaluateDefaultPolicy(
  _action: AurelActionRequest,
  risk: LocalRiskClassification,
  traceId: string
): AurelSecurityDecision {
  if (risk.category === "high") {
    return {
      decision: "require_approval",
      reason: "High-risk action requires approval by default",
      riskScore: risk.score,
      ruleIds: ["action.high_risk_default"],
      category: "high",
      traceId,
    };
  }

  return {
    decision: "allow",
    reason: "Action allowed by default policy",
    riskScore: risk.score,
    ruleIds: risk.matched.length ? [`risk.${risk.category}`] : undefined,
    category: risk.category === "low" ? undefined : risk.category,
    traceId,
  };
}

function decision(
  kind: AurelActionDecisionKind,
  reason: string,
  riskScore: number,
  ruleIds: string[],
  category: string,
  traceId: string,
  policy?: AurelActionPolicy
): AurelSecurityDecision {
  return {
    decision: kind,
    reason,
    riskScore,
    ruleIds,
    category,
    traceId,
    policyVersion: policy?.policy_version,
  };
}

function matchesAny(value: string, patterns: string[] | undefined): boolean {
  if (!patterns?.length) return false;
  return patterns.some((pattern) => matchesActionPattern(value, pattern));
}
