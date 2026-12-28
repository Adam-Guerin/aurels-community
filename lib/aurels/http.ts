import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import type { ApiKeyRole } from "@/types";
import { authenticateRequest, requireRole } from "@/lib/auth";
import { readBoundedJsonBody } from "@/lib/http/body";

export function jsonError(message: string, status = 400) { return NextResponse.json({ error: { code: status, message } }, { status }); }
export async function parseBody<Schema extends z.ZodType>(request: Request, schema: Schema, maxBytes = 64_000): Promise<z.output<Schema> | Response> {
  const body = await readBoundedJsonBody(request, maxBytes);
  if (body instanceof Response) return jsonError(body.status === 413 ? "Request body too large" : "Invalid JSON request body", body.status);
  const parsed = schema.safeParse(body.body);
  return parsed.success ? parsed.data : jsonError(parsed.error.issues.map((issue) => issue.message).join("; "), 422);
}

export function isLocalAurelsDemo(request: Request): boolean {
  return process.env.NODE_ENV !== "production" && request.headers.get("x-aurels-demo") === "local-demo";
}
/** Local developer/playground tenancy is deliberately unavailable in production. */
export async function resolveTenant(request: Request): Promise<string | Response> {
  if (isLocalAurelsDemo(request)) return "aurels-demo-corp";
  const auth = await authenticateRequest(request as NextRequest);
  if (auth instanceof Response) return auth;
  return auth.workspace_id;
}

export interface AurelsAccess {
  workspaceId: string;
  /** A server-derived audit principal. Client headers never control this value. */
  actor: string;
  demo: boolean;
  role: ApiKeyRole;
  apiKeyId?: string;
  supabaseUserId?: string;
}

/**
 * Resolve a tenant for a state-changing Aurels control-plane operation.
 *
 * Read routes can use `resolveTenant`; callers that issue permits, approve
 * actions, or change policies must opt into an explicit minimum role. This
 * keeps the dashboard/API-key role model from being accidentally bypassed by
 * the convenience tenant resolver.
 */
export async function resolveAurelsAccess(
  request: Request,
  minimumRole: ApiKeyRole = "operator"
): Promise<AurelsAccess | Response> {
  if (isLocalAurelsDemo(request)) {
    return {
      workspaceId: "aurels-demo-corp",
      // The playground is intentionally isolated and non-production. Retain
      // its label for demos only; deployed audit records use a server identity.
      actor: request.headers.get("x-aurels-approver")?.trim() || "local-demo",
      demo: true,
      role: "admin",
    };
  }

  const auth = await authenticateRequest(request as NextRequest);
  if (auth instanceof Response) return auth;
  const forbidden = requireRole(auth, minimumRole);
  if (forbidden) return forbidden;

  return {
    workspaceId: auth.workspace_id,
    actor: auth.supabase_user_id
      ? `user:${auth.supabase_user_id}`
      : auth.api_key_id
        ? `api-key:${auth.api_key_id}`
        : "authenticated-principal",
    demo: false,
    role: auth.role,
    ...(auth.api_key_id ? { apiKeyId: auth.api_key_id } : {}),
    ...(auth.supabase_user_id ? { supabaseUserId: auth.supabase_user_id } : {}),
  };
}
