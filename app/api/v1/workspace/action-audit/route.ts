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

  let query = auth.db
    .from("action_audit_logs")
    .select("id, workspace_id, action_id, integration, agent_id, decision, reason, risk_score, rule_ids, policy_version, trace_id, payload_hash, audit_signature, audit_signature_version, created_at")
    .eq("workspace_id", auth.workspace_id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);
  if (cursor) query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
  if (actionId) query = query.eq("action_id", actionId);

  const { data, error } = await query;
  if (error) return err("Action audit service unavailable", 503);
  const page = paginateActivityRows(data ?? [], parsed.query);
  const logs = page.rows;
  const actionIds = [...new Set(logs.map((row) => row.action_id))];
  const terminalOutcomes = ["success", "failure", "blocked"];
  let actionIdsWithOutcomes = new Set<string>();
  if (actionIds.length) {
    const { data: outcomes, error: outcomeError } = await auth.db.from("action_telemetry_events")
      .select("action_id")
      .eq("workspace_id", auth.workspace_id)
      .in("action_id", actionIds)
      .in("outcome_status", terminalOutcomes)
      .limit(1_000);
    if (outcomeError) return err("Action outcome status service unavailable", 503);
    actionIdsWithOutcomes = new Set((outcomes ?? []).map((row) => row.action_id));
  }

  return json({
    logs: logs.map((row) => ({ ...row, has_execution_outcome: actionIdsWithOutcomes.has(row.action_id) })),
    pagination: page.pagination,
  });
}
