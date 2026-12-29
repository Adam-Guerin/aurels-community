import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { evaluateFixture, renderMarkdown } from "../examples/tenant-crm/evaluate";

const usage = "Usage: npm run aurels -- <init|test|report> [--dir PATH] [--case ID for CRM test | --scenario protected-notes for test] [--verify for CRM report]";

async function run() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" }, dir: { type: "string", default: ".aurels" }, case: { type: "string" }, scenario: { type: "string" }, verify: { type: "boolean" } },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const [command] = positionals;
  if (positionals.length !== 1 || !["init", "test", "report"].includes(command)
    || (values.case !== undefined && command !== "test")
    || (values.scenario !== undefined && (values.scenario !== "protected-notes" || command !== "test" || values.case !== undefined))
    || (values.verify && command !== "report")) {
    throw new Error(usage);
  }

  const directory = resolve(values.dir);
  const policyPath = join(directory, "policy.json");
  const evidencePath = join(directory, "report.json");
  const markdownPath = join(directory, "report.md");
  const loadPolicy = (): unknown => JSON.parse(readFileSync(policyPath, "utf8"));

  if (command === "init") {
    mkdirSync(directory, { recursive: true });
    const policy = readFileSync(new URL("../examples/tenant-crm/policy.json", import.meta.url));
    writeFileSync(policyPath, policy, { flag: "wx" });
    console.log(`Created ${policyPath}`);
    return;
  }

  if (command === "test" && values.scenario === "protected-notes") {
    const { runProtectedNotes, renderProtectedNotes } = await import("../examples/community/protected-notes");
    mkdirSync(directory, { recursive: true });
    const report = await runProtectedNotes(["typescript", "python"]);
    writeFileSync(evidencePath, JSON.stringify(report, null, 2) + "\n");
    writeFileSync(markdownPath, renderProtectedNotes(report));
    console.log(`Protected Notes evidence saved in ${directory}`);
    if (!report.passed) process.exitCode = 1;
    return;
  }

  if (command === "test") {
    const report = evaluateFixture(loadPolicy(), values.case);
    writeFileSync(evidencePath, JSON.stringify(report, null, 2) + "\n");
    writeFileSync(markdownPath, renderMarkdown(report));
    console.log(`${report.summary.passed}/${report.summary.cases} cases passed. Evidence saved in ${directory}`);
    if (report.summary.passed !== report.summary.cases) process.exitCode = 1;
    return;
  }

  const markdown = readFileSync(markdownPath, "utf8");
  if (values.verify) {
    const evidence = readFileSync(evidencePath, "utf8");
    const { caseId, scenario } = JSON.parse(evidence) as { caseId?: unknown; scenario?: unknown };
    if (scenario === "protected-notes") {
      throw new Error("Repeat the live check with test --scenario protected-notes to verify new decisions and file effects.");
    }
    if (caseId !== null && typeof caseId !== "string") throw new Error("Invalid report case ID");
    const fresh = evaluateFixture(loadPolicy(), caseId ?? undefined);
    if (evidence !== JSON.stringify(fresh, null, 2) + "\n" || markdown !== renderMarkdown(fresh)) {
      throw new Error("Saved evidence differs from a fresh run");
    }
    console.log(`Verified JSON and Markdown against ${fresh.summary.cases} freshly executed cases.`);
    if (fresh.summary.passed !== fresh.summary.cases) process.exitCode = 1;
    return;
  }

  process.stdout.write(markdown);
}

try {
  await run();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Aurels command failed");
  process.exitCode = 1;
}
