import type { AuditEvent, AurelsDecision } from "./types";

export interface DashboardOverview {
  total: number;
  allowed: number;
  blocked: number;
  awaitingApproval: number;
  reviewedEvents: number;
  activeAgents: number;
  highRisk: number;
}

export type DashboardPeriod = "latest" | "24h" | "7d" | "30d";

export function dashboardAuditDetailHref(eventId: string): string {
  return `/dashboard/decisions/${encodeURIComponent(eventId)}`;
}

export function dashboardConnectionLabel(feedAvailable: boolean, summaryUnavailable: boolean, loading: boolean): string {
  if (loading) return "Checking workspace audit data…";
  if (!feedAvailable) return "Audit feed unavailable";
  return summaryUnavailable
    ? "Audit feed reachable · exact totals unavailable"
    : "Audit feed reachable · exact totals available";
}

const PERIOD_MILLISECONDS: Record<Exclude<DashboardPeriod, "latest">, number> = {
  "24h": 86_400_000,
  "7d": 604_800_000,
  "30d": 2_592_000_000,
};

export function dashboardAuditWindowQuery(period: DashboardPeriod, anchor: number): URLSearchParams {
  const params = new URLSearchParams();
  if (period === "latest") return params;
  params.set("since", new Date(anchor - PERIOD_MILLISECONDS[period]).toISOString());
  params.set("until", new Date(anchor).toISOString());
  return params;
}

export function dashboardAuditQuery(period: DashboardPeriod, anchor: number, limit = 100): URLSearchParams {
  const params = new URLSearchParams({ limit: String(limit), kind: "decision" });
  dashboardAuditWindowQuery(period, anchor).forEach((value, key) => params.set(key, value));
  return params;
}

export function parseDashboardAuditWindow(params: URLSearchParams): { ok: true; since?: string; until?: string } | { ok: false; error: string } {
  const since = params.get("since") ?? undefined;
  const until = params.get("until") ?? undefined;
  if (since && !Number.isFinite(Date.parse(since))) return { ok: false, error: "since must be a valid date" };
  if (until && !Number.isFinite(Date.parse(until))) return { ok: false, error: "until must be a valid date" };
  if (since && until && Date.parse(since) >= Date.parse(until)) return { ok: false, error: "since must be earlier than until" };
  return { ok: true, ...(since ? { since } : {}), ...(until ? { until } : {}) };
}

export function parseDashboardOverview(value: unknown): DashboardOverview | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  const keys: Array<keyof DashboardOverview> = ["total", "allowed", "blocked", "awaitingApproval", "reviewedEvents", "activeAgents", "highRisk"];
  if (keys.some((key) => typeof candidate[key] !== "number" || !Number.isSafeInteger(candidate[key]) || (candidate[key] as number) < 0)) return null;
  const summary = candidate as unknown as DashboardOverview;
  if (summary.allowed + summary.reviewedEvents > summary.total || summary.reviewedEvents !== summary.blocked + summary.awaitingApproval || summary.activeAgents > summary.total || summary.highRisk > summary.total) return null;
  return summary;
}

export function dashboardPeriodLabel(period: DashboardPeriod): string {
  if (period === "latest") return "100 latest";
  if (period === "24h") return "Last 24 hours";
  if (period === "7d") return "Last 7 days";
  return "Last 30 days";
}

export function summarizeAuditEvents(events: AuditEvent[]): DashboardOverview {
  const agents = new Set<string>();
  let allowed = 0;
  let blocked = 0;
  let awaitingApproval = 0;
  let highRisk = 0;

  for (const event of events) {
    const result = event.result;
    agents.add(event.request.agent.id);
    if (result.decision === "ALLOW") allowed += 1;
    else if (result.decision === "BLOCK") blocked += 1;
    else if (result.decision === "REQUIRE_APPROVAL") awaitingApproval += 1;
    if (result.risk_score >= 70) highRisk += 1;
  }

  return {
    total: events.length,
    allowed,
    blocked,
    awaitingApproval,
    reviewedEvents: blocked + awaitingApproval,
    activeAgents: agents.size,
    highRisk,
  };
}

export function dashboardDecisionLabel(decision: AurelsDecision): string {
  if (decision === "REQUIRE_APPROVAL") return "Awaiting approval";
  return decision === "ALLOW" ? "Allowed" : "Blocked";
}
