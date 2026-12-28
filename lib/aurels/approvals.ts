import type { SupabaseClient } from "@supabase/supabase-js";
import { issuePermit } from "./permits";
import type { AuthorizationRequest, AuthorizationResult } from "./types";

/** Resolves an approval and appends its audit event in one database transaction. */
export async function resolvePersistedApproval(db: SupabaseClient, workspaceId: string, approvalId: string, status: "APPROVED" | "DENIED", actor: string, rationale?: string) {
  const { data: approval, error: approvalError } = await db.from("aurels_approvals").select("audit_event_id").eq("workspace_id", workspaceId).eq("id", approvalId).eq("status", "PENDING").maybeSingle();
  if (approvalError || !approval) throw new Error("Approval is missing or no longer pending");
  const { data: audit, error: auditError } = await db.from("aurels_audit_events").select("request,result").eq("workspace_id", workspaceId).eq("id", approval.audit_event_id).maybeSingle();
  if (auditError || !audit) throw new Error("Approval authorization event is unavailable");
  const request = audit.request as AuthorizationRequest; const result = audit.result as AuthorizationResult;
  const permit = status === "APPROVED" ? issuePermit(workspaceId, request, result.policy_version, String(approval.audit_event_id)) : null;
  const { data, error } = await db.rpc(rationale === undefined ? "aurels_resolve_approval" : "aurels_resolve_approval_with_rationale", {
    p_workspace_id: workspaceId, p_approval_id: approvalId, p_status: status, p_actor: actor, p_permit: permit,
    ...(rationale === undefined ? {} : { p_rationale: rationale }),
  });
  if (error || !data) throw new Error(`Unable to resolve approval: ${error?.message ?? "empty RPC response"}`);
  return data;
}
