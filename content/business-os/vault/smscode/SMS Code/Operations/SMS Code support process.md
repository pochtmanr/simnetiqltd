#smscode #support

## The flow

1. A user writes from the website form at https://simnetiq.xyz/support or from the app (Settings, Contact Support). Some write by email to support@simnetiq.com.
2. The form asks for a topic first, shows short answers for the common topics, and only then lets the user send a message. A ticket from the app carries the account ID and the app version. The form may also carry the Apple order ID, the service and the country.
3. The ticket arrives in Business OS. A summary and a draft are prepared with the AI model from the notes in `Support/SMS Code`.
4. The owner opens Support in Business OS, reads the ticket, edits the draft and sends the answer. It goes to the email address the user gave.

## Categories

The topic the user picked in the form:

- **refund** — Refund a purchase. Always needs the owner's review. See [[SMS Code refunds policy]].
- **sms** — SMS didn't arrive. See [[SMS Code support - code did not arrive]].
- **code** — Code rejected or number blocked. See [[SMS Code support - code rejected or number already used]].
- **coins** — Coins missing after purchase. See [[SMS Code support - coins missing after purchase]].
- **account** — Account, restore or deletion. See [[SMS Code support - account and sign-in]], [[SMS Code support - new phone, reinstall and restore purchases]], [[SMS Code support - delete my account]].
- **bug** — Something isn't working. See [[SMS Code support - report a problem or suggest a feature]].
- **feature** — Suggest a feature.
- **other** — Something else.

## Tone

Plain and short. Greet by name when there is one. Answer the question first. One thing to do per step. Reply in the user's language. Sign as "SMS Code".

## Never

- Promise a refund of money, name an amount, or say Apple will approve one. Refunds of a purchase are requested from Apple.
- Promise that coins will be returned after a review, or name how many.
- Say an account was checked, a balance was changed, coins were credited or an account was deleted unless a person did it.
- Promise that a code will arrive, or that a service works in a given country.
- Promise a date for a fix, a service or a feature, or a reply time.
- Quote a price in money. Pack prices are set in the App Store and vary by region.
- Send a link outside simnetiq.xyz. Allowed pages: the home page, `/support`, `/terms-of-service`, `/privacy-policy`.
- Ask for a password, a verification code or card details.
- Help a user get into an account that a recycled number was already linked to.

## The draft is a draft

The AI draft is built only from the notes in `Support/SMS Code`. When those notes do not cover the question, the draft says what is missing and is marked for review. Fix the note, not just the reply: the next draft will be right.

## Privacy

Support correspondence is kept up to 24 months after the request is closed. The text of a ticket is sent to Anthropic to prepare the draft, and a person reviews every reply before it is sent; the Privacy Policy says so.

Related: [[SMS Code troubleshooting]], [[SMS Code support - how coins work and pack sizes]], [[SMS Code support - how to contact support]].

Part of [[SMS Code]]. See also [[SMS Code support]].

## Knowledge base (`Support/SMS Code`)

- Codes: [[SMS Code support - code did not arrive]] · [[SMS Code support - code rejected or number already used]] · [[SMS Code support - activation time, cancel and swap]] · [[SMS Code support - reuse a number or get another code]] · [[SMS Code support - services and countries]]
- Coins and purchases: [[SMS Code support - how coins work and pack sizes]] · [[SMS Code support - coins missing after purchase]] · [[SMS Code support - new phone, reinstall and restore purchases]] · [[SMS Code support - refund of a purchase]] · [[SMS Code refunds policy]]
- Account and privacy: [[SMS Code support - account and sign-in]] · [[SMS Code support - delete my account]] · [[SMS Code support - privacy of numbers and SMS]]
- Contact: [[SMS Code support - how to contact support]] · [[SMS Code support - report a problem or suggest a feature]]
- When something does not work: [[SMS Code troubleshooting]]

## Saved replies (`Support/SMS Code/Saved replies`)

- [[SMS Code reply - balance after reinstall or new phone]] · [[SMS Code reply - code rejected, review requested]] · [[SMS Code reply - delete account]]
- [[SMS Code reply - how coins work]] · [[SMS Code reply - no SMS arrived]] · [[SMS Code reply - refund is requested from Apple]]
- [[SMS Code reply - thank you for the report]] · [[SMS Code reply - we are tracing your purchase]]
