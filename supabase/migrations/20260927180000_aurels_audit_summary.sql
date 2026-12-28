create or replace function public.aurels_audit_summary(
  p_workspace_id uuid,
  p_since timestamptz default null,
  p_until timestamptz default null
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'total', count(*),
    'allowed', count(*) filter (where e.result->>'decision' = 'ALLOW'),
    'blocked', count(*) filter (where e.result->>'decision' = 'BLOCK'),
    'awaitingApproval', count(*) filter (where e.result->>'decision' = 'REQUIRE_APPROVAL'),
    'reviewedEvents', count(*) filter (where e.result->>'decision' in ('BLOCK', 'REQUIRE_APPROVAL')),
    'activeAgents', count(distinct nullif(e.request #>> '{agent,id}', '')),
    'highRisk', count(*) filter (
      where case
        when coalesce(e.result->>'risk_score', '') ~ '^[0-9]+(\.[0-9]+)?$'
          then (e.result->>'risk_score')::numeric >= 70
        else false
      end
    )
  )
  from public.aurels_audit_events e
  where e.workspace_id = p_workspace_id
    and (p_since is null or e.created_at >= p_since)
    and (p_until is null or e.created_at < p_until);
$$;

revoke all on function public.aurels_audit_summary(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.aurels_audit_summary(uuid, timestamptz, timestamptz) to service_role;

comment on function public.aurels_audit_summary(uuid, timestamptz, timestamptz) is
  'Returns exact workspace-scoped dashboard authorization metrics for an optional half-open time window.';
