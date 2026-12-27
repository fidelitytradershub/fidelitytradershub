-- FTH Growth AI: one-time 30-day Basic Trade Journal signup reward.
-- The reward is granted automatically when the signup email is confirmed.
-- Apply after 20261226170000_fth_lead_centre.sql.

create table if not exists public.fth_free_journal_rewards (
  user_id uuid primary key references auth.users(id) on delete cascade,
  offer_code text not null default 'FTH_FREE_JOURNAL_30D',
  plan text not null default 'free' check (plan = 'free'),
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint fth_free_journal_rewards_positive_period
    check (expires_at > starts_at)
);

create table if not exists public.fth_growth_signup_attributions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  lead_id uuid not null unique references public.fth_leads(id) on delete cascade,
  acquisition_source text not null,
  acquisition_campaign text,
  acquisition_medium text,
  acquisition_content text,
  referrer_url text,
  landing_page text,
  created_at timestamptz not null default now()
);

alter table public.fth_free_journal_rewards enable row level security;
alter table public.fth_growth_signup_attributions enable row level security;

drop policy if exists "FTH admins can view free journal rewards" on public.fth_free_journal_rewards;
create policy "FTH admins can view free journal rewards"
  on public.fth_free_journal_rewards
  for select
  to authenticated
  using (public.fth_lead_centre_is_admin());

drop policy if exists "FTH admins can view signup attributions" on public.fth_growth_signup_attributions;
create policy "FTH admins can view signup attributions"
  on public.fth_growth_signup_attributions
  for select
  to authenticated
  using (public.fth_lead_centre_is_admin());

revoke all on public.fth_free_journal_rewards from anon, authenticated;
revoke all on public.fth_growth_signup_attributions from anon, authenticated;
grant select on public.fth_free_journal_rewards to authenticated;
grant select on public.fth_growth_signup_attributions to authenticated;

create or replace function public.get_my_fth_free_journal_access()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_reward public.fth_free_journal_rewards%rowtype;
  v_now timestamptz := now();
begin
  if auth.uid() is null then
    return jsonb_build_object(
      'has_grant', false,
      'allowed', false,
      'plan', 'free',
      'source', 'fth_free_journal_offer'
    );
  end if;

  select *
    into v_reward
    from public.fth_free_journal_rewards
   where user_id = auth.uid();

  if not found then
    return jsonb_build_object(
      'has_grant', false,
      'allowed', false,
      'plan', 'free',
      'source', 'fth_free_journal_offer'
    );
  end if;

  return jsonb_build_object(
    'has_grant', true,
    'allowed', v_reward.starts_at <= v_now and v_reward.expires_at > v_now,
    'plan', 'free',
    'source', 'fth_free_journal_offer',
    'starts_at', v_reward.starts_at,
    'expires_at', v_reward.expires_at,
    'days_remaining', greatest(
      0,
      ceil(extract(epoch from (v_reward.expires_at - v_now)) / 86400)::integer
    )
  );
end;
$$;

revoke all on function public.get_my_fth_free_journal_access() from public, anon;
grant execute on function public.get_my_fth_free_journal_access() to authenticated;

create or replace function public.fth_grant_free_journal_on_email_confirmation()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_metadata jsonb;
  v_source text;
  v_channel text;
  v_name text;
  v_phone text;
  v_email text;
  v_referrer text;
  v_campaign text;
  v_medium text;
  v_content text;
  v_landing_page text;
  v_lead_id uuid;
  v_existing_lead_id uuid;
  v_now timestamptz := now();
