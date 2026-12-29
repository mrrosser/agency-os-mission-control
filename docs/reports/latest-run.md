# One-click unsubscribe · 2026-12-29

Production and isolated test mail now use the same bounded request parser. It accepts one exact List-Unsubscribe field with the value One-Click in either RFC 8058 form encoding. GET, query strings, malformed input, duplicates, files and oversized bodies cannot record an opt-out. Storage exceptions return HTTP 503 and a retry interval without echoing the capability. The production scope stays unsubscribe-only. The test route still uses separate storage.

Run `npm ci` and `npm test -- tests/smoke/warm-reconnect-preferences-routes.test.ts tests/smoke/warm-reconnect-qa-routes.test.ts` in the app checkout. Use test fixtures only. Merge through the protected branch to run the Firebase Hosting release workflow. Verify the final Hosting binding and Cloud Run revision before delivery. Revert this change through the same release workflow if needed. No migration, campaign activation or credential change is required.

# CRM dependency repairs — 2026-12-23

Full and production-only public-registry audits found zero vulnerabilities after a clean install, down from 25 moderate package entries. All 2,604 tests passed, including RT intake and five focused compatibility and intake suites. Lint had no errors and the same two warnings in the Google callback. The deployment workflow still needs to validate the build and release.

Next and its ESLint plugin move together to 15.5.31. Vitest moves to 4.1.12. Firebase Frameworks 0.11.8 requires Admin 11–13, so the Admin major version stays unchanged. Four exact parent overrides exceed the declared ranges for specific, tested callers.

- Gaxios 6.7.1, Google GAX 4.6.1 and Teeny Request 9.0.0 only use the no-argument UUID v4 API. UUID 11.1.1 retains that CommonJS API. Loopback tests exercise both Storage multipart clients and the Firestore request ID helper.
- Google GAX 5.0.6 declares Rimraf but its published runtime code does not import it. Rimraf 6.1.6 supports Node 22 and resolves patched Glob and Minimatch without the old Minimatch override. Tests load the Tasks and Secret Manager clients without credentials.

Recheck each pin when its parent changes. Run `npm ci`, `npm audit`, `npm audit --omit=dev`, `npm run lint`, `npm test -- --testTimeout=30000` and `npm run build` on Node 22. The bundled npm 10.9.2 validated the lockfile. Global npm 11.6.2 reported inconsistent nested ranges during a separate `npm ls --all` diagnostic on both the base and candidate, including versions satisfying the printed ranges. The protected Firebase workflow remains the deployment path. No audit gates or credentials changed.

---

# RT website intake review inbox — 2026-12-22

Implemented the dedicated RT intake receiver and private owner inbox.
All 2,599 unit and smoke tests passed with a 30-second per-test timeout.
One unrelated warm-reconnect test had exceeded the default five seconds
in the initial run. Lint had two unchanged Google callback warnings.
The website's isolated end-to-end run produced ten inbox records from
ten services, including recovery after a lost response. No leads, outreach,
live provider writes or deployment. See [the integration guide](../rt-intake.md).

---

# LeadFlow Firecrawl v2 migration - 2026-11-27

The raw scrape client targets v2 ahead of the December 10 provider shutdown. Existing formats, request options, quota cap and base-lead fallback are unchanged. Added mocked checks for the v2 request and 410/abort fallback. Ten focused tests and all 634 smoke tests passed. Lint completed with no errors and two warnings in the unchanged Google callback. The full unit run had two timeouts in unrelated suites, which both passed on isolated rerun (63 tests); local build hit a Windows sandbox mkdir error. Production runtime verification is still pending. No live Firecrawl calls, credit changes, or deployment.

---

# CRM topic diagnostics and separate delivery evidence - 2026-11-17

PR #68 is deployed and authenticated live topic counts verified. PR #69 is the follow-up for nested Gmail delivery-status attribution and independent owner-gated sender-status loading; deployment remains pending. No sends or consent/suppression writes.

See [current evidence and limitations](2026-11-17-crm-topic-delivery-evidence.md). The owner's approximate 36 confirmations remain unreconciled; current topic counts are diagnostic, not a sendable audience.

---
# Finite CRM audiences without a recipient-count ceiling - 2026-10-29

