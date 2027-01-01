# Business OS — integration contracts and dependencies

> 8 November 2026 amendment (hybrid data path, owner decision): company-level accounts connect directly to Business OS — the Revolut Business bank account (balances and bank transactions) and App Store Connect sales/finance reports. RevenueCat also connects directly, read-only, for pulse metrics only (MRR, active subscriptions, trials). Direct pulls emit the same v1 contract pages and go through the same validation, quarantine and snapshot storage. The money ledger still comes from project exports; direct data is displayed and used for reconciliation, never posted as a second sale. See [the v2 design](superpowers/specs/2026-11-08-business-os-v2-design.md).

> 28 September refinement: project-local reporting services now own their calculations and provider imports; Simnetiq consumes versioned read-only exports. Read [function matrix](BUSINESS_OS_FUNCTION_MATRIX.md) and [project API contract](BUSINESS_OS_PROJECT_API_CONTRACT.md) before implementing. These refine the earlier central-ingestion proposal below.

Production connections have not been tested. All integration status starts unverified. Two live-product targets: Doppler VPN and SMS Code. Provider account membership and RevenueCat account/project structure are still unknown.

## Common ingestion contract

Normalized observations carry organization, project, connection, environment, source event/object/transaction ids, kind, occurred/received timestamps, exact original amounts/currency, amount basis, optional components/tax/fees, customer pseudonymous reference, subscription/product reference, correction linkage and provenance version. Omitted fee/tax means unknown, not zero. Payloads are server-only, minimized/redacted and retained under a documented policy. Never include auth headers or secrets.

Flow: verify origin/signature → durably insert inbox → acknowledge → claim/retry worker → normalize and map economic identity → atomic ledger/subscription upsert → reconcile. Persist transaction and processing state atomically; unique constraints handle simultaneous webhook/backfill delivery. Out-of-order subscriptions use source effective time/version and authoritative refresh when ambiguous. Unknown events remain observable; do not silently discard finance-affecting types. Use exponential backoff, attempt cap, dead-letter state and replay after correction. Backfills use cursor + overlap + dedupe; report earliest reliable timestamp and gaps.

Source exports are preferable to granting central code broad product service-role access. Use narrow signed server endpoints/read-only machine RPCs. Source agents must inspect their own AGENTS.md; SMS landing has a specific Git/deployment policy. No payment-fulfilment rewrite, source auth weakening or production migration is implied by this handoff.

## SMS adapter — first financial milestone

Read `wallet_ledger`, `rc_credit_grants`, activation financial rows, config/version, supplier snapshots and top-ups through an audited export contract. Reuse SQL money helper definitions for comparison; existing human admin RPCs require AAL2 and cannot simply be called with a forged session. Implement a separately scoped machine export without widening existing RPC grants.

Export purchase/refund/regrant origins and sandbox evidence. Map credits consumed separately from pack purchase. Export recorded cost, fallback-rate flags, snapshot coverage and unexplained supplier movements. Avoid phone numbers, SMS content or unnecessary customer identity.

Reconciliation fixture: frozen cutoff, 24h/7d/30d and full available history; native USD gross, legacy commission difference, refunds, proceeds, earned, recorded cost, balance-derived spend, balances. Exact rounded legacy outputs must match; any difference is itemized, never hidden in tolerance. GBP conversions tested separately. Preserve existing money UI and source formulas.

## Doppler Revolut Merchant

Evidence: Merchant base URL and pinned source API version `2025-12-04` in `doppler-web/src/lib/revolut.ts`. Read `vpn_invoices` and authoritative order/payment status. Join invoice provider_payment_id to merchant order; define payment/refund-level unique ids when one order has several operations. Retrieve fees, refunds, chargebacks and settlement reports only through account-supported endpoints/exports. Merchant checkout access does not automatically grant bank-account data; bank balance/statement access is a separate capability or manual statement import.

