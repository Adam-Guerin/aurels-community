"use client";

import { useEffect, useState } from "react";
import { BarChart } from "@/app/components/design-system/data";
import { Panel, Select, SurfaceState } from "@/app/components/design-system/primitives";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";
import { parseDashboardExactAnalytics, type DashboardExactAnalytics } from "@/lib/aurels/dashboard-analytics";
import { dashboardAuditWindowQuery, type DashboardPeriod } from "@/lib/aurels/dashboard-overview";

type Window = Exclude<DashboardPeriod, "latest">;
const buckets: Record<Window, number> = { "24h": 12, "7d": 7, "30d": 10 };

export function ActivityInsights({ refresh }: { refresh: number }) {
  const [period, setPeriod] = useState<Window>("7d");
  const [analytics, setAnalytics] = useState<DashboardExactAnalytics | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const anchor = Date.now();
    const controller = new AbortController();
    const query = dashboardAuditWindowQuery(period, anchor);
    query.set("buckets", String(buckets[period]));
    setAnalytics(null);
    setFailed(false);
    fetch("/api/v1/audit/analytics?" + query, {
      headers: apiKeyHeaders(SESSION_AUTH_VALUE), cache: "no-store", signal: controller.signal,
    }).then(async response => {
      const result = response.ok ? parseDashboardExactAnalytics(await response.json(), period, anchor) : null;
      if (!result) throw new Error("Authorization analytics unavailable");
      if (!controller.signal.aborted) setAnalytics(result);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [period, refresh]);

  return <div className="au-system mt-4" data-au-theme="electric">
    <Panel title="Authorization analytics" description="All authorization decisions in this period."
      action={<Select aria-label="Analytics period" value={period} onChange={event => setPeriod(event.target.value as Window)}>
        <option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option>
      </Select>}>
      {failed ? <SurfaceState kind="error" title="Authorization analytics unavailable" detail="Refresh to try again." />
        : !analytics ? <SurfaceState kind="loading" title="Loading authorization analytics" />
        : analytics.total === 0 ? <SurfaceState kind="empty" title="No decisions in this period" />
        : <>
          <BarChart label="Runtime activity by period" points={analytics.trend.map(point => ({
            label: point.label, value: point.allowed + point.blocked + point.approval,
            detail: [point.allowed + " allowed", point.blocked + " blocked", point.approval + " required review"].join(" · "),
          }))} />
          <div className="au-columns mt-4">
            <div><h3>Risk distribution</h3><dl className="au-summary-list">{analytics.riskBands.map(band =>
              <div key={band.label}><dt>{band.label}</dt><dd>{band.count}</dd></div>)}</dl></div>
            <div><h3>Most active agents</h3><dl className="au-summary-list">{analytics.agents.map(agent =>
              <div key={agent.name}><dt>{agent.name}</dt><dd>{agent.total} decisions</dd></div>)}</dl></div>
          </div>
        </>}
    </Panel>
  </div>;
}
