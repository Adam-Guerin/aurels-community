import type { NextRequest } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { summarizeAgentExposure, type AgentAsset, type AgentAssetEdge } from "@/lib/agent-graph/exposure";
import { recommendAgentContainments } from "@/lib/agent-graph/remediation";
import { err, json } from "@/lib/respond";

const MAX_GRAPH_ASSETS = 1_000;
const MAX_GRAPH_EDGES = 2_000;

export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (auth instanceof Response) return auth;

  const [assetsResult, edgesResult, statusEventsResult] = await Promise.all([
    auth.db
      .from("agent_assets")
      .select("id, kind, name, status, owner_id, provider, external_id, first_seen_at, last_seen_at")
      .eq("workspace_id", auth.workspace_id)
      .order("last_seen_at", { ascending: false })
      .limit(MAX_GRAPH_ASSETS),
    auth.db
      .from("agent_asset_edges")
      .select("id, source_asset_id, target_asset_id, relationship, first_seen_at, last_seen_at")
      .eq("workspace_id", auth.workspace_id)
      .order("last_seen_at", { ascending: false })
      .limit(MAX_GRAPH_EDGES),
    auth.db
      .from("agent_asset_status_events")
      .select("id, asset_id, previous_status, next_status, actor_api_key_id, actor_user_id, reason, created_at")
      .eq("workspace_id", auth.workspace_id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  if (assetsResult.error || edgesResult.error || statusEventsResult.error) return err("Agent inventory service unavailable", 503);

  const assets = (assetsResult.data ?? []).map(toExposureAsset);
  const edges = (edgesResult.data ?? []).map(toExposureEdge);
  const exposure = summarizeAgentExposure(assets, edges);
  const disabledAssetIds = new Set(assets.filter((asset) => asset.status === "disabled").map((asset) => asset.id));
  return json({
    assets: assetsResult.data ?? [],
    edges: edgesResult.data ?? [],
    statusEvents: statusEventsResult.data ?? [],
    exposure,
    containmentRecommendations: recommendAgentContainments(exposure.findings).filter((recommendation) => !disabledAssetIds.has(recommendation.assetId)),
  });
}

const toExposureAsset = (asset: Record<string, unknown>): AgentAsset => ({
  id: String(asset.id),
  externalId: typeof asset.external_id === "string" ? asset.external_id : null,
  kind: asset.kind as AgentAsset["kind"],
  name: String(asset.name),
  status: asset.status as AgentAsset["status"],
  ownerId: typeof asset.owner_id === "string" ? asset.owner_id : null,
});

const toExposureEdge = (edge: Record<string, unknown>): AgentAssetEdge => ({
  sourceId: String(edge.source_asset_id),
  targetId: String(edge.target_asset_id),
  relationship: edge.relationship as AgentAssetEdge["relationship"],
});
