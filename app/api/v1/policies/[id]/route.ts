import { NextResponse } from "next/server";
import { PolicySchema, type AurelsPolicy } from "@/lib/aurels/types";
import { jsonError, parseBody, resolveAurelsAccess } from "@/lib/aurels/http";
import { createPolicyStage } from "@/lib/aurels/policy-stages";
import { tenant } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ id: string }> };
const isImmediate = (request: Request) => request.headers.get("x-aurels-immediate-activation") === "true";

export async function PUT(request: Request, context: Context) {
  const access = await resolveAurelsAccess(request, "admin");
  if (access instanceof Response) return access;
  const { id } = await context.params;
  const policy = await parseBody(request, PolicySchema);
  if (policy instanceof Response) return policy;
  const next = policy as AurelsPolicy;
  if (next.id !== id) return jsonError("Policy id must match the route id.", 422);

  if (!isImmediate(request)) {
    const staged = await createPolicyStage(access.workspaceId, access.demo, next);
    if (!staged.ok) return jsonError(staged.message, staged.status);
    return NextResponse.json({ stage: staged.stage }, { status: 202, headers: { "Cache-Control": "no-store" } });
  }

  if (!access.demo) {
    const { data, error } = await createServerClient().from("aurels_policies")
      .update({ document: { ...next, version: next.version + 1 }, version: next.version + 1, enabled: next.enabled, updated_at: new Date().toISOString() })
      .eq("workspace_id", access.workspaceId).eq("id", id).select("document").maybeSingle();
    return error || !data ? jsonError("Policy not found.", 404) : NextResponse.json({ policy: data.document });
  }
  const policies = tenant(access.workspaceId).policies;
  const index = policies.findIndex((entry) => entry.id === id);
  if (index < 0) return jsonError("Policy not found.", 404);
  policies[index] = { ...next, version: policies[index].version + 1 };
  tenant(access.workspaceId).policyHistory.push({ policy_id: id, version: policies[index].version, operation: "updated", document: structuredClone(policies[index]), changed_at: new Date().toISOString() });
  return NextResponse.json({ policy: policies[index] });
}

export async function DELETE(request: Request, context: Context) {
  const access = await resolveAurelsAccess(request, "admin");
  if (access instanceof Response) return access;
  const { id } = await context.params;

  if (!isImmediate(request)) {
    let policy: AurelsPolicy;
    if (access.demo) {
      const found = tenant(access.workspaceId).policies.find((entry) => entry.id === id);
      if (!found) return jsonError("Policy not found.", 404);
      policy = found;
    } else {
      const { data, error } = await createServerClient().from("aurels_policies").select("document").eq("workspace_id", access.workspaceId).eq("id", id).maybeSingle();
      if (error) return jsonError("Unable to load policy for deactivation", 503);
      if (!data) return jsonError("Policy not found.", 404);
      const parsed = PolicySchema.safeParse(data.document);
      if (!parsed.success) return jsonError("Stored policy is invalid; it cannot be safely staged for deactivation", 503);
      policy = parsed.data;
    }
    const staged = await createPolicyStage(access.workspaceId, access.demo, { ...policy, enabled: false });
    if (!staged.ok) return jsonError(staged.message, staged.status);
    return NextResponse.json({ stage: staged.stage, deactivation: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
  }

  if (!access.demo) {
    const { error, count } = await createServerClient().from("aurels_policies").delete({ count: "exact" }).eq("workspace_id", access.workspaceId).eq("id", id);
    return error || count === 0 ? jsonError("Policy not found.", 404) : new NextResponse(null, { status: 204 });
  }
  const policies = tenant(access.workspaceId).policies;
  const index = policies.findIndex((entry) => entry.id === id);
  if (index < 0) return jsonError("Policy not found.", 404);
  tenant(access.workspaceId).policyHistory.push({ policy_id: id, version: policies[index].version, operation: "deleted", document: structuredClone(policies[index]), changed_at: new Date().toISOString() });
  policies.splice(index, 1);
  return new NextResponse(null, { status: 204 });
}
