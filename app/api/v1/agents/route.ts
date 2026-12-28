import { NextResponse } from "next/server";
import { parseBody, resolveAurelsAccess } from "@/lib/aurels/http";
import { AgentRegistrationSchema, AgentSchema, type AgentRegistration } from "@/lib/aurels/types";
import { tenant } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const access = await resolveAurelsAccess(request, "viewer");
  if (access instanceof Response) return access;

  if (access.demo) {
    const state = tenant(access.workspaceId);
    return NextResponse.json({
      agents: state.agents.map((agent) => ({
        ...agent,
        total_actions: state.audit.filter((event) => event.request.agent.id === agent.id).length,
        blocked_actions: state.audit.filter(
          (event) => event.request.agent.id === agent.id && event.result.decision === "BLOCK"
        ).length,
      })),
    });
  }

  const { data, error } = await createServerClient()
    .from("aurels_agents")
    .select("id,name,owner,trust_level,environment,created_at,updated_at")
    .eq("workspace_id", access.workspaceId)
    .order("id", { ascending: true });
  if (error) {
    return NextResponse.json(
      { error: { code: 503, message: "Unable to load registered agents" } },
      { status: 503 }
    );
  }
  return NextResponse.json({ agents: data ?? [] });
}

export async function POST(request: Request) {
  const access = await resolveAurelsAccess(request, "admin");
  if (access instanceof Response) return access;

  if (access.demo) {
    const agent = await parseBody(request, AgentSchema);
    if (agent instanceof Response) return agent;
    const state = tenant(access.workspaceId);
    const existing = state.agents.find((entry) => entry.id === agent.id);
    if (!existing) {
      state.agents.push({
        id: agent.id,
        owner: agent.owner ?? "Unassigned",
        trust_level: agent.trust_level ?? 50,
        environment: agent.environment ?? "development",
      });
    }
    return NextResponse.json({ agent: existing ?? state.agents.at(-1) }, { status: existing ? 200 : 201 });
  }

  const parsed = await parseBody(request, AgentRegistrationSchema);
  if (parsed instanceof Response) return parsed;
  const createOnly = request.headers.get("if-none-match") === "*";
  const registration = parsed as AgentRegistration;
  const db = createServerClient();
  const { data: key, error: keyError } = await db
    .from("api_keys")
    .select("id,role,is_active")
    .eq("workspace_id", access.workspaceId)
    .eq("id", registration.api_key_id)
    .maybeSingle();
  if (keyError) {
    return NextResponse.json(
      { error: { code: 503, message: "Unable to verify the agent API key" } },
      { status: 503 }
    );
  }
  if (!key || !key.is_active || key.role !== "operator") {
    return NextResponse.json(
      { error: { code: 422, message: "Agent identities must use an active operator API key" } },
      { status: 422 }
    );
  }

  const row = {
    workspace_id: access.workspaceId,
    id: registration.id,
    name: registration.name ?? null,
    owner: registration.owner ?? null,
    trust_level: registration.trust_level ?? 50,
    environment: registration.environment ?? "development",
    api_key_id: registration.api_key_id,
    updated_at: new Date().toISOString(),
  };
  const agents = db.from("aurels_agents");
  const write = createOnly ? agents.insert(row) : agents.upsert(row, { onConflict: "workspace_id,id" });
  const { data, error } = await write
    .select("id,name,owner,trust_level,environment,created_at,updated_at")
    .single();
  if (error) {
    if (createOnly && error.code === "23505") {
      return NextResponse.json(
        { error: { code: 412, message: "This agent ID or operator credential is already registered" } },
        { status: 412 }
      );
    }
    return NextResponse.json(
      { error: { code: 409, message: "Unable to register agent identity" } },
      { status: 409 }
    );
  }
  return NextResponse.json({ agent: data }, { status: 201 });
}
