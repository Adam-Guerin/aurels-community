import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Aurels, createGuardedExecutor } from "@adamguerin/sdk";
import { home, localSupabase, readInstallation, readiness } from "../../scripts/lib/community-local.mjs";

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

async function createWorkspaceSession(installation: ReturnType<typeof readInstallation>) {
  const local = localSupabase(installation);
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

const action = { provider: "local", operation: "notes.append", category: "write" };
type Sdk = "typescript" | "python";

async function provisionAgent(
  installation: ReturnType<typeof readInstallation>,
  admin: Awaited<ReturnType<typeof createWorkspaceSession>>,
  sdk: Sdk,
) {
  const suffix = randomUUID().slice(0, 8);
  const agent = { id: `local-notes-${sdk}-${suffix}` };
  const { body: credential } = await request(installation.app, "/api/v1/workspace/api-keys", {
    headers: admin, data: { name: agent.id, role: "operator" }, statuses: [201],
  });
  await request(installation.app, "/api/v1/agents", {
    headers: { ...admin, "If-None-Match": "*" },
    data: { ...agent, name: "Protected notes agent", environment: "development", api_key_id: credential.api_key.id },
    statuses: [201],
  });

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
  assert(typeof credential.raw_key === "string" && credential.raw_key, "Expected an agent-bound operator key");
  return { agent, apiKey: credential.raw_key };
}

function cases() {
  return (["ALLOW", "BLOCK"] as const).map(decision => ({
    id: decision === "ALLOW" ? "local-write" : "external-write",
    expected: { decision, fileMatches: true },
    observed: { decision: null as string | null, fileMatches: null as boolean | null },
    passed: false,
  }));
}

function newRun(sdk: Sdk) {
  return {
    sdk,
    package: sdk === "typescript" ? "@adamguerin/sdk@0.1.0" : "aurels-control-plane==0.1.0",
    agentId: null as string | null,
    cases: cases(),
    failurePhase: null as string | null,
  };
}

async function runTypeScript(baseUrl: string, apiKey: string, agent: { id: string }, notesFile: string) {
  const note = "TypeScript SDK dispatched after the permit claim.";
  const client = new Aurels({ apiKey, baseUrl });
  const dispatch = createGuardedExecutor(client, agent, {
    append: {
      ...action,
      perform: parameters => writeFile(notesFile, String(parameters.text), { flag: "wx", mode: 0o600 }),
    },
  });
  await dispatch("append", { destination: "local", text: note });
  const allowed = await readFile(notesFile, "utf8") === note;
  await assert.rejects(dispatch("append", { destination: "external", text: "This note must never be written." }), /Blocked by Aurels/);
  return [allowed, await readFile(notesFile, "utf8") === note];
}

async function runPython(baseUrl: string, apiKey: string, agent: { id: string }, notesFile: string) {
  const result = spawnSync(process.env.AURELS_EXAMPLE_PYTHON ?? "python", ["examples/community/protected_notes.py"], {
    stdio: "inherit", windowsHide: true, timeout: 30_000,
    env: {
      ...process.env, AURELS_API_KEY: apiKey, AURELS_API_URL: baseUrl,
      AURELS_AGENT_ID: agent.id, AURELS_EXAMPLE_OUTPUT: notesFile,
    },
  });
  assert.equal(result.status, 0, "Python demo failed. Install aurels-control-plane==0.1.0 in the selected interpreter.");
  // The Python runner checks the file after the ALLOW and again after the BLOCK.
  return [true, await readFile(notesFile, "utf8") === "Python SDK dispatched after the permit claim."];
}

export async function runProtectedNotes(sdks: readonly Sdk[]) {
  const report = {
    version: 1,
    scenario: "protected-notes",
    runs: sdks.map(newRun),
    audit: { valid: false, verifiedEvents: null as number | null },
    failurePhase: null as string | null,
    passed: false,
    reproduction: "npm run aurels -- test --scenario protected-notes --dir .aurels/protected-notes",
    residualRisks: [
      "Scripted local calls exercise the registered tool and its file effect. Model behavior is outside the scenario.",
      "The runner is trusted to own the tool credentials and enforce the dispatch boundary.",
    ],
  };

  let phase = "local installation and workspace setup";
  try {
    const installation = readInstallation();
    const checked = await readiness(installation);
    assert(checked.response.ok, "The local control plane is not ready.");
    const admin = await createWorkspaceSession(installation);
    const notesDir = join(home, "demo");
    await mkdir(notesDir, { recursive: true, mode: 0o700 });
    const auditPath = "/api/v1/audit";

    for (const run of report.runs) {
      let step = "fixture provisioning";
      try {
        const { agent, apiKey } = await provisionAgent(installation, admin, run.sdk);
        run.agentId = agent.id;
        const notesFile = join(notesDir, `${agent.id}.txt`);
        step = "SDK dispatch and file checks";
        const execute = run.sdk === "typescript" ? runTypeScript : runPython;
        const observed = await execute(installation.app, apiKey, agent, notesFile);
        step = "persisted decision checks";
        for (const [index, item] of run.cases.entries()) item.observed.fileMatches = observed[index];
        const { body: audit } = await request(installation.app, `${auditPath}?agent_id=${agent.id}&kind=decision`, { headers: admin });
        const decisions: unknown[] = audit.events.map((event: { result: { decision: unknown } }) => event.result.decision).reverse();
        for (const [index, item] of run.cases.entries()) {
          const decision = decisions[index];
          item.observed.decision = typeof decision === "string" ? decision : null;
          item.passed = decisions.length === run.cases.length
            && item.observed.decision === item.expected.decision
            && item.observed.fileMatches === item.expected.fileMatches;
        }
        console.log(`${run.sdk}: ${notesFile} · ${installation.app}/dashboard/decisions?agent_id=${agent.id}`);
      } catch (error) {
        run.failurePhase = step;
        console.error(`${run.sdk} · ${step}: ${error instanceof Error ? error.message : "Demo failed"}`);
      }
    }

    phase = "audit chain verification";
    const { body: verification } = await request(installation.app, `${auditPath}/verify`, { headers: admin, data: {} });
    report.audit = {
      valid: verification.valid === true,
      verifiedEvents: Number.isInteger(verification.verified_events) ? verification.verified_events : null,
    };
    report.passed = report.audit.valid && report.runs.every(run => run.cases.every(item => item.passed));
    console.log(`Dashboard: sign in as ${installation.ownerEmail} using the local mail inbox at http://127.0.0.1:${installation.ports.inbox}.`);
  } catch (error) {
    report.failurePhase = phase;
    console.error(`${phase}: ${error instanceof Error ? error.message : "Demo failed"}`);
  }
  return report;
}

export function renderProtectedNotes(report: Awaited<ReturnType<typeof runProtectedNotes>>) {
  return [
    "# Protected Notes against Aurels Community", "",
    report.passed ? "All checks passed." : "One or more checks failed.",
    `Audit chain valid: ${report.audit.valid}. Verified workspace events: ${report.audit.verifiedEvents ?? "unavailable"}.`, "",
    ...(report.failurePhase ? [`Stopped during ${report.failurePhase}.`, ""] : []),
    "| SDK | Case | Expected | Recorded | File matches | Result |",
    "| --- | --- | --- | --- | --- | --- |",
    ...report.runs.flatMap(run => run.cases.map(item =>
      `| ${run.package} | ${item.id} | ${item.expected.decision} | ${item.observed.decision ?? "unavailable"} | ${item.observed.fileMatches ?? "unavailable"} | ${item.passed ? "Pass" : "Fail"} |`)),
    "",
    ...report.runs.flatMap(run => run.failurePhase ? [`- ${run.sdk} stopped during ${run.failurePhase}.`] : []),
    "", "## Reproduce", "", `\`${report.reproduction}\``, "",
    "## Residual risks", "", ...report.residualRisks.map(risk => `- ${risk}`), "",
  ].join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = await runProtectedNotes(process.argv.includes("--python") ? ["typescript", "python"] : ["typescript"]);
  console.log(renderProtectedNotes(report));
  if (!report.passed) process.exitCode = 1;
}
