-- Pair with the hardened application. Legacy unverifiable replays conflict.
-- No hosted migration is applied by this source change.
alter table public.aurels_authorization_requests add column request_fingerprint text;
drop function public.aurels_record_authorization(uuid,text,text,jsonb,jsonb,uuid,jsonb);

create or replace function public.aurels_record_authorization(
  p_workspace_id uuid, p_request_id text, p_action_hash text, p_request jsonb, p_result jsonb, p_audit_id uuid, p_permit jsonb default null, p_request_fingerprint text default null
) returns jsonb language plpgsql security invoker set search_path = public as $$
declare v_request_id uuid; v_decision_id uuid; v_sequence bigint; v_previous_hash text; v_hash text; v_existing jsonb; v_existing_fingerprint text; v_fingerprint text;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text, 0));
  v_fingerprint := coalesce(p_request_fingerprint, encode(digest(p_request::text, 'sha256'), 'hex'));
  if v_fingerprint !~ '^[a-f0-9]{64}$' then raise exception 'invalid request fingerprint' using errcode='22023'; end if;
  select d.response, r.request_fingerprint into v_existing, v_existing_fingerprint from aurels_authorization_requests r join aurels_decisions d on d.authorization_request_id = r.id where r.workspace_id = p_workspace_id and r.request_id = p_request_id;
  if found then
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'Authorization ID conflicts with a different security request' using errcode='23505'; end if;
    return v_existing;
  end if;
  insert into aurels_authorization_requests(workspace_id, request_id, action_hash, request, request_fingerprint) values (p_workspace_id, p_request_id, p_action_hash, p_request, v_fingerprint) returning id into v_request_id;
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
revoke all on function public.aurels_record_authorization(uuid, text, text, jsonb, jsonb, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.aurels_record_authorization(uuid, text, text, jsonb, jsonb, uuid, jsonb, text) to service_role;

create or replace function public.aurels_resolve_approval(
  p_workspace_id uuid, p_approval_id uuid, p_status text, p_actor text, p_permit jsonb default null
) returns jsonb language plpgsql security invoker set search_path = public as $$
declare v_audit aurels_audit_events%rowtype; v_sequence bigint; v_previous_hash text; v_hash text; v_resolved_at timestamptz := now(); v_human uuid; v_approval aurels_approvals%rowtype;
begin
  if p_status not in ('APPROVED', 'DENIED') then raise exception 'invalid approval status' using errcode='22023'; end if;
  if p_actor !~ '^user:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception 'Independent human approval is required' using errcode='42501';
  end if;
  v_human := substring(p_actor from 6)::uuid;
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text, 0));
  perform 1 from workspace_members m join auth.users u on u.id=m.user_id
    where m.workspace_id=p_workspace_id and m.user_id=v_human and m.is_active and m.role in ('operator','admin')
      and u.email_confirmed_at is not null and coalesce(u.is_anonymous,false)=false and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now()) for share of m,u;
  if not found then raise exception 'Human approval authority is inactive' using errcode='42501'; end if;
  select * into v_approval from aurels_approvals where id=p_approval_id and workspace_id=p_workspace_id and status='PENDING' for update;
  if not found then raise exception 'Approval is missing or no longer pending' using errcode='40001'; end if;
  if v_approval.created_at + interval '15 minutes' <= now() then raise exception 'Approval expired; propose a new action' using errcode='22023'; end if;
  select * into v_audit from aurels_audit_events where id=v_approval.audit_event_id and workspace_id=p_workspace_id;
  if not found then raise exception 'Approval action unavailable' using errcode='40001'; end if;
  if v_audit.request->'actor'->>'user_id'=v_human::text then raise exception 'Proposer cannot approve own action' using errcode='42501'; end if;
  if p_status='APPROVED' and p_permit is null then raise exception 'Approval requires an action-bound permit' using errcode='22023'; end if;
  update aurels_approvals set status = p_status, resolved_by = p_actor, resolved_at = v_resolved_at, authorization_token_hash = case when p_permit is null then null else encode(digest(p_permit::text, 'sha256'), 'hex') end where id = p_approval_id and workspace_id = p_workspace_id and status = 'PENDING' returning audit_event_id into v_audit.id;
  if not found then raise exception 'approval is missing or no longer pending' using errcode='40001'; end if;
  select * into v_audit from aurels_audit_events where id = v_audit.id and workspace_id = p_workspace_id;
  if p_permit is not null then insert into aurels_execution_permits(id, workspace_id, agent_id, action_hash, nonce, permit, expires_at) values ((p_permit->>'permit_id')::uuid, p_workspace_id, p_permit->>'agent_id', p_permit->>'action_hash', (p_permit->>'nonce')::uuid, p_permit, (p_permit->>'expires_at')::timestamptz); end if;
  select coalesce(max(sequence), 0) + 1, coalesce((array_agg(hash order by sequence desc))[1], 'GENESIS') into v_sequence, v_previous_hash from aurels_audit_events where workspace_id = p_workspace_id;
  v_hash := encode(digest(v_previous_hash || jsonb_build_object('sequence', v_sequence, 'request', v_audit.request, 'result', v_audit.result, 'approval', jsonb_build_object('approval_id', p_approval_id, 'decision', p_status, 'approver', p_actor, 'decided_at', v_resolved_at))::text, 'sha256'), 'hex');
  insert into aurels_audit_events(workspace_id, sequence, request, result, approval, previous_hash, hash) values (p_workspace_id, v_sequence, v_audit.request, v_audit.result, jsonb_build_object('approval_id', p_approval_id, 'decision', p_status, 'approver', p_actor, 'decided_at', v_resolved_at), v_previous_hash, v_hash);
  return jsonb_build_object('id', p_approval_id, 'status', p_status, 'audit_id', v_audit.id, 'resolved_at', v_resolved_at, 'resolved_by', p_actor, 'execution_permit', p_permit);
end $$;
revoke all on function public.aurels_resolve_approval(uuid, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.aurels_resolve_approval(uuid, uuid, text, text, jsonb) to service_role;

