# simnetiq.com → Azure: steps to do

State on 2026-11-22, 15:10 UTC: **cut over.** simnetiq.com is served from Azure (DNS switched, final strict restore OK, timers on).
Still open: your own login + file test on the live site, and the Step 10 follow-ups.
Full plan: `~/.claude/plans/okay-so-we-with-mellow-allen-of-96dddad1-d9e4-44aa-a0fb-366c2088c838.md`
Infra files: `/Volumes/RomanSSD/Developer/doppler/doppler-infra/azure/simnetiq/`

Legend: **You** = Roman does it. **Claude** = ask Claude to do it.

---

## Already done

- [x] Plan and checklist written
- [x] Capacity checked on both VMs (enough room)
- [x] Vercel production env exported to `/Volumes/RomanSSD/Doppler/backups/vercel-env/simnetiq-2026-11-22/`
- [x] Empty Supabase stack running on core-db (`/opt/supabase-simnetiq/stack`, gateway `127.0.0.1:8200`)
- [x] Restore script, Caddy block, nginx site, cron timers, swap script written (not installed yet)
- [x] Repo branch `azure-migration`: GA4 instead of Vercel Analytics, `.gitignore`, redirect, `.env.example` (not committed)

---

## Step 1 — You: give database access

The Business OS database is Supabase project `kdkykquglochxlpflwnr`.

- [x] Open that project → SQL editor → run (pick your own password):
  ```sql
  create role simnetiq_backup login bypassrls password 'PUT-A-PASSWORD-HERE';
  grant pg_read_all_data to simnetiq_backup;
  ```
- [x] Open **Connect → Session pooler** and copy the host (looks like `aws-1-eu-west-1.pooler.supabase.com`)
- [x] Give Claude the host and the password

## Step 2 — You: Cloudflare

- [x] Add DNS record: type `A`, name `db`, value `74.248.24.16`, proxy **DNS only** (grey cloud)
- [ ] Create an API token: My Profile → API Tokens → Create Token → template **Edit zone DNS** → zone `simnetiq.com` only
- [ ] Give Claude a token that can **edit** DNS records (the one given on 11-22 reads the zone but record creation failed with an authentication error)

## Step 3 — You: Google Analytics

- [ ] Create (or open) the GA4 property for simnetiq.com and copy the measurement ID (`G-XXXXXXXXXX`)
- [x] Container `GTM-K4LGQ7QJ` is built into the app (Google Tag Manager instead of a bare GA4 ID)
- [ ] Decide whether you want a cookie-consent banner before GA4 goes live (the site has none)

## Step 4 — You: choose how the code reaches the VM

Pick one and tell Claude:

- [x] **A.** Claude commits and pushes branch `azure-migration`; the VM pulls it from GitHub
- [ ] **B.** Claude updates the `ssh-roman` firewall rule to your current IP and copies the files over SSH

## Step 5 — You: small answers

- [ ] Does production use Cal.com settings different from the defaults in code? (`NEXT_PUBLIC_CAL_LINK`, `NEXT_PUBLIC_CAL_ORIGIN`, `NEXT_PUBLIC_CAL_EMBED_JS_URL` came back empty from Vercel)
- [ ] OK to delete about 25 GB of old Doppler rollback builds in `/opt/src` on core-apps? (yes / no)

---

## Step 6 — Claude: database rehearsal (needs steps 1 and 2)

- [x] Put the cloud connection string and cloud secret key on core-db (`/opt/supabase-simnetiq/backups/`, chmod 600)
- [x] Run `simnetiq-restore.sh` (rehearsal) — every table count, function count, auth user and file must match
- [x] Copy `marketing_contacts` (1 row) and `outreach_prospects` (86 rows) from Doppler's database into the simnetiq stack
- [x] Add the `db.simnetiq.com` block to Caddy on core-db; check the certificate is issued
- [x] Check `/rest` and `/auth` are refused from outside core-apps, and a signed storage URL works from a browser
- [x] Copy the dump and the files to the SSD

## Step 7 — Claude: app on core-apps (needs steps 3 and 4)

