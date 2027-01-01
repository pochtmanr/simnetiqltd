# Physics open issues

Conflicts between docs and code, pending work and risks, found while mapping [[Physics.explained]] on 2027-01-01.

## Docs that disagree
- **Where the database is**: the physics repository and its settings say a hosted Supabase project; the Resources card in the [[Admin panel]] says self-hosted on `core-db`. The repository is right today. → [[Physics Supabase]]
- **Sign-in on the website**: the Business OS product page says Google only; the product notes say Google or Apple. Apple on the web waits for its secret. → [[Physics accounts and sign-in]]
- **Languages**: `messages/ru/` is left over from an earlier Russian locale and is not loaded. → [[Physics website]]

## Pending work
- The daily renewal job is not deployed, and must not be scheduled before its Revolut charge is corrected. → [[Physics renewal job]]
- App Store revenue does not reach Business OS: RevenueCat is not connected for this project. → [[Physics RevenueCat]]
- The signed finance export works, but the owner still has to press Connect on Sources. → [[Physics Business OS reporting]]
- Blog comments, likes and views are built locally and switched off, waiting for review. → [[Physics blog]]
- Quantum and modern physics are still being written. → [[Physics curriculum and branches]]

## Risks
- The live database does not track migration files past `0010`; two security migrations were found unapplied in the December 2026 audit. → [[Physics security]]
- The Apple sign-in secret for the website lasts six months at most; when it lapses, Apple sign-in on the web stops. → [[Physics accounts and sign-in]]
- Published text reaches the website only after a rebuild and deploy, and a build fails when the database still holds a page that uses a removed figure. → [[Physics deploy and servers]]
- Each build is about 2 GB; old builds have filled the server's disk before. → [[Physics deploy and servers]]
- The connector's address must never change. → [[Physics connector for Claude and ChatGPT]]
