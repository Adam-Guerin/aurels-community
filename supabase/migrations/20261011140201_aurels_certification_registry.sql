-- Private evidence; public lookup is a server-side projection, never direct Data API access.
create table public.aurels_certifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  submitted_by uuid not null,
  subject_name text not null check (length(trim(subject_name)) between 2 and 120),
  subject_version text not null check (length(trim(subject_version)) between 2 and 160),
  subject_digest text not null check (subject_digest ~ '^[a-f0-9]{64}$'),
  scope text not null check (length(trim(scope)) between 10 and 2000),
  evidence jsonb not null check (jsonb_typeof(evidence) = 'object'),
  publication_consent boolean not null check (publication_consent),
  standard_version text not null default 'aurels-integration-v1' check (standard_version = 'aurels-integration-v1'),
  status text not null default 'submitted' check (status in ('submitted','issued','rejected','revoked')),
  revision integer not null default 0,
  created_at timestamptz not null default now(),
  issued_at timestamptz, expires_at timestamptz, revoked_at timestamptz,
  public_summary text, decision_note text,
  check ((status in ('submitted','rejected') and issued_at is null and expires_at is null)
    or (status in ('issued','revoked') and issued_at is not null and expires_at is not null and expires_at > issued_at and public_summary is not null and length(trim(public_summary)) between 20 and 2000)),
  check ((status = 'revoked') = (revoked_at is not null))
);
create index aurels_certifications_workspace_idx on public.aurels_certifications(workspace_id, created_at desc);
create index aurels_certifications_created_idx on public.aurels_certifications(created_at desc, id);
create table public.aurels_certification_events (
  id uuid primary key default gen_random_uuid(),
  certification_id uuid not null references public.aurels_certifications(id) on delete restrict,
  actor_id uuid not null,
  action text not null check (action in ('issue','reject','revoke')),
  note text not null,
  verified_controls text[] not null,
  created_at timestamptz not null default now()
);
alter table public.aurels_certifications enable row level security;
alter table public.aurels_certification_events enable row level security;
revoke all on public.aurels_certifications, public.aurels_certification_events from public, anon, authenticated;
grant select, insert, update on public.aurels_certifications to service_role;
grant select, insert on public.aurels_certification_events to service_role;

-- Application server verifies the personal platform-admin session + CSRF before invoking.
-- Security invoker, service_role only. Review and journal commit or rollback together.
create function public.aurels_certification_review(
  p_id uuid, p_actor uuid, p_expected_revision integer, p_action text, p_note text,
  p_public_summary text, p_verified_controls text[]
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare c public.aurels_certifications; k text; proof jsonb;
begin
  select * into c from public.aurels_certifications where id = p_id for update;
  if not found then raise exception 'Not found' using errcode = 'P0002'; end if;
  if p_expected_revision is null or c.revision <> p_expected_revision or p_action is null
    or p_action not in ('issue','reject','revoke')
    or (p_action in ('issue','reject') and c.status <> 'submitted')
    or (p_action = 'revoke' and c.status <> 'issued') then
    raise exception 'Stale review or invalid transition' using errcode = '40001';
  end if;
  if p_actor is null or p_note is null or length(trim(p_note)) not between 10 and 2000 then
    raise exception 'Missing reviewer or rationale' using errcode = '23514';
  end if;
  if p_action = 'issue' then
    if p_actor = c.submitted_by then raise exception 'Self certification forbidden' using errcode = '42501'; end if;
    if p_public_summary is null or length(trim(p_public_summary)) not between 20 and 2000
      or p_verified_controls is null or cardinality(p_verified_controls) <> 6
      or not (p_verified_controls @> array['identity','preflight','enforcement','approval','audit','failure']::text[]) then
      raise exception 'Incomplete review' using errcode = '23514';
    end if;
    foreach k in array array['identity','preflight','enforcement','approval','audit','failure'] loop
      proof := c.evidence->k;
      if proof is null or jsonb_typeof(proof) <> 'object'
        or coalesce(jsonb_typeof(proof->'reference'),'null') <> 'string'
        or coalesce(length(trim(proof->>'reference')),0) not between 3 and 500
        or coalesce(proof->>'sha256','') !~ '^[a-f0-9]{64}$' then
        raise exception 'Missing evidence' using errcode = '23514';
      end if;
    end loop;
  end if;
  update public.aurels_certifications set
    status = case p_action when 'issue' then 'issued' when 'reject' then 'rejected' else 'revoked' end,
    revision = revision + 1, decision_note = trim(p_note),
    issued_at = case when p_action = 'issue' then now() else issued_at end,
    expires_at = case when p_action = 'issue' then now() + interval '90 days' else expires_at end,
    revoked_at = case when p_action = 'revoke' then now() else revoked_at end,
    public_summary = case when p_action = 'issue' then trim(p_public_summary) else public_summary end
    where id = p_id returning * into c;
  insert into public.aurels_certification_events(certification_id,actor_id,action,note,verified_controls)
    values(p_id,p_actor,p_action,trim(p_note),coalesce(p_verified_controls,'{}'));
  return to_jsonb(c);
end $$;
revoke all on function public.aurels_certification_review(uuid,uuid,integer,text,text,text,text[]) from public, anon, authenticated;
grant execute on function public.aurels_certification_review(uuid,uuid,integer,text,text,text,text[]) to service_role;
