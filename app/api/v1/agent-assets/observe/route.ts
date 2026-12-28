import type { NextRequest } from "next/server";
import { authenticateRequest, requireRole } from "@/lib/auth";
import { readBoundedJsonBody } from "@/lib/http/body";
import { parseAgentGraphObservation } from "@/lib/agent-graph/ingestion";
import { recordAgentGraphObservation } from "@/lib/agent-graph/persist";
import { err, json } from "@/lib/respond";

const MAX_DISCOVERY_BODY_BYTES = 256_000;

export async function POST(req: NextRequest) {
  const body = await readBoundedJsonBody(req, MAX_DISCOVERY_BODY_BYTES);
  if (body instanceof Response) return body;
  const auth = await authenticateRequest(req);
  if (auth instanceof Response) return auth;
  const forbidden = requireRole(auth, "operator");
  if (forbidden) return forbidden;

  let observation;
  try {
    observation = parseAgentGraphObservation(body.body);
  } catch (error) {
    return err(error instanceof Error ? error.message : "Invalid agent graph observation", 422);
  }
  const persisted = await recordAgentGraphObservation(auth.db, auth.workspace_id, observation);
  if (persisted.error) return err("Agent inventory ingestion failed", 503);
  return json({ accepted: true }, 202);
}
