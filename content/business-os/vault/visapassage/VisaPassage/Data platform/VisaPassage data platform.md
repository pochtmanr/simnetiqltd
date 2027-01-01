# VisaPassage data platform

The current focus of [[VisaPassage]] since 4 October 2026: a visa dataset where every fact has evidence, reviewed before release and sold through the [[VisaPassage developer API]]. Design: `web/docs/superpowers/specs/2026-10-04-visa-data-platform-design.md`.

## The path of a fact
1. A scraper fetches one official page and extracts candidate facts with the exact quote. → [[VisaPassage scrapers]]
2. Candidates arrive in the review queue of the [[VisaPassage admin console]].
3. A person, or the auto-publish rules, decides what ships.
4. Released facts become part of a numbered release; every answer names its release.

## How it is stored
- Three private schemas: `canon` (versioned programs), `ingest` (jobs, page snapshots, candidates, a ledger) and `api` (the views a release exposes). None is reachable from the browser. → [[VisaPassage Supabase]]
- Program versions are never edited, only superseded.
- The shapes shared by the website and the scrapers are the JSON Schemas in `contracts/`.

## Matching
- The matching engine answers "does this traveller fit this program" with yes, no or unknown.
- It never gives approval probabilities. → [[VisaPassage working rules]]

## Next to the old data
- It is additive: nothing from the older catalog was dropped; old rows map into the new ones. → [[VisaPassage legacy catalog]]
- A country is sold only when it passes the quality gate.

## Where the work is tracked
`web/prompts/DATA-PLATFORM/ROADMAP.md` has the sessions and their status; the feature backlog and the data dictionary are under `web/docs/visa-intelligence/platform/`.
