-- Candidate policies are evaluated beside live rules; they never issue permits.
create table if not exists public.aurels_policy_stages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  policy_id text not null,
  base_version integer not null check (base_version >= 0),
  document jsonb not null,
  status text not null default 'staged' check (status in ('staged', 'activated', 'superseded', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id)
);
create unique index if not exists aurels_policy_stages_one_open_idx
  on public.aurels_policy_stages(workspace_id, policy_id) where status = 'staged';
create index if not exists aurels_policy_stages_workspace_idx
  on public.aurels_policy_stages(workspace_id, created_at desc);

-- Hourly counters retain no action payloads, identifiers, or request parameters.
create table if not exists public.aurels_policy_shadow_metrics (
  stage_id uuid not null references public.aurels_policy_stages(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  bucket_start timestamptz not null,
  observed_count integer not null default 0,
  changed_count integer not null default 0,
  allow_to_block integer not null default 0,
  block_to_allow integer not null default 0,
  allow_to_approval integer not null default 0,
  approval_to_allow integer not null default 0,
  candidate_allow_count integer not null default 0,
  candidate_block_count integer not null default 0,
  candidate_approval_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (stage_id, bucket_start)
);
create index if not exists aurels_policy_shadow_metrics_window_idx
  on public.aurels_policy_shadow_metrics(workspace_id, bucket_start desc);

alter table public.aurels_policy_stages enable row level security;
alter table public.aurels_policy_shadow_metrics enable row level security;
create policy "deny all anon" on public.aurels_policy_stages for all to anon using (false);
create policy "deny all anon" on public.aurels_policy_shadow_metrics for all to anon using (false);
grant select, insert, update, delete on public.aurels_policy_stages to service_role;
grant select, insert, update, delete on public.aurels_policy_shadow_metrics to service_role;

create or replace function public.aurels_create_policy_stage(
  p_workspace_id uuid,
  p_document jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_policy_id text;
  v_base_version integer;
  v_document jsonb;
  v_stage public.aurels_policy_stages%rowtype;
begin
  if p_workspace_id is null or jsonb_typeof(p_document) is distinct from 'object'
     or coalesce(p_document->>'id', '') = '' then
    raise exception 'invalid_policy_stage' using errcode = '22023';
  end if;
  v_policy_id := p_document->>'id';
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('policy-stage:' || p_workspace_id::text, 0));

  select version into v_base_version from public.aurels_policies
  where workspace_id = p_workspace_id and id = v_policy_id for update;
  if not found then v_base_version := 0; end if;
  if v_base_version >= 2147483646 then
    raise exception 'policy_version_limit' using errcode = '22003';
  end if;

  if not exists (select 1 from public.aurels_policy_stages where workspace_id = p_workspace_id and policy_id = v_policy_id and status = 'staged')
     and (select count(*) from public.aurels_policy_stages where workspace_id = p_workspace_id and status = 'staged') >= 100 then
    raise exception 'too_many_policy_stages' using errcode = '54000';
  end if;

  v_document := pg_catalog.jsonb_set(p_document, '{version}', pg_catalog.to_jsonb(v_base_version + 1), true);
  update public.aurels_policy_stages set status = 'superseded', updated_at = pg_catalog.now()
  where workspace_id = p_workspace_id and policy_id = v_policy_id and status = 'staged';
  insert into public.aurels_policy_stages(workspace_id, policy_id, base_version, document)
  values (p_workspace_id, v_policy_id, v_base_version, v_document)
  returning * into v_stage;

  return pg_catalog.jsonb_build_object('id', v_stage.id, 'workspace_id', v_stage.workspace_id,
    'policy_id', v_stage.policy_id, 'base_version', v_stage.base_version,
    'document', v_stage.document, 'status', v_stage.status,
    'created_at', v_stage.created_at, 'updated_at', v_stage.updated_at);
end;
$$;

create or replace function public.aurels_record_policy_shadow_observations(
  p_workspace_id uuid,
  p_observations jsonb
) returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_workspace_id is null or jsonb_typeof(p_observations) is distinct from 'array' then
    raise exception 'invalid_shadow_observations' using errcode = '22023';
  end if;
  if jsonb_array_length(p_observations) > 100 then
    raise exception 'too_many_shadow_observations' using errcode = '22023';
  end if;

  with input as (
    select i.stage_id, i.active_decision, i.shadow_decision
    from pg_catalog.jsonb_to_recordset(p_observations) as i(
      stage_id uuid,
      active_decision text,
      shadow_decision text
    )
  ), grouped as (
    select stage_id,
      count(*)::integer as observed_count,
      count(*) filter (where active_decision <> shadow_decision)::integer as changed_count,
      count(*) filter (where active_decision = 'ALLOW' and shadow_decision = 'BLOCK')::integer as allow_to_block,
      count(*) filter (where active_decision = 'BLOCK' and shadow_decision = 'ALLOW')::integer as block_to_allow,
      count(*) filter (where active_decision = 'ALLOW' and shadow_decision = 'REQUIRE_APPROVAL')::integer as allow_to_approval,
      count(*) filter (where active_decision = 'REQUIRE_APPROVAL' and shadow_decision = 'ALLOW')::integer as approval_to_allow,
      count(*) filter (where shadow_decision = 'ALLOW')::integer as candidate_allow_count,
      count(*) filter (where shadow_decision = 'BLOCK')::integer as candidate_block_count,
      count(*) filter (where shadow_decision = 'REQUIRE_APPROVAL')::integer as candidate_approval_count
    from input
    group by stage_id
  ), inserted as (
    insert into public.aurels_policy_shadow_metrics as existing (
      stage_id, workspace_id, bucket_start, observed_count, changed_count,
      allow_to_block, block_to_allow, allow_to_approval, approval_to_allow,
      candidate_allow_count, candidate_block_count, candidate_approval_count
    )
    select g.stage_id, p_workspace_id, pg_catalog.date_trunc('hour', pg_catalog.now()),
      g.observed_count, g.changed_count, g.allow_to_block, g.block_to_allow,
      g.allow_to_approval, g.approval_to_allow, g.candidate_allow_count,
      g.candidate_block_count, g.candidate_approval_count
    from grouped g
    join public.aurels_policy_stages s on s.id = g.stage_id and s.workspace_id = p_workspace_id and s.status = 'staged'
    on conflict (stage_id, bucket_start) do update set
      observed_count = existing.observed_count + excluded.observed_count,
      changed_count = existing.changed_count + excluded.changed_count,
      allow_to_block = existing.allow_to_block + excluded.allow_to_block,
      block_to_allow = existing.block_to_allow + excluded.block_to_allow,
      allow_to_approval = existing.allow_to_approval + excluded.allow_to_approval,
      approval_to_allow = existing.approval_to_allow + excluded.approval_to_allow,
      candidate_allow_count = existing.candidate_allow_count + excluded.candidate_allow_count,
      candidate_block_count = existing.candidate_block_count + excluded.candidate_block_count,
      candidate_approval_count = existing.candidate_approval_count + excluded.candidate_approval_count,
      updated_at = pg_catalog.now()
    returning 1
  ) select count(*)::integer into v_count from inserted;
  return v_count;
end;
$$;

create or replace function public.aurels_activate_policy_stage(
  p_workspace_id uuid,
  p_stage_id uuid
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  candidate public.aurels_policy_stages%rowtype;
  current_policy public.aurels_policies%rowtype;
  next_document jsonb;
begin
  select * into candidate from public.aurels_policy_stages
  where id = p_stage_id and workspace_id = p_workspace_id for update;
  if not found then return null; end if;

  select * into current_policy from public.aurels_policies
  where workspace_id = p_workspace_id and id = candidate.policy_id for update;
  if (found and current_policy.version <> candidate.base_version)
     or (not found and candidate.base_version <> 0) then
    raise exception 'policy_stage_conflict' using errcode = '40001';
  end if;

  next_document := jsonb_set(candidate.document, '{version}', to_jsonb(candidate.base_version + 1), true);
  if found then
    update public.aurels_policies set document = next_document,
      version = candidate.base_version + 1,
      enabled = coalesce((next_document->>'enabled')::boolean, true), updated_at = pg_catalog.now()
    where workspace_id = p_workspace_id and id = candidate.policy_id;
  else
    insert into public.aurels_policies(workspace_id, id, document, version, enabled)
    values (p_workspace_id, candidate.policy_id, next_document, candidate.base_version + 1,
      coalesce((next_document->>'enabled')::boolean, true));
  end if;

  update public.aurels_policy_stages set status = 'activated', updated_at = pg_catalog.now()
  where id = p_stage_id and workspace_id = p_workspace_id;
  return next_document;
end;
$$;

revoke all on function public.aurels_record_policy_shadow_observations(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.aurels_create_policy_stage(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.aurels_activate_policy_stage(uuid, uuid) from public, anon, authenticated;
grant execute on function public.aurels_record_policy_shadow_observations(uuid, jsonb) to service_role;
grant execute on function public.aurels_create_policy_stage(uuid, jsonb) to service_role;
grant execute on function public.aurels_activate_policy_stage(uuid, uuid) to service_role;

-- Keep only a 30-day observation window; these counters contain no raw events.
create or replace function public.aurels_purge_policy_shadow_metrics(p_keep_days integer default 30)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare v_deleted integer;
begin
  delete from public.aurels_policy_shadow_metrics
  where bucket_start < pg_catalog.now() - pg_catalog.make_interval(days => greatest(1, least(p_keep_days, 90)));
  get diagnostics v_deleted = row_count;
  delete from public.aurels_policy_stages
  where status <> 'staged' and updated_at < pg_catalog.now() - interval '180 days';
  return v_deleted;
end;
$$;
revoke all on function public.aurels_purge_policy_shadow_metrics(integer) from public, anon, authenticated;
grant execute on function public.aurels_purge_policy_shadow_metrics(integer) to service_role;
