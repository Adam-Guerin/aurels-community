import type { ApprovalStatus, AurelsDecision } from "./types";

export interface DecisionTraceEvidence {
  approval: { status: ApprovalStatus; resolved_at: string | null; rationale: string | null } | null;
  permit: { id: string; expires_at: string; consumed_at: string | null } | null;
  unavailable: boolean;
}

export function describeDecisionTrace(decision: AurelsDecision, evidence: DecisionTraceEvidence | null, now = Date.now()) {
  const approval = evidence?.approval;
  const permit = evidence?.permit;
  return {
    approval: decision === "REQUIRE_APPROVAL"
      ? approval?.status === "APPROVED" ? "Approved by a reviewer"
        : approval?.status === "DENIED" ? "Denied by a reviewer"
          : approval?.status === "PENDING" ? "Waiting for a reviewer"
            : "Review status unavailable"
      : "Review not required",
    permit: permit?.consumed_at ? "Permit claimed"
      : permit ? Date.parse(permit.expires_at) <= now ? "Permit expired" : "Permit issued"
        : decision === "BLOCK" || approval?.status === "DENIED" ? "No permit issued"
          : approval?.status === "PENDING" ? "Waiting for approval"
            : "Permit status unavailable",
    outcome: decision === "BLOCK" || approval?.status === "DENIED"
      ? "Dispatch was not authorized"
      : "Execution outcome unknown",
  };
}
