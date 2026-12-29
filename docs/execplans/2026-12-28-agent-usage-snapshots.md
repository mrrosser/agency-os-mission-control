# Signed-in usage preview

- Preserve the existing dashboard and mount a file preview keyed to the signed-in account.
- Read only bounded, validated aggregate files in browser memory. Keep project names out of the shipped source.
- Keep both snapshot routes permanently disabled in this release. Validate that even a configured server has no read or save path.
- Run the tests and build, compare the route inventory, verify on preview, then promote and repeat the disabled checks.

See the [runbook](../agent-usage-snapshots.md) for release and rollback.
