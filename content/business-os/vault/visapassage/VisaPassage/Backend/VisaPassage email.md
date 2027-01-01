# VisaPassage email

Transactional email of [[VisaPassage]]. Details: `web/docs/EMAIL.md`.

- **How it is sent**: the website posts the message to a webhook on the self-hosted [[n8n]], which sends it through an SMTP mailbox. No email service and no extra library.
- **What is sent**: status, money and action-needed mails only, one button per mail. Change alerts use double opt-in. → [[VisaPassage website]]
- **Never blocks**: sending never throws. A dead webhook or a missing setting logs an error and the user's action still completes.
- **No duplicates**: each send first claims a row in `email_log`, so a retry does not send twice. → [[VisaPassage Supabase]]
- **Without settings** every send is skipped with a warning; local work sends nothing.
- **Recipients** are accounts and people who opted in. → [[VisaPassage accounts and sign-in]]

## Support answers are separate
Replies to support tickets are sent by Business OS, not by this path. → [[VisaPassage support process]]

For a user who did not get a mail: [[VisaPassage troubleshooting]]. Alerts: [[VisaPassage support - rule-change alerts]].
