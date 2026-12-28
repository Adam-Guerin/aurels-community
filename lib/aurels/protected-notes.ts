import type { AuthorizationRequest, AuthorizationResult } from "./types";

export const protectedNotesAllowRequired = "Protected notes require a matching ALLOW policy";

export function lacksProtectedNotesAllow(
  action: AuthorizationRequest["action"],
  policies: AuthorizationResult["matched_policies"],
): boolean {
  return action.provider === "local" && action.operation === "notes.append"
    && !policies.some((policy) => policy.decision === "ALLOW");
}
