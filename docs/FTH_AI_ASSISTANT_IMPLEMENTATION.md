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
- Supports TradingView, Prop Firm and General FTH enquiry categories, with a guided product-identification opening.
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
- Updated the approved FAQ bank to version 1.3 with the guided welcome/product-selection flow, corrected TradingView access explanations, prop-firm account sourcing and checkout steps, discount negotiation, warm payment acknowledgements, delivery estimates, Trade Journal Pro and mentor recommendations.
- Added a reply-construction checklist so the assistant checks the customer's intent, catalogue evidence, safety rules and next step before drafting.
- Added a General FTH questions/support category so staff are not forced to classify every enquiry as TradingView or Prop Firm. The general welcome now names TradingView, prop-firm accounts, Trade Journal Pro and Pay Small Small on eligible products.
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


## Latest owner-approved sales-flow corrections
- The assistant opens warmly, welcomes the customer to Fidelity Traders Hub and asks which product they need before launching into product-specific questions.
- TradingView options include Essential and Premium, each with Individual and Co-Sponsor/Shared where listed. Individual is for one user; Co-Sponsor/Shared pairs two customers who each pay half. Prices remain live-catalogue driven.
- Existing TradingView users are told that FTH creates a new account and transfers available setup details such as layouts, watchlists and chart patterns; the assistant must not request passwords or promise unsupported transfers.
- Prop-firm purchase guidance sends customers to FTH sign-up and Marketplace checkout; the assistant no longer constructs guessed individual listing URLs. Customers also register with the relevant prop-firm company using the email intended for the account.
- The assistant explains that many listed prop accounts originate from account holders who won them and later choose to sell, without claiming that this is true for every offer.
- Discount requests ask for the customer's comfortable amount and go to an authorised administrator. No internal discount floor is disclosed.
- Payment evidence receives a warm acknowledgement and is sent for verification; no payment is confirmed by the assistant.
- Delivery estimates are variable (some orders may take around 48 hours and others up to a week) and must be checked for the specific offer; they are not guaranteed.
- Trade Journal Pro is confirmed as a product FTH sells. Forex training is not offered; a mentor recommendation may be offered on request.
- Requests for a female team member are recorded and passed to the team without promising availability.
