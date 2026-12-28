-- Disposable local PostgreSQL only; synthetic fixture IDs and no external effects.
begin;
insert into workspaces(id,name) values ('10000000-0000-4000-8000-000000000001','Security fixture');
insert into auth.users(id,email_confirmed_at) values
 ('20000000-0000-4000-8000-000000000001',now()),
 ('20000000-0000-4000-8000-000000000002',now());
insert into workspace_members(workspace_id,user_id,role) values
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','operator'),
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','operator');
do $$
declare w uuid := '10000000-0000-4000-8000-000000000001';
  req jsonb := '{"request_id":"replay","agent":{"id":"synthetic","environment":"staging"},"action":{"provider":"test","operation":"read","category":"read","parameters":{"value":1}}}';
  result jsonb := '{"decision":"ALLOW","risk_score":5,"audit_id":"30000000-0000-4000-8000-000000000001"}';
  actual jsonb;
begin
  actual := aurels_record_authorization(w,'replay','hash',req,result,'30000000-0000-4000-8000-000000000001');
  if actual <> result then raise exception 'Original result changed'; end if;
  if aurels_record_authorization(w,'replay','hash',req,result,'30000000-0000-4000-8000-000000000002') <> result then raise exception 'Identical replay unstable'; end if;
  begin
    perform aurels_record_authorization(w,'replay','hash',jsonb_set(req,'{agent,environment}','"production"'),result,'30000000-0000-4000-8000-000000000003');
    raise exception 'Changed security request received cached authorization';
  exception when unique_violation then null; end;
  if (select count(*) from aurels_authorization_requests where workspace_id=w) <> 1 then raise exception 'Replay added requests'; end if;
end $$;

-- Authoritative approval membership/authority must be rechecked in the transaction.
insert into aurels_audit_events(id,workspace_id,sequence,request,result,previous_hash,hash) values
 ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',2,'{"agent":{"id":"synthetic"},"actor":{"user_id":"20000000-0000-4000-8000-000000000001"}}','{}','synthetic','synthetic');
insert into aurels_approvals(id,workspace_id,audit_event_id,status) values
 ('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001','PENDING');
do $$
declare w uuid := '10000000-0000-4000-8000-000000000001'; a uuid := '50000000-0000-4000-8000-000000000001';
begin
  begin perform aurels_resolve_approval(w,a,'APPROVED','api-key:synthetic'); raise exception 'Service key approved'; exception when insufficient_privilege then null; end;
  begin perform aurels_resolve_approval(w,a,'APPROVED','user:20000000-0000-4000-8000-000000000001'); raise exception 'Proposer self-approved'; exception when insufficient_privilege then null; end;
  update workspace_members set is_active=false where user_id='20000000-0000-4000-8000-000000000002';
  begin perform aurels_resolve_approval(w,a,'DENIED','user:20000000-0000-4000-8000-000000000002'); raise exception 'Revoked human resolved'; exception when insufficient_privilege then null; end;
  update workspace_members set is_active=true where user_id='20000000-0000-4000-8000-000000000002';
  update aurels_approvals set created_at=now()-interval '1 day' where id=a;
  begin perform aurels_resolve_approval(w,a,'DENIED','user:20000000-0000-4000-8000-000000000002'); raise exception 'Expired approval resolved'; exception when invalid_parameter_value then null; end;
  update aurels_approvals set created_at=now() where id=a;
  if aurels_resolve_approval(w,a,'DENIED','user:20000000-0000-4000-8000-000000000002')->>'status' <> 'DENIED' then raise exception 'Independent human denial failed'; end if;
  begin perform aurels_resolve_approval(w,a,'DENIED','user:20000000-0000-4000-8000-000000000002'); raise exception 'Duplicate resolution accepted'; exception when serialization_failure then null; end;
end $$;
do $$ begin
  if has_function_privilege('anon','public.aurels_resolve_approval(uuid,uuid,text,text,jsonb)','execute')
     or has_function_privilege('authenticated','public.aurels_resolve_approval(uuid,uuid,text,text,jsonb)','execute') then raise exception 'Public approval RPC permission'; end if;
end $$;
-- Exercise the database authority with registered synthetic credentials.
do $$
declare
  w uuid := '10000000-0000-4000-8000-000000000001';
  foreign_workspace uuid := '10000000-0000-4000-8000-000000000002';
  key_one uuid := '60000000-0000-4000-8000-000000000001';
  key_two uuid := '60000000-0000-4000-8000-000000000002';
  event_id uuid := gen_random_uuid();
  permit_id uuid := gen_random_uuid();
  expires_at timestamptz := clock_timestamp() + interval '1 minute';
  policy_version text;
  request jsonb := '{"agent":{"id":"bound-agent"},"action":{"operation":"read"}}';
  permit jsonb;
  result jsonb;
