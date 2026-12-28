-- Free-plan-friendly, atomic API rate limiting without a separate Redis service.
create table if not exists public.aurels_api_rate_limits (
  key_hash text primary key check (key_hash ~ '^[a-f0-9]{64}$'),
  window_started_at timestamptz not null,
  requests integer not null check (requests > 0),
  updated_at timestamptz not null default now()
);

create index if not exists aurels_api_rate_limits_window_idx
  on public.aurels_api_rate_limits (window_started_at);

alter table public.aurels_api_rate_limits enable row level security;
revoke all on public.aurels_api_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on public.aurels_api_rate_limits to service_role;

create or replace function public.aurels_consume_rate_limit(
  p_key_hash text,
  p_limit integer,
  p_window_seconds integer
)
returns table (allowed boolean, remaining integer, reset_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_window_start timestamptz;
  v_requests integer;
begin
  if p_key_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid rate-limit key';
  end if;
  if p_limit < 1 or p_limit > 100000 or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid rate-limit bounds';
  end if;

  v_window_start := to_timestamp(
    floor(extract(epoch from v_now) / p_window_seconds) * p_window_seconds
  );

  insert into public.aurels_api_rate_limits as buckets (key_hash, window_started_at, requests, updated_at)
  values (p_key_hash, v_window_start, 1, v_now)
  on conflict (key_hash) do update
    set window_started_at = excluded.window_started_at,
        requests = case
          when buckets.window_started_at < excluded.window_started_at then 1
          else buckets.requests + 1
        end,
        updated_at = excluded.updated_at
    where buckets.window_started_at < excluded.window_started_at
       or buckets.requests < p_limit
  returning buckets.requests into v_requests;

  if v_requests is null then
    return query select false, 0, v_window_start + make_interval(secs => p_window_seconds);
  else
    return query select true, greatest(0, p_limit - v_requests), v_window_start + make_interval(secs => p_window_seconds);
  end if;

  -- Bound storage growth from changing client identities; cleanup is sampled
  -- so it does not add a full-table delete to every request.
  if random() < 0.01 then
    delete from public.aurels_api_rate_limits
    where ctid in (
      select ctid
      from public.aurels_api_rate_limits
      where window_started_at < v_now - interval '1 day'
      order by window_started_at
      limit 500
    );
  end if;
end;
$$;

revoke all on function public.aurels_consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.aurels_consume_rate_limit(text, integer, integer) to service_role;
