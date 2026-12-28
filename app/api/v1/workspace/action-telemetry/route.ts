import { type NextRequest } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { err, json } from "@/lib/respond";
import { paginateActivityRows, parseActivityPageQuery } from "@/lib/aurels/activity-pagination";

export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (auth instanceof Response) return auth;
  const url = new URL(req.url);
  const actionId = url.searchParams.get("action_id");
  const parsed = parseActivityPageQuery(url.searchParams);
  if (!parsed.ok) return err(parsed.error, 400);
  const { limit, cursor } = parsed.query;
  let query = auth.db.from("action_telemetry_events")
    .select("id, workspace_id, action_id, integration, trace_id, agent_id, outcome_status, duration_ms, error_category, timings, metadata, event_hash, created_at")
    .eq("workspace_id", auth.workspace_id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);
  if (cursor) query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
  if (actionId) query = query.eq("action_id", actionId);
  const { data, error } = await query;
  if (error) return err("Action telemetry service unavailable", 503);
  const page = paginateActivityRows(data ?? [], parsed.query);
  const events = page.rows;
  return json({
    events,
    pagination: page.pagination,
  });
}
