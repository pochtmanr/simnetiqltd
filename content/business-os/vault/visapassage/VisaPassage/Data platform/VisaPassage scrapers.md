# VisaPassage scrapers

The ingestion worker and every scraper adapter behind the [[VisaPassage data platform]]. Python 3.12, repo `scrapers/` in `/Volumes/RomanSSD/VisaApplication`. Part of [[VisaPassage]].

- **One adapter, one official page.** It checks that the page's layout still matches, then extracts candidate facts with the exact quote.
- **Nothing here publishes.** Candidates go to the review queue. → [[VisaPassage admin console]]
- **Layout**: `adapters/<country>/<authority>/<topic>/`. The folder path is the adapter's code; the loader refuses one whose folder and code disagree.
- **Each adapter holds** a manifest, a pure extract function, a committed capture of the real page, and what that capture must produce.
- **The worker**: leases a job from the website, fetches, guards, extracts, submits. It runs as a system service on a server.
- **No database access**: the worker holds no database credentials. Its only secret signs its calls to the website's ingest API. → [[VisaPassage Supabase]]
- **Contracts**: `contracts/` is a copy synced from the web repository. Never edit it here. → [[VisaPassage working rules]]
- **Checks**: the tests, then every adapter offline against its capture, then the generated adapter index.
- **Operations**: status, Run now and run history are in the product's admin under Data, Sources.

How to write an adapter: `web/docs/visa-intelligence/platform/SCRAPER-ADAPTER-CONTRACT.md`. Installing the worker: `scrapers/deploy/README.md`. → [[VisaPassage deploy and servers]]