begin
  insert into workspaces(id,name) values (foreign_workspace,'Other fixture');
  insert into api_keys(id,workspace_id,key_hash,name,role)
    values (key_one,w,'atomic-fixture-one','Fixture','operator'),(key_two,w,'atomic-fixture-two','Fixture','operator');
  insert into aurels_agents(workspace_id,id,api_key_id) values (w,'bound-agent',key_one);
  policy_version := 'policy-epoch:' || aurels_current_policy_epoch(w);
  permit := jsonb_build_object('permit_id',permit_id,'tenant_id',w,'agent_id','bound-agent','request_id','claim-fixture',
    'action_hash','fixture-digest','decision_id',event_id,'nonce',gen_random_uuid(),'policy_version',policy_version,
    'issued_at',clock_timestamp(),'expires_at',expires_at);
  result := jsonb_build_object('decision','ALLOW','risk_score',0,'policy_version',policy_version,'execution_permit',permit);
  perform aurels_record_authorization(w,'claim-fixture','fixture-digest',request,result,event_id,permit);

  begin
    update aurels_execution_permits set consumed_at=clock_timestamp() where id=permit_id;
    raise exception 'Legacy direct consumption succeeded';
  exception when insufficient_privilege then null; end;
  if (aurels_claim_execution_permit(foreign_workspace,key_one,permit)->>'valid')::boolean is distinct from false then
    raise exception 'Foreign workspace accepted';
  end if;
  update api_keys set is_active=false where id=key_one;
  if (aurels_claim_execution_permit(w,key_one,permit)->>'valid')::boolean is distinct from false then
    raise exception 'Revoked credential accepted';
  end if;
  update api_keys set is_active=true where id=key_one;
  if (aurels_claim_execution_permit(w,key_one,permit || '{"action_hash":"changed"}')->>'valid')::boolean is distinct from false then
    raise exception 'Changed permit accepted';
  end if;
  if (aurels_claim_execution_permit(w,key_one,permit)->>'valid')::boolean is distinct from true then
    raise exception 'Matching active permit refused';
  end if;
  if (aurels_claim_execution_permit(w,key_one,permit)->>'valid')::boolean is distinct from false then
    raise exception 'Claim replay released';
  end if;
  if (select consumed_by_api_key_id from aurels_execution_permits where id=permit_id) is distinct from key_one then
    raise exception 'Claim evidence missing';
  end if;
  event_id := gen_random_uuid();
  permit_id := gen_random_uuid();
  permit := permit || jsonb_build_object('permit_id',permit_id,'decision_id',event_id,'nonce',gen_random_uuid(),'request_id','rebind-fixture');
  result := jsonb_set(result,'{execution_permit}',permit);
  perform aurels_record_authorization(w,'rebind-fixture','fixture-digest',request,result,event_id,permit);
  update aurels_execution_permits set expires_at=clock_timestamp()-interval '1 second' where id=permit_id;
  if (aurels_claim_execution_permit(w,key_one,permit)->>'valid')::boolean is distinct from false then
    raise exception 'Expired database grant was consumed';
  end if;
  update aurels_execution_permits set expires_at=(aurels_execution_permits.permit->>'expires_at')::timestamptz where id=permit_id;
  update aurels_agents set api_key_id=key_two where workspace_id=w and id='bound-agent';
  if (aurels_claim_execution_permit(w,key_two,permit)->>'valid')::boolean is distinct from false then
    raise exception 'Existing grant transferred to a replacement credential';
  end if;
  if (select consumed_at from aurels_execution_permits where id=permit_id) is not null then
    raise exception 'A stale grant was consumed';
  end if;
  if has_function_privilege('anon','public.aurels_claim_execution_permit(uuid,uuid,jsonb)','execute')
    or has_function_privilege('authenticated','public.aurels_claim_execution_permit(uuid,uuid,jsonb)','execute') then
    raise exception 'Public permit claim RPC permission';
  end if;
end $$;
do $$
declare
  w uuid := '10000000-0000-4000-8000-000000000003';
  authorizing_key uuid := '60000000-0000-4000-8000-000000000003';
  reviewer uuid := '20000000-0000-4000-8000-000000000002';
  event_id uuid := gen_random_uuid();
  review_id uuid := gen_random_uuid();
  policy_version text;
  permit jsonb;
  request jsonb := '{"agent":{"id":"reviewed-agent"},"action":{"operation":"read"}}';
begin
  insert into workspaces(id,name) values (w,'Review-to-claim fixture');
  insert into api_keys(id,workspace_id,key_hash,name,role) values (authorizing_key,w,'review-claim-fixture','Fixture','operator');
  insert into aurels_agents(workspace_id,id,api_key_id) values (w,'reviewed-agent',authorizing_key);
  insert into workspace_members(workspace_id,user_id,role) values (w,reviewer,'operator');
  policy_version := 'policy-epoch:' || aurels_current_policy_epoch(w);
  perform aurels_record_authorization(w,'reviewed-action','reviewed-digest',request,
    jsonb_build_object('decision','REQUIRE_APPROVAL','risk_score',5,'approval_id',review_id,'policy_version',policy_version),event_id);
  permit := jsonb_build_object('permit_id',gen_random_uuid(),'tenant_id',w,'agent_id','reviewed-agent','request_id','reviewed-action',
    'action_hash','reviewed-digest','decision_id',event_id,'nonce',gen_random_uuid(),'policy_version',policy_version,
    'issued_at',clock_timestamp(),'expires_at',clock_timestamp() + interval '1 minute');
  if (aurels_claim_execution_permit(w,authorizing_key,permit)->>'valid')::boolean is distinct from false then
    raise exception 'Pending review accepted a permit';
  end if;
  begin
    perform aurels_resolve_approval(w,review_id,'APPROVED','user:'||reviewer,permit || '{"action_hash":"different"}');
    raise exception 'Mismatched action survived human review';
  exception when insufficient_privilege then null; end;
  if (select status from aurels_approvals where id=review_id) <> 'PENDING' then
    raise exception 'Failed issuance committed the approval';
  end if;
  if aurels_resolve_approval(w,review_id,'APPROVED','user:'||reviewer,permit)->>'status' <> 'APPROVED' then
    raise exception 'Independent approval failed';
  end if;
  if (aurels_claim_execution_permit(w,authorizing_key,permit)->>'valid')::boolean is distinct from true then
    raise exception 'Independently approved permit was not claimable';
  end if;
  if (aurels_verify_audit_chain(w)->>'valid')::boolean is distinct from true then
    raise exception 'Review broke the workspace audit chain';
  end if;
end $$;
rollback;
