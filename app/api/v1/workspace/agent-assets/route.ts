import type { NextRequest } from "next/server";
import { z } from "zod";
import { authenticateRequest, requireRole } from "@/lib/auth";
import { readBoundedJsonBody } from "@/lib/http/body";
import { err, json } from "@/lib/respond";

const AssetStatusPatchSchema = z.object({
  id: z.string().min(1).max(128),
  status: z.enum(["sanctioned", "disabled"]),
  reason: z.string().trim().min(1).max(1_000).optional(),
});

export async function PATCH(req: NextRequest) {
  const body = await readBoundedJsonBody(req, 16_384);
  if (body instanceof Response) return body;
  const parsed = AssetStatusPatchSchema.safeParse(body.body);
  if (!parsed.success) return err(parsed.error.issues.map((issue) => issue.message).join(", "), 422);

  const auth = await authenticateRequest(req);
  if (auth instanceof Response) return auth;
  const forbidden = requireRole(auth, "admin");
  if (forbidden) return forbidden;

  const result = await auth.db.rpc("transition_agent_asset_status", {
    p_workspace_id: auth.workspace_id,
    p_asset_id: parsed.data.id,
    p_next_status: parsed.data.status,
    p_actor_api_key_id: auth.api_key_id ?? null,
    p_actor_user_id: auth.supabase_user_id ?? null,
    p_reason: parsed.data.reason ?? null,
  });
  const { data, error } = result as { data: Array<{ asset_id: string; asset_status: string }> | null; error: { message: string } | null };
  if (error) return err("Agent asset update failed", 503);
  const asset = data?.[0];
  if (!asset) return err("Agent asset not found", 404);
  return json({ asset: { id: asset.asset_id, status: asset.asset_status } });
}
