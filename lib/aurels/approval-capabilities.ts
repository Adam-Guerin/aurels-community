import type { ApiKeyRole } from "@/types";

export function canResolveApprovals(role: ApiKeyRole, principal?: { demo?: boolean; supabaseUserId?: string; apiKeyId?: string }): boolean {
  if (role !== "operator" && role !== "admin") return false;
  if (principal?.demo && process.env.NODE_ENV !== "production") return true;
  return Boolean(principal?.supabaseUserId && !principal.apiKeyId);
}
