-- Supabase installs pgcrypto in extensions. Existing plain PostgreSQL
-- installations may have it in public. These functions run as the caller.
alter function public.aurels_record_authorization(uuid, text, text, jsonb, jsonb, uuid, jsonb, text)
  set search_path = pg_catalog, extensions, public, pg_temp;
alter function public.aurels_resolve_approval(uuid, uuid, text, text, jsonb)
  set search_path = pg_catalog, extensions, public, pg_temp;
alter function public.aurels_verify_audit_chain(uuid)
  set search_path = pg_catalog, extensions, public, pg_temp;
