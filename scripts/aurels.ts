import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { evaluateFixture, renderMarkdown } from "../examples/tenant-crm/evaluate";

const usage = "Usage: npm run aurels -- <init|test|report> [--dir PATH] [--case ID for test] [--verify for report]";

function run() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" }, dir: { type: "string", default: ".aurels" }, case: { type: "string" }, verify: { type: "boolean" } },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const [command] = positionals;
  if (positionals.length !== 1 || !["init", "test", "report"].includes(command)
    || (values.case !== undefined && command !== "test") || (values.verify && command !== "report")) {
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
    const { caseId } = JSON.parse(evidence) as { caseId?: unknown };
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
  run();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Aurels command failed");
  process.exitCode = 1;
}
