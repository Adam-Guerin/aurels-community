import { NextResponse } from "next/server";
import { paginateApprovals, parseApprovalPageQuery } from "@/lib/aurels/approval-pagination";
import { resolveAurelsAccess } from "@/lib/aurels/http";
import { tenant } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";
import { canResolveApprovals } from "@/lib/aurels/approval-capabilities";
import { auditEventForReading } from "@/lib/aurels/audit";
import { projectApprovalReview } from "@/lib/aurels/approval-review";
import type { ApprovalStatus } from "@/lib/aurels/types";

type ApprovalRow = {
  id: string; audit_event_id: string; status: ApprovalStatus; created_at: string;
  resolved_at: string | null; resolved_by: string | null; rationale?: string | null;
};

export async function GET(request: Request) {
  const access = await resolveAurelsAccess(request, "viewer");
  if (access instanceof Response) return access;
  const workspaceId = access.workspaceId;
  const params = new URL(request.url).searchParams;
  if (params.get("summary") === "pending") {
    if (access.demo) {
      return NextResponse.json({ pending: tenant(workspaceId).approvals.filter(approval => approval.status === "PENDING").length });
    }
    const { count, error } = await createServerClient().from("aurels_approvals")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .eq("status", "PENDING");
    if (error || count === null) {
      return NextResponse.json({ error: { code: 503, message: "Unable to count pending approvals" } }, { status: 503 });
    }
    return NextResponse.json({ pending: count });
  }
  const capabilities = { can_resolve: canResolveApprovals(access.role, access) };
  const privateHeaders = { "Cache-Control": "private, no-store" };
  const reviewProjection = params.get("projection") === "review";
  const parsed = parseApprovalPageQuery(params);
  if (!parsed.ok) return NextResponse.json({ error: { code: 400, message: parsed.error } }, { status: 400 });

  if (access.demo) {
    const state = tenant(workspaceId);
    const page = paginateApprovals(state.approvals, parsed.query);
    return NextResponse.json({
      ...page,
      capabilities,
      approvals: page.approvals.map((approval) => {
        const event = state.audit.find((item) => item.id === approval.audit_id);
        const details = reviewProjection
          ? { review: event ? projectApprovalReview(event, capabilities.can_resolve) : null }
          : { audit_event: event ? auditEventForReading(event) : null };
        const { id, audit_id, status, created_at, resolved_at, resolved_by, rationale, tenant_id } = approval;
        if (!reviewProjection) return { id, audit_id, status, created_at, resolved_at, resolved_by, rationale, tenant_id, ...details };
        return { id, audit_event_id: audit_id, status, created_at, resolved_at, resolved_by, rationale, ...details };
      }),
    }, { headers: privateHeaders });
  }

  const db = createServerClient();
  const oldestFirst = parsed.query.status === "PENDING";
  let query = db.from("aurels_approvals")
    .select(reviewProjection ? "id,audit_event_id,status,created_at,resolved_at,resolved_by,rationale" : "id,audit_event_id,status,created_at,resolved_at,resolved_by")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: oldestFirst })
    .order("id", { ascending: oldestFirst })
    .limit(parsed.query.limit + 1);
  if (parsed.query.status === "PENDING") query = query.eq("status", "PENDING");
  if (parsed.query.status === "RESOLVED") query = query.in("status", ["APPROVED", "DENIED"]);
  if (parsed.query.cursor) {
    const { created_at, id } = parsed.query.cursor;
    const operator = oldestFirst ? "gt" : "lt";
    query = query.or(`created_at.${operator}.${created_at},and(created_at.eq.${created_at},id.${operator}.${id})`);
  }
  const { data, error } = await query.returns<ApprovalRow[]>();
  if (error) return NextResponse.json({ error: { code: 503, message: "Unable to load approvals" } }, { status: 503 });
  const page = paginateApprovals(data ?? [], parsed.query);
  if (!page.approvals.length) return NextResponse.json({ ...page, capabilities }, { headers: privateHeaders });

  const { data: events, error: auditError } = await db.from("aurels_audit_events")
    .select("id,workspace_id,sequence,created_at,request,result,approval,previous_hash,hash,authorization_request_id,decision_id")
    .eq("workspace_id", workspaceId)
    .in("id", page.approvals.map((approval) => approval.audit_event_id));
  if (auditError) return NextResponse.json({ error: { code: 503, message: "Unable to load approval action context" } }, { status: 503 });
  const auditById = new Map((events ?? []).map((event) => [event.id, event]));
  return NextResponse.json({
    ...page,
    capabilities,
    approvals: page.approvals.map((approval) => {
      const event = auditById.get(approval.audit_event_id);
      const details = reviewProjection
        ? { review: event ? projectApprovalReview(event, capabilities.can_resolve) : null }
        : { audit_event: event ? auditEventForReading(event) : null };
      return { ...approval, ...details };
    }),
  }, { headers: privateHeaders });
}
