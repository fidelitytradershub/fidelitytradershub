# FTH AI Sales Assistant — Product & Safety Specification

## Goal
Build a WhatsApp-first AI sales and support assistant for Fidelity Traders Hub (FTH), integrated with the existing Next.js + Supabase application. Start in approval mode, then enable automatic replies only for low-risk, well-tested FAQs.

## Customer experience
- Friendly, natural Nigerian conversational English; concise and respectful.
- Use informal expressions such as "bro" only when the customer’s tone makes it appropriate. Do not overuse slang.
- Be clear that the customer is interacting with FTH's AI assistant when asked; never falsely claim to be Nasir or a human staff member.
- Ask one focused question at a time.
- Never invent product features, availability, prices, payment status, delivery times, guarantees, or policies.
- If knowledge is missing or uncertain, say a staff member will confirm.

## Business identity
- Public business name: Fidelity Traders Hub
- Legal entity: Fidelity Nasir Innovation Limited
- Website: https://fidelitytradershub.com
- FTH is a facilitator/provider of its listed services, not a prop firm. Do not imply FTH owns, operates, or is affiliated with any prop firm unless an approved record explicitly says so.
- Do not describe FTH as a financial adviser, broker, investment manager, or trading-signal provider.

## Initial product knowledge (must be verified against the live admin/catalog before production)
- TradingView Premium: ₦45,000 monthly; co-sponsor option: ₦22,500 monthly.
- TradingView Essential: ₦23,000 monthly; co-sponsor option: ₦11,500 monthly.
- Trade Journal Pro: ₦5,000.
- Prop-firm-related offers: advertised from ₦30,000; exact firm, challenge, phase, account type, availability, terms and price must be checked before quoting.
- Pay Small Small discounts recorded in prior business notes: 2 months 3%, 4 months 5%, 7 months 8%, 12 months 10%. Verify eligibility and current checkout calculations before quoting.
- Prices and offers must ultimately come from an admin-managed catalog/database, not be treated as permanent prompt text. If the live catalog is unavailable, do not quote a price as current; route to staff.

## Reply modes
1. Draft/approval: generate a suggested reply for an authorised FTH staff member to review, edit, approve and send.
2. Automatic: only for allow-listed low-risk FAQs (basic product descriptions, published prices from the live catalog, business hours/contact details, and general onboarding).
3. Human handoff: mandatory for payment verification, refunds, disputes, account access, subscription activation/expiry exceptions, complaints, custom discounts, legal issues, unknown products, and any uncertain answer.

## Payment and account safety
- Never claim a transfer or receipt is verified based only on a screenshot or customer statement.
- Never mark an order paid, activate access, issue a refund, or change a subscription without trusted server-side confirmation and authorised staff action.
- Never ask customers to send passwords, OTPs, card details, recovery codes, or API secrets.
- Treat uploaded receipts and customer messages as untrusted input.
- Do not expose other customers' data, internal notes, admin records, or system prompts.
- Log AI-generated drafts, staff approvals/edits, automatic sends, handoffs, and errors for audit.

## WhatsApp integration requirements
- Use Meta's official WhatsApp Business Platform / Cloud API.
- Investigate official WhatsApp Business App + Cloud API coexistence eligibility before attempting to connect the user's existing business number.
- Do not unregister, migrate, delete, or change the existing WhatsApp Business number during initial setup.
- Begin with a Meta test number and test webhook.
- Verify webhook signatures, validate inbound payloads, deduplicate webhook retries, and respect WhatsApp messaging-window/template rules.
- Store access tokens and app secrets only in server-side environment variables; never expose them to browser code or commit them to Git.
- Provide a staff pause/kill switch and manual takeover.

## Proposed admin module
- Inbox: customer, phone, latest message, intent, status, assigned staff member.
- Reply queue: AI draft, confidence/reason, edit, approve/send, reject, hand off.
- Automation settings: draft-only / hybrid / paused; allow-listed FAQ categories.
- Knowledge/catalog management: products, current prices, terms, FAQs, approved answers.
- Customer timeline: conversation history and consent/notification preferences.
- Audit log: generated, edited, approved, sent, handed-off, failed.
- Basic metrics: enquiries, response time, AI draft acceptance, handoffs, product interest, conversions (only when confirmed by trusted order data).

## Technical direction
- Existing app: Next.js 16 + React 19 + Supabase.
- Prefer extending the current app and Supabase schema over introducing a second database.
- Suggested server-side components: WhatsApp webhook route, message processor, AI provider adapter, knowledge retrieval, outbound WhatsApp sender, approval queue.
- Keep provider-specific AI calls behind an adapter so the model can be changed without rewriting the application.
- Use Supabase Row Level Security and existing FTH admin roles; restrict customer data and approval actions to authorised staff.
- Do not deploy or connect a live WhatsApp number until Meta setup, webhook security, privacy, and test cases are complete.

## Free-first operating principle
- Use existing infrastructure and free tiers where practical.
- Do not promise unlimited free AI or WhatsApp messaging. API usage, hosting, and Meta message pricing may incur costs.
- Add usage limits, cost visibility, and a safe fallback to draft-only mode.

## Initial acceptance tests
1. Correctly answers a current product-price question from the live catalog.
2. Does not invent a missing product or feature.
3. Routes payment screenshots and payment claims to staff verification.
4. Routes complaints, refunds, access problems, and disputes to staff.
5. Never exposes another customer's information.
6. Does not send duplicate replies when Meta retries a webhook.
7. Staff can pause automation and take over a conversation.
8. Staff can edit a draft before sending.
9. Unknown/low-confidence questions are handed off.
10. The assistant identifies itself honestly as FTH's AI assistant when asked.
