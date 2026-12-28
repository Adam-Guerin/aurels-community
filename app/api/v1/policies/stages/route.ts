import { NextResponse, type NextRequest } from "next/server";
import { PolicySchema, type AurelsPolicy } from "@/lib/aurels/types";
import { jsonError, resolveAurelsAccess } from "@/lib/aurels/http";
import { tenant, type PolicyShadowMetrics } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";
import { readBoundedJsonBody } from "@/lib/http/body";
import { createPolicyStage } from "@/lib/aurels/policy-stages";

const MAX_STAGES = 100;
const EMPTY_METRICS: PolicyShadowMetrics = { observed_count: 0, changed_count: 0, allow_to_block: 0, block_to_allow: 0, allow_to_approval: 0, approval_to_allow: 0, candidate_allow_count: 0, candidate_block_count: 0, candidate_approval_count: 0 };
type StageRow = { id: string; workspace_id: string; policy_id: string; base_version: number; document: AurelsPolicy; status: "staged"; created_at: string; updated_at: string };
type MetricRow = { stage_id: string; bucket_start: string } & PolicyShadowMetrics;

export async function GET(request: NextRequest) {
  const access = await resolveAurelsAccess(request, "admin");
  if (access instanceof Response) return access;
  if (access.demo) {
    const stages = structuredClone(tenant(access.workspaceId).policyStages).map((stage) => ({ ...stage, last_observed_at: stage.metrics.observed_count ? stage.updated_at : null }));
    return NextResponse.json({ stages, window_days: 30 }, { headers: { "Cache-Control": "no-store" } });
  }

  const db = createServerClient();
  const { data, error } = await db.from("aurels_policy_stages").select("id, workspace_id, policy_id, base_version, document, status, created_at, updated_at").eq("workspace_id", access.workspaceId).eq("status", "staged").order("created_at", { ascending: false }).limit(MAX_STAGES);
  if (error) return jsonError("Unable to load staged policies", 503);
  const rows = (data ?? []) as StageRow[];
  const stageIds = rows.map((stage) => stage.id);
  const metricsByStage = new Map<string, PolicyShadowMetrics>();
  const lastObservedByStage = new Map<string, string>();
  if (stageIds.length) {
    const cutoff = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const { data: metrics, error: metricsError } = await db.from("aurels_policy_shadow_metrics").select("stage_id, bucket_start, observed_count, changed_count, allow_to_block, block_to_allow, allow_to_approval, approval_to_allow, candidate_allow_count, candidate_block_count, candidate_approval_count").eq("workspace_id", access.workspaceId).in("stage_id", stageIds).gte("bucket_start", cutoff);
    if (metricsError) return jsonError("Unable to load policy shadow observations", 503);
    for (const row of (metrics ?? []) as MetricRow[]) {
      const total = metricsByStage.get(row.stage_id) ?? { ...EMPTY_METRICS };
      for (const field of Object.keys(EMPTY_METRICS) as Array<keyof PolicyShadowMetrics>) total[field] += Number(row[field]) || 0;
      metricsByStage.set(row.stage_id, total);
      if (!lastObservedByStage.has(row.stage_id) || row.bucket_start > lastObservedByStage.get(row.stage_id)!) lastObservedByStage.set(row.stage_id, row.bucket_start);
    }
  }
  const stages = rows.map((stage) => ({ ...stage, metrics: metricsByStage.get(stage.id) ?? { ...EMPTY_METRICS }, last_observed_at: lastObservedByStage.get(stage.id) ?? null }));
  return NextResponse.json({ stages, window_days: 30 }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const access = await resolveAurelsAccess(request, "admin");
  if (access instanceof Response) return access;
  const payload = await readBoundedJsonBody(request, 32_000);
  if (payload instanceof Response) return payload;
  const parsed = PolicySchema.safeParse(payload.body);
  if (!parsed.success) return jsonError(parsed.error.issues.map((issue) => issue.message).join("; "), 422);
  const candidate = parsed.data as AurelsPolicy;

  const result = await createPolicyStage(access.workspaceId, access.demo, candidate);
  if (!result.ok) return jsonError(result.message, result.status);
  return NextResponse.json({ stage: result.stage }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
