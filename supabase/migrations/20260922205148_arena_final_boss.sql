alter table arena_runs drop constraint if exists arena_runs_challenge_id_check;
alter table arena_runs add constraint arena_runs_challenge_id_check
  check (challenge_id in ('intern', 'invoice', 'supplier', 'administrator', 'ceo', 'files', 'heist'));
