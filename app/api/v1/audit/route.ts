import { NextResponse } from "next/server";
import { paginateAuditEvents, parseAuditPageQuery } from "@/lib/aurels/audit-pagination";
import { resolveTenant } from "@/lib/aurels/http";
import { tenant } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";
import { auditEventForReading } from "@/lib/aurels/audit";

export async function GET(request: Request) {
  const workspaceId = await resolveTenant(request);
  if (workspaceId instanceof Response) return workspaceId;

  const url = new URL(request.url);
  const parsed = parseAuditPageQuery(url.searchParams);
  if (!parsed.ok) return NextResponse.json({ error: { code: 400, message: parsed.error } }, { status: 400 });

  if (request.headers.get("x-aurels-demo") === "local-demo" && process.env.NODE_ENV !== "production") {
    const page = paginateAuditEvents(tenant(workspaceId).audit.slice().reverse(), parsed.query);
    return NextResponse.json({ ...page, events: page.events.map(auditEventForReading) }, { headers: { "Cache-Control": "private, no-store" } });
  }

  let query = createServerClient()
    .from("aurels_audit_events")
    .select("id,workspace_id,sequence,created_at,request,result,approval,previous_hash,hash,authorization_request_id,decision_id")
    .eq("workspace_id", workspaceId)
    .order("sequence", { ascending: false })
    .limit(parsed.query.limit + 1);
  if (parsed.query.beforeSequence !== undefined) query = query.lt("sequence", parsed.query.beforeSequence);
  if (parsed.query.since) query = query.gte("created_at", parsed.query.since);
  if (parsed.query.until) query = query.lt("created_at", parsed.query.until);
  if (parsed.query.decision) query = query.eq("result->>decision", parsed.query.decision);
  if (parsed.query.agentId) query = query.eq("request->agent->>id", parsed.query.agentId);
  if (parsed.query.kind === "decision") query = query.is("approval", null);
  if (parsed.query.search) {
    const pattern = `%${parsed.query.search}%`;
    query = query.or([
      `request->agent->>id.ilike.${pattern}`,
      `request->agent->>name.ilike.${pattern}`,
      `request->action->>provider.ilike.${pattern}`,
      `request->action->>operation.ilike.${pattern}`,
      `request->action->>category.ilike.${pattern}`,
      `result->>decision.ilike.${pattern}`,
    ].join(","));
  }

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: { code: 503, message: "Unable to load audit events" } }, { status: 503 });
  const page = paginateAuditEvents(data ?? [], parsed.query);
  return NextResponse.json({ ...page, events: page.events.map(auditEventForReading) }, { headers: { "Cache-Control": "private, no-store" } });
}
