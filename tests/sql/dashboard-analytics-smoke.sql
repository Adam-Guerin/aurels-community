-- Run against a scratch database after the dashboard analytics migration.
begin;

insert into public.workspaces (id, name) values
  ('00000000-0000-4000-8000-000000000002', 'Dashboard analytics fixture'),
  ('00000000-0000-4000-8000-000000000003', 'Foreign dashboard analytics fixture');

-- Analytics consumes stored decisions, so use synthetic hashes and per-workspace sequences.
insert into public.aurels_audit_events (workspace_id, sequence, created_at, request, result, previous_hash, hash)
select '00000000-0000-4000-8000-000000000002'::uuid,
  g + 1,
  '2026-11-01T00:00:00Z'::timestamptz + (g % 24) * interval '1 hour',
  jsonb_build_object('agent', jsonb_build_object('id', 'agent-' || (g % 3))),
  jsonb_build_object('decision', (array['ALLOW','BLOCK','REQUIRE_APPROVAL'])[(g % 3) + 1], 'risk_score', (array[30,55,90])[(g % 3) + 1]),
  case when g = 0 then 'fixture-genesis' else 'fixture-' || g end,
  'fixture-' || (g + 1)
from generate_series(0, 149) as g;

-- A resolution repeats the original verdict in audit evidence but is not a new decision.
insert into public.aurels_audit_events (workspace_id, sequence, created_at, request, result, approval, previous_hash, hash)
values ('00000000-0000-4000-8000-000000000002', 151, '2026-11-01T12:00:00Z',
  '{"agent":{"id":"agent-2"}}', '{"decision":"REQUIRE_APPROVAL","risk_score":90}', '{"decision":"APPROVED"}',
  'fixture-150', 'fixture-151');

-- Another workspace must not affect the result.
insert into public.aurels_audit_events (workspace_id, sequence, created_at, request, result, previous_hash, hash)
select '00000000-0000-4000-8000-000000000003'::uuid, g,
  '2026-11-01T12:00:00Z', '{"agent":{"id":"foreign"}}', '{"decision":"BLOCK","risk_score":95}',
  case when g = 1 then 'fixture-genesis' else 'fixture-' || (g - 1) end,
  'fixture-' || g
from generate_series(1, 20) as g;

do $$
declare v_summary jsonb; v_charts jsonb;
begin
  select public.aurels_audit_summary('00000000-0000-4000-8000-000000000002',
    '2026-11-01T00:00:00Z', '2026-11-02T00:00:00Z') into v_summary;
  select public.aurels_dashboard_analytics('00000000-0000-4000-8000-000000000002',
    '2026-11-01T00:00:00Z', '2026-11-02T00:00:00Z', 12) into v_charts;
  if (v_summary->>'total')::integer is distinct from 150 or (v_charts->>'total')::integer is distinct from 150
    or (v_summary->>'allowed')::integer is distinct from 50 or (v_summary->>'blocked')::integer is distinct from 50
    or (v_summary->>'awaitingApproval')::integer is distinct from 50 then
    raise exception 'dashboard decision totals are incorrect: %, %', v_summary, v_charts;
  end if;
  if (v_charts #>> '{riskBands,low}')::integer is distinct from 50
    or (v_charts #>> '{riskBands,elevated}')::integer is distinct from 50
    or (v_charts #>> '{riskBands,high}')::integer is distinct from 50
    or jsonb_array_length(v_charts->'agents') is distinct from 3 then
    raise exception 'dashboard risk or agent aggregation is incorrect: %', v_charts;
  end if;
  if has_function_privilege('anon', 'public.aurels_dashboard_analytics(uuid,timestamptz,timestamptz,integer)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.aurels_dashboard_analytics(uuid,timestamptz,timestamptz,integer)', 'EXECUTE') then
    raise exception 'dashboard aggregate must remain service-role only';
  end if;
end $$;

rollback;
