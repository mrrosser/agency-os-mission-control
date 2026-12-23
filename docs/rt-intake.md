# RT Solutions website inbox

The matching website worker posts to `/api/crm/rt-intake`. The owner can review the latest 50 inquiries under **CRM → People → RT Solutions website requests**. Open Netlify Forms to match the Netlify receipt with the original message. The view has no outreach actions.

## Authorization and data

Set the server-only `RT_INTAKE_OWNER_UID` to the verified RT operator's Firebase UID. The default workspace must be active, with that owner and exactly one active membership for the UID with role owner. The GET route requires a Firebase ID token for that same user. A writer token cannot list records.

The POST route accepts only the dedicated `RT_INTAKE_TOKEN` bearer credential, a random secret of at least 32 characters, shared with production Netlify Functions. Keep it in the backend secret store. Never use a public client variable or Firebase owner session. The route validates the strict service and offer combinations, UUID correlation header, and matching customer and idempotency identifiers. Do not reuse this credential for any other endpoint.

A Firestore transaction creates one document at `workspaces/{workspaceId}/rt_intake/{customerId}`. Matching retries preserve the original receipt. Conflicting payloads return HTTP 409. Contact name and optional organization are private. The record includes service, tier, offer, two references, timestamps and a digest. Email, phone, free text, URLs and evidence remain with Netlify. The receiver never writes to the general leads pipeline, portfolio registry, campaigns, payments or messaging. The inbox is a review queue with no authority to send or test.

## Local checks and deployment

From this checkout with Node 22 run the following.

```sh
npm ci
npx vitest run tests/unit/rt-intake.test.tsx tests/smoke/rt-intake-route.test.ts tests/unit/share-cards.test.tsx
npm run lint
npm run build
```

The RT Solutions repository has an isolated end-to-end test under `scripts/crm-e2e`. Set `RT_E2E_AGENCY_OS` to the absolute path of this checkout and run `npm run crm:e2e` in the website checkout. It uses local Auth and Firestore emulators and checks both successful and denied requests.

Release the reviewed CRM revision through the existing Firebase Hosting workflow for the LeadFlow project first. Configure the two server variables in the framework backend. Verify the deployed route rejects unauthenticated access and that the RT owner can open the empty inbox before enabling polling. Follow the website's `docs/rt-crm-sync.md` for cutover and delivery monitoring. To roll back, disable the website worker and revoke the writer credential. Keep the review documents and receipts intact, then restore the previous hosting version if necessary. No new public Firestore rules are required.
