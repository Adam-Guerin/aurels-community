-- Require the originating decision's explicit allow evidence for new and
-- previously issued protected-notes permits, including releases after review.
create function public.aurels_require_protected_notes_allow()
returns trigger language plpgsql security invoker set search_path = pg_catalog, public, pg_temp as $$
begin
  if not exists (
    select 1 from public.aurels_audit_events e
    where e.workspace_id = new.workspace_id
      and e.id = (new.permit->>'decision_id')::uuid
      and e.request #>> '{action,provider}' = 'local'
      and e.request #>> '{action,operation}' = 'notes.append'
      and e.result->'matched_policies' @> '[{"decision":"ALLOW"}]'::jsonb
  ) then
    raise exception 'Protected notes require a matching ALLOW policy' using errcode = '42501';
  end if;
  return new;
end $$;

revoke all on function public.aurels_require_protected_notes_allow() from public, anon, authenticated;
grant execute on function public.aurels_require_protected_notes_allow() to service_role;

create trigger aurels_require_protected_notes_allow
before insert or update of consumed_at on public.aurels_execution_permits
for each row
when (new.permit->>'provider' = 'local' and new.permit->>'operation' = 'notes.append')
execute function public.aurels_require_protected_notes_allow();
