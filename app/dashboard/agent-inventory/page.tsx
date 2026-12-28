"use client";

import { useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { WorkspaceFrame } from "@/app/components/design-system/workspace-frame";
import { Button, MetricCard, PageHeading, Panel, Status, SurfaceState } from "@/app/components/design-system/primitives";
import { DataTable, type Column } from "@/app/components/design-system/data";
import { useDashboardRole } from "@/app/dashboard/SessionBootstrap";
import { AgentRegistry } from "./AgentRegistry";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";

type Asset = {
  id: string;
  kind: string;
  name: string;
  status: "sanctioned" | "shadow" | "orphaned" | "disabled";
  owner_id: string | null;
  provider: string | null;
  last_seen_at: string;
};
type Finding = { code: string; assetId: string; riskScore: number; reason: string; pathAssetIds?: string[] };
type ContainmentRecommendation = { assetId: string; targetStatus: "disabled"; riskScore: number; reason: string };
type StatusEvent = { id: string; asset_id: string; previous_status: string; next_status: string; reason: string | null; created_at: string };
type ObservedEdge = { id: string; source_asset_id: string; target_asset_id: string; relationship: string; last_seen_at: string };
type Graph = { assets: Asset[]; edges: ObservedEdge[]; statusEvents: StatusEvent[]; exposure: { riskScore: number; findings: Finding[] }; containmentRecommendations: ContainmentRecommendation[] };

export default function AgentInventoryPage() {
  const apiKey = SESSION_AUTH_VALUE;
  const canManageAssets = useDashboardRole() === "admin";
  const [graph, setGraph] = useState<Graph | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [graphDenied, setGraphDenied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [updatingAssetId, setUpdatingAssetId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setGraphDenied(false);
    try {
      const response = await fetch("/api/v1/workspace/agent-graph", { headers: apiKeyHeaders(apiKey), cache: "no-store" });
      if (response.status === 401 || response.status === 403) {
        setGraph(null);
        setGraphDenied(true);
        throw new Error("Workspace access is required to inspect observed assets.");
      }
      if (!response.ok) throw new Error("The inventory service could not load observed assets.");
      setGraph(await response.json() as Graph);
      setError(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The inventory service is unavailable."); }
    finally { setLoading(false); }
  };

  const updateAssetStatus = async (id: string, status: "sanctioned" | "disabled", reason?: string) => {
    setUpdatingAssetId(id);
    try {
      const response = await fetch("/api/v1/workspace/agent-assets", {
        method: "PATCH",
        headers: { "content-type": "application/json", ...apiKeyHeaders(apiKey) },
        body: JSON.stringify({ id, status, reason }),
      });
      if (!response.ok) throw new Error(response.status === 403 ? "Asset management requires a workspace administrator." : "The inventory change could not be saved.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The inventory change could not be saved."); }
    finally { setUpdatingAssetId(null); }
  };

  useEffect(() => {
    void load();
    // The dashboard layout has already established the workspace session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totals = useMemo(
    () => ({
      agents: graph?.assets.filter((asset) => asset.kind === "agent").length ?? 0,
      mcp: graph?.assets.filter((asset) => asset.kind === "mcp_server").length ?? 0,
      shadow: graph?.assets.filter((asset) => asset.status === "shadow").length ?? 0,
    }),
    [graph]
  );
  const names = new Map(graph?.assets.map(asset => [asset.id, asset.name]));
  const relationshipColumns: Column<ObservedEdge>[] = [
    { id: "source", title: "Source", rowHeader: true, cell: edge => names.get(edge.source_asset_id) ?? "Outside loaded inventory" },
    { id: "relationship", title: "Observed relationship", cell: edge => edge.relationship.replaceAll("_", " ") },
    { id: "target", title: "Target", cell: edge => names.get(edge.target_asset_id) ?? "Outside loaded inventory" },
    { id: "seen", title: "Last observed", cell: edge => <time dateTime={edge.last_seen_at}>{new Date(edge.last_seen_at).toLocaleString()}</time> },
  ];

  return <WorkspaceFrame page="Agents">
    <PageHeading title="Agents" description="Register runtime identities and inspect observed relationships in this workspace." />
    <div className="au-stack">
      <AgentRegistry />
      <Panel title="Observed relationships"
        description="Directional links reported by integrations. Observations show coverage and do not change authorization."
        className="au-table-panel"
        action={<Button onClick={() => void load()} disabled={loading || Boolean(updatingAssetId)}><RefreshCw size={16} aria-hidden="true" /> Refresh</Button>}>
        {error && <SurfaceState kind={graphDenied ? "denied" : "error"} title={graphDenied ? "Workspace access required" : "Observed inventory degraded"} detail={error} />}
        {!graph && loading && <SurfaceState kind="loading" title="Loading observed relationships" />}
        {graph && <DataTable label="Observed relationships" columns={relationshipColumns} rows={graph.edges} rowKey={edge => edge.id}
          empty={<SurfaceState kind="empty" title="No relationships reported" detail="Connected integrations can emit asset and tool observations." />} />}
      </Panel>
      {graph && <>
        <div className="au-metrics" aria-label="Observed assets and exposure">
          <MetricCard label="Assets observed" value={graph.assets.length} detail={`${totals.agents} agents · ${totals.mcp} MCP servers`} />
          <MetricCard label="Relationships" value={graph.edges.length} detail="Within the loaded graph" />
          <MetricCard label="Exposure score" value={graph.exposure.riskScore} detail="Observed inventory only" />
          <MetricCard label="Shadow assets" value={totals.shadow} detail="Observed without sanction" />
        </div>
        <Panel title="Observed assets" className="au-table-panel">
          <DataTable label="Observed assets" columns={[
            { id: "name", title: "Asset", rowHeader: true, cell: asset => asset.name },
            { id: "kind", title: "Kind", cell: asset => asset.kind.replaceAll("_", " ") },
            { id: "owner", title: "Owner", cell: asset => asset.owner_id ?? "Unassigned" },
            { id: "provider", title: "Provider", cell: asset => asset.provider ?? "Unknown" },
            { id: "status", title: "Status", cell: asset => <Status tone={asset.status === "sanctioned" ? "positive" : asset.status === "shadow" ? "warning" : "neutral"}>{asset.status}</Status> },
            ...(canManageAssets ? [{ id: "actions", title: "Actions", cell: (asset: Asset) => <div className="au-actions">
              {asset.kind === "mcp_server" && asset.status === "shadow" &&
                <Button disabled={Boolean(updatingAssetId)} onClick={() => void updateAssetStatus(asset.id, "sanctioned")}>Sanction</Button>}
              {asset.status !== "disabled" &&
                <Button disabled={Boolean(updatingAssetId)} onClick={() => void updateAssetStatus(asset.id, "disabled", "Manually contained from agent inventory")}>Disable</Button>}
            </div> }] : []),
          ]} rows={graph.assets} rowKey={asset => asset.id} empty={<SurfaceState kind="empty" title="No assets observed" />} />
        </Panel>
        <div className="au-columns">
          <Panel title="Exposure findings">
            {graph.exposure.findings.length ? <dl className="au-summary-list">{graph.exposure.findings.map(finding =>
              <div key={`${finding.code}:${finding.assetId}`}><dt>{names.get(finding.assetId) ?? finding.assetId} · {finding.code.replaceAll("_", " ")}</dt>
                <dd>{finding.riskScore}<p className="au-muted">{finding.reason}</p>
                  {finding.pathAssetIds?.length ? <p className="au-muted">{finding.pathAssetIds.map(id => names.get(id) ?? id).join(" → ")}</p> : null}
                </dd></div>)}</dl>
              : <SurfaceState kind="empty" title="No findings in the observed inventory" />}
          </Panel>
          <Panel title="Containment evidence">
            {graph.statusEvents.length ? <dl className="au-summary-list">{graph.statusEvents.map(event =>
              <div key={event.id}><dt>{names.get(event.asset_id) ?? event.asset_id}</dt><dd>{event.previous_status} → {event.next_status}
                {event.reason && <p className="au-muted">{event.reason}</p>}
                <time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString()}</time></dd></div>)}</dl>
              : <SurfaceState kind="empty" title="No containment decisions recorded" />}
          </Panel>
        </div>
        {canManageAssets && graph.containmentRecommendations.length > 0 && <Panel title="Recommended containment"
          description="Disabling an observed asset records status and reason. Enforcement depends on the configured runtime controls.">
          <dl className="au-summary-list">{graph.containmentRecommendations.map(recommendation =>
            <div key={recommendation.assetId}><dt>{names.get(recommendation.assetId) ?? recommendation.assetId}</dt>
              <dd><p>{recommendation.reason}</p><Button disabled={Boolean(updatingAssetId)} onClick={() => void updateAssetStatus(recommendation.assetId, recommendation.targetStatus, recommendation.reason)}>
                Contain · {recommendation.riskScore}</Button></dd></div>)}</dl>
        </Panel>}
      </>}
    </div>
  </WorkspaceFrame>;
}
