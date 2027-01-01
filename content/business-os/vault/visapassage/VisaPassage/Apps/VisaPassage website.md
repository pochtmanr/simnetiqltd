# VisaPassage website

The public site of [[VisaPassage]], https://visapassage.com. Next.js 16, repo `web/` in `/Volumes/RomanSSD/VisaApplication`.

- **Visa checker and world map**: pick a passport and a destination.
- **Pair pages**: about 10,000 indexable passport × destination pages (`/travel/[from]/[to]`). → [[VisaPassage SEO and AI surfaces]]
- **Directories**: destinations, passports (with a ranking), visa types.
- **Changes**: a policy changelog at `/changes` with RSS, and change alerts by email with double opt-in. → [[VisaPassage email]]
- **Checklist PDF**: free, needs no account.
- **Blog**: → [[VisaPassage blog]]
- **Developers**: the API's documentation, coverage and plans. → [[VisaPassage developer API]]
- **Account area** (`/app`): the tracker. → [[VisaPassage tracker]], [[VisaPassage accounts and sign-in]]
- **Partner offers**: flights, hotels, insurance. → [[VisaPassage advertising and affiliate]]
- **Contact**: the form at `/contact`. → [[VisaPassage support process]]
- **"Apply online"**: marked "Soon"; not available. → [[VisaPassage plans and payments]]

## How it is built
- Public pages are static or regenerated on a timer, and cookie-free; signed-in areas check the session.
- Languages by URL prefix (`/ru`, `/zh`). → [[VisaPassage languages]]
- What the public pages show today is the older catalog, labelled "Unverified". → [[VisaPassage legacy catalog]], [[VisaPassage data platform]]
- The admin lives in the same app. → [[VisaPassage admin console]]

Hosting and releases: [[VisaPassage deploy and servers]]. Measuring: [[VisaPassage analytics and consent]].
