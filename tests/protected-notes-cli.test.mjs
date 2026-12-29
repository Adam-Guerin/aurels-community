import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("live Action Checks fail closed and save evidence when Community is unavailable", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "aurels-notes-cli-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const evidence = join(directory, "evidence");
  const run = (...args) => spawnSync(process.execPath, [
    "--experimental-transform-types",
    "--disable-warning=ExperimentalWarning",
    "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
    "--import", "./scripts/lib/register-test-typescript.mjs",
    "scripts/aurels.ts", "--dir", evidence, ...args,
  ], {
    env: { ...process.env, AURELS_COMMUNITY_DIR: join(directory, "missing-installation") },
    encoding: "utf8",
  });

  const result = run("test", "--scenario", "protected-notes");
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /Run npm run community:up first/);

  const report = JSON.parse(readFileSync(join(evidence, "report.json"), "utf8"));
  assert.equal(report.scenario, "protected-notes");
  assert.equal(report.passed, false);
  assert.equal(report.audit.valid, false);
  assert.deepEqual(report.runs.map(({ sdk, cases }) => [sdk, cases.map(item => item.observed.decision)]),
    [["typescript", [null, null]], ["python", [null, null]]]);
  const rendered = run("report");
  assert.equal(rendered.status, 0, rendered.stderr);
  assert.match(rendered.stdout, /One or more checks failed/);
  assert.match(run("report", "--verify").stderr, /Repeat the live check/);
});
