# Physics RevenueCat

App Store purchases of [[Physics.explained]] reach the product through RevenueCat. Plans: [[Physics plans and billing]].

- **Flow**: Pro is bought in the [[Physics iOS app]] through the App Store; RevenueCat sends the event to `billing/revenuecat`; the website maps it to the user's row in `user_billing` with `provider = apple`. → [[Physics web API]]
- **Apple bills the user** and Apple's terms apply. We cannot cancel or refund an Apple subscription: the user does it in their Apple account.
- **Prices** are set per country in App Store Connect and shown in the app from StoreKit. Never quote one from memory.
- **In the app**: the Plan screen has Restore purchases and Manage subscription.
- **Deleting an account** does not cancel an Apple subscription. → [[Physics accounts and sign-in]]
- **Setup notes**: `docs/ios/10-revenuecat-setup.md` in the physics repository.

## Not connected to Business OS
App Store revenue is not in the [[Admin panel]] yet. It needs a RevenueCat project id and API key for this project, then `physics` added to the RevenueCat project list in Business OS. → [[Physics Business OS reporting]], [[Physics open issues]]

Bought Pro but the app shows Free: [[Physics troubleshooting]].
