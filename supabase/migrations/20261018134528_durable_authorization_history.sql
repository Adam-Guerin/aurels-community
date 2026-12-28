-- Optimistic, database-authoritative evaluation: read a bounded snapshot, then
-- commit only if history, policy, identity and time-window counts are current.
create index if not exists aurels_audit_history_idx on public.aurels_audit_events
  (workspace_id, (request->'agent'->>'id'), (request->'action'->>'operation'), created_at desc);

create trigger aurels_agent_epoch_after_change after insert or update or delete on public.aurels_agents
  for each row execute function public.aurels_advance_policy_epoch();

create or replace function public.aurels_authorization_snapshot(
  p_workspace_id uuid, p_api_key_id uuid, p_agent_id text, p_operation text,
  p_request_id text, p_request_fingerprint text, p_default_policies jsonb
) returns jsonb language plpgsql security invoker set search_path = public as $$
declare v_agent jsonb; v_policies jsonb; v_candidates jsonb; v_counts jsonb; v_windows integer[];
  v_epoch bigint; v_revision bigint; v_existing jsonb; v_fingerprint text; v_now timestamptz; v_document jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text,0));
  select to_jsonb(a) into v_agent from aurels_agents a join api_keys k on k.id=a.api_key_id and k.workspace_id=a.workspace_id
    where a.workspace_id=p_workspace_id and a.id=p_agent_id and k.id=p_api_key_id and k.is_active and k.role in ('operator','admin') for share of a,k;
  if not found then raise exception 'Agent authority is unavailable or revoked' using errcode='42501'; end if;
  if p_request_fingerprint is null or p_request_fingerprint !~ '^[a-f0-9]{64}$' then raise exception 'Invalid request fingerprint' using errcode='22023'; end if;
  select d.response,r.request_fingerprint into v_existing,v_fingerprint from aurels_authorization_requests r join aurels_decisions d on d.authorization_request_id=r.id
    where r.workspace_id=p_workspace_id and r.request_id=p_request_id;
  if found then
    if v_fingerprint is distinct from p_request_fingerprint then raise exception 'Authorization request ID conflict' using errcode='23505'; end if;
    return jsonb_build_object('replay',v_existing);
  end if;
  if not exists(select 1 from aurels_policies where workspace_id=p_workspace_id) then
    if jsonb_typeof(p_default_policies) is distinct from 'array' or jsonb_array_length(p_default_policies)>256 then raise exception 'Invalid default policies' using errcode='22023'; end if;
    for v_document in select value from jsonb_array_elements(p_default_policies) loop
      insert into aurels_policies(workspace_id,id,document,version,enabled) values (p_workspace_id,v_document->>'id',v_document,(v_document->>'version')::integer,(v_document->>'enabled')::boolean);
    end loop;
  end if;
  perform aurels_current_policy_epoch(p_workspace_id);
  select epoch into v_epoch from aurels_policy_epochs where workspace_id=p_workspace_id for share;
  if (select count(*) from aurels_policies where workspace_id=p_workspace_id)>256
    or exists(select 1 from aurels_policies where workspace_id=p_workspace_id and octet_length(document::text)>64000) then raise exception 'Policy inspection budget exceeded' using errcode='54000'; end if;
  select coalesce(jsonb_agg(document order by id),'[]') into v_policies from aurels_policies where workspace_id=p_workspace_id;
  -- Shadow observations are optional. Oversized/malformed candidates never
  -- replace or prevent evaluation of the authoritative active policy set.
  begin
    select coalesce(jsonb_agg(jsonb_build_object('stage_id',id,'policy',document)),'[]') into v_candidates
      from (select id,document from aurels_policy_stages where workspace_id=p_workspace_id and status='staged' order by id limit 129) s;
    if jsonb_array_length(v_candidates)>128 or octet_length(v_candidates::text)>1000000 then v_candidates:='[]'; end if;
  exception when others then v_candidates:='[]'; end;
  v_windows := array(select distinct seconds from (
    select 86400 as seconds
    union all select coalesce((c->>'window_seconds')::integer,600) from jsonb_array_elements(v_policies) p,
      lateral jsonb_array_elements(coalesce(p->'conditions','[]')) c where c->>'operator'='rate_gt'
  ) x);
  if array_length(v_windows,1)>256 or exists(select 1 from unnest(v_windows) s where s<1 or s>86400) then raise exception 'History window budget exceeded' using errcode='54000'; end if;
  -- Extra valid shadow windows are bounded; invalid candidate documents will
  -- also be rejected by the application parser and can be skipped safely.
  begin
    v_windows := array(select distinct s from (
      select unnest(v_windows) s union all
      select coalesce((c->>'window_seconds')::integer,600) from jsonb_array_elements(v_candidates) p,
        lateral jsonb_array_elements(coalesce(p->'policy'->'conditions','[]')) c where c->>'operator'='rate_gt'
    ) q);
    if array_length(v_windows,1)>256 or exists(select 1 from unnest(v_windows) s where s<1 or s>86400) then raise exception 'Invalid shadow windows'; end if;
  exception when others then
    v_candidates:='[]';
    v_windows:=array(select distinct seconds from (select 86400 seconds union all select coalesce((c->>'window_seconds')::integer,600) from jsonb_array_elements(v_policies) p,lateral jsonb_array_elements(coalesce(p->'conditions','[]')) c where c->>'operator'='rate_gt') q);
  end;
  v_now:=clock_timestamp();
  select coalesce(max(sequence),0) into v_revision from aurels_audit_events where workspace_id=p_workspace_id;
  select jsonb_object_agg(s::text,(select count(*) from aurels_audit_events where workspace_id=p_workspace_id
    and request->'agent'->>'id'=p_agent_id and request->'action'->>'operation'=p_operation and created_at>=v_now-make_interval(secs=>s))) into v_counts from unnest(v_windows) s;
  return jsonb_build_object('revision',v_revision::text,'epoch',v_epoch::text,'now',v_now,'agent',v_agent,'policies',v_policies,'candidates',v_candidates,'counts',v_counts);
