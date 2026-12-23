# Scoped lead sourcing

December 23, 2026

Keep saved candidates within the requested business and location before
enrichment. Bind interactive sourcing retries to the authenticated owner,
normalized request and current scope version. A conflicting run must leave
all stored rows untouched. No outreach, provider jobs, backfill or migration
is part of this release.

- Inspect the interactive and scheduled provider paths and confirm default routing.
- Test business boundaries, location selection, retries and atomic run creation
  with synthetic records and mocked providers.
- Run lint, unit and smoke suites, production build, dependency and secret checks.
- Release through the main branch checks and staging then production workflows.
  Verify both releases. Roll back by reverting the scoped commit and redeploying.
  Preserve prior runs for review. Start a fresh run for a pre-change key.

From a Node 22 checkout with dependencies installed, run `npm run dev` for local
work. Run `npm run lint`, `npm run test:unit`, `npm run test:smoke`,
`npm run build` and `npm audit --audit-level=high` before release.

Local checks confirmed isolation, conflict handling and matching retries. All
unit files passed, including four rerun with fewer workers after timeouts.
All 638 smoke tests, strict lint, type checking and the dependency audit passed.
The saved-lead provider checks the latest four times the requested count, up
to 100 records. It can omit older matches. Use a city and state for named
cities shared by multiple states. Existing sourcing history stays intact.

The first staging check stopped at the unclassified synthetic record before
promotion. The deployment fixture now shares an explicit business and city
with the template and request. The smoke test requires the exact saved lead
ID, source, business and locality. Keep the provider filters unchanged.
Run `node --check scripts/post-deploy-smoke.mjs` and the deployment workflow
unit suite before retrying the normal staged release.
