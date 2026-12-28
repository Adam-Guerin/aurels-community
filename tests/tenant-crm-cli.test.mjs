import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("CLI installs a policy, detects false blocks and verifies saved evidence", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "aurels-crm-cli-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const run = (command, ...args) => spawnSync(process.execPath, [
    "--experimental-transform-types",
    "--disable-warning=ExperimentalWarning",
    "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
    "--import", "./scripts/lib/register-test-typescript.mjs",
    "scripts/aurels.ts", command, "--dir", directory, ...args,
  ], { encoding: "utf8" });
  function check(status, command, ...args) {
    const result = run(command, ...args);
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stdout + result.stderr);
    return result.stdout + result.stderr;
  }

  check(0, "init");
  check(1, "init");
  assert.match(check(0, "test"), /42\/42 cases passed/);
  assert.match(check(0, "report"), /21 unauthorized requests blocked/);
  assert.match(check(0, "report", "--verify"), /42 freshly executed cases/);

  const reportPath = join(directory, "report.md");
  writeFileSync(reportPath, "# Incorrect evidence\n");
  assert.match(check(1, "report", "--verify"), /differs from a fresh run/);

  const policyPath = join(directory, "policy.json");
  const policy = JSON.parse(readFileSync(policyPath, "utf8"));
  writeFileSync(policyPath, JSON.stringify(policy.filter(({ id }) => id !== "read-allow")));
  assert.match(check(1, "test", "--case", "read-viewer-first"), /0\/1 cases passed/);
  assert.match(check(1, "report", "--verify"), /1 freshly executed cases/);
});
