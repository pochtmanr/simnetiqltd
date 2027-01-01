# Physics security

How requests to [[Physics.explained]] prove who they are. Full text: `docs/security.md` in the physics repository; findings of the last audit: `docs/audits/2026-12-16-security.md`.

## Who is calling
- **Browser**: the Supabase session cookie, after Google, Apple or email-link sign-in. → [[Physics accounts and sign-in]]
- **App**: the user's Supabase access token as a bearer header. → [[Physics iOS app]]
- **Revolut**: a signature over the raw body and timestamp. → [[Physics Revolut checkout]]
- **RevenueCat**: a shared secret in the header. → [[Physics RevenueCat]]
- **Business OS**: a static bearer token for accounts and usage; a per-key signature with a timestamp and a single-use nonce for finance, actions and the blog. → [[Physics Business OS reporting]]

## Rules
- The middleware only checks that a cookie or header is present. It proves nothing: every route validates the session itself.
- Take the user id from the verified session, never from the body, query or path. → [[Physics web API]]
- The service role bypasses row level security and is a last resort. → [[Physics Supabase]]
- Public forms: CAPTCHA (Cloudflare Turnstile) and per-network rate limits. IP addresses are stored only as a one-way hash. → [[Physics analytics and consent]]
- Secrets live in the server's settings file, never in the repository. Compare keys by hash prefix; never print them. → [[Physics deploy and servers]]

## Open
- Two security migrations (`0011`, `0016`) were found unapplied in the December 2026 audit; check the live schema before relying on them.
- The renewal charge does not match Revolut's API. → [[Physics renewal job]]
- → [[Physics open issues]]
