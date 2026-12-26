-- FTH Growth AI: evidence-backed public prospect discovery.
-- Candidates are research records only. They have no private contact fields and are never contacted automatically.

create table if not exists public.fth_growth_discovery_runs (
  id uuid primary key default gen_random_uuid(),
  search_query text not null,
  status text not null default 'completed'
    check (status in ('completed', 'failed')),
  candidate_count integer not null default 0 check (candidate_count >= 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.fth_growth_prospect_candidates (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.fth_growth_discovery_runs(id) on delete cascade,
  display_name text not null,
  prospect_type text not null
    check (prospect_type in ('individual_trader', 'creator_or_educator', 'trading_community')),
  platform text not null
    check (platform in ('x', 'reddit', 'youtube', 'instagram', 'facebook', 'tiktok', 'website', 'other')),
  source_url text not null,
  source_title text not null default '',
  product_interest text not null default 'unknown'
    check (product_interest in ('prop_firm', 'tradingview', 'both', 'unknown')),
  intent_signal text not null
    check (intent_signal in ('seeking_funding', 'discussing_prop_firms', 'interested_in_tradingview', 'trading_tools', 'community_or_partnership', 'unclear')),
  relevance_reason text not null,
  candidate_status text not null default 'pending_review'
    check (candidate_status in ('pending_review', 'added_to_leads', 'dismissed')),
  linked_lead_id uuid references public.fth_leads(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint fth_growth_prospect_candidates_source_url_unique unique (source_url)
);

create index if not exists fth_growth_discovery_runs_created_idx
  on public.fth_growth_discovery_runs (created_at desc);
create index if not exists fth_growth_candidates_status_created_idx
  on public.fth_growth_prospect_candidates (candidate_status, created_at desc);
create index if not exists fth_growth_candidates_run_idx
  on public.fth_growth_prospect_candidates (run_id);

revoke all on public.fth_growth_discovery_runs from anon;
revoke all on public.fth_growth_prospect_candidates from anon;
grant select, insert, update, delete on public.fth_growth_discovery_runs to authenticated;
grant select, insert, update, delete on public.fth_growth_prospect_candidates to authenticated;

alter table public.fth_growth_discovery_runs enable row level security;
alter table public.fth_growth_prospect_candidates enable row level security;

drop policy if exists "FTH admins can manage growth discovery runs" on public.fth_growth_discovery_runs;
create policy "FTH admins can manage growth discovery runs"
  on public.fth_growth_discovery_runs
  for all
  to authenticated
  using (public.fth_lead_centre_is_admin())
  with check (public.fth_lead_centre_is_admin());

drop policy if exists "FTH admins can manage growth prospect candidates" on public.fth_growth_prospect_candidates;
create policy "FTH admins can manage growth prospect candidates"
  on public.fth_growth_prospect_candidates
  for all
  to authenticated
  using (public.fth_lead_centre_is_admin())
  with check (public.fth_lead_centre_is_admin());

comment on table public.fth_growth_prospect_candidates is
  'Public-source research candidates for FTH. Contains no phone/email fields; review before adding to leads and use only permitted contact routes.';
comment on table public.fth_growth_discovery_runs is
  'Audit log of admin-triggered public-source prospect discovery searches.';