- [x] Put the code in `/opt/src/simnetiq`
- [x] Write `.env.production` (chmod 600): new database URL and keys, SMTP, n8n webhooks, Telegram, GA4 ID, fresh `BUSINESS_OS_JOB_SECRET` and `BUSINESS_OS_TOKEN_KEY`
- [x] `npm ci && npm run build`, start under pm2 as `simnetiq` on port 3300 (3200 was taken by physics-web), `pm2 save`
- [x] Install nginx site, proxy snippet, rate-limit zone; issue the certificate for `simnetiq.com` + `www` with the Cloudflare token
- [x] Install the cron script and the 3 timers — **leave them disabled**
- [x] Install `swap-simnetiq.sh`

## Step 8 — You + Claude: test before switching

Claude tests by hostname without touching DNS. You test in a browser with a hosts-file line
`74.248.39.180 simnetiq.com` (remove it afterwards).

- [x] Public pages load in all three languages; images load
- [x] Contact form sends; subscribe + confirm link works
- [x] `/login` with password + authenticator code
- [x] Telegram sign-in (`/tg`)
- [x] Upload a file in Files, then download it
- [x] Save a note (proves writes work)
- [x] Claude runs each of the 3 tick jobs once by hand

---

## Step 9 — Cutover (about 10 minutes, pick a quiet time)

Day before:
- [x] **You:** Cloudflare — set TTL of `simnetiq.com` and `www` records to 5 minutes

In the window, in this order:
1. [ ] **You:** Vercel → project `simnetiq.store` → Settings → Cron Jobs → disable all
2. [ ] **Claude:** maintenance page on
3. [ ] **Claude:** `simnetiq-restore.sh --strict` (fresh copy of the data; stops if anything differs)
4. [ ] **You:** Cloudflare — `simnetiq.com` A record → `74.248.39.180`; `www` → A record `74.248.39.180`; delete the Vercel CNAME; both **DNS only**. One record per name.
5. [ ] **Claude:** maintenance off, enable the 3 timers
6. [ ] **You:** log in again (old sessions stop working), check login, Telegram sign-in, a file, a note
7. [ ] **Claude:** confirm `curl -sI https://simnetiq.com` no longer says `server: Vercel` and the timers are firing

If something is wrong: point the two DNS records back at Vercel and re-enable its crons. The cloud
database is untouched.

---

## Step 10 — After cutover

Done on 2026-11-22:
- [x] Nightly backup at 02:30 UTC (14 days on core-db, 90 days in Azure Storage account `dopplercorebackups`, container `simnetiq`); one restore tested
- [x] Uptime check every 5 minutes from core-db; failures of it, of the backup and of the tick timers alert on Telegram
- [x] Docs updated, `vercel.json` deleted, branch merged into `main` and pushed; the VM runs `main`
- [x] `doppler-infra/azure/simnetiq/` committed locally (not pushed)

Still open:
- [ ] **You:** BotFather — if the bot's menu button points at `simnetiq.store`, change it to `https://simnetiq.com/tg`
- [ ] **You:** Revolut — give Claude the client ID (see "Keys" below), then connect the bank in the admin
- [ ] **You:** GTM — add a GA4 tag inside container `GTM-K4LGQ7QJ` if you want the events in GA4
- [ ] **You:** push `doppler-infra` when the other sessions working in it are done
- [ ] **You, after 1–2 weeks:** in the cloud project's SQL editor run `drop role simnetiq_backup;`, then pause the old Supabase project and delete the Vercel project (it still stores live secrets)
- [ ] **You:** rotate the Cloudflare token and the `simnetiq_backup` password — both were pasted into a chat

## Keys Claude still needs (only for features not yet switched on)

| Key | For | Where to get it |
|---|---|---|
| `REVOLUT_CLIENT_ID` | bank sync | Revolut Business → Settings → APIs → Business API. Redirect URI there must be `https://simnetiq.com/api/business-os/providers/revolut/callback`. The private key is already in `revolut.key` at the repo root. |
| Source export secrets (e.g. `BUSINESS_OS_SOURCE_DOPPLER_PRODUCTION`) | pulling Doppler / SMS Code figures | only when you add a source connection in the admin; the value is the secret that project's export API was given |
| `NEXT_PUBLIC_CAL_LINK`, `NEXT_PUBLIC_CAL_ORIGIN`, `NEXT_PUBLIC_CAL_EMBED_JS_URL` | booking widget | only if production used values other than the defaults in code |
