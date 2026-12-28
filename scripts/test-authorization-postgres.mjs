// Own disposable loopback cluster only. Never loads .env or accepts a DB URL.
import assert from "node:assert/strict";
import { execFile, spawnSync, spawn } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import { setTimeout } from "node:timers/promises";
import { randomUUID } from "node:crypto";
const root = process.cwd(), temporary = mkdtempSync(path.join(tmpdir(), "aurels-durable-test-"));
const bin = process.env.AURELS_TEST_POSTGRES_BIN ?? (process.platform==="win32" ? "C:/Program Files/PostgreSQL/18/bin" : "");
const exe = (name) => path.join(bin, `${name}${process.platform === "win32" ? ".exe" : ""}`);
const run = (name, args) => {
  const result = spawnSync(exe(name), args, { encoding: "utf8", windowsHide: true, stdio: name === "pg_ctl" && process.platform === "win32" ? "ignore" : "pipe" });
  if (result.status !== 0) throw new Error(`${name}: ${result.stderr || result.stdout || result.error}`);
  return result.stdout ?? "";
};
const port = await new Promise((resolve, reject) => { const server = net.createServer(); server.on("error", reject); server.listen(0, "127.0.0.1", () => { const value = server.address().port; server.close(() => resolve(value)); }); });
const connection = ["-h", "127.0.0.1", "-p", String(port), "-U", "aurels_test", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-Atq"];
const sql = (value) => run("psql", [...connection, "-c", value]);
const concurrentSql = promisify(execFile);
const w = "10000000-0000-4000-8000-000000000011", key = "60000000-0000-4000-8000-000000000011";
const request = (id) => ({ request_id: id, agent: { id: "durable", owner: "Fixture", environment: "staging", trust_level: 80 }, action: { provider: "test", operation: "read", category: "read", parameters: {} }, context: { workflow_id: "test" } });
let workerId = 0;
const ratePolicy = { id: "rate", name: "Rate", version: 1, enabled: true, severity: "high", decision: "BLOCK", match: {}, conditions: [{ field: "action.operation", operator: "rate_gt", value: 0, window_seconds: 600 }], condition_logic: "AND" };
const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;
function fixture(policy = ratePolicy, workspace = randomUUID(), apiKeyId = randomUUID()) {
  sql(`insert into workspaces(id,name) values ('${workspace}','Durable fixture'); insert into api_keys(id,workspace_id,name,key_hash,role) values ('${apiKeyId}','${workspace}','Fixture','${apiKeyId}','operator'); insert into aurels_agents(workspace_id,id,name,owner,trust_level,environment,api_key_id) values ('${workspace}','durable','Fixture','Fixture',80,'staging','${apiKeyId}'); insert into aurels_policies(workspace_id,id,document) values ('${workspace}','rate',${quote(JSON.stringify(policy))}::jsonb);`);
  return { workspace, apiKeyId };
}
async function synchronizedWorkers(f, requests, mutate = () => {}) {
  const barrier = path.join(temporary, `barrier-${workerId}`), firstId = workerId+1;
  const pending = Promise.all(requests.map((request) => worker(f.workspace, [request], { apiKeyId: f.apiKeyId, barrier })));
  pending.catch(() => {});
  try {
    const deadline = Date.now()+15_000;
    while (!requests.every((_r, i) => existsSync(`${barrier}.ready-${firstId+i}`))) { if (Date.now()>deadline) throw new Error("Snapshot barrier timed out"); await setTimeout(10); }
    mutate();
  } finally { writeFileSync(barrier+".release", "release"); }
  return pending;
}
function worker(workspace, requests, extra = {}) {
  const id = ++workerId, output = path.join(temporary, `worker-${id}.json`);
  const config = { bin, port, workspace, apiKeyId: key, requests, output, workerId: id, ...extra };
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(SystemRoot|WINDIR|ComSpec|PATH|PATHEXT|TEMP|TMP|USERPROFILE|APPDATA|LOCALAPPDATA)$/i.test(k)));
  Object.assign(env, { NODE_ENV: "test", AURELS_PERMIT_SIGNING_SECRET: "disposable-durable-test-signing-secret-only" });
  const child = spawn(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "--import", "./scripts/lib/register-test-typescript.mjs", "tests/integration/authorization-worker.ts", JSON.stringify(config)], { cwd: root, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let errors = ""; child.stderr.on("data", (chunk) => { errors += chunk; });
  return new Promise((resolve, reject) => { child.on("error", reject); child.on("exit", (code) => code === 0 ? resolve(JSON.parse(readFileSync(output, "utf8"))) : reject(new Error(`Worker ${id}: ${errors}`))); });
}
let started = false;
try {
  run("initdb", ["-D", path.join(temporary, "data"), "--auth=trust", "--username=aurels_test", "--no-locale", "--encoding=UTF8"]);
  run("pg_ctl", ["-D", path.join(temporary, "data"), "-l", path.join(temporary, "server.log"), "-o", `-h 127.0.0.1 -p ${port} -c unix_socket_directories=`, "-w", "start"]); started = true;
  sql("create role anon; create role authenticated; create role service_role bypassrls; create schema extensions; create extension pgcrypto with schema extensions; create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean default false,banned_until timestamptz,deleted_at timestamptz); grant usage on schema public,auth,extensions to service_role; grant select on auth.users to service_role;");
  for (const file of readdirSync(path.join(root, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort()) run("psql", [...connection, "-f", path.join(root, "supabase/migrations", file)]);
  fixture(ratePolicy,w,key);
  const first = await worker(w, [request("first")]);
  assert.equal(first[0].result?.decision, "ALLOW", JSON.stringify(first));
  const cold = await worker(w, [request("cold")]);
  assert.equal(cold[0].result?.decision, "BLOCK", "A new process must use committed history: " + JSON.stringify(cold));
  console.log("PASS separate-process cold-start history");
  const headFixture=fixture();
  sql(`insert into aurels_audit_events(workspace_id,sequence,request,result,previous_hash,hash) select '${headFixture.workspace}',i,'{}','{}','synthetic',md5(i::text) from generate_series(1,5000) i;`);
  const definition=sql("select pg_get_functiondef('public.aurels_record_authorization(uuid,text,text,jsonb,jsonb,uuid,jsonb,text)'::regprocedure);");
  const headQuery=definition.match(/select ([^\n]+?) into v_sequence, v_previous_hash (from [^\n]+);/);
  assert(headQuery,"The append must expose its audit-head lookup for the resource regression");
  const plan=JSON.parse(sql(`explain (analyze,buffers,format json) select ${headQuery[1]} ${headQuery[2].replaceAll("p_workspace_id",`'${headFixture.workspace}'::uuid`)};`));
  const rows=(node)=>Math.max(node["Actual Rows"]??0,...(node.Plans??[]).map(rows));
  console.log(JSON.stringify({auditHeadPlan:plan[0].Plan}));
  assert(rows(plan[0].Plan)<=1,"Audit head lookup must read at most one history row, without an all-history aggregate");
  console.log("PASS bounded audit-head lookup with 5,000 historical rows");
  const backdated = await worker(w, [{ ...request("backdated"), timestamp: "2000-01-01T00:00:00.000Z" }], { skewMs: 100*365*86_400_000 });
  assert.equal(backdated[0].result?.decision,"BLOCK");
  assert.equal(backdated[0].result.risk_factors.includes("+8 first observed operation"),false);
  const warm = await worker(w,[request("warm-1"),request("warm-2")]);
  assert(warm.every((entry)=>entry.result?.decision==="BLOCK" && entry.localTenants===0));
  const beforeReplay = sql(`select count(*) from aurels_audit_events where workspace_id='${w}';`).trim();
  const replay = await worker(w,[request("first"),request("first")]);
  assert.deepEqual(replay[0].result,first[0].result); assert.deepEqual(replay[1].result,first[0].result);
  assert.equal(sql(`select count(*) from aurels_audit_events where workspace_id='${w}';`).trim(),beforeReplay);
  for (const altered of [
    { ...request("first"), action: { ...request("first").action, parameters: { value: 2 } } },
    { ...request("first"), actor: { user_id: "different" } },
    { ...request("first"), agent: { ...request("first").agent, environment: "production" } },
    { ...request("first"), context: { workflow_id: "different" } },
    { ...request("first"), timestamp: "2000-01-01T00:00:00.000Z" },
  ]) { const conflict=await worker(w,[altered]); assert.match(conflict[0].error,/conflict/i); }
  console.log("PASS warm/cold replay, changed security-input conflicts, DB clock and no production tenant-cache allocation");

  const concurrentFixture = fixture();
  const concurrent = (await synchronizedWorkers(concurrentFixture,[request("concurrent-1"),request("concurrent-2")])).flat();
  assert.deepEqual(concurrent.map((e)=>e.result?.decision).sort(),["ALLOW","BLOCK"]);
  assert(concurrent.some((e)=>e.commitCalls>=2));
  const identicalFixture = fixture();
  const identical = (await synchronizedWorkers(identicalFixture,[request("same"),request("same")])).flat();
  assert.deepEqual(identical[0].result,identical[1].result);
  assert.equal(sql(`select count(*) from aurels_audit_events where workspace_id='${identicalFixture.workspace}';`).trim(),"1");
  const collisionFixture = fixture();
  const collision = (await synchronizedWorkers(collisionFixture,[request("collision"),{ ...request("collision"),actor:{ user_id:"different" } }])).flat();
  assert.equal(collision.filter((e)=>e.result).length,1); assert.match(collision.find((e)=>e.error).error,/conflict/i);
  console.log("PASS simultaneous threshold, exact replay and changed-payload collision with separate worker processes");

  const claimFixture = fixture();
  const granted = (await worker(claimFixture.workspace, [request("atomic-claim")], { apiKeyId: claimFixture.apiKeyId }))[0];
  assert.equal(granted.result?.decision, "ALLOW");
  const claim = `select aurels_claim_execution_permit('${claimFixture.workspace}', '${claimFixture.apiKeyId}', ${quote(JSON.stringify(granted.result.execution_permit))}::jsonb)`;
  const claims = await Promise.all([1, 2, 3, 4].map(() =>
    concurrentSql(exe("psql"), [...connection, "-c", claim], { windowsHide: true })));
  assert.equal(claims.filter(({ stdout }) => JSON.parse(stdout).valid === true).length, 1);
  assert.equal(sql(`select count(*) from aurels_execution_permits where workspace_id='${claimFixture.workspace}' and consumed_by_api_key_id='${claimFixture.apiKeyId}' and consumed_at is not null;`).trim(), "1");
  console.log("PASS one dispatch grant across four independent database connections");

  const delayedFixture=fixture();
  const delayed=await worker(delayedFixture.workspace,[request("delayed-commit")],{ apiKeyId:delayedFixture.apiKeyId,delayCommitSeconds:1.2 });
  assert.equal(delayed[0].result?.decision,"ALLOW");
  assert.equal(sql(`select (e.created_at >= (p.permit->>'issued_at')::timestamptz+interval '1 second') from aurels_audit_events e join aurels_execution_permits p on p.workspace_id=e.workspace_id where e.workspace_id='${delayedFixture.workspace}';`).trim(),"t","History must use acceptance time, not the start of a waiting transaction");

  const allowPolicy = { ...ratePolicy, decision: "ALLOW", conditions: [] };
  const policyFixture = fixture(allowPolicy);
  const changedPolicy = (await synchronizedWorkers(policyFixture,[request("policy-change")],()=>sql(`update aurels_policies set document=jsonb_set(document,'{decision}','"BLOCK"') where workspace_id='${policyFixture.workspace}';`))).flat();
  assert.equal(changedPolicy[0].result?.decision,"BLOCK"); assert(changedPolicy[0].commitCalls>=2);
  const agentFixture = fixture({ ...ratePolicy, conditions: [{ field: "environment",operator: "eq",value:"production" }] });
  const changedAgent = (await synchronizedWorkers(agentFixture,[request("identity-change")],()=>sql(`update aurels_agents set environment='production' where workspace_id='${agentFixture.workspace}';`))).flat();
  assert.equal(changedAgent[0].result?.decision,"BLOCK"); assert(changedAgent[0].commitCalls>=2);
  const revokedFixture = fixture();
  const revoked = (await synchronizedWorkers(revokedFixture,[request("revoked")],()=>sql(`update api_keys set is_active=false where id='${revokedFixture.apiKeyId}';`))).flat();
  assert.match(revoked[0].error,/bound|authority/i);
  assert.equal(sql(`select count(*) from aurels_authorization_requests where workspace_id='${revokedFixture.workspace}';`).trim(),"0");
  console.log("PASS policy/agent mutation retries and concurrent credential revocation refusal");

  const shadowFailure = fixture(allowPolicy);
  sql("revoke select on aurels_policy_stages from service_role;");
  try {
    const optional = await worker(shadowFailure.workspace,[request("optional-shadow")],{ apiKeyId: shadowFailure.apiKeyId });
    assert.equal(optional[0].result?.decision,"ALLOW", "Optional shadow failure must not replace active policy: "+JSON.stringify(optional));
  } finally { sql("grant select on aurels_policy_stages to service_role;"); }
  const shadowFixture=fixture(allowPolicy), stageId=randomUUID();
  sql(`insert into aurels_policy_stages(id,workspace_id,policy_id,base_version,document) values ('${stageId}','${shadowFixture.workspace}','rate',1,${quote(JSON.stringify(ratePolicy))}::jsonb);`);
  const shadowed=await worker(shadowFixture.workspace,[request("shadow-1"),request("shadow-2"),request("shadow-2")],{apiKeyId:shadowFixture.apiKeyId});
  assert(shadowed.every((r)=>r.result?.decision==="ALLOW")); assert.deepEqual(shadowed[1].result,shadowed[2].result);
  assert.equal(sql(`select observed_count||':'||changed_count||':'||allow_to_block from aurels_policy_shadow_metrics where stage_id='${stageId}';`).trim(),"2:1:1");
  console.log("PASS optional shadow outage, authoritative shared counts and replay-safe shadow metrics");
  const windowFixture=fixture();
  assert.equal((await worker(windowFixture.workspace,[request("window-first")],{apiKeyId:windowFixture.apiKeyId}))[0].result?.decision,"ALLOW");
  const aged=(await synchronizedWorkers(windowFixture,[request("window-aged")],()=>sql(`update aurels_audit_events set created_at=clock_timestamp()-interval '601 seconds' where workspace_id='${windowFixture.workspace}';`))).flat();
  assert.equal(aged[0].result?.decision,"ALLOW"); assert(aged[0].commitCalls>=2);
  console.log("PASS sliding-window expiration revalidation without a new history sequence");

  const failureFixture = fixture();
  sql(`create sequence durable_failure_once; grant usage on sequence durable_failure_once to service_role; create function durable_fail_insert() returns trigger language plpgsql as $$ begin if new.workspace_id='${failureFixture.workspace}' and nextval('durable_failure_once')=1 then raise exception 'Synthetic commit failure' using errcode='XX000'; end if; return new; end $$; create trigger durable_failure before insert on aurels_decisions for each row execute function durable_fail_insert();`);
  const failed = await worker(failureFixture.workspace,[request("failed-then-retry"),request("failed-then-retry")],{ apiKeyId: failureFixture.apiKeyId });
  assert.match(failed[0].error,/Synthetic commit failure/); assert.equal(failed[1].result?.decision,"ALLOW"); assert.equal(failed[1].localTenants,0);
  assert.equal(sql(`select count(*) from aurels_authorization_requests where workspace_id='${failureFixture.workspace}';`).trim(),"1");
  assert.equal(sql(`select count(*) from aurels_execution_permits where workspace_id='${failureFixture.workspace}';`).trim(),"1");
  const contentionFixture=fixture();
  sql(`create function durable_force_retry() returns trigger language plpgsql as $$ begin if new.workspace_id='${contentionFixture.workspace}' then raise exception 'Synthetic contention' using errcode='40001'; end if; return new; end $$; create trigger durable_retry before insert on aurels_decisions for each row execute function durable_force_retry();`);
  const exhausted=await worker(contentionFixture.workspace,[request("exhausted")],{apiKeyId:contentionFixture.apiKeyId});
  assert.match(exhausted[0].error,/retry budget/); assert.equal(exhausted[0].commitCalls,5); assert.equal(exhausted[0].snapshotCalls,5); assert.equal(exhausted[0].localTenants,0);
  assert.equal(sql(`select count(*) from aurels_authorization_requests where workspace_id='${contentionFixture.workspace}';`).trim(),"0");
  const isolated = fixture();
  assert.equal((await worker(isolated.workspace,[request("isolated")],{ apiKeyId:isolated.apiKeyId }))[0].result?.decision,"ALLOW");
  assert.match((await worker(isolated.workspace,[request("wrong-key")]))[0].error,/bound|authority/i);
  assert.match((await worker(isolated.workspace,[request("public-role")],{ apiKeyId:isolated.apiKeyId, role:"anon" }))[0].error,/bound|authority/i);
  for (const f of [concurrentFixture,identicalFixture,collisionFixture,policyFixture,agentFixture,failureFixture]) {
    assert.equal(JSON.parse(sql(`select aurels_verify_audit_chain('${f.workspace}');`)).valid,true,"Committed audit chain must remain valid");
  }
  console.log("PASS transactional rollback without phantom history, workspace/key isolation and public-role RPC refusal");
  console.log(`Disposable cluster ${temporary}; PostgREST/Auth are not exercised.`);
} finally { if (started) run("pg_ctl", ["-D", path.join(temporary, "data"), "-m", "fast", "-w", "stop"]); }
