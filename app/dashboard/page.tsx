"use client";

import { useEffect, useMemo, useState } from "react";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";
import { DashboardOverviewView } from "./DashboardOverviewView";
import { auditToDashboardActivity, summarizeDashboardActivities, type DashboardActivity } from "@/lib/aurels/dashboard-analytics";
import { buildDashboardDemoData, SAMPLE_PENDING_APPROVALS, selectDashboardDemoPeriod } from "@/lib/aurels/dashboard-demo-data";
import { dashboardAuditQuery, dashboardAuditWindowQuery, parseDashboardOverview, type DashboardOverview, type DashboardPeriod } from "@/lib/aurels/dashboard-overview";
import type { AuditEvent } from "@/lib/aurels/types";

const periods: DashboardPeriod[] = ["latest", "24h", "7d", "30d"];
const apiError = (value: unknown, fallback: string) => {
  if (value && typeof value === "object" && "error" in value) {
    const error = value.error;
    if (typeof error === "string") return error;
    if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  }
  return fallback;
};

export default function DashboardPage() {
  const [mode, setMode] = useState<"live" | "demo">("live");
  const [period, setPeriod] = useState<DashboardPeriod>("latest");
  const [anchor, setAnchor] = useState(() => Date.now());
  const [refreshIndex, setRefreshIndex] = useState(0);
  const [profile, setProfile] = useState({ title: "Overview", show_recent_activity: true });
  const [profileReady, setProfileReady] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [rows, setRows] = useState<DashboardActivity[]>([]);
  const [summary, setSummary] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [approvalQueue, setApprovalQueue] = useState<{ count: number | null; loading: boolean; error: boolean }>({
    count: null, loading: true, error: false,
  });

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/workspace/dashboard-profile", { headers: apiKeyHeaders(SESSION_AUTH_VALUE), cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Dashboard preferences unavailable. Showing the default layout.");
        return response.json();
      }).then((body) => {
        setProfile({ title: typeof body.title === "string" && body.title.trim() ? body.title : "Overview", show_recent_activity: body.show_recent_activity !== false });
        if (periods.includes(body.period)) setPeriod(body.period);
        setProfileError(null);
      }).catch((cause) => { if (!controller.signal.aborted) setProfileError(cause instanceof Error ? cause.message : "Dashboard preferences unavailable."); })
      .finally(() => { if (!controller.signal.aborted) setProfileReady(true); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (mode === "demo") return;
    const controller = new AbortController();
    setApprovalQueue({ count: null, loading: true, error: false });
    fetch("/api/v1/approvals?summary=pending", {
      headers: apiKeyHeaders(SESSION_AUTH_VALUE), cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error("Pending approvals unavailable");
      const { pending } = await response.json();
      if (!Number.isSafeInteger(pending) || pending < 0) throw new Error("Invalid pending approval count");
      if (!controller.signal.aborted) setApprovalQueue({ count: pending, loading: false, error: false });
    }).catch(() => {
      if (!controller.signal.aborted) setApprovalQueue({ count: null, loading: false, error: true });
    });
    return () => controller.abort();
  }, [mode, refreshIndex]);

  useEffect(() => {
    if (!profileReady || mode === "demo") return;
    const controller = new AbortController();
    setLoading(true);
    setRows([]);
    setSummary(null);
    setError(null);
    setSummaryError(null);
    const query = dashboardAuditQuery(period, anchor);
    const windowQuery = dashboardAuditWindowQuery(period, anchor);
    const headers = apiKeyHeaders(SESSION_AUTH_VALUE);
    Promise.all([
      fetch(`/api/v1/audit?${query.toString()}`, { headers, cache: "no-store", signal: controller.signal }),
      period === "latest" ? Promise.resolve(null) : fetch(`/api/v1/audit/summary?${windowQuery.toString()}`, { headers, cache: "no-store", signal: controller.signal }).catch(() => null),
    ]).then(async ([feedResponse, summaryResponse]) => {
      const [feedBody, summaryBody] = await Promise.all([feedResponse.json().catch(() => ({})), summaryResponse?.json().catch(() => ({})) ?? Promise.resolve(null)]);
      if (controller.signal.aborted) return;
      if (!feedResponse.ok) throw new Error(apiError(feedBody, `Workspace audit data unavailable (HTTP ${feedResponse.status}).`));
      const events = Array.isArray(feedBody.events) ? feedBody.events as AuditEvent[] : [];
      const mapped = events.map(auditToDashboardActivity);
      setRows(mapped);
      setError(null);
      const parsed = period === "latest" ? summarizeDashboardActivities(mapped) : summaryResponse?.ok ? parseDashboardOverview(summaryBody) : null;
      setSummary(parsed);
      setSummaryError(parsed ? null : apiError(summaryBody, `Exact totals unavailable (HTTP ${summaryResponse?.status ?? 503}).`));
    }).catch((cause) => {
      if (controller.signal.aborted) return;
      setRows([]);
      setSummary(null);
      setError(cause instanceof Error ? cause.message : "Workspace audit data unavailable.");
      setSummaryError(null);
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [profileReady, mode, period, anchor, refreshIndex]);

  const demoRows = useMemo(() => buildDashboardDemoData(anchor), [anchor]);
  const shownRows = mode === "demo" ? selectDashboardDemoPeriod(demoRows, period, anchor) : rows;
  const demoSummary = useMemo(() => {
    if (mode !== "demo") return null;
    return summarizeDashboardActivities(selectDashboardDemoPeriod(demoRows, period, anchor));
  }, [mode, demoRows, period, anchor]);

  return <DashboardOverviewView
    title={mode === "demo" ? "Control room" : profile.title}
    mode={mode}
    summary={mode === "demo" ? demoSummary : summary}
    pendingApprovals={mode === "demo" ? SAMPLE_PENDING_APPROVALS : approvalQueue.count}
    approvalsLoading={mode === "live" && approvalQueue.loading}
    approvalsError={mode === "live" && approvalQueue.error}
    rows={shownRows}
    period={period}
    loading={mode === "live" && loading}
    error={mode === "live" ? error : null}
    summaryError={mode === "live" ? summaryError : null}
    profileError={mode === "live" ? profileError : null}
    showRecentActivity={profile.show_recent_activity}
    onPeriodChange={(next) => { setPeriod(next); setAnchor(Date.now()); }}
    onRefresh={() => { setAnchor(Date.now()); setRefreshIndex((index) => index + 1); }}
    onToggleDemo={() => { setMode((current) => current === "live" ? "demo" : "live"); setAnchor(Date.now()); }}
  />;
}
