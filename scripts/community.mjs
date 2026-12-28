import { setTimeout as delay } from "node:timers/promises";
import { localSupabase, readInstallation, readiness, run, runtimeEnvFile, supabase, syncMigrations, writeRuntimeEnv } from "./lib/community-local.mjs";

const networkSetting = "com.docker.network.bridge.host_binding_ipv4";
const capture = { capture: true, tolerateFailure: true };
const excluded = "realtime,storage-api,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor";

function checkPrerequisites() {
  const dockerHost = process.env.DOCKER_HOST ?? run("docker", ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"], { capture: true }).stdout.trim();
  if (!dockerHost.startsWith("unix://") && !dockerHost.startsWith("npipe://")) {
    throw new Error("Use a local Docker engine for this loopback installation.");
  }
  const version = run("docker", ["version", "--format", "{{.Server.Version}}"], { capture: true }).stdout.trim();
  if (!(Number(version.split(".")[0]) >= 28)) throw new Error("Community quickstart requires Docker Engine 28 or newer.");
  const cli = run("supabase", ["--version"], { capture: true }).stdout.trim();
  if (cli !== "2.65.5") throw new Error(`Install Supabase CLI 2.65.5 for this pinned local profile (found ${cli}).`);
}

function ensureLoopbackNetwork(id) {
  const check = run("docker", ["network", "inspect", id, "--format", `{{index .Options "${networkSetting}"}}`], capture);
  if (check.status !== 0) run("docker", ["network", "create", "--opt", `${networkSetting}=127.0.0.1`, id], { capture: true });
  else if (check.stdout.trim() !== "127.0.0.1") throw new Error("The existing Community Docker network is not restricted to loopback.");
}

function assertPublishedLocally(id) {
  const names = run("docker", ["ps", "--filter", `network=${id}`, "--format", "{{.Names}}"], { capture: true }).stdout.trim().split(/\s+/).filter(Boolean);
  for (const name of names) {
    const result = run("docker", ["inspect", name, "--format", "{{json .NetworkSettings.Ports}}"], { capture: true });
    const entries = Object.values(JSON.parse(result.stdout) ?? {}).flat().filter(Boolean);
    if (entries.some(port => port.HostIp !== "127.0.0.1")) {
      supabase(["stop", "--project-id", id], { capture: true });
      throw new Error("Unexpected published address. The Community database stack has been stopped.");
    }
  }
}

async function showStatus(installation) {
  const { response, report } = await readiness(installation);
  console.log(`Aurels readiness: ${report.status ?? response.status}`);
  for (const check of report.checks ?? []) {
    if (check.status !== "pass") console.log(`  ${check.status}: ${check.name}`);
  }
  if (!response.ok) throw new Error("Aurels did not pass runtime readiness.");
}

async function stopApplication(service) {
  const exists = () => run("docker", ["container", "inspect", service, "--format", "{{.Id}}"], capture).status === 0;
  if (!exists()) return;
  const stopped = run("docker", ["stop", service], capture);
  if (stopped.status !== 0 && exists()) throw new Error("Could not stop the existing Community application container.");
  for (let attempt = 0; attempt < 40 && exists(); attempt++) await delay(250);
  if (exists()) throw new Error("Docker has not finished removing the stopped Community container.");
}

async function start(installation) {
  checkPrerequisites();
  syncMigrations(installation);
  ensureLoopbackNetwork(installation.id);
  // CLI output includes a local service-role key even on successful startup.
  console.log("Starting loopback Supabase and applying repository migrations…");
  supabase(["start", "--network-id", installation.id, "-x", excluded], { capture: true });
  assertPublishedLocally(installation.id);
  supabase(["migration", "up", "--local"], { capture: true });
  const local = localSupabase(installation);
  writeRuntimeEnv(installation, local);
  console.log("Building the Aurels application container…");
  run("docker", ["build", "--tag", installation.service,
    "--build-arg", "AURELS_LOOPBACK_BROWSER=1",
    "--build-arg", `NEXT_PUBLIC_SUPABASE_URL=${local.url}`,
    "--build-arg", `NEXT_PUBLIC_SUPABASE_ANON_KEY=${local.anon}`, "."]);
  await stopApplication(installation.service);
  run("docker", ["run", "--rm", "--detach", "--name", installation.service, "--network", installation.id,
    "--publish", `127.0.0.1:${installation.ports.app}:3000`, "--env-file", runtimeEnvFile, installation.service]);
  for (let attempt = 0; attempt < 40; attempt++) {
    const result = await fetch(`${installation.app}/api/health`, { signal: AbortSignal.timeout(1_000) }).catch(() => null);
    if (result?.ok) {
      await showStatus(installation);
      console.log(`Aurels: ${installation.app} · Run npm run community:demo to exercise protected execution.`);
      return;
    }
    await delay(500);
  }
  throw new Error("The application did not become live. Inspect the application container logs.");
}

const command = process.argv[2];
try {
  if (!["up", "status", "down", "migrate"].includes(command)) throw new Error("Usage: node scripts/community.mjs up|status|down|migrate");
  const installation = readInstallation(command === "up");
  if (command === "up") await start(installation);
  if (command === "status") await showStatus(installation);
  if (command === "migrate") {
    syncMigrations(installation);
    supabase(["migration", "up", "--local"]);
  }
  if (command === "down") {
    await stopApplication(installation.service);
    supabase(["stop", "--project-id", installation.id], { capture: true });
    console.log("Aurels stopped. Database volumes and installation secrets retained.");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Community command failed");
  process.exitCode = 1;
}
