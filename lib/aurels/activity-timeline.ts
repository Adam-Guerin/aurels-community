import type { AuditEvent } from "@/lib/aurels/types";

export interface ActivityActionAudit {
  id: string;
  action_id: string;
  integration: string;
  agent_id: string | null;
  decision: string;
  reason?: string | null;
  risk_score: number;
  created_at: string;
  has_execution_outcome?: boolean;
}

export interface ActivityTelemetry {
  id: string;
  action_id: string;
  integration: string;
  agent_id?: string | null;
  outcome_status: string;
  duration_ms?: number | null;
  error_category?: string | null;
  created_at: string;
}

export type ActivityTimelineEntry =
  | { kind: "authorization"; id: string; created_at: string; audit: AuditEvent }
  | { kind: "action"; action_id: string; created_at: string; audits: ActivityActionAudit[]; telemetry: ActivityTelemetry[] };

/** Joins execution records only when workspace-scoped records share the exact action_id. */
export function buildActivityTimeline(audits: AuditEvent[], actionAudits: ActivityActionAudit[], telemetry: ActivityTelemetry[]): ActivityTimelineEntry[] {
  const groups = new Map<string, { audits: ActivityActionAudit[]; telemetry: ActivityTelemetry[] }>();
  for (const item of actionAudits) {
    const group = groups.get(item.action_id) ?? { audits: [], telemetry: [] };
    group.audits.push(item);
    groups.set(item.action_id, group);
  }
  for (const item of telemetry) {
    const group = groups.get(item.action_id) ?? { audits: [], telemetry: [] };
    group.telemetry.push(item);
    groups.set(item.action_id, group);
  }

  const entries: ActivityTimelineEntry[] = [
    ...audits.map((audit) => ({ kind: "authorization" as const, id: audit.id, created_at: audit.created_at, audit })),
    ...[...groups.entries()].map(([action_id, group]) => ({
      kind: "action" as const,
      action_id,
      created_at: [...group.audits.map((item) => item.created_at), ...group.telemetry.map((item) => item.created_at)].sort().at(-1) ?? "",
      audits: group.audits.sort((a, b) => a.created_at.localeCompare(b.created_at)),
      telemetry: group.telemetry.sort((a, b) => a.created_at.localeCompare(b.created_at)),
    })),
  ];
  return entries.sort((a, b) => b.created_at.localeCompare(a.created_at));
}
