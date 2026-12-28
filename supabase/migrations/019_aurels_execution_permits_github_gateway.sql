-- Durable Aurels authorization state. Tables are service-role only; the API
-- authenticates the workspace before every read or write.
create table if not exists aurels_authorization_requests (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces(id) on delete cascade,
  request_id text not null, action_hash text not null, request jsonb not null, created_at timestamptz not null default now(), unique (workspace_id, request_id)
);
create table if not exists aurels_decisions (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces(id) on delete cascade,
  authorization_request_id uuid not null references aurels_authorization_requests(id) on delete restrict,
  decision text not null check (decision in ('ALLOW', 'BLOCK', 'REQUIRE_APPROVAL')), risk_score integer not null check (risk_score between 0 and 100), response jsonb not null,
  created_at timestamptz not null default now(), unique (workspace_id, authorization_request_id)
);
create table if not exists aurels_agents (
  workspace_id uuid not null references workspaces(id) on delete cascade, id text not null, name text, owner text,
  trust_level integer not null default 50 check (trust_level between 0 and 100), environment text not null default 'development' check (environment in ('development', 'staging', 'production')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), primary key (workspace_id, id)
);
alter table aurels_audit_events add column if not exists authorization_request_id uuid references aurels_authorization_requests(id) on delete restrict;
alter table aurels_audit_events add column if not exists decision_id uuid references aurels_decisions(id) on delete restrict;
create table if not exists aurels_execution_permits (
  id uuid primary key, workspace_id uuid not null references workspaces(id) on delete cascade, agent_id text not null, action_hash text not null,
  nonce uuid not null unique, permit jsonb not null, expires_at timestamptz not null, consumed_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists aurels_execution_permits_active_idx on aurels_execution_permits(workspace_id, expires_at) where consumed_at is null;
alter table aurels_authorization_requests enable row level security;
alter table aurels_decisions enable row level security;
alter table aurels_agents enable row level security;
alter table aurels_execution_permits enable row level security;
create policy "deny all anon" on aurels_authorization_requests for all to anon using (false);
create policy "deny all anon" on aurels_decisions for all to anon using (false);
create policy "deny all anon" on aurels_agents for all to anon using (false);
create policy "deny all anon" on aurels_execution_permits for all to anon using (false);
grant select, insert, update, delete on aurels_authorization_requests, aurels_decisions, aurels_execution_permits, aurels_agents to service_role;

-- A workspace advisory lock makes the request → decision → audit append atomic
-- and serializes each tenant's hash chain without global contention.
create or replace function public.aurels_record_authorization(
  p_workspace_id uuid, p_request_id text, p_action_hash text, p_request jsonb, p_result jsonb, p_audit_id uuid, p_permit jsonb default null
) returns jsonb language plpgsql security invoker set search_path = public as $$
declare v_request_id uuid; v_decision_id uuid; v_sequence bigint; v_previous_hash text; v_hash text; v_existing jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text, 0));
  select d.response into v_existing from aurels_authorization_requests r join aurels_decisions d on d.authorization_request_id = r.id where r.workspace_id = p_workspace_id and r.request_id = p_request_id;
  if found then return v_existing; end if;
  insert into aurels_authorization_requests(workspace_id, request_id, action_hash, request) values (p_workspace_id, p_request_id, p_action_hash, p_request) returning id into v_request_id;
  insert into aurels_decisions(workspace_id, authorization_request_id, decision, risk_score, response) values (p_workspace_id, v_request_id, p_result->>'decision', (p_result->>'risk_score')::integer, p_result) returning id into v_decision_id;
  select coalesce(max(sequence), 0) + 1, coalesce((array_agg(hash order by sequence desc))[1], 'GENESIS') into v_sequence, v_previous_hash from aurels_audit_events where workspace_id = p_workspace_id;
  v_hash := encode(digest(v_previous_hash || jsonb_build_object('id', p_audit_id, 'sequence', v_sequence, 'request', p_request, 'result', p_result)::text, 'sha256'), 'hex');
  insert into aurels_audit_events(id, workspace_id, sequence, request, result, previous_hash, hash, authorization_request_id, decision_id) values (p_audit_id, p_workspace_id, v_sequence, p_request, p_result, v_previous_hash, v_hash, v_request_id, v_decision_id);
  if p_result ? 'approval_id' then
    insert into aurels_approvals(id, workspace_id, audit_event_id, status) values ((p_result->>'approval_id')::uuid, p_workspace_id, p_audit_id, 'PENDING');
  end if;
  if p_permit is not null then insert into aurels_execution_permits(id, workspace_id, agent_id, action_hash, nonce, permit, expires_at) values ((p_permit->>'permit_id')::uuid, p_workspace_id, p_permit->>'agent_id', p_permit->>'action_hash', (p_permit->>'nonce')::uuid, p_permit, (p_permit->>'expires_at')::timestamptz); end if;
  return p_result;
