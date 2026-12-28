-- A server-controlled policy epoch invalidates permits issued before a policy
-- mutation. It is updated by a table trigger in the same transaction as the
-- policy change, so route-level callers cannot forget to revoke stale grants.

create table if not exists aurels_policy_epochs (
  workspace_id uuid primary key references workspaces(id) on delete cascade,
  epoch bigint not null default 0 check (epoch >= 0),
  updated_at timestamptz not null default now()
);

alter table aurels_policy_epochs enable row level security;
create policy "deny all anon" on aurels_policy_epochs for all to anon using (false);
grant select, insert, update, delete on aurels_policy_epochs to service_role;

create or replace function public.aurels_advance_policy_epoch()
returns trigger language plpgsql security invoker set search_path = public as $$
declare v_workspace_id uuid;
begin
  v_workspace_id := coalesce(new.workspace_id, old.workspace_id);
  insert into aurels_policy_epochs(workspace_id, epoch, updated_at)
  values (v_workspace_id, 1, now())
  on conflict (workspace_id) do update
    set epoch = aurels_policy_epochs.epoch + 1, updated_at = now();
  return coalesce(new, old);
end $$;

drop trigger if exists aurels_policy_epoch_after_change on aurels_policies;
create trigger aurels_policy_epoch_after_change
after insert or update or delete on aurels_policies
for each row execute function public.aurels_advance_policy_epoch();

create or replace function public.aurels_current_policy_epoch(p_workspace_id uuid)
returns bigint language plpgsql security invoker set search_path = public as $$
declare v_epoch bigint;
begin
  insert into aurels_policy_epochs(workspace_id)
  values (p_workspace_id)
  on conflict (workspace_id) do nothing;
  select epoch into v_epoch from aurels_policy_epochs where workspace_id = p_workspace_id;
  return v_epoch;
end $$;

revoke all on function public.aurels_current_policy_epoch(uuid) from public, anon, authenticated;
grant execute on function public.aurels_current_policy_epoch(uuid) to service_role;
