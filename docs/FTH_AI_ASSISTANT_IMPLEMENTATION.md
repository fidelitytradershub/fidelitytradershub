# FTH AI Sales Assistant — Implementation Status

## What is included in this branch
- `app/admin/ai-assistant/page.tsx`: protected admin-only Reply Studio.
- `app/admin/page.tsx`: navigation links to the Reply Studio on desktop and mobile layouts.
- `docs/FTH_AI_ASSISTANT_SPEC.md`: product, safety and integration requirements.

## Current prototype behaviour
- Uses the existing Supabase browser client to check the signed-in user's profile role.
- Allows an authorised admin, super_admin or finance user to paste a customer message.
- Produces a conservative editable draft using local rules and the selected product context.
- Provides approved starter replies for greetings, payment verification, human handoff and unknown questions.
- Copies the edited draft to the clipboard.

## Important limitations
- This is a draft-only prototype, not a live AI model.
- It does not read or write WhatsApp messages.
- It does not store customer conversations or drafts.
- It does not send messages.
- Product prices in this prototype are starter reference values and must be checked against the live FTH catalogue before production use.
- No WhatsApp number, Meta account, API token, webhook or production environment has been changed.

## Next implementation stages
1. Review and merge the admin Reply Studio UI after the normal project build and regression checks.
2. Move product prices and service terms into an admin-managed knowledge/catalog source.
3. Add server-side AI generation behind an API route. Keep provider credentials in server-only environment variables; never expose them to the browser.
4. Add database tables and Row Level Security for inbox messages, draft replies, approvals, handoffs and audit events. Reuse the existing FTH profile-role model and verify actual deployed policies before enabling writes.
5. Create a Meta Business Portfolio and WhatsApp Business Platform app.
6. Test with Meta's test number first. Investigate WhatsApp Business App + Cloud API coexistence eligibility before touching the existing FTH number.
7. Enable hybrid mode only after acceptance tests pass. Keep payment, refund, complaints, account access and uncertain questions in human approval.

## Local verification required
Run:
```powershell
npm install
npm run lint
npm run build
```

Then sign in with an authorised FTH admin and open `/admin/ai-assistant`. Confirm the link appears in both desktop and mobile admin navigation. Do not merge or deploy until build and admin regression checks pass.
