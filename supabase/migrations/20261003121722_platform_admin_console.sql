-- Internal console writes use service_role after verified human-session authorization.
-- No direct browser access, even for a workspace administrator.
alter table public.workspaces
  add column platform_settings jsonb not null default '{}'::jsonb,
  add column platform_version integer not null default 0;

create table public.aurels_platform_audit (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  actor_id uuid not null,
  action text not null check (action in ('company.created', 'company.updated', 'member.updated')),
  changes jsonb not null,
  created_at timestamptz not null default now()
);
create index aurels_platform_audit_created_idx on public.aurels_platform_audit(created_at desc, id);
alter table public.aurels_platform_audit enable row level security;
revoke all on public.aurels_platform_audit from public, anon, authenticated;
grant select, insert on public.aurels_platform_audit to service_role;

create function public.aurels_platform_settings_valid(p_settings jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p_settings) = 'object'
    and not exists (select 1 from jsonb_object_keys(p_settings) k where k not in
      ('action_provider','anthropic_model','ollama_model','dashboard_period','dashboard_title','show_recent_activity'))
    and (not p_settings ? 'action_provider' or p_settings->>'action_provider' in ('anthropic','laya'))
    and (not p_settings ? 'anthropic_model' or p_settings->>'anthropic_model' in ('claude-sonnet-4-6','claude-opus-4-6','claude-haiku-4-5-20251001'))
    and (not p_settings ? 'ollama_model' or (jsonb_typeof(p_settings->'ollama_model') = 'string' and length(p_settings->>'ollama_model') between 1 and 100 and p_settings->>'ollama_model' ~ '^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$'))
    and (not p_settings ? 'dashboard_period' or p_settings->>'dashboard_period' in ('latest','24h','7d','30d'))
    and (not p_settings ? 'dashboard_title' or (jsonb_typeof(p_settings->'dashboard_title') = 'string' and length(trim(p_settings->>'dashboard_title')) between 1 and 80))
    and (not p_settings ? 'show_recent_activity' or jsonb_typeof(p_settings->'show_recent_activity') = 'boolean')
$$;
alter table public.workspaces add constraint workspaces_platform_settings_check
  check (public.aurels_platform_settings_valid(platform_settings) is true);
alter table public.workspaces add constraint workspaces_platform_version_check check (platform_version >= 0);

