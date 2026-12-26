-- FTH Growth AI: first-party prospect and activity tracking.
-- Apply this migration in the Supabase SQL Editor before using the Admin Lead Centre.

create extension if not exists pgcrypto;

create table if not exists public.fth_leads (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  social_handle text,
  email text,
  phone text,
  source text not null default 'other'
    check (source in ('x', 'tiktok', 'instagram', 'facebook', 'youtube', 'whatsapp', 'website', 'referral', 'other')),
  source_url text,
  product_interest text not null default 'unknown'
    check (product_interest in ('prop_firm', 'tradingview', 'both', 'unknown')),
  status text not null default 'new'
    check (status in ('new', 'qualified', 'contacted', 'replied', 'registered', 'whatsapp_joined', 'customer', 'not_interested')),
  whatsapp_opt_in boolean not null default false,
  email_opt_in boolean not null default false,
  consent_note text,
  consent_recorded_at timestamptz,
  notes text,
  first_contacted_at timestamptz,
  last_contacted_at timestamptz,
  last_contact_channel text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.fth_lead_activities (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.fth_leads(id) on delete cascade,
  activity_type text not null
    check (activity_type in ('discovered', 'qualified', 'contacted', 'public_engagement', 'replied', 'registered', 'journal_claimed', 'whatsapp_joined', 'purchased', 'note')),
  channel text
    check (channel is null or channel in ('x', 'tiktok', 'instagram', 'facebook', 'youtube', 'whatsapp', 'email', 'website', 'public_social', 'manual', 'other')),
  details text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists fth_leads_created_at_idx on public.fth_leads (created_at desc);
create index if not exists fth_leads_status_idx on public.fth_leads (status);
create index if not exists fth_leads_source_idx on public.fth_leads (source);
create index if not exists fth_leads_interest_idx on public.fth_leads (product_interest);
create index if not exists fth_lead_activities_lead_created_idx on public.fth_lead_activities (lead_id, created_at desc);
create index if not exists fth_lead_activities_type_created_idx on public.fth_lead_activities (activity_type, created_at desc);

-- Admin gate follows the existing FTH admin roles: admin, super_admin and finance.
create or replace function public.fth_lead_centre_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role in ('admin', 'super_admin', 'finance')
  );
$$;

revoke all on function public.fth_lead_centre_is_admin() from public;
grant execute on function public.fth_lead_centre_is_admin() to authenticated;

revoke all on public.fth_leads from anon;
revoke all on public.fth_lead_activities from anon;
grant select, insert, update, delete on public.fth_leads to authenticated;
grant select, insert, update, delete on public.fth_lead_activities to authenticated;

alter table public.fth_leads enable row level security;
alter table public.fth_lead_activities enable row level security;

drop policy if exists "FTH admins can manage leads" on public.fth_leads;
create policy "FTH admins can manage leads"
  on public.fth_leads
  for all
  to authenticated
  using (public.fth_lead_centre_is_admin())
  with check (public.fth_lead_centre_is_admin());

drop policy if exists "FTH admins can manage lead activities" on public.fth_lead_activities;
create policy "FTH admins can manage lead activities"
  on public.fth_lead_activities
  for all
  to authenticated
  using (public.fth_lead_centre_is_admin())
  with check (public.fth_lead_centre_is_admin());

comment on table public.fth_leads is
  'FTH first-party lead register. Keep contact permission explicit; do not use it as a scraped-contact list.';
comment on table public.fth_lead_activities is
  'Auditable timeline for manually recorded FTH lead, outreach, registration, community and purchase events.';
