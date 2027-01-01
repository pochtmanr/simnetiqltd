# Physics renewal job

`billing-renew` is the daily job of [[Physics.explained]]'s billing. **It is not deployed and has no schedule** (as of 16 December 2026). Details: `docs/deploy.md` in the physics repository.

## What it is meant to do
- Move expired cancelled plans and plans granted from Business OS back to free.
- Reset the free plan's monthly questions. → [[Physics Ask tutor and limits]]
- Mark unrenewed plans past due.
- Charge web renewals with the saved card. → [[Physics Revolut checkout]]

## Why it waits
**Do not schedule it before the Revolut charge is corrected.** The charge as written sends a payment method that Revolut's API does not define (finding P2 in the December 2026 audit). → [[Physics security]]

## What a deploy needs, in order
1. The web app first: the build must be able to match a renewal to its payment. → [[Physics deploy and servers]]
2. The function's secrets on the Supabase project. → [[Physics Supabase]]
3. Deploy the function.
4. A caller once a day at 03:00 UTC.
5. Check the first run: every charged renewal has a real Revolut order id.

Running it twice on one day is safe.

## Until then
- A plan granted by the owner still ends on its date: the account's next question moves it back to free.
- Check an account's real state in the account drawer before telling a user when or whether a web plan renews. → [[Physics plans and billing]], [[Physics open issues]]
