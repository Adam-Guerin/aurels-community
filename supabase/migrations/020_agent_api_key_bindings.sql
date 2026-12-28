-- Bind a production agent identity to one dedicated operator API key. This
-- prevents clients from self-asserting an arbitrary agent environment or
-- trust level when requesting an execution decision or consuming a permit.

alter table aurels_agents
  add column if not exists api_key_id uuid references api_keys(id) on delete restrict;

create unique index if not exists aurels_agents_workspace_api_key_unique
  on aurels_agents (workspace_id, api_key_id)
  where api_key_id is not null;

create index if not exists aurels_agents_workspace_api_key_idx
  on aurels_agents (workspace_id, api_key_id);
