-- Add a separate public evidence URL so people and the post/comment used to discover them are distinct.
alter table public.fth_growth_prospect_candidates
  add column if not exists source_evidence_url text;

comment on column public.fth_growth_prospect_candidates.source_url is
  'Public profile/channel URL of the person or entity candidate.';
comment on column public.fth_growth_prospect_candidates.source_evidence_url is
  'Public post/comment URL that provides the evidence for why the candidate was discovered.';
