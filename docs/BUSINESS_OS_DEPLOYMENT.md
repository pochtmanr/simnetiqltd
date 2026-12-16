# Business OS — deployment and operating runbook proposal

Nothing was provisioned or deployed by this audit. Since 2026-11-22 production is `simnetiq.com` on self-managed Azure VMs with a self-hosted Supabase stack at `db.simnetiq.com` (see README → Hosting); the text below is the original proposal.

## Environment separation

Keep current marketing Supabase settings intact. Proposed private settings: BUSINESS_OS_SUPABASE_URL, BUSINESS_OS_SUPABASE_PUBLISHABLE_KEY, BUSINESS_OS_SUPABASE_SECRET_KEY (or server-only legacy service-role credential supported by selected project), BUSINESS_OS_TELEGRAM_BOT_TOKEN, BUSINESS_OS_TELEGRAM_WEBHOOK_SECRET, BUSINESS_OS_JOB_SECRET and connection-specific source secrets. Names are proposals; implementation must document exact chosen names and validation. No server secret gets a NEXT_PUBLIC prefix. Prefer scoped source credentials and secret references over database-stored plaintext.

Staging and production use separate DB/storage/bot or explicitly isolated test bot setup, callback URLs and provider environments. Preview builds must not ingest production webhooks or send production notifications. Ensure migrations target Business OS, not existing marketing or product databases.

## Release steps

1. Record target project/region/plan, schema version, backups and restore procedure. Introspect existing schema and keep a schema/grants snapshot.
2. Run local migrations, constraints, RLS, exact-money and import tests; deploy staging only.
3. Seed Simnetiq organization, GBP settings, confirmed owner and two projects with sources unverified. Set timezone after confirmation. No hardcoded company number/VAT/tax dates.
4. Configure web Supabase callback allowlist, bot HTTPS Mini App menu URL, server bot webhook secret, private storage and signed-source exports.
5. Prove owner web/Mini App login, refresh/revoke/MFA and direct database denial tests. Test Telegram iOS, Android and desktop/web behavior plus ordinary browser fallback.
6. Run manual expense/document smoke scenarios; keep notification jobs disabled until recipient and preferences are configured.
7. Backfill sources read-only into staging; compare frozen SMS USD windows and Doppler provider exports. Attach reconciliation evidence with redacted identifiers.
8. Apply reviewed forward migrations to target after backup; deploy additive routes; enable one verified source at a time. Start scheduled workers with locked leases, budgets and paging.
9. Validate public en/he/ru routes, SEO/canonical redirects, mailing-list flow, contact and account-deletion behavior. Check admin routes remain private and absent from sitemap, llms documents and analytics.
10. Enable notifications only for owner-configured events. Record release version, source coverage and known limitations.

## Monitoring and recovery

Observe inbox backlog/oldest event, worker failures, sync lag, missing currency rates, data coverage, reconciliation residuals, database/storage utilization, scheduled-job health and expired source permissions. Alert on actionable changes; no endless unchanged notifications.

Rollback app deployment without rewriting source data. Stop a faulty connector/job, preserve inbox evidence and replay after fix. Correct posted money with reversals, not deleting ledger rows. Database destructive rollback is not an automatic deployment step. Exercise restoration of database plus private files into an isolated environment and verify access policies and report snapshots; a configured backup is not a tested restore.

## Servers tab

`/admin?section=servers` lists every Azure VM in the subscription plus the VPN nodes outside Azure. The `servers` tick (`app/api/business-os/servers/tick`, every 5 minutes from `simnetiq-cron@servers` via `simnetiq-cron-servers.timer` in doppler-infra) reads Azure, stores the readings and sends incidents on Telegram to every owner and admin linked to the current bot (`servers_recipients`), whether or not they turned on calendar reminders. Rules and thresholds live in `lib/business-os/servers/rules.ts`.

