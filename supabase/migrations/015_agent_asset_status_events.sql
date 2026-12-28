-- Evidence trail for operator approval and containment decisions on discovered agent assets.

create table if not exists agent_asset_status_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  asset_id uuid not null references agent_assets(id) on delete cascade,
  previous_status text not null check (previous_status in ('sanctioned', 'shadow', 'orphaned', 'disabled')),
  next_status text not null check (next_status in ('sanctioned', 'shadow', 'orphaned', 'disabled')),
  actor_api_key_id uuid references api_keys(id) on delete set null,
  actor_user_id uuid,
  reason text,
  created_at timestamptz not null default now(),
  check (previous_status <> next_status)
);

create index if not exists agent_asset_status_events_workspace_asset_created_idx
  on agent_asset_status_events (workspace_id, asset_id, created_at desc);

alter table agent_asset_status_events enable row level security;
drop policy if exists "deny all anon" on agent_asset_status_events;
create policy "deny all anon" on agent_asset_status_events for all to anon using (false);
grant select, insert on agent_asset_status_events to service_role;
