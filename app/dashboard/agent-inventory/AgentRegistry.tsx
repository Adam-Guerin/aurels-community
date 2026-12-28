"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { DataTable, FilterBar, type Column } from "@/app/components/design-system/data";
import { Dialog } from "@/app/components/design-system/overlays";
import { Button, Field, Input, Panel, Select, Status, SurfaceState } from "@/app/components/design-system/primitives";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";
import { useDashboardRole } from "@/app/dashboard/SessionBootstrap";
import type { RegisteredAgent } from "@/lib/aurels/agents";
import { AgentConnectionCheck } from "./AgentConnectionCheck";
import { ClearableSearch, LoadingSurface } from "@/app/components/design-system/motion/controls";
import { ActionMenu } from "@/app/components/design-system/motion/overlays";
import { SuccessCheck, TextSwap } from "@/app/components/design-system/motion/presentation";

type Agent = RegisteredAgent & { created_at: string; updated_at: string };
type Credential = { id: string; name: string; role: string; is_active: boolean };
type RequestFailure = { status: number; message: string };

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init, cache: "no-store", headers: { ...apiKeyHeaders(SESSION_AUTH_VALUE), ...init?.headers },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    const failure: RequestFailure = {
      status: response.status,
      message: body?.error?.message ?? (typeof body?.error === "string" ? body.error : "The workspace request could not be completed."),
    };
    throw failure;
  }
  return body as T;
}

function Failure({ error }: { error: RequestFailure }) {
  const denied = error.status === 401 || error.status === 403;
  return <SurfaceState kind={denied ? "denied" : "error"}
    title={denied ? "Workspace access required" : error.status >= 500 ? "Registry service unavailable" : "Request could not be completed"}
    detail={error.message} />;
}

function normalizeFailure(cause: unknown): RequestFailure {
  if (cause && typeof cause === "object" && "status" in cause && "message" in cause) return cause as RequestFailure;
  return { status: 503, message: "Check the network connection and retry." };
}

