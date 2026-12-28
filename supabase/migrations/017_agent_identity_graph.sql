-- Attribute each agent action to the accountable owner, delegated requester, and execution credential.

alter table agent_assets drop constraint if exists agent_assets_kind_check;
alter table agent_assets add constraint agent_assets_kind_check
  check (kind in ('agent', 'mcp_server', 'tool', 'model', 'identity', 'credential', 'data_resource'));
