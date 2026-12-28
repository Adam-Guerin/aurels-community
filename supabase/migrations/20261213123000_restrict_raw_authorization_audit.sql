-- Browser-facing roles read authorization evidence through the workspace API.
-- Supabase's default table grants must not expose the stored payloads directly.
revoke all on table public.aurels_audit_events, public.aurels_authorization_requests, public.aurels_decisions
  from public, anon, authenticated;
