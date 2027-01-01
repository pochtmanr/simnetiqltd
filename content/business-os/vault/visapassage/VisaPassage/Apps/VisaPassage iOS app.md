# VisaPassage iOS app

A free native iPhone app for [[VisaPassage]]. SwiftUI, iOS 17 and later, bundle id `com.visapassage.app`. Repo `ios/` in `/Volumes/RomanSSD/VisaApplication`.

- **What it covers**: visa requirements by passport, routes and checklists, the passport ranking, and the tracker. → [[VisaPassage tracker]]
- **Free**: no subscriptions, paywall or in-app purchases in version 1. → [[VisaPassage plans and payments]]
- **Guest-first**: every catalog screen works without an account; only "My visas" asks to sign in.
- **Tabs**: Home, Explore, My visas, Settings, the same as the website's phone layout.
- **Sign-in**: Apple, Google and email (password or a link). → [[VisaPassage accounts and sign-in]]
- **Languages**: English and Russian, written by hand. → [[VisaPassage languages]]
- **Data**: it reads the same database as the website, under the same access rules, and keeps a 24-hour cache so it opens at once and works offline. → [[VisaPassage Supabase]]
- **Building**: the Xcode project is not committed; it is generated from `project.yml` with XcodeGen.

## Watch
- A schema change made for the website can break the app.
- Whether the app is frozen or active is recorded both ways. → [[VisaPassage open issues]]
- Never promise a user a date for the app. → [[VisaPassage support process]]

Plan and screens: `web/docs/product/IOS-APP.md`.
