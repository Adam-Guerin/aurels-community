-- Make containment and approval evidence indivisible: either both the asset
-- status and its audit event exist, or neither does.

create or replace function transition_agent_asset_status(
  p_workspace_id uuid,
  p_asset_id uuid,
  p_next_status text,
  p_actor_api_key_id uuid default null,
  p_actor_user_id uuid default null,
  p_reason text default null
)
returns table (asset_id uuid, asset_status text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_previous_status text;
begin
  if p_next_status not in ('sanctioned', 'disabled') then
    raise exception 'Invalid asset status transition target';
  end if;

  select status into v_previous_status
  from agent_assets
  where id = p_asset_id and workspace_id = p_workspace_id
  for update;

  if not found then
    return;
  end if;

  if v_previous_status = p_next_status then
    return query
      select id, status
      from agent_assets
      where id = p_asset_id;
    return;
  end if;

  update agent_assets
  set status = p_next_status
  where id = p_asset_id and workspace_id = p_workspace_id;

  insert into agent_asset_status_events (
    workspace_id,
    asset_id,
    previous_status,
    next_status,
    actor_api_key_id,
    actor_user_id,
    reason
  ) values (
    p_workspace_id,
    p_asset_id,
    v_previous_status,
    p_next_status,
    p_actor_api_key_id,
    p_actor_user_id,
    p_reason
  );

  return query
    select id, status
    from agent_assets
    where id = p_asset_id;
end;
$$;

revoke all on function transition_agent_asset_status(uuid, uuid, text, uuid, uuid, text) from public;
grant execute on function transition_agent_asset_status(uuid, uuid, text, uuid, uuid, text) to service_role;
