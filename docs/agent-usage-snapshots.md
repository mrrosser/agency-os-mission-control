# Local project usage preview

Sign in, open the agents dashboard and choose **Preview file** under **Project usage**. Select a validated usage-summary.v1 JSON export up to 16 KiB. Keep logs and source data on the original device. Preview contents are held in component memory. Closing the preview, selecting a replacement or changing accounts clears them. Existing dashboard operations are independent.

The file must contain five distinct lowercase project labels up to 32 characters, a half-open UTC interval of one second to 31 days, integer counts or nulls and only the fields in the [synthetic example](../tests/fixtures/usage-summary.ts). The local renderer validates shape and bounds. The local exporter remains responsible for checking project membership. The subscription reference, API settlements and pending amounts are separate. Unknown values stay unknown.

There are no upload or recovery controls. Both GET /api/agents/usage-snapshots/latest and POST /api/agents/usage-snapshots always respond with HTTP 404, private no-store and a new correlation ID. Configuration cannot enable them. No database or credentials are used by these handlers.

## Local checks and release

Use Node 22.17 or later on the 22 line. Install with npm ci. With normal Firebase client configuration, use npm run dev for manual preview.

~~~sh
node --experimental-strip-types scripts/validate-usage-snapshot.mjs path/to/usage-summary.json
npm test -- tests/unit/usage-summary.test.tsx tests/smoke/agents-usage-snapshots.test.ts
npm run lint
npm run build
~~~

Follow the Firebase preview and promotion procedure in the README. Check the signed-in local preview, verify both disabled replies without sending any file and compare the deployed route list. Revert the scoped change and redeploy the previous version if any check fails. Any future storage feature requires a separately approved code release.
