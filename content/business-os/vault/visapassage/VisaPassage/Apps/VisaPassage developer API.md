# VisaPassage developer API

The product [[VisaPassage]] is becoming: its dataset sold as a REST API and an MCP server. In beta.

- **What it answers**: visa and study-permit rules. Each fact carries its official source, a quote and a freshness date; each answer names the release it came from. English only. → [[VisaPassage data platform]]
- **Coverage**: a country is covered only when it passes the quality gate. The first slice is study in the EU, EEA and Switzerland (31 countries). The Coverage page shows the state per country.
- **Keys**: made in the developer console by a signed-in account. The full key is shown once; only its hash is stored. → [[VisaPassage accounts and sign-in]]
- **Units**: a match request is 5 units, every other endpoint 1. Only successful responses count.
- **Free plan**: 500 units a month, no card, a hard cap shared by all keys of the account.
- **Starter plan**: not open. **Enterprise**: "Talk to us". → [[VisaPassage plans and payments]]
- **MCP server**: documented on the site, not live yet. The same key will work for it.
- **Never sold**: the older catalog. → [[VisaPassage legacy catalog]]
- **Answers** are informational, never legal advice, and never predict approval. → [[VisaPassage working rules]]

## Not settled
Whether the API can be bought through Apify or RapidAPI today. → [[VisaPassage open issues]]

For support answers: [[VisaPassage support - API and developers]].