begin
  -- Only the dedicated FTH one-month journal offer participates.
  if new.email_confirmed_at is null then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.email_confirmed_at is not null then
    return new;
  end if;

  v_metadata := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  if v_metadata ->> 'fth_free_journal_offer' is distinct from 'FTH_FREE_JOURNAL_30D' then
    return new;
  end if;

  -- Idempotency: a repeated auth event must never extend the reward or
  -- create another CRM lead for the same registered user.
  select lead_id
    into v_existing_lead_id
    from public.fth_growth_signup_attributions
   where user_id = new.id;

  if v_existing_lead_id is not null then
    return new;
  end if;

  v_email := lower(coalesce(new.email, ''));
  v_name := coalesce(
    nullif(trim(v_metadata ->> 'full_name'), ''),
    nullif(trim(v_metadata ->> 'nickname'), ''),
    nullif(split_part(v_email, '@', 1), ''),
    'FTH member'
  );
  v_phone := coalesce(
    nullif(trim(v_metadata ->> 'phone_number'), ''),
    nullif(trim(v_metadata ->> 'phone'), '')
  );

  v_source := lower(trim(coalesce(v_metadata ->> 'fth_acquisition_source', 'website')));
  v_source := case
    when v_source in ('twitter', 'twitter.com', 'x.com') then 'x'
    when v_source in ('x', 'tiktok', 'instagram', 'facebook', 'youtube', 'whatsapp', 'referral') then v_source
    when v_source = 'reddit' then 'other'
    else 'website'
  end;
  v_channel := case when v_source in ('x', 'tiktok', 'instagram', 'facebook', 'youtube', 'whatsapp') then v_source else 'website' end;

  v_referrer := nullif(trim(v_metadata ->> 'fth_acquisition_url'), '');
  if v_referrer is not null and v_referrer !~* '^https?://' then
    v_referrer := null;
  end if;
  v_campaign := nullif(left(coalesce(v_metadata ->> 'fth_acquisition_campaign', ''), 120), '');
  v_medium := nullif(left(coalesce(v_metadata ->> 'fth_acquisition_medium', ''), 80), '');
  v_content := nullif(left(coalesce(v_metadata ->> 'fth_acquisition_content', ''), 120), '');
  v_landing_page := nullif(left(coalesce(v_metadata ->> 'fth_landing_page', ''), 200), '');

  insert into public.fth_free_journal_rewards (
    user_id, offer_code, plan, starts_at, expires_at
  ) values (
    new.id, 'FTH_FREE_JOURNAL_30D', 'free', v_now, v_now + interval '30 days'
  )
  on conflict (user_id) do nothing;

  insert into public.fth_leads (
    full_name,
    email,
    phone,
    source,
    source_url,
    product_interest,
    status,
    whatsapp_opt_in,
    email_opt_in,
    notes,
    created_by,
    created_at,
    updated_at
  ) values (
    v_name,
    nullif(v_email, ''),
    v_phone,
    v_source,
    v_referrer,
    'unknown',
    'registered',
    false,
    false,
    concat(
      'Registered through the FTH 30-day Basic Trade Journal offer.',
      case when v_campaign is not null then ' Campaign: ' || v_campaign || '.' else '' end,
      ' No WhatsApp or email marketing permission was assumed.'
    ),
    null,
    v_now,
    v_now
  )
  returning id into v_lead_id;

  insert into public.fth_growth_signup_attributions (
    user_id,
    lead_id,
    acquisition_source,
    acquisition_campaign,
    acquisition_medium,
    acquisition_content,
    referrer_url,
    landing_page,
    created_at
  ) values (
    new.id,
    v_lead_id,
    v_source,
    v_campaign,
    v_medium,
    v_content,
    v_referrer,
    v_landing_page,
    v_now
  )
  on conflict (user_id) do nothing;

  insert into public.fth_lead_activities (
    lead_id, activity_type, channel, details, created_by, created_at
  ) values
    (
      v_lead_id,
      'registered',
      v_channel,
      'Website registration completed after email verification through the FTH free Basic Trade Journal offer.',
      null,
      v_now
    ),
    (
      v_lead_id,
      'journal_claimed',
      'website',
      'Automatic 30-day Basic Trade Journal reward activated after email verification.',
      null,
      v_now
    );

  return new;
end;
$$;

drop trigger if exists fth_grant_free_journal_on_email_confirmation on auth.users;
create trigger fth_grant_free_journal_on_email_confirmation
  after insert or update of email_confirmed_at on auth.users
  for each row
  execute function public.fth_grant_free_journal_on_email_confirmation();

comment on table public.fth_free_journal_rewards is
  'One-time FTH signup reward. Starts on email confirmation and expires after 30 days; does not grant Trade Journal Pro.';
comment on table public.fth_growth_signup_attributions is
  'Private signup attribution linking verified FTH promotional signups to the admin lead register.';
