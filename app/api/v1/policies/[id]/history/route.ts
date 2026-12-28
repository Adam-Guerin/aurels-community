import { NextResponse } from "next/server";
import { isLocalAurelsDemo, resolveTenant } from "@/lib/aurels/http";
import { tenant } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const workspaceId = await resolveTenant(request);
  if (workspaceId instanceof Response) return workspaceId;
  const { id } = await context.params;
  if (isLocalAurelsDemo(request)) {
    const versions = tenant(workspaceId).policyHistory.filter((entry) => entry.policy_id === id).sort((a, b) => b.changed_at.localeCompare(a.changed_at));
    return NextResponse.json({ versions });
  }

  const { data, error } = await createServerClient()
    .from("aurels_policy_versions")
    .select("id, policy_id, version, operation, document, changed_at")
    .eq("workspace_id", workspaceId)
    .eq("policy_id", id)
    .order("changed_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(100);
  if (error) return NextResponse.json({ error: { code: 503, message: "Unable to load policy history" } }, { status: 503 });
  return NextResponse.json({ versions: data ?? [] });
}
