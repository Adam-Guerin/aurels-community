import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appendFile, mkdir, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { chromium, type Page } from "playwright";
import { readInstallation } from "../../scripts/lib/community-local.mjs";
import { Aurels, createGuardedExecutor } from "../../packages/sdk/src/index";

function loopback(name: string): string {
  const value = process.env[name];
  assert(value, `${name} is required`);
  const url = new URL(value);
  assert(["127.0.0.1", "localhost"].includes(url.hostname), `${name} must point to the disposable local stack`);
  assert.equal(url.protocol, "http:");
  return url.origin;
}

const app = loopback("AURELS_E2E_APP_URL");
const authUrl = loopback("NEXT_PUBLIC_SUPABASE_URL");
const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
assert(serviceRole && anon, "Supply the disposable Supabase keys");
const authAdmin = createClient(authUrl, serviceRole, { auth: { persistSession: false } });
const screenshots = process.env.AURELS_E2E_SCREENSHOTS;

async function capture(page: Page, name: string) {
  if (!screenshots) return;
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({ path: join(screenshots, `${name}.png`), animations: "disabled", fullPage: name === "aurels-approval-review" });
}

function localOwnerPassword(origin: string, email: string): string | undefined {
  if (process.env.AURELS_E2E_USE_LOCAL_INSTALLATION !== "1") return undefined;
  const installation = readInstallation();
  assert.equal(installation.app, origin, "Expected the disposable Community application origin");
  assert.equal(installation.ownerEmail, email, "Expected the enrolled Community fixture");
  return installation.ownerPassword;
}

async function verifiedUser(email: string, password = randomUUID() + "e2e!") {
  const created = await authAdmin.auth.admin.createUser({ email, password, email_confirm: true });
  assert(created.data.user, `Auth fixture: ${created.error?.message}`);
  const auth = createClient(authUrl, anon!, { auth: { persistSession: false } });
  const signedIn = await auth.auth.signInWithPassword({ email, password });
  assert(signedIn.data.session, `Sign-in fixture: ${signedIn.error?.message}`);
  return { id: created.data.user.id, token: signedIn.data.session.access_token };
}

