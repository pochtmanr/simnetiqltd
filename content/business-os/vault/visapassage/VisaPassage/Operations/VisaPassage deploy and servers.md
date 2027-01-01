# VisaPassage deploy and servers

Where [[VisaPassage]] runs. Checked against the recovery guide of 29 December 2026.

- **Web**: pm2 `visapassage-web` on the Azure VM `core-apps`, port 3100. → [[VisaPassage website]]
- **Database**: `visa-db` on the Azure VM `core-db`, behind `db.visapassage.com`. The app points there too. → [[VisaPassage Supabase]]
- **Scraper worker**: a system service on a server, with no database access. → [[VisaPassage scrapers]]
- **Email**: through the self-hosted [[n8n]]. → [[VisaPassage email]]
- **Bots**: webhooks served by the web app. → [[VisaPassage Telegram bots]]
- **Health**: the [[Admin panel]] pings https://visapassage.com for the project's status dot.

## Scheduled jobs
The schedule file lists: data freshness, exchange rates, auto-publish, ingest maintenance, partner sync and the Telegram channel queue. Each is a protected address on the web app. → [[VisaPassage data platform]], [[VisaPassage advertising and affiliate]], [[VisaPassage Telegram channel pipeline]]

## Database changes
Never automatic on a release: each migration is applied explicitly and committed. → [[VisaPassage working rules]]

## Watch
- The READMEs still describe Vercel and a Supabase cloud project; treat them as history.
- What calls the scheduled jobs after the move from Vercel is not written down. Check before relying on one.
- Settings whose names start with `NEXT_PUBLIC_` are read at build time. → [[VisaPassage analytics and consent]]
- → [[VisaPassage open issues]]

If a release fails or data is lost: [[VisaPassage backups and recovery]].
