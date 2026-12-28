import { NextResponse, type NextRequest } from "next/server";
import { PolicySchema, type AurelsPolicy } from "@/lib/aurels/types";
import { jsonError, resolveAurelsAccess } from "@/lib/aurels/http";
import { tenant } from "@/lib/aurels/store";
import { createServerClient } from "@/lib/supabase/server";
import { readBoundedJsonBody } from "@/lib/http/body";
import { comparePolicyImpact } from "@/lib/aurels/policy-impact";

const MAX_POLICY_PREVIEW_BYTES = 32_000;
const MAX_SAMPLES = 100;

export async function POST(request: NextRequest) {
  const access = await resolveAurelsAccess(request, "admin");
  if (access instanceof Response) return access;

  const payload = await readBoundedJsonBody(request, MAX_POLICY_PREVIEW_BYTES);
  if (payload instanceof Response) return payload;
  const parsedPolicy = PolicySchema.safeParse(payload.body);
  if (!parsedPolicy.success) return jsonError(parsedPolicy.error.issues.map((issue) => issue.message).join("; "), 422);
  const candidate = parsedPolicy.data as AurelsPolicy;

  let policies: AurelsPolicy[];
  let samples: Array<{ request: unknown; risk_score?: number }>;
  if (access.demo) {
    const state = tenant(access.workspaceId);
    policies = state.policies;
    samples = state.audit.slice(-MAX_SAMPLES).reverse().map((event) => ({ request: event.request, risk_score: event.result.risk_score }));
  } else {
    const db = createServerClient();
    const [policyResult, auditResult] = await Promise.all([
      db.from("aurels_policies").select("document").eq("workspace_id", access.workspaceId),
      db.from("aurels_audit_events").select("request, result").eq("workspace_id", access.workspaceId).order("sequence", { ascending: false }).limit(MAX_SAMPLES),
    ]);
    if (policyResult.error || auditResult.error) return jsonError("Unable to load policy preview data", 503);
    policies = (policyResult.data ?? []).flatMap((row) => {
      const policy = PolicySchema.safeParse(row.document);
      return policy.success ? [policy.data] : [];
    });
    samples = (auditResult.data ?? []).map((event) => ({
      request: event.request,
      risk_score: typeof event.result?.risk_score === "number" ? event.result.risk_score : undefined,
    }));
  }

  const baseline = policies.find((policy) => policy.id === candidate.id) ?? null;
  const impact = comparePolicyImpact(baseline, candidate, samples);
  return NextResponse.json({
    policy_id: candidate.id,
    baseline_version: baseline?.version ?? null,
    candidate_version: candidate.version,
    candidate_enabled: candidate.enabled,
    generated_at: new Date().toISOString(),
    sample_limit: MAX_SAMPLES,
    impact,
  }, { headers: { "Cache-Control": "no-store" } });
}
