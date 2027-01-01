# VisaPassage accounts and sign-in

Accounts of [[VisaPassage]] are Supabase Auth users. → [[VisaPassage Supabase]]

## Sign-in methods
- **Website**: email with a password, Google, Apple, and Telegram where the page shows "Continue with Telegram".
- **App**: Apple, Google and email (password or a link). → [[VisaPassage iOS app]]
- **Telegram login** goes through the support bot. → [[VisaPassage Telegram bots]]

## What needs an account
- The tracker ("My visas"). → [[VisaPassage tracker]]
- API keys, made in the developer console. → [[VisaPassage developer API]]
- Everything else on the site is open without one.

## What a user can do
- Settings, Security shows the connected sign-in methods and has "Sign out everywhere".
- The account's language is set in Settings, Preferences. → [[VisaPassage languages]]
- The email address cannot be changed in Settings: the sign-in provider manages it.

## Owner tasks
- The Sign in with Apple secret has to be renewed every 180 days (`web/docs/apple-oauth-setup.md`). → [[VisaPassage open issues]]
- Google sign-in setup: `web/docs/google-oauth-setup.md`.

## Not settled
Whether a different method with the same email reaches the same account, and whether two accounts can be merged. Do not tell a user either way.

An account made only with Telegram has no real email, so its form tickets cannot be answered by mail. → [[VisaPassage support process]]

For support answers: [[VisaPassage support - cannot sign in]], [[VisaPassage support - Telegram sign-in]], [[VisaPassage support - delete my account and my data]].
