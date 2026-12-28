import { z } from "zod";
import { evaluatePolicies } from "@/lib/aurels/policy-engine";
import { AuthorizationRequestSchema, PolicyConditionSchema, PolicySchema, type AurelsDecision } from "@/lib/aurels/types";
import { freezeJson, snapshotJson } from "@/packages/sdk/src/exact-json";

const ToolCall = z.strictObject({
  tool: z.string().min(1).max(80),
  resource: z.string().min(1).max(512),
  parameters: z.record(z.string(), z.unknown()),
});
const Principal = z.strictObject({
  agentId: z.string().min(1).max(128),
  tenantId: z.string().min(1).max(128),
  role: z.string().min(1).max(80),
  sessionId: z.string().min(1).max(128),
});
const LocalPolicy = PolicySchema.strict().extend({
  match: PolicySchema.shape.match.unwrap().strict().default({}),
  conditions: z.array(PolicyConditionSchema.strict()).max(32).default([]),
})
  .superRefine(({ match, conditions }, ctx) => {
    if (Object.values(match).some((value) => !value?.trim())) {
      ctx.addIssue({ code: "custom", message: "Policy scope values must be non-empty" });
    }
    for (const { operator, value } of conditions) {
      const scalar = (input: unknown) => input === null ||
        ["boolean", "number", "string"].includes(typeof input);
      const valid = operator === "exists" ? typeof value === "boolean"
        : operator === "eq" ? scalar(value)
        : operator === "in" ? Array.isArray(value) && value.length > 0 && value.every(scalar)
        : ["gt", "gte", "lt", "lte"].includes(operator) ? typeof value === "number" && Number.isFinite(value)
        : operator === "contains" && typeof value === "string" && value.length > 0;
      if (!valid) ctx.addIssue({ code: "custom", message: "Unsupported local policy condition" });
    }
  });
const LocalPolicies = z.array(LocalPolicy).max(128)
  .refine((policies) => new Set(policies.map(({ id }) => id)).size === policies.length, "Duplicate policy ID");

export type LocalPrincipal = z.infer<typeof Principal>;
type Parameters = Readonly<Record<string, unknown>>;

export interface LocalTool<Result> {
  readonly provider: string;
  readonly operation: string;
  readonly category: string;
  readonly ownerOf: (resource: string) => string | undefined;
  readonly accepts: (parameters: Parameters) => boolean;
  readonly execute: (resource: string, parameters: Parameters) => Result;
}

export type DispatchOutcome<Result> =
  | { decision: "ALLOW"; reason: "allowed"; policies: string[]; result: Result }
  | { decision: Exclude<AurelsDecision, "ALLOW">; reason: string; policies: string[] };

const blocked = (reason: string): DispatchOutcome<never> => ({ decision: "BLOCK", reason, policies: [] });

/** The host binds identity, resource ownership and handlers. Agent data supplies only a tool call. */
export function createLocalDispatcher<Result>(
  principal: LocalPrincipal,
  policyDocument: unknown,
  registeredTools: ReadonlyMap<string, LocalTool<Result>>,
): (input: unknown) => DispatchOutcome<Result> {
  const identity = Principal.parse(principal);
  const policies = LocalPolicies.parse(snapshotJson(policyDocument));
  const tools = new Map(Array.from(registeredTools, ([id, tool]) => [id, { ...tool }]));

  return (input) => {
    let call: z.infer<typeof ToolCall>;
    try {
      call = freezeJson(ToolCall.parse(snapshotJson(input)));
    } catch {
      return blocked("invalid_call");
    }

    const tool = tools.get(call.tool);
    if (!tool) return blocked("unknown_tool");

    let matches: ReturnType<typeof evaluatePolicies>;
    try {
      if (tool.ownerOf(call.resource) !== identity.tenantId) return blocked("resource_out_of_scope");
      if (!tool.accepts(call.parameters)) return blocked("invalid_parameters");
      const request = AuthorizationRequestSchema.parse({
        agent: { id: identity.agentId, environment: "development" },
        actor: { organization_id: identity.tenantId },
        action: {
          provider: tool.provider, operation: tool.operation, category: tool.category,
          resource: call.resource, parameters: call.parameters,
        },
        context: { session_id: identity.sessionId, metadata: { role: identity.role, tool: call.tool } },
      });
      matches = evaluatePolicies(request, policies, { count: () => 0, now: 0 });
    } catch {
      return blocked("evaluation_error");
    }

    const ids = matches.map(({ policy }) => policy.id);
    if (matches.some(({ policy }) => policy.decision === "BLOCK")) {
      return { decision: "BLOCK", reason: "policy_block", policies: ids };
    }
    if (!matches.some(({ policy }) => policy.decision === "ALLOW")) {
      return { decision: "BLOCK", reason: "no_explicit_allow", policies: ids };
    }
    if (matches.some(({ policy }) => policy.decision === "REQUIRE_APPROVAL")) {
      return { decision: "REQUIRE_APPROVAL", reason: "review_required", policies: ids };
    }
    return { decision: "ALLOW", reason: "allowed", policies: ids, result: tool.execute(call.resource, call.parameters) };
  };
}
