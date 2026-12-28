import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, resolveAurelsAccess } from "@/lib/aurels/http";
import { tenant } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";

const StageIdSchema = z.string().uuid();

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const access = await resolveAurelsAccess(request, "admin");
  if (access instanceof Response) return access;
  const { id } = await context.params;
  if (!StageIdSchema.safeParse(id).success) return jsonError("Invalid stage id", 422);
  if (access.demo) {
    const state = tenant(access.workspaceId);
    const before = state.policyStages.length;
    state.policyStages = state.policyStages.filter((stage) => stage.id !== id);
    return before === state.policyStages.length ? jsonError("Staged policy not found", 404) : new NextResponse(null, { status: 204 });
  }
  const { error, count } = await createServerClient().from("aurels_policy_stages").update({ status: "cancelled", updated_at: new Date().toISOString() }, { count: "exact" }).eq("workspace_id", access.workspaceId).eq("id", id).eq("status", "staged");
  return error || count === 0 ? jsonError("Staged policy not found", 404) : new NextResponse(null, { status: 204 });
}
