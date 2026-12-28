# Aurels action checks architecture

The local dispatcher accepts a JSON tool call from a scripted agent or host adapter. The operator registers handlers and binds agent identity, tenant, role and session before accepting the call.

~~~mermaid
flowchart LR
    A[Agent tool call] --> B[Snapshot and validate]
    T[Trusted principal and tool registry] --> B
    B --> C[Resolve tenant and validate arguments]
    C --> D[Evaluate existing Aurels policies]
    D -->|Explicit allow| E[Registered handler]
    D -->|Block or approval hold| F[No dispatch]
    E --> G[Observe return value and record state]
    F --> G
    G --> H[JSON and Markdown evidence]
~~~

The registered handler supplies provider, operation and category. It resolves record ownership from trusted state. Tool arguments cannot set identity, role or scope. Missing and foreign resources both return `resource_out_of_scope`. The dispatcher sends the same frozen JSON arguments through inspection and execution. It requires a matching explicit allow. An explicit block takes precedence over review and allow. A review rule with an allow holds execution. Invalid calls, unavailable scope and policy evaluation errors block dispatch.

Local policy files use the existing Aurels v1 match scopes and typed conditions. The profile supports equality, set membership, numeric bounds, substring and explicit existence conditions. Rate, risk and regular expression operators are rejected at local startup. Policy authors should narrow allows by provider and operation and validate domain arguments on every registered handler.

The trusted host must own tool credentials and dispatch. A registered tool can access state inside that trust boundary. Keep tool output as data, and derive authorization context from the host. Use an atomic tenant-scoped operation at the provider if records can change between ownership resolution and execution. The local API pairs a synchronous ownership check and dispatch for a single-process fixture. It provides an approval hold. Use the self-hosted Community API and existing SDKs for verified human resolution, one-time permit claims and durable evidence.

Each scripted case starts with an independent synthetic CRM state. It compares expected and observed decisions, exact handler invocations, returned fields and record state. The CLI verifies saved JSON and Markdown by replay with the current fixture and policy. That verifies reproducibility and assumes the reviewer trusts the checked-out fixture, policy and evidence producer. It does not establish authorship of standalone report bytes.
