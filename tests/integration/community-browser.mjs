import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { readInstallation } from "../../scripts/lib/community-local.mjs";

const installation = readInstallation();
const inbox = `http://127.0.0.1:${installation.ports.inbox}/api/v1`;
const initial = await fetch(`${inbox}/messages`).then(response => response.json());
const seen = new Set(initial.messages.map(message => message.ID));
const browser = await chromium.launch({ channel: process.env.AURELS_E2E_BROWSER_CHANNEL || undefined });
try {
  const page = await browser.newPage();
  await page.goto(installation.app + "/auth/login");
  await page.getByLabel("Work email").fill(installation.ownerEmail);
  await page.getByRole("button", { name: "Email secure link" }).click();
  await page.getByText("Check your email for the secure sign-in link.").waitFor({ timeout: 12_000 });
  let signInHref;
  for (let attempt = 0; attempt < 25 && !signInHref; attempt++) {
    const { messages } = await fetch(`${inbox}/messages`).then(response => response.json());
    const latest = messages.find(message => !seen.has(message.ID) && message.To.some(recipient => recipient.Address === installation.ownerEmail));
    if (latest) {
      const message = await fetch(`${inbox}/message/${encodeURIComponent(latest.ID)}`).then(response => response.json());
      const candidates = [...message.HTML.matchAll(/href="([^"]+)"/g)].map(match => match[1].replaceAll("&amp;", "&"));
      signInHref = candidates.find(candidate => {
        const url = new URL(candidate);
        return [`http://127.0.0.1:${installation.ports.gateway}`, `http://localhost:${installation.ports.gateway}`].includes(url.origin) && url.pathname === "/auth/v1/verify";
      });
    }
    if (!signInHref) await delay(300);
  }
  assert(signInHref, "Expected a verification link in the local inbox.");
  try {
    await page.goto(signInHref);
  } catch {
    throw new Error("The local verification link could not be opened.");
  }
  await page.waitForURL(`${installation.app}/dashboard`, { timeout: 12_000 }).catch(async () => {
    const failure = page.getByRole("heading", { name: "Sign-in failed" });
    const detail = await failure.isVisible() ? await failure.locator("..").locator("p").first().textContent() : new URL(page.url()).pathname;
    throw new Error(`Dashboard sign-in did not complete: ${detail}`);
  });
  await page.getByRole("heading", { name: "Decisions", exact: true }).waitFor({ timeout: 15_000 });
  await page.goto(installation.app + "/dashboard/decisions");
  const table = page.getByRole("table", { name: "Decision history" });
  await table.getByText("local.notes.append", { exact: true }).first().waitFor();
  const blocked = table.getByRole("row").filter({ hasText: "local.notes.append" }).filter({
    has: page.getByText("Blocked", { exact: true }),
  }).filter({ has: page.getByText("Blocking rules: Block export-labelled notes", { exact: true }) }).first();
  await blocked.getByText("Blocking rules: Block export-labelled notes", { exact: true }).waitFor();
  await blocked.getByText(/^Risk signals:/).waitFor();
  await blocked.getByRole("link", { name: /^View decision / }).click();
  const rules = page.getByRole("heading", { name: "Blocking rules", exact: true }).locator("..");
  const signals = page.getByRole("heading", { name: "Risk signals", exact: true }).locator("..");
  const reasons = page.getByRole("heading", { name: "Decision reasons", exact: true }).locator("..");
  await rules.getByText("Block export-labelled notes · v1", { exact: true }).waitFor();
  await signals.getByText(/missing agent owner/).waitFor();
  assert.doesNotMatch(await rules.innerText(), /Allow notes|missing agent owner/);
  assert.doesNotMatch(await reasons.innerText(), /missing agent owner/);
  assert.doesNotMatch(await signals.innerText(), /Block export-labelled notes/);
  await page.getByText("No permit issued", { exact: true }).waitFor();
  console.log("PASS browser sign-in via local email, persisted blocking rules, and separate risk signals.");
  if (process.env.AURELS_VERIFY_MOTION === "1") {
    await page.goto(installation.app + "/dashboard/agent-inventory");
    const actions = page.getByRole("button", { name: "Agent actions" });
    await actions.focus();
    await page.keyboard.press("ArrowDown");
    const menu = page.getByRole("menu", { name: "Agent actions" });
    await menu.getByRole("menuitem", { name: "Connect an agent" }).waitFor();
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    assert(await actions.evaluate(button => button === document.activeElement));
    const search = page.getByRole("searchbox", { name: "Search registry" });
    await search.fill("motion-no-matching-local-agent");
    await page.getByText("No matching agents", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Clear search", exact: true }).click();
    assert.equal(await search.inputValue(), "");
    assert(await search.evaluate(input => input === document.activeElement));
    console.log("PASS authenticated agent actions and registry search return keyboard focus.");

    await page.goto(installation.app + "/dashboard/members");
    const member = page.getByRole("list", { name: "Active workspace members" }).getByRole("img").first();
    await member.focus();
    assert(await member.evaluate(item => item === document.activeElement && item.getAttribute("aria-label")));
    console.log("PASS authenticated member avatars expose a real workspace identity to keyboard and assistive technology.");

    await page.goto(installation.app + "/dashboard/policies");
    await page.getByRole("button", { name: "New policy" }).click();
    await page.getByText("Conditions and advanced scope", { exact: true }).click();
    const enabled = page.getByRole("checkbox", { name: "Enable this policy" });
    const initial = await enabled.isChecked();
    await enabled.focus();
    await page.keyboard.press("Space");
    assert.equal(await enabled.isChecked(), !initial);
    console.log("PASS animated policy checkbox updates native state with Space.");

    await page.route("**/api/workspace/settings", route => route.fulfill({
      status: 503, json: { error: "Motion verification settings fixture unavailable" },
    }));
    await page.goto(installation.app + "/dashboard/settings");
    const settingsNotice = "Motion verification settings fixture unavailable";
    const notifications = page.getByRole("list", { name: "Notifications" });
    await notifications.getByText(settingsNotice, { exact: true }).waitFor();
    await page.getByRole("alert").filter({ hasText: settingsNotice }).waitFor();
    await notifications.getByRole("button", { name: `Dismiss: ${settingsNotice}` }).click();
    await notifications.getByText(settingsNotice, { exact: true }).waitFor({ state: "detached" });
    console.log("PASS authenticated settings announces and dismisses an intercepted load error.");
  }
} finally {
  await browser.close();
}
