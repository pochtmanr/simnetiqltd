# VisaPassage Business OS reporting

What the [[Admin panel]] reads from [[VisaPassage]]. Source: `docs/products/visapassage.md` in the Business OS repository.

## Connected: support
- Business OS pulls tickets from the product, numbers them with the prefix `VP`, drafts an answer, and a person sends it. → [[VisaPassage support process]]
- **Where tickets come from**: the contact form, the Support panel in the app settings, and the Telegram bot. → [[VisaPassage Telegram bots]]
- **How answers leave**: by email for form tickets (Business OS sends the mail), through the bot for Telegram tickets.
- **Customer pane**: the account (email, sign-in methods, Telegram link), trackers, passports as a count with nationalities and never document numbers, and the API plan. → [[VisaPassage accounts and sign-in]], [[VisaPassage tracker]], [[VisaPassage developer API]]
- **Categories**: general, bug, feature, account, payments, refund, data, tracker, api, partnership, privacy, security, careers, telegram, other.
- **In the product**: its own inbox shows a notice and cannot reply. → [[VisaPassage admin console]]

## On the project page
- Resources: the website, the shared analytics page, the database and the hosting. → [[VisaPassage deploy and servers]]
- The status dot from the website's health check.
- The "Priorities and plan" brief and Tasks, as for every product in [[Projects]].

## Not connected
- Accounts and usage figures.
- Sales: there are none to read. → [[VisaPassage plans and payments]]
- Affiliate income. → [[VisaPassage advertising and affiliate]]
- Whether visitors and search figures are pulled for this site is not recorded. → [[VisaPassage analytics and consent]], [[VisaPassage open issues]]

Code on the product side: `web/docs/business-os-support.md`. See also [[Business OS]].
