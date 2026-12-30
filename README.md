# Aurels Community

Aurels Community is a self-hosted control plane for agent actions. Register agent credentials, stage and activate deterministic policies, review actions as a human operator and inspect the durable decision trail. A trusted runner uses the TypeScript or Python SDK to claim an execution permit before invoking its tool.

## Run locally

Install Node.js 22.23 or later on the Node 22 line, Docker Engine 28 or newer and Supabase CLI 2.65.5. Start Docker, [check the local ports](docs/COMMUNITY_QUICKSTART.md#1-start-community), and run the TypeScript Protected Notes demo:

~~~sh
npm ci
npm run community:up
npm run community:demo
~~~

The demo uses the published TypeScript SDK against the running control plane. One permitted file write executes, a denied write leaves the file unchanged, and the app verifies the corresponding stored audit records. The local services bind to loopback. No hosted account, model or API credentials are required. Initial installation fetches container images and npm dependencies.

Open [the local dashboard](http://localhost:54900/dashboard) to register agents, manage API keys and members, stage policies, review pending actions and verify decisions. Follow the [Protected Notes quickstart](docs/COMMUNITY_QUICKSTART.md) to run both published SDKs with Action Checks, read the evidence and sign in with the local inbox.

- [SDK and API contracts](docs/COMMUNITY_API.md)
- [Control plane workflow and acceptance test](docs/CONTROL_PLANE.md)
- [Self-hosting and operations](docs/COMMUNITY_OPERATIONS.md)
- [Run the standalone CRM checks](examples/tenant-crm/README.md)

The runner owns the tool credentials and dispatch boundary. The control plane records permission to dispatch. Provider delivery and resulting business effects require separate evidence.

## License and corresponding source

The Community server distribution is licensed under [AGPL-3.0-only](LICENSE). [NOTICE](NOTICE) records the source scope and preserves existing Apache-2.0 grants for shared files.

When you deploy a modified server covered by the AGPL, offer its users the corresponding source for the version they are using. See the [operations guide](docs/COMMUNITY_OPERATIONS.md#corresponding-source).