- **Azure access:** the core-apps VM's system-assigned managed identity, with the read-only roles Reader, Monitoring Reader and Cost Management Reader on the subscription. No secret is stored. For local runs set `AZURE_ACCESS_TOKEN` (from `az account get-access-token --resource https://management.azure.com/`) and `AZURE_SUBSCRIPTION_ID`.
- **Nodes outside Azure:** `BUSINESS_OS_EXTRA_SERVERS` is a JSON list of `{key, name, location, flag, provider, host, port, tags}`. These nodes are probed with a TCP connect only. The host stays in the env; the database never stores an IP or hostname.
- **What raises an incident:**
  - The VM is stopped (unless it is marked "normally off").
  - The VPN port (8443) does not answer 2 checks in a row.
  - Azure's `IfUnderDDoSAttack` flag is set.
  - New connections or incoming traffic run at over 5× the 7-day p95 for 2 ticks.
  - CPU averages over 90% for 15 minutes, or free memory stays under 10%.
  - A B-series VM has fewer than 20 CPU credits left.
  - The month's cost forecast is over last month +25%, or a resource group's last full day cost more than 2× its 7-day average (and more than $5).
  - Azure cannot be read 3 ticks in a row.
- **Telegram:** each incident is announced when it opens and again when it resolves. Telegram messages carry percentages, never money amounts. A digest is sent daily after 09:00 London time.
- **Retention:** samples are kept 7 days, resolved incidents 90 days and daily costs 400 days.

## Google Analytics & Search Console

Business OS reads GA4 and Search Console directly (see BUSINESS_OS_INTEGRATIONS.md → Analytics). It runs inside the providers tick (`simnetiq-cron.sh providers`, every 30 minutes) and pulls each site×provider at most every 3 hours.

- **Env:** `GOOGLE_SA_CLIENT_EMAIL` and `GOOGLE_SA_PRIVATE_KEY` (the service account key's `client_email` and `private_key`; a literal `\n` in the key is restored). Without them the pull reports `google_unconfigured` and writes nothing. There is no fallback to Doppler's `GA_SA_*` / `GSC_SA_*` names; copy the values if the same account is reused.
- **Owner steps, once per site:**
  1. In the service account's Google Cloud project, enable the *Google Analytics Data API* and the *Google Search Console API*.
  2. GA4: Admin › Property access management › add the service account email as **Viewer**. Then copy the numeric **Property ID** (Admin › Property details, not the `G-…` tag) into Sources › Google Analytics & Search Console › Edit.
  3. Search Console: Settings › Users and permissions › add the service account email (Restricted is enough). Enter the property as `sc-domain:example.com` or `https://example.com/`.
  4. Press **Sync now**; any error shows on the site's card with what to fix.
- **Routes:** `POST /api/business-os/providers/web-analytics/sync` (writer, forced pull; 502 when every pull failed) and `POST /api/business-os/providers/web-analytics/sites` (owner with a confirmed browser; `{slug, ga4PropertyId, gscSiteUrl, enabled}`).

## Product accounts

Business OS asks each product in `ACCOUNT_ENDPOINTS` (`lib/business-os/accounts/types.ts`) for its registered accounts inside the providers tick, at most about once an hour per product. Physics.explained is the first; see `docs/products/physics.md`.

- **Env:** `ACCOUNTS_PHYSICS_TOKEN` here and the same value as `BOS_ACCOUNTS_TOKEN` in the physics app. Without a token the pull reports `unconfigured` and writes nothing.
- **Routes:** `POST /api/business-os/providers/accounts/sync` (writer, forced pull; 502 when every pull failed).
- **Account actions:** `POST /api/business-os/accounts/<project>/<id>/actions` (owner + Telegram confirmation) signs a call to the product with `ACTIONS_PHYSICS_KEY_ID` / `ACTIONS_PHYSICS_SECRET` (the physics app's `BOS_ACTION_KEYS`) and audits it in `identity_events`. Without the key the buttons answer `unconfigured`.
- **Data:** `business_os.account_sources` (one row per product: summary, registration, last run and error) and `business_os.product_accounts` (one row per account, with email). An account deleted in the product is removed here on the next pull.

## Verification recorded in planning

`node --test scripts/tests/subscription-routes.test.mjs`: **6 passed** on 2026-09-28. Documentation-only change; no new application feature, source integration, production balance, Telegram session, RLS policy or deployment was tested. Future execution must report actual commands/results and unresolved gates, not inherit this baseline as release certification.
