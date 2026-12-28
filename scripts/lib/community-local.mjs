import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const repository = fileURLToPath(new URL("../../", import.meta.url));
export const home = resolve(process.env.AURELS_COMMUNITY_DIR ?? join(
  process.env.LOCALAPPDATA || process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"),
  "Aurels", "community",
));
const stateFile = join(home, "installation.json");
export const runtimeEnvFile = join(home, "runtime.env");
const ID = /^[a-z0-9-]+$/;
const secret = () => randomBytes(32).toString("hex");
const keyNames = ["AURELS_SECRET", "AURELS_PERMIT_SIGNING_SECRET", "DASHBOARD_SESSION_SECRET",
  "AUDIT_SIGNING_SECRET", "MANDATE_SIGNING_SECRET", "CRON_SECRET"];

const basePorts = { app: 54900, shadow: 54920, gateway: 54921, database: 54922, inbox: 54923 };
const maxOffset = 65535 - basePorts.inbox;

function parsePortOffset(value) {
  if (!/^[0-9]{1,5}$/.test(String(value)) || Number(value) > maxOffset) {
    throw new Error(`AURELS_COMMUNITY_PORT_OFFSET must be an integer from 0 to ${maxOffset}.`);
  }
  return Number(value);
}

export function readInstallation(create = false) {
  const requested = process.env.AURELS_COMMUNITY_PORT_OFFSET;
  const requestedOffset = requested === undefined ? undefined : parsePortOffset(requested);
  if (!existsSync(stateFile)) {
    if (!create) throw new Error("Run npm run community:up first.");
    mkdirSync(home, { recursive: true, mode: 0o700 });
    const id = `aurels-community-${randomBytes(5).toString("hex")}`;
    writeFileSync(stateFile, JSON.stringify({
      id, portOffset: requestedOffset ?? 0, ownerEmail: "owner-community@aurels.test", ownerPassword: secret(),
      secrets: Object.fromEntries(keyNames.map(key => [key, secret()])),
    }, null, 2), { mode: 0o600, flag: "wx" });
  }
  const value = JSON.parse(readFileSync(stateFile, "utf8"));
  if (!ID.test(value.id) || !value.id.startsWith("aurels-community-")) throw new Error("Invalid local installation identity.");
  const portOffset = parsePortOffset(value.portOffset === undefined ? 0 : value.portOffset);
  if (requestedOffset !== undefined && requestedOffset !== portOffset) {
    throw new Error("Choose a new AURELS_COMMUNITY_DIR to use a different port offset.");
  }
  const ports = Object.fromEntries(Object.entries(basePorts).map(([name, port]) => [name, port + portOffset]));
  return { ...value, ports, service: `${value.id}-app`, app: `http://localhost:${ports.app}` };
}

export function run(program, args, { capture = false, tolerateFailure = false } = {}) {
  const result = spawnSync(program, args, { cwd: repository, encoding: "utf8", stdio: capture ? "pipe" : "inherit", windowsHide: true });
  if (result.status !== 0 && !tolerateFailure) {
    // Capture mode is used for data containing credentials. Do not echo raw errors.
    throw new Error(`${program} ${args[0]} failed${result.error?.code ? ` (${result.error.code})` : ""}.`);
  }
  return result;
}

export function supabase(args, options) {
  return run("supabase", ["--workdir", home, ...args], options);
}

export function syncMigrations(installation) {
  const localConfig = join(home, "supabase", "config.toml");
  const localMigrations = join(dirname(localConfig), "migrations");
  mkdirSync(localMigrations, { recursive: true });
  if (!existsSync(localConfig)) {
    const template = readFileSync(join(repository, "supabase", "config.toml"), "utf8");
    const config = template.replace('project_id = "aurels-community"', `project_id = "${installation.id}"`)
      .replace(/\b549(?:00|20|21|22|23)\b/g, (port) => String(Number(port) + installation.ports.app - basePorts.app));
    writeFileSync(localConfig, config, { flag: "wx" });
  }
  const currentConfig = readFileSync(localConfig, "utf8");
  if (!currentConfig.includes(`project_id = "${installation.id}"`)) throw new Error("Local Supabase config does not match this installation.");
  const source = join(repository, "supabase", "migrations");
  for (const file of readdirSync(source).filter(name => name.endsWith(".sql"))) {
    copyFileSync(join(source, file), join(localMigrations, file));
  }
}

export function localSupabase(installation) {
  const result = supabase(["status", "-o", "json"], { capture: true });
  const status = JSON.parse(result.stdout);
  const api = new URL(status.API_URL);
  if (api.origin !== `http://127.0.0.1:${installation.ports.gateway}` || !status.SERVICE_ROLE_KEY || !status.ANON_KEY) {
    throw new Error("Expected the loopback Community Supabase gateway and local keys.");
  }
  return { url: api.origin, anon: status.ANON_KEY, serviceRole: status.SERVICE_ROLE_KEY };
}

export function writeRuntimeEnv(installation, local) {
  const values = {
    ...installation.secrets,
    NEXT_PUBLIC_SUPABASE_URL: local.url,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: local.anon,
    SUPABASE_INTERNAL_URL: `http://supabase_kong_${installation.id}:8000`,
    SUPABASE_SERVICE_ROLE_KEY: local.serviceRole,
    AURELS_READINESS_PROFILE: "permit-runtime",
    AURELS_RATE_LIMIT_BACKEND: "supabase",
    AURELS_SELF_SERVE_ENABLED: "true",
    AURELS_WORKSPACE_PROVISIONING_EMAILS: installation.ownerEmail,
    NEXT_PUBLIC_APP_URL: installation.app,
    ALLOWED_ORIGINS: installation.app,
  };
  writeFileSync(runtimeEnvFile, Object.entries(values).map(([key, value]) => `${key}=${value}\n`).join(""), { mode: 0o600 });
}

export async function readiness(installation) {
  const response = await fetch(`${installation.app}/api/readiness`, {
    headers: { Authorization: `Bearer ${installation.secrets.CRON_SECRET}` }, redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const report = await response.json();
  return { response, report };
}