end $$;

create or replace function public.aurels_commit_authorization(
  p_workspace_id uuid,p_api_key_id uuid,p_agent_snapshot jsonb,p_revision text,p_epoch text,p_snapshot_time timestamptz,p_counts jsonb,
  p_request_id text,p_request_fingerprint text,p_action_hash text,p_request jsonb,p_result jsonb,p_audit_id uuid,p_permit jsonb
) returns jsonb language plpgsql security invoker set search_path=public as $$
declare v_agent jsonb; v_epoch bigint; v_revision bigint; v_existing jsonb; v_fingerprint text; v_window text; v_count text; v_actual bigint; v_now timestamptz; v_recorded jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text,0));
  select to_jsonb(a) into v_agent from aurels_agents a join api_keys k on k.id=a.api_key_id and k.workspace_id=a.workspace_id
    where a.workspace_id=p_workspace_id and a.id=p_request->'agent'->>'id' and k.id=p_api_key_id and k.is_active and k.role in ('operator','admin') for share of a,k;
  if not found then raise exception 'Agent authority is unavailable or revoked' using errcode='42501'; end if;
  select d.response,r.request_fingerprint into v_existing,v_fingerprint from aurels_authorization_requests r join aurels_decisions d on d.authorization_request_id=r.id
    where r.workspace_id=p_workspace_id and r.request_id=p_request_id;
  if found then
    if v_fingerprint is distinct from p_request_fingerprint then raise exception 'Authorization request ID conflict' using errcode='23505'; end if;
    return v_existing;
  end if;
  select epoch into v_epoch from aurels_policy_epochs where workspace_id=p_workspace_id for share;
  select coalesce(max(sequence),0) into v_revision from aurels_audit_events where workspace_id=p_workspace_id;
  v_now:=clock_timestamp();
  if v_agent is distinct from p_agent_snapshot or v_epoch::text is distinct from p_epoch or v_revision::text is distinct from p_revision
    or p_snapshot_time is null or p_snapshot_time>v_now or v_now-p_snapshot_time>interval '5 seconds' then raise exception 'Authorization snapshot changed' using errcode='40001'; end if;
  if jsonb_typeof(p_counts) is distinct from 'object' or not (p_counts ? '86400') or (select count(*) from jsonb_object_keys(p_counts))>256 then raise exception 'Invalid history counts' using errcode='22023'; end if;
  for v_window,v_count in select * from jsonb_each_text(p_counts) loop
    if v_window !~ '^[0-9]{1,5}$' or v_window::integer not between 1 and 86400 or v_count !~ '^[0-9]+$' then raise exception 'Invalid history count' using errcode='22023'; end if;
    select count(*) into v_actual from aurels_audit_events where workspace_id=p_workspace_id and request->'agent'->>'id'=p_request->'agent'->>'id'
      and request->'action'->>'operation'=p_request->'action'->>'operation' and created_at>=v_now-make_interval(secs=>v_window::integer);
    if v_actual::text<>v_count then raise exception 'History window changed' using errcode='40001'; end if;
  end loop;
  if p_result->>'policy_version' is distinct from 'policy-epoch:'||p_epoch then raise exception 'Invalid policy version' using errcode='22023'; end if;
  v_recorded:=aurels_record_authorization(p_workspace_id,p_request_id,p_action_hash,p_request,p_result,p_audit_id,p_permit,p_request_fingerprint);
  -- now() is the transaction start, which can precede a lock wait. History
  -- must start at the validated acceptance instant so short windows cannot
  -- immediately lose a newly committed action after contention.
  update aurels_audit_events set created_at=v_now where workspace_id=p_workspace_id and id=p_audit_id;
  update aurels_authorization_requests set created_at=v_now where workspace_id=p_workspace_id and request_id=p_request_id;
  update aurels_decisions set created_at=v_now where workspace_id=p_workspace_id and authorization_request_id=(select id from aurels_authorization_requests where workspace_id=p_workspace_id and request_id=p_request_id);
  update aurels_execution_permits set created_at=v_now where workspace_id=p_workspace_id and id=(p_permit->>'permit_id')::uuid;
  update aurels_approvals set created_at=v_now where workspace_id=p_workspace_id and id=(p_result->>'approval_id')::uuid;
  return v_recorded;
