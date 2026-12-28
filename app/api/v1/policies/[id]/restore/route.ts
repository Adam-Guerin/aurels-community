import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, parseBody, resolveAurelsAccess } from "@/lib/aurels/http";
import { PolicySchema, type AurelsPolicy } from "@/lib/aurels/types";
import { tenant } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";
import { createPolicyStage } from "@/lib/aurels/policy-stages";

const RestoreRequest = z.object({ version: z.number().int().positive() });

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await resolveAurelsAccess(request, "admin");
  if (access instanceof Response) return access;
  const { id } = await context.params;
  const body = await parseBody(request, RestoreRequest);
  if (body instanceof Response) return body;

  if (request.headers.get("x-aurels-immediate-activation") !== "true") {
    let historicalPolicy: AurelsPolicy;
    if (access.demo) {
      const historical = tenant(access.workspaceId).policyHistory.find((entry) => entry.policy_id === id && entry.version === body.version && entry.operation !== "deleted");
      if (!historical) return jsonError("Policy version not found.", 404);
      historicalPolicy = PolicySchema.parse(structuredClone(historical.document));
    } else {
      const { data, error } = await createServerClient().from("aurels_policy_versions").select("document")
        .eq("workspace_id", access.workspaceId).eq("policy_id", id).eq("version", body.version).neq("operation", "deleted")
        .order("changed_at", { ascending: false }).limit(1).maybeSingle();
      if (error) return jsonError("Unable to load saved policy version", 503);
      if (!data) return jsonError("Policy version not found.", 404);
      const parsed = PolicySchema.safeParse(data.document);
      if (!parsed.success) return jsonError("The stored policy version is invalid and cannot be staged.", 503);
      historicalPolicy = parsed.data;
    }
    const staged = await createPolicyStage(access.workspaceId, access.demo, historicalPolicy);
    if (!staged.ok) return jsonError(staged.message, staged.status);
    return NextResponse.json({ stage: staged.stage, restored_from_version: body.version }, { status: 202, headers: { "Cache-Control": "no-store" } });
  }

  if (access.demo) {
    const state = tenant(access.workspaceId);
    const historical = state.policyHistory.find((entry) => entry.policy_id === id && entry.version === body.version && entry.operation !== "deleted");
    const currentIndex = state.policies.findIndex((policy) => policy.id === id);
    if (!historical || currentIndex < 0) return jsonError("Policy version not found.", 404);
    const restored = { ...structuredClone(historical.document), version: state.policies[currentIndex].version + 1 };
    state.policies[currentIndex] = restored;
    state.policyHistory.push({ policy_id: id, version: restored.version, operation: "updated", document: structuredClone(restored), changed_at: new Date().toISOString() });
    return NextResponse.json({ policy: restored, restored_from_version: body.version });
  }

  const { data, error } = await createServerClient().rpc("aurels_restore_policy_version", {
    p_workspace_id: access.workspaceId,
    p_policy_id: id,
    p_version: body.version,
  });
  if (error) return NextResponse.json({ error: { code: 503, message: "Unable to restore policy version" } }, { status: 503 });
  if (!data) return jsonError("Policy version not found.", 404);
  const parsed = PolicySchema.safeParse(data);
  if (!parsed.success) return jsonError("The stored policy version is invalid and cannot be restored.", 503);
  return NextResponse.json({ policy: parsed.data as AurelsPolicy, restored_from_version: body.version });
}
