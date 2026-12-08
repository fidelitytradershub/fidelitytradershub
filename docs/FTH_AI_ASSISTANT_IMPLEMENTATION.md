# FTH AI Sales Assistant — Implementation Status

## Included in this branch
- `app/admin/ai-assistant/page.tsx`: protected admin-only Reply Studio.
- `app/admin/page.tsx`: desktop and mobile navigation links to the Reply Studio.
- `app/api/admin/ai-assistant/draft/route.ts`: server-side AI draft endpoint.
- `docs/FTH_AI_ASSISTANT_SPEC.md`: product, safety and integration requirements.
- `docs/FTH_AI_KNOWLEDGE_BASE.md`: approved FTH business facts, customer FAQ examples, response guidance and escalation rules.

## Current behaviour
- Uses the existing Supabase authentication and profile role model.
- Restricts the page and API to signed-in `admin`, `super_admin` and `finance` users.
- Generates editable AI reply drafts through the server-side OpenAI API when configured.
- Keeps the provider key on the server; the browser sends only the signed-in user's Supabase access token.
- Supports TradingView, Prop Firm and General FTH enquiry categories.
- Uses the expanded approved FAQ knowledge base together with live Marketplace catalogue data when generating normal AI drafts.
- Applies deterministic human-handover rules before AI generation for payment, refund, complaint, access and other sensitive requests.
- Keeps every generated reply editable and subject to staff review.
- Payment verification, refunds, complaints, account access and uncertain requests must be handled by a human.
- Every AI response remains a draft. Nothing is automatically sent.

## Required hosting environment variables
Configure these in the hosting provider's server environment (for Vercel, Project Settings → Environment Variables):
- `OPENAI_API_KEY` — required secret; add it only in the hosting dashboard, never in source control or chat.
- `OPENAI_MODEL` — optional; defaults to `gpt-4.1-mini`.

The route also uses the existing server-visible `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` settings to validate the user's session and role.

AI provider usage may incur charges. ChatGPT subscription does not include API credits. Set a small provider budget/usage limit before enabling this feature. If the key is absent, the route returns a clear configuration message and the basic template fallback remains available.

## Important limitations
- This is AI-assisted drafting, not a WhatsApp-connected assistant.
- It does not read or write WhatsApp messages.
- It does not store customer conversations or drafts.
- It does not send messages or auto-reply.
- Current TradingView and Prop Firm prices are read from the live Marketplace catalogue at draft-generation time; the knowledge base does not hardcode changing prices.
- No existing WhatsApp number, Meta account, API token, webhook or production environment has been changed.
- The AI endpoint must be tested in the deployed preview with an authorised account before merge.

## Training work completed in this branch
- Added a practical FAQ bank covering FTH identity, TradingView plans and access types, prop-firm offers and rules, purchase steps, discounts, Pay Small Small, payment questions, delivery, renewals, account problems, refunds, Trade Journal scope and human handover.
- Added a reply-construction checklist so the assistant checks the customer's intent, catalogue evidence, safety rules and next step before drafting.
- Added a General FTH questions/support category so staff are not forced to classify every enquiry as TradingView or Prop Firm.
- Updated the draft endpoint so normal product enquiries use the trained AI prompt and live catalogue context instead of bypassing the AI with fixed product replies. Mandatory handover rules still run first.

## Next implementation stages
1. Run lint/build and verify the PR preview with an authorised FTH admin.
2. Reconcile product prices, plan terms and availability with the live FTH catalogue; move approved facts into a maintained knowledge source.
3. Add database tables and Row Level Security for inbox messages, draft replies, approvals, handoffs and audit events. Verify actual deployed policies before enabling writes.
4. Create Meta Business assets and configure the WhatsApp Business Platform.
5. Test with Meta's test number first. Investigate WhatsApp Business App + Cloud API coexistence eligibility before touching the existing FTH number.
6. Enable hybrid mode only after acceptance tests pass. Keep payments, refunds, complaints, account access and uncertain questions in human approval.

## Local verification
Run:
```powershell
npm install
npm run lint
npm run build
```

Then sign in with an authorised FTH admin and open `/admin/ai-assistant`. Confirm both desktop and mobile navigation. Test the API with and without `OPENAI_API_KEY`. Do not merge or deploy until build and admin regression checks pass.
