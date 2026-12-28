import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { canonicalize } from "./audit";
import type { AuthorizationRequest, ExecutionPermit } from "./types";

const VERSION = "1" as const;
const MAX_TTL_SECONDS = 300;
export function actionHash(request: AuthorizationRequest): string {
  // Request IDs and timestamps are deliberately excluded: the permit binds exactly
  // the actor, target, provider operation, parameters, and execution context.
  return createHash("sha256").update(canonicalize({ agent: request.agent.id, actor: request.actor, action: request.action, context: request.context })).digest("hex");
}
function signingSecret(): string {
  const secret = process.env.AURELS_PERMIT_SIGNING_SECRET;
  if (secret) return secret;
  // A permit must have a dedicated production signing domain. Reusing the
  // audit key would make a compromise of either artifact affect both proofs.
  if (process.env.NODE_ENV !== "production") {
    return process.env.AUDIT_SIGNING_SECRET ?? "aurels-development-permit-secret-not-for-production";
  }
  throw new Error("AURELS_PERMIT_SIGNING_SECRET is required to issue execution permits");
}
function unsigned(permit: Omit<ExecutionPermit, "signature">) { return canonicalize(permit); }
function signature(permit: Omit<ExecutionPermit, "signature">, secret = signingSecret()) { return createHmac("sha256", secret).update(unsigned(permit)).digest("hex"); }
export function permitAudience(request: AuthorizationRequest): string {
  const declared = request.context?.metadata?.permit_audience;
  return typeof declared === "string" && /^[a-z0-9._-]{1,128}$/i.test(declared) ? declared : "aurels-sdk";
}
export function issuePermit(tenantId: string, request: AuthorizationRequest, policyVersion: string, decisionId: string, ttlSeconds = 30, now = Date.now()): ExecutionPermit {
  const issued_at = new Date(now).toISOString(); const expires_at = new Date(now + Math.min(MAX_TTL_SECONDS, Math.max(1, ttlSeconds)) * 1_000).toISOString();
  const permit: Omit<ExecutionPermit, "signature"> = { version: VERSION, permit_id: crypto.randomUUID(), organization_id: request.actor?.organization_id ?? tenantId, tenant_id: tenantId, request_id: request.request_id ?? "", decision_id: decisionId, agent_id: request.agent.id, provider: request.action.provider, operation: request.action.operation, action_hash: actionHash(request), resource: request.action.resource, policy_version: policyVersion, audience: permitAudience(request), issued_at, expires_at, nonce: crypto.randomUUID() };
  // Optional undefined fields are omitted on the wire; sign the same representation.
  if (permit.resource === undefined) delete permit.resource;
  return { ...permit, signature: signature(permit) };
}
export function verifyPermit(permit: ExecutionPermit, request: AuthorizationRequest, tenantId: string, now = Date.now()): { valid: boolean; reason?: string } {
  if (permit.version !== VERSION || permit.tenant_id !== tenantId || permit.organization_id !== (request.actor?.organization_id ?? tenantId) || permit.agent_id !== request.agent.id) return { valid: false, reason: "Permit identity does not match the execution request" };
  if (permit.request_id !== request.request_id || permit.provider !== request.action.provider || permit.operation !== request.action.operation || permit.audience !== permitAudience(request)) return { valid: false, reason: "Permit scope does not match the execution surface" };
  if (Date.parse(permit.expires_at) <= now) return { valid: false, reason: "PERMIT_EXPIRED" };
  if (permit.action_hash !== actionHash(request)) return { valid: false, reason: "Permit is not bound to these action parameters" };
  const { signature: permitSignature, ...unsignedPermit } = permit;
  const expected = Buffer.from(signature(unsignedPermit), "hex");
  const actual = Buffer.from(permitSignature, "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { valid: false, reason: "Permit signature is invalid" };
  return { valid: true };
}
