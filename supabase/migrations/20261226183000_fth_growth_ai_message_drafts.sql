-- FTH Growth AI hybrid workflow: AI drafts require human approval and manual send confirmation.
create table if not exists public.fth_lead_message_drafts (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.fth_leads(id) on delete cascade,
  channel text not null check (channel in ('public_social', 'whatsapp', 'email')),
  purpose text not null default 'first_touch'
    check (purpose in ('first_touch', 'reply', 'follow_up')),
  product_recommendation text not null default 'unknown'
    check (product_recommendation in ('prop_firm', 'tradingview', 'both', 'unknown')),
  qualification_score integer not null default 0
    check (qualification_score between 0 and 100),
  qualification_reason text not null default '',
  draft_text text not null,
  status text not null default 'draft'
    check (status in ('draft', 'approved', 'rejected', 'sent_manually')),
  created_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  sent_by uuid references auth.users(id) on delete set null,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists fth_lead_message_drafts_lead_created_idx
  on public.fth_lead_message_drafts (lead_id, created_at desc);
create index if not exists fth_lead_message_drafts_status_created_idx
  on public.fth_lead_message_drafts (status, created_at desc);

revoke all on public.fth_lead_message_drafts from anon;
grant select, insert, update on public.fth_lead_message_drafts to authenticated;
alter table public.fth_lead_message_drafts enable row level security;

drop policy if exists "FTH admins can manage lead message drafts" on public.fth_lead_message_drafts;
create policy "FTH admins can manage lead message drafts"
  on public.fth_lead_message_drafts
  for all
  to authenticated
  using (public.fth_lead_centre_is_admin())
  with check (public.fth_lead_centre_is_admin());

comment on table public.fth_lead_message_drafts is
  'AI-assisted draft queue. AI never sends messages; an FTH admin must approve and manually send each message.';