end $$;
revoke all on function public.aurels_authorization_snapshot(uuid,uuid,text,text,text,text,jsonb) from public,anon,authenticated;
revoke all on function public.aurels_commit_authorization(uuid,uuid,jsonb,text,text,timestamptz,jsonb,text,text,text,jsonb,jsonb,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.aurels_authorization_snapshot(uuid,uuid,text,text,text,text,jsonb) to service_role;
grant execute on function public.aurels_commit_authorization(uuid,uuid,jsonb,text,text,timestamptz,jsonb,text,text,text,jsonb,jsonb,uuid,jsonb) to service_role;

-- Constant-space audit heads for authorization and approval appends.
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
  select coalesce(h.sequence,0)+1,coalesce(h.hash,'GENESIS') into v_sequence, v_previous_hash from (select 1) singleton left join lateral (select sequence,hash from aurels_audit_events where workspace_id = p_workspace_id order by sequence desc limit 1) h on true;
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
  select coalesce(h.sequence,0)+1,coalesce(h.hash,'GENESIS') into v_sequence, v_previous_hash from (select 1) singleton left join lateral (select sequence,hash from aurels_audit_events where workspace_id = p_workspace_id order by sequence desc limit 1) h on true;
  v_hash := encode(digest(v_previous_hash || jsonb_build_object('sequence', v_sequence, 'request', v_audit.request, 'result', v_audit.result, 'approval', jsonb_build_object('approval_id', p_approval_id, 'decision', p_status, 'approver', p_actor, 'decided_at', v_resolved_at))::text, 'sha256'), 'hex');
  insert into aurels_audit_events(workspace_id, sequence, request, result, approval, previous_hash, hash) values (p_workspace_id, v_sequence, v_audit.request, v_audit.result, jsonb_build_object('approval_id', p_approval_id, 'decision', p_status, 'approver', p_actor, 'decided_at', v_resolved_at), v_previous_hash, v_hash);
  return jsonb_build_object('id', p_approval_id, 'status', p_status, 'audit_id', v_audit.id, 'resolved_at', v_resolved_at, 'resolved_by', p_actor, 'execution_permit', p_permit);
end $$;
revoke all on function public.aurels_resolve_approval(uuid, uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.aurels_resolve_approval(uuid, uuid, text, text, jsonb) to service_role;

