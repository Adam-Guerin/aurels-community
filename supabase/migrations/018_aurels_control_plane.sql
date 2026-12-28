-- Aurels v1 control-plane persistence. The JSON policy document is intentionally
-- schema-flexible so a visual policy builder can compile into the same format.
create table if not exists aurels_policies (
  id text not null,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  document jsonb not null,
  version integer not null default 1 check (version > 0),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, id)
);

create table if not exists aurels_audit_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  sequence bigint not null,
  request jsonb not null,
  result jsonb not null,
  approval jsonb,
  previous_hash text not null,
  hash text not null,
  created_at timestamptz not null default now(),
  unique (workspace_id, sequence),
  unique (workspace_id, hash)
);
create index if not exists aurels_audit_events_workspace_created_idx on aurels_audit_events(workspace_id, created_at desc);

create table if not exists aurels_approvals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces(id) on delete cascade,
  audit_event_id uuid not null references aurels_audit_events(id) on delete restrict,
  status text not null check (status in ('PENDING', 'APPROVED', 'DENIED')),
  resolved_by text,
  authorization_token_hash text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists aurels_approvals_workspace_pending_idx on aurels_approvals(workspace_id, status, created_at desc);

alter table aurels_policies enable row level security;
alter table aurels_audit_events enable row level security;
alter table aurels_approvals enable row level security;
create policy "deny all anon" on aurels_policies for all to anon using (false);
create policy "deny all anon" on aurels_audit_events for all to anon using (false);
create policy "deny all anon" on aurels_approvals for all to anon using (false);
grant select, insert, update, delete on aurels_policies, aurels_audit_events, aurels_approvals to service_role;
