import { NextResponse } from "next/server";
import { resolveTenant } from "@/lib/aurels/http";
import { createServerClient } from "@/lib/supabase/server";
import { parseDashboardAuditWindow } from "@/lib/aurels/dashboard-overview";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const workspaceId = await resolveTenant(request);
  if (workspaceId instanceof Response) return workspaceId;
  const params = new URL(request.url).searchParams;
  const window = parseDashboardAuditWindow(params);
  const buckets = Number(params.get("buckets"));
  if (!window.ok || !window.since || !window.until || !Number.isInteger(buckets) || buckets < 1 || buckets > 24 || Date.parse(window.until) - Date.parse(window.since) > 31 * 86_400_000) {
    return NextResponse.json({ error: { message: "A bounded window of at most 31 days and 1–24 buckets is required" } }, { status: 400 });
  }
  const { data, error } = await createServerClient().rpc("aurels_dashboard_analytics", {
    p_workspace_id: workspaceId,
    p_since: window.since,
    p_until: window.until,
    p_buckets: buckets,
  });
  if (error) return NextResponse.json({ error: { message: "Exact chart data is unavailable" } }, { status: 503 });
  return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
