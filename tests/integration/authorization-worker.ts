// Real application domain functions and real SQL, in a separate process.
// The psql adapter replaces only the PostgREST transport, not database behavior.
import { spawnSync } from "node:child_process";
import { writeFileSync, existsSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import path from "node:path";
import { authorizePersisted } from "../../lib/aurels/durable-authorization";

const config = JSON.parse(process.argv[2]);
if (config.skewMs) { const clock = Date.now; Date.now = () => clock()+config.skewMs; }
const literal = (value: unknown) => `'${String(value).replaceAll("'", "''")}'`;
function query(sql: string) {
  const result = spawnSync(path.join(config.bin, process.platform==="win32" ? "psql.exe" : "psql"), ["-h", "127.0.0.1", "-p", String(config.port), "-U", "aurels_test", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-Atq", "-c", sql], { encoding: "utf8", windowsHide: true });
  if (result.status !== 0) return { data: null, error: { code: result.stderr.match(/ERROR:\s+([A-Z0-9]{5}):/)?.[1], message: result.stderr } };
  const last = result.stdout.trim().split(/\r?\n/).at(-1);
  return { data: last ? JSON.parse(last) : null, error: null };
}
let synchronized = false;
let snapshotCalls = 0, commitCalls = 0;
const db = {
  rpc: async (name: string, args: Record<string, unknown>) => {
    if (name==="aurels_authorization_snapshot") snapshotCalls++;
    if (name==="aurels_commit_authorization") commitCalls++;
    if (!/^aurels_[a-z_]+$/.test(name) || Object.keys(args).some((key) => !/^p_[a-z_]+$/.test(key))) throw new Error("Unexpected SQL transport input");
    const values = Object.entries(args).map(([key, value]) => `${key} => ${value === null ? "null" : Array.isArray(value) && key === "p_extra_windows" ? `array[${value.join(",")}]::integer[]` : typeof value === "object" ? `${literal(JSON.stringify(value))}::jsonb` : literal(value)}`);
    const delay = name==="aurels_commit_authorization" && config.delayCommitSeconds ? `begin; select pg_sleep(${Number(config.delayCommitSeconds)}); ` : "";
    const response = query(`${delay}set role ${config.role ?? "service_role"}; select public.${name}(${values.join(",")});${delay ? " commit;" : ""}`);
    if (config.barrier && !synchronized && name === "aurels_authorization_snapshot" && !response.error) {
      synchronized = true; writeFileSync(config.barrier + ".ready-" + config.workerId, "ready");
      const deadline = Date.now() + 15_000;
      while (!existsSync(config.barrier + ".release")) { if (Date.now() > deadline) throw new Error("Worker barrier timed out"); await setTimeout(10); }
    }
    return response;
  },
};
const results = [];
for (const request of config.requests) {
  try {
    results.push({ result: await authorizePersisted(db as never, config.workspace, config.apiKeyId, request), snapshotCalls, commitCalls,
      localTenants: (globalThis as typeof globalThis & { __aurelsStore?: Map<string, unknown> }).__aurelsStore?.size ?? 0 });
  } catch (error) { results.push({ error: error instanceof Error ? error.message : String(error), snapshotCalls, commitCalls,
    localTenants: (globalThis as typeof globalThis & { __aurelsStore?: Map<string, unknown> }).__aurelsStore?.size ?? 0 }); }
}
writeFileSync(config.output, JSON.stringify(results));
