# VisaPassage advertising and affiliate

Partner offers on the public pages of [[VisaPassage]]: flights, hotels, car rental and insurance, paid through Travelpayouts. The only money the product earns today. Details: `web/docs/TRAVEL-AFFILIATE.md`.

- **Campaign**: one offer. It is a generated flight search, a link with route placeholders, or a partner widget.
- **Targeting**: the country the page is about, the visitor's country, the placement and the language; each with an exclude list.
- **Choosing what to show**: the most specific match wins, then priority, then weighted rotation.
- **Clicks**: every outgoing link goes through `/go/[slug]`, which counts the click and redirects.
- **Managing**: Advertising in the product's admin. → [[VisaPassage admin console]]
- **Where offers show**: destination and pair pages, and inside blog posts. → [[VisaPassage website]], [[VisaPassage blog]]
- **Partner data** is refreshed by a scheduled job. → [[VisaPassage deploy and servers]]
- **History**: first built on 12 July 2026, rebuilt as a campaign system on 8 October 2026. → [[VisaPassage history and frozen areas]]

Affiliate income is not read by Business OS. → [[VisaPassage Business OS reporting]]. Other money: [[VisaPassage plans and payments]]. Partnership requests from users: [[VisaPassage support - partnerships]].
