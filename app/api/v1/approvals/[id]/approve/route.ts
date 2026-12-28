import { NextResponse } from "next/server";
import { resolveAurelsAccess } from "@/lib/aurels/http";
import { recordApprovalDecision, resolveApproval } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";
import { resolvePersistedApproval } from "@/lib/aurels/approvals";
import { canResolveApprovals } from "@/lib/aurels/approval-capabilities";
import { readApprovalRationale } from "@/lib/aurels/approval-review";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await resolveAurelsAccess(request, "operator"); if (access instanceof Response) return access;
  if (!canResolveApprovals(access.role, access)) return NextResponse.json({ error: { code: 403, message: "Approval requires a personal human operator session; agent and service keys cannot resolve reviews." } }, { status: 403 });
  const rationale = await readApprovalRationale(request);
  if (rationale instanceof Response) return rationale;
  const { id } = await context.params;
  if (!access.demo) {
    try {
      const approval = await resolvePersistedApproval(createServerClient(), access.workspaceId, id, "APPROVED", access.actor, ...(rationale === undefined ? [] : [rationale]));
      // The original bound runtime can retrieve the permit. A reviewer cannot.
      return NextResponse.json({ approval: {
        id: approval.id,
        status: approval.status,
        audit_id: approval.audit_id,
        resolved_at: approval.resolved_at,
        resolved_by: approval.resolved_by,
        rationale: approval.rationale,
      } });
    } catch {
      return NextResponse.json({ error: { code: 409, message: "Approval could not be resolved" } }, { status: 409 });
    }
  }
  const approval = resolveApproval(access.workspaceId, id, "APPROVED", access.actor); if (!approval) return NextResponse.json({ error: { code: 409, message: "Approval is missing or no longer pending." } }, { status: 409 });
  if (rationale) approval.rationale = rationale;
  recordApprovalDecision(access.workspaceId, approval, "APPROVED", access.actor); return NextResponse.json({ approval });
}
