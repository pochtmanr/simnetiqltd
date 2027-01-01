# VisaPassage Telegram bots

Three bots behind one backend for [[VisaPassage]]. Their code is in the web repository (`src/lib/telegram/`); their state is in the private `telegram` schema. Details: `web/docs/TELEGRAM.md`.

## The bots
- **Support bot** (`@VisaPassageBot`): customer chats with an FAQ and "Talk to a person", which opens a ticket. It is also the login bot, and it relays messages inside the team's group. Works in English and Russian.
- **Admin bot** (`@VisaPassageAdminBot`): the team's group. Ticket and draft commands, and the Console Mini App with tickets, channel drafts and figures. → [[VisaPassage admin console]]
- **Community bot**: meant to post to the channel and moderate the discussion group. **Not created** (as of 12 October 2026); without it the admin bot posts to the channel and the group is not moderated. → [[VisaPassage open issues]]

## How support fits
- A ticket is a topic in the team's group. The support bot copies messages both ways.
- Since January 2027 tickets are answered in Business OS; a reply written there is delivered by the bot, at most 4000 characters. A reply written in the group topic still reaches the user: answer in one place. → [[VisaPassage support process]]
- Photos and files sent to the bot are not copied to Business OS.

## Login
"Continue with Telegram" on the website uses the support bot. → [[VisaPassage accounts and sign-in]]

## Rules
- Each update is handled once, and every webhook checks its secret header.
- The `telegram` schema is private: server code only. → [[VisaPassage Supabase]]
- Setup in Telegram is the owner's: `web/docs/OWNER-SETUP.md`. → [[VisaPassage working rules]]

Posting articles to the channel: [[VisaPassage Telegram channel pipeline]]. For support answers: [[VisaPassage support - Telegram bot]].
