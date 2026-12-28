import { z } from "zod";
import { compilePolicyRegex } from "@/lib/actions/policy-patterns";
import { snapshotJson } from "@/packages/sdk/src/exact-json";

// Validate before a record parser can silently omit an unsupported property.
const JsonObject = z.custom<Record<string, unknown>>(
  (value) => typeof value === "object" && value !== null && !Array.isArray(value),
).superRefine((value, context) => {
  try { snapshotJson(value); }
  catch { context.addIssue({ code: "custom", message: "Expected an exact JSON object with supported keys" }); }
});

export const DecisionSchema = z.enum(["ALLOW", "BLOCK", "REQUIRE_APPROVAL"]);
export type AurelsDecision = z.infer<typeof DecisionSchema>;

export const AuthorizationRequestSchema = z.object({
  request_id: z.string().min(1).max(128).optional(),
  timestamp: z.string().datetime().optional(),
  agent: z.object({
    id: z.string().min(1).max(128),
    name: z.string().max(160).optional(),
    type: z.string().max(80).optional(),
    owner: z.string().max(160).optional(),
    environment: z.enum(["development", "staging", "production"]).optional(),
    trust_level: z.number().min(0).max(100).optional(),
    created_at: z.string().datetime().optional(),
  }),
  actor: z.object({ user_id: z.string().max(128).optional(), organization_id: z.string().max(128).optional() }).optional(),
  action: z.object({
    provider: z.string().min(1).max(80),
    operation: z.string().min(1).max(128),
    category: z.string().min(1).max(80),
    resource: z.string().max(512).optional(),
    parameters: JsonObject.default({}),
  }),
  context: z.object({
    session_id: z.string().max(128).optional(),
    workflow_id: z.string().max(128).optional(),
    previous_actions: z.array(z.string().max(128)).max(100).optional(),
    metadata: JsonObject.optional(),
  }).optional(),
});

export type AuthorizationRequest = z.infer<typeof AuthorizationRequestSchema>;
export const AgentSchema = AuthorizationRequestSchema.shape.agent;
export const AgentRegistrationSchema = AgentSchema.extend({
  // A deployed agent is bound to a dedicated operator API key. The raw key is
  // never submitted here; an admin selects one of the workspace's key IDs.
  api_key_id: z.string().uuid(),
});
export type AgentRegistration = z.infer<typeof AgentRegistrationSchema>;

export const PolicyConditionSchema = z.object({
  field: z.string().min(1).max(256),
  operator: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "in", "not_in", "contains", "matches", "exists", "rate_gt", "risk_gte"]),
  value: z.unknown().optional(),
  window_seconds: z.number().int().min(1).max(86_400).optional(),
}).superRefine((condition, context) => {
  if (condition.operator !== "matches") return;
  try { compilePolicyRegex(condition.value); }
  catch { context.addIssue({ code: "custom", path: ["value"], message: "Unsupported policy regular expression" }); }
});

export const PolicySchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(160),
  description: z.string().max(500).optional(),
  version: z.number().int().positive().default(1),
  enabled: z.boolean().default(true),
  severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  decision: DecisionSchema,
  match: z.object({
    category: z.string().optional(), provider: z.string().optional(), operation: z.string().optional(),
    resource: z.string().optional(), environment: z.string().optional(), agent_id: z.string().optional(),
  }).default({}),
  conditions: z.array(PolicyConditionSchema).max(32).default([]),
  condition_logic: z.enum(["AND", "OR"]).default("AND"),
});

export type AurelsPolicy = z.infer<typeof PolicySchema>;
export interface RiskResult { score: number; factors: string[]; }
export interface AuthorizationResult {
  decision: AurelsDecision;
  risk_score: number;
  risk_factors: string[];
  matched_policies: Array<{ id: string; name: string; version: number; decision: AurelsDecision }>;
  reasons: string[];
  approval_id?: string;
  authorization_token?: string;
  execution_permit?: ExecutionPermit;
  audit_id: string;
  policy_version: string;
}
export interface ExecutionPermit {
  version: "1";
  permit_id: string;
  organization_id: string;
  tenant_id: string;
  request_id: string;
  decision_id: string;
  agent_id: string;
  provider: string;
  operation: string;
  action_hash: string;
  resource?: string;
  policy_version: string;
  audience: string;
  issued_at: string;
  expires_at: string;
  nonce: string;
  signature: string;
}

export interface AuditEvent {
  id: string; tenant_id: string; sequence: number; created_at: string;
  request: AuthorizationRequest; result: AuthorizationResult; previous_hash: string; hash: string;
  execution_result?: "success" | "failure";
  approval?: { approval_id: string; decision: "APPROVED" | "DENIED"; approver: string; decided_at: string; rationale?: string; authorization_event_id?: string };
}

export type ApprovalStatus = "PENDING" | "APPROVED" | "DENIED";
export interface Approval { id: string; tenant_id: string; audit_id: string; status: ApprovalStatus; created_at: string; resolved_at?: string; resolved_by?: string; rationale?: string; authorization_token?: string; execution_permit?: ExecutionPermit; }
