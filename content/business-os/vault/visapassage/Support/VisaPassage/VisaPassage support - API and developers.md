#visapassage #support-kb

**Question:** How do I get API access? What are the limits and plans? My key does not work.

- The Data API is in beta. It is a REST API for visa and study-permit rules: each fact carries its official source, a quote and a freshness date, and each answer names the release it came from. The data is in English only.
- Coverage is limited. A country is covered only when it passes the quality gate. The first slice is study in the EU, EEA and Switzerland (31 countries). The Coverage page of the Developers section shows the state country by country.
- Getting a key: sign in with a VisaPassage account and open the developer console (header menu, Developer API; or turn on Developer mode in Settings, Preferences). Create a key and name it. The full key is shown once. We store only its hash, so a lost key cannot be recovered: revoke it and create a new one.
- The key is sent as `Authorization: Bearer`. Every response reports the remaining units and rate limit in its headers.
- Units: a match request (POST /api/v1/match) is 5 units, every other endpoint is 1. Only successful responses count.
- The Free plan starts right away with 500 units a month and needs no card. It is a hard cap. The quota and rate limit belong to the account and are shared by all of its keys.
- The paid Starter plan is not open yet. Until it opens every account runs on Free. Do not name a date or quote a price.
- Enterprise (over 100,000 units a month, custom terms, invoicing, a data agreement): "Talk to us". Ask for the company, the expected volume and the use, and flag the ticket for the owner.
- The MCP server for AI agents is documented on the site but is not live yet. The REST API works today. The same key will work for MCP once it launches.

Error codes a user may quote: `unauthorized` (key missing, invalid or revoked), `rate_limited` (over the per-minute limit; retry after the seconds in Retry-After), `quota_exceeded` (the period's units are used up; the quota resets at the time in X-Units-Reset), `unsupported_scope` (a destination outside the published scope), `invalid_input`, `not_found`, `unavailable`.

The API answers are informational, not legal advice, and never predict approval.

Not settled, do not state either way: whether the API can be bought through Apify or RapidAPI today. One page gives an Apify price, another says the listings are planned.

Do not raise a quota, add a key or change a plan in a reply, and do not say it was done: only a person can.

Source: Developers pages (overview, REST API, MCP, Plans, reference); developer console texts.
