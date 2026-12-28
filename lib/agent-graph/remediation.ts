import type { AgentExposureFinding } from "@/lib/agent-graph/exposure";

export interface AgentContainmentRecommendation {
  assetId: string;
  targetStatus: "disabled";
  riskScore: number;
  reason: string;
}

export const recommendAgentContainments = (findings: AgentExposureFinding[]): AgentContainmentRecommendation[] => {
  const byAssetId = new Map<string, AgentExposureFinding>();
  for (const finding of findings) {
    const current = byAssetId.get(finding.assetId);
    if (!current || finding.riskScore > current.riskScore) byAssetId.set(finding.assetId, finding);
  }

  return [...byAssetId.values()]
    .sort((left, right) => right.riskScore - left.riskScore || left.assetId.localeCompare(right.assetId))
    .map((finding) => ({
      assetId: finding.assetId,
      targetStatus: "disabled" as const,
      riskScore: finding.riskScore,
      reason: `Containment recommended: ${finding.reason}`,
    }));
};
