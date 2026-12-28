"use client";

import Link from "next/link";
import { ArrowDownRight, ArrowRight, Clock3, ListChecks, Network, RefreshCw, ShieldX } from "lucide-react";
import { WorkspaceFrame } from "@/app/components/design-system/workspace-frame";
import { Button, DecisionStatus, PageHeading, Panel, Select, Status, SurfaceState } from "@/app/components/design-system/primitives";
import { useDashboardRole } from "@/app/dashboard/SessionBootstrap";
import type { ApiKeyRole } from "@/types";
import type { DashboardActivity } from "@/lib/aurels/dashboard-analytics";
import type { DashboardOverview, DashboardPeriod } from "@/lib/aurels/dashboard-overview";
import { LoadingSurface, NumberPop } from "@/app/components/design-system/motion/controls";
import "./overview.css";

type Props = {
  title: string;
  mode: "live" | "demo";
  guest?: boolean;
  previewConnected?: boolean;
  onPreviewConnectedChange?: (connected: boolean) => void;
  previewRole?: ApiKeyRole;
  onPreviewRoleChange?: (role: ApiKeyRole) => void;
  summary: DashboardOverview | null;
  pendingApprovals: number | null;
  approvalsLoading?: boolean;
  approvalsError?: boolean;
  rows: DashboardActivity[];
  period: DashboardPeriod;
  loading?: boolean;
  error?: string | null;
  summaryError?: string | null;
  profileError?: string | null;
  showRecentActivity?: boolean;
  onPeriodChange: (period: DashboardPeriod) => void;
  onRefresh?: () => void;
  onToggleDemo?: () => void;
};

export function DashboardOverviewView({
  title, mode, guest = false, previewConnected = false, onPreviewConnectedChange, previewRole = "admin",
  onPreviewRoleChange, summary, pendingApprovals, approvalsLoading = false, approvalsError = false,
  rows, period, loading = false, error, summaryError, profileError, showRecentActivity = true,
  onPeriodChange, onRefresh, onToggleDemo,
}: Props) {
  const demo = mode === "demo";
  const canConnect = useDashboardRole() === "admin" && !demo;
  const navigation = guest ? previewConnected ? "preview" : "public" : "workspace";
  const metrics = [
    { label: "Agents observed", value: summary?.activeAgents, detail: "With decisions in this window", href: "/dashboard/agent-inventory", icon: Network, tone: "neutral" },
    { label: "Decisions", value: summary?.total, detail: "Actions evaluated", href: "/dashboard/decisions", icon: ListChecks, tone: "neutral" },
    { label: "Blocked", value: summary?.blocked, detail: "Actions stopped by policy", href: "/dashboard/decisions?decision=BLOCK", icon: ShieldX, tone: "critical" },
    { label: "Pending approvals", value: pendingApprovals, detail: demo ? "Sample queue" : "Open across the workspace", href: "/dashboard/approvals", icon: Clock3, tone: "warning" },
  ];

  return <WorkspaceFrame page={title} navigation={navigation} previewRole={previewRole}>
    <div className="au-overview">
      <PageHeading title={title} actions={guest
        ? <Link href="/auth/login" className="au-button au-button--primary">Sign in <ArrowRight size={16} aria-hidden="true" /></Link>
        : demo ? <Button onClick={onToggleDemo}>Return to live data</Button>
          : <Button onClick={onRefresh} disabled={loading || approvalsLoading}><RefreshCw size={16} aria-hidden="true" /> Refresh</Button>} />

      <div className="au-overview-toolbar">
        {demo ? <Status tone="accent">Sample data</Status> : <span className="au-muted">Authorization activity</span>}
        <div className="au-actions">
          {guest && onPreviewConnectedChange && <Select aria-label="Dashboard preview layout" value={previewConnected ? "workspace" : "public"} onChange={event => onPreviewConnectedChange(event.target.value === "workspace")}>
            <option value="workspace">Connected workspace</option><option value="public">Public navigation</option>
          </Select>}
          {guest && previewConnected && onPreviewRoleChange && <Select aria-label="Preview role" value={previewRole} onChange={event => onPreviewRoleChange(event.target.value as ApiKeyRole)}>
            <option value="admin">Admin</option><option value="operator">Operator</option><option value="viewer">Viewer</option>
          </Select>}
          <Select aria-label="Authorization period" value={period} onChange={event => onPeriodChange(event.target.value as DashboardPeriod)}>
            <option value="latest">Latest 100 decisions</option><option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option>
          </Select>
        </div>
      </div>

      <div className="au-metrics au-overview-metrics" aria-label="Workspace at a glance">
        {metrics.map(({ label, value, detail, href, icon: Icon, tone }) => {
          const isPending = tone === "warning";
          const content = <>
            <div className="au-overview-card-head"><Icon size={17} aria-hidden="true" /><h2>{label}</h2>{!demo && <ArrowDownRight className="au-overview-arrow" size={16} aria-hidden="true" />}</div>
            <strong>{value != null ? <NumberPop value={value} /> : (isPending ? approvalsLoading : loading) ? "…" : "—"}</strong><p>{detail}</p>
          </>;
          const classes = "au-panel au-metric au-overview-card au-tone--" + tone;
          return demo
            ? <div key={label} className={classes}>{content}</div>
            : <Link key={label} href={href} className={classes}>{content}</Link>;
        })}
      </div>

      {!demo && (error || summaryError || approvalsError || profileError) && <SurfaceState
        kind="error" title="Some workspace data is unavailable"
        detail={[error || summaryError, approvalsError && "Pending approvals could not be loaded.", profileError].filter(Boolean).join(" ")} />}

      {showRecentActivity && <Panel title="Recent decisions" className="au-overview-recent"
        action={demo ? undefined : <Link className="au-link" href="/dashboard/decisions">View all</Link>}>
        <LoadingSurface loading={loading && !rows.length} label="Loading decisions" rows={4} columns={2} reserve={loading || rows.length ? "min(14rem, 44vw)" : undefined}>
        {rows.length ? <ul className="au-overview-events">
          {rows.slice(0, 4).map(row => {
            const content = <><span className="au-overview-event-copy"><strong>{row.operation}</strong><span>{row.agent}</span></span><DecisionStatus decision={row.decision} /></>;
            return <li key={row.id}>{!demo && row.auditHref
              ? <Link href={row.auditHref} className="au-overview-event">{content}<ArrowRight size={16} aria-hidden="true" /></Link>
              : <div className="au-overview-event">{content}</div>}</li>;
          })}
        </ul> : <SurfaceState kind={error ? "error" : "empty"}
          title={error ? "Decisions unavailable" : "No decisions yet"}
          action={!loading && !error ? <Link href={canConnect ? "/dashboard/agent-inventory?connect=1" : "/docs"} className="au-link">
            {canConnect ? "Connect an agent" : "Read integration docs"}
          </Link> : undefined} />}
      </LoadingSurface>
      </Panel>}

      {!guest && !demo && onToggleDemo && <button type="button" className="au-link au-overview-example" onClick={onToggleDemo}>Explore sample data</button>}
    </div>
  </WorkspaceFrame>;
}
