# FTH Growth AI — Hybrid Follow-up Copilot

## What this release adds

The Admin Lead Centre now includes a human-reviewed AI follow-up copilot. It uses the existing FTH lead register and helps a team member prepare:

- A recommended next action for a prospect.
- A tailored message draft for an allowed channel.
- A light follow-up suggestion where appropriate.
- A final human-review reminder.

The copilot does not send messages, publish posts, scrape social platforms, or change lead status when a draft is generated.

## Required existing setup

The existing Lead Centre migration must already be applied in Supabase:

`supabase/migrations/20261226170000_fth_lead_centre.sql`

The API route uses the existing `fth_lead_centre_is_admin()` database function and `fth_leads` table. This feature does not require another database migration.

## Environment variables

Set these in the Vercel project that deploys the FTH Next.js website:

| Variable | Required | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | Yes | Server-side key used for Growth AI draft generation. |
| `FTH_GROWTH_AI_MODEL` | No | Optional model override for follow-up drafting. Defaults to `gpt-6-luna`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Required for scheduled discovery | Server-side Supabase service role key used only by the protected daily job. Never expose it to the browser. |
| `CRON_SECRET` | Required for scheduled discovery | Random secret of at least 16 characters used to authenticate Vercel's scheduled request. Never commit it to Git or share it in chat. |
| `X_API_BEARER_TOKEN` | Required for X-only discovery | Server-side X developer bearer token used to search recent public posts and selected-account replies. Never expose it to the browser. |
| `FTH_X_INFLUENCER_HANDLES` | Optional | Up to three comma-separated public X usernames used by the daily scheduled search for replies. |

Keep `OPENAI_API_KEY` server-side. Do not add a `NEXT_PUBLIC_` prefix, commit the key to Git, or paste it into source files.

After setting or changing environment variables, redeploy the relevant Vercel project so the server route receives them.

## How the team uses it

1. Sign in with an FTH admin account and open Admin → Lead Centre.
2. Select a prospect.
3. Select one of the contact routes shown as available.
4. Add only useful conversation context and confirmed offer details. Do not enter phone numbers, email addresses, passwords, account credentials, payment details, or sensitive information in the context box.
5. Generate the draft.
6. Read and edit the recommendation and message. Check all prices, product terms, URLs and claims against the current FTH offer.
7. Copy the message and send it yourself through the selected channel.
8. Only after sending, click **I sent this — log outreach** to record the activity.

## Contact permission rules

- WhatsApp is available only when a phone number and explicit WhatsApp marketing opt-in are recorded.
- Email is available only when an email address and explicit email marketing opt-in are recorded.
- Public social replies require a supported social source and a linked public post/profile URL. The copilot is instructed to draft a public reply, not a private DM.
- The server re-reads the lead and checks the allowed channel. It does not trust the browser's eligibility flag.
- Phone numbers and email addresses are used for server-side eligibility checks and are not included in the AI provider request.

## FTH product guidance built into the prompt

- Prop Firm accounts and TradingView subscriptions remain the two primary sales priorities.
- The free basic trading journal is a registration incentive.
- Trade Journal Pro remains a separate paid upgrade.
- The AI must not invent prices, discounts, deadlines, scarcity, testimonials, product features, guaranteed funding, pass rates, profits, or financial outcomes.

## Automatic one-month Basic Trade Journal reward

The registration page marks the public FTH offer as `FTH_FREE_JOURNAL_30D` and records available UTM/referrer attribution. A database trigger grants a one-time 30-day Basic Trade Journal reward only when the user verifies their email. The timer starts at `auth.users.email_confirmed_at`, not at form submission.

The trigger also links a discovered lead by email where possible, or creates a new website lead. It records `registered` and `journal_claimed` activities, so the Admin Lead Centre can count verified registrations and activated free journals. WhatsApp and email opt-ins remain false; registration does not imply marketing consent. Existing paid Pro access always takes precedence. After the 30-day reward expires, the access RPC returns `allowed: false` for that promotional entitlement.

Apply this migration after the Lead Centre and prospect-discovery migrations:

`supabase/migrations/20261227095100_fth_growth_journal_trial.sql`

