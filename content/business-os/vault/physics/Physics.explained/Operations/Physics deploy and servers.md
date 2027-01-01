#physics #servers

- The website runs on the Azure VM `core-apps` (resource group `doppler-core`): `next start` under pm2 as `physics-web`, port 3200, behind nginx.
- The database, sign-in and image storage are a hosted Supabase project. It is not part of a deploy.
- Deploys are manual: push to GitHub `main`, build the commit on the VM in a `-next` directory, then swap. Rollback is one command. Steps and traps: `docs/deploy.md` in the physics repository.
- A deploy is needed for any code change, any published content, and any change of a `NEXT_PUBLIC_*` value.
- Database migrations are applied by hand and are not tracked by the hosted project past `0010`; after applying one, confirm the objects exist.
- Keep only the live build and one rollback build on the VM; each build is about 2 GB.

## For support

- "The site is down": check `physics-web` in pm2 and Servers in Business OS before answering.
- "I do not see the fix": text fixes reach the website only after a deploy.
- Support tickets are read from physics by Business OS every few minutes; see [[Physics support process]].

Related: [[Physics.explained]], [[Physics website]], [[Physics Supabase]], [[Physics renewal job]], [[Physics security]], [[Physics open issues]].
