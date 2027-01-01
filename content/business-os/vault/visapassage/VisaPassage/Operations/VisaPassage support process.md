#visapassage #support

## The flow

1. A user writes in one of three places:
   - the contact form at https://visapassage.com/contact;
   - the Support panel in the app (Settings, Support), which sends the same kind of message with the account attached;
   - the Telegram bot @VisaPassageBot, after "Talk to a person".
2. Business OS reads new tickets from VisaPassage, stores and numbers them, and prepares a summary and a draft with the AI model from the notes in `Support/VisaPassage`.
3. The owner opens Support in Business OS, reads the ticket, edits the draft and presses Send.
   - Contact form and in-app tickets are answered **by email**, sent by Business OS.
   - Telegram tickets are answered **through the bot**: the text goes to the customer in their chat with @VisaPassageBot and is mirrored into the ticket's topic in the team's Telegram group.
4. Later Telegram messages from the customer join the ticket. A message in a closed Telegram conversation opens it again.
5. Replies are not sent from VisaPassage's own admin any more: its inbox and Console show "Support moved to Business OS" and stay readable.

## Categories

From the contact form topic: `general`, `bug`, `feature`, `account`, `payments`, `refund`, `data` (wrong or outdated visa data), `tracker`, `api`, `partnership`, `privacy`, `security`, `careers`, `other`. Every Telegram ticket has the category `telegram`: read the message to see what it is about.

The in-app Support panel offers only: account, tracker, bug, API, data, privacy, general, other.

## Who the customer is

- A ticket sent from inside the app carries a verified account.
- On a contact-form ticket the email address is typed by the sender. If it matches an account, that is a hint, not proof: anyone can type any address. Do not take account actions or reveal account facts on that basis.
- A Telegram ticket carries an account only when that Telegram is connected to one. An account created with Telegram has no email address.
- Photos and files sent in Telegram are not copied to Business OS: the ticket shows `[photo]` or the caption, and the file is visible in the ticket's topic in the team's Telegram group.

## Tone

Calm, exact and short. Answer the question first. One thing to do per step. Reply in the user's language.

- Email: a greeting, short paragraphs, and the sign-off line "VisaPassage".
- Telegram: a few short lines, no greeting formula needed, no sign-off.

## Never

- Promise or predict a visa outcome, an approval, boarding or entry. Official decisions prevail.
- Give legal or immigration advice, or interpret the rules for a personal case. See [[VisaPassage support - what VisaPassage is and is not]].
- Offer to submit an application, review documents or bring in a consultant.
- Promise or calculate a refund. See [[VisaPassage refunds policy]].
- Say an account was checked, changed or deleted, or that a payment was found, unless a person did it.
- Promise a reply time, or a date for a fix, a correction, a feature, a language, the iOS app or a paid plan.
- Quote a price for a plan that is not on sale, or a government fee from memory.
- Send a link outside visapassage.com. Allowed: https://visapassage.com/ , https://visapassage.com/contact , https://visapassage.com/terms , https://visapassage.com/privacy .
- Ask for a password, card details, a full API key, or a passport scan or other ID document.

## Always flag for the owner

Refund and payment tickets, security reports, privacy requests that need a person (deleting an account the user cannot open), partnerships, careers, Enterprise API requests, and anything the notes do not cover.

## The draft is a draft

The AI draft is built only from the notes in `Support/VisaPassage`. When those notes do not cover the question, the draft says what is missing and is marked for review. Fix the note, not just the reply: the next draft will be right.

## Privacy

The Privacy Policy says that support messages are processed in the company's internal support system, that their text is sent to Anthropic to prepare a draft answer, and that a person reviews it before it is sent. It also says Telegram messages are passed to a private Telegram group used by the team.

Related: [[VisaPassage troubleshooting]], [[VisaPassage support - payments and billing]], [[VisaPassage support - Telegram bot]].

Part of [[VisaPassage]]. How tickets reach the admin: [[VisaPassage Business OS reporting]]. The bot side: [[VisaPassage Telegram bots]].

## Knowledge base (`Support/VisaPassage`)

- The product: [[VisaPassage support - what VisaPassage is and is not]] · [[VisaPassage support - wrong or outdated visa data]] · [[VisaPassage support - rule-change alerts]] · [[VisaPassage support - languages]]
- Account: [[VisaPassage support - cannot sign in]] · [[VisaPassage support - Telegram sign-in]] · [[VisaPassage support - delete my account and my data]]
- Tracker and API: [[VisaPassage support - tracker and documents]] · [[VisaPassage support - API and developers]]
- Money: [[VisaPassage support - payments and billing]] · [[VisaPassage refunds policy]]
- Telegram: [[VisaPassage support - Telegram bot]]
- For the owner: [[VisaPassage support - security report]] · [[VisaPassage support - partnerships]] · [[VisaPassage support - careers]]
- When something does not work: [[VisaPassage troubleshooting]]

## Saved replies (`Support/VisaPassage/Saved replies`)

- [[VisaPassage reply - we received your message]] · [[VisaPassage reply - sign-in help]] · [[VisaPassage reply - delete account]]
- [[VisaPassage reply - paid plans are not open yet]] · [[VisaPassage reply - refund request received]]
- [[VisaPassage reply - thank you for the correction]] · [[VisaPassage reply - we cannot advise on your case]] · [[VisaPassage reply - security report received]]
