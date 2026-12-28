-- Preserve legacy callers while recording review justification in the same
-- transaction as resolution, permit issuance, and append-only audit evidence.
alter table public.aurels_approvals add column rationale text
  check (rationale is null or char_length(btrim(rationale)) between 3 and 500);
create or replace function public.aurels_resolve_approval_with_rationale(
  p_workspace_id uuid, p_approval_id uuid, p_status text, p_actor text, p_permit jsonb, p_rationale text
) returns jsonb language plpgsql security invoker set search_path = pg_catalog, extensions, public, pg_temp as $$
declare v_audit aurels_audit_events%rowtype; v_sequence bigint; v_previous_hash text; v_hash text; v_resolved_at timestamptz := now(); v_human uuid; v_approval aurels_approvals%rowtype; v_evidence jsonb;
begin
  if p_rationale is not null then
    p_rationale := btrim(p_rationale);
    if char_length(p_rationale) not between 3 and 500 then
      raise exception 'Invalid approval justification' using errcode='22023';
    end if;
  end if;
  if p_status not in ('APPROVED', 'DENIED') then raise exception 'invalid approval status' using errcode='22023'; end if;
  if p_actor !~ '^user:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception 'Independent human approval is required' using errcode='42501';
  end if;
  v_human := substring(p_actor from 6)::uuid;
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text, 0));
  if not aurels_internal.lock_verified_reviewer(p_workspace_id, v_human) then
    raise exception 'Human approval authority is inactive' using errcode='42501';
  end if;
  select * into v_approval from aurels_approvals where id=p_approval_id and workspace_id=p_workspace_id and status='PENDING' for update;
  if not found then raise exception 'Approval is missing or no longer pending' using errcode='40001'; end if;
  if v_approval.created_at + interval '15 minutes' <= now() then raise exception 'Approval expired; propose a new action' using errcode='22023'; end if;
  select * into v_audit from aurels_audit_events where id=v_approval.audit_event_id and workspace_id=p_workspace_id;
  if not found then raise exception 'Approval action unavailable' using errcode='40001'; end if;
  if v_audit.request->'actor'->>'user_id'=v_human::text then raise exception 'Proposer cannot approve own action' using errcode='42501'; end if;
  if p_status='APPROVED' and p_permit is null then raise exception 'Approval requires an action-bound permit' using errcode='22023'; end if;
  update aurels_approvals set status = p_status, rationale = p_rationale, resolved_by = p_actor, resolved_at = v_resolved_at, authorization_token_hash = case when p_permit is null then null else encode(digest(p_permit::text, 'sha256'), 'hex') end where id = p_approval_id and workspace_id = p_workspace_id and status = 'PENDING' returning audit_event_id into v_audit.id;
  if not found then raise exception 'approval is missing or no longer pending' using errcode='40001'; end if;
  select * into v_audit from aurels_audit_events where id = v_audit.id and workspace_id = p_workspace_id;
  if p_permit is not null then insert into aurels_execution_permits(id, workspace_id, agent_id, action_hash, nonce, permit, expires_at) values ((p_permit->>'permit_id')::uuid, p_workspace_id, p_permit->>'agent_id', p_permit->>'action_hash', (p_permit->>'nonce')::uuid, p_permit, (p_permit->>'expires_at')::timestamptz); end if;
  select coalesce(h.sequence,0)+1,coalesce(h.hash,'GENESIS') into v_sequence, v_previous_hash from (select 1) singleton left join lateral (select sequence,hash from aurels_audit_events where workspace_id = p_workspace_id order by sequence desc limit 1) h on true;
  v_evidence := jsonb_strip_nulls(jsonb_build_object(
    'approval_id', p_approval_id, 'decision', p_status, 'approver', p_actor,
    'decided_at', v_resolved_at, 'rationale', p_rationale, 'authorization_event_id', case when p_rationale is not null then v_audit.id end
  ));
  v_hash := encode(digest(v_previous_hash || jsonb_build_object('sequence', v_sequence,
    'request', v_audit.request, 'result', v_audit.result, 'approval', v_evidence)::text, 'sha256'), 'hex');
  insert into aurels_audit_events(workspace_id, sequence, request, result, approval, previous_hash, hash)
  values (p_workspace_id, v_sequence, v_audit.request, v_audit.result, v_evidence, v_previous_hash, v_hash);
  return jsonb_build_object('id', p_approval_id, 'status', p_status, 'audit_id', v_audit.id, 'resolved_at', v_resolved_at, 'resolved_by', p_actor, 'rationale', p_rationale, 'execution_permit', p_permit);
end $$;
revoke all on function public.aurels_resolve_approval_with_rationale(uuid, uuid, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.aurels_resolve_approval_with_rationale(uuid, uuid, text, text, jsonb, text) to service_role;

create or replace function public.aurels_resolve_approval(
  p_workspace_id uuid, p_approval_id uuid, p_status text, p_actor text, p_permit jsonb default null
) returns jsonb language sql security invoker set search_path = pg_catalog, public, pg_temp as $$
  select public.aurels_resolve_approval_with_rationale(p_workspace_id, p_approval_id, p_status, p_actor, p_permit, null);
$$;
revoke all on function public.aurels_resolve_approval(uuid, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.aurels_resolve_approval(uuid, uuid, text, text, jsonb) to service_role;
