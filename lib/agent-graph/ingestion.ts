import { z } from "zod";
import type { AgentObservation, ObservedAgentAsset, ObservedAgentEdge } from "@/lib/agent-graph/observe";

const AssetKind = z.enum(["agent", "mcp_server", "tool", "model", "identity", "credential", "data_resource"]);
const Relationship = z.enum(["uses", "calls", "can_access", "runs_as", "delegates_to", "owns"]);
const AssetReference = z.object({ externalId: z.string().min(1).max(256), kind: AssetKind });
const IncomingObservation = z.object({
  source: z.string().min(1).max(128),
  assets: z.array(z.object({
    externalId: z.string().min(1).max(256),
    kind: AssetKind,
    name: z.string().min(1).max(512),
    ownerId: z.string().max(256).optional(),
    provider: z.string().max(128).optional(),
  })).min(1).max(500),
  edges: z.array(z.object({ source: AssetReference, target: AssetReference, relationship: Relationship })).max(2_000),
});

export const parseAgentGraphObservation = (input: unknown): AgentObservation => {
  const parsed = IncomingObservation.parse(input);
  const assets: ObservedAgentAsset[] = parsed.assets.map((asset) => ({
    ...asset,
    status: "shadow",
    ownerId: asset.ownerId ?? null,
    provider: asset.provider ?? null,
  }));
  const assetKeys = new Set(assets.map((asset) => assetKey(asset.kind, asset.externalId)));
  const edges: ObservedAgentEdge[] = parsed.edges.map((edge) => ({ ...edge }));
  if (edges.some((edge) => !assetKeys.has(assetKey(edge.source.kind, edge.source.externalId)) || !assetKeys.has(assetKey(edge.target.kind, edge.target.externalId)))) {
    throw new Error("Graph edges must reference submitted assets");
  }
  return { source: parsed.source, assets, edges };
};

const assetKey = (kind: string, externalId: string) => `${kind}:${externalId}`;
