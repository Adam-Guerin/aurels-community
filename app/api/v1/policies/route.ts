import { NextResponse, type NextRequest } from "next/server";
import { PolicySchema, type AurelsPolicy } from "@/lib/aurels/types";
import { jsonError, parseBody, isLocalAurelsDemo, resolveAurelsAccess, resolveTenant } from "@/lib/aurels/http";
import { tenant } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";
import { POST as stagePolicy } from "@/app/api/v1/policies/stages/route";
export async function GET(request: Request) { const id = await resolveTenant(request); if (id instanceof Response) return id; if (isLocalAurelsDemo(request)) return NextResponse.json({ policies: tenant(id).policies }); const { data, error } = await createServerClient().from("aurels_policies").select("document").eq("workspace_id", id); return error ? NextResponse.json({ error: { code: 503, message: "Unable to load policies" } }, { status: 503 }) : NextResponse.json({ policies: data?.map((row) => row.document) ?? [] }); }
export async function POST(request: Request) {
  if (request.headers.get("x-aurels-immediate-activation") !== "true") return stagePolicy(request as NextRequest);
  const access = await resolveAurelsAccess(request, "admin"); if (access instanceof Response) return access;
  const policy = await parseBody(request, PolicySchema); if (policy instanceof Response) return policy;
  const next = policy as AurelsPolicy;
  if (access.demo) {
    const state = tenant(access.workspaceId);
    if (state.policies.some((entry) => entry.id === next.id)) return jsonError("A policy with this id already exists.", 409);
    state.policies.push(next);
    state.policyHistory.push({ policy_id: next.id, version: next.version, operation: "created", document: structuredClone(next), changed_at: new Date().toISOString() });
    return NextResponse.json({ policy: next }, { status: 201 });
  }
  const { error } = await createServerClient().from("aurels_policies").insert({ workspace_id: access.workspaceId, id: next.id, document: next, version: next.version, enabled: next.enabled });
  return error ? jsonError("Unable to create policy", 409) : NextResponse.json({ policy: next }, { status: 201 });
}
