# Physics web API

The API routes of the [[Physics website]] (`app/api/`). The [[Physics iOS app]] calls the same routes with the user's session. Part of [[Physics.explained]].

## For a signed-in user
- `ask/stream`, `ask/conversations`: the tutor's answer as a stream, and the chat list. → [[Physics Ask tutor and limits]]
- `problems/[id]/check`, `problems/ocr`, `train/progress`. → [[Physics Train problems]]
- `saved`: saved topics, terms, figures, equations, physicists and problems.
- `profile`: the welcome-flow answers, read and written by the app.
- `account/delete`: permanent deletion. → [[Physics accounts and sign-in]]
- `billing/checkout`, `billing/cancel`, `billing/orders/[id]`. → [[Physics Revolut checkout]]

## For outside services
- `billing/webhook`: signed payment events from Revolut. → [[Physics Revolut checkout]]
- `billing/revenuecat`: App Store subscription events. → [[Physics RevenueCat]]
- `mcp`: the public, read-only server for AI assistants. → [[Physics connector for Claude and ChatGPT]]

## For Business OS
- `internal/business-os/*`: accounts, usage, content gaps, inbox, support tickets, one account in detail (a bearer token).
- `business-os/v1/*`: the signed finance export. `business-os/actions`: grant a plan, reset free questions, delete an account. `business-os/blog`: the blog editor.
- → [[Physics Business OS reporting]]

## Rules
- The user id comes from the verified session, never from the request. → [[Physics security]]
- Public forms sit behind a CAPTCHA and per-network rate limits.
- Server actions (`app/actions/`) cover sign-in, sign-out, the contact form, email sign-ups and the newsletter.
