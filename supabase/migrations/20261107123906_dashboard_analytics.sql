-- Exact, workspace-scoped dashboard charts for bounded time windows.
-- The API authenticates the workspace; only the server-side service role may call this RPC.
create or replace function public.aurels_dashboard_analytics(
  p_workspace_id uuid,
  p_since timestamptz,
  p_until timestamptz,
  p_buckets integer
)
returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp
as $$
declare v_result jsonb;
begin
  if p_workspace_id is null or p_since is null or p_until is null
    or p_since >= p_until or p_until - p_since > interval '31 days'
    or p_buckets not between 1 and 24 then
    raise exception 'invalid dashboard analytics window';
  end if;

  with filtered as materialized (
    select e.created_at,
      e.result->>'decision' as decision,
      case when jsonb_typeof(e.result->'risk_score') = 'number'
        then (e.result->>'risk_score')::numeric else null end as risk_score,
      nullif(e.request #>> '{agent,id}', '') as agent_id,
      coalesce(nullif(e.request #>> '{agent,name}', ''), nullif(e.request #>> '{agent,id}', '')) as agent_name
    from public.aurels_audit_events e
    where e.workspace_id = p_workspace_id
      and e.approval is null
      and e.created_at >= p_since and e.created_at < p_until
  ), bucket_counts as (
    select least(p_buckets - 1, floor(extract(epoch from (created_at - p_since)) /
      (extract(epoch from (p_until - p_since)) / p_buckets))::integer) as bucket,
      count(*) filter (where decision = 'ALLOW') as allowed,
      count(*) filter (where decision = 'BLOCK') as blocked,
      count(*) filter (where decision = 'REQUIRE_APPROVAL') as approval
    from filtered group by 1
  ), agent_counts as (
    select agent_id, max(agent_name) as name, count(*) as total,
      count(*) filter (where decision in ('BLOCK', 'REQUIRE_APPROVAL')) as interventions
    from filtered where agent_id is not null
    group by agent_id order by total desc, name asc limit 5
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'trend', coalesce((select jsonb_agg(jsonb_build_object(
      'bucket', bucket, 'allowed', allowed, 'blocked', blocked, 'approval', approval
    ) order by bucket) from bucket_counts), '[]'::jsonb),
    'riskBands', jsonb_build_object(
      'low', (select count(*) from filtered where risk_score >= 0 and risk_score < 40),
      'elevated', (select count(*) from filtered where risk_score >= 40 and risk_score < 70),
      'high', (select count(*) from filtered where risk_score >= 70 and risk_score <= 100)
    ),
    'agents', coalesce((select jsonb_agg(jsonb_build_object(
      'id', agent_id, 'name', name, 'total', total, 'interventions', interventions
    ) order by total desc, name asc) from agent_counts), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;

revoke all on function public.aurels_dashboard_analytics(uuid, timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.aurels_dashboard_analytics(uuid, timestamptz, timestamptz, integer) to service_role;

comment on function public.aurels_dashboard_analytics(uuid, timestamptz, timestamptz, integer) is
  'Exact authorization trend, risk distribution and top agents for one workspace and bounded window.';

-- Approval resolutions are separate audit evidence, not new authorization decisions.
create or replace function public.aurels_audit_summary(
  p_workspace_id uuid,
  p_since timestamptz default null,
  p_until timestamptz default null
)
returns jsonb
language sql stable security invoker set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'total', count(*),
    'allowed', count(*) filter (where e.result->>'decision' = 'ALLOW'),
    'blocked', count(*) filter (where e.result->>'decision' = 'BLOCK'),
    'awaitingApproval', count(*) filter (where e.result->>'decision' = 'REQUIRE_APPROVAL'),
    'reviewedEvents', count(*) filter (where e.result->>'decision' in ('BLOCK', 'REQUIRE_APPROVAL')),
    'activeAgents', count(distinct nullif(e.request #>> '{agent,id}', '')),
    'highRisk', count(*) filter (
      where case when jsonb_typeof(e.result->'risk_score') = 'number'
        then (e.result->>'risk_score')::numeric >= 70 else false end
    )
  )
  from public.aurels_audit_events e
  where e.workspace_id = p_workspace_id and e.approval is null
    and (p_since is null or e.created_at >= p_since)
    and (p_until is null or e.created_at < p_until);
$$;

revoke all on function public.aurels_audit_summary(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.aurels_audit_summary(uuid, timestamptz, timestamptz) to service_role;
