# VisaPassage languages

The languages of [[VisaPassage]]. Details: `web/docs/I18N.md`.

- **Website**: English (default, no prefix), Russian (`/ru`, since July 2026) and Simplified Chinese (`/zh`, a pilot since 15 October 2026). → [[VisaPassage website]]
- **Chinese pilot**: for many destinations the page frame is in Chinese and the visa text is in English.
- **Prepared, not published**: Ukrainian, Turkish and Spanish are registered but have no pages.
- **App**: English and Russian. → [[VisaPassage iOS app]]
- **Telegram bot**: English and Russian. → [[VisaPassage Telegram bots]]
- **API and RSS**: English only. → [[VisaPassage developer API]]
- **Signed-in areas** keep the language in the account's settings, not in the address. → [[VisaPassage accounts and sign-in]]

## How text is translated
- Interface text lives in message files per language; a missing Russian or Chinese string falls back to English.
- Database text (visa products, guides) carries its translations in a `translations` field. → [[VisaPassage legacy catalog]]
- **Every translation is written by hand.** No translation APIs, no scripts. → [[VisaPassage working rules]]
- Translating the catalog into a new language: `web/docs/I18N-CATALOG-RUNBOOK.md`.

The web README still lists only English and Russian. → [[VisaPassage open issues]]

For support answers: [[VisaPassage support - languages]].
