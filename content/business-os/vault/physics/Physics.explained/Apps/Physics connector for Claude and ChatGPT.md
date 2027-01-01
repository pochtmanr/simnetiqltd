#physics #connector

Physics.explained is available to AI assistants as a connector: a public, read-only MCP server at `https://physics.it.com/api/mcp`. It is free and needs no sign-in. The public description and the steps for Claude and ChatGPT are on the `/connect` page.

## What it does

Search the site, read articles, terms and physicists, show and evaluate equations, give physical constants (CODATA 2022), plot functions, show timelines and run the site's live figures inside the conversation where the assistant allows it.

## Limits

Read-only. 300 requests a minute per network address. It does not use the user's Physics.Ask allowance and has nothing to do with their plan.

## Common questions

- "The tools do not appear": start a new chat after adding the connector, or restart the assistant's app.
- "A figure does not show": not every assistant shows interactive cards; the same content comes back as text with the page address.

**The address must never change.** Assistants tie the connector's display to the exact address. Details: `docs/connector.md` in the physics repository.

Related: [[Physics.explained]], [[Physics website]], [[Physics web API]], [[Physics SEO and AI surfaces]], [[Physics figures and playgrounds]], [[Physics support - connector]].
