import { NextResponse } from "next/server";
import { isLocalAurelsDemo, resolveTenant } from "@/lib/aurels/http";
import { tenant } from "@/lib/aurels/store";
import { verifyAuditChain } from "@/lib/aurels/audit";
import { verifyAuditPayload } from "@/lib/aurels/payment-audit-verification";
import { createServerClient } from "@/lib/supabase/server";
import { readBoundedJsonBody } from "@/lib/http/body";
import type { NextRequest } from "next/server";
export async function POST(request: Request) {
  // Preserve the legacy signed-record verifier on its former alias.
  const parsedBody = await readBoundedJsonBody(request as NextRequest, 16_384);
  if (parsedBody instanceof Response) return parsedBody;
  const body = parsedBody.body as { record?: unknown; audit_signature?: unknown } | null;
  if (body?.record && body?.audit_signature) return verifyAuditPayload(body);
  const id = await resolveTenant(request); if (id instanceof Response) return id;
  if (isLocalAurelsDemo(request)) return NextResponse.json(verifyAuditChain(tenant(id).audit));
  const { data, error } = await createServerClient().rpc("aurels_verify_audit_chain", { p_workspace_id: id });
  return error ? NextResponse.json({ error: { code: 503, message: "Audit verification could not be completed" } }, { status: 503 }) : NextResponse.json(data);
}
