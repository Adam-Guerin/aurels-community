-- Agentic Services enquiries are held separately from security product workspaces.
-- The public site submits through its validated server endpoint only.
create table public.aurels_agentic_leads (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(full_name) between 2 and 128),
  work_email text not null check (char_length(work_email) between 3 and 256),
  company_name text not null check (char_length(company_name) between 2 and 160),
  industry text not null check (char_length(industry) between 2 and 100),
  company_size text,
  challenge text not null check (char_length(challenge) between 10 and 3000),
  service_interest text not null check (service_interest in ('audit','training','automation','agents')),
  existing_tools text,
  contact_method text not null check (contact_method in ('email','video')),
  privacy_consent_at timestamptz not null,
  source_page text not null,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  dedupe_hash text not null unique,
  status text not null default 'new' check (status in ('new','contacted','qualified','proposal','won','lost')),
  internal_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index aurels_agentic_leads_created_idx on public.aurels_agentic_leads (created_at desc, id);
alter table public.aurels_agentic_leads enable row level security;
revoke all on public.aurels_agentic_leads from public, anon, authenticated;
grant select, insert, update on public.aurels_agentic_leads to service_role;
