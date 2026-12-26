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
