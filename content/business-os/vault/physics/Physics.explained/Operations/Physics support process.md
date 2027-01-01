#physics #support

## The flow

1. A user writes from the website's `/support` page or from the app (Profile, Account, Contact support). The message is stored in the physics database with a number shown as `PX-000123`.
2. Business OS reads new tickets every few minutes, stores them, prepares a summary and a draft with the AI model from the notes in `Support/Physics`, and sends the owner a Telegram alert.
3. The owner opens Support in Business OS, reads the ticket, edits the draft and presses Send. The answer goes by email with the ticket number in the subject.
4. The user's later answers arrive in the support mailbox, not in the ticket. Add them to the ticket as a note if they matter.

## Statuses

New (not opened yet), Open (being handled), Answered (a reply was sent), Closed, Spam.

## Tone

Plain and short. Greet by name when there is one. Answer the question first. One thing to do per step. Reply in the user's language. Sign as "Physics.explained".

## Never

- Promise or calculate a refund. See [[Physics refunds policy]].
- Say an account was checked or an action was done unless a person did it.
- Promise a date for a fix, a topic or a feature.
- Quote an App Store price.
- Send a link outside physics.it.com, except Apple's own pages for subscriptions and refunds.
- Ask for a password or card details.

## The draft is a draft

The AI draft is built only from the notes in `Support/Physics`. When those notes do not cover the question, the draft says what is missing and is marked for review. Fix the note, not just the reply: the next draft will be right.

## Privacy

Tickets are kept for 24 months. The text of a ticket is sent to Anthropic to prepare the summary and draft, and a person reviews every reply; the Privacy Policy says so.

Related: [[Physics plans and billing]], [[Physics accounts and sign-in]], [[Physics troubleshooting]].

Part of [[Physics.explained]]. How tickets reach the admin: [[Physics Business OS reporting]].

## Knowledge base (`Support/Physics`)

- Billing: [[Physics support - free and Pro]] · [[Physics support - cancel a subscription]] · [[Physics support - paid but still on the free plan]] · [[Physics support - purchase not showing in the app]] · [[Physics refunds policy]]
- Account: [[Physics support - cannot sign in]] · [[Physics support - delete my account]]
- Product: [[Physics support - Ask question limits]] · [[Physics support - connector]] · [[Physics support - languages]]
- Content: [[Physics support - report a mistake]] · [[Physics support - request a topic]]
- When something does not work: [[Physics troubleshooting]]

## Saved replies (`Support/Physics/Saved replies`)

- [[Physics reply - delete account]] · [[Physics reply - how to cancel]] · [[Physics reply - refund request received]]
- [[Physics reply - restore a purchase on iOS]] · [[Physics reply - sign-in help]]
- [[Physics reply - thank you for the correction]] · [[Physics reply - we are checking your payment]]
