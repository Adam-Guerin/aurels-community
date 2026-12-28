# Canonical customer integration contract — current candidate

18 October 2026. **Recommended direction: version-1 authorization plus action-bound execution permits, using the existing private TypeScript source SDK `packages/sdk` 0.1.0.** This document identifies existing interfaces and target consolidation gaps; it does not claim that a new universal protocol or generated adapter layer has been implemented.

## Existing wire contract and boundary

`POST /api/v1/authorize` accepts `AuthorizationRequestSchema` in `lib/aurels/types.ts`: optional `request_id`/timestamp, agent, optional actor, action provider/operation/category/resource/parameters, and optional context. Real deployments require an operator API key registered to the requested agent. Server registry values override environment/trust claims. Human review uses a personal operator/admin session; agent credentials cannot resolve it. Authentication/tenant scope is server-derived. Actor/delegation/provenance assertions must not be promoted to authenticated identity.

Decisions are `ALLOW`, `BLOCK`, `REQUIRE_APPROVAL`, with risk, reasons, matched policies, audit ID and policy version; allow may carry `execution_permit`, review an `approval_id`. The SDK's real methods are `authorize`, `protect`, `wrap`, `verifyPermit`, `getApproval`, `waitForApproval`. `protect` snapshots arguments, authorizes, waits for review when required, consumes a permit, then invokes its callback with the immutable bound request.

`POST /api/v1/permits/verify` is **consuming**, despite its name. It rechecks key/agent binding, policy epoch, signature, scope and expiry, then conditionally consumes an unused permit. A trusted executor must refuse dispatch on missing permit, invalid/unknown response, unresolved/denied review, unavailable dependency, expiry, policy revocation or replay. Default permit lifetime is 30 seconds. No transaction spans this consumption and an external provider effect.

## Canonical domain mapping and unfinished work

| Concept | Current representation | Constraint / remaining consolidation |
| --- | --- | --- |
| Action identity | Tenant-scoped `request_id`; separate audit/permit IDs | Exact retry retains identical security input; changed input conflicts. New request ID is not provider business idempotency. |
| Agent | Registered agent ID bound to API key | Server owns security claims; generic legacy identity remains weaker. |
| Actor | Server session audit principal; optional request actor | Request actor is not authenticated proposer provenance. |
| Resource and operation | `provider`, `operation`, `category`, optional `resource` | Trusted adapter must normalize every claimed provider method/argument variant. |
| Arguments | Strict JSON snapshot and canonical action hash | Execute supplied snapshot only; closures/custom mappings remain trusted code. |
| Policy context | Context plus server policies/epoch | Caller metadata/trust booleans do not attest origin; durable consistent history remains open. |
| Decision/review | Uppercase decision plus approval ID | Generic review does not automatically create this approval. |
| Permit | Signed tenant/agent/request/action/audience/policy/expiry/nonce artifact | Keep opaque; consume once before dispatch; never expose signing secrets. |
| Outcome | Separate reported generic telemetry; callback result currently returned to caller | Canonical durable pending/succeeded/failed/rejected/unknown receipt and automatic permit-SDK reporting are not implemented. |
| Correlation | Request, audit/decision, approval, permit and host action IDs | Future receipt must preserve exact IDs and provider evidence; missing telemetry stays unknown. |

## Compatibility matrix

| Existing protocol | Behavior retained | Translation limits |
| --- | --- | --- |
| Payment `/api/v1/verify` | `allow` / `flag` / `block`, payment-specific policies and signed decision evidence | No permit or payment effect; caller must enforce. Payment constraints cannot simply be copied to arbitrary tools. |
| Generic `/api/v1/actions/evaluate`, version `1` | `allow` / `block` / `require_approval` plus rewrite/quarantine vocabulary | Host must enforce; no shared durable review ID or automatic permit. Optional models can only restrict mandatory deterministic controls. |
| Independent evaluator | Generic-compatible allow/legacy flag/block | No cloud control plane or permit service; fixture protocol acceptance is not model accuracy. |
| Framework/native/MCP adapters | Existing supported guarded dispatch retained | Pin verified host versions and inspect exact path/mode; disabled hooks/direct servers/unwrapped methods are outside coverage. |

Explicit versioned protocol adapters and shared generated schemas remain backlog items. Do not rename a legacy allow verdict into a permit or treat review as permission. Existing APIs are preserved. The R06 compatibility tightening rejects invalid/over-limit policy lists and lossy direct-call arguments; API version remains 1, and this refusal change must be communicated when releasing.

## Timeout, retry and uncertain-effect semantics

The permit SDK now aborts each API exchange, including body reads, after a configurable deadline (10 seconds by default). Approval polling keeps its existing wait behavior and each status request is bounded. Retry authorization with the same complete security input and ID. Reconcile an uncertain provider effect with its original operation reference before retrying. A consumed permit records the release of dispatch, with the provider outcome still unknown until evidence arrives. See the [P0 enforcement increment](P0_ENFORCEMENT.md) for the guarded executor, migration, and verified boundaries.
