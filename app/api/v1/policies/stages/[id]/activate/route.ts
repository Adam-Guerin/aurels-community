import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, resolveAurelsAccess } from "@/lib/aurels/http";
import { tenant } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";

const StageIdSchema = z.string().uuid();

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const access = await resolveAurelsAccess(request, "admin");
  if (access instanceof Response) return access;
  const { id } = await context.params;
  if (!StageIdSchema.safeParse(id).success) return jsonError("Invalid stage id", 422);
  if (access.demo) {
    const state = tenant(access.workspaceId);
    const index = state.policyStages.findIndex((stage) => stage.id === id);
    if (index < 0) return jsonError("Staged policy not found", 404);
    const stage = state.policyStages[index];
    const activeIndex = state.policies.findIndex((policy) => policy.id === stage.policy_id);
    const currentVersion = activeIndex < 0 ? 0 : state.policies[activeIndex].version;
    if (currentVersion !== stage.base_version) return jsonError("The active policy changed after this candidate was staged. Stage it again against the current version.", 409);
    const policy = { ...stage.document, version: currentVersion + 1 };
    if (activeIndex < 0) state.policies.push(policy);
    else state.policies[activeIndex] = policy;
    state.policyHistory.push({ policy_id: policy.id, version: policy.version, operation: activeIndex < 0 ? "created" : "updated", document: structuredClone(policy), changed_at: new Date().toISOString() });
    state.policyStages.splice(index, 1);
    return NextResponse.json({ policy, activated: true }, { headers: { "Cache-Control": "no-store" } });
  }

  const { data, error } = await createServerClient().rpc("aurels_activate_policy_stage", {
    p_workspace_id: access.workspaceId,
    p_stage_id: id,
  });
  if (error) {
    if (error.code === "40001") return jsonError("The active policy changed after this candidate was staged. Stage it again against the current version.", 409);
    console.error("[policy-stage] Activation failed", error.code ?? "unknown");
    return jsonError("Unable to activate this staged policy", 503);
  }
  if (!data || typeof data !== "object") return jsonError("Staged policy not found", 404);
  return NextResponse.json({ policy: data, activated: true }, { headers: { "Cache-Control": "no-store" } });
}
