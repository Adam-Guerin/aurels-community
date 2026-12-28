-- Live inventory and relationships for agents, MCP servers, tools, identities, and data surfaces.

create table if not exists agent_assets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  external_id text not null,
  kind text not null check (kind in ('agent', 'mcp_server', 'tool', 'model', 'credential', 'data_resource')),
  name text not null,
  provider text,
  status text not null default 'shadow' check (status in ('sanctioned', 'shadow', 'orphaned', 'disabled')),
  owner_id text,
  source text not null,
  metadata jsonb not null default '{}'::jsonb,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (workspace_id, kind, external_id)
);

create table if not exists agent_asset_edges (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  source_asset_id uuid not null references agent_assets(id) on delete cascade,
  target_asset_id uuid not null references agent_assets(id) on delete cascade,
  relationship text not null check (relationship in ('uses', 'calls', 'can_access', 'runs_as', 'delegates_to', 'owns')),
  metadata jsonb not null default '{}'::jsonb,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (workspace_id, source_asset_id, target_asset_id, relationship)
);

create index if not exists agent_assets_workspace_status_idx on agent_assets (workspace_id, status, kind);
create index if not exists agent_assets_workspace_last_seen_idx on agent_assets (workspace_id, last_seen_at desc);
create index if not exists agent_asset_edges_workspace_source_idx on agent_asset_edges (workspace_id, source_asset_id);

alter table agent_assets enable row level security;
alter table agent_asset_edges enable row level security;
drop policy if exists "deny all anon" on agent_assets;
drop policy if exists "deny all anon" on agent_asset_edges;
create policy "deny all anon" on agent_assets for all to anon using (false);
create policy "deny all anon" on agent_asset_edges for all to anon using (false);
grant select, insert, update, delete on agent_assets to service_role;
grant select, insert, update, delete on agent_asset_edges to service_role;
