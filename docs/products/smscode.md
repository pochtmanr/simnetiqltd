# SMS Code in Business OS: support

Project slug `smscode`, site `https://simnetiq.xyz`, ticket prefix `SC`. The contract and what Business OS does with tickets are in [Adding support](../BUSINESS_OS_INTEGRATIONS.md#adding-support). This page is what is specific to SMS Code.

- **Where tickets come from:** the form on `https://simnetiq.xyz/support` and the app's Support screen, both through `POST /api/support` into `support_requests`. Mail sent straight to `support@simnetiq.com` is not a ticket.
- **Feed:** `GET https://simnetiq.xyz/api/internal/business-os/support`, token `SUPPORT_SMSCODE_TOKEN` here and `BOS_SUPPORT_TOKEN` on the site. No ticket numbers of its own: Business OS numbers them. The first pull imports every stored request with its earlier replies (`support_replies`) and `resolved` as Closed.
- **Categories:** `refund`, `sms`, `code`, `coins`, `account`, `bug`, `feature`, `other` (the form's topics).
- **Source:** `web`, `ios`, `android`. The app reports its platform from the build after this change; older builds read as `web` with an app version.
- **Account:** `account_id` is sent only for a request the app made with a session. A request from the web form has none, whatever id was typed.
- **Customer pane:** `GET …/support/customer` returns the request's own facts, the account (sign-in method, created), the coin balance with the last ledger rows, recent activations and the activation the request names. Read-only: no coins are credited or refunded from Business OS.
- **Replies:** by email from Business OS, as `"SMS Code Support"`. The site's own `/admin/support` shows a notice and its reply form is off.
- **Knowledge base:** notes in `Support/SMS Code` (files in `content/business-os/vault/smscode/`), saved replies in `Support/SMS Code/Saved replies`.
- **Code in the product:** `smsapp/landing/lib/business-os/support.ts`, routes under `app/api/internal/business-os/support/`, migration `supabase/migrations/20270101000000_support_business_os.sql`; see `smsapp/landing/docs/ADMIN.md`.

Open points: requests never become `resolved` on the site any more, so its 24-month purge of resolved requests no longer removes anything; retention needs one owner (the site or Business OS).
