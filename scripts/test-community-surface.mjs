import assert from "node:assert/strict";
import { readInstallation } from "./lib/community-local.mjs";

const installation = readInstallation();
const get = (path) => fetch(new URL(path, installation.app), {
  redirect: "manual",
  signal: AbortSignal.timeout(10_000),
});

const health = await get("/api/health");
assert.equal(health.status, 200);
const dashboard = await get("/dashboard");
assert([307, 308].includes(dashboard.status), "An unauthenticated dashboard request must redirect");
assert.equal(new URL(dashboard.headers.get("location"), installation.app).pathname, "/auth/login");

const contract = await get("/api/openapi");
assert.equal(contract.status, 200);
const { info, paths } = await contract.json();
assert.equal(info.title, "Aurels Community API");
assert(paths["/api/v1/authorize"]?.post, "The authorization contract must be available");
assert(paths["/api/v1/permits/verify"]?.post, "The permit claim contract must be available");
assert(paths["/api/v1/approvals/{id}/approve"]?.post, "The human approval contract must be available");

for (const path of ["/admin", "/reap/demo", "/dashboard/dexper", "/api/admin/access", "/api/v1/billing/checkout"]) {
  assert(!Object.hasOwn(paths, path), `Excluded path in the API contract: ${path}`);
  assert.equal((await get(path)).status, 404, `Excluded route responded: ${path}`);
}
console.log("PASS Community health, sign-in gate, API contract and product route scope.");
