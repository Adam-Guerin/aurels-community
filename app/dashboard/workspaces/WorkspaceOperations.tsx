"use client";

import { useEffect, useState } from "react";
import { DataTable, type Column } from "@/app/components/design-system/data";
import { Button, Panel, Status, SurfaceState } from "@/app/components/design-system/primitives";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";
import type { WorkspaceOpsStatus } from "@/lib/ops-status";

type Check = WorkspaceOpsStatus["checks"][number];
const columns: Column<Check>[] = [
  { id: "check", title: "Check", rowHeader: true, cell: check => check.name },
  { id: "result", title: "Status", cell: check => <Status tone={check.status === "ok" ? "positive" : check.status === "warn" ? "warning" : "critical"}>
    {check.status === "ok" ? "Healthy" : check.status === "warn" ? "Degraded" : "Failing"}
  </Status> },
  { id: "detail", title: "Detail", cell: check => check.detail },
];

export function WorkspaceOperations() {
  const [status, setStatus] = useState<WorkspaceOpsStatus | null>(null);
  const [error, setError] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/v1/workspace/ops-status", {
      headers: apiKeyHeaders(SESSION_AUTH_VALUE), cache: "no-store", signal: controller.signal,
    }).then(async response => {
      const body = await response.json().catch(() => null);
      if (!controller.signal.aborted) {
        if (Array.isArray(body?.checks)) {
          setStatus(body);
          setError(null);
        } else {
          setError(response.status);
        }
      }
    }).catch(() => { if (!controller.signal.aborted) setError(503); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt]);

  const denied = error === 401 || error === 403;
  return <div className="au-system" id="operations">
    <Panel title="Deployment operations" description="Workspace delivery and verification checks from the control plane."
      action={<Button disabled={loading} onClick={() => { setLoading(true); setAttempt(value => value + 1); }}>Refresh checks</Button>}>
      {loading && <SurfaceState kind="loading" title="Loading operational checks" />}
      {!loading && error && <SurfaceState kind={denied ? "denied" : "error"}
        title={denied ? "Workspace access required" : "Operational checks unavailable"}
        detail={status && !denied ? "The last available checks are displayed below." : undefined} />}
      {!denied && status && <>
        <p className="au-muted"><time dateTime={status.generated_at}>Checked {new Date(status.generated_at).toLocaleString()}</time></p>
        <DataTable label="Deployment operational checks" columns={columns} rows={status.checks} rowKey={check => check.name}
          empty={<SurfaceState kind="empty" title="No operational checks returned" />} />
      </>}
      <p className="au-muted au-space-top">Placement and token custody attestations are unavailable in this installation. These checks report application behavior and webhook delivery.</p>
    </Panel>
  </div>;
}
