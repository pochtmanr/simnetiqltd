# VisaPassage backups and recovery

What protects the data of [[VisaPassage]]. Source: `web/docs/RECOVERY.md` (29 December 2026). That file is a plan: recheck the live state before acting.

## What runs today
- A nightly backup at 03:15 UTC on `core-db`: a database dump and a copy of the stored files for the same date.
- Both are kept on the server and uploaded to private cloud storage.
- The 29 December run uploaded successfully.
- **No restore has been proven**, and there is no copy on the local SSD yet. → [[VisaPassage open issues]]

## What a complete set needs
- Every schema: the public tables, the dataset, the ingest state, the Telegram state, sign-in and stored files. → [[VisaPassage Supabase]]
- Private traveller documents, checked without ever exposing them.
- Matching releases of the website, the scrapers, the app and the worker. → [[VisaPassage scrapers]], [[VisaPassage iOS app]]
- Scheduled jobs, feature switches, DNS, sign-in registrations and provider settings. → [[VisaPassage deploy and servers]]

## If something breaks
- **Only a release failed**: keep the database and roll back to a compatible web build.
- **Data failed**: first stop every writer: workers, admin tools, uploads, scheduled publishing, Telegram and outside callbacks. → [[VisaPassage Telegram bots]]
- Use the snapshot's own signed time, never the download date.
- Keep frozen marketplace data without switching frozen features on. → [[VisaPassage history and frozen areas]]

Emergency checklist: `/Volumes/RomanSSD/Recovery/START-HERE.md`.
