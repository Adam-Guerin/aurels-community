import { NextResponse } from "next/server";
import { parseDashboardAuditWindow, parseDashboardOverview, summarizeAuditEvents } from "@/lib/aurels/dashboard-overview";
import { resolveTenant } from "@/lib/aurels/http";
import { tenant } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const workspaceId = await resolveTenant(request);
  if (workspaceId instanceof Response) return workspaceId;
  const window = parseDashboardAuditWindow(new URL(request.url).searchParams);
  if (!window.ok) return NextResponse.json({ error: { code: 400, message: window.error } }, { status: 400 });

  if (request.headers.get("x-aurels-demo") === "local-demo" && process.env.NODE_ENV !== "production") {
    const events = tenant(workspaceId).audit.filter((event) => !event.approval &&
      (!window.since || Date.parse(event.created_at) >= Date.parse(window.since)) &&
      (!window.until || Date.parse(event.created_at) < Date.parse(window.until))
    );
    return NextResponse.json(summarizeAuditEvents(events));
  }

  const { data, error } = await createServerClient().rpc("aurels_audit_summary", {
    p_workspace_id: workspaceId,
    p_since: window.since ?? null,
    p_until: window.until ?? null,
  });
  if (error) return NextResponse.json({ error: { code: 503, message: "Unable to calculate exact audit summary" } }, { status: 503 });
  const summary = parseDashboardOverview(data);
  if (!summary) return NextResponse.json({ error: { code: 503, message: "Audit summary returned an invalid response" } }, { status: 503 });
  return NextResponse.json(summary, { headers: { "Cache-Control": "private, no-store" } });
}
