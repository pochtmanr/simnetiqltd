# VisaPassage in Business OS: support

Project slug `visapassage`, site `https://visapassage.com`, ticket prefix `VP`. The contract and what Business OS does with tickets are in [Adding support](../BUSINESS_OS_INTEGRATIONS.md#adding-support). This page is what is specific to VisaPassage.

- **Where tickets come from:** the contact form on `/contact` and the Support panel in the app settings (`public.contact_messages`, ids `c:<id>`, answered by email), and the Telegram bot `@VisaPassageBot` (`telegram.support_tickets`, ids `t:<id>`, answered through the bot). One feed carries both, oldest first.
- **Feed:** `GET https://visapassage.com/api/internal/business-os/support`, token `SUPPORT_VISAPASSAGE_TOKEN` here and `BOS_SUPPORT_TOKEN` on the site. Business OS numbers the tickets. The first pull imports old messages with the replies kept in `audit_log` and the bot's earlier conversation.
- **Telegram:** later messages of a bot ticket arrive through `…/support/messages`; a reply is handed to `…/support/reply` and delivered by the bot, at most 4000 characters. Photos and files sent to the bot are not copied: the thread shows `[photo]`. A Telegram ticket has no email address.
- **No address:** a form ticket from an account that signed in only with Telegram has no real email and cannot be answered by mail; the composer says so.
- **Categories:** `general`, `bug`, `feature`, `account`, `payments`, `refund`, `data`, `tracker`, `api`, `partnership`, `privacy`, `security`, `careers`, `telegram`, `other`.
- **Customer pane:** `GET …/support/customer` returns the account (email, sign-in methods, created, Telegram link), trackers, passports as a count with nationalities (never document numbers), and the API plan when there is one.
- **In the product:** `/admin/inbox` and the Telegram Mini App console show a notice and their reply controls are off. The bot still relays new tickets to the admin group, and a reply written in that group topic still reaches the user: answer in one place.
- **Knowledge base:** notes in `Support/VisaPassage` (files in `content/business-os/vault/visapassage/`), saved replies in `Support/VisaPassage/Saved replies`.
- **Code in the product:** `VisaApplication/web/src/lib/business-os/support/`, routes under `src/app/api/internal/business-os/support/`, migration `supabase/migrations/1100_business_os_support.sql`; see `VisaApplication/web/docs/business-os-support.md`.
