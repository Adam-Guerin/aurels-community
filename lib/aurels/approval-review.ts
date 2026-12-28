import { z } from "zod";
import { readBoundedJsonBody } from "@/lib/http/body";
import { actionHash } from "./permits";
import type { AuditEvent } from "./types";

const rationaleBody = z.object({ rationale: z.string().trim().min(3).max(500).optional() }).strict();

export async function readApprovalRationale(request: Request): Promise<string | undefined | Response> {
  if (!request.body) return undefined;
  const parsed = await readBoundedJsonBody(request, 4096);
  if (parsed instanceof Response) return parsed;
  const validated = rationaleBody.safeParse(parsed.body);
  return validated.success ? validated.data.rationale : Response.json({
    error: { code: 422, message: "Enter a justification of 3 to 500 characters." },
  }, { status: 422 });
}

const identifiers = new Set(["currency", "destination", "path", "repository", "method", "target", "region", "environment"]);
const numeric = new Set(["amount", "count", "quantity", "limit", "max_items"]);
const flags = new Set(["review", "dry_run", "force", "recursive", "beneficiary_is_new"]);

function safeIdentifier(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9_./ -]{1,100}$/i.test(value)
    && !/(?:^|[\W_])(?:token|secret|password|bearer|api[_-]?key|ig_live|sk_live|ghp|github_pat)(?:$|[\W_])/i.test(value)
    && !/[\da-f]{24,}|[a-z\d_-]{32,}/i.test(value) && !value.startsWith("//");
}

export function projectApprovalReview(event: Pick<AuditEvent, "request" | "result">, showParameters: boolean) {
  const { agent, action } = event.request;
  const fields = Object.entries(action.parameters ?? {});
  const parameters = showParameters ? fields.flatMap(([name, value]) => {
    if (numeric.has(name) && typeof value === "number") return [{ name, value: String(value) }];
    if (flags.has(name) && typeof value === "boolean") return [{ name, value: String(value) }];
    // Simple identifiers only. Free text, URLs, nested values and credential-like values stay out.
    if (identifiers.has(name) && safeIdentifier(value)) return [{ name, value }];
    return [];
  }) : [];
  const resource = showParameters && safeIdentifier(action.resource) ? action.resource : undefined;
  return {
    agent: { id: agent.id, name: agent.name },
    action: { provider: action.provider, operation: action.operation, category: action.category,
      resource,
      resource_withheld: Boolean(action.resource) && resource === undefined },
    action_hash: actionHash(event.request),
    parameters,
    withheld_count: fields.length - parameters.length,
    matched_policies: event.result.matched_policies.map(({ name, decision }) => ({ name, decision })),
    reasons: event.result.reasons,
  };
}