The journal welcome banner uses the official FTH WhatsApp Community invite supplied by FTH as its default. `NEXT_PUBLIC_FTH_COMMUNITY_INVITE_URL` can optionally override that default if the invite changes; configure the new value in Vercel and redeploy.

## Cost and usage

Each successful draft generation makes an OpenAI Responses API request. Monitor API usage and set a suitable project spend limit in the API platform. ChatGPT subscription billing and API billing are separate.

## Not included in this release

- Guaranteed coverage of every post or account on social platforms; public web search only returns indexed pages.
- Automatic private DMs, WhatsApp Business API campaigns or email campaigns.
- Automatic social publishing or paid-ad integrations.
- Fully automated multi-step sales follow-up sequences.
- Automatic confirmation that a person joined a private WhatsApp/Telegram group; community joins are recorded when confirmed by the FTH team.

These require additional platform permissions, approved delivery accounts, and further integration work.


## Public prospect discovery — X-only acquisition milestone

The Admin Lead Centre includes a **Public Prospect Discovery** workspace. This release searches X only. It does not use Firecrawl, YouTube, Reddit, Instagram, Facebook, TikTok or general web search as discovery sources.

The discovery workflow:

1. Search X Recent Search for public forex-related posts from the previous seven days, including forex profiles, currency pairs, XAUUSD, GBPUSD, price action, chart analysis, trading setups, technical analysis, trading psychology and forex learning.
2. Resolve each returned post's public author profile and keep the author profile URL separate from the exact post URL used as evidence.
3. Optionally search public replies under up to three selected forex educators or large X accounts. Each reply is preserved as evidence and each commenter resolves to their public X profile where the API returns that profile.
4. Apply broad forex-audience matching rather than requiring buying intent. A person can qualify because they post about forex or meaningfully reply in a selected forex conversation. A relevance score is an audience signal, not a prediction of willingness to pay.
5. Skip clear vendor promotions, referral spam and obvious advertisements.
6. Save candidates for human review. Adding a candidate to the Lead Centre does not mean that the person consented to marketing.

### X API configuration

Set these server-side Vercel variables:

- `X_API_BEARER_TOKEN` — required for both manual and scheduled X discovery.
- `FTH_X_INFLUENCER_HANDLES` — optional; up to three comma-separated public X usernames for the scheduled reply search.

An admin can also enter up to three X usernames during a manual search. The API token must be available in the Vercel environment serving the Preview or Production deployment being tested. Do not use a `NEXT_PUBLIC_` prefix, commit the token to Git, or paste it into source files.

The X Recent Search endpoint returns posts from the last seven days and allows up to 100 posts per request. This implementation makes one bounded general search per run, plus one account lookup and one reply search for each configured educator handle. It does not paginate through the full seven days, scrape every reply, access private accounts, or provide historical search. X API usage is metered under the current developer platform terms; review the Developer Console's credit and usage page before running repeated searches.

X Premium on a personal account is separate from X Developer API access. A paid X subscription does not by itself provide the API bearer token needed by FTH.

### Database migrations

The broader forex-audience migration has already been applied according to the project owner:

`supabase/migrations/20261227100000_fth_broader_forex_audience_discovery.sql`

The evidence-link migration is also required so the candidate's X profile and the specific post/reply that qualified them are stored separately:

`supabase/migrations/20261227103000_fth_candidate_evidence_links.sql`

Run the second migration in Supabase SQL Editor if it has not already been applied. It adds the nullable `source_evidence_url` column. No YouTube API key or Google Cloud setup is needed for this release.

### Search results and safeguards

The dashboard reports X posts returned, profiles identified, forex posts matched, replies scanned, promotions skipped, qualified people, new candidates saved and duplicates skipped. Each candidate displays:

- The public X profile.
- A direct link to the exact X post or reply used as evidence.
- The reason it matched and the forex-audience score.
- A note when the public evidence does not establish a Nigerian location.

The system does not claim every commenter is a confirmed forex trader or a buyer. It does not collect private phone numbers or email addresses and does not send DMs, WhatsApp messages or emails. Obtain explicit opt-in before WhatsApp or email marketing.

## Automatic one-month Basic Trade Journal signup reward

