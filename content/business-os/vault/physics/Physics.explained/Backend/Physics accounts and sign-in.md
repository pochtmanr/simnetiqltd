#physics #accounts

Accounts are Supabase Auth users of the physics project.

## Sign-in methods

- Website: Google or Apple.
- iOS app: Apple, Google, and sign-in by email.

The website's Apple sign-in depends on a secret that Apple limits to six months (`docs/security.md` in the physics repository). When it expires, Apple sign-in on the website stops until a new one is pasted in Supabase; the app is not affected. If several users report that Apple sign-in fails on the website at once, check this first.

**Not settled:** whether signing in with Google and with Apple under the same email reaches the same account, and whether a user can change provider. Do not tell a user either way. Ask for the account's email and check the account list.

## What an account holds

Profile (name, picture, cover), the optional "About you" answers, Physics.Ask chats, practice progress, saved items, playground ratings and the billing row.

## Deleting an account

The user does it: their space, Account, Delete account (in the app: Profile, Account, Delete account). It erases the profile, chats, practice progress, saved items and playground ratings at once, and cancels a web subscription. Sales records are kept as long as tax law requires. An Apple subscription is not cancelled by it.

The owner can also delete an account from the Business OS account drawer, after typing the email back and confirming in Telegram.

Support requests are not erased with the account: the ticket keeps the email and the message for 24 months (Privacy Policy), with the link to the account removed.

## Finding an account for a ticket

A ticket sent while signed in carries the account and its plan. Otherwise match by email in the project page's account list. The User ID is shown in the app under Profile, Account, Support, with a Copy button.

Related: [[Physics.explained]], [[Physics Supabase]], [[Physics security]], [[Physics plans and billing]], [[Physics support - cannot sign in]], [[Physics support - delete my account]].
