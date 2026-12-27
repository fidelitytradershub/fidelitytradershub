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
| `X_API_BEARER_TOKEN` | Optional for X replies | Server-side X developer bearer token for searching public replies under selected forex educator posts. |
| `FTH_X_INFLUENCER_HANDLES` | Optional for X replies | Up to three comma-separated public X usernames used by the daily scheduled search. |
| `YOUTUBE_API_KEY` | Optional for YouTube comments | Server-side Google API key with YouTube Data API v3 enabled. Used to read public comments on relevant videos. |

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


## Public prospect discovery — first acquisition milestone

The Admin Lead Centre now includes a **Public Prospect Discovery** workspace. An FTH admin can describe the target audience and run an on-demand public web search through Firecrawl's keyless free search endpoint. Discovery does not call OpenAI and does not require a Firecrawl API key.

The discovery workflow:

1. Search for public forex-trader profiles, posts and relevant communities using a target description.
2. Retrieve a small set of search results from public social platforms (X, Reddit, YouTube, Instagram, Facebook and TikTok).
3. Apply broad forex-audience matching instead of requiring buying intent. Eligible evidence includes public forex-related profiles and conversations, relevant instruments/strategies, and optional public replies under selected X educator accounts. Each candidate receives a transparent relevance score and evidence signals; this is not a purchase-intent prediction.
4. Save the candidate and its public source link to the discovery review queue.
5. Let an admin review the evidence and add a suitable candidate to the Lead Centre.
6. Keep WhatsApp and email permission false; discovery never supplies or infers consent.

The discovery tables require this migration:

`supabase/migrations/20261226181500_fth_growth_ai_prospect_discovery.sql`

Discovery uses Firecrawl's keyless free tier and needs no additional API key. Keyless access is rate-limited per server IP address and per day, so the feature includes a ten-minute cooldown between manual searches. The Follow-up Copilot still uses the server-side `OPENAI_API_KEY`.

### Important limits of this milestone

- Admins can trigger discovery on demand. A daily Vercel Cron is configured for 08:00 UTC (09:00 Nigeria time, Africa/Lagos). On Hobby plans, invocation may occur within the scheduled hour. Firecrawl's free keyless tier has per-IP daily limits; it is not unlimited.
- It searches public web sources; it does not scrape private groups, private profiles, phone numbers or email addresses.
- A search result is a research candidate, not proof that the person is a buyer.
- Adding a candidate to the Lead Centre does not mean they consented to marketing.
- It does not send DMs, WhatsApp messages, emails or social posts.
- Dedicated social-platform API discovery, ad lead integrations, website registration attribution, WhatsApp Business messaging and customer-service automation remain later milestones.


### Daily scheduled discovery

The root `vercel.json` configures a daily GET request to `/api/admin/growth-ai/discover` at 08:00 UTC (09:00 Nigeria time) using Vercel's documented `crons` array. The route requires an exact `Authorization: Bearer <CRON_SECRET>` header, uses the server-side `SUPABASE_SERVICE_ROLE_KEY`, and records at most one scheduled run for its fixed daily search query per UTC day.

Before the schedule can run:

1. Apply the discovery migration in Supabase.
2. Add `CRON_SECRET` (a random value of at least 16 characters) to the production Vercel project's environment variables.
3. Add `SUPABASE_SERVICE_ROLE_KEY` to that same server-side environment.
4. Confirm `OPENAI_API_KEY` is present for Follow-up Copilot message drafts. It is not needed for prospect discovery.
5. Deploy the reviewed change to production.

Vercel Cron Jobs use UTC. On Hobby plans, the job can run at any point within the scheduled hour; check the Cron Jobs page in the Vercel project after deployment to confirm it is registered and review its run history. The job only discovers and records public-source candidates; it never sends messages. The route checks for an existing run for the same daily query before starting another search.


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


## Broader forex-audience discovery

FTH discovery targets people who show public forex interest, not only people actively asking to buy. It accepts forex-related public profile bios and conversations about currency pairs, XAUUSD, GBPUSD, price action, charts, technical analysis, trading setups, trading psychology and forex learning. It excludes clear vendor promotions, referral spam and sales posts.

Each saved candidate includes an audience category, an explainable 0–100 forex-relevance score, evidence signals explaining why the public result matched, and the original public source link. The score measures relevance to the forex audience; it does not prove that someone is a trader, a Nigerian resident, or ready to purchase.

### Optional X influencer-reply discovery

To search actual public replies beneath selected forex educator posts, configure:
- `X_API_BEARER_TOKEN`: a server-side X developer API bearer token.
- `FTH_X_INFLUENCER_HANDLES`: up to three comma-separated public X usernames to monitor for the scheduled search.

The admin can also enter up to three handles during a manual search. When configured, FTH uses X's documented `to:username` search operator to find public replies to those accounts. X Recent Search covers the last seven days and is subject to the developer app's access, rate limits and pay-per-use charges. This does not capture every nested comment or historical reply.

If X API credentials are not configured, broad public-web discovery continues to work, but direct reply scanning is shown as unavailable in the search report.

Apply these migrations after the existing FTH Growth AI prospect-discovery migration, in order:

1. `supabase/migrations/20261227100000_fth_broader_forex_audience_discovery.sql`
2. `supabase/migrations/20261227103000_fth_candidate_evidence_links.sql`


### YouTube video-comment discovery

Relevant YouTube videos found in public web search are treated as source material, not people. When `YOUTUBE_API_KEY` is configured, FTH calls the YouTube Data API `commentThreads.list` method for up to three relevant public videos, reads public top-level comments and the replies returned with each thread, and saves the public commenter channel as the candidate profile when a channel URL or channel ID is available. The original comment is stored separately as source evidence. Comments that are obvious advertisements or referrals are skipped.

Public YouTube video comments can be requested with an API key; retrieving comments on YouTube posts is currently limited to selected launch partners. Comment author channel fields may be absent, in which case that commenter is not added as a person. A relevant video audience does not prove each commenter is Nigerian or a trader. The dashboard preserves the comment as evidence and flags when a Nigerian location is not established.

Configure `YOUTUBE_API_KEY` in Vercel Preview and Production as a server-side variable. Enable YouTube Data API v3 in the corresponding Google Cloud project, restrict the key to the YouTube Data API, and never use a `NEXT_PUBLIC_` prefix. Each `commentThreads.list` request costs one API quota unit; Google's default daily allocation for most non-search endpoints is 10,000 units, subject to project settings.
