# Hosted Staging progress, R2 — 2026-12-05

The owner approved publishing the reviewed R2 commit to `origin/staging` and the Staging-only startup settings in [the runbook](../backend/STAGING_RENDER.md). Reference for deployment configuration: `SHAHM-STAGING-2026-12-05-OWNER-APPROVAL`. This is distinct from Captain provisioning approval and from D-P44, D-P45 and D-P53.

## Completed and verified

- GitHub `refs/heads/staging` points to `4cf748c6c1db7e58ad12c899ceb16857651b5ab4` (`git ls-remote`). A Release build from that exact commit passed with zero warnings and errors.
- Created a dedicated Neon Free project `shahm-staging` in AWS US East 2 (Ohio) with PostgreSQL 18 and database `shahm_staging`. No application data was imported.
- Applied the reviewed `AuthIdentityR1.idempotent.sql` followed by `CatalogueMerchantsPricingR2.idempotent.sql` in the database's Neon SQL Editor. Each run checked the database name and PostGIS availability. A separate query against the live catalog confirmed PostGIS **3.6.4**, **23 application tables** excluding migration history, and migrations `20261204204606_AuthIdentityR1` and `20261205130632_CatalogueMerchantsPricingR2`.

## Pending

- Render requires its GitHub App to have access to `Omar-melhem/Shaheem`. The current GitHub app installation picker did not offer the repository owner's account. The owner must install or configure the app for `Shaheem`, then the deploy account must confirm the repository appears in Render.
- Render service creation, the restricted runtime login and grants, first synthetic Admin bootstrap, and two-developer HTTPS/Postman testing are pending. Direct TLS from Render to Neon has not been tested. Use the startup-only Postman path unless Captain provisioning is separately authorized.
