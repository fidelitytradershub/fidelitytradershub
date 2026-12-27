-- FTH Growth AI: grant one 30-day Basic Trade Journal reward after email verification.
-- This is a separate promotional entitlement; it never grants Trade Journal Pro.

alter table public.fth_leads
  add column if not exists registered_user_id uuid
  references auth.users(id) on delete set null;

create unique index if not exists fth_leads_registered_user_id_uidx
  on public.fth_leads (registered_user_id)
  where registered_user_id is not null;

create table if not exists public.fth_growth_journal_rewards (
  user_id uuid primary key references auth.users(id) on delete cascade,
  offer_code text not null default 'FTH_FREE_JOURNAL_30D'
    check (offer_code = 'FTH_FREE_JOURNAL_30D'),
  acquisition_source text not null default 'website',
  acquisition_campaign text,
  acquisition_medium text,
  acquisition_content text,
  acquisition_url text,
  landing_page text,
  activated_at timestamptz not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint fth_growth_journal_reward_dates_check check (expires_at > activated_at)
);

create index if not exists fth_growth_journal_rewards_expires_at_idx
  on public.fth_growth_journal_rewards (expires_at desc);

alter table public.fth_growth_journal_rewards enable row level security;
revoke all on public.fth_growth_journal_rewards from anon, authenticated;

-- The browser can only retrieve its own reward through the RPC below.
-- No client-side INSERT, UPDATE, or DELETE is permitted.

create or replace function public.get_my_fth_free_journal_access()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_reward public.fth_growth_journal_rewards%rowtype;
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
    from public.fth_growth_journal_rewards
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
    'allowed', v_reward.expires_at > v_now,
    'plan', 'free',
    'source', 'fth_free_journal_offer',
    'activated_at', v_reward.activated_at,
    'expires_at', v_reward.expires_at,
    'days_remaining', greatest(
      0,
      ceil(extract(epoch from (v_reward.expires_at - v_now)) / 86400.0)::integer
    ),
    'acquisition_source', v_reward.acquisition_source,
    'acquisition_campaign', v_reward.acquisition_campaign
  );
end;
$$;

revoke all on function public.get_my_fth_free_journal_access() from public, anon;
grant execute on function public.get_my_fth_free_journal_access() to authenticated;

create or replace function public.fth_grant_free_journal_after_email_verification()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_offer text;
  v_source text;
  v_lead_source text;
  v_campaign text;
  v_full_name text;
  v_phone text;
  v_referrer text;
  v_landing_page text;
  v_lead_id uuid;
  v_granted_user_id uuid;
  v_activated_at timestamptz;
