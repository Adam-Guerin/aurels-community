import { readBoundedJsonBody } from "@/lib/http/body";
import type { NextRequest } from "next/server";
import { verifyActionAuditPayload } from "@/lib/aurels/action-audit-verification";

export async function POST(request: Request) {
  const parsedBody = await readBoundedJsonBody(request as NextRequest, 16_384);
  if (parsedBody instanceof Response) return parsedBody;
  return verifyActionAuditPayload(parsedBody.body);
}