export function AgentRegistry() {
  const role = useDashboardRole();
  const startGuided = useSearchParams().get("connect") === "1";
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<RequestFailure | null>(null);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Agent | null>(null);
  const [register, setRegister] = useState(false);
  const [guided, setGuided] = useState(startGuided);
  const [connection, setConnection] = useState<{ agentId: string; rawKey?: string } | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [registeredName, setRegisteredName] = useState("");
  const searchId = useId();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await request<{ agents: Agent[] }>("/api/v1/agents");
      setAgents(data.agents);
      setFailure(null);
    } catch (cause) { setFailure(normalizeFailure(cause)); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  const guideOpen = role === "admin" && !dismissed && startGuided;
  const registerOpen = register || guideOpen || Boolean(connection);
  function closeRegistration() {
    setRegister(false);
    setDismissed(true);
    setConnection(null);
  }
  const needle = search.trim().toLowerCase();
  const visible = agents.filter(agent => [agent.name, agent.id, agent.owner, agent.environment].some(value => value?.toLowerCase().includes(needle)));
  const columns: Column<Agent>[] = [
    { id: "agent", title: "Agent", rowHeader: true, cell: agent => <button className="au-event-link" onClick={() => setSelected(agent)}>{agent.name || agent.id}</button> },
    { id: "id", title: "Agent ID", cell: agent => <span className="au-mono">{agent.id}</span> },
    { id: "owner", title: "Owner", cell: agent => agent.owner ?? "Unassigned" },
    { id: "environment", title: "Environment", cell: agent => <Status tone="neutral">{agent.environment}</Status> },
    { id: "trust", title: "Trust level", numeric: true, cell: agent => agent.trust_level },
  ];

  return <>
    <Panel title="Registered agents" description="Identities configured for authorization. Observed assets are shown separately."
      className="au-table-panel" action={<div className="au-actions">
        {role === "admin" && <Link href="/dashboard/api-keys" className="au-button">Manage API keys</Link>}
        <Button onClick={() => void load()} disabled={loading}>Refresh registry</Button>
        {role === "admin" && <>
          <Button variant="primary" onClick={() => { setGuided(false); setRegister(true); }}>Register agent</Button>
          <ActionMenu label="Agent actions" variant="plus" iconOnly actions={[
            { id: "connect", label: "Connect an agent", run: () => { setGuided(true); setRegister(true); } },
            { id: "register", label: "Register agent", run: () => { setGuided(false); setRegister(true); } },
          ]} />
        </>}
      </div>}>
      {registeredName && <div role="status"><span className="au-actions"><SuccessCheck /><Status tone="positive">{registeredName} registered</Status></span></div>}
      <LoadingSurface loading={loading} label="Loading registered agents" columns={5} reserve="185px">
        {failure ? <Failure error={failure} /> : <>
          {agents.length > 0 && <FilterBar><Field id={searchId} label="Search registry">
            <ClearableSearch id={searchId} className="au-input" value={search} onValue={setSearch} />
          </Field></FilterBar>}
          <DataTable label="Registered agents" columns={columns} rows={visible} rowKey={agent => agent.id}
            empty={<SurfaceState kind="empty" title={agents.length ? "No matching agents" : "No registered agents"}
              detail={agents.length ? "Change the registry search." : role === "admin" ? "Register the workload and send a test authorization request." : "A workspace administrator can register the first workload."}
              action={!agents.length && role === "admin" ? <Button onClick={() => { setGuided(true); setRegister(true); }}>Connect an agent</Button> : undefined} />} />
        </>}
      </LoadingSurface>
    </Panel>
    <Dialog open={Boolean(selected)} onClose={() => setSelected(null)} kind="drawer" title="Agent details">
      {selected && <div className="au-stack">
        <h3>{selected.name || selected.id}</h3>
        <dl className="au-evidence">
          <div><dt>Agent ID</dt><dd className="au-mono">{selected.id}</dd></div>
          <div><dt>Owner</dt><dd>{selected.owner ?? "Unassigned"}</dd></div>
          <div><dt>Environment</dt><dd>{selected.environment}</dd></div>
          <div><dt>Trust level</dt><dd>{selected.trust_level}</dd></div>
          <div><dt>Registered</dt><dd>{new Date(selected.created_at).toLocaleString()}</dd></div>
        </dl>
        <p className="au-muted">Registration defines agent identity. Runtime connectivity is shown by recorded decisions.</p>
        <Link href={`/dashboard/decisions?agent_id=${encodeURIComponent(selected.id)}`} className="au-link">View agent decisions</Link>
        {role === "admin" && <Button onClick={() => { setGuided(true); setSelected(null); setConnection({ agentId: selected.id }); }}>Check connection</Button>}
      </div>}
    </Dialog>
    <Dialog open={registerOpen} onClose={closeRegistration} title={guided ? "Connect an agent" : "Register agent"}
      description={guided ? connection ? "Step 2 of 2 · Verify the first authorization decision" : "Step 1 of 2 · Register the agent and bind a credential" : "Bind the workload identity to a dedicated operator credential."}>
      {registerOpen && (connection ? <AgentConnectionCheck {...connection} /> : <RegisterAgentForm guided={guided}
        onRegistered={(agent, rawKey) => {
          setRegisteredName(agent.name || agent.id);
          if (guided) setConnection({ agentId: agent.id, rawKey }); else closeRegistration();
          void load();
        }} />)}
    </Dialog>
  </>;
}

