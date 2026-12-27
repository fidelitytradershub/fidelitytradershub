-- FTH Growth AI: broader forex-audience discovery.
-- Adds explainable audience relevance metadata and a non-buyer prospect type.

alter table public.fth_growth_prospect_candidates
  add column if not exists audience_category text not null default 'forex_conversation',
  add column if not exists audience_score integer not null default 40,
  add column if not exists evidence_signals text[] not null default '{}';

alter table public.fth_growth_prospect_candidates
  drop constraint if exists fth_growth_prospect_candidates_prospect_type_check;

alter table public.fth_growth_prospect_candidates
  add constraint fth_growth_prospect_candidates_prospect_type_check
  check (prospect_type in ('individual_trader', 'forex_interested_person', 'creator_or_educator', 'trading_community'));

alter table public.fth_growth_prospect_candidates
  drop constraint if exists fth_growth_prospect_candidates_audience_category_check;

alter table public.fth_growth_prospect_candidates
  add constraint fth_growth_prospect_candidates_audience_category_check
  check (audience_category in ('forex_profile', 'forex_conversation', 'influencer_audience', 'trading_community', 'trading_tools_interest'));

alter table public.fth_growth_prospect_candidates
  drop constraint if exists fth_growth_prospect_candidates_audience_score_check;

alter table public.fth_growth_prospect_candidates
  add constraint fth_growth_prospect_candidates_audience_score_check
  check (audience_score between 0 and 100);

create index if not exists fth_growth_candidates_audience_score_idx
  on public.fth_growth_prospect_candidates (audience_score desc, created_at desc);

comment on column public.fth_growth_prospect_candidates.audience_score is
  'Explainable heuristic score for relevance to the forex audience; it is not a prediction of purchase intent.';
comment on column public.fth_growth_prospect_candidates.evidence_signals is
  'Public text or source signals that explain why a candidate matched the FTH forex audience criteria.';
comment on column public.fth_growth_prospect_candidates.audience_category is
  'Forex profile, public forex conversation, influencer audience reply, trading community, or trading tools discussion.';
