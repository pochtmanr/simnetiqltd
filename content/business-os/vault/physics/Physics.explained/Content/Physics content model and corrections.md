#physics #content

## Where content lives

- Topic pages are written as MDX in the physics repository (`app/[locale]/(topics)/<branch>/<topic>/content.<locale>.mdx`), published to the database with `pnpm content:publish`, and built into pages. **Published text appears on the website only after a rebuild and deploy.** The iOS app reads the database directly.
- Dictionary and physicist rows live in the database; full term articles are TypeScript files (`lib/content/term-articles/`).
- Figures are React components (`components/physics/`), with native ports in the iOS app.
- Problems are defined in `lib/problems/` and published with their own script.

## When a user reports an error

1. Thank them and ask for the page address and what is wrong, if the ticket does not say.
2. Check the claim against the page. The Terms say we try to be accurate, do not guarantee it, and want to be told.
3. If it is real, file a Task on the physics project in Business OS with the page and the correction.
4. Fix in the repository, publish, deploy. The website shows the fix after the deploy; the app sooner for text that comes from the database.
5. Reply that it was corrected, once it is live. Do not promise a date before that.

## Requests for topics

Planned topics and the not-found page have a "Request this topic" button; requests arrive in Business OS on the physics project page (Requests, Gaps), ranked by demand. The most requested topics are written first. Do not promise a topic or a date.

## Languages

English and Hebrew. A page with no Hebrew is shown in English. The equation reference and the practice problems are in English.

Related: [[Physics.explained]], [[Physics curriculum and branches]], [[Physics figures and playgrounds]], [[Physics dictionary and physicists]], [[Physics Train problems]], [[Physics deploy and servers]], [[Physics Supabase]], [[Physics support - report a mistake]], [[Physics support - request a topic]], [[Physics support - languages]].
