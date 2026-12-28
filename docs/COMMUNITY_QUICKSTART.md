# Aurels Community quickstart

Run a registered agent, stage its policies, and watch one file write run and another stay blocked. Everything runs locally using Aurels, Supabase Auth, PostgREST and Postgres. The example uses a fixed tool and needs neither a hosted model nor an Aurels account.

## Run the example

Use a checkout containing the application and migrations. Install Node.js 22, Docker Engine 28 or newer with Linux containers, and [Supabase CLI 2.65.5](https://github.com/supabase/cli/releases/tag/v2.65.5). Start Docker and leave TCP ports 54900, 54921, 54922, and 54923 free. The launcher uses the CLI's local container images. Internet access is required for the initial image and npm downloads and the current application's font build.

From the repository root, run:

```sh
npm run community:up
npm run community:demo
```

The first command creates a private local installation directory, generates distinct application secrets, starts the loopback services, applies pending SQL migrations, builds the application image, and checks readiness. The script does not read the repository's `.env`. It uses the current directory only for source and migrations. It stops on readiness failure. A warning about the support webhook is expected in a local installation without support routing.

The second command creates an enrolled fixture identity in local Auth and uses the real workspace provisioning and session APIs. It creates a dedicated operator credential, registers the agent, stages and activates two rules, and calls the application through the TypeScript SDK. A real file is written only after an `ALLOW` and a successful one-time permit claim. The blocked write is checked against the actual file. The command verifies the persisted audit chain and prints the decision link. Each demo run adds a new agent and policy pair to its local workspace.

Expected results:

```text
ALLOW  · permit claimed before the real file write
BLOCK  · external destination rejected; no second write
Audit  · 2 workspace events verified …
```

Open [Aurels sign-in](http://localhost:54900/auth/login), request a secure link for `owner-community@aurels.test`, and open the newest message in the [local mail inbox](http://127.0.0.1:54923). Open **Decisions** in the dashboard to inspect the stored event and export its evidence. The local Auth bootstrap and inbox belong to this loopback-only development profile.

## Connect your own agent

1. Create a dedicated operator key under **Workspace → API Keys**. Save the raw key in the trusted runner's credential store. Choose it in **Agents → Register agent** and use the exact registered agent ID in your integration.
2. Stage a precise allow rule for the agent, tool, and operation, then inspect and activate it. Add a block or review rule for more sensitive cases. Use a separate personal operator session for human approval. Follow the [Control Plane runbook](CONTROL_PLANE.md) for the browser workflow.
3. Put the SDK in a trusted process that owns dispatch and tool credentials. Expose only approved tool names and dispatch using the inspected arguments supplied to the callback. See [SDK and API contracts](COMMUNITY_API.md) for TypeScript, Python, and plain HTTP.

The Python path uses standard-library networking at runtime. In a Python 3.11+ virtual environment, install the package from this checkout and verify it against the same local control plane:

```sh
python -m pip install ./packages/sdk-python
npm run community:demo -- --python
```

If the selected interpreter is named differently, set `AURELS_EXAMPLE_PYTHON` to its executable. The example uses the same enrolled fixture, creates a new agent for the run, and repeats the allowed and blocked writes through the installed Python client.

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
