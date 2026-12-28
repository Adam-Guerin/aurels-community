import { NextResponse } from "next/server";
import { resolveAurelsAccess } from "@/lib/aurels/http";
import { tenant } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";
import { auditEventForReading } from "@/lib/aurels/audit";
import type { AuditEvent } from "@/lib/aurels/types";
import type { DecisionTraceEvidence } from "@/lib/aurels/decision-trace";

export const dynamic = "force-dynamic";
const privateHeaders = { "Cache-Control": "private, no-store" };

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const params = new URL(request.url).searchParams;
  const raw = params.get("format") === "raw";
  const access = await resolveAurelsAccess(request, raw ? "admin" : "viewer");
  if (access instanceof Response) return access;
  if (raw && (access.demo || !access.supabaseUserId || access.apiKeyId)) {
    return NextResponse.json({ error: { message: "Raw audit payloads require a personal workspace admin session" } }, { status: 403, headers: privateHeaders });
  }
  const workspaceId = access.workspaceId;
  const { id } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: { message: "Invalid audit event id" } }, { status: 400 });
  }
  if (access.demo) {
    const event = tenant(workspaceId).audit.find((item) => item.id === id);
    return NextResponse.json(event ? { event: auditEventForReading(event) } : { error: { message: "Audit event not found" } }, { status: event ? 200 : 404, headers: privateHeaders });
  }
  const db = createServerClient();
  const { data, error } = await db.from("aurels_audit_events")
    .select("id,sequence,created_at,request,result,approval,previous_hash,hash")
    .eq("workspace_id", workspaceId).eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ error: { message: "Unable to load audit event" } }, { status: 503 });
  if (!data) return NextResponse.json({ error: { message: "Audit event not found" } }, { status: 404 });
  const summary = auditEventForReading(data);
  if (raw) return NextResponse.json({ event: { ...summary, request: data.request } }, { headers: privateHeaders });
  if (params.get("format") === "evidence") {
    const event = data as Pick<AuditEvent, "id" | "sequence" | "created_at" | "request" | "result" | "approval" | "previous_hash" | "hash">;
    return NextResponse.json({
      schema: "aurels-authorization-evidence-v1",
      event_id: event.id,
      sequence: event.sequence,
      recorded_at: event.created_at,
      request_id: event.request.request_id,
      agent_id: event.request.agent.id,
      action: { provider: event.request.action.provider, operation: event.request.action.operation, category: event.request.action.category },
      decision: event.result.decision,
      matched_policies: summary.result.matched_policies,
      approval_id: event.approval?.approval_id ?? event.result.approval_id,
      review_outcome: event.approval?.decision,
      previous_hash: event.previous_hash,
      hash: event.hash,
    }, { headers: { "Cache-Control": "private, no-store", "Content-Disposition": `attachment; filename="aurels-evidence-${id}.json"` } });
  }
  if (params.get("trace") === "1") {
    const event = data as AuditEvent;
    const approvalId = event.approval?.approval_id ?? event.result.approval_id;
    const trace: DecisionTraceEvidence = { approval: null, permit: null, unavailable: false };
    let authorizationId = event.id;
    if (approvalId) {
      const { data: approval, error: approvalError } = await db.from("aurels_approvals")
        .select("audit_event_id,status,resolved_at,rationale")
        .eq("workspace_id", workspaceId).eq("id", approvalId).maybeSingle();
      if (approvalError || !approval || (!event.approval && approval.audit_event_id !== event.id)) trace.unavailable = true;
      else {
        authorizationId = approval.audit_event_id;
        trace.approval = { status: approval.status, resolved_at: approval.resolved_at, rationale: approval.rationale };
      }
    }
    if (event.result.decision === "ALLOW" || trace.approval?.status === "APPROVED") {
      const query = db.from("aurels_execution_permits").select("id,expires_at,consumed_at")
        .eq("workspace_id", workspaceId).eq("agent_id", event.request.agent.id);
      const permitId = event.result.execution_permit?.permit_id;
      const { data: permit, error: permitError } = await (permitId
        ? query.eq("id", permitId)
        : query.eq("permit->>decision_id", authorizationId)).maybeSingle();
      trace.permit = permit;
      trace.unavailable ||= Boolean(permitError || !permit);
    }
    return NextResponse.json({ event: summary, trace }, { headers: privateHeaders });
  }
  return NextResponse.json({ event: summary }, { headers: privateHeaders });
}
