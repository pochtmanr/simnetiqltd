#visapassage #support-kb

Steps to give a user, and what to ask for when they do not help.

## Sign-in does not complete

1. Use the method the account was created with: email and password, Google, Apple or Telegram.
2. Forgotten password: "Forgot password?" on the sign-in page, then the link in the email. An expired link: request a new one.
3. Allow cookies for visapassage.com, try a private window, try another browser.
4. Ask for: the email address of the account (or the Telegram username), the method, website or app, and what the screen shows.

## Telegram will not connect

- "Already connected to another VisaPassage account": that Telegram account belongs to another VisaPassage account. Flag for the owner.
- "This Telegram request expired": start again from Settings, Security, Connect Telegram.
- "We couldn't verify the Telegram sign-in": try again.

## A tracker or checklist is wrong

1. "Your session has expired": sign in again.
2. "We couldn't find that": refresh the page and try again.
3. "Couldn't save your changes": try again; if it repeats, it is a bug report.
4. A checklist that looks incomplete or wrong for the route is a data report: ask for the route (passport, destination, visa) and what is missing, and the official page if they have it.
5. Ask for: the name of the tracker or the route, what was done before it failed, and a screenshot.

## Rule-change emails do not arrive

1. The alert starts only after the confirmation link in the first email is opened.
2. Check the spam folder.
3. An email is sent only when a rule on that route changes.
4. Ask for: the email address used and the route.

## The API returns an error

- `unauthorized`: the key is missing, wrong or revoked. A lost key cannot be recovered: revoke it and create a new one in the developer console.
- `rate_limited`: wait for the seconds in the Retry-After header.
- `quota_exceeded`: the period's units are used up. The X-Units-Reset header gives the time the quota resets.
- `unsupported_scope`: the destination is outside the published coverage.
- Ask for: the endpoint, the error code, the time of the call. Never ask for the full API key.

## A page or a map does not load

1. Reload the page, try another browser.
2. Ask for the address of the page, what was done before it failed, the browser and the device.

In every case: do not say that something was checked or fixed on the account unless a person did it.
