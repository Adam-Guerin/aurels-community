import { randomUUID } from "node:crypto";
import { tenant, type PolicyShadowMetrics } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";
import type { AurelsPolicy } from "@/lib/aurels/types";

const EMPTY_METRICS: PolicyShadowMetrics = { observed_count: 0, changed_count: 0, allow_to_block: 0, block_to_allow: 0, allow_to_approval: 0, approval_to_allow: 0, candidate_allow_count: 0, candidate_block_count: 0, candidate_approval_count: 0 };

export type CreatePolicyStageResult = { ok: true; stage: unknown } | { ok: false; status: number; message: string };

export async function createPolicyStage(workspaceId: string, demo: boolean, candidate: AurelsPolicy): Promise<CreatePolicyStageResult> {
  if (demo) {
    const state = tenant(workspaceId);
    if (state.policyStages.filter((stage) => stage.policy_id !== candidate.id).length >= 100) {
      return { ok: false, status: 409, message: "This workspace already has the maximum of 100 staged policies" };
    }
    const active = state.policies.find((policy) => policy.id === candidate.id);
    const baseVersion = active?.version ?? 0;
    const now = new Date().toISOString();
    const stage = { id: randomUUID(), policy_id: candidate.id, base_version: baseVersion, document: { ...candidate, version: baseVersion + 1 }, status: "staged" as const, created_at: now, updated_at: now, metrics: { ...EMPTY_METRICS } };
    state.policyStages = state.policyStages.filter((item) => item.policy_id !== candidate.id);
    state.policyStages.push(stage);
    return { ok: true, stage };
  }

  const { data, error } = await createServerClient().rpc("aurels_create_policy_stage", {
    p_workspace_id: workspaceId,
    p_document: candidate,
  });
  if (error) {
    if (error.code === "54000") return { ok: false, status: 409, message: "This workspace already has the maximum of 100 staged policies" };
    console.error("[policy-stage] Candidate save failed", error.code ?? "unknown");
    return { ok: false, status: 503, message: "Unable to stage this policy" };
  }
  return data ? { ok: true, stage: data } : { ok: false, status: 503, message: "Unable to stage this policy" };
}
