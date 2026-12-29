-- FTH sourcing engine v2 (29 Dec 2026)
-- 1) Dedupe auto-sourced leads by platform + handle.
-- 2) Track WhatsApp join-link clicks separately from confirmed joins.
-- 3) Registration trigger: copy explicit consent from auth metadata and
--    link the sourced lead (fth_lead_id) so Registered/Joined/Paid funnel
--    attribution works end to end. Consent is never inferred.

create unique index if not exists fth_leads_source_handle_uidx
  on public.fth_leads (source, lower(social_handle))
  where social_handle is not null and social_handle <> '';

alter table public.fth_lead_activities
  drop constraint if exists fth_lead_activities_activity_type_check;
alter table public.fth_lead_activities
  add constraint fth_lead_activities_activity_type_check
  check (activity_type in ('discovered','qualified','contacted','public_engagement','replied','registered','journal_claimed','whatsapp_click','whatsapp_joined','purchased','note'));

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
  v_sourced_lead_id uuid;
  v_granted_user_id uuid;
  v_activated_at timestamptz;
  v_whatsapp_opt_in boolean;
  v_email_opt_in boolean;
  v_consent_at timestamptz;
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

  -- Explicit consent exactly as ticked on the registration form.
  v_whatsapp_opt_in := coalesce((new.raw_user_meta_data ->> 'fth_whatsapp_opt_in')::boolean, false);
  v_email_opt_in := coalesce((new.raw_user_meta_data ->> 'fth_email_opt_in')::boolean, false);
  v_consent_at := case when v_whatsapp_opt_in or v_email_opt_in
    then coalesce(nullif(new.raw_user_meta_data ->> 'fth_consent_recorded_at', '')::timestamptz, now())
    else null end;

  begin
    v_sourced_lead_id := nullif(new.raw_user_meta_data ->> 'fth_lead_id', '')::uuid;
  exception when others then
    v_sourced_lead_id := null;
  end;

  v_activated_at := new.email_confirmed_at;

  insert into public.fth_growth_journal_rewards (
    user_id, offer_code, acquisition_source, acquisition_campaign,
    acquisition_medium, acquisition_content, acquisition_url, landing_page,
    activated_at, expires_at
  )
  values (
    new.id, 'FTH_FREE_JOURNAL_30D', v_source, v_campaign,
    nullif(left(new.raw_user_meta_data ->> 'fth_acquisition_medium', 80), ''),
    nullif(left(new.raw_user_meta_data ->> 'fth_acquisition_content', 120), ''),
    v_referrer, v_landing_page,
    v_activated_at, v_activated_at + interval '30 days'
  )
  on conflict (user_id) do nothing
  returning user_id into v_granted_user_id;

  if v_granted_user_id is null then
    return new;
  end if;

  select id into v_lead_id
    from public.fth_leads
   where registered_user_id = new.id
   limit 1;

  -- Link the auto-sourced prospect who clicked the tracked register link.
  if v_lead_id is null and v_sourced_lead_id is not null then
    update public.fth_leads
       set registered_user_id = new.id,
           status = 'registered',
           email = coalesce(email, new.email),
           phone = coalesce(phone, v_phone),
           whatsapp_opt_in = whatsapp_opt_in or v_whatsapp_opt_in,
           email_opt_in = email_opt_in or v_email_opt_in,
           consent_note = case when v_whatsapp_opt_in or v_email_opt_in
             then 'Ticked opt-in checkbox(es) on FTH registration form.' else consent_note end,
           consent_recorded_at = coalesce(consent_recorded_at, v_consent_at),
           updated_at = now()
     where id = v_sourced_lead_id
       and registered_user_id is null
     returning id into v_lead_id;
  end if;

  if v_lead_id is null and new.email is not null then
    update public.fth_leads
       set registered_user_id = new.id,
           status = 'registered',
           email = coalesce(email, new.email),
           phone = coalesce(phone, v_phone),
           whatsapp_opt_in = whatsapp_opt_in or v_whatsapp_opt_in,
           email_opt_in = email_opt_in or v_email_opt_in,
           consent_note = case when v_whatsapp_opt_in or v_email_opt_in
             then 'Ticked opt-in checkbox(es) on FTH registration form.' else consent_note end,
           consent_recorded_at = coalesce(consent_recorded_at, v_consent_at),
           updated_at = now()
     where id = (
       select id from public.fth_leads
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
      product_interest, status, whatsapp_opt_in, email_opt_in,
      consent_note, consent_recorded_at, notes
    )
    values (
      new.id, coalesce(v_full_name, 'FTH trader'), new.email, v_phone,
      v_lead_source, v_referrer, 'unknown', 'registered',
      v_whatsapp_opt_in, v_email_opt_in,
      case when v_whatsapp_opt_in or v_email_opt_in
        then 'Ticked opt-in checkbox(es) on FTH registration form.' else null end,
      v_consent_at,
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
      select id into v_lead_id from public.fth_leads
       where registered_user_id = new.id limit 1;
    end if;
  end if;

  if v_lead_id is not null then
    insert into public.fth_lead_activities (lead_id, activity_type, channel, details)
    values (v_lead_id, 'registered', 'website',
      'Website registration email verified. Acquisition source: ' || v_source ||
      case when v_campaign is not null then '; campaign: ' || v_campaign else '' end || '.');
    insert into public.fth_lead_activities (lead_id, activity_type, channel, details)
    values (v_lead_id, 'journal_claimed', 'website',
      'One-month Basic Trade Journal reward automatically activated after email verification. Reward expires ' ||
      to_char(v_activated_at + interval '30 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || '.');
  end if;

  return new;
end;
$$;

revoke all on function public.fth_grant_free_journal_after_email_verification() from public, anon, authenticated;
