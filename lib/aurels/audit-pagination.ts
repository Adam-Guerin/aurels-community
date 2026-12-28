export const DEFAULT_AUDIT_PAGE_SIZE = 25;
export const MAX_AUDIT_PAGE_SIZE = 100;

export interface AuditPageQuery {
  limit: number;
  kind?: "decision";
  decision?: "ALLOW" | "BLOCK" | "REQUIRE_APPROVAL";
  beforeSequence?: number;
  since?: string;
  until?: string;
  search?: string;
  agentId?: string;
}

export type AuditPageParseResult = { ok: true; query: AuditPageQuery } | { ok: false; error: string };

function validDate(value: string | null): value is string | null {
  return value === null || (value.trim().length > 0 && Number.isFinite(Date.parse(value)));
}

export function parseAuditPageQuery(params: URLSearchParams): AuditPageParseResult {
  const rawLimit = params.get("limit");
  const limit = rawLimit === null ? DEFAULT_AUDIT_PAGE_SIZE : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_AUDIT_PAGE_SIZE) {
    return { ok: false, error: `limit must be an integer between 1 and ${MAX_AUDIT_PAGE_SIZE}` };
  }

  const rawCursor = params.get("cursor");
  let beforeSequence: number | undefined;
  if (rawCursor !== null) {
    beforeSequence = Number(rawCursor);
    if (!Number.isSafeInteger(beforeSequence) || beforeSequence < 1) {
      return { ok: false, error: "cursor must be a positive audit sequence" };
    }
  }

  const since = params.get("since");
  const until = params.get("until");
  if (!validDate(since) || !validDate(until)) return { ok: false, error: "since and until must be valid date values" };
  if (since && until && Date.parse(since) >= Date.parse(until)) {
    return { ok: false, error: "since must be earlier than until" };
  }
  const search = params.get("q")?.trim();
  if (search && (search.length > 80 || !/^[\p{L}\p{N} .:/@+-]+$/u.test(search))) {
    return { ok: false, error: "q must be at most 80 letters, numbers, spaces, or .:/@+- characters" };
  }
  const rawDecision = params.get("decision");
  const agentId = params.get("agent_id");
  if (agentId !== null && !/^[^\p{Cc}]{1,128}$/u.test(agentId)) {
    return { ok: false, error: "agent_id must be between 1 and 128 characters" };
  }
  if (rawDecision !== null && rawDecision !== "ALLOW" && rawDecision !== "BLOCK" && rawDecision !== "REQUIRE_APPROVAL") {
    return { ok: false, error: "decision must be ALLOW, BLOCK, or REQUIRE_APPROVAL" };
  }
  const kind = params.get("kind");
  if (kind !== null && kind !== "decision") return { ok: false, error: "kind must be decision" };
  return { ok: true, query: { limit, ...(kind ? { kind } : {}), ...(rawDecision ? { decision: rawDecision } : {}), ...(beforeSequence === undefined ? {} : { beforeSequence }), ...(since ? { since } : {}), ...(until ? { until } : {}), ...(search ? { search } : {}), ...(agentId ? { agentId } : {}) } };
}

export interface SequencedAuditEvent { sequence: number; created_at: string }

function matchesAuditSearch(event: SequencedAuditEvent, query: string): boolean {
  const value = event as SequencedAuditEvent & {
    request?: { agent?: { id?: string; name?: string }; action?: { provider?: string; operation?: string; category?: string } };
    result?: { decision?: string };
  };
  const fields = [
    value.request?.agent?.id,
    value.request?.agent?.name,
    value.request?.action?.provider,
    value.request?.action?.operation,
    value.request?.action?.category,
    value.result?.decision,
  ];
  return fields.some((field) => typeof field === "string" && field.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
}

export function paginateAuditEvents<T extends SequencedAuditEvent>(allEvents: T[], query: AuditPageQuery) {
  const matched = allEvents
    .filter((event) => query.kind !== "decision" || (event as SequencedAuditEvent & { approval?: unknown }).approval == null)
    .filter((event) => query.beforeSequence === undefined || event.sequence < query.beforeSequence)
    .filter((event) => query.since === undefined || Date.parse(event.created_at) >= Date.parse(query.since))
    .filter((event) => query.until === undefined || Date.parse(event.created_at) < Date.parse(query.until))
    .filter((event) => query.decision === undefined || (event as SequencedAuditEvent & { result?: { decision?: string } }).result?.decision === query.decision)
    .filter((event) => query.agentId === undefined || (event as SequencedAuditEvent & { request?: { agent?: { id?: string } } }).request?.agent?.id === query.agentId)
    .filter((event) => query.search === undefined || matchesAuditSearch(event, query.search))
    .sort((left, right) => right.sequence - left.sequence);
  const page = matched.slice(0, query.limit + 1);
  const hasMore = page.length > query.limit;
  const events = page.slice(0, query.limit);
  return {
    events,
    pagination: {
      limit: query.limit,
      has_more: hasMore,
      next_cursor: hasMore ? String(events[events.length - 1].sequence) : null,
    },
  };
}
