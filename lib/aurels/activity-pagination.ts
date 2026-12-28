export const DEFAULT_ACTIVITY_PAGE_SIZE = 50;
export const MAX_ACTIVITY_PAGE_SIZE = 100;

export interface ActivityCursor {
  created_at: string;
  id: string;
}

export interface ActivityPageQuery {
  limit: number;
  cursor?: ActivityCursor;
}

export type ActivityPageParseResult =
  | { ok: true; query: ActivityPageQuery }
  | { ok: false; error: string };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function encodeActivityCursor(cursor: ActivityCursor): string {
  const bytes = btoa(JSON.stringify(cursor));
  return bytes.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeActivityCursor(raw: string): ActivityCursor | null {
  try {
    const base64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
    const value: unknown = JSON.parse(atob(padded));
    if (!value || typeof value !== "object") return null;
    const cursor = value as Record<string, unknown>;
    if (typeof cursor.created_at !== "string" || typeof cursor.id !== "string") return null;
    if (!Number.isFinite(Date.parse(cursor.created_at)) || new Date(cursor.created_at).toISOString() !== cursor.created_at) return null;
    if (!UUID_PATTERN.test(cursor.id)) return null;
    return { created_at: cursor.created_at, id: cursor.id };
  } catch {
    return null;
  }
}

export function parseActivityPageQuery(params: URLSearchParams): ActivityPageParseResult {
  const rawLimit = params.get("limit");
  const limit = rawLimit === null ? DEFAULT_ACTIVITY_PAGE_SIZE : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ACTIVITY_PAGE_SIZE) {
    return { ok: false, error: `limit must be an integer between 1 and ${MAX_ACTIVITY_PAGE_SIZE}` };
  }
  const rawCursor = params.get("cursor");
  if (rawCursor === null) return { ok: true, query: { limit } };
  const cursor = decodeActivityCursor(rawCursor);
  return cursor ? { ok: true, query: { limit, cursor } } : { ok: false, error: "cursor must be a valid activity cursor" };
}

export function paginateActivityRows<T extends ActivityCursor>(rows: T[], query: ActivityPageQuery) {
  const matching = rows
    .filter((row) => !query.cursor || row.created_at < query.cursor.created_at || (row.created_at === query.cursor.created_at && row.id < query.cursor.id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  const page = matching.slice(0, query.limit + 1);
  const hasMore = page.length > query.limit;
  const result = page.slice(0, query.limit);
  const last = result.at(-1);
  return {
    rows: result,
    pagination: {
      limit: query.limit,
      has_more: hasMore,
      next_cursor: hasMore && last ? encodeActivityCursor({ created_at: last.created_at, id: last.id }) : null,
    },
  };
}
