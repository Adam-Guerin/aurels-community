import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthorizationRequest } from "./types";

export interface RegisteredAgent {
  id: string;
  name: string | null;
  owner: string | null;
  trust_level: number;
  environment: "development" | "staging" | "production";
}

/**
 * Replace the security-relevant agent claims supplied by a client with the
 * values registered by a workspace administrator. The request can still
 * provide descriptive fields, but it cannot lower its risk by self-selecting
 * a different environment or trust level.
 */
export function bindRegisteredAgent(
  request: AuthorizationRequest,
  agent: RegisteredAgent
): AuthorizationRequest {
  return {
    ...request,
    agent: {
      ...request.agent,
      id: agent.id,
      name: agent.name ?? undefined,
      owner: agent.owner ?? undefined,
      trust_level: agent.trust_level,
      environment: agent.environment,
    },
  };
}

/** Load the agent identity that is bound to the caller's dedicated API key. */
export async function loadBoundAgent(
  db: SupabaseClient,
  workspaceId: string,
  apiKeyId: string,
  agentId: string
): Promise<{ agent: RegisteredAgent | null; error: string | null }> {
  const { data, error } = await db
    .from("aurels_agents")
    .select("id,name,owner,trust_level,environment")
    .eq("workspace_id", workspaceId)
    .eq("api_key_id", apiKeyId)
    .eq("id", agentId)
    .maybeSingle<RegisteredAgent>();
  return { agent: data ?? null, error: error?.message ?? null };
}
