// Creates its own disposable local cluster. Never accepts a production URL.
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";

const root = process.cwd();
const temporary = mkdtempSync(path.join(tmpdir(), "aurels-postgres-test-"));
const bin = process.env.AURELS_TEST_POSTGRES_BIN ?? (process.platform === "win32" ? "C:/Program Files/PostgreSQL/18/bin" : "");
const exe = (name) => bin ? path.join(bin, `${name}${process.platform === "win32" ? ".exe" : ""}`) : name;
const run = (name, args) => {
  // On Windows pg_ctl's detached server can retain inherited pipe handles.
  const result = spawnSync(exe(name), args, { encoding: "utf8", windowsHide: true, stdio: name === "pg_ctl" && process.platform === "win32" ? "ignore" : "pipe" });
  if (result.status !== 0) throw new Error(`${name} failed: ${result.stderr || result.stdout || result.error}`);
  return result.stdout ?? "";
};
const port = await new Promise((resolve, reject) => {
  const probe = net.createServer(); probe.on("error", reject); probe.listen(0, "127.0.0.1", () => { const value = probe.address().port; probe.close(() => resolve(value)); });
});
let started = false;
try {
  run("initdb", ["-D", path.join(temporary, "data"), "--auth=trust", "--username=aurels_test", "--no-locale", "--encoding=UTF8"]);
  run("pg_ctl", ["-D", path.join(temporary, "data"), "-l", path.join(temporary, "server.log"), "-o", `-h 127.0.0.1 -p ${port} -c unix_socket_directories=`, "-w", "start"]); started = true;
  const connection = ["-X", "-h", "127.0.0.1", "-p", String(port), "-U", "aurels_test", "-d", "postgres", "-v", "ON_ERROR_STOP=1"];
  const bootstrap = path.join(temporary, "bootstrap.sql");
  writeFileSync(bootstrap, `create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, is_anonymous boolean default false, banned_until timestamptz, deleted_at timestamptz);
    grant usage on schema public,auth to service_role; grant select on auth.users to service_role;`);
  run("psql", [...connection, "-f", bootstrap]);
  const migrations = readdirSync(path.join(root, "supabase/migrations")).filter((file) => file.endsWith(".sql")).sort();
  const runMigration = (file) => {
    run("psql", [...connection, "-f", path.join(root, "supabase/migrations", file)]);
    console.log(`APPLIED ${file}`);
  };
  const baseline = "20261114104040_agentic_services_leads.sql";
  if (!migrations.includes(baseline)) throw new Error("Missing migration upgrade baseline");

  for (const file of migrations.filter((file) => file <= baseline)) runMigration(file);

  const scalar = (query) => run("psql", [...connection, "-Atq", "-c", query]).trim();
  const inventories = "select (select count(*) from workspaces), (select count(*) from auth.users), (select count(*) from aurels_audit_events)";
  if (scalar(inventories) !== "0|0|0") throw new Error("The baseline must contain no workspaces, users, or audit data");

  const workspace = "81000000-0000-4000-8000-000000000001";
  const user = "82000000-0000-4000-8000-000000000001";
  run("psql", [...connection, "-c", `
    insert into workspaces(id, name) values ('${workspace}', 'Upgrade fixture');
    insert into auth.users(id, email, email_confirmed_at) values ('${user}', 'upgrade-check@aurels.test', now());
    insert into workspace_members(workspace_id, user_id, role) values ('${workspace}', '${user}', 'admin');
    insert into aurels_policies(workspace_id, id, document, version)
      values ('${workspace}', 'upgrade-check', '{"name":"Upgrade fixture","decision":"BLOCK"}', 3);
  `]);
  for (const file of migrations.filter((file) => file > baseline)) runMigration(file);

  const unchanged = scalar(`
    select w.name, m.role, m.is_active, p.version, p.document->>'decision'
    from workspaces w
    join workspace_members m on m.workspace_id = w.id
    join aurels_policies p on p.workspace_id = w.id
    where w.id = '${workspace}' and m.user_id = '${user}' and p.id = 'upgrade-check'`);
  if (unchanged !== "Upgrade fixture|admin|t|3|BLOCK" || scalar(inventories) !== "1|1|0") {
    throw new Error("An upgrade changed existing workspace state or introduced fixture data");
  }
  console.log("PASS empty baseline and upgrade preservation of workspace, member and policy.");

  for (const fixture of ["platform-security.sql", "platform-admin.sql", "dashboard-analytics-smoke.sql", "certification.sql"]) {
    console.log(run("psql", [...connection, "-f", path.join(root, "tests/sql", fixture)]));
    console.log(`PASS ${fixture}`);
  }
  console.log("PASS disposable PostgreSQL migrations and SQL fixtures. Auth users are synthetic.");
} finally {
  if (started) run("pg_ctl", ["-D", path.join(temporary, "data"), "-m", "fast", "-w", "stop"]);
}