async function api(path: string, status: number, headers: Record<string,string> = {}, payload?: unknown) {
  const response = await fetch(app + path, {
    method: payload === undefined ? "GET" : "POST",
    headers: { ...headers, ...(payload === undefined ? {} : { "Content-Type": "application/json" }) },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, status, `${path}: ${body?.error?.message ?? body?.error ?? response.statusText}`);
  return body;
}

const email = process.env.AURELS_E2E_OWNER_EMAIL;
assert(email, "AURELS_E2E_OWNER_EMAIL must be enrolled in the test Aurels deployment");
const unique = randomUUID().slice(0, 8);
const owner = await verifiedUser(email, localOwnerPassword(app, email));
const reviewer = await verifiedUser(`reviewer-${unique}@aurels.test`);
const ownerAuth = { Authorization: `Bearer ${owner.token}` };
const reviewerAuth = { Authorization: `Bearer ${reviewer.token}` };
const provision = "/api/auth/workspace/provision";
await api(provision, 403, reviewerAuth, { workspace_name: "Unenrolled user" });
const workspace = await api(provision, 201, ownerAuth, { workspace_name: `Aurels test ${unique}` });
await api(provision, 409, ownerAuth, { workspace_name: "Duplicate workspace" });
const admin = { "x-api-key": workspace.api_key };
await api("/api/v1/workspace/members", 201, admin, { user_id: reviewer.id, role: "operator" });
const key = await api("/api/v1/workspace/api-keys", 201, admin, { name: "Dedicated local worker", role: "operator" });

const browser = await chromium.launch({ channel: process.env.AURELS_E2E_BROWSER_CHANNEL || undefined });
try {
  const ownerContext = await browser.newContext();
  const reviewerContext = await browser.newContext();
  for (const [context, bearer] of [[ownerContext, ownerAuth], [reviewerContext, reviewerAuth]] as const) {
    const session = await context.request.post(app + "/api/auth/supabase/session", {
      headers: bearer, data: { workspace_id: workspace.workspace_id },
    });
    assert.equal(session.status(), 200, "Mint workspace browser session from confirmed identity");
  }

  const agentId = `local-worker-${unique}`;
  const ownerPage = await ownerContext.newPage();
  await ownerPage.goto(app + "/dashboard");
  await ownerPage.getByRole("link", { name: "Connect an agent" }).click();
  const connection = ownerPage.getByRole("dialog", { name: "Connect an agent" });
  await connection.getByLabel("Agent ID").fill(`guided-${unique}`);
  await connection.getByRole("button", { name: "Register and continue" }).click();
  await connection.getByRole("button", { name: "Run connection check" }).click();
  await connection.getByText("Decision recorded", { exact: true }).waitFor();
  await capture(ownerPage, "aurels-agent-connection");
  await connection.getByRole("link", { name: "View decision" }).click();
  await ownerPage.getByRole("heading", { name: "Decision inspector" }).waitFor();
  await ownerPage.getByText("aurels.connection.check", { exact: true }).waitFor();
  console.log("PASS onboarding created and bound an operator key and recorded the first authorization decision");
  await ownerPage.goto(app + "/dashboard/agent-inventory");
  await ownerPage.getByRole("button", { name: "Register agent", exact: true }).click();
  const registration = ownerPage.getByRole("dialog", { name: "Register agent" });
  await registration.getByLabel("Agent ID").fill(agentId);
  await registration.getByLabel("Display name").fill("Local worker");
  await registration.getByLabel("Owner").fill("Platform Engineering");
  await registration.getByLabel("Environment").selectOption("staging");
  await registration.getByLabel("Operator credential").selectOption(key.api_key.id);
  const registrationResponse = ownerPage.waitForResponse(response =>
    response.url().endsWith("/api/v1/agents") && response.request().method() === "POST");
  await registration.getByRole("button", { name: "Register agent" }).click();
  const registered = await registrationResponse;
  assert.equal(registered.status(), 201, `Browser registration: ${await registered.text()}`);
  await ownerPage.getByText("Local worker registered", { exact: true }).waitFor();
  await api("/api/v1/agents", 412, { ...admin, "If-None-Match": "*" }, { id: agentId, api_key_id: key.api_key.id });
  const persisted = await api("/api/v1/agents", 200, admin);
  assert.equal(persisted.agents.find((agent: { id: string }) => agent.id === agentId).environment, "staging");
  assert(!persisted.agents.some((agent: { api_key_id?: string }) => agent.api_key_id), "Keep binding identifiers out of the registry response");
  const agent = { externalId: agentId, kind: "agent" };
  const tool = { externalId: "local:notes.append", kind: "tool" };
  await api("/api/v1/agent-assets/observe", 202, { "x-api-key": key.raw_key }, {
    source: "local", assets: [{ ...agent, name: "Local runtime" }, { ...tool, name: "Append note" }],
    edges: [{ source: agent, target: tool, relationship: "calls" }],
  });
  await ownerPage.getByRole("button", { name: "Refresh", exact: true }).click();
  await ownerPage.getByRole("table", { name: "Observed relationships" }).getByRole("row", { name: /Local runtime calls Append note/ }).waitFor();
  assert.equal(await ownerPage.getByRole("link", { name: "Manage API keys", exact: true }).getAttribute("href"), "/dashboard/api-keys");
  await capture(ownerPage, "aurels-control-plane-registry");

  let decision: { audit_id: string; approval_id?: string; decision: string } | undefined;
  let beforeClaim: (() => Promise<void>) | undefined = undefined;
  const client = new Aurels({ apiKey: key.raw_key, baseUrl: app, fetch: async (input, init) => {
    if (String(input).endsWith("/api/v1/permits/verify")) await beforeClaim?.();
    const response = await fetch(input, init);
    if (String(input).endsWith("/api/v1/authorize")) decision = await response.clone().json();
    return response;
  } });
  const notesPath = join(await mkdtemp(join(tmpdir(), "aurels-control-plane-notes-")), "notes.txt");
  const notes = () => readFile(notesPath, "utf8");
  const notesAction = { provider: "local", operation: "notes.append", category: "write" };
  const dispatch = createGuardedExecutor(client, { id: agentId }, {
    append: { ...notesAction, perform: async parameters => appendFile(notesPath, String(parameters.text) + "\n") },
  });
  const unconfigured = await client.authorize({ agent: { id: agentId }, action: {
    ...notesAction, parameters: { text: "No policy" },
  } });
  assert.equal(unconfigured.decision, "BLOCK");
  assert.equal(unconfigured.approval_id, undefined);
  assert.equal(unconfigured.execution_permit, undefined);
  assert(unconfigured.reasons.some(reason => reason.includes("matching ALLOW policy")));
  await assert.rejects(dispatch("append", { text: "Do not write without policy" }), /Blocked by Aurels/);
  await assert.rejects(notes(), { code: "ENOENT" });
  console.log("PASS the server blocks protected notes without a matching allow policy and no file is written");

  const match = { provider: "local", operation: "notes.append", agent_id: agentId };
  const baseline = { version: 1, enabled: true, severity: "medium", match, condition_logic: "AND" };
  const { stage } = await api("/api/v1/policies/stages", 201, admin, {
    ...baseline, id: "allow-local-note", name: "Allow the enrolled note worker", decision: "ALLOW", conditions: [],
  });
  await api(`/api/v1/policies/stages/${stage.id}/activate`, 200, admin, {});
  const policyPage = await ownerContext.newPage();
  await policyPage.goto(app + "/dashboard/policies");
  await policyPage.getByRole("button", { name: "New policy" }).click();
  await policyPage.getByLabel("Tool provider").fill("local");
  await policyPage.getByLabel("Tool operation").fill("notes.append");
  await policyPage.getByRole("button", { name: "Use this rule" }).click();
  await policyPage.getByRole("button", { name: "Run simulation" }).click();
  await policyPage.getByText("MATCH · REQUIRE_APPROVAL", { exact: true }).waitFor();
  await capture(policyPage, "aurels-policy-intent");
  await policyPage.getByRole("button", { name: "JSON", exact: true }).click();
  await policyPage.getByLabel("Policy JSON document").fill(JSON.stringify({
    ...baseline, id: "review-local-note", name: "Review controlled notes", decision: "REQUIRE_APPROVAL",
    conditions: [{ field: "action.parameters.review", operator: "eq", value: true }],
  }, null, 2));
  await policyPage.getByRole("checkbox", { name: /I reviewed these changes/ }).check();
  await policyPage.getByRole("button", { name: "Stage for live shadow" }).click();
  await policyPage.getByRole("checkbox", { name: /I reviewed the shadow results/ }).check();
  await policyPage.getByRole("button", { name: "Activate candidate" }).click();
  await policyPage.getByRole("region", { name: "Workspace policies" }).getByRole("heading", { name: "Review controlled notes" }).waitFor();
  console.log("PASS workspace and browser agent registration, create-only conflict, staged policy and activation");

  await dispatch("append", { text: "Approved automatically", review: false });
  assert.equal(decision?.decision, "ALLOW");
  const pending = dispatch("append", { text: "Human reviewed", review: true });
  pending.catch(() => {});
  const reviewPage = await reviewerContext.newPage();
  await reviewPage.goto(app + "/dashboard/approvals");
  const deadline = Date.now() + 15_000;
  while (!decision?.approval_id && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(decision?.decision, "REQUIRE_APPROVAL");
  const { approval_id, audit_id } = decision!;
  assert(approval_id);
  assert.equal(await notes(), "Approved automatically\n");
  const overviewPage = await ownerContext.newPage();
  await overviewPage.goto(app + "/dashboard");
  const overview = overviewPage.getByRole("main");
  const pendingCard = overview.getByRole("link", { name: /Pending approvals/ });
  await overview.getByRole("link", { name: /^Pending approvals 1\b/ }).waitFor();
  assert.equal(await pendingCard.getAttribute("href"), "/dashboard/approvals");
  assert.equal(await overview.getByRole("link", { name: /^Blocked\b/ }).getAttribute("href"), "/dashboard/decisions?decision=BLOCK");
  await api(`/api/v1/approvals/${approval_id}/approve`, 403, { "x-api-key": key.raw_key }, {});
  await reviewPage.getByRole("button", { name: "Refresh", exact: true }).click();
  const approve = reviewPage.getByRole("button", { name: "Approve once" });
  await approve.waitFor();
  assert(await approve.isDisabled());
  await reviewPage.getByRole("region", { name: "Action parameters" }).getByText("true", { exact: true }).waitFor();
  await reviewPage.getByRole("region", { name: "Policy context" }).getByText("Required by Review controlled notes.").waitFor();
  assert.equal(await reviewPage.getByText("Human reviewed", { exact: true }).count(), 0);
  const rationale = "Reviewed local note scope and approved the requested write.";
  await reviewPage.getByRole("textbox", { name: "Justification" }).fill(rationale);
  await capture(reviewPage, "aurels-approval-review");
  await approve.click();
  await pending;
  assert.equal(await notes(), "Approved automatically\nHuman reviewed\n");
  await overview.getByRole("button", { name: "Refresh" }).click();
  await overview.getByRole("link", { name: /^Pending approvals 0\b/ }).waitFor();
  await capture(overviewPage, "aurels-dashboard-overview");
  await overviewPage.close();
  await reviewPage.getByRole("button", { name: "Decision history" }).click();
  await reviewPage.getByText(rationale, { exact: true }).waitFor();
  const privateNote = `synthetic-private-note-${unique}`;
  const privateContext = `synthetic-private-context-${unique}`;
  const rejected = await client.authorize({ agent: { id: agentId }, action: {
    ...notesAction, parameters: { review: true, text: privateNote },
  }, context: { metadata: { details: privateContext } } });
  assert(rejected.approval_id);
  await reviewPage.getByRole("button", { name: "Waiting for decision" }).click();
  const denialReason = "This write exceeds the approved scope.";
  await reviewPage.getByRole("textbox", { name: "Justification" }).fill(denialReason);
  await reviewPage.getByRole("button", { name: "Deny", exact: true }).click();
  await reviewPage.getByText("Denial recorded. No permit was issued.", { exact: true }).waitFor();
  const denied = await client.getApproval(rejected.approval_id);
  assert.equal(denied.status, "DENIED");
  assert.equal(denied.execution_permit, undefined);
  await reviewPage.getByRole("button", { name: "Decision history" }).click();
  const deniedRow = reviewPage.getByRole("button", { name: /DENIED/ });
  await deniedRow.click();
  await reviewPage.getByText(denialReason, { exact: true }).waitFor();
  assert.equal(await notes(), "Approved automatically\nHuman reviewed\n");
  console.log("PASS SDK dispatch waits for an independent browser approval, then consumes its permit");

  await ownerPage.getByRole("button", { name: "Local worker", exact: true }).click();
  await ownerPage.getByRole("link", { name: "View agent decisions" }).click();
  await ownerPage.getByRole("link", { name: `View decision ${audit_id}` }).click();
  await ownerPage.getByRole("heading", { name: "Decision inspector" }).waitFor();
  await ownerPage.getByText("Approved by a reviewer", { exact: true }).waitFor();
  await ownerPage.getByText(/Permit claimed/).waitFor();
  await ownerPage.getByText(/Execution outcome unknown/).waitFor();
  await ownerPage.getByText(rationale, { exact: true }).waitFor();
  await ownerPage.getByRole("button", { name: "Verify chain" }).click();
  await ownerPage.getByText(/Chain valid/).waitFor();
  const exportUrl = `/api/v1/audit/events/${audit_id}?format=evidence`;
  await api(exportUrl, 401);
  const downloadPromise = ownerPage.waitForEvent("download");
  await ownerPage.getByRole("link", { name: "Export evidence" }).click();
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), `aurels-evidence-${audit_id}.json`);
  const evidence = await api(exportUrl, 200, admin);
  assert.equal(evidence.event_id, audit_id);
  assert.equal(evidence.approval_id, approval_id);
  assert(!("execution_permit" in evidence) && !("parameters" in evidence.action));
  const audit = await api(`/api/v1/audit?agent_id=${agentId}`, 200, admin);
  assert(audit.events.some((event: { approval?: { decision: string; rationale?: string; authorization_event_id?: string } }) =>
    event.approval?.decision === "APPROVED" && event.approval.rationale === rationale && event.approval.authorization_event_id === audit_id));
  await capture(ownerPage, "aurels-control-plane-decision");
  console.log("PASS browser decision drilldown, audit verification, approval evidence and downloadable decision projection");

  await ownerPage.goto(app + "/dashboard/activity");
  await ownerPage.getByRole("heading", { name: "Activity", exact: true }).waitFor();
  const analytics = ownerPage.waitForResponse(response => response.url().includes("/api/v1/audit/analytics?"));
  await ownerPage.getByRole("button", { name: "Authorization analytics" }).click();
  assert.equal((await analytics).status(), 200);
  await ownerPage.getByRole("heading", { name: "Risk distribution" }).waitFor();
  await ownerPage.getByRole("button", { name: "Live updates" }).click();
  assert.equal(await ownerPage.getByRole("button", { name: "Live updates" }).getAttribute("aria-pressed"), "true");
  await ownerPage.waitForResponse(response => response.url().includes("/api/v1/audit?limit=50") && response.status() === 200, { timeout: 18_000 });
  await ownerPage.goto(app + "/dashboard/workspaces");
  await ownerPage.getByRole("table", { name: "Deployment operational checks" }).waitFor();
  await ownerPage.getByText(/Placement and token custody attestations are unavailable/).waitFor();
  console.log("PASS live activity refresh, persisted workspace operations and explicit attestation limits");

  const rawPath = `/api/v1/audit/events/${rejected.audit_id}?format=raw`;
  const raw = await ownerContext.request.get(app + rawPath);
  assert.equal(raw.status(), 200);
  assert.match(raw.headers()["cache-control"] ?? "", /(?:^|,\s*)no-store(?:,|$)/i);
  const rawEvent = (await raw.json()).event;
  assert.equal(rawEvent.request.action.parameters.text, privateNote);
  assert.equal(rawEvent.request.context.metadata.details, privateContext);
  assert.equal(rawEvent.result.execution_permit, undefined);
  assert.equal(rawEvent.result.authorization_token, undefined);

  const viewer = await verifiedUser(`viewer-${unique}@aurels.test`);
  const outsider = await verifiedUser(`outside-${unique}@aurels.test`);
  await api("/api/v1/workspace/members", 201, admin, { user_id: viewer.id, role: "viewer" });
  const { data: otherWorkspace, error: otherWorkspaceError } = await authAdmin.from("workspaces")
    .insert({ name: `Isolated audit workspace ${unique}` }).select("id").single();
  assert(otherWorkspace, otherWorkspaceError?.message);
  const { error: otherMemberError } = await authAdmin.from("workspace_members")
    .insert({ workspace_id: otherWorkspace.id, user_id: outsider.id, role: "admin" });
  assert.ifError(otherMemberError);

  const viewerContext = await browser.newContext();
  const outsiderContext = await browser.newContext();
  const sessionPath = app + "/api/auth/supabase/session";
  const outsiderAuth = { Authorization: `Bearer ${outsider.token}` };
  assert.equal((await outsiderContext.request.post(sessionPath, {
    headers: outsiderAuth, data: { workspace_id: workspace.workspace_id },
  })).status(), 403);
  for (const [context, token, workspaceId, role] of [
    [viewerContext, viewer.token, workspace.workspace_id, "viewer"],
    [outsiderContext, outsider.token, otherWorkspace.id, "admin"],
  ] as const) {
    const session = await context.request.post(sessionPath, {
      headers: { Authorization: `Bearer ${token}` }, data: { workspace_id: workspaceId },
    });
    assert.equal(session.status(), 200);
    assert.equal((await session.json()).role, role);
  }

  const assertProjected = (body: string) => {
    assert(!body.includes(privateNote) && !body.includes(privateContext), "Do not expose the raw request through projections");
  };
  await api(rawPath, 401);
  await api(rawPath, 403, admin);
  await api(rawPath, 403, { "x-api-key": key.raw_key });
  for (const context of [ownerContext, reviewerContext, viewerContext]) {
    if (context !== ownerContext) assert.equal((await context.request.get(app + rawPath)).status(), 403);
    for (const path of [
      `/api/v1/audit?agent_id=${agentId}`,
      `/api/v1/audit/events/${rejected.audit_id}`,
      `/api/v1/audit/events/${rejected.audit_id}?trace=1`,
      `/api/v1/audit/events/${rejected.audit_id}?format=evidence`,
      "/api/v1/approvals?status=RESOLVED",
      "/api/v1/approvals?status=RESOLVED&projection=review",
    ]) {
      const response = await context.request.get(app + path);
      assert.equal(response.status(), 200, path);
      assertProjected(await response.text());
    }
  }
  for (const query of ["", "?format=raw", "?trace=1", "?format=evidence"]) {
    const response = await outsiderContext.request.get(`${app}/api/v1/audit/events/${rejected.audit_id}${query}`);
    assert.equal(response.status(), 404);
    assertProjected(await response.text());
  }
  const outsiderList = await outsiderContext.request.get(`${app}/api/v1/audit?agent_id=${agentId}`);
  assert.equal(outsiderList.status(), 200);
  assert.deepEqual((await outsiderList.json()).events, []);
  const outsiderApprovals = await outsiderContext.request.get(app + "/api/v1/approvals?status=RESOLVED");
  assert.equal(outsiderApprovals.status(), 200);
  assert.deepEqual((await outsiderApprovals.json()).approvals, []);

  for (const token of [anon, owner.token, outsider.token]) {
    for (const table of ["aurels_audit_events", "aurels_authorization_requests", "aurels_decisions"]) {
      const response = await fetch(`${authUrl}/rest/v1/${table}?select=*&limit=1`, {
        headers: { apikey: anon, Authorization: `Bearer ${token}` },
      });
      assert([401, 403].includes(response.status), `${table}: expected direct database reads to be denied`);
      assertProjected(await response.text());
    }
  }
  console.log("PASS raw audit reads are limited to human admins in the owning workspace; projections and direct database access are restricted");

  beforeClaim = async () => {
    const revoked = await fetch(app + "/api/v1/workspace/api-keys", {
      method: "DELETE",
      headers: { ...admin, "Content-Type": "application/json" },
      body: JSON.stringify({ id: key.api_key.id }),
    });
    assert.equal(revoked.status, 200, "Revoke the operator credential after permit issuance");
  };
  await assert.rejects(dispatch("append", { review: false, text: "Do not write after revocation" }), /revoked|401/);
  assert.equal(decision?.decision, "ALLOW");
  await assert.rejects(dispatch("append", { review: false, text: "Do not authorize a revoked key" }), /revoked|401/);
  assert.equal(await notes(), "Approved automatically\nHuman reviewed\n");
  console.log("PASS a revoked credential cannot consume its issued permit, authorize a new request, or write a note");
} finally {
  await browser.close();
}
