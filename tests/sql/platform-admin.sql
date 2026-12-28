-- Run against a disposable PostgreSQL database after platform_admin_console.
begin;
insert into auth.users(id, email_confirmed_at) values
  ('00000000-0000-4000-8000-000000000001', now()),
  ('00000000-0000-4000-8000-000000000003', now());

create function public.aurels_platform_test_reject_audit() returns trigger language plpgsql as $$
begin
  if new.changes->'after'->>'name' = 'Reject fixture' then
    raise exception 'Injected audit failure' using errcode='23514';
  end if;
  return new;
end $$;
create trigger platform_fixture_audit_failure before insert on public.aurels_platform_audit
  for each row execute function public.aurels_platform_test_reject_audit();
do $$
declare w jsonb; fixture_id uuid; updated jsonb; before_count integer; after_count integer;
begin
  w := public.aurels_platform_company_create('00000000-0000-4000-8000-000000000001','Fixture Acme');
  fixture_id := (w->>'id')::uuid;
  update public.workspaces set policy = policy || '{"action_security":{"semantic_action_analysis":"enforce"},"private_secret":"keep"}'::jsonb where workspaces.id=fixture_id;
  updated := public.aurels_platform_company_update('00000000-0000-4000-8000-000000000001',fixture_id,0,
    'Fixture Updated','active','growth',1000,'{"action_provider":"laya","dashboard_period":"7d","show_recent_activity":false}'::jsonb);
  if updated->>'platform_version' <> '1' or updated->'platform_settings'->>'action_provider' <> 'laya'
    or updated->'policy'->'action_security'->>'semantic_action_analysis' <> 'enforce'
    or updated->'policy'->>'private_secret' <> 'keep' then raise exception 'Settings or existing policy lost'; end if;
  select count(*) into before_count from public.aurels_platform_audit where workspace_id=fixture_id;
  if before_count <> 2 then raise exception 'Missing atomic audit entries'; end if;
  begin
    perform public.aurels_platform_company_update('00000000-0000-4000-8000-000000000001',fixture_id,0,'Stale','active','pilot',null,'{}');
    raise exception 'Stale update succeeded';
  exception when serialization_failure then null; end;
  begin
    perform public.aurels_platform_company_update('00000000-0000-4000-8000-000000000001',fixture_id,1,'Bad','active','pilot',null,'{"action_provider":"evil"}');
    raise exception 'Unknown provider succeeded';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.aurels_platform_company_update('00000000-0000-4000-8000-000000000001',fixture_id,1,'Bad','active','pilot',null,'{"dashboard_period":null}');
    raise exception 'Null dashboard period succeeded';
  exception when invalid_parameter_value then null; end;
  select count(*) into after_count from public.aurels_platform_audit where workspace_id=fixture_id;
  if after_count <> before_count then raise exception 'Failed mutation wrote an audit'; end if;
  begin
    perform public.aurels_platform_company_update('00000000-0000-4000-8000-000000000001',fixture_id,1,'Reject fixture','active','pilot',null,'{}');
    raise exception 'Audit failure did not abort the write';
  exception when check_violation then null; end;
  if not exists(select 1 from public.workspaces where id=fixture_id and platform_version=1 and name='Fixture Updated') then
    raise exception 'Company update survived audit failure';
  end if;
  if exists(select 1 from public.aurels_platform_audit where changes::text like '%private_secret%') then raise exception 'Audit leaked policy secret'; end if;
  perform public.aurels_platform_member_update('00000000-0000-4000-8000-000000000001',fixture_id,'00000000-0000-4000-8000-000000000003','admin',true);
  begin
    perform public.aurels_platform_member_update('00000000-0000-4000-8000-000000000001',fixture_id,'00000000-0000-4000-8000-000000000003','viewer',true);
    raise exception 'Last administrator removed';
  exception when serialization_failure then null; end;
  perform public.aurels_platform_member_update('00000000-0000-4000-8000-000000000001',fixture_id,'00000000-0000-4000-8000-000000000001','admin',true);
  perform public.aurels_platform_member_update('00000000-0000-4000-8000-000000000001',fixture_id,'00000000-0000-4000-8000-000000000003','viewer',false);
  begin
    perform public.aurels_platform_member_update('00000000-0000-4000-8000-000000000001',fixture_id,'00000000-0000-4000-8000-000000000001','viewer',false);
    raise exception 'Own access removed';
  exception when serialization_failure then null; end;
  if has_function_privilege('authenticated','public.aurels_platform_company_create(uuid,text)','execute')
    or has_function_privilege('anon','public.aurels_platform_company_create(uuid,text)','execute')
    or has_table_privilege('authenticated','public.aurels_platform_audit','select') then raise exception 'Browser privileges exposed'; end if;
  if not (select relrowsecurity from pg_class where oid='public.aurels_platform_audit'::regclass) then raise exception 'RLS missing'; end if;
end $$;
-- Exercise the service role explicitly, and rollback every test fixture.
set local role service_role;
select public.aurels_platform_company_create('00000000-0000-4000-8000-000000000001','Service-role fixture')->>'name' as service_role_check;
reset role;
rollback;
select 'Platform SQL checks passed (persistence, conflicts, policy preservation, memberships, grants, RLS).' as result;
