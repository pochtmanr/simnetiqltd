# Physics Business OS reporting

What the [[Admin panel]] reads from [[Physics.explained]], and what it can do there. Full table: `docs/products/physics.md` in the Business OS repository.

## What is read
- **Visitors and search**: Google Analytics and Search Console, about every 3 hours. → [[Physics analytics and consent]]
- **Accounts**: counts, sign-ups per day, providers, plans and the account list, about once an hour. → [[Physics accounts and sign-in]]
- **Usage**: tutor messages and AI cost, diagnoses, practice attempts, saves, for the last 90 days. → [[Physics Ask tutor and limits]], [[Physics Train problems]]
- **Requests**: content gaps (broken links, coming-soon topics, missing Hebrew) with their demand, and the inbox of contact messages and sign-ups. → [[Physics curriculum and branches]]
- **Support tickets**: every 5 minutes. → [[Physics support process]]
- **Web sales and refunds**: the signed finance export, once the owner presses Connect on Sources. → [[Physics Revolut checkout]]
- **Not read**: App Store revenue, processor fees, tax. They are sent as unknown, never as zero. → [[Physics RevenueCat]]

## What the owner can do from the account drawer
Grant a plan until a date, reset free questions, delete the account. Each asks for Telegram confirmation and is logged on both sides. → [[Physics plans and billing]]

## Also from the admin
- The blog editor. → [[Physics blog]]
- The project page's "Priorities and plan" brief and its Tasks; keep the brief current when plans change.

## Where it shows
Dashboard, the Physics.explained project page (Accounts, Usage, Requests, Resources), Support, [[Money]] pages. See [[Projects]] and [[Business OS]].

Routes on the product side: [[Physics web API]]. How each call is signed: [[Physics security]].
