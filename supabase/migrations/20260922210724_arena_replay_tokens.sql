alter table arena_runs add column if not exists replay_token uuid not null default gen_random_uuid();
create unique index if not exists arena_runs_replay_token_idx on arena_runs (replay_token);
