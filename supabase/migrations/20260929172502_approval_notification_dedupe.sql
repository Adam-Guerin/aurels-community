-- Repeated cron scans are safe: one durable notification job can exist per
-- workspace/approval/event stage, while existing jobs without a dedupe key
-- remain unaffected (Postgres permits multiple NULLs in a unique index).
alter table public.webhook_jobs
  add column if not exists dedupe_key text;

create unique index if not exists webhook_jobs_dedupe_key_idx
  on public.webhook_jobs (dedupe_key);
