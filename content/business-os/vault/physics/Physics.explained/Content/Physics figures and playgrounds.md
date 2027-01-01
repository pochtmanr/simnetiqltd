# Physics figures and playgrounds

Every topic of [[Physics.explained]] is built around interactive figures.

## Figures
- About 500 interactive scenes, React components in `components/physics/`.
- A page names a figure in its text; the name is looked up in `lib/content/simulation-registry.ts`. → [[Physics content model and corrections]]
- The maths behind them (solvers) is in `lib/physics/`.
- How to build or change one: `docs/figure-full-view.md`.
- **Removing a figure is risky**: a build fails while the database still holds a page that uses it. → [[Physics deploy and servers]]

## In the app
- The [[Physics iOS app]] has its own native ports, 112 scenes, tracked one row per scene in `docs/ios/17-figure-status.md`.
- Figure guides are published for the app with `pnpm content:publish-guides`.

## Playgrounds
- Orbital mechanics, spacecraft globe, black hole, wormhole, quantum light lab, matter wave lab, motion lab, electric field lab, relativity lab, gas lab.
- Readers rate them with stars. A new playground needs a database migration that adds it to the allowed list. → [[Physics Supabase]]

## Elsewhere
- The tutor can show figures in an answer; `pnpm ask:sync-scenes` refreshes the catalogue it searches. → [[Physics Ask tutor and limits]]
- Assistants can run the live figures through the connector. → [[Physics connector for Claude and ChatGPT]]
- Blog posts can hold figures too. → [[Physics blog]]
