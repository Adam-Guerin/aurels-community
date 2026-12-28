import type { AuditEvent, AurelsDecision } from "./types";
import type { DashboardOverview, DashboardPeriod } from "./dashboard-overview";
import { dashboardAuditDetailHref } from "./dashboard-overview";

export interface DashboardActivity {
  id: string;
  createdAt: string;
  agent: string;
  agentId?: string;
  operation: string;
  category: string;
  resource: string;
  decision: AurelsDecision;
  riskScore: number;
  auditHref?: string;
}

export interface TrendBucket {
  label: string;
  allowed: number;
  blocked: number;
  approval: number;
}

export interface DashboardAnalytics {
  trend: TrendBucket[];
  riskBands: { label: string; count: number }[];
  agents: { name: string; total: number; interventions: number }[];
  priorities: DashboardActivity[];
  sampleSize: number;
}

export type DashboardExactAnalytics = Pick<DashboardAnalytics, "trend" | "riskBands" | "agents"> & { total: number };

function nonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Rejects partial or malformed aggregate results rather than presenting them as exact. */
export function parseDashboardExactAnalytics(value: unknown, period: Exclude<DashboardPeriod, "latest">, anchor: number): DashboardExactAnalytics | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  const buckets = buildDashboardAnalytics([], period, anchor).trend;
  if (!nonNegativeInteger(data.total) || !Array.isArray(data.trend) || !data.riskBands || typeof data.riskBands !== "object" || !Array.isArray(data.agents)) return null;
  const risk = data.riskBands as Record<string, unknown>;
  if (!nonNegativeInteger(risk.low) || !nonNegativeInteger(risk.elevated) || !nonNegativeInteger(risk.high)) return null;
  if (risk.low + risk.elevated + risk.high !== data.total) return null;
  const seen = new Set<number>();
  for (const item of data.trend) {
    if (!item || typeof item !== "object") return null;
    const point = item as Record<string, unknown>;
    if (!nonNegativeInteger(point.bucket) || point.bucket >= buckets.length || seen.has(point.bucket) || !nonNegativeInteger(point.allowed) || !nonNegativeInteger(point.blocked) || !nonNegativeInteger(point.approval)) return null;
    seen.add(point.bucket);
    buckets[point.bucket] = { ...buckets[point.bucket], allowed: point.allowed, blocked: point.blocked, approval: point.approval };
  }
  if (buckets.reduce((total, point) => total + point.allowed + point.blocked + point.approval, 0) !== data.total) return null;
  const agents: DashboardAnalytics["agents"] = [];
  for (const item of data.agents) {
    if (!item || typeof item !== "object") return null;
    const agent = item as Record<string, unknown>;
    if (typeof agent.name !== "string" || !agent.name || !nonNegativeInteger(agent.total) || !nonNegativeInteger(agent.interventions) || agent.interventions > agent.total) return null;
    agents.push({ name: agent.name, total: agent.total, interventions: agent.interventions });
  }
  if (agents.length > 5) return null;
  return { total: data.total, trend: buckets, riskBands: [
    { label: "Low · 0–39", count: risk.low },
    { label: "Elevated · 40–69", count: risk.elevated },
    { label: "High · 70–100", count: risk.high },
  ], agents };
}

export function auditToDashboardActivity(event: AuditEvent): DashboardActivity {
  return {
    id: event.id,
    createdAt: event.created_at,
    agent: event.request.agent.name || event.request.agent.id,
    agentId: event.request.agent.id,
    operation: `${event.request.action.provider}.${event.request.action.operation}`,
    category: event.request.action.category,
    resource: event.request.action.resource ?? "",
    decision: event.result.decision,
    riskScore: event.result.risk_score,
    auditHref: dashboardAuditDetailHref(event.id),
  };
}

export function summarizeDashboardActivities(rows: DashboardActivity[]): DashboardOverview {
  const allowed = rows.filter((row) => row.decision === "ALLOW").length;
  const blocked = rows.filter((row) => row.decision === "BLOCK").length;
  const awaitingApproval = rows.filter((row) => row.decision === "REQUIRE_APPROVAL").length;
  return {
    total: rows.length,
    allowed,
    blocked,
    awaitingApproval,
    reviewedEvents: blocked + awaitingApproval,
    activeAgents: new Set(rows.map((row) => row.agentId ?? row.agent)).size,
    highRisk: rows.filter((row) => row.riskScore >= 70).length,
  };
}

export function buildDashboardAnalytics(rows: DashboardActivity[], period: DashboardPeriod, anchor: number): DashboardAnalytics {
  const bucketCount = period === "24h" ? 12 : period === "30d" ? 10 : 7;
  const duration = period === "24h" ? 86_400_000 : period === "30d" ? 2_592_000_000 : 604_800_000;
  const bucketWidth = duration / bucketCount;
  const beginning = anchor - duration;
  const trend: TrendBucket[] = Array.from({ length: bucketCount }, (_, index) => {
    const date = new Date(beginning + index * bucketWidth);
    return {
      label: period === "24h" ? date.toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) : date.toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" }),
      allowed: 0,
      blocked: 0,
      approval: 0,
    };
  });
  const riskBands = [
    { label: "Low · 0–39", count: 0 },
    { label: "Elevated · 40–69", count: 0 },
    { label: "High · 70–100", count: 0 },
  ];
  const agents = new Map<string, { name: string; total: number; interventions: number }>();
  for (const row of rows) {
    const timestamp = Date.parse(row.createdAt);
    if (Number.isFinite(timestamp) && timestamp >= beginning && timestamp < anchor) {
      const index = Math.min(bucketCount - 1, Math.floor((timestamp - beginning) / bucketWidth));
      if (row.decision === "ALLOW") trend[index].allowed += 1;
      else if (row.decision === "BLOCK") trend[index].blocked += 1;
      else trend[index].approval += 1;
    }
    riskBands[row.riskScore < 40 ? 0 : row.riskScore < 70 ? 1 : 2].count += 1;
    const current = agents.get(row.agent) ?? { name: row.agent, total: 0, interventions: 0 };
    current.total += 1;
    if (row.decision !== "ALLOW") current.interventions += 1;
    agents.set(row.agent, current);
  }
  return {
    trend,
    riskBands,
    agents: [...agents.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)).slice(0, 5),
    priorities: rows.filter((row) => row.decision !== "ALLOW").sort((a, b) => b.riskScore - a.riskScore || Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 3),
    sampleSize: rows.length,
  };
}
