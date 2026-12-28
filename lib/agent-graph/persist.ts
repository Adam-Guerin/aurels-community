import type { SupabaseClient } from "@supabase/supabase-js";
import type { AurelActionRequest } from "@/lib/actions/protocol";
import { actionToAgentObservation, type AgentObservation } from "@/lib/agent-graph/observe";

type StoredAsset = { id: string; external_id: string; kind: string };
type ExistingAssetStatus = { external_id: string; kind: string; status: string };

export const recordAgentObservation = async (
  db: SupabaseClient,
  workspaceId: string,
  action: AurelActionRequest
): Promise<{ error: string | null }> => {
  const observation = actionToAgentObservation(action);
  return recordAgentGraphObservation(db, workspaceId, observation, action.timestamp);
};

export const recordAgentGraphObservation = async (
  db: SupabaseClient,
  workspaceId: string,
  observation: AgentObservation,
  observedAt = new Date().toISOString()
): Promise<{ error: string | null }> => {
  const { data: existing, error: existingError } = await db
    .from("agent_assets")
    .select("external_id, kind, status")
    .eq("workspace_id", workspaceId)
    .in("external_id", observation.assets.map((asset) => asset.externalId));
  if (existingError) return { error: existingError.message };
  const statusByAsset = new Map(
    ((existing ?? []) as ExistingAssetStatus[]).map((asset) => [assetKey(asset.kind, asset.external_id), asset.status])
  );
  const assets = observation.assets.map((asset) => ({
    workspace_id: workspaceId,
    external_id: asset.externalId,
    kind: asset.kind,
    name: asset.name,
    status: statusByAsset.get(assetKey(asset.kind, asset.externalId)) ?? asset.status,
    owner_id: asset.ownerId,
    provider: asset.provider,
    source: observation.source,
    last_seen_at: observedAt,
  }));
  const { data, error } = await db
    .from("agent_assets")
    .upsert(assets, { onConflict: "workspace_id,kind,external_id" })
    .select("id, external_id, kind");
  if (error) return { error: error.message };

  const assetIds = indexAssetIds((data ?? []) as StoredAsset[]);
  const edges = observation.edges.flatMap((edge) => {
    const sourceId = assetIds.get(assetKey(edge.source.kind, edge.source.externalId));
    const targetId = assetIds.get(assetKey(edge.target.kind, edge.target.externalId));
    if (!sourceId || !targetId) return [];
    return [{ workspace_id: workspaceId, source_asset_id: sourceId, target_asset_id: targetId, relationship: edge.relationship, last_seen_at: observedAt }];
  });
  if (!edges.length) return { error: null };

  const { error: edgeError } = await db
    .from("agent_asset_edges")
    .upsert(edges, { onConflict: "workspace_id,source_asset_id,target_asset_id,relationship" });
  return { error: edgeError?.message ?? null };
};

const indexAssetIds = (assets: StoredAsset[]) =>
  new Map(assets.map((asset) => [assetKey(asset.kind, asset.external_id), asset.id]));

const assetKey = (kind: string, externalId: string) => `${kind}:${externalId}`;
