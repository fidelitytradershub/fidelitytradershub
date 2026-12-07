-- Store the official public website separately from a firm's registration/affiliate URL.
alter table public.prop_firms
  add column if not exists website_url text;

comment on column public.prop_firms.website_url is
  'Official public website for customer research; separate from registration_url.';