Do not infer receipt from checkout redirect or invoice creation. Validate existing invoice status against provider before backfill is certified. Preserve original minor units/currency exponent, metadata project/plan and nullable attribution. Payout matching must support several orders per payout, several partial settlements and fee adjustments. Official reference: [Revolut Merchant API](https://developer.revolut.com/docs/api/merchant).

## Doppler OxaPay

Use invoice/order/track identity, authenticated callback plus provider inquiry/report as needed. Preserve fiat invoice amount/currency, actual crypto quantity/asset, network, transaction hash and index/identifier, received confirmations/status, network/processor fees, settlement asset and wallet/account. Hash alone is insufficient when one chain transaction contains multiple transfers. Crypto fields missing from existing invoices remain unknown until enriched.

Separate customer crypto receipt, processor conversion, processor payout and own-wallet transfer. A crypto payout must not create a second sale. Store receipt GBP valuation independently from later disposal/FX gain/loss; unresolved valuation stays incomplete. Under/overpayment, duplicate callback, delayed confirmation, failed invoice and refund need fixtures. Current OxaPay callback contract expects HTTP 200 with `ok`; follow the configured API version's signature/envelope rules: [OxaPay webhook docs](https://docs.oxapay.com/webhook). Never request seed phrases or signing keys.

## RevenueCat

> 4 December 2026, built: direct read-only pull, shown on **Apps › RC Subscriptions**, the Dashboard "Apps" row, a SMS Code panel on Sales and "Revenue per visitor" on Audience. One RevenueCat project per app (`REVENUECAT_<DOPPLER|SMSCODE>_PROJECT_ID` / `_API_KEY`). The providers tick (every 30 minutes) calls `metrics/overview` and six charts (revenue and transactions split by store, mrr, actives, trials, customers_new, churn) at daily resolution: two years on the first run, then the last 35 days. Rows go to `business_os.rc_daily` and `rc_status` through `rc_commit` (migration `20261207120000_revenuecat.sql`). Figures are RevenueCat estimates and are never posted to the ledger. The keys have no `project_configuration:apps:read`, so per-app splits come from the chart's store segment, not the app list. Doppler's own `subscriptions/summary` export still syncs but is no longer shown on that tab.

> 9 December 2026, extended: the tab is now **Apps › RevenueCat** (section id still `subscriptions`). Each project's sync makes about 21 paced chart requests (2.6 s apart, under the 25-a-minute limit per key; one retry after a 429):
> - revenue and transactions by store, product and country (top 25)
> - proceeds by store and product
> - revenue net of taxes, and revenue before refunds
> - refunded transactions
> - new customers by country
> - conversion to paying, and 30-day LTV
> - for subscription apps: MRR by store, actives by product, trials, new trials and subscriptions, churn (voluntary and involuntary), MRR movement and trial conversion
>
> Rows carry a `dim` (`total|store|product|country`) and product names go to `rc_status.labels`. A project without `rc_status.first_day` is backfilled from its first month with revenue, and the day is recorded only when every chart came back. Later runs re-read 35 days. `rc_period(from, to)` and `rc_monthly(from, to)` sum server-side (migration `20261209120000_revenuecat_dimensions.sql`). The shared figures are in `lib/business-os/rc/summary.ts` and `report.ts`:
> - the tab: app comparison, products, countries, stores, monthly history with TTM, run-rate and growth
> - `GET /api/business-os/rc/export?format=json|csv[&app=]` ("Download for valuation")
> - MCP read tools `apps_overview`, `apps_metrics`, `apps_breakdown`, `apps_monthly`
> - an `app_revenue` block in Ask's money scope

Inventory project/app/store/product identifiers first. SMS uses consumables; Doppler has subscription ownership/entitlement handling. Existing Doppler webhook is not a complete money export. Use supported RevenueCat event/API/export access for revenue and history; don't assume one API returns every historical sale. Production/sandbox separation is mandatory; unknown environment is quarantined until classified, even if existing fulfilment grants access.

New read-only receiver or durable source outbox must coexist with existing entitlement webhooks. Identify one authoritative normalized sale across source ledger and RevenueCat; use other observations to reconcile/enrich it. Renewal transaction ids differ from original subscription id. Refunds, reversals, cancellations, expirations, pauses, transfers and billing retries are distinct events.

Store gross purchased-currency amount, USD provider value if supplied, estimated tax/commission, product, store, transaction and subscription ids. Later store financial reports/bank payouts establish actual cash; estimated proceeds and actual settlements remain visibly separate. Official reference: [RevenueCat event fields](https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields).

## Revolut Business (direct, company bank account)

Shown on **Money › Bank**. Read-only: the consent asks for scope `READ` only, so nothing in Business OS can move money. Bank rows are cash movements and never post to the ledger.

Storage differs from the 8 November note above: bank data goes to its own tables (`bank_accounts`, `bank_transactions`, `bank_category_rules`, `provider_runs`, `provider_tokens` in migration `20261108140000_bank.sql`), not to contract snapshot pages. Categorisation, statements and agent queries need row-level data that can be updated. Each transaction leg is one row keyed `<transaction id>:<leg id>`. The first pull reads 400 days; later pulls re-read 14 days (or from the oldest pending row) every 30 minutes through `/api/business-os/providers/tick`.

Categories: rules (text → category) apply to new rows and, when saved, to uncategorised and rule-set rows. A category set by hand is never changed by a rule or a re-pull. Exchanges and transfers between own accounts default to "Own-account transfer" and are kept out of money in/out.

Setup (owner):

1. Generate a key and certificate (keep `revolut.key` secret; it never leaves the server env):
   `openssl req -x509 -newkey rsa:2048 -nodes -keyout revolut.key -out revolut.cer -days 1825 -subj "/CN=simnetiq-business-os"`
2. Revolut Business › Settings › APIs › Business API › add API certificate. Upload `revolut.cer`. OAuth redirect URI: `https://<production host>/api/business-os/providers/revolut/callback` (for local testing, a second certificate with `http://localhost:3000/...`). Copy the client ID.
3. Token key: `openssl rand -base64 32`.
4. Set in `.env.production` on the apps VM (then restart the app) and `.env.local`: `REVOLUT_CLIENT_ID`, `REVOLUT_PRIVATE_KEY` (contents of `revolut.key`; `\n` escapes are accepted), `REVOLUT_REDIRECT_URI` (exactly as in step 2), `BUSINESS_OS_TOKEN_KEY`. Optional `REVOLUT_ENVIRONMENT=sandbox` to use Revolut's sandbox.
5. Apply `20261108140000_bank.sql` to the Business OS Supabase project.
6. Open Money › Bank as the owner with step-up and click **Connect Revolut**. Approve in Revolut; the first pull runs on the way back.

Unverified until the first sandbox connect: the auth flow (consent page `app-confirm`, `/auth/token`, client-assertion claims `iss` = redirect host, `aud` = `https://revolut.com`) follows Revolut's developer guide, which could not be fetched for this change. `/accounts` and `/transactions` follow Revolut's published OpenAPI spec. A refused refresh shows "Reconnect needed" on the Bank tab.

## Google Drive (direct, import into Files)

Shown on **Files › Connectors**. Read-only: the consent asks for scope `https://www.googleapis.com/auth/drive.readonly` only, so nothing in Business OS can change or delete anything in Drive. The owner connects their Google account once; an owner or admin then browses My Drive and picks files, and each one is copied into Simnetiq storage as a normal Files row in the folder that is open in Files. There is no sync: a file changed in Drive later is not re-imported.

What is imported: the types Files already accepts (PDF, images, text, Markdown, CSV, Excel, Word), up to 50 MB each and within the 10 GiB quota. Google Docs and Slides are exported to PDF and Sheets to Excel; Google's export endpoint refuses files above about 10 MB, which shows as a per-file error. Other Google-native types (Forms, Drawings, shortcuts and so on) are listed but cannot be picked. The bytes pass through the server, where size, checksum and type are checked exactly as for an upload. A file already in Files, by Drive id or by identical bytes, is reported as "Already in Files" and not stored twice.

Storage: the refresh token is sealed with `BUSINESS_OS_TOKEN_KEY` and kept in `provider_tokens` (provider `google_drive`), like the bank's. An imported document remembers its origin in `documents.import_source` and `documents.import_ref` (the Drive file id). Migration `20261128180000_google_drive.sql`.

Setup (owner):

1. Open Google Cloud Console signed in with the owner's Google account and create a project.
2. APIs & Services › Library: enable the **Google Drive API**.
3. OAuth consent screen: user type **External**. Add the scope `https://www.googleapis.com/auth/drive.readonly`. Add the owner's Google account as a test user.
4. Credentials › Create credentials › OAuth client ID, type **Web application**. Authorised redirect URIs: `https://simnetiq.com/api/business-os/providers/google/callback` (production) and `http://localhost:3000/api/business-os/providers/google/callback` (local). Copy the client ID and client secret.
5. Set in `.env.production` on the apps VM: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. `BUSINESS_OS_TOKEN_KEY` must already be set (see Revolut step 3). `GOOGLE_REDIRECT_URI` is optional and defaults to the production URI above; set it to the localhost URI in `.env.local`. Restart the app.
6. Apply `20261128180000_google_drive.sql` to the Business OS Supabase project.
7. Open Files › Connectors as the owner in a browser, click **Connect Google Drive**, confirm the step-up and approve in Google. The Telegram mini-app cannot start the connection, because Google blocks sign-in inside embedded webviews; browsing and importing work there once connected.

Caveat: while the consent screen is in **Testing** status, Google expires refresh tokens after 7 days, and the panel then shows "Reconnect needed". Either reconnect weekly or publish the app. A published but unverified app with this restricted scope shows a warning screen to the owner on consent; that is acceptable for a single-user internal tool.

Unverified until the first real connect: the consent, token and Drive calls follow Google's published OAuth web-server flow and Drive API v3, and are covered by tests with a fake fetcher, but have not been run against Google.

## Analytics and business imports

> 9 December 2026, built (not yet verified against Google): Business OS reads Google Analytics 4 and Search Console itself, for every site in `business_os.web_sites` (doppler, smscode, visapassage, physics and the company site simnetiq.com), with one service account (`GOOGLE_SA_CLIENT_EMAIL` / `GOOGLE_SA_PRIVATE_KEY`, scopes `analytics.readonly` and `webmasters.readonly`). The providers tick (every 30 minutes) pulls each site×provider at most every 3 hours; **Sources › Google Analytics & Search Console › Sync now** pulls at once. The queries are ported from Doppler's collector: GA4 reads 90 days by date (active users, new users, sessions, views), period active users for 7, 30 and 90 days (each its own query, never a sum of days) and the top 10 pages, countries and channels; Search Console reads 14 Pacific days of property totals and the top 250 queries, pages, countries and devices, with CTR recomputed as an exact decimal. Each report is stored whole in `business_os.web_snapshots` through `web_commit` in the same body shape as the `analytics/<report>` export, marked `contract_version: "business-os.direct.v1"` and `property_ref: "direct"`, and the Audience views prefer it over an imported report for the same project. Project exports no longer enable `analytics/*` datasets (`datasetsFromCapabilities`). A failure is kept per site and provider (`ga4_no_access`, `gsc_api_disabled`, …) and shown with the fix; the last good body stays. Code: `lib/business-os/providers/{google-sa,google-analytics,search-console,web-analytics-sync}.ts`; migration `20261210130000_web_analytics.sql`.

Doppler: assess GA and Vercel account access plus existing analytics jobs; reuse invoice attribution. SMS/studio: Vercel source exists, export capability/history not checked. Keep separate sites for corporate studio and products; studio traffic does not become a third revenue project. Start tracking dates/consent exclusions in coverage registry. Scheduled aggregates must retain original timezone and metric definition.

Manual CSV imports use staging, mapping, preview, row-level errors, file checksum and import idempotency; no direct unreviewed bulk posting. Support supplier top-ups, bank statements, old expenses and opening balances with source documentation. Opening balances need an explicit as-of date and must not overlap imported movements.

## Product accounts (direct)

Registered accounts come from each product's own database through a small bearer-protected endpoint in the product, not through the v1 export contract. Details, env names and how to add a product: `docs/products/physics.md` and BUSINESS_OS_DEPLOYMENT.md → Product accounts.

## Access checklist for implementer

- Target Supabase project/region and staging project; current schema/grants for target and source systems.
- Owner login email, trusted Telegram numeric ID and dedicated bot username/token via secret manager.
- Doppler/SMS source deployment identifiers and signed read-only export access.
- RevenueCat account/project/app mapping, scoped read credentials, webhook configuration and supported historical reports.
- Revolut Merchant production/sandbox access; settlement reports; optional separate bank statements/access.
- OxaPay merchant read/report capability, supported assets/networks and account ownership list.
- Analytics property/site identifiers and official export access; historical dates and consent policy.
- Store financial reports or payout/bank exports to distinguish proceeds from received cash.
- FX source and valuation policy, opening balances/date, shared-cost allocation, fiscal/VAT data supplied by owner/accountant.

Integration screen: configured/unconfigured, mode (webhook/poll/CSV), last receipt, last processed event, last successful sync, covered-through date, last reconciliation, unresolved count, staleness and permission errors. A valid key alone does not mean healthy data.

## Product workspaces

Blog and Support use the existing Business OS project slug and the signed-in member’s project list. They can be enabled separately. The public product keeps its blog data. Business OS stores incoming support tickets and their subsequent threads.

- The project overview links to each available tool with `project=<slug>`. The sidebar, command palette and mobile More menu open the global destinations. Signing in restores the validated section, project, project tab, reporting period and support ticket.
- `/admin?section=blog` opens the only available blog directly. With multiple blogs it shows a summary per project. Each post counts once, even with multiple languages. A post counts as having drafts if any language is a draft. Selecting a project loads only that register. Only owners and admins have access.
- `/admin?section=support` shows the shared queue. Selecting a project scopes the queue, status counts, source health and ticket reads. The sidebar unread badge and manual sync cover all projects. Read-only members can inspect tickets without marking them seen.
- A link to an unsupported product shows an unavailable notice. The editor never silently switches products.

### Adding a blog

For VisaPassage, first implement the product’s signed `POST /api/business-os/blog` endpoint. Use `lib/business-os/blog/types.ts` for the wire format and [Physics](products/physics.md#blog) as a working example. The product must validate the post, enforce publishing checks, verify the signature and confirmation, and serve its own uploads and previews. Use empty arrays for unsupported collections such as figures and branches.

Register the origin, primary locale and dedicated key environment variable names in `BLOG_PRODUCTS` in `lib/business-os/blog/client.ts`. Set the matching keys on both servers. Only enable `scienceTools` for products that support the science-specific blocks and related links. Set a project-specific `moderationEnv` only if the product supports the moderation operations. Verify create, save, reopen, preview, publication confirmation and read-only rejection against a test product.

### Adding support

Physics, SMS Code and VisaPassage feed the shared inbox. Doppler VPN keeps its own console. A product implements the endpoints below under `https://<product>/api/internal/business-os/support`, all behind one bearer token (constant-time check; 503 when the token is not configured, 401 when it is wrong). Use the same slug as the Business OS project: a response naming another project fails the sync for that source.

| Endpoint | Needed | What it does |
|---|---|---|
| `GET …/support?after=<time>&limit=200` | always | New tickets, oldest first, strictly after `after`; `next` is the last `created_at` when the page is full, else null. |
| `GET …/support/customer?ticket_id=<id>` | `customerPanel` | What the product knows about the sender: `{ matched: "account" \| "email" \| null, sections: [{ title, rows: [{ label, value, href? }] }] }`. Shown as is in the customer pane; at most 8 sections of 12 rows. |
| `GET …/support/messages?after=<time>&limit=200` | `telegram` | Later inbound messages of existing tickets: `{ id, ticket_id, created_at, body }`. |
| `POST …/support/reply` | `telegram` | `{ ticket_id, message_id, body }` delivered through the product's bot; idempotent on `message_id`; answers `{ delivery: "sent" }` or `{ delivery: "failed", error }`. |

A ticket row (checked by `parseIncomingTicket` in `lib/business-os/support/types.ts`):

- Required: `id` (any string up to 80 characters), `created_at`, `message`, `source` (`web`, `ios`, `android`, `telegram`).
- `email`: required to answer by mail; null for a Telegram ticket or an account without a real address.
- `number`: optional. Without it Business OS gives the product's next number (`SC-000001`). Physics sends its own because the user sees it on the form.
- `category`: one of the product's own keys listed in `SUPPORT_PRODUCTS`; anything else is stored as `other`.
- `channel`: `email` (default) or `telegram`. A reply goes out the same way.
- `status`: `closed` or `spam` for a ticket the product had already handled; `history` (`[{ direction: "in" | "out", body, created_at }]`) is what was said after the first message. Both exist for the first import: an imported ticket keeps its thread, is not announced on Telegram when it is already handled or older than a day, and gets a draft only if it still waits for a reply.
- `account_id` (or `user_id`): the product's account id, only when the sender was signed in.
- `context`: a flat object of short facts in the product's own words (order, service, country). Shown in the customer pane and given to the draft.
- `page_url`, `app_version`, `os_version`, `device`, `plan`, `billing_provider`, `locale`, `name`: optional.

Register the product in `SUPPORT_PRODUCTS` in `lib/business-os/support/products.ts`: public origin, token environment variable name, sender name, unique ticket prefix, notes folder, locales, permitted link paths, its categories, and `customerPanel` / `telegram` when it serves those endpoints. Add labels for new category keys under `sections.support.category` in `messages/business-os/en.json` and `ru.json`; a key without a label is shown in plain words. Keep the token value in server configuration. Confirm the product's privacy disclosures (ticket text goes to Anthropic for the draft) before enabling the feed. A support-only product needs no account export.

What Business OS does with every product's tickets:

- **Replies** go by email over the site's SMTP account, or through the product's bot for a Telegram ticket. A refused send stays in the thread as "Not sent".
- **The user's answers** come back into the thread. For Telegram the product reports them on `messages`. For email the tick reads the support mailbox over IMAP (read-only: nothing is marked read, moved or deleted): a mail joins a ticket when its subject carries the ticket number (`[PX-000123]`) or it answers one of our Message-IDs, and only when it comes from the ticket's own address. A mail that carries only the number must also be vouched for by our mail server: set `SUPPORT_MAIL_AUTHSERV` to the name that server puts first in its `Authentication-Results` header, and a mail with `dmarc=pass` from it is accepted; without the setting, only mail that answers one of our Message-IDs joins a ticket (every ordinary "Reply" does). Quoted text and signatures are removed. Mail that answers no ticket is left alone, and mail from before the first run is never imported. A new message returns the ticket to Needs reply, unread, retires its draft and sends a new Telegram alert.
- **Attachments** of such a mail (up to 5 files of 10 MB) are kept in the documents bucket under `support/` and listed under the message. Pictures and PDFs open in the tab; anything else downloads.
- **Queue:** Needs reply, Snoozed, Waiting on customer, Closed, Spam, All; search by number, address, name or words of the thread; newest first or longest wait first. A snoozed ticket returns at its time, on a status change, or when the user writes again.

Environment on the Business OS server: one token per product (`ACCOUNTS_PHYSICS_TOKEN`, `SUPPORT_SMSCODE_TOKEN`, `SUPPORT_VISAPASSAGE_TOKEN`), and for the mailbox `SUPPORT_IMAP_USER` and `SUPPORT_IMAP_PASS` (`SUPPORT_IMAP_HOST` defaults to the SMTP host with `imap.` in front, `SUPPORT_IMAP_PORT` to 993). Without the mailbox login, mail answers stay in the mailbox as before.

Test overlapping ticket ids and sender addresses across products, scoped status counts, reply branding and the saved replies folder. Keep live mail and the live bot off during tests. Tests: `npm run test:business-os-support`. Migration: `supabase/business-os/migrations/20270101120000_support_v2.sql`.
