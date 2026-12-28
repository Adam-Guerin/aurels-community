import { NextResponse } from "next/server";
import { actionHash } from "@/lib/aurels/permits";
import { resolveAurelsAccess } from "@/lib/aurels/http";
import { tenant } from "@/lib/aurels/store";
import type { AuthorizationRequest, ExecutionPermit } from "@/lib/aurels/types";
import { createServerClient } from "@/lib/supabase/server";
import { loadBoundAgent } from "@/lib/aurels/agents";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await resolveAurelsAccess(request, "operator");
  if (access instanceof Response) return access;
  const { id } = await context.params;

  if (access.demo && process.env.NODE_ENV !== "production") {
    const state = tenant(access.workspaceId);
    const approval = state.approvals.find((item) => item.id === id);
    if (!approval) return NextResponse.json({ error: { code: 404, message: "Approval not found" } }, { status: 404 });
    return NextResponse.json({
      approval: {
        id: approval.id,
        status: approval.status,
        created_at: approval.created_at,
        resolved_at: approval.resolved_at,
        resolved_by: approval.resolved_by,
        ...(approval.status === "APPROVED" && approval.execution_permit ? { execution_permit: approval.execution_permit } : {}),
      },
    });
  }

  const db = createServerClient();
  const { data: approval, error: approvalError } = await db.from("aurels_approvals")
    .select("id,audit_event_id,status,created_at,resolved_at,resolved_by")
    .eq("workspace_id", access.workspaceId)
    .eq("id", id)
    .maybeSingle();
  if (approvalError) return NextResponse.json({ error: { code: 503, message: "Unable to load approval" } }, { status: 503 });
  if (!approval) return NextResponse.json({ error: { code: 404, message: "Approval not found" } }, { status: 404 });

  let executionPermit: ExecutionPermit | undefined;
  if (access.apiKeyId) {
    const { data: auditEvent, error: auditError } = await db.from("aurels_audit_events")
      .select("request,authorization_request_id")
      .eq("workspace_id", access.workspaceId)
      .eq("id", approval.audit_event_id)
      .maybeSingle();
    if (auditError || !auditEvent) return NextResponse.json({ error: { code: 503, message: "Unable to load approval action identity" } }, { status: 503 });
    const authorizeRequest = auditEvent.request as AuthorizationRequest;
    if (!auditEvent.authorization_request_id || !authorizeRequest.agent?.id) {
      return NextResponse.json({ error: { code: 403, message: "Approval authorizing credential is unavailable" } }, { status: 403 });
    }
    const { data: original, error: originalError } = await db.from("aurels_authorization_requests")
      .select("authorized_api_key_id")
      .eq("workspace_id", access.workspaceId)
      .eq("id", auditEvent.authorization_request_id)
      .maybeSingle();
    if (originalError) return NextResponse.json({ error: { code: 503, message: "Unable to verify approval credential" } }, { status: 503 });
    if (original?.authorized_api_key_id !== access.apiKeyId) {
      return NextResponse.json({ error: { code: 403, message: "This API key did not authorize the reviewed request" } }, { status: 403 });
    }
    const binding = await loadBoundAgent(db, access.workspaceId, access.apiKeyId, authorizeRequest.agent.id);
    if (binding.error) return NextResponse.json({ error: { code: 503, message: "Unable to verify approval agent binding" } }, { status: 503 });
    if (!binding.agent) return NextResponse.json({ error: { code: 403, message: "This API key is not bound to the approved agent" } }, { status: 403 });

    if (approval.status === "APPROVED") {
      const { data: permitRow, error: permitError } = await db.from("aurels_execution_permits")
        .select("permit")
        .eq("workspace_id", access.workspaceId)
        .eq("issued_to_api_key_id", access.apiKeyId)
        .eq("agent_id", authorizeRequest.agent.id)
        .eq("action_hash", actionHash(authorizeRequest))
        .eq("permit->>decision_id", approval.audit_event_id)
        .maybeSingle();
      if (permitError || !permitRow?.permit) return NextResponse.json({ error: { code: 503, message: "Approved execution permit is unavailable" } }, { status: 503 });
      executionPermit = permitRow.permit as ExecutionPermit;
    }
  }

  return NextResponse.json({
    approval: {
      id: approval.id,
      status: approval.status,
      created_at: approval.created_at,
      resolved_at: approval.resolved_at,
      resolved_by: approval.resolved_by,
      ...(executionPermit ? { execution_permit: executionPermit } : {}),
    },
  });
}
