import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { snapshotJson } from "@/packages/sdk/src/exact-json";
import { defaultPolicies } from "@/lib/aurels/policy-packs";
import { bindRegisteredAgent } from "@/lib/aurels/agents";
import { authorizationFingerprint, AuthorizationConflict } from "@/lib/aurels/request-identity";
import { evaluateAuthorization } from "@/lib/aurels/evaluate-authorization";
import { actionHash } from "@/lib/aurels/permits";
import { lacksProtectedNotesAllow, protectedNotesAllowRequired } from "@/lib/aurels/protected-notes";
import { PolicySchema, DecisionSchema, type AuthorizationRequest, type AuthorizationResult } from "@/lib/aurels/types";
import type { PolicyShadowCandidate } from "@/lib/aurels/service";

const SnapshotSchema = z.object({
  revision: z.string().regex(/^(0|[1-9]\d*)$/).max(20), epoch: z.string().regex(/^(0|[1-9]\d*)$/).max(20),
  now: z.string().refine((value) => Number.isFinite(Date.parse(value))),
  agent: z.object({ id: z.string(), name: z.string().nullable(), owner: z.string().nullable(), environment: z.enum(["development", "staging", "production"]), trust_level: z.number().min(0).max(100), workspace_id: z.string().uuid(), api_key_id: z.string().uuid() }).passthrough(),
  policies: z.array(PolicySchema).max(256), candidates: z.array(z.unknown()).max(128),
  counts: z.record(z.string(), z.number().int().nonnegative().safe()).refine((counts) => Object.keys(counts).length<=256 && counts["86400"]!==undefined && Object.keys(counts).every((key) => /^\d+$/.test(key) && Number(key)>=1 && Number(key)<=86400)),
});
const ResultSchema = z.object({ decision: DecisionSchema, risk_score: z.number().int().min(0).max(100), risk_factors: z.array(z.string()), reasons: z.array(z.string()), audit_id: z.string().uuid(), policy_version: z.string(),
  matched_policies: z.array(z.object({ id: z.string(), name: z.string(), version: z.number().int(), decision: DecisionSchema })), approval_id: z.string().uuid().optional(),
  execution_permit: z.object({ version: z.literal("1"), permit_id: z.string().uuid(), signature: z.string(), tenant_id: z.string(), request_id: z.string(), agent_id: z.string(), action_hash: z.string(), policy_version: z.string(), issued_at: z.string(), expires_at: z.string() }).passthrough().optional(),
}).passthrough().refine((result) => (result.decision!=="ALLOW" || result.execution_permit!==undefined) && (result.decision!=="REQUIRE_APPROVAL" || result.approval_id!==undefined));
const parseResult = (value: unknown) => ResultSchema.parse(value) as AuthorizationResult;
export class AgentAuthorizationDenied extends Error {}
function rpcError(error: { code?: string; message?: string }): never {
  if (error.code==="23505") throw new AuthorizationConflict();
  if (error.code==="42501") throw new AgentAuthorizationDenied("This API key is not actively bound to the requested agent");
  throw new Error(`Authoritative authorization state unavailable: ${error.message ?? "invalid database response"}`);
}

/** No global tenant state is read or mutated on this production path. */
export async function authorizePersisted(db: SupabaseClient, workspaceId: string, apiKeyId: string, input: AuthorizationRequest): Promise<AuthorizationResult> {
  const original = snapshotJson(input, true);
  original.action.parameters = snapshotJson(input.action.parameters);
  if (new TextEncoder().encode(JSON.stringify(original)).byteLength>64_000) throw new Error("Authorization exceeds inspection budget");
  const requestId = original.request_id ?? randomUUID(), fingerprint = authorizationFingerprint(original);
  const readResult = (value: unknown) => {
    const result = parseResult(value);
    if (result.decision !== "BLOCK" && lacksProtectedNotesAllow(original.action, result.matched_policies)) {
      throw new AgentAuthorizationDenied(protectedNotesAllowRequired);
    }
    return result;
  };
  for (let attempt=0; attempt<5; attempt++) {
    const loaded = await db.rpc("aurels_authorization_snapshot", { p_workspace_id: workspaceId, p_api_key_id: apiKeyId, p_agent_id: original.agent.id,
      p_operation: original.action.operation, p_request_id: requestId, p_request_fingerprint: fingerprint, p_default_policies: defaultPolicies });
    if (loaded.error) {
      if (["40001","40P01"].includes(loaded.error.code)) continue;
      rpcError(loaded.error);
    }
    if (loaded.data && typeof loaded.data==="object" && "replay" in loaded.data) return readResult(loaded.data.replay);
    const snapshot = SnapshotSchema.parse(loaded.data), now = Date.parse(snapshot.now);
    if (snapshot.agent.id!==original.agent.id || snapshot.agent.workspace_id!==workspaceId || snapshot.agent.api_key_id!==apiKeyId) throw new AgentAuthorizationDenied("Invalid agent authority snapshot");
    const request = bindRegisteredAgent({ ...original, request_id: requestId, timestamp: original.timestamp ?? new Date(now).toISOString() }, snapshot.agent);
    const candidates: PolicyShadowCandidate[] = [];
    for (const candidate of snapshot.candidates) {
      const parsed = z.object({ stage_id: z.string().uuid(), policy: PolicySchema }).safeParse(candidate);
      if (parsed.success) candidates.push(parsed.data);
    }
    const evaluation = evaluateAuthorization(workspaceId, request, snapshot.policies, { now, count: (agent, operation, since) => {
      const window = String(Math.round((now-since.getTime())/1000));
      if (agent!==request.agent.id || operation!==request.action.operation || snapshot.counts[window]===undefined) throw new Error("Authoritative history window unavailable");
      return snapshot.counts[window];
    } }, `policy-epoch:${snapshot.epoch}`, candidates);
    const committed = await db.rpc("aurels_commit_authorization", { p_workspace_id: workspaceId, p_api_key_id: apiKeyId, p_agent_snapshot: snapshot.agent,
      p_revision: snapshot.revision, p_epoch: snapshot.epoch, p_snapshot_time: snapshot.now, p_counts: snapshot.counts,
      p_request_id: requestId, p_request_fingerprint: fingerprint, p_action_hash: actionHash(request), p_request: request,
      p_result: evaluation.result, p_audit_id: evaluation.result.audit_id, p_permit: evaluation.result.execution_permit ?? null });
    if (committed.error) {
      if (["40001","40P01"].includes(committed.error.code)) continue;
      rpcError(committed.error);
    }
    const result = readResult(committed.data);
    if (result.audit_id===evaluation.result.audit_id && evaluation.observations.length) {
      // Metrics never determine authorization and an exact replay never adds them.
      try { await db.rpc("aurels_record_policy_shadow_observations", { p_workspace_id: workspaceId, p_observations: evaluation.observations }); }
      catch { console.warn("[policy-shadow] Optional metrics unavailable"); }
    }
    return result;
  }
  throw new Error("Authorization contention exceeded the safe retry budget; action denied");
}
