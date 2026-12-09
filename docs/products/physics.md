# Physics.explained in Business OS

What an agent needs to know to read, check or improve this product's numbers. For live figures call the MCP tool `products_overview` with `project: "physics"`.

## The product

- Site: https://physics.it.com. Physics taught visually, with an AI tutor ("Ask"), practice problems and an iOS app.
- Code: `/Volumes/RomanSSD/physics` (GitHub `pochtmanr/physicsexplained`). Next.js 15, next-intl (en, he), Supabase Auth and Postgres.
- Hosting: pm2 `physics-web` on the Azure VM `core-apps`, port 3200, behind nginx. Deploys are manual: build in a `-next` directory, then swap.
- Money: Revolut Merchant subscriptions on the web (Starter, Pro) and Apple in-app purchases through RevenueCat on iOS. Both write `user_billing`.
- Sign-in: Google on the web; Apple, Google and email on iOS. There is no switch that closes registration.

## Where each figure comes from

| Figure | Source | How it reaches Business OS | Where it shows |
| --- | --- | --- | --- |
| Visitors, sessions, page views, countries, channels | Google Analytics 4 | Business OS calls the GA4 Data API with the shared service account, about every 3 hours | Dashboard users figure, Audience tab, project page, MCP `web_overview` / `web_breakdown`, Ask scope Traffic |
| Search clicks, impressions, queries | Google Search Console | Same service account and schedule | Audience tab, same MCP tools |
| Registered accounts, sign-ups per day, sign-in providers, plans, account list | Physics database (`auth.users`, `user_billing`) | Business OS calls `GET https://physics.it.com/api/internal/business-os/accounts` with a bearer token, about once an hour | Project page Accounts block, Dashboard row, Sources › Product accounts, MCP `accounts_overview` / `accounts_list`, Ask scope Accounts |
| App revenue | RevenueCat | Not connected yet. Needs a RevenueCat project id and API key, then `physics` added to `RC_PROJECTS` in `lib/business-os/providers/revenuecat.ts` | — |
| Sales and profit in the books | Ledger | Not connected. Physics has no finance export | — |

Visitors only count people who accepted the cookie banner; the GA tag does not load before that. So GA undercounts, and registered accounts are the exact number.

## Configuration

Business OS server (`/opt/src/simnetiq/.env.production` on core-apps):

- `GOOGLE_SA_CLIENT_EMAIL`, `GOOGLE_SA_PRIVATE_KEY`: the Google service account, shared by every site.
- `ACCOUNTS_PHYSICS_TOKEN`: bearer token for the accounts endpoint.

Physics server (`.env.production` of `physics-web`):

- `NEXT_PUBLIC_GA_MEASUREMENT_ID`: the `G-…` tag. Read at build time, so changing it needs a rebuild.
- `BOS_ACCOUNTS_TOKEN`: must equal `ACCOUNTS_PHYSICS_TOKEN`. Without it the endpoint answers 503.

In Business OS, Sources › Google Analytics & Search Console holds the numeric GA4 property id and the Search Console site for `physics.it.com`. The owner edits them there.

## Code map

- Accounts endpoint: `physics/app/api/internal/business-os/accounts/route.ts`, SQL in `physics/supabase/migrations/0018_business_os_accounts.sql`.
- GA tag and consent: `physics/components/cookie-consent.tsx`, `physics/lib/consent.ts`.
- Accounts in Business OS: `lib/business-os/accounts/`, `lib/business-os/providers/accounts-sync.ts`, tables `business_os.account_sources` and `business_os.product_accounts` (migration `20261210140000_product_accounts.sql`).
- Traffic in Business OS: `lib/business-os/web/`, `lib/business-os/providers/{google-analytics,search-console,web-analytics-sync}.ts`.
- Product picture for agents: `lib/business-os/products/overview.ts`.

## Adding another product's accounts

1. In the product, serve the same two views (`?view=summary`, `?view=list&after=`) behind a bearer token. The summary keys are listed in `parseAccountSummary` (`lib/business-os/accounts/summary.ts`).
2. Add one entry to `ACCOUNT_ENDPOINTS` in `lib/business-os/accounts/types.ts` and set its token env var on the server.