begin
  if new.email_confirmed_at is null then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.email_confirmed_at is not null then
    return new;
  end if;

  v_offer := coalesce(new.raw_user_meta_data ->> 'fth_free_journal_offer', '');
  if v_offer <> 'FTH_FREE_JOURNAL_30D' then
    return new;
  end if;

  v_source := lower(coalesce(new.raw_user_meta_data ->> 'fth_acquisition_source', 'website'));
  if v_source not in ('x', 'tiktok', 'instagram', 'facebook', 'youtube', 'reddit', 'whatsapp', 'referral', 'website') then
    v_source := 'website';
  end if;

  -- fth_leads.source has a narrower allow-list than acquisition metadata.
  v_lead_source := case when v_source = 'reddit' then 'other' else v_source end;
  v_campaign := nullif(left(new.raw_user_meta_data ->> 'fth_acquisition_campaign', 120), '');
  v_phone := nullif(left(coalesce(
    new.raw_user_meta_data ->> 'phone_number',
    new.raw_user_meta_data ->> 'phone'
  ), 40), '');
  v_referrer := nullif(left(new.raw_user_meta_data ->> 'fth_acquisition_url', 800), '');
  v_landing_page := nullif(left(new.raw_user_meta_data ->> 'fth_landing_page', 300), '');
  v_full_name := nullif(trim(coalesce(
    new.raw_user_meta_data ->> 'full_name',
    concat_ws(' ', new.raw_user_meta_data ->> 'first_name', new.raw_user_meta_data ->> 'last_name'),
    split_part(coalesce(new.email, 'FTH trader'), '@', 1)
  )), '');

  v_activated_at := new.email_confirmed_at;

  insert into public.fth_growth_journal_rewards (
    user_id, offer_code, acquisition_source, acquisition_campaign,
    acquisition_medium, acquisition_content, acquisition_url, landing_page,
    activated_at, expires_at
  )
  values (
    new.id,
    'FTH_FREE_JOURNAL_30D',
    v_source,
    v_campaign,
    nullif(left(new.raw_user_meta_data ->> 'fth_acquisition_medium', 80), ''),
    nullif(left(new.raw_user_meta_data ->> 'fth_acquisition_content', 120), ''),
    v_referrer,
    v_landing_page,
    v_activated_at,
    v_activated_at + interval '30 days'
  )
  on conflict (user_id) do nothing
  returning user_id into v_granted_user_id;

  -- The primary key makes the offer one-time per auth account. If the trigger
  -- is retried, do not add duplicate CRM events or restart the 30-day clock.
  if v_granted_user_id is null then
    return new;
  end if;

  -- Link an existing prospect by email when possible; otherwise create a
  -- website registration lead. Marketing consent is never inferred.
  select id
    into v_lead_id
    from public.fth_leads
   where registered_user_id = new.id
   limit 1;

  if v_lead_id is null and new.email is not null then
    update public.fth_leads
       set registered_user_id = new.id,
           status = 'registered',
           email = coalesce(email, new.email),
           phone = coalesce(phone, v_phone),
           updated_at = now()
     where id = (
       select id
         from public.fth_leads
        where registered_user_id is null
          and lower(email) = lower(new.email)
        order by created_at desc
        limit 1
     )
     returning id into v_lead_id;
  end if;

  if v_lead_id is null then
    insert into public.fth_leads (
      registered_user_id, full_name, email, phone, source, source_url,
      product_interest, status, whatsapp_opt_in, email_opt_in, notes
    )
    values (
      new.id,
      coalesce(v_full_name, 'FTH trader'),
      new.email,
      v_phone,
      v_lead_source,
      v_referrer,
      'unknown',
      'registered',
      false,
      false,
      concat(
        'Registered and verified through the FTH website. ',
        'One-month Basic Trade Journal reward activated. ',
        'Acquisition source: ', v_source,
        case when v_campaign is not null then '; campaign: ' || v_campaign else '' end,
        '.'
      )
    )
    on conflict (registered_user_id) where registered_user_id is not null do nothing
    returning id into v_lead_id;

    if v_lead_id is null then
      select id into v_lead_id
        from public.fth_leads
       where registered_user_id = new.id
       limit 1;
    end if;
  end if;

  if v_lead_id is not null then
    insert into public.fth_lead_activities (
      lead_id, activity_type, channel, details
    )
    values (
      v_lead_id,
      'registered',
      'website',
      'Website registration email verified. Acquisition source: ' || v_source ||
        case when v_campaign is not null then '; campaign: ' || v_campaign else '' end || '.'
    );

    insert into public.fth_lead_activities (
      lead_id, activity_type, channel, details
    )
    values (
      v_lead_id,
      'journal_claimed',
      'website',
      'One-month Basic Trade Journal reward automatically activated after email verification. Reward expires ' ||
        to_char(v_activated_at + interval '30 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || '.'
    );
  end if;

  return new;
end;
$$;

revoke all on function public.fth_grant_free_journal_after_email_verification() from public, anon, authenticated;

drop trigger if exists fth_grant_free_journal_after_signup_insert on auth.users;
create trigger fth_grant_free_journal_after_signup_insert
after insert on auth.users
for each row
execute function public.fth_grant_free_journal_after_email_verification();

drop trigger if exists fth_grant_free_journal_after_email_confirmation on auth.users;
create trigger fth_grant_free_journal_after_email_confirmation
after update of email_confirmed_at on auth.users
for each row
execute function public.fth_grant_free_journal_after_email_verification();

comment on table public.fth_growth_journal_rewards is
  'One-time 30-day Basic Trade Journal reward granted by the auth.users email-confirmation trigger. It never grants Trade Journal Pro.';
