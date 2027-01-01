# Physics Revolut checkout

Web payments for [[Physics.explained]] go through Revolut Merchant. Plans and prices: [[Physics plans and billing]].

- **Checkout**: `billing/checkout` creates an order at a price set on the server, never one sent by the browser. → [[Physics web API]]
- **Completion**: the signed webhook (`billing/webhook`) or the thank-you page's poll completes the order and turns the plan on. Either one is enough.
- **Records**: orders are in `billing_orders`; the user's row in `user_billing` gets `provider = revolut`. A trigger copies each order into the append-only ledger `bos_finance_records`, which Business OS reads. → [[Physics Supabase]], [[Physics Business OS reporting]]
- **Cancelling**: the user's space, Billing, Cancel subscription. The plan stays until the end of the paid period.
- **Receipts**: sent by email through an n8n webhook.
- **Renewals** are meant to be charged with the saved card by the [[Physics renewal job]], which is not running. Check an account's real state before telling a user whether a plan renews.
- **Refunds**: never promised or calculated in a reply. → [[Physics refunds policy]]
- **The app** shows no web prices and no links to web payment; it sells through the App Store. → [[Physics RevenueCat]]

Signature check: [[Physics security]]. A payment that did not turn the plan on: [[Physics troubleshooting]].
