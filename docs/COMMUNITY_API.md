# Aurels Community SDK and API contracts

The signed-permit API is framework-agnostic. Use the API schema at `GET /api/openapi` and the hosted application's `/api-reference` on your installation.

| Operation | Contract |
| --- | --- |
| `POST /api/v1/agents` | Administrator registers an exact agent ID and active operator key ID. Use `If-None-Match: *` for create-only registration. |
| `POST /api/v1/policies/stages` | Administrator stages a policy. Activate it explicitly using `POST /api/v1/policies/stages/{id}/activate`. Staging alone cannot change decisions. |
| `POST /api/v1/authorize` | Bound operator key proposes an action. Reuse the request ID only for the same input. A successful response is ALLOW, REQUIRE_APPROVAL, or BLOCK. It carries the audit ID. |
| `GET /api/v1/approvals/{id}` | Original bound key polls its review. A separate verified workspace operator or administrator resolves it. Reviewer responses omit signed permits. |
| `POST /api/v1/permits/verify` | Submit the exact request and signed permit as the bound executor. Dispatch only after the API confirms `valid: true`. This call consumes the permit. |
| `GET /api/v1/audit?agent_id=...` | Scoped workspace audit timeline with exact agent filtering. |
| `GET /api/v1/audit/events/{id}?format=evidence` | Download a single projected evidence record without tool arguments or permit bytes. |
| `POST /api/v1/audit/verify` | Verify the persisted workspace chain on the server. |

An `ALLOW` or approval is permission to request the one-time claim. The executor owns provider credentials, the real arguments and the dispatch channel. If a claim or provider operation times out, reconcile the possible effect before retrying a business operation. The SDK does not retry side effects. An unwrapped provider call remains outside this boundary.

## TypeScript

Install the public client with `npm install @adamguerin/sdk@0.1.0` in an agent project using Node.js 22 or later. The [Protected Notes quickstart](COMMUNITY_QUICKSTART.md) shows a live Community check.

```ts
import { Aurels, createGuardedExecutor } from "@adamguerin/sdk";

const client = new Aurels({
  apiKey: process.env.AURELS_API_KEY!,
  baseUrl: process.env.AURELS_API_URL!,
});

const dispatch = createGuardedExecutor(client, { id: "registered-agent" }, {
  read: {
    provider: "local",
    operation: "notes.read",
    category: "read",
    perform: async ({ noteId }) => notes.read(String(noteId)),
  },
});

await dispatch("read", { noteId: "report-1" });
```

Here `notes` is the operator's trusted, preconfigured tool implementation. The guarded executor requires an explicit matching allow rule. The repository copy under `packages/sdk` remains available to source consumers.

## Python

Install the public client with `python -m pip install aurels-control-plane==0.1.0` in a Python 3.11 or later virtual environment. The SDK has zero third-party runtime dependencies.

```python
import os
from aurels_control_plane import Aurels

client = Aurels(os.environ["AURELS_API_KEY"], os.environ["AURELS_API_URL"])
result = client.protect(
    {
        "agent": {"id": "registered-agent"},
        "action": {
            "provider": "local",
            "operation": "notes.read",
            "category": "read",
            "parameters": {"noteId": "report-1"},
        },
    },
    lambda parameters: notes.read(parameters["noteId"]),
)
```

Python polling is bounded and transport calls use a socket timeout. The client rejects redirects, requires an explicit matching allow, and refuses dispatch if the permit or claim response is missing. Use the callback parameters for the provider call.

## MCP and local evaluation

The adjacent Aurels Plugins repository contains the MCP stdio proxy. Its permit mode uses the same Auth/permit endpoints, requires a bound operator key, and covers calls routed through that proxy. Read its source instructions for `AURELS_MCP_EXECUTION_PERMITS`, exact tool mappings and upstream process custody. The evaluator can run against local Ollama or compatible inference, and it does not issue durable execution permits. Use the Community control plane for permits, durable approval and evidence. [MCP proxy](https://github.com/Adam-Guerin/aurels-plugins/tree/main/plugins/aurels-integrations/integrations/mcp) · [Local evaluator](https://github.com/Adam-Guerin/aurels-plugins/tree/main/plugins/aurels-evaluator)
