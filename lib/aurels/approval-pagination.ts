import { Buffer } from "node:buffer";

export const DEFAULT_APPROVAL_PAGE_SIZE = 25;
export const MAX_APPROVAL_PAGE_SIZE = 100;
export type ApprovalStatusFilter = "ALL" | "PENDING" | "RESOLVED";

export interface ApprovalPageCursor { created_at: string; id: string }
export interface ApprovalPageQuery { limit: number; status: ApprovalStatusFilter; cursor?: ApprovalPageCursor }
export type ApprovalPageParseResult = { ok: true; query: ApprovalPageQuery } | { ok: false; error: string };

export function encodeApprovalCursor(cursor: ApprovalPageCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

function parseCursor(value: string): ApprovalPageCursor | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object") return null;
    const cursor = parsed as Record<string, unknown>;
    if (typeof cursor.created_at !== "string" || !Number.isFinite(Date.parse(cursor.created_at))) return null;
    if (typeof cursor.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cursor.id)) return null;
    return { created_at: cursor.created_at, id: cursor.id };
  } catch { return null; }
}

export function parseApprovalPageQuery(params: URLSearchParams): ApprovalPageParseResult {
  const rawLimit = params.get("limit");
  const limit = rawLimit === null ? DEFAULT_APPROVAL_PAGE_SIZE : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_APPROVAL_PAGE_SIZE) {
    return { ok: false, error: `limit must be an integer between 1 and ${MAX_APPROVAL_PAGE_SIZE}` };
  }
  const rawStatus = params.get("status") ?? "ALL";
  if (rawStatus !== "ALL" && rawStatus !== "PENDING" && rawStatus !== "RESOLVED") {
    return { ok: false, error: "status must be ALL, PENDING, or RESOLVED" };
  }
  const rawCursor = params.get("cursor");
  if (rawCursor !== null) {
    const cursor = parseCursor(rawCursor);
    if (!cursor) return { ok: false, error: "cursor is invalid" };
    return { ok: true, query: { limit, status: rawStatus, cursor } };
  }
  return { ok: true, query: { limit, status: rawStatus } };
}

export interface DatedApproval { id: string; created_at: string; status: string }

export function paginateApprovals<T extends DatedApproval>(allApprovals: T[], query: ApprovalPageQuery) {
  const oldestFirst = query.status === "PENDING";
  const filtered = allApprovals
    .filter((approval) => query.status === "ALL" || (query.status === "PENDING" ? approval.status === "PENDING" : approval.status !== "PENDING"))
    .filter((approval) => !query.cursor || (oldestFirst
      ? Date.parse(approval.created_at) > Date.parse(query.cursor.created_at) || (approval.created_at === query.cursor.created_at && approval.id > query.cursor.id)
      : Date.parse(approval.created_at) < Date.parse(query.cursor.created_at) || (approval.created_at === query.cursor.created_at && approval.id < query.cursor.id)))
    .sort((left, right) => oldestFirst
      ? Date.parse(left.created_at) - Date.parse(right.created_at) || left.id.localeCompare(right.id)
      : Date.parse(right.created_at) - Date.parse(left.created_at) || right.id.localeCompare(left.id));
  const selected = filtered.slice(0, query.limit + 1);
  const hasMore = selected.length > query.limit;
  const approvals = selected.slice(0, query.limit);
  const last = approvals[approvals.length - 1];
  return {
    approvals,
    pagination: { limit: query.limit, has_more: hasMore, next_cursor: hasMore && last ? encodeApprovalCursor(last) : null },
  };
}
