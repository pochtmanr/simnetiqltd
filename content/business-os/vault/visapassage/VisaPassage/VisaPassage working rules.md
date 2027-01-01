# VisaPassage working rules

The rules that bind anyone, person or agent, who changes [[VisaPassage]]. Source: `AGENTS.md` at the workspace root and `web/CLAUDE.md`.

- **Work inside one repository** (`web/`, `scrapers/` or `ios/`) and follow its own instructions. The folder above them is not a repository.
- **No paid AI calls in the codebase**, with two written exceptions. The blog's AI writing happens in n8n, outside the repository. → [[VisaPassage blog]]
- **Translations are written by hand.** No translation APIs or scripts. → [[VisaPassage languages]]
- **Migrations**: applied explicitly, and the file is always committed. Never `supabase db push`. → [[VisaPassage Supabase]]
- **No worktrees.**
- **Frozen areas** ship and must not break, but are not developed. → [[VisaPassage history and frozen areas]]
- **`contracts/`** in the scrapers repository is a synced copy: never edit it there. → [[VisaPassage scrapers]]
- **Tone**: never promise or predict a visa outcome. Official decisions prevail. The matching engine never gives approval probabilities. → [[VisaPassage data platform]]
- **If a doc and the code disagree**, the code and the live database win; fix the doc in the same change. → [[VisaPassage open issues]]
- **Only the owner** works in the consoles: Telegram, Apple, the database. → [[VisaPassage Telegram bots]], [[VisaPassage accounts and sign-in]]
