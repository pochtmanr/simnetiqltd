# VisaPassage analytics and consent

How [[VisaPassage]] measures use. Details: `web/docs/ANALYTICS.md`.

- **Google Analytics 4** with Consent Mode and a cookie banner. Loaded directly today; a Tag Manager container can replace it. Set only one of the two, or every hit is counted twice.
- **The setting is read at build time**: changing it needs a new build. → [[VisaPassage deploy and servers]]
- **Production only**: local and preview traffic never reaches the property.
- **Never on internal pages**: the tag does not load on the admin, agency or join pages. → [[VisaPassage admin console]]
- **Events**: a fixed catalogue of named events, listed in the doc.
- **Clicks on partner offers** are counted by the redirect itself. → [[VisaPassage advertising and affiliate]]
- **Search**: Search Console reads the sitemap index. → [[VisaPassage SEO and AI surfaces]]

## In Business OS
The product's Resources card links to the shared analytics page. Whether Google Analytics and Search Console are pulled for this site is not recorded in the product page. → [[VisaPassage Business OS reporting]], [[VisaPassage open issues]]

A user who asks what we know about them is answered from the Privacy Policy. → [[VisaPassage support process]]
