import type { DashboardActivity } from "./dashboard-analytics";
import type { DashboardPeriod } from "./dashboard-overview";

export const SAMPLE_PENDING_APPROVALS = 3;

const agents = ["finance-agent", "deploy-agent", "support-copilot", "identity-agent", "sales-agent", "data-analyst"];
const actions = [
  { operation: "stripe.payment.create", category: "money", resource: "invoice-1048" },
  { operation: "github.repository.delete", category: "infrastructure", resource: "production-api" },
  { operation: "zendesk.ticket.reply", category: "support", resource: "ticket-2091" },
  { operation: "okta.role.assign", category: "identity", resource: "workspace-admin" },
  { operation: "salesforce.discount.apply", category: "sales", resource: "renewal-334" },
  { operation: "snowflake.query.run", category: "data", resource: "customer-warehouse" },
];

export function buildDashboardDemoData(anchor: number): DashboardActivity[] {
  const rows: DashboardActivity[] = [];
  for (let day = 0; day < 30; day += 1) {
    for (let slot = 0; slot < 18 + (day * 7) % 9; slot += 1) {
      const type = (day * 13 + slot * 7) % 23;
      const actionIndex = (day * 3 + slot) % actions.length;
      const decision = actionIndex === 1 || ((actionIndex === 0 || actionIndex === 4) && type < 4)
        ? "BLOCK"
        : actionIndex === 3 || ((actionIndex === 0 || actionIndex === 4) && type < 13) || type < 2
          ? "REQUIRE_APPROVAL"
          : "ALLOW";
      const riskScore = decision === "BLOCK" ? 76 + (slot * 3 + day) % 23 : decision === "REQUIRE_APPROVAL" ? 51 + (slot * 5 + day) % 37 : 10 + (slot * 11 + day) % 50;
      const action = actions[actionIndex];
      rows.push({
        id: `example-${day}-${slot}`,
        createdAt: new Date(anchor - day * 86_400_000 - (slot + 1) * 3_600_000).toISOString(),
        agent: agents[actionIndex],
        agentId: agents[actionIndex],
        operation: action.operation,
        category: action.category,
        resource: action.resource,
        decision,
        riskScore,
      });
    }
  }
  return rows.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function selectDashboardDemoPeriod(rows: DashboardActivity[], period: DashboardPeriod, anchor: number): DashboardActivity[] {
  if (period === "latest") return rows.slice(0, 100);
  const duration = period === "24h" ? 86_400_000 : period === "7d" ? 604_800_000 : 2_592_000_000;
  return rows.filter((row) => Date.parse(row.createdAt) >= anchor - duration && Date.parse(row.createdAt) < anchor);
}
