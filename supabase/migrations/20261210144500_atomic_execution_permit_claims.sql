-- Keep the v1 signed payload and bind the persisted grant to its original
-- credential. Legacy rows stay readable without guessing historical bindings.
alter table public.aurels_authorization_requests add column authorized_api_key_id uuid;
alter table public.aurels_execution_permits
  add column issued_to_api_key_id uuid,
  add column consumed_by_api_key_id uuid;

create function public.aurels_capture_authorizing_key()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  select k.id into new.authorized_api_key_id
  from public.aurels_agents a
  join public.api_keys k on k.id = a.api_key_id and k.workspace_id = a.workspace_id
  where a.workspace_id = new.workspace_id and a.id = new.request->'agent'->>'id'
    and k.is_active and k.role in ('operator', 'admin')
  for share of a, k;
  return new;
end $$;

create trigger aurels_capture_authorizing_key
before insert on public.aurels_authorization_requests
for each row execute function public.aurels_capture_authorizing_key();

create function public.aurels_bind_execution_permit()
returns trigger language plpgsql security invoker set search_path = public as $$
declare
  current_epoch bigint;
  decision_kind text;
  review_status text;
begin
  select k.id, d.decision, approval.status
  into new.issued_to_api_key_id, decision_kind, review_status
  from public.aurels_audit_events e
  join public.aurels_authorization_requests r
    on r.id = e.authorization_request_id and r.workspace_id = e.workspace_id
  join public.aurels_decisions d
    on d.id = e.decision_id and d.authorization_request_id = r.id and d.workspace_id = e.workspace_id
  join public.aurels_agents a on a.workspace_id = e.workspace_id and a.id = new.agent_id
  join public.api_keys k
    on k.id = r.authorized_api_key_id and k.id = a.api_key_id and k.workspace_id = a.workspace_id
  left join public.aurels_approvals approval
    on approval.workspace_id = e.workspace_id and approval.audit_event_id = e.id
    and approval.id::text = e.result->>'approval_id'
  where e.workspace_id = new.workspace_id and e.id::text = new.permit->>'decision_id'
    and r.request_id = new.permit->>'request_id' and r.action_hash = new.action_hash
    and r.request->'agent'->>'id' = new.agent_id
    and d.response->>'policy_version' = new.permit->>'policy_version'
    and k.is_active and k.role in ('operator', 'admin')
  for share of a, k;

  if new.issued_to_api_key_id is null
    or not coalesce(decision_kind = 'ALLOW' or (decision_kind = 'REQUIRE_APPROVAL' and review_status = 'APPROVED'), false)
    or new.permit->>'tenant_id' is distinct from new.workspace_id::text then
    raise exception 'Permit issuance requires current bound authority and an eligible decision' using errcode = '42501';
  end if;

  select epoch into current_epoch from public.aurels_policy_epochs
  where workspace_id = new.workspace_id for share;
  if current_epoch is null or new.permit->>'policy_version' is distinct from ('policy-epoch:' || current_epoch)
    or new.expires_at <= clock_timestamp() then
    raise exception 'Permit authority expired or changed' using errcode = '40001';
  end if;
  return new;
end $$;

create trigger aurels_bind_execution_permit
before insert on public.aurels_execution_permits
for each row execute function public.aurels_bind_execution_permit();

-- Check wall time after the approval RPC acquires its workspace and row locks.
create function public.aurels_check_approval_deadline()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  if old.status = 'PENDING' and new.status in ('APPROVED', 'DENIED')
    and old.created_at + interval '15 minutes' <= clock_timestamp() then
    raise exception 'Approval expired; propose a new action' using errcode = '22023';
  end if;
  return new;
end $$;

create trigger aurels_check_approval_deadline
before update of status on public.aurels_approvals
for each row execute function public.aurels_check_approval_deadline();

-- Older application binaries cannot use the former unchecked direct update.
create function public.aurels_preserve_permit_claim()
returns trigger language plpgsql security invoker set search_path = public as $$
begin
  if old.consumed_at is not null or new.consumed_at is null
    or new.issued_to_api_key_id is null or new.consumed_by_api_key_id is distinct from new.issued_to_api_key_id then
    raise exception 'A permit must be claimed once by its bound credential' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger aurels_preserve_permit_claim
before update of consumed_at, consumed_by_api_key_id on public.aurels_execution_permits
for each row execute function public.aurels_preserve_permit_claim();

create function public.aurels_claim_execution_permit(p_workspace_id uuid, p_api_key_id uuid, p_permit jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  current_epoch bigint;
  claimed_id uuid;
  claim_time timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text, 0));
  perform 1
  from public.aurels_agents a
  join public.api_keys k on k.workspace_id = a.workspace_id and k.id = a.api_key_id
  where a.workspace_id = p_workspace_id and a.id = p_permit->>'agent_id'
    and k.id = p_api_key_id and k.is_active and k.role in ('operator', 'admin')
  for share of a, k;
  if not found then
    return jsonb_build_object('valid', false, 'error', 'API_KEY_AGENT_BINDING_MISMATCH');
  end if;

  select epoch into current_epoch from public.aurels_policy_epochs
  where workspace_id = p_workspace_id for share;
  if current_epoch is null or p_permit->>'policy_version' is distinct from ('policy-epoch:' || current_epoch) then
    return jsonb_build_object('valid', false, 'error', 'PERMIT_POLICY_REVOKED');
  end if;

  claim_time := clock_timestamp();
  update public.aurels_execution_permits
  set consumed_at = claim_time, consumed_by_api_key_id = p_api_key_id
  where workspace_id = p_workspace_id and id = (p_permit->>'permit_id')::uuid
    and issued_to_api_key_id = p_api_key_id and agent_id = p_permit->>'agent_id'
    and action_hash = p_permit->>'action_hash' and permit = p_permit
    and consumed_at is null and expires_at > claim_time
  returning id into claimed_id;

  if claimed_id is null then
    return jsonb_build_object('valid', false, 'error', 'PERMIT_ALREADY_CONSUMED_OR_EXPIRED');
  end if;
  return jsonb_build_object('valid', true);
end $$;

revoke all on function public.aurels_claim_execution_permit(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.aurels_claim_execution_permit(uuid, uuid, jsonb) to service_role;
