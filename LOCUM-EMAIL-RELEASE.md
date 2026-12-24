# Locum initials and publication email — release candidate
Date: 2026-12-24
Base: 954f24e781fd2cc185277937ac4fd182efb5bb55.
This is a candidate branch, not a production deployment.

## Changes
- Named locums with immutable publication identity/credit snapshots; historical assignments and fairness preserved. Week, weekday and weekend coverage continue to use the existing engine.
- Admin-only email recipient directory, separate from physician login accounts. Master and matching individual locum PDF/XLSX previews, explicit send confirmation, unique per-archive recipient claims.
- Email Recipients envelope icon; removed Reset calendar link from Physician Access UI (existing backend capability and enabled subscriptions unchanged).
- Sender disabled unless PRH_NOTIFY_ENABLED is exactly true and server-only sender credentials are configured. Never put credentials into GitHub or the client.

## Verified
- Actual candidate local tests: node tests/locum-email.mjs; seven grouped checks passed, including authorization, historical identity, credit, stale saves, duplicate email protection, and generated attachments. JS syntax and CSP hashes checked.
- Prior 13 rolling synthetic drafts and admin-boundary regression passed. Prior separate healthy Scheduler-Testing project had 24 real backend assertions passing, exactly two SMTP2GO provider-accepted sends to the authorized test inbox, with run-owned fixtures cleaned and diagnostic endpoint retired.
- Owner reviewed the separate private browser-local demo and approved visual changes. Its simulated backend and fake login are NOT included in this release. Real mobile/device, OTP and inbox delivery for the latest test messages are not independently verified.

## Release gating (do not merge until coordinated)
1. Verify live project identity and current deployed code/schema; preserve a rollback version of the frontend and current edge function, and database backups within Supabase.
2. Apply the reviewed additive migration to the explicitly authorized production project. Never alter existing RLS or schedule-state data. Verify private tables, unique constraints and grants.
3. Deploy the matching edge function entrypoint and modules with sending disabled; keep the existing JWT/CORS/session configuration. Verify compatibility before switching the frontend.
4. Only then merge the GitHub candidate and verify Pages deployment. Confirm the verified sender and authorized recipient workflow before enabling email. No automatic mass send; require explicit administrator confirmation.
5. If a rollback is needed, first disable sending; revert frontend and edge together. Preserve email claim records and historical published archives. Accepted emails cannot be recalled.
