# FTH Lead Centre — setup and scope

## What this release provides

- Admin-only lead register for prospects found by the FTH team.
- Source, product-interest and pipeline-status filters.
- Separate WhatsApp and email marketing opt-in fields, including a note recording where consent came from.
- Activity history for outreach, replies, website registrations, free-journal claims, WhatsApp joins and purchases.
- Exact database counts for the dashboard metrics.
- CSV export of the currently filtered prospect list.
- Contact shortcuts are displayed only when the corresponding opt-in is recorded.

## Apply the database migration

1. Open the FTH Supabase project.
2. Open SQL Editor and create a new query.
3. Paste and run `supabase/migrations/20261226170000_fth_lead_centre.sql`.
4. Return to `/admin`, choose **AI Lead Centre**, and click **Refresh**.

The migration creates two tables with row-level security. Reads and writes are limited to authenticated users whose `profiles.role` is `admin`, `super_admin` or `finance`, matching the existing dashboard access check.

## Metric meanings

- **Prospects added**: all records in `fth_leads`.
- **Qualified**: leads whose current status is `qualified`.
- **People reached**: unique prospects with a `first_contacted_at` timestamp. The outreach button only records a completed action; it does not send a message.
- **Replies, registrations, free journals, WhatsApp joins and purchases**: activity events logged by an admin. For registrations/community membership, confirm the event before logging it. Purchases should be recorded only after payment/order verification in the existing FTH sales workflow.

The prospect list displays the latest 300 leads, while the KPI counts use exact database counts across all records.

## Not included yet

This release does **not** automatically search X/TikTok/WhatsApp, scrape phone numbers, send DMs, or deliver bulk messages. Those capabilities need separate approved platform integrations and consent-aware workflows. It also does not yet auto-create a lead when someone claims the free journal on the public website. That should be a follow-on integration using the site's registration event and campaign tracking.

## Hybrid AI message workflow

This phase adds an AI-assisted review workbench inside **Admin → AI Lead Centre**:

1. Add a prospect using a public social profile/post URL, or record a person's voluntarily supplied contact details and the matching opt-in.
2. Select the prospect, a permitted channel and a message purpose. For public replies and all replies/follow-ups, paste the public post or conversation context.
3. The server verifies the signed-in admin and checks channel permission before calling the OpenAI API.
4. AI returns a cautious qualification score, a recommended product category and a concise message draft. The draft is saved with status `draft`.
5. An FTH admin can edit and save the wording, approve it or reject it.
6. After approval, copy the message and send it yourself on the chosen platform. Only then select **I sent this manually** and confirm. This records the manually completed action; the website does not send the message.

**No automated messages are sent.** A draft or an approval does not count as outreach. The system records a send only after an admin confirms that the message was manually sent. WhatsApp and email drafts are blocked unless the prospect has the respective contact detail and an explicit opt-in recorded. Public social drafts require a public social source URL and user-supplied post context.

### Required environment variable for AI drafting

The AI drafting route requires an OpenAI API key stored server-side in Vercel:

- In the Vercel project **fidelitytradershub-frontend**, open **Settings → Environment Variables**.
- Add `OPENAI_API_KEY` and paste your own OpenAI API key as its value.
- Set it for the **Production** environment (and Preview too, only if you want to test draft generation in preview deployments).
- Optionally add `OPENAI_MODEL` with value `gpt-4.1-mini`. The route uses that model by default when the variable is omitted.
- Redeploy the frontend after saving the variable.

Do not name the secret `NEXT_PUBLIC_OPENAI_API_KEY`, do not put it in browser code, and do not paste it into chat or GitHub. API usage may incur charges in your OpenAI account; review its usage and billing limits.

### Privacy and current limitations

The AI request uses the prospect's name/public handle, source, public source URL, declared product interest, pipeline status and the public/conversation context entered by an admin. It does not send the stored phone number, email address or consent note to OpenAI. Do not paste private messages, passwords, financial account details or sensitive personal information into the context field.

Automated discovery of public buying-intent posts, automatic social replies, WhatsApp Business sending, email delivery and automatic free-journal registration attribution are not part of this phase. They require separate platform/provider connections and permission-aware implementation. The current workflow is intentionally human-approved and manually sent.

## Simple Growth AI (28 Dec 2026 rebuild)

Dashboard shows only five numbers: Found, Contacted, Registered, Joined, Paid.
Free public-conversation searches (X/TikTok/YouTube/Facebook) replace paid X API
discovery as the default; X credits are not required. Share the registration
link; traders supply phone number and optional WhatsApp/email consent at
registration (stored in auth metadata as fth_whatsapp_opt_in / fth_email_opt_in).
No scraped numbers, no automatic sending: admin copies/edits a human template
or AI draft, approves, and sends manually. WhatsApp group:
https://chat.whatsapp.com/F00u9rV9jx26kLTmyJtLtB
OPENAI_API_KEY (Vercel Production, server-side only) is needed only for AI
draft generation; templates work without it.


## Autonomous sourcing engine v2 (29 Dec 2026)

Daily Vercel Cron 07:00 UTC (08:00 Nigeria) calls
`/api/admin/growth-ai/source`. It finds public Nigerian forex prospects
from official APIs only, scores intent, deduplicates, inserts them into
`fth_leads` (Found), logs `discovered` activity, and creates a
human message draft in `fth_lead_message_drafts` for admin approval.
Nothing is ever sent automatically; no phone numbers are scraped.

- YouTube: official Data API v3 (free quota). Needs `YOUTUBE_API_KEY`
  in Vercel Production. Searches Nigerian forex videos and reads public
  comments for intent.
- X: recent search only if `X_API_BEARER_TOKEN` has credits. Depleted
  credits are reported as a blocker; do not buy credits without approval.
- TikTok/Facebook: no free official public-conversation search API.
  Prospects found by the scheduled research agent enter via admin
  seed ingest (`seedProspects`) for the same qualification/dedupe/draft
  pipeline. Never scrape or use fake accounts.
- Drafts contain a tracked registration link (`lead=<id>`) and tracked
  WhatsApp join link (`/api/funnel/whatsapp?lead=<id>`). Registration
  links back to the sourced lead and copies explicit opt-in consent;
  WhatsApp clicks are logged as `whatsapp_click` (confirm actual group
  membership before marking Joined).
- Required Vercel Production env: `CRON_SECRET`,
  `SUPABASE_SERVICE_ROLE_KEY`, `YOUTUBE_API_KEY` (free). Optional:
  `X_API_BEARER_TOKEN`, `OPENAI_API_KEY` (AI drafts; templates work
  without it).
- Apply migration `20261229090000_fth_sourcing_v2.sql` in Supabase.
- Dashboard: Found = discovered activity, Contacted = first_contacted_at,
  Registered/Joined/Paid = confirmed activities. Clients are not
  guaranteed; admin approves and sends every message manually.