Status: draft PR #66 is open against base 5cb1115af17ab0a92240d56b5bbb2aadc7884671. The first published commit, c43d5a68eabe930ff8d29aa74e897577741f4b65, passed CI tests and Promptfoo evaluations, but the fresh dependency audit blocked the build. This follow-up corrects those dependency blockers. Current-head CI and review remain required before merge; nothing has been merged, deployed or sent.

## Change and preserved behavior

Remove the artificial follow-on recipient-count maximum across UI, API, domain validation, dispatch and results. Initial-five behavior remains. The explicit Select all available for review action captures only the current candidate snapshot; it does not approve, launch or add later arrivals. Selection must remain distinct and present in complete current evidence.

The frozen recipient array remains the finite work queue. Before deriving receipt-read limits, validate its positive safe integer count, exact array length and distinct recipient identities. Read at most the exact count plus one and reject extra or malformed receipts. Released-holder recovery validates the holder before reading its receipts. Existing fingerprints, renderer, campaign version, exact approvals, 24-hour approval expiry, invitation ledgers, suppressions, failure holds and concurrency controls remain unchanged. Workers still claim one recipient per invocation, with at least 60 seconds between provider attempts and no automatic retry of uncertain outcomes.

The 32 KiB request and 512 KiB initial frozen-record budgets remain. Large or copy-heavy audiences may need separate review windows through the existing predecessor/approval workflow. Registry and reporting bounds still fail closed or report unknown. Removing a marketing count ceiling does not grant unlimited storage, source scans, provider quota or recurring contact acquisition.

The prior Vite 7.3.7 and follow-redirects 1.16.1 fixes remain. The fresh audit also found baseline Next.js 15.5.25, body-parser 1.20.6 and Zod 4.3.6 advisories. Upgrade to Next.js 15.5.28 and its matching lint packages, transitive body-parser 1.20.9 and Zod 4.6.6. Preserve the existing tinyglobby alias by retargeting its version-specific Next lint override and exact test assertions. The lockfile includes body-parser's required qs 6.16.2 and compatible picomatch 4.0.7 deduplication. No major dependency upgrade or security-policy change is included.

## Local validation

- Full unit/smoke rerun passed all 271 files and 2,502 tests in one invocation with four workers and unchanged timeouts/assertions. The preceding unconstrained local run had a stale exact lint-version assertion and one timeout under parallel load; the two version literals were updated to the inspected 15.5.28 consumer, and all dependency-boundary assertions remain equally strict.
- Full ESLint passed with zero errors and the two existing Google callback unused-variable warnings. Full tsc --noEmit passed.
- Production Next.js 15.5.28 build passed, including its type check and all 92 pages, with provider sends and telemetry disabled and only public Google Fonts/loopback connections permitted.
- Test network guards permitted only owned in-process loopback fixtures and recorded no external connections. Provider sends and telemetry were disabled.
- Independent review confirmed the narrow dependency changes, official npm artifacts, preserved security overrides and unchanged lint-rule/security assertions.
- The initial 26-file public upload matched every reviewed blob and passed a fresh Gitleaks scan. The follow-up adds the existing dependency-boundary test to the 27-file reviewed set. A fresh full-export Gitleaks scan gates each upload.

The October 29 PR audit completed and reported 17 affected packages: 14 moderate, two high and one critical. High/critical blockers were Next.js (including GHSA-2464-fhr4-w9xw), body-parser (GHSA-27r3-jxmh-p828) and Zod (GHSA-mrhx-c7xc-m3w5). The unchanged CI audit threshold must pass for this corrected head before release. No local audit retry or security-check suppression was used.

## Release and execution boundary

Use the protected PR and normal main-branch Firebase workflow after permitted repository access, current checks and review. Merge to main triggers deployment and requires its own authorization; no manual deployment around a blocked publication route is part of this work.

Before launch, reconcile current Sent, responses, suppression and failures, establish the applicable account edition and documented provider limits with recent usage/status evidence, and complete exact-message application approval. Gmail REST does not document a remaining daily-send counter. Absence of that counter alone is not a denial, and a successful Gmail read does not prove capacity. Follow the batch runbook's capacity assessment, pacing, retry-time and uncertain-outcome rules. No contact data, private reports, credentials, scheduler changes or provider settings are included in this candidate.
