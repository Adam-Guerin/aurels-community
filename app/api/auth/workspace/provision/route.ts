import { randomBytes } from "node:crypto";
import { type NextRequest } from "next/server";
import { z } from "zod";
import { hashApiKey } from "@/lib/auth";
import { readBoundedJsonBody } from "@/lib/http/body";
import { checkWorkspaceProvisionRateLimit } from "@/lib/ratelimit";
import { trustedClientIdentity } from "@/lib/request-identity";
import { createServerClient } from "@/lib/supabase/server";
import { canProvisionWorkspace, isWorkspaceSelfServeEnabled } from "@/lib/self-serve";

export const runtime = "nodejs";

const ProvisionSchema = z.object({ workspace_name: z.string().trim().min(2).max(80) }).strict();

function bearerToken(req: NextRequest): string | null {
  const header = req.headers.get("authorization")?.trim();
  if (!header?.toLowerCase().startsWith("bearer ")) return null;
  return header.slice(7).trim() || null;
}

function noStoreJson(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store, max-age=0" } });
}

export async function POST(req: NextRequest) {
  if (!isWorkspaceSelfServeEnabled()) return noStoreJson({ error: "Workspace self-service is unavailable" }, 404);

  const identity = trustedClientIdentity(req);
  if (identity && !(await checkWorkspaceProvisionRateLimit(`client:${identity}`)).allowed) {
    return noStoreJson({ error: "Too many workspace setup attempts. Try again later." }, 429);
  }

  const token = bearerToken(req);
  if (!token) return noStoreJson({ error: "A verified email session is required" }, 401);
  const parsedBody = await readBoundedJsonBody(req, 2_000);
  if (parsedBody instanceof Response) return parsedBody;
  const parsed = ProvisionSchema.safeParse(parsedBody.body);
  if (!parsed.success) return noStoreJson({ error: "Workspace name must be between 2 and 80 characters" }, 422);

  try {
    const db = createServerClient();
    const { data, error } = await db.auth.getUser(token);
    const user = data.user;
    if (error || !user?.id) return noStoreJson({ error: "Invalid Supabase session" }, 401);
    if (!user.email || !user.email_confirmed_at || user.is_anonymous) return noStoreJson({ error: "Verify your email before creating a workspace" }, 403);
    if (!canProvisionWorkspace(user.email)) return noStoreJson({ error: "This account is not enrolled for workspace creation" }, 403);
    if (!(await checkWorkspaceProvisionRateLimit(`account:${user.id}`)).allowed) {
      return noStoreJson({ error: "Too many workspace setup attempts. Try again later." }, 429);
    }
    if (!process.env.AURELS_SECRET && !process.env.INTENTGUARD_SECRET) {
      return noStoreJson({ error: "Workspace provisioning is not configured" }, 503);
    }

    const apiKey = `ig_live_${randomBytes(32).toString("hex")}`;
    const keyHash = await hashApiKey(apiKey);
    const { data: workspaceId, error: provisionError } = await db.rpc("aurels_provision_self_serve_workspace", {
      p_user_id: user.id,
      p_workspace_name: parsed.data.workspace_name,
      p_key_hash: keyHash,
    });
    if (provisionError || typeof workspaceId !== "string") {
      if (provisionError?.code === "23505" || provisionError?.message.includes("workspace_membership_exists")) {
        return noStoreJson({ error: "This account is already linked to a workspace. Sign in or ask an admin for access." }, 409);
      }
      if (provisionError?.code === "42501" || provisionError?.message.includes("verified_email_required")) {
        return noStoreJson({ error: "Verify your email before creating a workspace" }, 403);
      }
      console.error("[workspace-provision] Atomic workspace setup failed", provisionError?.code ?? "unknown");
      return noStoreJson({ error: "Unable to create the workspace right now" }, 503);
    }

    return noStoreJson({
      success: true,
      workspace_id: workspaceId,
      api_key: apiKey,
      key_name: "Workspace administrator",
      key_is_one_time: true,
    }, 201);
  } catch (error) {
    console.error("[workspace-provision] Request failed", error instanceof Error ? error.name : "unknown");
    return noStoreJson({ error: "Unable to create the workspace right now" }, 503);
  }
}