end $$;
revoke all on function public.aurels_record_authorization(uuid, text, text, jsonb, jsonb, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.aurels_record_authorization(uuid, text, text, jsonb, jsonb, uuid, jsonb) to service_role;

create or replace function public.aurels_resolve_approval(
  p_workspace_id uuid, p_approval_id uuid, p_status text, p_actor text, p_permit jsonb default null
) returns jsonb language plpgsql security invoker set search_path = public as $$
declare v_audit aurels_audit_events%rowtype; v_sequence bigint; v_previous_hash text; v_hash text; v_resolved_at timestamptz := now();
begin
  if p_status not in ('APPROVED', 'DENIED') then raise exception 'invalid approval status'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text, 0));
  update aurels_approvals set status = p_status, resolved_by = p_actor, resolved_at = v_resolved_at, authorization_token_hash = case when p_permit is null then null else encode(digest(p_permit::text, 'sha256'), 'hex') end where id = p_approval_id and workspace_id = p_workspace_id and status = 'PENDING' returning audit_event_id into v_audit.id;
  if not found then raise exception 'approval is missing or no longer pending'; end if;
  select * into v_audit from aurels_audit_events where id = v_audit.id and workspace_id = p_workspace_id;
  if p_permit is not null then insert into aurels_execution_permits(id, workspace_id, agent_id, action_hash, nonce, permit, expires_at) values ((p_permit->>'permit_id')::uuid, p_workspace_id, p_permit->>'agent_id', p_permit->>'action_hash', (p_permit->>'nonce')::uuid, p_permit, (p_permit->>'expires_at')::timestamptz); end if;
  select coalesce(max(sequence), 0) + 1, coalesce((array_agg(hash order by sequence desc))[1], 'GENESIS') into v_sequence, v_previous_hash from aurels_audit_events where workspace_id = p_workspace_id;
  v_hash := encode(digest(v_previous_hash || jsonb_build_object('sequence', v_sequence, 'request', v_audit.request, 'result', v_audit.result, 'approval', jsonb_build_object('approval_id', p_approval_id, 'decision', p_status, 'approver', p_actor, 'decided_at', v_resolved_at))::text, 'sha256'), 'hex');
  insert into aurels_audit_events(workspace_id, sequence, request, result, approval, previous_hash, hash) values (p_workspace_id, v_sequence, v_audit.request, v_audit.result, jsonb_build_object('approval_id', p_approval_id, 'decision', p_status, 'approver', p_actor, 'decided_at', v_resolved_at), v_previous_hash, v_hash);
  return jsonb_build_object('id', p_approval_id, 'status', p_status, 'audit_id', v_audit.id, 'resolved_at', v_resolved_at, 'resolved_by', p_actor, 'execution_permit', p_permit);
end $$;
revoke all on function public.aurels_resolve_approval(uuid, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.aurels_resolve_approval(uuid, uuid, text, text, jsonb) to service_role;

create or replace function public.aurels_verify_audit_chain(p_workspace_id uuid)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare v_event aurels_audit_events%rowtype; v_previous text := 'GENESIS'; v_expected text; v_count integer := 0;
begin
  for v_event in select * from aurels_audit_events where workspace_id = p_workspace_id order by sequence loop
    if v_event.previous_hash <> v_previous then return jsonb_build_object('valid', false, 'verified_events', v_count, 'error', 'broken previous hash'); end if;
    if v_event.approval is null then v_expected := encode(digest(v_previous || jsonb_build_object('id', v_event.id, 'sequence', v_event.sequence, 'request', v_event.request, 'result', v_event.result)::text, 'sha256'), 'hex');
    else v_expected := encode(digest(v_previous || jsonb_build_object('sequence', v_event.sequence, 'request', v_event.request, 'result', v_event.result, 'approval', v_event.approval)::text, 'sha256'), 'hex'); end if;
    if v_event.hash <> v_expected then return jsonb_build_object('valid', false, 'verified_events', v_count, 'error', 'invalid event hash'); end if;
    v_previous := v_event.hash; v_count := v_count + 1;
  end loop;
  return jsonb_build_object('valid', true, 'verified_events', v_count);
end $$;
revoke all on function public.aurels_verify_audit_chain(uuid) from public, anon, authenticated;
grant execute on function public.aurels_verify_audit_chain(uuid) to service_role;
