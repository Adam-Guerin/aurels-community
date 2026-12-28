import { type NextRequest } from "next/server";
import { authenticateRequest } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (auth instanceof Response) return auth;
  if (!auth.supabase_user_id) return Response.json({ error: "Email identity is required to switch workspaces" }, { status: 403 });
  const { data: memberships, error } = await auth.db.from("workspace_members").select("workspace_id, role").eq("user_id", auth.supabase_user_id).eq("is_active", true).order("created_at", { ascending: true });
  if (error) return Response.json({ error: "Memberships unavailable" }, { status: 503 });
  const ids = (memberships ?? []).map((member) => member.workspace_id);
  const { data: workspaces, error: namesError } = ids.length ? await auth.db.from("workspaces").select("id, name").in("id", ids) : { data: [], error: null };
  if (namesError) return Response.json({ error: "Workspaces unavailable" }, { status: 503 });
  const names = new Map((workspaces ?? []).map((workspace) => [workspace.id, workspace.name]));
  return Response.json({ current_workspace_id: auth.workspace_id, memberships: (memberships ?? []).map((member) => ({ workspace_id: member.workspace_id, name: names.get(member.workspace_id) ?? member.workspace_id, role: member.role })) }, { headers: { "Cache-Control": "private, no-store" } });
}
