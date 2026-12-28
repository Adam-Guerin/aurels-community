create table if not exists public.aurels_policy_versions (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  policy_id text not null,
  version integer not null check (version > 0),
  operation text not null check (operation in ('created', 'updated', 'deleted')),
  document jsonb not null,
  changed_at timestamptz not null default now()
);

create index if not exists aurels_policy_versions_lookup_idx
  on public.aurels_policy_versions(workspace_id, policy_id, changed_at desc, id desc);

alter table public.aurels_policy_versions enable row level security;
create policy "deny all anon" on public.aurels_policy_versions for all to anon using (false);
grant select, insert on public.aurels_policy_versions to service_role;
grant usage, select on sequence public.aurels_policy_versions_id_seq to service_role;

create or replace function public.aurels_record_policy_version()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    insert into public.aurels_policy_versions(workspace_id, policy_id, version, operation, document)
    values (old.workspace_id, old.id, old.version, 'deleted', old.document);
    return old;
  end if;

  insert into public.aurels_policy_versions(workspace_id, policy_id, version, operation, document)
  values (new.workspace_id, new.id, new.version, case when tg_op = 'INSERT' then 'created' else 'updated' end, new.document);
  return new;
end;
$$;

drop trigger if exists aurels_policy_version_history on public.aurels_policies;
create trigger aurels_policy_version_history
after insert or update or delete on public.aurels_policies
for each row execute function public.aurels_record_policy_version();

create or replace function public.aurels_restore_policy_version(p_workspace_id uuid, p_policy_id text, p_version integer)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_policy public.aurels_policies%rowtype;
  historic_document jsonb;
  restored_document jsonb;
begin
  select * into current_policy
  from public.aurels_policies
  where workspace_id = p_workspace_id and id = p_policy_id
  for update;

  if not found then return null; end if;

  select document into historic_document
  from public.aurels_policy_versions
  where workspace_id = p_workspace_id and policy_id = p_policy_id
    and version = p_version and operation <> 'deleted'
  order by changed_at desc, id desc
  limit 1;

  if historic_document is null then return null; end if;

  restored_document := jsonb_set(historic_document, '{version}', to_jsonb(current_policy.version + 1), true);
  update public.aurels_policies
  set document = restored_document,
      version = current_policy.version + 1,
      enabled = coalesce((restored_document->>'enabled')::boolean, true),
      updated_at = now()
  where workspace_id = p_workspace_id and id = p_policy_id;

  return restored_document;
end;
$$;

revoke all on function public.aurels_record_policy_version() from public, anon, authenticated;
revoke all on function public.aurels_restore_policy_version(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.aurels_restore_policy_version(uuid, text, integer) to service_role;