The registration page attaches the FTH free-journal offer code and campaign attribution to new signups. The reward is **not** activated merely by submitting the registration form: it is automatically granted when Supabase confirms the signup email. The customer does not need a separate admin approval or reward claim.

Apply these migrations in order in the Supabase SQL Editor:

1. `supabase/migrations/20261226170000_fth_lead_centre.sql`
2. `supabase/migrations/20261226181500_fth_growth_ai_prospect_discovery.sql`
3. `supabase/migrations/20261227095100_fth_growth_journal_trial.sql`

The reward migration:
- Creates a one-time reward record per auth user.
- Starts a 30-day Basic Trade Journal period at email confirmation.
- Never grants Trade Journal Pro.
- Makes the journal access page recognise the reward and stop treating it as active after expiry.
- Creates the FTH Lead Centre registration and free-journal activation activities exactly once.
- Records the UTM/source fields passed through the registration URL.
- Does not turn on WhatsApp or email marketing consent.

For source attribution, use signup links with `utm_source=x`, `utm_source=tiktok`, `utm_source=instagram`, or `utm_source=facebook` (and a `utm_campaign`, such as `fth-free-journal`). The registration form saves those values with the signup so the verified registration can be counted under its source.

### FTH community invitation

The official FTH WhatsApp Community invitation supplied by the owner is included as the default destination for the **Join FTH Community** button on the active free-journal welcome banner. `NEXT_PUBLIC_FTH_COMMUNITY_INVITE_URL` is optional and can override the default if the invitation changes.

The reward starts after email confirmation, not at the moment the user submits the form. The user then signs in to access the journal. If email confirmation is disabled in Supabase for a particular environment, the auth confirmation field is set at account creation and the trigger grants the offer immediately.

### Test checklist

1. Use a new test email and register through the Preview site with a source-tagged URL, for example `/register?utm_source=x&utm_campaign=fth-free-journal`.
2. Confirm that the reward has **not** appeared before email confirmation.
3. Confirm the email, then sign in.
4. Open `/trade-journal` and confirm the Basic workspace opens with the free access end date.
5. Confirm Trade Journal Pro is not shown as granted.
6. In Admin → Lead Centre, confirm one registration and one free-journal activation are recorded, with X as the source.
7. Confirm WhatsApp and email opt-in remain false.
8. Configure the community invitation URL and confirm the button opens the approved group link.

Do not use an existing customer account for the first test. The one-time reward is intentionally not reissued to the same user.


## X-only prospect discovery

FTH Growth AI prospect discovery now runs on X only. The YouTube, TikTok, Reddit, Instagram, Facebook and general-web discovery paths are out of scope for this release. They can be considered later only if FTH explicitly chooses to expand beyond X.

X discovery uses two complementary signals:

1. **Public original posts:** people whose own public X posts discuss forex, currency pairs, XAUUSD, GBPUSD, technical analysis, price action, trading setups, trading psychology or learning forex.
2. **Public replies beneath selected accounts:** people who reply to up to three selected forex educators or large X accounts. A reply must contain some relevant forex or trading context; the system does not automatically qualify every reply simply because the seed account is a forex influencer.

Recent Search covers only the preceding seven days. One request returns up to 100 posts. The implementation performs one general recent-post search and, for each selected educator handle (up to three), one public account lookup and one recent-replies search. This keeps the search bounded. It will not capture every reply, every post, all historic activity or private content.

The dashboard stores the person's public X profile separately from the original post/reply evidence link, explains the matching signals, displays a forex relevance score, deduplicates by profile, and leaves all candidates for human review. The score measures audience relevance, not purchase intent or confirmed trader status.

Use `X_API_BEARER_TOKEN` as a server-only Vercel environment variable. `FTH_X_INFLUENCER_HANDLES` is optional and accepts up to three comma-separated public usernames for the scheduled scan. Review current usage and credit pricing in the X Developer Console. X Premium is not the same as X Developer API access.

The daily Vercel Cron remains scheduled for 08:00 UTC (09:00 Nigeria time, Africa/Lagos). It requires `CRON_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, and `X_API_BEARER_TOKEN` in Production. The scheduled job discovers and saves candidates only; it never sends messages.

