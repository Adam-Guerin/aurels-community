import type { AurelActionRequest } from "@/lib/actions/protocol";
import type { AgentAssetKind, AgentAssetStatus, AgentAssetEdge } from "@/lib/agent-graph/exposure";

export interface ObservedAgentAsset {
  externalId: string;
  kind: AgentAssetKind;
  name: string;
  status: AgentAssetStatus;
  ownerId: string | null;
  provider: string | null;
}

export interface ObservedAgentEdge {
  source: Pick<ObservedAgentAsset, "externalId" | "kind">;
  target: Pick<ObservedAgentAsset, "externalId" | "kind">;
  relationship: AgentAssetEdge["relationship"];
}

export interface AgentObservation {
  source: string;
  assets: ObservedAgentAsset[];
  edges: ObservedAgentEdge[];
}

export const actionToAgentObservation = (action: AurelActionRequest): AgentObservation => {
  const agentExternalId = action.agent.identity?.id ?? action.agent.id ?? `unknown:${action.integration}`;
  const agent: ObservedAgentAsset = {
    externalId: agentExternalId,
    kind: "agent",
    name: action.agent.identity?.purpose ?? action.agent.id ?? "Unknown agent",
    status: "shadow",
    ownerId: action.agent.identity?.ownerId ?? null,
    provider: action.integration,
  };
  const mcpServerId = readMcpServerId(action);
  const tool: ObservedAgentAsset = {
    externalId: `${mcpServerId ?? action.integration}:${action.action.name}`,
    kind: "tool",
    name: action.action.name,
    status: "shadow",
    ownerId: null,
    provider: action.integration,
  };
  const identityAssets = identityAssetsFor(action);
  const identityEdges = identityEdgesFor(action, agent);
  if (!mcpServerId) {
    return {
      source: action.integration,
      assets: [agent, tool, ...identityAssets],
      edges: [{ source: ref(agent), target: ref(tool), relationship: "calls" }, ...identityEdges],
    };
  }
  const mcpServer: ObservedAgentAsset = {
    externalId: mcpServerId,
    kind: "mcp_server",
    name: mcpServerId,
    status: "shadow",
    ownerId: null,
    provider: action.integration,
  };
  return {
    source: action.integration,
    assets: [agent, mcpServer, tool, ...identityAssets],
    edges: [
      { source: ref(agent), target: ref(mcpServer), relationship: "uses" },
      { source: ref(mcpServer), target: ref(tool), relationship: "calls" },
      ...identityEdges,
    ],
  };
};

const identityAssetsFor = (action: AurelActionRequest): ObservedAgentAsset[] => {
  const assets: ObservedAgentAsset[] = [];
  const ownerId = action.agent.identity?.ownerId;
  if (ownerId) assets.push(identityAsset(ownerId, "Agent owner", action.integration));

  const requesterId = action.requester?.accountId ?? action.requester?.senderId;
  if (requesterId && requesterId !== ownerId) assets.push(identityAsset(requesterId, "Action requester", action.integration));

  const credentialId = action.agent.identity?.credentialId;
  if (credentialId) {
    assets.push({
      externalId: credentialId,
      kind: "credential",
      name: "Agent execution credential",
      status: "shadow",
      ownerId: ownerId ?? null,
      provider: action.integration,
    });
  }
  return assets;
};

const identityEdgesFor = (action: AurelActionRequest, agent: ObservedAgentAsset): ObservedAgentEdge[] => {
  const edges: ObservedAgentEdge[] = [];
  const ownerId = action.agent.identity?.ownerId;
  if (ownerId) edges.push({ source: { externalId: ownerId, kind: "identity" }, target: ref(agent), relationship: "owns" });

  const credentialId = action.agent.identity?.credentialId;
  if (credentialId) {
    edges.push({ source: ref(agent), target: { externalId: credentialId, kind: "credential" }, relationship: "runs_as" });
  }
  return edges;
};

const identityAsset = (externalId: string, name: string, provider: string): ObservedAgentAsset => ({
  externalId,
  kind: "identity",
  name,
  status: "shadow",
  ownerId: null,
  provider,
});

const ref = (asset: ObservedAgentAsset): Pick<ObservedAgentAsset, "externalId" | "kind"> => ({
  externalId: asset.externalId,
  kind: asset.kind,
});

const readMcpServerId = (action: AurelActionRequest): string | null => {
  const value = action.context?.metadata?.mcp_server_id;
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 256) : null;
};
