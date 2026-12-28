# Contributing to Aurels

Use Node.js 22.23 or newer in the Node 22 line. From the source checkout, run `npm ci`, `npm run test:action-checks` and the [synthetic CRM quickstart](examples/tenant-crm/README.md).

For changes in the full application, run `npm run type-check` and the relevant Community acceptance checks. Changes that affect database access or authorization persistence should also run the disposable PostgreSQL suites listed in the Community operations guide. Changes to the action checks should describe their effect on tool invocation, output and resulting state.

Use synthetic data in examples and evidence. Keep secrets, customer details, session transcripts and deployment settings outside contributions. Report vulnerabilities privately using [SECURITY.md](SECURITY.md). Contributions to the Community server are submitted under [AGPL-3.0-only](LICENSE), subject to existing grants described in [NOTICE](NOTICE).
