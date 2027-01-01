# VisaPassage SEO and AI surfaces

How search engines and AI assistants read [[VisaPassage]]. The aim: be the easiest correctly attributed source for "do I need a visa for X". Details: `web/docs/SEO.md`.

- **Pair pages**: about 10,000 indexable passport × destination pages, plus destination, passport and visa-type directories. → [[VisaPassage website]]
- **Sitemaps**: one index (`/sitemap-index.xml`), the only address submitted to Search Console, over numbered shards. Shard 0 holds the core pages and the blog; the rest hold the travel pairs.
- **Robots**: AI crawlers are named and allowed. Account, admin, API and redirect paths are closed to all.
- **`llms.txt`**: a plain index for AI assistants.
- **Markup and share images**: structured data and generated images per page.
- **Freshness**: a pair page's date is the destination's last verification. → [[VisaPassage data platform]]
- **Languages**: each language has its own URLs. → [[VisaPassage languages]]
- **Feeds**: RSS for the changelog and the blog. → [[VisaPassage blog]]

## Learned the hard way
On 13 July 2026 Search Console could not read the sitemap: a short 404 window during a release. The routing guard was hardened after it. → [[VisaPassage deploy and servers]]

Measuring the result: [[VisaPassage analytics and consent]].
