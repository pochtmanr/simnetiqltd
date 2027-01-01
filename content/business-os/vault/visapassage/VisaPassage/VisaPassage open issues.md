# VisaPassage open issues

Conflicts between docs and code, pending work and risks, found while mapping [[VisaPassage]] on 2027-01-01.

## Docs that disagree
- **Hosting**: the READMEs still say Vercel and a Supabase cloud project; the recovery guide of 29 December 2026 and the [[Admin panel]] say the Azure VMs. The VMs are right. → [[VisaPassage deploy and servers]]
- **Scheduled jobs**: the README lists more jobs than the schedule file holds, and what calls them after the move from Vercel is not written down. → [[VisaPassage deploy and servers]]
- **iOS app**: the history file says frozen; the workspace README says active, with a plan approved on 11 October. → [[VisaPassage iOS app]]
- **Languages**: the web README says English and Russian; Chinese has been live as a pilot since 15 October. → [[VisaPassage languages]]
- **API marketplaces**: one page gives an Apify price, another says the listings are planned. → [[VisaPassage developer API]]
- **Tracker**: the site's feature list names notes, files and a document vault; the screen docs say the current tracker no longer writes them. The Free plan's "one active tracker" limit is listed but not enforced. → [[VisaPassage tracker]]

## Pending work
- The community bot is not created; the channel in use was a test channel (as of 12 October 2026). → [[VisaPassage Telegram bots]]
- The MCP server for AI agents is documented on the site but not live. → [[VisaPassage developer API]]
- Paid plans (tracker Pro, API Starter, "Apply online") are shown as coming and are not on sale. → [[VisaPassage plans and payments]]
- Business OS reads only support tickets from this product. → [[VisaPassage Business OS reporting]]

## Risks
- Backups upload every night, but no restore has been proven. → [[VisaPassage backups and recovery]]
- The live database does not track every migration file; check the live schema before assuming one is applied. → [[VisaPassage Supabase]]
- One database serves the website, the app and the bots: a schema change can break the app. → [[VisaPassage Supabase]]
- The Sign in with Apple secret has to be renewed every 180 days. → [[VisaPassage accounts and sign-in]]
- A ticket can be answered in two places (Business OS and the team's Telegram group): answer in one. → [[VisaPassage support process]]