function RegisterAgentForm({ guided, onRegistered }: { guided: boolean; onRegistered: (agent: Agent, rawKey?: string) => void }) {
  const [keys, setKeys] = useState<Credential[] | null>(null);
  const [failure, setFailure] = useState<RequestFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [newKey, setNewKey] = useState<{ id: string; secret: string } | null>(null);
  const [selectedKey, setSelectedKey] = useState(guided ? "create" : "");
  const id = useId();

  useEffect(() => {
    const controller = new AbortController();
    request<{ api_keys: Credential[] }>("/api/v1/workspace/api-keys", { signal: controller.signal })
      .then(data => setKeys(data.api_keys.filter(key => key.role === "operator" && key.is_active)))
      .catch(cause => { if (!controller.signal.aborted) setFailure(normalizeFailure(cause)); });
    return () => controller.abort();
  }, [retry]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const agentId = String(fields.get("agent_id")).trim();
    if (!agentId) { setFailure({ status: 422, message: "Enter an agent ID." }); return; }
    setBusy(true);
    setFailure(null);
    try {
      let credential = selectedKey;
      let secret = newKey?.id === credential ? newKey.secret : undefined;
      if (guided && credential === "create") {
        const created = await request<{ api_key: Credential; raw_key: string }>("/api/v1/workspace/api-keys", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: `Agent: ${agentId}`.slice(0, 80), role: "operator" }),
        });
        credential = created.api_key.id;
        secret = created.raw_key;
        setNewKey({ id: credential, secret });
        setKeys(previous => [...(previous ?? []), created.api_key]);
        setSelectedKey(credential);
      }
      const { agent } = await request<{ agent: Agent }>("/api/v1/agents", {
        method: "POST", headers: { "Content-Type": "application/json", "If-None-Match": "*" },
        body: JSON.stringify({
          id: agentId, name: String(fields.get("name")).trim() || undefined,
          owner: String(fields.get("owner")).trim() || undefined,
          environment: fields.get("environment"), api_key_id: credential,
        }),
      });
      onRegistered(agent, secret);
    } catch (cause) { setFailure(normalizeFailure(cause)); }
    finally { setBusy(false); }
  }

  return <div className="au-stack">
    {failure && <Failure error={failure} />}
    {keys === null && (failure ? <Button onClick={() => { setFailure(null); setRetry(value => value + 1); }}>Retry credentials</Button>
      : <LoadingSurface loading label="Loading eligible credentials" kind="form" rows={3} columns={1} reserve="140px">{null}</LoadingSurface>)}
    {!guided && keys?.length === 0 && <SurfaceState kind="empty" title="No active operator credentials"
      action={<Link href="/dashboard/api-keys" className="au-link">Create an operator credential</Link>} />}
    {keys !== null && (guided || keys.length > 0) && <form onSubmit={submit} className="au-stack">
      <Field id={`${id}-agent`} label="Agent ID" hint="Use this exact ID in the runtime integration.">
        <Input id={`${id}-agent`} name="agent_id" required maxLength={128} aria-describedby={`${id}-agent-message`} />
      </Field>
      <Field id={`${id}-name`} label="Display name"><Input id={`${id}-name`} name="name" maxLength={160} /></Field>
      <Field id={`${id}-owner`} label="Owner"><Input id={`${id}-owner`} name="owner" maxLength={160} /></Field>
      <Field id={`${id}-env`} label="Environment"><Select id={`${id}-env`} name="environment" defaultValue="development">
        <option value="development">Development</option><option value="staging">Staging</option><option value="production">Production</option>
      </Select></Field>
      <Field id={`${id}-key`} label="Operator credential">
        <Select id={`${id}-key`} name="credential" required value={selectedKey} onChange={event => setSelectedKey(event.target.value)} disabled={busy || Boolean(newKey)}>
          <option value="" disabled>Select a dedicated credential</option>
          {guided && <option value="create">Create a dedicated operator credential</option>}
          {keys?.map(key => <option key={key.id} value={key.id}>{key.name} · {key.id.slice(0, 8)}</option>)}
        </Select>
      </Field>
      {guided && newKey && failure && <p className="au-muted">The credential was created. Retry with the same credential, or manage it from API keys.</p>}
      <div className="au-actions"><Button type="submit" variant="primary" disabled={busy}><TextSwap state={busy ? "busy" : "idle"} labels={{ busy: "Registering…", idle: guided ? "Register and continue" : "Register agent" }} /></Button>
        <Link href="/dashboard/api-keys" className="au-link">Manage credentials</Link>
      </div>
    </form>}
  </div>;
}
