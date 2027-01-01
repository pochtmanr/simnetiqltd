# VisaPassage Telegram channel pipeline

How a blog article of [[VisaPassage]] becomes a Telegram channel post.

1. A post is published on the blog. → [[VisaPassage blog]]
2. A scheduled job queues it for the channel. → [[VisaPassage deploy and servers]]
3. A draft is written for Telegram in the same language.
4. The draft appears as a card in the "Content" topic of the team's group, and in the Console Mini App.
5. An admin taps Publish: a Telegraph copy is made and the post goes to the channel.

- **One channel per language**: English and Russian each have their own; a language with no channel set is never posted. → [[VisaPassage languages]]
- **Who posts**: the community bot, or the admin bot while the community bot does not exist. → [[VisaPassage Telegram bots]]
- **State** (as of 12 October 2026): only a test channel was connected. → [[VisaPassage open issues]]
- **Discussion group**: join captcha, link and forward rules, flood mute and admin commands are designed for the community bot.

Growth plan for the channel: `web/prompts/TELEGRAM/ROADMAP.md`.
