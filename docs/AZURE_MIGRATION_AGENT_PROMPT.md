# Prompt for the next conversation: simnetiq.com on Azure, follow-ups

Paste everything below the line into a new Claude Code session opened in
`/Volumes/RomanSSD/simnetiqcom`.

---

simnetiq.com was moved from Vercel + Supabase cloud to two Azure VMs on 2026-11-22 and is live
there. Your job is the remaining follow-ups, not the migration.

Read first: `docs/AZURE_MIGRATION_STEPS.md` (the "Still open" list and the keys table), the
project memory note `azure-migration-2026-11.md`, and the files in
`/Volumes/RomanSSD/Developer/doppler/doppler-infra/azure/simnetiq/`.

Facts to verify before relying on them:
- App: pm2 `simnetiq` on `127.0.0.1:3300` in `/opt/src/simnetiq` on `core-apps`, branch `main`,
  env in `.env.production`. Deploy = build in a copy (`/opt/src/simnetiq-next`), then
  `/opt/src/swap/swap-simnetiq.sh next`. `NEXT_PUBLIC_*` changes need a rebuild.
- Database: Supabase stack `simnetiq-*` in `/opt/supabase-simnetiq/stack` on `core-db`, public at
  `https://db.simnetiq.com` (Storage open; database API and Auth only from core-apps).
- Timers: `simnetiq-cron-{sync,operations,providers}` on core-apps; `simnetiq-backup` and
  `simnetiq-uptime` on core-db.
- Local secrets for this setup: `/Volumes/RomanSSD/Doppler/secrets/simnetiq/`.
- Reach the VMs with `az vm run-command invoke -g doppler-core -n <core-apps|core-db>
  --command-id RunShellScript --scripts @file`. SSH is usually blocked. One call per VM at a time;
  other sessions use the same VMs (physics-web is on port 3200).

Tasks, when Roman supplies what each needs:
1. Revolut: when he gives `REVOLUT_CLIENT_ID`, add it with `REVOLUT_PRIVATE_KEY` (contents of
   `revolut.key` at the repo root) and `REVOLUT_REDIRECT_URI=https://simnetiq.com/api/business-os/providers/revolut/callback`
   to `.env.production`, restart the app, and have him connect the bank in the admin; then check
   the providers tick reports rows.
2. Source connections: when he adds one in the admin, set the env var its `secret_reference`
   names and confirm `business_os.sync_runs` gets rows.
3. A cookie-consent banner for Google Tag Manager, if he wants one.
4. After he confirms the retirement of the old projects: nothing on the VMs depends on them; just
   update the docs that mention them as history.

Rules: ask before deleting anything on a VM, before any DNS change, and before pushing to GitHub.
Run `nginx -t` before reloading nginx and `caddy validate` before reloading Caddy: both serve
Doppler's live sites too. Never print secret values. The GitHub repo is public: keep server
addresses and secrets out of committed files. No web artifacts; report in the terminal.
