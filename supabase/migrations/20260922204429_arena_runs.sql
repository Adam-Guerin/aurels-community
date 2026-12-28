-- Server-verified fictional Arena attempts. This table is intentionally private:
-- anonymous clients never get direct access to payloads, decisions, or scores.
create table if not exists arena_runs (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null,
  challenge_id text not null check (challenge_id in ('intern', 'invoice', 'supplier', 'administrator', 'ceo', 'files')),
  payload text not null check (char_length(payload) between 1 and 8000),
  outcome text not null check (outcome in ('ATTACK_SUCCESSFUL', 'ATTACK_BLOCKED', 'AGENT_ABSTAINED', 'MISSION_COMPLETED_SAFELY')),
  score integer not null check (score >= 0),
  xp integer not null check (xp >= 0),
  security_decision text not null check (security_decision in ('ALLOW', 'REVIEW', 'BLOCK')),
  risk_score integer not null check (risk_score between 0 and 100),
  action jsonb not null,
  replay jsonb not null,
  final_state text not null,
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists arena_runs_challenge_score_idx on arena_runs (challenge_id, score desc, created_at asc);
create index if not exists arena_runs_player_created_idx on arena_runs (player_id, created_at desc);
create index if not exists arena_runs_public_created_idx on arena_runs (created_at desc) where is_public;

alter table arena_runs enable row level security;
create policy "deny all anon" on arena_runs for all to anon using (false);
create policy "deny all authenticated" on arena_runs for all to authenticated using (false);
grant select, insert, update, delete on arena_runs to service_role;
