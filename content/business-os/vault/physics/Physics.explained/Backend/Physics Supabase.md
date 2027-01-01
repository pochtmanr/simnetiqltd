# Physics Supabase

The one database behind [[Physics.explained]]: a hosted Supabase project (Postgres, sign-in, image storage). The [[Physics website]] and the [[Physics iOS app]] both use it. It is not part of a deploy.

## What it holds
- **Published content**: `content_entries` (topic pages as typed blocks), dictionary and physicist rows, problems, the scene catalogue, the app's taxonomy. → [[Physics content model and corrections]]
- **Accounts**: Supabase Auth users and `user_profiles`. → [[Physics accounts and sign-in]]
- **Tutor**: conversations, messages, daily usage. → [[Physics Ask tutor and limits]]
- **Billing**: `user_billing` (one row per user), `billing_orders`, `billing_plans`, and the append-only ledger `bos_finance_records`. → [[Physics plans and billing]]
- **Practice and saves**: attempts, diagnoses, saved items, favourites, playground ratings. → [[Physics Train problems]]
- **Blog**: `blog_posts`, `blog_redirects`. → [[Physics blog]]
- **Inbox**: support tickets, contact messages, sign-ups, topic requests. → [[Physics support process]]

## Rules
- Row level security is on for every table. The browser and the app use the public key and see only what policies allow; server code that must write uses the service role. → [[Physics security]]
- Every schema change is a new numbered file in `supabase/migrations/`; never edit one that was applied.
- **Migrations are applied by hand.** The live project's own history stops at `0010`. After applying a file, confirm the objects exist with a query. Never apply one as a side effect of another task.
- A schema change can break the app too: it reads public tables directly.

## Watch
- The [[Admin panel]]'s Resources card describes this database as self-hosted on `core-db`; the repository and its settings say hosted. → [[Physics open issues]]
- The edge function `billing-renew` lives here and is not deployed. → [[Physics renewal job]]
