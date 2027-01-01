# VisaPassage legacy catalog

The older data of [[VisaPassage]], built in May and June 2026. It is what the public pages still show.

- **The matrix**: for each passport and destination, a status such as visa-free, visa on arrival, e-visa or visa required (`visa_requirements`).
- **Visa products**: about 2,460 products across 160 "deep" countries, with rights, attributes and document requirements (`visa_products`). Other countries have basic coverage. 249 countries are registered in all.
- **Government fees**: some are marked indicative.
- **Label**: shown on the website as "Unverified". Trackers made from it say "Unverified checklist". → [[VisaPassage tracker]]
- **Never sold**: it is not part of the API. → [[VisaPassage developer API]]
- **Translations**: database text carries its translations in a `translations` field, written by hand. → [[VisaPassage languages]]
- **The way forward**: verified data replaces it country by country; old rows map into the new dataset. → [[VisaPassage data platform]]

A user who reports wrong or outdated data: [[VisaPassage support - wrong or outdated visa data]]. Where it is shown: [[VisaPassage website]], [[VisaPassage iOS app]].

The September 2026 audit of this data: `web/docs/visa-intelligence/platform/CURRENT-DATA-AUDIT.md`.
