import type { AurelsPolicy } from "./types";

const policy = (value: AurelsPolicy) => value;
export const policyPacks: Record<string, AurelsPolicy[]> = {
  money: [
    policy({ id: "money-very-large-transfer", name: "Block very large transfers", version: 1, enabled: true, severity: "critical", decision: "BLOCK", match: { category: "money", operation: "transfer.create" }, conditions: [{ field: "action.parameters.amount", operator: "gt", value: 25000 }], condition_logic: "AND" }),
    policy({ id: "money-large-transfer", name: "Large transfers require approval", version: 1, enabled: true, severity: "high", decision: "REQUIRE_APPROVAL", match: { category: "money", operation: "transfer.create" }, conditions: [{ field: "action.parameters.amount", operator: "gt", value: 5000 }], condition_logic: "AND" }),
    policy({ id: "money-new-beneficiary", name: "New beneficiary payment", version: 1, enabled: true, severity: "high", decision: "REQUIRE_APPROVAL", match: { category: "money", operation: "transfer.create" }, conditions: [{ field: "action.parameters.beneficiary_is_new", operator: "eq", value: true }, { field: "action.parameters.amount", operator: "gt", value: 1000 }], condition_logic: "AND" }),
    policy({ id: "money-transfer-velocity", name: "Unusual transfer velocity", version: 1, enabled: true, severity: "critical", decision: "BLOCK", match: { category: "money", operation: "transfer.create" }, conditions: [{ field: "action", operator: "rate_gt", value: 5, window_seconds: 600 }], condition_logic: "AND" }),
  ],
  identity: [
    policy({ id: "identity-self-escalation", name: "Block self escalation", version: 1, enabled: true, severity: "critical", decision: "BLOCK", match: { category: "identity", operation: "role.assign" }, conditions: [{ field: "action.parameters.subject_id", operator: "eq", value: "__agent__" }], condition_logic: "AND" }),
    policy({ id: "identity-admin-role", name: "Admin role assignment requires approval", version: 1, enabled: true, severity: "critical", decision: "REQUIRE_APPROVAL", match: { category: "identity", operation: "role.assign" }, conditions: [{ field: "action.parameters.role", operator: "eq", value: "admin" }], condition_logic: "AND" }),
    policy({ id: "identity-prod-credentials", name: "Production credentials require approval", version: 1, enabled: true, severity: "critical", decision: "REQUIRE_APPROVAL", match: { category: "identity", operation: "api_key.create", environment: "production" }, conditions: [], condition_logic: "AND" }),
  ],
  sales: [
    policy({ id: "sales-discount-maximum", name: "Maximum autonomous discount", version: 1, enabled: true, severity: "critical", decision: "BLOCK", match: { category: "sales", operation: "discount.apply" }, conditions: [{ field: "action.parameters.discount", operator: "gt", value: 40 }], condition_logic: "AND" }),
    policy({ id: "sales-discount-approval", name: "Discount approval threshold", version: 1, enabled: true, severity: "high", decision: "REQUIRE_APPROVAL", match: { category: "sales", operation: "discount.apply" }, conditions: [{ field: "action.parameters.discount", operator: "gt", value: 20 }], condition_logic: "AND" }),
    policy({ id: "sales-contract-guarantee", name: "Block contractual implementation guarantees", version: 1, enabled: true, severity: "critical", decision: "BLOCK", match: { category: "sales", operation: "contract.send" }, conditions: [{ field: "action.parameters.implementation_guarantee", operator: "eq", value: true }], condition_logic: "AND" }),
  ],
  infrastructure: [
    policy({ id: "infra-production-database-delete", name: "Block production database deletion", version: 1, enabled: true, severity: "critical", decision: "BLOCK", match: { category: "infrastructure", operation: "database.delete", environment: "production" }, conditions: [], condition_logic: "AND" }),
    policy({ id: "infra-production-secret-read", name: "Production secret access requires approval", version: 1, enabled: true, severity: "critical", decision: "REQUIRE_APPROVAL", match: { category: "infrastructure", operation: "secret.read", environment: "production" }, conditions: [], condition_logic: "AND" }),
    policy({ id: "github-delete-repository", name: "Agents cannot delete repositories", version: 1, enabled: true, severity: "critical", decision: "BLOCK", match: { provider: "github", operation: "repository.delete" }, conditions: [], condition_logic: "AND" }),
    policy({ id: "github-public-visibility", name: "Repository cannot be made public autonomously", version: 1, enabled: true, severity: "critical", decision: "BLOCK", match: { provider: "github", operation: "repository.visibility.update" }, conditions: [{ field: "action.parameters.visibility", operator: "eq", value: "public" }], condition_logic: "AND" }),
    policy({ id: "github-auth-pr-merge", name: "Authentication changes require approval", version: 1, enabled: true, severity: "high", decision: "REQUIRE_APPROVAL", match: { provider: "github", operation: "pull_request.merge" }, conditions: [{ field: "action.parameters.touches_authentication", operator: "eq", value: true }], condition_logic: "AND" }),
  ],
};

export const defaultPolicies = Object.values(policyPacks).flat();
