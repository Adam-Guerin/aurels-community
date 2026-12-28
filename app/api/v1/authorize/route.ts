import { NextResponse } from "next/server";
import { AuthorizationRequestSchema, type AuthorizationRequest } from "@/lib/aurels/types";
import { resolveAurelsAccess } from "@/lib/aurels/http";
import { readBoundedJsonBody } from "@/lib/http/body";
import { authorizeWithPolicyShadows } from "@/lib/aurels/service";
import { createServerClient } from "@/lib/supabase/server";
import { authorizePersisted, AgentAuthorizationDenied } from "@/lib/aurels/durable-authorization";
import { recordDemoPolicyShadowObservations, tenant } from "@/lib/aurels/store";
import { AuthorizationConflict } from "@/lib/aurels/request-identity";

export const runtime = "nodejs";
export async function POST(request: Request) {
  const access = await resolveAurelsAccess(request, "operator"); if (access instanceof Response) return access;
  const bounded = await readBoundedJsonBody(request,64_000);
  if (bounded instanceof Response) {
    const failure=await bounded.json();
    return NextResponse.json({ error: { code:bounded.status,message:failure.error==="Invalid JSON body" ? "Invalid JSON request body" : failure.error } },{ status:bounded.status });
  }
  const parsed = AuthorizationRequestSchema.safeParse(bounded.body);
  if (!parsed.success) return NextResponse.json({ error: { code:422,message:parsed.error.issues.map((issue)=>issue.message).join("; ") } },{ status:422 });
  const body=parsed.data;
  try {
    // Only the local playground uses ephemeral state. Real authorization uses
    // database-authoritative snapshots and validated transactional commits.
    if (access.demo) {
      const demoTenant = tenant(access.workspaceId);
      const evaluation = authorizeWithPolicyShadows(access.workspaceId, body as AuthorizationRequest, undefined,
        demoTenant.policyStages.map((stage) => ({ stage_id: stage.id, policy: stage.document })));
      recordDemoPolicyShadowObservations(access.workspaceId, evaluation.observations);
      return NextResponse.json(evaluation.result);
    }
    if (!access.apiKeyId) {
      return NextResponse.json(
        { error: { code: 403, message: "Authorization requires an agent-bound API key" } },
        { status: 403 }
      );
    }
    return NextResponse.json(await authorizePersisted(createServerClient(), access.workspaceId, access.apiKeyId, body as AuthorizationRequest));
  }
  catch (error) {
    if (error instanceof AuthorizationConflict) return NextResponse.json({ error: { code: 409, message: error.message } }, { status: 409 });
    if (error instanceof AgentAuthorizationDenied) return NextResponse.json({ error: { code: 403, message: error.message } }, { status: 403 });
    return NextResponse.json({ error: { code: 503, message: "Authorization could not be safely evaluated; action denied." } }, { status: 503 });
  }
}
