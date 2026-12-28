import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { canonicalizeAuditValue, getAuditSigningSecret, getAuditVerificationSecrets } from "@/lib/audit";

/**
 * A short-lived, server-signed declaration of what an agent is allowed to do.
 *
 * Unlike a policy (which is broad and durable), an intent contract is scoped to
 * a particular delegated task. It is intentionally stateless: the signature,
 * workspace binding and expiry are enough to validate it at the execution gate.
 */
export const INTENT_CONTRACT_SIGNATURE_VERSION = "intent-contract-v1-hmac-sha256";

const Identifier = z.string().min(1).max(256);

export const IntentContractPayloadSchema = z.object({
  contract_id: Identifier,
  workspace_id: Identifier,
  issued_at: z.string().datetime(),
  expires_at: z.string().datetime(),
  purpose: z.string().min(1).max(1_000),
  agent_id: Identifier.optional(),
  allowed_tools: z.array(z.string().min(1).max(256)).max(128).optional(),
  allowed_integrations: z.array(z.string().min(1).max(80)).max(64).optional(),
  allowed_paths: z.array(z.string().min(1).max(4_096)).max(256).optional(),
  max_risk_score: z.number().min(0).max(100).optional(),
  /** SHA-256 fingerprint of the approved action shape, when exact binding is needed. */
  expected_action_hash: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
});

export const SignedIntentContractSchema = z.object({
  payload: IntentContractPayloadSchema,
  signature: z.string().regex(/^[a-f0-9]{64}$/i),
  signature_version: z.literal(INTENT_CONTRACT_SIGNATURE_VERSION).optional(),
});

export type IntentContractPayload = z.infer<typeof IntentContractPayloadSchema>;
export type SignedIntentContract = z.infer<typeof SignedIntentContractSchema>;

export interface IntentContractAction {
  integration: string;
  action: { name: string; arguments: unknown };
  targetPaths?: string[];
}

export interface IntentContractViolation {
  reason: string;
  riskScore: number;
  ruleId: string;
}

export function getIntentContractSigningSecret(): string {
  const [activeSecret] = getIntentContractVerificationSecrets();
  return activeSecret ?? "";
}

export function getIntentContractVerificationSecrets(): string[] {
  return uniqueSecrets([
    process.env.AURELS_INTENT_CONTRACT_SIGNING_SECRET,
    ...splitSecrets(process.env.AURELS_INTENT_CONTRACT_SIGNING_PREVIOUS_SECRETS),
    process.env.MANDATE_SIGNING_SECRET,
    getAuditSigningSecret(),
    ...getAuditVerificationSecrets(),
  ]);
}

export function signIntentContract(payload: IntentContractPayload, secret = getIntentContractSigningSecret()): string {
  if (!secret) throw new Error("[intent-contract] Missing intent contract signing secret");
  return createHmac("sha256", secret)
    .update(canonicalizeAuditValue({ version: INTENT_CONTRACT_SIGNATURE_VERSION, payload }))
    .digest("hex");
}

export function verifyIntentContractSignature(contract: SignedIntentContract, secret?: string): boolean {
  const provided = Buffer.from(contract.signature.toLowerCase(), "hex");
  return (secret ? [secret] : getIntentContractVerificationSecrets()).some((candidate) => {
    const expected = Buffer.from(signIntentContract(contract.payload, candidate), "hex");
    return expected.length === provided.length && timingSafeEqual(expected, provided);
  });
}

/** A stable, non-secret fingerprint used to bind a contract to an action shape. */
export function fingerprintIntentAction(action: IntentContractAction): string {
  const normalized = {
    integration: action.integration.trim().toLowerCase(),
    action: { name: action.action.name.trim().toLowerCase(), arguments: action.action.arguments },
    target_paths: [...(action.targetPaths ?? [])].map(normalizePath).sort(),
  };
  return createHash("sha256").update(canonicalizeAuditValue(normalized)).digest("hex");
}

