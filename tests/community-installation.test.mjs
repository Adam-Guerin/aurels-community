import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const launcher = `
  import { readInstallation, syncMigrations } from "./scripts/lib/community-local.mjs";
  const installation = readInstallation(true);
  if (process.argv[1] === "migrate") syncMigrations(installation);
  console.log(JSON.stringify(installation.ports));
`;

test("a local installation keeps its offset without changing other Community installations", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "aurels-community-ports-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));

  function run(offset, command) {
    const env = { ...process.env, AURELS_COMMUNITY_DIR: directory };
    if (offset !== undefined) env.AURELS_COMMUNITY_PORT_OFFSET = String(offset);
    else delete env.AURELS_COMMUNITY_PORT_OFFSET;
    return spawnSync(process.execPath, ["--input-type=module", "-e", launcher, command ?? "status"],
      { env, encoding: "utf8" });
  }

  assert.equal(run(-1).status, 1);
  assert.equal(run(10613).status, 1);
  const first = run(400, "migrate");
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(JSON.parse(first.stdout), { app: 55300, shadow: 55320, gateway: 55321, database: 55322, inbox: 55323 });
  const config = readFileSync(join(directory, "supabase", "config.toml"), "utf8");
  assert.match(config, /site_url = "http:\/\/localhost:55300"/);
  assert.match(config, /port = 55321/);
  assert.match(config, /port = 55323/);
  assert.equal(run(undefined).stdout, first.stdout);
  assert.match(run(0).stderr, /Choose a new AURELS_COMMUNITY_DIR/);

  const state = join(directory, "installation.json");
  const previous = JSON.parse(readFileSync(state, "utf8"));
  delete previous.portOffset;
  writeFileSync(state, JSON.stringify(previous));
  assert.equal(JSON.parse(run(undefined).stdout).app, 54900);
});
