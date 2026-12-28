import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Aurels, createGuardedExecutor } from "../../packages/sdk/src/index";
import { home, localSupabase, readInstallation, readiness } from "../../scripts/lib/community-local.mjs";

const installation = readInstallation();
const local = localSupabase(installation);
type Json = Record<string, unknown>;

async function request(base: string, path: string, options: {
  headers?: Record<string, string>; data?: Json; statuses?: number[];
} = {}) {
  const response = await fetch(base + path, {
    method: options.data ? "POST" : "GET",
    headers: { ...options.headers, ...(options.data ? { "Content-Type": "application/json" } : {}) },
    body: options.data ? JSON.stringify(options.data) : undefined,
    signal: AbortSignal.timeout(10_000), redirect: "error",
  });
  assert((options.statuses ?? [200]).includes(response.status), `${path}: unexpected HTTP ${response.status}`);
  return { response, body: await response.json() };
}

async function createWorkspaceSession() {
  // This bootstrap helper is scoped to the locally owned Auth fixture.
  await request(local.url, "/auth/v1/admin/users", {
    headers: { apikey: local.serviceRole, Authorization: `Bearer ${local.serviceRole}` },
    data: { email: installation.ownerEmail, password: installation.ownerPassword, email_confirm: true },
    statuses: [200, 201, 422],
  });
  const { body: signIn } = await request(local.url, "/auth/v1/token?grant_type=password", {
    headers: { apikey: local.anon }, data: { email: installation.ownerEmail, password: installation.ownerPassword },
  });
  const bearer = { Authorization: `Bearer ${signIn.access_token}` };
  await request(installation.app, "/api/auth/workspace/provision", {
    headers: bearer, data: { workspace_name: "Community protected notes" }, statuses: [201, 409],
  });
  const { response, body } = await request(installation.app, "/api/auth/supabase/session", { headers: bearer, data: {} });
  const cookie = response.headers.get("set-cookie")?.split(";", 1)[0];
  assert(cookie && typeof body.csrf_token === "string", "Expected a verified workspace session");
  return { Cookie: cookie, "x-aurel-csrf": body.csrf_token };
}

const checked = await readiness(installation);
assert(checked.response.ok, "The local control plane is not ready.");
const admin = await createWorkspaceSession();
const suffix = randomUUID().slice(0, 8);
const agent = { id: `local-notes-${suffix}` };
const { body: credential } = await request(installation.app, "/api/v1/workspace/api-keys", {
  headers: admin, data: { name: agent.id, role: "operator" }, statuses: [201],
});
await request(installation.app, "/api/v1/agents", {
  headers: { ...admin, "If-None-Match": "*" },
  data: { ...agent, name: "Protected notes agent", environment: "development", api_key_id: credential.api_key.id },
  statuses: [201],
});

const action = { provider: "local", operation: "notes.append", category: "write" };
const match = { ...action, agent_id: agent.id };
for (const policy of [
  { id: `notes-allow-${suffix}`, name: "Allow notes for the registered example", decision: "ALLOW", conditions: [] },
  { id: `notes-block-${suffix}`, name: "Block export-labelled notes", decision: "BLOCK",
    conditions: [{ field: "action.parameters.destination", operator: "eq", value: "external" }] },
]) {
  const { body: staged } = await request(installation.app, "/api/v1/policies/stages", {
    headers: admin,
    data: { ...policy, match, enabled: true, version: 1, severity: "medium", condition_logic: "AND" },
    statuses: [201],
  });
  await request(installation.app, `/api/v1/policies/stages/${staged.stage.id}/activate`, { headers: admin, data: {} });
}

const notesDir = join(home, "demo");
await mkdir(notesDir, { recursive: true, mode: 0o700 });
const notesFile = join(notesDir, `notes-${suffix}.txt`);
const client = new Aurels({ apiKey: credential.raw_key, baseUrl: installation.app });
const runTool = createGuardedExecutor(client, agent, {
  append: { ...action, perform: parameters => appendFile(notesFile, String(parameters.text) + "\n", { mode: 0o600 }) },
});
await runTool("append", { destination: "local", text: "This note passed policy and consumed a permit." });
await assert.rejects(runTool("append", { destination: "external", text: "This note must never be written." }), /Blocked by Aurels/);
assert.equal(await readFile(notesFile, "utf8"), "This note passed policy and consumed a permit.\n");

const prefix = "/api/v1/audit";
const { body: audit } = await request(installation.app, `${prefix}?agent_id=${agent.id}&kind=decision`, { headers: admin });
const decisions = audit.events.map((event: { result: { decision: string } }) => event.result.decision);
assert.deepEqual(decisions, ["BLOCK", "ALLOW"]);
const { body: verification } = await request(installation.app, `${prefix}/verify`, { headers: admin, data: {} });
assert.equal(verification.valid, true);

console.log("ALLOW  · permit claimed before the real file write");
console.log("BLOCK  · external destination rejected; no second write");
console.log(`Audit  · ${verification.verified_events} workspace events verified · ${installation.app}/dashboard/decisions?agent_id=${agent.id}`);
console.log(`Local output: ${notesFile}`);
console.log(`Dashboard: sign in as ${installation.ownerEmail} using the local mail inbox at http://127.0.0.1:${installation.ports.inbox}.`);

if (process.argv.includes("--python")) {
  const result = spawnSync(process.env.AURELS_EXAMPLE_PYTHON ?? "python", ["examples/community/protected_notes.py"], {
    stdio: "inherit", windowsHide: true,
    env: {
      ...process.env, AURELS_API_KEY: credential.raw_key, AURELS_API_URL: installation.app,
      AURELS_AGENT_ID: agent.id, AURELS_EXAMPLE_OUTPUT: join(notesDir, `python-${suffix}.txt`),
    },
  });
  assert.equal(result.status, 0, "Install the Python SDK into the selected interpreter before running --python.");
}
