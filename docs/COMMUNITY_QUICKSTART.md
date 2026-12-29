# Protected Notes with Aurels Community

Run a registered agent and see one file write execute and another stay blocked. The example runs on local Community, uses a fixed tool, and needs no hosted model or Aurels account.

## 1. Start Community

From a [Community source checkout](https://github.com/Adam-Guerin/aurels-community), install Node.js 22.23 or later on the Node 22 line, Docker Engine 28 or newer with Linux containers, and [Supabase CLI 2.65.5](https://github.com/supabase/cli/releases/tag/v2.65.5). Start Docker. Leave ports 54900 and 54920 through 54923 free, or use the port offset below. The first run downloads dependencies and container images and builds the app. Its duration depends on download speed and Docker resources.

~~~sh
npm ci
npm run community:up
~~~

`npm ci` installs the demo's pinned [TypeScript SDK from npm](https://www.npmjs.com/package/@adamguerin/sdk/v/0.1.0). The launcher creates a private local installation, starts loopback services, applies migrations and checks readiness. A warning about the support webhook is expected without local support routing.

## 2. Run Protected Notes with both SDKs

Create and activate a Python 3.11 or newer virtual environment from the repository root.

~~~sh
python -m venv .aurels/venv
source .aurels/venv/bin/activate
~~~

On PowerShell, use `.aurels/venv/Scripts/Activate.ps1` in place of the `source` command. You can also set `AURELS_EXAMPLE_PYTHON` to the virtual environment interpreter and use that path for `pip`.

~~~sh
python -m pip --isolated install --index-url https://pypi.org/simple/ aurels-control-plane==0.1.0
npm run aurels -- test --scenario protected-notes --dir .aurels/protected-notes
npm run aurels -- report --dir .aurels/protected-notes
~~~

The live Action Checks scenario provisions the local workspace, then creates a dedicated agent, operator key and two active policies for each SDK. Each agent attempts two calls to `notes.append`.

| Case | Stored decision | Resulting file |
| --- | --- | --- |
| Local note | `ALLOW` | The SDK claims the permit and the handler writes one note. |
| External destination label | `BLOCK` | The note stays unchanged. |

Action Checks verifies the four persisted decisions and the workspace audit chain. It exits nonzero on a failed check and writes `.aurels/protected-notes/report.json` and `report.md` with expected and observed results. Community CI runs the same command with the published SDKs and uploads both reports as `protected-notes-action-checks`. Rerun the test to check fresh decisions. Each run registers new fixture agents, and the verified event count is for the whole local workspace.

For the TypeScript demo on its own, run `npm run community:demo`. Run `npm run community:demo -- --python` to use both clients and print the report to the terminal.

## 3. View the decisions

Open [Aurels sign-in](http://localhost:54900/auth/login), request a secure link for `owner-community@aurels.test`, and open the newest message in the [local mail inbox](http://127.0.0.1:54923). Use the per-agent decision links printed by the test to inspect the stored events and export evidence. For an offset installation, use the dashboard and inbox URLs printed in the terminal. The fixture account and inbox are for the loopback-only development profile.

## Connect your own agent

1. Create a dedicated operator key under **Workspace → API Keys**. Save the raw key in the trusted runner's credential store. Choose it in **Agents → Register agent** and use the exact registered agent ID in your integration.
2. Stage a precise allow rule for the agent, tool, and operation, then inspect and activate it. Add a block or review rule for more sensitive cases. Use a separate personal operator session for human approval. Follow the [Control Plane runbook](CONTROL_PLANE.md) for the browser workflow.
3. Put the SDK in a trusted process that owns dispatch and tool credentials. Expose only approved tool names and dispatch using the inspected arguments supplied to the callback. See [SDK and API contracts](COMMUNITY_API.md) for TypeScript, Python, and plain HTTP.

For a separate agent project, use `npm install @adamguerin/sdk@0.1.0` or `python -m pip install aurels-control-plane==0.1.0`. The TypeScript import is `@adamguerin/sdk` and the Python import is `aurels_control_plane`.

## Operate the local installation

| Command | Result |
| --- | --- |
| `npm run community:status` | Authenticated readiness checks for the permit runtime and data dependencies. |
| `npm run community:migrate` | Apply pending repository migrations to this local database. |
| `npm run community:down` | Stop this installation while keeping its database volume and secrets. |
| `npm run community:up` | Start again with the same installation and apply pending migrations. |

Application liveness is available at `/api/health`. Readiness is authenticated by `CRON_SECRET` and checks the real data services. The local secrets and configuration are typically under `%LOCALAPPDATA%\Aurels\community` on Windows, or `$XDG_DATA_HOME/Aurels/community` (default `~/.local/share/Aurels/community`) on other hosts. Set `AURELS_COMMUNITY_DIR` to select a different private directory. Keep it outside shared or synced folders.

When the defaults are in use, set `AURELS_COMMUNITY_PORT_OFFSET` on the first startup with a new installation directory. For example, an offset of 400 uses app port 55300, Supabase API 55321, database 55322 and local mail 55323. Leave the shadow database port 55320 free as well. The offset is saved with the installation. All endpoints remain on loopback.

The [self-hosting runbook](COMMUNITY_OPERATIONS.md) covers private deployment configuration, dependencies, backups and recovery.
