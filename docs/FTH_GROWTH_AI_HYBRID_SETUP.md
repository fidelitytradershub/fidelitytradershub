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
| `FTH_GROWTH_AI_MODEL` | No | Optional model override. Defaults to `gpt-6-luna`. |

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

## Cost and usage

Each successful draft generation makes an OpenAI Responses API request. Monitor API usage and set a suitable project spend limit in the API platform. ChatGPT subscription billing and API billing are separate.

## Not included in this release

- Automatic X, TikTok, Instagram, Facebook or YouTube discovery.
- Automatic social publishing or scheduling.
- WhatsApp Business API or email campaign delivery.
- Automated follow-up sequences.
- Paid-ad integrations.
- Automatic website registration or free-journal conversion attribution.

These should be added only after the human-reviewed flow is tested and the necessary platform accounts, permissions, and event integrations are confirmed.
