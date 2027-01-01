# VisaPassage Supabase

The one database behind [[VisaPassage]]: Postgres, sign-in, file storage and live updates. The [[VisaPassage website]], the [[VisaPassage iOS app]] and the [[VisaPassage Telegram bots]] all use it.

## Where it runs
Self-hosted on the Azure VM `core-db` as `visa-db`, behind `db.visapassage.com`. Earlier Supabase cloud references in the docs are historical. → [[VisaPassage deploy and servers]]

## What it holds
- `public`: the older catalog, users, trackers, the blog, ad campaigns, the frozen marketplace. → [[VisaPassage legacy catalog]], [[VisaPassage tracker]]
- `canon`, `ingest`, `api`: the new dataset. Private. → [[VisaPassage data platform]]
- `telegram`: bot state, tickets and messages. Private. → [[VisaPassage Telegram bots]]
- Auth users and six file buckets, including private traveller documents.

## Rules
- Private schemas are never reachable from the browser; server code only.
- The app and the browser read public tables under row level security; a user's own rows are owner-only. → [[VisaPassage accounts and sign-in]]
- **Migrations** are applied explicitly and the file is always committed. Never `supabase db push`. → [[VisaPassage working rules]]
- The live database tracks only part of the migration files: check the live schema before assuming one is applied.
- Migration numbers have quirks (duplicates, reserved gaps). Never renumber. → [[VisaPassage history and frozen areas]]

## Watch
- A schema change can break the iOS app.
- Backups and what a full restore needs: [[VisaPassage backups and recovery]].
- → [[VisaPassage open issues]]

Every table: `web/docs/DATABASE.md`.
