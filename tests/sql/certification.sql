-- Run only in a disposable database with the certification migration.
begin;
set local time zone 'UTC';
do $$
declare w uuid := '00000000-0000-4000-8000-000000000002'; c uuid; issued jsonb; k text; proofs jsonb := '{}';
begin
  foreach k in array array['identity','preflight','enforcement','approval','audit','failure'] loop
    proofs := proofs || jsonb_build_object(k,jsonb_build_object('reference','report/run.json','sha256',repeat('a',64)));
  end loop;
  insert into public.workspaces(id,name) values(w,'Certification fixture');
  insert into public.aurels_certifications(workspace_id,submitted_by,subject_name,subject_version,subject_digest,scope,evidence,publication_consent)
    values(w,'00000000-0000-4000-8000-000000000001','Fixture agent','v1',repeat('b',64),'GitHub issue creation staging',proofs,true) returning id into c;
  begin
    perform public.aurels_certification_review(c,'00000000-0000-4000-8000-000000000001',0,'issue','Original evidence examined','Six controls examined on scoped release',array['identity','preflight','enforcement','approval','audit','failure']);
    raise exception 'Self certification permitted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.aurels_certification_review(c,'00000000-0000-4000-8000-000000000003',0,'issue','Original evidence examined','Six controls examined on scoped release',array['identity']);
    raise exception 'Incomplete controls permitted';
  exception when check_violation then null; end;
  update public.aurels_certifications set evidence = evidence - 'audit' where id = c;
  begin
    perform public.aurels_certification_review(c,'00000000-0000-4000-8000-000000000003',0,'issue','Original evidence examined','Six controls examined on scoped release',array['identity','preflight','enforcement','approval','audit','failure']);
    raise exception 'Missing evidence permitted';
  exception when check_violation then null; end;
  update public.aurels_certifications set evidence = proofs where id = c;
  issued := public.aurels_certification_review(c,'00000000-0000-4000-8000-000000000003',0,'issue','Original evidence examined','Six controls examined on scoped release',array['identity','preflight','enforcement','approval','audit','failure']);
  if issued->>'status' <> 'issued' or (issued->>'expires_at')::timestamptz - (issued->>'issued_at')::timestamptz <> interval '90 days' then raise exception 'Incorrect validity'; end if;
  if (select count(*) from public.aurels_certification_events where certification_id = c) <> 1 then raise exception 'Missing issuance journal'; end if;
  begin
    perform public.aurels_certification_review(c,'00000000-0000-4000-8000-000000000003',null,'revoke','Integration removed',null,'{}');
    raise exception 'Missing revision permitted';
  exception when serialization_failure then null; end;
  begin
    perform public.aurels_certification_review(c,'00000000-0000-4000-8000-000000000003',0,'revoke','Integration removed',null,'{}');
    raise exception 'Stale review permitted';
  exception when serialization_failure then null; end;
  perform public.aurels_certification_review(c,'00000000-0000-4000-8000-000000000003',1,'revoke','Integration removed',null,'{}');
  begin
    perform public.aurels_certification_review(c,'00000000-0000-4000-8000-000000000003',2,'issue','Original evidence examined','Six controls examined on scoped release',array['identity','preflight','enforcement','approval','audit','failure']);
    raise exception 'Revoked certificate resurrected';
  exception when serialization_failure then null; end;
  if (select count(*) from public.aurels_certification_events where certification_id = c) <> 2 then raise exception 'Missing revocation journal'; end if;
  if has_table_privilege('anon','public.aurels_certifications','select') or has_table_privilege('authenticated','public.aurels_certifications','update')
    or has_table_privilege('authenticated','public.aurels_certification_events','select')
    or has_function_privilege('anon','public.aurels_certification_review(uuid,uuid,integer,text,text,text,text[])','execute')
    or has_function_privilege('authenticated','public.aurels_certification_review(uuid,uuid,integer,text,text,text,text[])','execute') then raise exception 'Browser privileges exposed'; end if;
  if (select count(*) from pg_class where oid in ('public.aurels_certifications'::regclass,'public.aurels_certification_events'::regclass) and relrowsecurity) <> 2 then raise exception 'RLS missing'; end if;
end $$;
-- An injected journal failure must rollback the decision too.
create function public.certification_test_journal_fail() returns trigger language plpgsql as $$ begin raise exception 'Journal failure' using errcode='23514'; end $$;
create trigger certification_test_journal before insert on public.aurels_certification_events for each row execute function public.certification_test_journal_fail();
do $$
declare c uuid;
begin
  insert into public.aurels_certifications(workspace_id,submitted_by,subject_name,subject_version,subject_digest,scope,evidence,publication_consent)
    values('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','Rollback fixture','v1',repeat('b',64),'GitHub issue creation staging','{}',true) returning id into c;
  begin
    perform public.aurels_certification_review(c,'00000000-0000-4000-8000-000000000003',0,'reject','Missing all evidence',null,'{}');
    raise exception 'Journal failure did not rollback';
  exception when check_violation then null; end;
  if not exists(select 1 from public.aurels_certifications where id=c and status='submitted' and revision=0) then raise exception 'Decision survived journal failure'; end if;
end $$;
drop trigger certification_test_journal on public.aurels_certification_events;
set local role service_role;
select public.aurels_certification_review(id,'00000000-0000-4000-8000-000000000003',0,'reject','Missing all evidence',null,'{}')->>'status' as service_role_review
  from public.aurels_certifications where subject_name='Rollback fixture';
reset role;
rollback;
select 'Certification SQL checks passed' as result;
