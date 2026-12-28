# Aurels Control Plane

## Workspace to audit evidence

| Step | Surface | Authority |
| --- | --- | --- |
| Create a workspace | `/onboarding/workspace` | The installation operator enrolls a verified email address. Supabase Auth validates the identity. The provision RPC creates the workspace, first membership and administrator credential together. |
| Connect an agent | **Workspace → API Keys**, then **Agents → Register agent** | Create a dedicated operator credential for the trusted executor. Key material is shown once. Register its ID and the runtime's exact agent ID. The creation form refuses to replace an existing key binding. |
| Inspect inventory | **Agents** | Registration and observations use separate data sources. Observed relationships show their source, target, relationship and last-seen time. An observation cannot create an authorized identity. |
| Define a policy | **Policies → New policy** | Set an explicit allow for the approved agent operation. Add a more restrictive review rule for cases that need human approval. Stage and review the candidate before activating it. |
| Authorize and dispatch | TypeScript SDK `createGuardedExecutor` | A trusted runtime binds immutable arguments, obtains a decision and consumes the signed permit before invoking its registered handler. Keep agent and tool credentials in the trusted runtime. |
| Handle review | **Approvals** | A personal operator or admin reviews the action. The original bound credential polls and claims the release. Agent and service credentials cannot resolve the review. |
| Inspect the trail | **Agents → agent details → View agent decisions** | The server filters the decision list by the exact agent ID and current workspace. Open the evidence record to verify the workspace chain or export the selected authorization evidence. |
| Inspect operations | **Activity**, **Workspaces → Deployment operations** | Live updates poll the latest page while visible. Operational checks come from persisted workspace records. Attested residence, custody and deployment enrollment require additional implementation. |

The downloaded JSON is a projection for handling an individual record. It contains correlation IDs, matched policies and stored hashes, and omits raw action arguments and permit material. Use the Control Plane's **Verify chain** action to verify the stored audit bytes. A permit claim establishes release to the registered handler. Provider delivery, effects and crash recovery require their own evidence.

Protected notes (`local` / `notes.append`) require a matching `ALLOW` policy on the server. A matching review rule can add a human approval step, and a matching block still prevents execution. Apply `20261213120000_protected_notes_explicit_allow.sql` to enforce this requirement when issuing and claiming permits for this operation.

Audit lists, decision details, evidence downloads and approval lists omit raw request parameters, context and actor fields. An active human workspace admin can request a single original request with `GET /api/v1/audit/events/{id}?format=raw` using a personal dashboard session. That response omits signed permits and authorization tokens. The review projection continues to show permitted fields to authorized human reviewers.

## Enable controlled workspace creation

Apply the repository migrations to the intended non-production database first. The migrations resolving `pgcrypto` and reviewer permissions are prerequisites on a Supabase installation. They retain the hash format and keep the service role from gaining direct Auth-table access. The reviewer eligibility function is private, accepts the workspace and user IDs, locks matching authority rows and only returns eligibility.

Configure the Aurels server with `AURELS_SELF_SERVE_ENABLED=true` and `AURELS_WORKSPACE_PROVISIONING_EMAILS` containing a comma-separated list of explicitly enrolled addresses. A user must authenticate with confirmed Supabase Auth credentials. The installation should configure Auth enrollment and rate limits for its exposed ingress. Leaving either Aurels setting blank disables the provisioning route. API-key creation, policies and agent registration still require workspace administrator authority.

## Repeat the end-to-end test

1. Use a disposable local Supabase project with Postgres, Auth, PostgREST and its API gateway. Apply every Aurels migration. Use a fresh local database or a fresh enrolled email and rate-limit window for each run.
2. Start Aurels on loopback with the matching local Supabase URL and keys, distinct `AURELS_SECRET`, `AURELS_PERMIT_SIGNING_SECRET` and `DASHBOARD_SESSION_SECRET` values, the enrollment variables above, and `AURELS_RATE_LIMIT_BACKEND=supabase`. Set `ALLOWED_ORIGINS` to the Aurels loopback origin used by the browser.
3. Set `AURELS_E2E_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `AURELS_E2E_OWNER_EMAIL` in the test process. Both URLs must use loopback HTTP on `localhost` or `127.0.0.1`. Use the origin that Aurels recognizes for browser requests. The supplied email must be enrolled in Aurels and unused in the disposable Auth instance.
4. Install Playwright Chromium with `npx playwright install chromium` or set `AURELS_E2E_BROWSER_CHANNEL=chrome` to use local Chrome. Run `npm run test:e2e:control-plane`. Set `AURELS_E2E_SCREENSHOTS` to save browser captures.

The test creates confirmed local identities with Supabase Auth administration, then uses their real token sessions. It calls the Aurels provisioning API, registers the runtime and stages a policy in the browser, and runs a guarded action that writes a note to a disposable local file. It verifies that a second protected note is absent before an independent browser approval and present after the bound permit claim. The application, Auth, REST API, database and browser are real. Email delivery and external providers are outside this test.

The session exchange limits verified accounts using their Auth user IDs. When Aurels receives trusted ingress metadata it also applies client rate limits before Auth verification. Self-hosted operators should configure ingress limits for unauthenticated traffic.

## Acceptance criteria

- An administrator can open **Connect an agent**, create or select an operator credential, register the agent and submit a connection check. The check records a real authorization decision, leaves any permit unclaimed and opens the decision in the inspector. Runtime credentials are shown once.
- In **Approvals**, a personal reviewer sees the registered agent, proposed operation, safe parameter values and policy context. The dashboard requires a justification for either outcome and records it in decision history and the hashed audit event. The database migration must be applied before rolling out this dashboard. Existing API callers can still resolve without a rationale.
- **New policy** can start from an intent and a specific provider and operation. The example is prefilled with the selected scope. Simulating the draft leaves live policy unchanged. Staging and activation remain separate actions.
- The decision inspector follows one authorization from proposal through human review and permit claim. The inspector labels external execution as unknown when it has no linked provider result. A recorded claim establishes dispatch authorization only.

The overview is a summary of four linked counts. Agents observed, decisions and blocks use the selected authorization window. Pending approvals count unresolved requests across the workspace and stay independent of that window. An unavailable queue displays an unavailable value and message. The browser test verifies the count falls from one to zero after a separate reviewer acts.

- An unenrolled account cannot create a workspace. An enrolled, confirmed account can create one. Duplicate provision calls do not create a second membership or credential.
- Registering a duplicate agent ID or binding returns a precondition failure and leaves the original registration intact. The list contains no credential material.
- Browser activation of a staged review policy changes decisions for matching requests. A machine credential cannot approve its own request. No protected tool effect occurs while pending.
- The originating runtime can execute the reviewed action after a successful claim. An anonymous requester cannot export the related evidence. An authenticated workspace reader can filter decisions per agent, verify the stored chain and download the projected record.
- The topology shows persisted observations and freshness separately from the registry. Live activity refreshes while visible. Operations distinguishes failing checks from unavailable checks and labels attestation availability.

The [canonical integration contract](CANONICAL_INTEGRATION_CONTRACT.md) describes the current v1 permit semantics and the remaining work on execution outcomes.
