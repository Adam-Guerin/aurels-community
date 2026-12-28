-- Supabase project defaults had granted this SECURITY DEFINER RPC directly to
-- anon/authenticated despite the original PUBLIC revoke. Keep it service-role only.
revoke all on function public.transition_agent_asset_status(uuid, uuid, text, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.transition_agent_asset_status(uuid, uuid, text, uuid, uuid, text)
  to service_role;

-- Retain explicit deny policies as defense in depth for the private rate-limit buckets.
drop policy if exists "deny all anon" on public.aurels_api_rate_limits;
drop policy if exists "deny all authenticated" on public.aurels_api_rate_limits;
create policy "deny all anon" on public.aurels_api_rate_limits
  for all to anon using (false) with check (false);
create policy "deny all authenticated" on public.aurels_api_rate_limits
  for all to authenticated using (false) with check (false);

-- Cover foreign keys whose indexes are not led by the referenced column.
create index if not exists agent_asset_edges_source_asset_id_idx
  on public.agent_asset_edges (source_asset_id);
create index if not exists agent_asset_edges_target_asset_id_idx
  on public.agent_asset_edges (target_asset_id);
create index if not exists agent_asset_status_events_actor_api_key_id_idx
  on public.agent_asset_status_events (actor_api_key_id);
create index if not exists agent_asset_status_events_asset_id_idx
  on public.agent_asset_status_events (asset_id);
create index if not exists aurels_agents_api_key_id_idx
  on public.aurels_agents (api_key_id);
create index if not exists aurels_approvals_audit_event_id_idx
  on public.aurels_approvals (audit_event_id);
create index if not exists aurels_audit_events_authorization_request_id_idx
  on public.aurels_audit_events (authorization_request_id);
create index if not exists aurels_audit_events_decision_id_idx
  on public.aurels_audit_events (decision_id);
create index if not exists aurels_decisions_authorization_request_id_idx
  on public.aurels_decisions (authorization_request_id);
