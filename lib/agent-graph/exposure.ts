export type AgentAssetKind = "agent" | "mcp_server" | "tool" | "model" | "identity" | "credential" | "data_resource";
export type AgentAssetStatus = "sanctioned" | "shadow" | "orphaned" | "disabled";

export interface AgentAsset {
  id: string;
  externalId?: string | null;
  kind: AgentAssetKind;
  name: string;
  status: AgentAssetStatus;
  ownerId: string | null;
}

export interface AgentAssetEdge {
  sourceId: string;
  targetId: string;
  relationship: "uses" | "calls" | "can_access" | "runs_as" | "delegates_to" | "owns";
}

export interface AgentExposureFinding {
  code:
    | "orphaned_agent"
    | "shadow_agent"
    | "unsanctioned_mcp"
    | "unowned_sensitive_path"
    | "toxic_combination"
    | "maker_mode_privilege_escalation";
  assetId: string;
  riskScore: number;
  reason: string;
  pathAssetIds?: string[];
}

export interface AgentExposureSummary {
  riskScore: number;
  findings: AgentExposureFinding[];
}

const SENSITIVE_KINDS = new Set<AgentAssetKind>(["credential", "data_resource"]);
const MAX_REACHABILITY_HOPS = 6;
const MAX_REACHABILITY_NODES = 1_000;

export const summarizeAgentExposure = (assets: AgentAsset[], edges: AgentAssetEdge[]): AgentExposureSummary => {
  const assetById = new Map(assets.map((item) => [item.id, item]));
  const edgesBySource = new Map<string, AgentAssetEdge[]>();
  const edgesByTarget = new Map<string, AgentAssetEdge[]>();
  for (const edge of edges) {
    const outgoing = edgesBySource.get(edge.sourceId) ?? [];
    outgoing.push(edge);
    edgesBySource.set(edge.sourceId, outgoing);
    const incoming = edgesByTarget.get(edge.targetId) ?? [];
    incoming.push(edge);
    edgesByTarget.set(edge.targetId, incoming);
  }
  const findings = assets.flatMap((asset) => findingsForAsset(asset, edgesBySource, edgesByTarget, assetById));
  return { riskScore: Math.max(0, ...findings.map((finding) => finding.riskScore)), findings };
};

const findingsForAsset = (
  asset: AgentAsset,
  edgesBySource: Map<string, AgentAssetEdge[]>,
  edgesByTarget: Map<string, AgentAssetEdge[]>,
  assetById: Map<string, AgentAsset>
): AgentExposureFinding[] => {
  const findings: AgentExposureFinding[] = [];
  if (asset.kind === "agent" && asset.status === "orphaned") {
    findings.push({ code: "orphaned_agent", assetId: asset.id, riskScore: 95, reason: "Agent has no active accountable owner" });
  }
  if (asset.kind === "agent" && asset.status === "shadow") {
    findings.push({ code: "shadow_agent", assetId: asset.id, riskScore: 80, reason: "Agent was observed outside the approved inventory" });
  }
  if (asset.kind === "mcp_server" && asset.status !== "sanctioned") {
    findings.push({ code: "unsanctioned_mcp", assetId: asset.id, riskScore: 85, reason: "MCP server is not sanctioned for use" });
  }
  const sensitivePath = asset.kind === "agent" ? findSensitiveAssetPath(asset.id, edgesBySource, assetById) : null;
  if (asset.kind === "agent" && !asset.ownerId && sensitivePath) {
    findings.push({
      code: "unowned_sensitive_path",
      assetId: asset.id,
      riskScore: 90,
      reason: "Unowned agent reaches a credential or sensitive data resource",
      pathAssetIds: sensitivePath,
    });
  }
  if (asset.kind === "agent" && (asset.status === "shadow" || asset.status === "orphaned") && sensitivePath) {
    findings.push({
      code: "toxic_combination",
      assetId: asset.id,
      riskScore: asset.status === "orphaned" ? 95 : 90,
      reason: "Unmanaged agent reaches a credential or sensitive data resource through its execution chain",
      pathAssetIds: sensitivePath,
    });
  }
  const makerModePath = asset.kind === "agent" ? findMakerModePath(asset, edgesBySource, edgesByTarget, assetById) : null;
  if (makerModePath) {
    findings.push({
      code: "maker_mode_privilege_escalation",
      assetId: asset.id,
      riskScore: 95,
      reason: "A delegated requester can execute with the agent owner's credential",
      pathAssetIds: makerModePath,
    });
  }
  return findings;
};

const findMakerModePath = (
  agent: AgentAsset,
  edgesBySource: Map<string, AgentAssetEdge[]>,
  edgesByTarget: Map<string, AgentAssetEdge[]>,
  assetById: Map<string, AgentAsset>
): string[] | null => {
  if (!agent.ownerId || agent.status === "disabled") return null;
  const credentialEdge = (edgesBySource.get(agent.id) ?? []).find(
    (edge) => edge.relationship === "runs_as" && assetById.get(edge.targetId)?.kind === "credential"
  );
  if (!credentialEdge) return null;
  const delegationEdge = (edgesByTarget.get(agent.id) ?? []).find((edge) => {
    if (edge.relationship !== "delegates_to") return false;
    const requester = assetById.get(edge.sourceId);
    return requester?.kind === "identity" && (requester.externalId ?? requester.id) !== agent.ownerId;
  });
  return delegationEdge ? [delegationEdge.sourceId, agent.id, credentialEdge.targetId] : null;
};

const findSensitiveAssetPath = (
  sourceId: string,
  edgesBySource: Map<string, AgentAssetEdge[]>,
  assetById: Map<string, AgentAsset>
): string[] | null => {
  if (assetById.get(sourceId)?.status === "disabled") return null;

  const visited = new Set<string>([sourceId]);
  const queue: Array<{ id: string; depth: number; pathAssetIds: string[] }> = [{ id: sourceId, depth: 0, pathAssetIds: [sourceId] }];

  for (let index = 0; index < queue.length && visited.size <= MAX_REACHABILITY_NODES; index += 1) {
    const current = queue[index];
    if (current.depth >= MAX_REACHABILITY_HOPS) continue;

    for (const edge of edgesBySource.get(current.id) ?? []) {
      if (visited.has(edge.targetId)) continue;
      const target = assetById.get(edge.targetId);
      if (!target || target.status === "disabled") continue;
      const pathAssetIds = [...current.pathAssetIds, target.id];
      if (SENSITIVE_KINDS.has(target.kind)) return pathAssetIds;

      visited.add(target.id);
      queue.push({ id: target.id, depth: current.depth + 1, pathAssetIds });
    }
  }

  return null;
};