export function evaluateIntentContract(
  contract: SignedIntentContract | undefined,
  action: IntentContractAction & { agentId?: string; riskScore?: number },
  options: { required?: boolean; workspaceId?: string; now?: Date } = {}
): IntentContractViolation | null {
  if (!contract) {
    return options.required
      ? violation("A signed intent contract is required for this action", 95, "intent_contract.required")
      : null;
  }

  if ((contract.signature_version ?? INTENT_CONTRACT_SIGNATURE_VERSION) !== INTENT_CONTRACT_SIGNATURE_VERSION) {
    return violation("Intent contract signature version is unsupported", 100, "intent_contract.signature_version");
  }
  if (!verifyIntentContractSignature(contract)) {
    return violation("Intent contract signature is invalid", 100, "intent_contract.signature_invalid");
  }

  const payload = contract.payload;
  const now = options.now ?? new Date();
  if (options.workspaceId && payload.workspace_id !== options.workspaceId) {
    return violation("Intent contract belongs to a different workspace", 100, "intent_contract.workspace_mismatch");
  }
  if (new Date(payload.expires_at).getTime() <= now.getTime()) {
    return violation("Intent contract has expired", 95, "intent_contract.expired");
  }
  if (payload.agent_id && payload.agent_id !== action.agentId) {
    return violation("Intent contract is restricted to a different agent", 95, "intent_contract.agent_mismatch");
  }
  if (payload.allowed_integrations?.length && !matchesAny(action.integration, payload.allowed_integrations)) {
    return violation("Action integration is outside the signed intent contract", 95, "intent_contract.integration");
  }
  if (payload.allowed_tools?.length && !matchesAny(action.action.name, payload.allowed_tools)) {
    return violation("Action tool is outside the signed intent contract", 95, "intent_contract.tool");
  }

  const actionPaths = action.targetPaths ?? [];
  if (payload.allowed_paths?.length) {
    if (!actionPaths.length || actionPaths.some((path) => !matchesAnyPath(path, payload.allowed_paths!))) {
      return violation("Action path is outside the signed intent contract", 95, "intent_contract.path");
    }
  }
  if (typeof payload.max_risk_score === "number" && (action.riskScore ?? 0) > payload.max_risk_score) {
    return violation("Action risk exceeds the signed intent contract", 95, "intent_contract.risk");
  }
  if (payload.expected_action_hash && fingerprintIntentAction(action) !== payload.expected_action_hash.toLowerCase()) {
    return violation("Action does not match the exact signed intent", 100, "intent_contract.action_mismatch");
  }
  return null;
}

function violation(reason: string, riskScore: number, ruleId: string): IntentContractViolation {
  return { reason, riskScore, ruleId };
}

function matchesAny(value: string, allowed: string[]): boolean {
  const lower = value.toLowerCase();
  return allowed.some((entry) => wildcard(entry.toLowerCase()).test(lower));
}

function matchesAnyPath(value: string, allowed: string[]): boolean {
  const path = normalizePath(value);
  return allowed.some((entry) => wildcard(normalizePath(entry)).test(path));
}

function wildcard(value: string): RegExp {
  // Escape literal segments first, then reintroduce only our intentional '*'
  // wildcard. Escaping the whole string before replacement turns '*' into a
  // literal and silently breaks contract path/tool matching.
  const source = value
    .split("*")
    .map((segment) => segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}$`, "i");
}

function normalizePath(value: string): string {
  const parts: string[] = [];
  for (const part of value.trim().replaceAll("\\", "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      parts.pop();
      continue;
    }
    parts.push(part.toLowerCase());
  }
  return parts.join("/");
}

function splitSecrets(value: string | undefined): string[] {
  return value?.split(",").map((secret) => secret.trim()).filter(Boolean) ?? [];
}

function uniqueSecrets(values: Array<string | undefined>): string[] {
  return [...new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))];
}
