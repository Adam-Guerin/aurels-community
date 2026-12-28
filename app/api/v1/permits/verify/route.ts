import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthorizationRequestSchema } from "@/lib/aurels/types";
import { parseBody, resolveAurelsAccess } from "@/lib/aurels/http";
import { consumePermit } from "@/lib/aurels/store";
import { verifyPermit } from "@/lib/aurels/permits";
import { createServerClient } from "@/lib/supabase/server";
const Body = z.object({ permit: z.object({ version: z.literal("1"), permit_id: z.string().uuid(), organization_id: z.string(), tenant_id: z.string(), request_id: z.string(), decision_id: z.string(), agent_id: z.string(), provider: z.string(), operation: z.string(), action_hash: z.string().regex(/^[a-f0-9]{64}$/), resource: z.string().optional(), policy_version: z.string(), audience: z.string(), issued_at: z.string().datetime(), expires_at: z.string().datetime(), nonce: z.string().uuid(), signature: z.string().regex(/^[a-f0-9]{64}$/) }), request: AuthorizationRequestSchema });
const Claim = z.discriminatedUnion("valid", [
  z.object({ valid: z.literal(true) }),
  z.object({ valid: z.literal(false), error: z.enum(["API_KEY_AGENT_BINDING_MISMATCH", "PERMIT_POLICY_REVOKED", "PERMIT_ALREADY_CONSUMED_OR_EXPIRED"]) }),
]);

function unavailable() {
  return NextResponse.json({ valid: false, error: "PERMIT_CLAIM_UNAVAILABLE" }, { status: 503 });
}

export async function POST(request: Request) {
  const access = await resolveAurelsAccess(request, "operator");
  if (access instanceof Response) return access;
  if (!access.demo && !access.apiKeyId) {
    return NextResponse.json({ valid: false, error: "AGENT_BOUND_API_KEY_REQUIRED" }, { status: 403 });
  }
  const body = await parseBody(request, Body, 66_000);
  if (body instanceof Response) return body;

  try {
    // The digest uses agent.id only. Current credential and registry authority
    // are checked inside the same transaction that consumes the stored permit.
    const checked = verifyPermit(body.permit, body.request, access.workspaceId);
    if (!checked.valid) return NextResponse.json({ valid: false, error: checked.reason }, { status: 403 });
    if (access.demo) {
      return consumePermit(access.workspaceId, body.permit.permit_id)
        ? NextResponse.json({ valid: true })
        : NextResponse.json({ valid: false, error: "PERMIT_ALREADY_CONSUMED" }, { status: 409 });
    }
    const { data, error } = await createServerClient().rpc("aurels_claim_execution_permit", {
      p_workspace_id: access.workspaceId,
      p_api_key_id: access.apiKeyId,
      p_permit: body.permit,
    });
    const claim = Claim.safeParse(data);
    if (error || !claim.success) return unavailable();
    const status = claim.data.valid ? 200 : claim.data.error === "API_KEY_AGENT_BINDING_MISMATCH" ? 403 : 409;
    return NextResponse.json(claim.data, { status });
  } catch {
    return unavailable();
  }
}
