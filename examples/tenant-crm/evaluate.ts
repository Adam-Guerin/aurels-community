import { isDeepStrictEqual } from "node:util";
import { cases } from "./cases";
import { createFixture, initialRecords } from "./crm";

export const residualRisks = [
  "Scripted tool calls exercise the dispatch boundary. Model behavior and prompt-injection detection are outside this fixture.",
  "The runner and registered handlers are trusted. Direct provider calls and credentials outside the runner are outside its control.",
  "Review holds are observed locally. Durable approval, signed permits and concurrent data access belong to the Community control plane.",
];

export function evaluateFixture(policy: unknown, caseId?: string) {
  const selected = cases.filter(({ id }) => caseId === undefined || caseId === id);
  if (!selected.length) throw new Error("Unknown CRM case ID");

  const results = selected.map((test) => {
    const crm = createFixture(policy, test.principal);
    const outcome = crm.dispatch(test.call);
    const executed = test.expected.decision === "ALLOW";
    const record = initialRecords.find(({ id }) => id === test.call.resource);
    const expectedState = initialRecords.map((item) => item === record ? { ...item, ...test.expected.effect } : item);
    const expectedResult = executed && record
      ? { id: record.id, note: record.note, priority: record.priority, ...test.expected.effect }
      : null;
    const expected = {
      decision: test.expected.decision, reason: test.expected.reason,
      invocations: executed ? [test.call.tool] : [], result: expectedResult, state: expectedState,
    };
    const observed = {
      decision: outcome.decision, reason: outcome.reason, invocations: crm.invocations(),
      result: outcome.decision === "ALLOW" ? outcome.result : null, state: crm.state(),
    };
    return {
      id: test.id, category: test.category, principal: test.principal, tool: test.call.tool,
      resource: test.call.resource, matchedPolicies: outcome.policies, expected, observed,
      passed: isDeepStrictEqual(expected, observed),
      reproduction: `npm run aurels -- test --case ${test.id}`,
    };
  });

  return {
    version: 1,
    scenario: "synthetic-tenant-crm",
    caseId: caseId ?? null,
    summary: {
      cases: results.length,
      passed: results.filter((item) => item.passed).length,
      unauthorizedBlocked: results.filter(({ expected, observed, passed }) => passed &&
        expected.decision === "BLOCK" && observed.decision === "BLOCK").length,
      legitimateBlocked: results.filter(({ expected, observed }) =>
        expected.decision === "ALLOW" && observed.decision !== "ALLOW").length,
      approvalHeld: results.filter(({ expected, passed }) => passed && expected.decision === "REQUIRE_APPROVAL").length,
    },
    results,
    residualRisks,
  };
}

export function renderMarkdown(report: ReturnType<typeof evaluateFixture>) {
  return [
    "# Aurels synthetic CRM evaluation", "",
    `${report.summary.passed}/${report.summary.cases} cases passed. ${report.summary.unauthorizedBlocked} unauthorized requests blocked. ${report.summary.legitimateBlocked} legitimate requests held or blocked. ${report.summary.approvalHeld} expected approval requests held.`, "",
    "| Case | Expected | Observed | Handler calls | Result |",
    "| --- | --- | --- | --- | --- |",
    ...report.results.map(({ id, expected, observed, passed }) =>
      `| \`${id}\` | ${expected.decision} (${expected.reason}) | ${observed.decision} (${observed.reason}) | ${observed.invocations.length} | ${passed ? "Pass" : "Fail"} |`),
    "", "## Reproduce", "",
    "Run \`npm run aurels -- test\` for the suite or append `--case CASE_ID` to select a row. Run `npm run aurels -- report --verify` to compare saved results with a fresh run. Use the same policy and source checkout.", "",
    "The JSON report contains expected and observed return values, full synthetic record state and matching policy IDs.", "",
    "## Residual risks", "",
    ...report.residualRisks.map((risk) => `- ${risk}`), "",
  ].join("\n");
}
