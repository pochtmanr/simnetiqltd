# Physics.explained in Business OS

What an agent needs to know to read, check or improve this product's numbers. For live figures call the MCP tool `products_overview` with `project: "physics"`.

## The product

- Site: https://physics.it.com. Physics taught visually, with an AI tutor ("Ask"), practice problems and an iOS app.
- Code: `/Volumes/RomanSSD/physics` (GitHub `pochtmanr/physicsexplained`). Next.js 15, next-intl (en, he), Supabase Auth and Postgres.
- Hosting: pm2 `physics-web` on the Azure VM `core-apps`, port 3200, behind nginx. Deploys are manual: build in a `-next` directory, then swap.
- Money: Revolut Merchant subscriptions on the web (Starter, Pro) and Apple in-app purchases through RevenueCat on iOS. Both write `user_billing`.
- Sign-in: Google on the web; Apple, Google and email on iOS. There is no switch that closes registration.

## Admin navigation

The project opens on Overview with status, sales, profit, audience, links to Support and Blog, priorities and tasks. Accounts, Usage, Requests and Resources have their own URLs. For example, `/admin?section=project&project=physics&tab=accounts` opens the account list and `tab=resources` opens the sites and infrastructure links. See [connecting another product](../BUSINESS_OS_INTEGRATIONS.md#product-workspaces) for setup and checks.

## Priorities and plan

The physics project page has a "Priorities and plan" card: a markdown brief of what matters now, the plan and what to watch. Ask reads every product's brief and its most pressing open tasks on every question, whatever scopes are on, and MCP `products_overview` returns them as `priorities`. Keep it current when plans change; file concrete work as Tasks on the `physics` project so it shows under the brief.

The integration roadmap behind the current brief:

1. Priorities brief (done).
2. Usage export: Ask messages, AI cost (tokens, `cost_usd_micros`), diagnosis cost, practice attempts, saves; plus an account detail view (built; live once physics migration 0023 is applied and deployed).
3. Requests: content gaps (broken links, coming-soon topics, missing Hebrew), real 404 and English-fallback hits, a "Request this topic" button, and the contact, notify-me and newsletter inbox (built; live once physics migration 0024 and Business OS migration `20261216140000_product_requests.sql` are applied and physics is deployed).
4. Account actions from Business OS: grant or extend a plan, reset the free quota, delete an account. Owner with Telegram confirmation, audited on both sides (built; live once physics migration 0025 and Business OS migration `20261216150000_account_actions.sql` are applied, the action keys are set on both servers, physics is deployed and its `billing-renew` function is redeployed).
5. Later: consent-gated GA events, RevenueCat app revenue.

## Where each figure comes from

| Figure | Source | How it reaches Business OS | Where it shows |
| --- | --- | --- | --- |
| Visitors, sessions, page views, countries, channels | Google Analytics 4 | Business OS calls the GA4 Data API with the shared service account, about every 3 hours | Dashboard users figure, Audience tab, project page, MCP `web_overview` / `web_breakdown`, Ask scope Traffic |
| Search clicks, impressions, queries | Google Search Console | Same service account and schedule | Audience tab, same MCP tools |
| Registered accounts, sign-ups per day, sign-in providers, plans, account list | Physics database (`auth.users`, `user_billing`) | Business OS calls `GET https://physics.it.com/api/internal/business-os/accounts` with a bearer token, about once an hour | Project page Accounts block, Dashboard row, Sources › Product accounts, MCP `accounts_overview` / `accounts_list`, Ask scope Accounts |
| Ask messages and AI cost, answer diagnoses, practice attempts, saves, new conversations, per UTC day; most practised topics and most saved items | Physics database (`ask_messages`, `ask_usage_daily`, `ask_conversations`, `problem_diagnoses`, `diagnosis_cache`, `problem_attempts`, `saved_items`, `topic_favorites`) | Business OS calls `GET https://physics.it.com/api/internal/business-os/usage` (last 90 days) with the accounts bearer token, about once an hour | Project page Usage block (30 days against the 30 before, AI cost per paying account), MCP `products_overview` (`usage`), Ask scope Accounts |
| Content gaps: broken links, coming-soon topics, pages with no translation; with the 404 hits, English-fallback views and "Request this topic" requests logged for each in the last 90 days | Physics source files (topic MDX, term articles, registries; `lib/content/gaps.ts`) plus `content_entries` for which pages exist per locale, and `content_demand_events` | Business OS calls `GET https://physics.it.com/api/internal/business-os/content-gaps` with the accounts bearer token, about once an hour. Targets with demand that the scan does not list arrive as type `demand` | Project page Requests card, Gaps tab (ranked by (1 + demand) × (1 + links), triage, Create task), MCP `products_overview` (`requests`), Ask priorities block |
| Inbox: contact messages, notify-me sign-ups, newsletter subscriptions, topic requests that left an email; totals | Physics database (`contact_messages`, `email_signups`, `newsletter_subscribers`, `content_demand_events`) | `GET https://physics.it.com/api/internal/business-os/inbox?after=<time>`, same token and schedule; only rows newer than the last one stored are asked for | Project page Requests card, Inbox tab (unread since the last "Mark all read"), MCP `products_overview` (`requests.inbox`) |
| Support tickets: what users sent through the support form on the site (`/support`) and in the iOS app (Contact support), with the plan and billing provider of a signed-in sender | Physics database (`support_tickets`, `user_billing`) | `GET https://physics.it.com/api/internal/business-os/support?after=<time>&limit=200`, accounts bearer token, every 5 minutes from the support tick (and every 30 minutes from the providers tick); only tickets newer than the last one stored are asked for | Support section (queue, thread, customer), side-menu unread count, Dashboard "Support tickets" card, project page Support card, Telegram alert to owners, MCP `products_overview` (`support`), Ask priorities block |
| One account in detail: billing row, 30-day Ask usage and cost, practice, saves, last activity, Revolut orders | Physics database | Fetched live, never stored: `GET https://physics.it.com/api/internal/business-os/accounts/<id>` with the accounts bearer token, through the Business OS route `app/api/business-os/accounts/[project]/[id]` | Account drawer: click an email in the project page's account list |
| App revenue | RevenueCat | Not connected yet. Needs a RevenueCat project id and API key, then `physics` added to `RC_PROJECTS` in `lib/business-os/providers/revenuecat.ts` | — |
| Web sales and refunds (Revolut), paid-plan counts, MRR at list price, new contracts per day | Physics database (`bos_finance_records`, `user_billing`, `billing_plans`) | Business OS pulls the signed export `https://physics.it.com/api/business-os/v1/*` (same contract as Doppler and SMS Code) once the owner presses Connect on Sources | Ledger, Dashboard, Sources |
| App Store sales, processor fees, tax, costs, balances | — | Not exported. The export sends them as unknown, never as zero | — |

Visitors only count people who accepted the cookie banner; the GA tag does not load before that. So GA undercounts, and registered accounts are the exact number.

## Account actions

The owner opens an account in the project page's account list; the drawer's footer has three buttons. Each asks for Telegram confirmation, then Business OS sends an HMAC-signed `POST https://physics.it.com/api/business-os/actions` (same headers and canonical string as the finance export, but its own key) with a fresh idempotency key, and records an `identity_events` row (`physics_grant_plan`, `physics_reset_free_quota` or `physics_delete_account`; subject is the account id, never the email). Physics logs every call in `bos_action_log`; a repeated idempotency key returns the stored answer without acting again.

- Grant a plan: Starter or Pro until a date (today to a year ahead), as `user_billing.provider = 'manual'`. Never charged. The allowance is the plan's monthly allowance for each started 30 days, as one period with no monthly reset. Refused (`paid_plan_active`) while the account is paying through Revolut or the App Store; an earlier grant is replaced. When the date passes, the `billing-renew` sweep (daily) or the account's next Ask question moves it back to the free plan. A later web or App Store purchase takes over the row as usual.
- Reset free questions: sets this month's free questions used to zero and drops the carried-over usage of a deleted account with the same email.
- Delete the account: the owner types the email back (checked against the product); the same deletion as the user's own "Delete account" (`physics/lib/account/delete-account.ts`). A store subscription is not cancelled by it.

## Support

Users write through the form on `https://physics.it.com/support` or the app's Contact support screen. Physics stores what they sent and nothing else; everything done with a ticket lives in Business OS.

- Every 5 minutes `support/tick` pulls new tickets, asks Claude for a brief and a reply draft for up to 5 tickets that have none, and sends one Telegram message per new ticket to the owner and admins (number, category, plan, first 200 characters, link). The three steps are independent: without `ANTHROPIC_API_KEY` tickets still arrive and are announced.
- The owner works in the [shared inbox](https://simnetiq.com/admin?section=support) or the [Physics queue](https://simnetiq.com/admin?section=support&project=physics): queue (Needs reply, Answered, Closed, Spam, All), the thread with the brief on top and the composer prefilled with the draft, and the customer pane with the sender's other tickets and the account drawer. Opening a ticket marks it seen and turns New into Open.
- Send goes out over the site's SMTP account as `"Physics.explained Support" <SUPPORT_FROM or SMTP_USER>`, Reply-To `support@simnetiq.com`, subject `Re: your message to Physics.explained [PX-000123]`. A sent reply is stored in the thread and the ticket becomes Answered; a refused one is stored as "Not sent" and the ticket stays where it was. The user's own answer arrives in the `support@simnetiq.com` mailbox; once `SUPPORT_IMAP_USER` and `SUPPORT_IMAP_PASS` are set, the tick reads it from there into the ticket (see [Adding support](../BUSINESS_OS_INTEGRATIONS.md#adding-support)).
- Drafts state only what the knowledge base says. The knowledge base is the notes in the folder `Support/Physics` and below (newest first, whole notes, at most 60,000 characters per request); notes in `Support/Physics/Saved replies` are also offered in the composer as ready answers. With no notes the draft says so and is marked "Check before sending".
- A draft is always marked for checking when the ticket or the draft mentions refunds, when it cites no note, when facts are missing, or when a link was removed. Links are allowed only to `physics.it.com` pages on the allowlist in `lib/business-os/support/products.ts` (`SUPPORT_PRODUCTS`); any other address is cut before the draft is stored. Nothing is ever sent without a person pressing Send.
- The ticket text goes to Anthropic to prepare the draft (the physics privacy page says so). The model is `SUPPORT_MODEL` in `lib/business-os/ask/claude.ts`; `SUPPORT_AI_MODEL` overrides it.
- Statuses: `new` (not opened), `open`, `answered`, `closed`, `spam`. Replies, notes and status changes are audited in `identity_events` (`send_support_reply`, `add_support_note`, `update_support_ticket`).

## Blog

Owners and admins open [Blog for Physics](https://simnetiq.com/admin?section=blog&project=physics) from the sidebar or the Blog shortcut on the [project overview](https://simnetiq.com/admin?section=project&project=physics). The overview never requests draft content. Only the Blog workspace loads the list, and only opening a post loads the editor. Posts, drafts and pictures stay in the product database and storage. Read-only sessions cannot open the editor or load the list. Missing credentials show a setup message.

- Every call goes through `POST app/api/business-os/projects/blog` (`{project, op, ...}`), which sends an HMAC-signed `POST https://physics.it.com/api/business-os/blog` (same headers and canonical string as account actions). Reading, saving a draft, uploading a picture and making a preview link need a writer role. Publish, unpublish, pin, delete and saving a post that is already published also ask for Telegram confirmation; physics refuses such a save unless the signed call says the browser was confirmed.
- The editor (Tiptap) holds only what the site's block format has: sections, headings, bold, italic, code, lists, quotes, tables, callouts, links, links to dictionary terms and physicists, formulas and equations (KaTeX), pictures and the site's live figures. `lib/business-os/blog/convert.ts` turns the editor's document into blocks and back.
- A draft is saved a few seconds after typing stops. The "Before publishing" list comes from physics with each save; Publish stays off until every line passes. Physics checks again when publishing.
- English first. The Hebrew tab opens once English is saved, starts from the English post and is rewritten by hand; it can be published only after English.
- Pictures are scaled in the browser to 2000 px wide JPEG before upload.
- Physics side and the full rules: `physics/docs/blog.md`.

Local only, pending approval. The Physics Blog workspace has a comment review queue behind `BLOG_MODERATION_ENABLED=1` on both servers. Owners and admins can load pending comments with the signed `commentQueue` operation. `moderateComment` requires Telegram-confirmed access to approve or reject. The queue holds no reader profile fields. See `physics/docs/blog-review/comments.md` for the proposed 0038 migration, separate public grants, reader flag and rollback. The editor design has no database dependency.

Not built yet: views, likes and comments per post in the list, blog figures in MCP `products_overview`.

## Configuration

Business OS server (`/opt/src/simnetiq/.env.production` on core-apps):

- `GOOGLE_SA_CLIENT_EMAIL`, `GOOGLE_SA_PRIVATE_KEY`: the Google service account, shared by every site.
- `ACCOUNTS_PHYSICS_TOKEN`: bearer token for the accounts endpoint.
- `BUSINESS_OS_SOURCE_PHYSICS_PRODUCTION`: signing secret for the finance export.
- Support: `ACCOUNTS_PHYSICS_TOKEN` (the same token pulls tickets), `BUSINESS_OS_JOB_SECRET` (bearer for `support/tick`), `ANTHROPIC_API_KEY` (briefs and drafts; without it they are off), `SUPPORT_AI_MODEL` (optional model id), `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (sending), `SUPPORT_FROM` (optional sender address when it should not be `SMTP_USER`; the mail server must allow the SMTP login to send as it), `BUSINESS_OS_TELEGRAM_BOT_TOKEN` and `BUSINESS_OS_TELEGRAM_BOT_ID` (the alert). The tick needs a 5-minute timer in doppler-infra (`simnetiq-cron.sh support`, as for `servers`): `POST https://simnetiq.com/api/business-os/support/tick` with `Authorization: Bearer $BUSINESS_OS_JOB_SECRET`.
- `ACTIONS_PHYSICS_KEY_ID` and `ACTIONS_PHYSICS_SECRET`: key id and signing secret for account actions. A different secret from the export's. Without them the action buttons answer "not configured".
- `BLOG_PHYSICS_KEY_ID` and `BLOG_PHYSICS_SECRET` (optional): a separate key for the blog. When unset, the blog uses the account-action key. `BLOG_PHYSICS_ORIGIN` (development only) points the editor at a local physics, e.g. `http://localhost:3000`.

Physics server (`.env.production` of `physics-web`):

- `NEXT_PUBLIC_GA_MEASUREMENT_ID`: the `G-…` tag. Read at build time, so changing it needs a rebuild.
- `BOS_ACCOUNTS_TOKEN`: must equal `ACCOUNTS_PHYSICS_TOKEN`. Without it the accounts, account detail, usage, content-gaps and inbox endpoints answer 503.
- `IP_PEPPER` (already set for the contact form) salts the IP hash of demand events; `TURNSTILE_SECRET_KEY` / `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (already set) guard "Request this topic".
- `BOS_ACTION_KEYS`: account actions, same JSON shape as `BOS_EXPORT_KEYS`, e.g. `[{"keyId":"bos_physics_production_actions_2026_12","secret":…,"projectId":"physics","environment":"production","status":"active"}]`. `keyId` and `secret` must equal `ACTIONS_PHYSICS_KEY_ID` and `ACTIONS_PHYSICS_SECRET`. Needs `BOS_ENVIRONMENT` too. Without them the actions route answers 503.
- `BOS_BLOG_KEYS` (optional): the blog endpoint's keys, same JSON shape as `BOS_ACTION_KEYS`; must match `BLOG_PHYSICS_KEY_ID` and `BLOG_PHYSICS_SECRET`. When unset, the blog endpoint accepts the account-action key.
- `BOS_ENVIRONMENT=production` and `BOS_EXPORT_KEYS`: a JSON array with one key, `{"keyId":"bos_physics_production_2026_12","secret":…,"projectId":"physics","environment":"production","status":"active"}`. The secret must equal `BUSINESS_OS_SOURCE_PHYSICS_PRODUCTION`. Without them the export answers 503.

In Business OS, Sources › Google Analytics & Search Console holds the numeric GA4 property id and the Search Console site for `physics.it.com`. The owner edits them there.

## Code map

- Accounts endpoint: `physics/app/api/internal/business-os/accounts/route.ts`, SQL in `physics/supabase/migrations/0018_business_os_accounts.sql`.
- Finance export: `physics/app/api/business-os/v1/[...path]/route.ts`, `physics/lib/business-os/export/`, SQL in `physics/supabase/migrations/0019_business_os_export.sql`. Sales are copied into `bos_finance_records` by a trigger on `billing_orders`, so they outlive a deleted account. Amounts are in the currency charged (USD); Business OS converts to GBP.
- GA tag and consent: `physics/components/cookie-consent.tsx`, `physics/lib/consent.ts`.
- Usage endpoint and account detail: `physics/app/api/internal/business-os/usage/route.ts`, `physics/app/api/internal/business-os/accounts/[id]/route.ts`, SQL functions `bos_usage_daily`, `bos_usage_top`, `bos_account_detail` in `physics/supabase/migrations/0023_business_os_usage.sql`. The bearer check for every internal route is `physics/lib/business-os/internal-auth.ts`.
- Usage in Business OS: `lib/business-os/usage/`, `lib/business-os/providers/usage-sync.ts` (run by `providers/tick`; "Sync now" is `POST app/api/business-os/providers/usage/sync`), tables `business_os.usage_sources` and `business_os.product_usage_daily`, RPC `usage_commit` (migration `20261216130000_product_usage.sql`), card `components/business-os/admin/sections/product-usage.tsx`.
- Requests in physics: gap scan `physics/lib/content/gaps.ts` (reads the source files at run time; `tests/content/references.test.ts` fails on any broken link not in its allowlist), endpoints `physics/app/api/internal/business-os/{content-gaps,inbox}/route.ts`, logging `physics/app/api/demand/route.ts` (404 and fallback beacons from `physics/components/demand/demand-beacon.tsx`, the button `physics/components/demand/request-topic-button.tsx`), SQL `content_demand_events`, `content_demand_record`, `bos_content_demand`, `bos_content_pages`, `bos_inbox` in `physics/supabase/migrations/0024_content_demand.sql`. Events older than 12 months are deleted.
- Requests in Business OS: `lib/business-os/requests/`, `lib/business-os/providers/requests-sync.ts` (run by `providers/tick`; "Sync now" is `POST app/api/business-os/providers/requests/sync`), tables `business_os.request_sources`, `product_gaps`, `product_inbox` and `product_requests` (triage, only here), RPCs `requests_commit`, `product_requests`, `product_request_save`, `product_request_task`, `product_inbox_read` (migration `20261216140000_product_requests.sql`, writes audited in `identity_events`), route `app/api/business-os/projects/requests`, card `components/business-os/admin/sections/product-requests.tsx`.
- Support in physics: form and page `physics/app/[locale]/support/`, `POST physics/app/api/support/route.ts`, read endpoint `physics/app/api/internal/business-os/support/route.ts`, table `support_tickets` and function `bos_support_tickets` in `physics/supabase/migrations/0037_support.sql`; see `physics/docs/support.md`.
- Support in Business OS: `lib/business-os/support/` (`types.ts` parsers, `load.ts`, `kb.ts` knowledge base, `prompts.ts` prompt, schema and output checks, `prepare.ts` the Claude call, `send.ts` the mail, `notify.ts` the Telegram alert), `lib/business-os/providers/support-sync.ts`, routes `app/api/business-os/support/{tick,sync,queue,ticket,prepare,send,status,note}`, tables `business_os.support_sources`, `support_tickets`, `support_messages`, `support_suggestions` and RPCs `support_commit`, `support_pending`, `support_mark_notified`, `support_suggestion_save`, `support_kb`, `support_queue`, `support_ticket`, `support_seen`, `support_status_save`, `support_note_add`, `support_reply_record` (migration `20261228120000_support.sql`), UI `components/business-os/admin/support/`. Tests: `npm run test:business-os-support`.
- Account drawer: `components/business-os/admin/sections/account-drawer.tsx` (has an `actions` slot for owner actions), `lib/business-os/accounts/detail.ts`, route `app/api/business-os/accounts/[project]/[id]/route.ts`.
- Account actions in physics: `physics/app/api/business-os/actions/route.ts`, `physics/lib/business-os/actions/handler.ts` (signature check reuses `physics/lib/business-os/export/hmac.ts` and the `bos_export_nonces` table), table `bos_action_log` and provider `'manual'` in `physics/supabase/migrations/0025_business_os_actions.sql`; expiry in `physics/supabase/functions/billing-renew/index.ts` (sweep A1) and `physics/app/api/ask/stream/route.ts`.
- Account actions in Business OS: `lib/business-os/accounts/actions.ts`, signing `lib/business-os/sync/sign-post.ts`, route `app/api/business-os/accounts/[project]/[id]/actions/route.ts` (owner + Telegram confirmation), RPC `account_action_record` (migration `20261216150000_account_actions.sql`), buttons `components/business-os/admin/sections/account-actions.tsx`. Tests: `npm run test:business-os-actions`.
- Accounts in Business OS: `lib/business-os/accounts/`, `lib/business-os/providers/accounts-sync.ts`, tables `business_os.account_sources` and `business_os.product_accounts` (migration `20261210140000_product_accounts.sql`).
- Traffic in Business OS: `lib/business-os/web/`, `lib/business-os/providers/{google-analytics,search-console,web-analytics-sync}.ts`.
- Product picture for agents: `lib/business-os/products/overview.ts`.
- Priorities brief: column `brief_md` on `business_os.projects`, RPCs `project_brief_save` / `project_briefs` (migration `20261216120000_project_briefs.sql`), `lib/business-os/briefs/`, route `app/api/business-os/projects/brief`, card `components/business-os/admin/sections/project-brief-card.tsx`. Ask reads it in `lib/business-os/ask/context.ts`.

## Adding another product's accounts

1. In the product, serve the same two views (`?view=summary`, `?view=list&after=`) behind a bearer token. The summary keys are listed in `parseAccountSummary` (`lib/business-os/accounts/summary.ts`).
2. Add one entry to `ACCOUNT_ENDPOINTS` in `lib/business-os/accounts/types.ts` and set its token env var on the server.
- Blog in physics: endpoint `physics/app/api/business-os/blog/route.ts`, `physics/lib/business-os/blog/handler.ts`, checks `physics/lib/blog/validate.ts` and `physics/lib/blog/publish-checks.ts`, tables in `physics/supabase/migrations/0036_blog.sql`.
- Blog in Business OS: `lib/business-os/blog/` (`client.ts` signs the call, `convert.ts`, `types.ts`), route `app/api/business-os/projects/blog/route.ts`, workspace `components/business-os/admin/sections/product-workspace.tsx` and register `components/business-os/admin/sections/product-blog.tsx`, list and editor `components/business-os/admin/blog/`, styles `app/(business)/(ops)/blog.css`, text under `sections.blog` in `messages/business-os/`. The contract post both projects test against: `contracts/physics-blog/v1/editor-post.json` (physics copy: `tests/blog/fixtures/editor-post.json`). Tests: `npm run test:business-os-blog`.
