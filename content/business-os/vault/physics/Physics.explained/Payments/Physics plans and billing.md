#physics #billing

Source of truth: `lib/billing/plans.ts` and the table `billing_plans` in the physics repository, and the Terms page (Paid plans).

## Plans

| Plan id | Shown as | Web price | Physics.Ask |
|---|---|---|---|
| `free` | Free | 0 | 3 questions a month |
| `starter` | Pro | US$6 a month | A monthly allowance (750,000 cost units) |
| `pro` | Pro (legacy) | US$20 a month | A larger allowance (2,300,000 cost units). Not sold any more; existing subscribers keep it and it keeps renewing |

One paid plan is sold today: `starter`, shown to users as "Pro". The allowance is counted in AI cost, not in questions: longer and harder answers use more. It starts again at each renewal.

The App Store price is set per country in App Store Connect and shown in the app's paywall from StoreKit. Do not quote an App Store price from memory.

## Who bills

Two providers write the same row per user, `user_billing`; its `provider` column says who owns the plan.

- **Web: Revolut Merchant** (`provider = revolut`). Checkout creates an order at a server-side price. The signed webhook, or the thank-you page's poll, completes it and activates the plan. Orders are in `billing_orders`.
- **iOS: Apple, through RevenueCat** (`provider = apple`). The RevenueCat webhook maps App Store events to the row. Apple bills the user and Apple's terms apply.
- **Manual grant** (`provider = manual`). The owner grants Starter or Pro until a date from the Business OS account drawer. Never charged. Refused while the account is paying through Revolut or the App Store. When the date passes the account returns to the free plan.

## Cancelling

- Web: the user's space, Billing, Cancel subscription. The plan stays until the end of the paid period and is not charged again.
- iOS: in the Apple account settings (Settings, the user's name, Subscriptions). We cannot cancel an Apple subscription for the user.
- Deleting the account cancels a web subscription. It does not cancel an Apple subscription.

## Renewals: check before answering

`docs/deploy.md` in the physics repository says the daily renewal job (`billing-renew`) was not deployed as of 16 December 2026 and must not be scheduled before its Revolut charge is corrected. Until that changes, check an account's real state in the account drawer before telling a user when or whether a web plan renews.

## Refunds

See [[Physics refunds policy]]. Never promise or calculate a refund in a reply.

## Tools for a billing ticket

The account drawer in Business OS (click the email in the account list, or the button in the ticket's customer pane) shows the billing row, Revolut orders, usage and last activity, and has Grant a plan, Reset free questions and Delete the account.

Related: [[Physics.explained]], [[Physics Revolut checkout]], [[Physics RevenueCat]], [[Physics renewal job]], [[Physics Ask tutor and limits]], [[Physics support - free and Pro]], [[Physics support - cancel a subscription]], [[Physics support - paid but still on the free plan]].