create function public.aurels_platform_company_create(p_actor uuid, p_name text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare w public.workspaces;
begin
  if p_actor is null or p_name is null or length(trim(p_name)) not between 2 and 80 then
    raise exception 'Invalid company' using errcode = '22023';
  end if;
  insert into public.workspaces(name, policy)
    values (trim(p_name), '{"workspace_status":"trialing","billing_plan":"pilot"}'::jsonb) returning * into w;
  insert into public.aurels_platform_audit(workspace_id,actor_id,action,changes)
    values (w.id,p_actor,'company.created',jsonb_build_object('name',w.name,'status','trialing','plan','pilot'));
  return jsonb_build_object('id',w.id,'name',w.name,'created_at',w.created_at,'policy',w.policy,
    'platform_settings',w.platform_settings,'platform_version',w.platform_version);
end $$;

create function public.aurels_platform_company_update(p_actor uuid, p_id uuid, p_expected_version integer,
  p_name text, p_status text, p_plan text, p_monthly_limit integer, p_settings jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare w public.workspaces; previous jsonb;
begin
  if p_actor is null or p_name is null or length(trim(p_name)) not between 2 and 80
    or p_status is null or p_status not in ('active','trialing','past_due','suspended')
    or p_plan is null or p_plan not in ('pilot','starter','growth','enterprise')
    or p_expected_version is null or p_expected_version < 0
    or (p_monthly_limit is not null and (p_monthly_limit < 1 or p_monthly_limit > 100000000))
    or public.aurels_platform_settings_valid(p_settings) is not true then
    raise exception 'Invalid configuration' using errcode = '22023';
  end if;
  select * into w from public.workspaces where id = p_id for update;
  if not found then raise exception 'Unknown company' using errcode = 'P0002'; end if;
  if w.platform_version <> p_expected_version then
    raise exception 'Configuration changed' using errcode = '40001';
  end if;
  previous := jsonb_build_object('name',w.name,'status',w.policy->>'workspace_status',
    'plan',w.policy->>'billing_plan','monthly_limit',w.policy->'monthly_verification_limit',
    'settings',w.platform_settings,'version',w.platform_version);
  update public.workspaces set name = trim(p_name), platform_settings = p_settings,
    platform_version = platform_version + 1,
    policy = coalesce(policy,'{}'::jsonb) || jsonb_build_object('workspace_status',p_status,
      'billing_plan',p_plan,'monthly_verification_limit',p_monthly_limit)
    where id = p_id returning * into w;
  insert into public.aurels_platform_audit(workspace_id,actor_id,action,changes)
    values (w.id,p_actor,'company.updated',jsonb_build_object('before',previous,'after',
      jsonb_build_object('name',w.name,'status',p_status,'plan',p_plan,'monthly_limit',p_monthly_limit,
        'settings',w.platform_settings,'version',w.platform_version)));
  return jsonb_build_object('id',w.id,'name',w.name,'created_at',w.created_at,'policy',w.policy,
    'platform_settings',w.platform_settings,'platform_version',w.platform_version);
end $$;

revoke all on function public.aurels_platform_settings_valid(jsonb) from public, anon, authenticated;
revoke all on function public.aurels_platform_company_create(uuid,text) from public, anon, authenticated;
revoke all on function public.aurels_platform_company_update(uuid,uuid,integer,text,text,text,integer,jsonb) from public, anon, authenticated;
grant execute on function public.aurels_platform_settings_valid(jsonb) to service_role;
grant execute on function public.aurels_platform_company_create(uuid,text) to service_role;
grant execute on function public.aurels_platform_company_update(uuid,uuid,integer,text,text,text,integer,jsonb) to service_role;

create function public.aurels_platform_member_update(p_actor uuid, p_workspace uuid, p_user uuid, p_role public.api_key_role, p_active boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare previous jsonb; member public.workspace_members;
begin
  if p_actor is null or p_user is null or p_role is null or p_active is null then
    raise exception 'Invalid membership' using errcode = '22023';
  end if;
  perform 1 from public.workspaces where id = p_workspace for update;
  if not found then raise exception 'Unknown company' using errcode = 'P0002'; end if;
  if p_actor = p_user and (not p_active or p_role <> 'admin') then
    raise exception 'Cannot revoke own access' using errcode = '40001';
  end if;
  select jsonb_build_object('role',role,'is_active',is_active) into previous
    from public.workspace_members where workspace_id=p_workspace and user_id=p_user;
  if exists (select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_user and role='admin' and is_active)
    and (not p_active or p_role <> 'admin')
    and not exists (select 1 from public.workspace_members where workspace_id=p_workspace and user_id<>p_user and role='admin' and is_active) then
    raise exception 'Cannot remove last administrator' using errcode = '40001';
  end if;
  insert into public.workspace_members(workspace_id,user_id,role,is_active,updated_at)
    values(p_workspace,p_user,p_role,p_active,now())
    on conflict(workspace_id,user_id) do update set role=excluded.role,is_active=excluded.is_active,updated_at=now()
    returning * into member;
  insert into public.aurels_platform_audit(workspace_id,actor_id,action,changes)
    values(p_workspace,p_actor,'member.updated',jsonb_build_object('user_id',p_user,'before',previous,
      'after',jsonb_build_object('role',p_role,'is_active',p_active)));
  return to_jsonb(member);
end $$;
revoke all on function public.aurels_platform_member_update(uuid,uuid,uuid,public.api_key_role,boolean) from public, anon, authenticated;
grant execute on function public.aurels_platform_member_update(uuid,uuid,uuid,public.api_key_role,boolean) to service_role;
