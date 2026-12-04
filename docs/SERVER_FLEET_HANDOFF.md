# Server fleet: health check, standard node install, shared Servers dashboard (Business OS + Doppler admin)

> Handoff for a new session. After approval, this file is copied to `/Volumes/RomanSSD/simnetiqcom/docs/SERVER_FLEET_HANDOFF.md` (left uncommitted).
> Research done 2026-12-04: a read-only live check of all 14 Azure VMs plus code reading of simnetiq Business OS and the Doppler repos. Nothing was changed.

## Context

Roman runs about 14 Azure VMs and 3 non-Azure VPN boxes for Doppler VPN, simnetiq/Business OS infrastructure, and client machines (Formi, Monti, Felix). Monitoring is split today:
- **Business OS Servers tab** (simnetiq): Azure metrics, a TCP probe, incidents and Telegram alerts. Roman likes it.
- **Doppler admin "VPN servers" page:** polls a stats agent on each node, port 9101.

Nodes are built by hand from a runbook. There is no install script.

**Goal:** a professional, standardised, audit-ready setup:
1. Fix what the health check found.
2. One versioned install script, kept in GitHub. Run it on a new server and it installs the monitoring agent, plus the VPN role on VPN nodes, then enrolls the server so that **both** dashboards show it.
3. **Doppler admin gets a 1:1 copy of the Business OS Servers tab**, built from shared code so there is one thing to maintain. Small per-app adjustments are allowed.

**Decisions Roman made (2026-12-04):**
- **No Israeli VPN location.** Do not put VPN on formi-db, BAFC or a new Israeli VM.
- **Client and infra machines get the monitoring agent only.** The VPN role goes on dedicated VPN nodes only.
- Business OS Servers UI is the reference; Doppler admin reuses it.
- Every change to a live server, database or NSG needs Roman's go-ahead first. This is the standing rule in both projects.

---

## 1. Live health check results (2026-12-04, read-only)

| VM | RG / region | Size | CPU avg/max 24h | Peak RAM | Notes |
|---|---|---|---|---|---|
| vpn-us | DOPPLER-VPN-US / centralus | B2pts_v2 1 GB ARM | 0.7/2.7% | **83%** | no swap |
| vpn-se | DOPPLER-VPN-SE / swedencentral | B2ts_v2 1 GB | 1.1/16% | **88%** | no swap |
| vpn-hk | DOPPLER-VPN-HK / eastasia | B2ts_v2 | 1.1/3% | **85%** | |
| vpn-de (Poland 2) | DOPPLER-VPN-DE / polandcentral | B2ts_v2 | 4.1/16% | **83%** | **89 GB/day**, the busiest node. Also serves gbapay on 80/443 and 18080 |
| vpn-ae | DOPPLER-VPN-AE / uaenorth | B2ts_v2 | 0.8/2.8% | 76% | MTProto on 443 |
| vpn-jp | DOPPLER-VPN-JP / japaneast | B2ts_v2 | 0.4/2.5% | 71% | |
| vpn-ca | DOPPLER-VPN-CA / canadacentral | B2pts_v2 ARM | 0.5/2.2% | 54% | **no network metrics returned** |
| vpn-mx | DOPPLER-VPN-MX / mexicocentral | **L2s_v4 16 GB** | 0.2/0.9% | 7% | about 8 MB traffic a day, about $138/mo. Documented as temporary, meant to be deleted |
| core-apps | DOPPLER-CORE / polandcentral | D4s_v5 16 GB | 1.2/3.7% | 48% | **2.7 of 4 GB swap used, disk 70%** (old `*-prev-*` builds and `.bak` tarballs) |
| core-db | DOPPLER-CORE / polandcentral | D4s_v5 16 GB | 21% steady | 40% | 4 Supabase stacks; disk 16% |
| formi-db | FORMI-CORE / israelcentral | D2as_v5 8 GB | 9% | 35% | production Supabase + Caddy. NSG `ssh-deploy-actions` **opens 22 to the whole internet** |
| BAFC (Felix) | IL-FELIX / israelcentral | B4als_v2 8 GB | 3% | 58% | about 28 containers, 2.2 GB swap used. **Already runs WireGuard (`wg-easy`, UDP 51820, open to the world)**. It is the only way in to MONTI |
| MONTI | MONTI_GROUP / westeurope | D8s_v5 32 GB | 2.6/24% | 94% spike | Windows 11 Pro desktop, no VPN software. NSG allows RDP only from BAFC's IP. About $901/mo, the biggest cost |
| win-test | DOPPLER-WIN-TEST | B4s_v2 | – | – | deallocated, as intended |

Non-Azure VPN boxes: NL 103.246.146.20 (row inactive, Caddy owns 443), LA 166.88.186.39, SPb 194.87.196.120. All are reached over SSH aliases `doppler-nl/la/spb`. They were not live-checked in this pass.

### Findings to fix (Phase 0). Each needs Roman's approval.
1. **The 9101 stats-agent firewall points at a dead IP.** ufw and the NSG rule `Allow-DopplerStats` allow 9101 only from 185.203.240.174, the Poland VPS that has been gone since the 2026-11-17 Azure move. The poller now runs on core-apps (74.248.39.180), so Doppler admin's health and metrics pages are probably blind. See `doppler-infra/docs/azure-move-next-steps.md` step 7. Fix: allow 74.248.39.180, or make it unnecessary with the push agent (§3).
2. **The 1 GB VPN nodes have no swap.** xray uses 270–405 MB and only 124–175 MB is free, so an out-of-memory kill would cut every user on that node. Fix: add a 1 GB swapfile with `vm.swappiness=10`, remove snapd. Decide later whether vpn-de, with its 89 GB/day, should move up a size.
3. **vpn-mx:** delete it, or resize it to B2ts_v2. Check first that the `vpn_servers` row is inactive.
4. **vpn-ca:** find out why Azure returns no network metrics. Is it ARM, or a metrics namespace issue?
5. **SSH exposure:** formi-db and the VPN NSGs allow 22 from anywhere. Standardise on key-only access plus fail2ban, and limit 22 by source where possible (GitHub Actions IP ranges for formi deploys, or deploy over `az vm run-command`).
6. **core-apps disk at 70% and swap pressure:** archive or remove old `/opt/src/*-prev-*` and `/opt/*.bak`. Look at who uses the swap.
7. **No VM has Azure tags.** Business OS works out the role from the resource group name. Audit standards expect tags: `role`, `owner`, `client`, `env`, `managed-by=fleet`.
8. **Orphan NSG** `ARGUS-nsg` in resource group `AR_group` has no VM. Confirm it is unused, then delete it.
9. **BAFC wg-easy:** UDP 51820 is open to the world. That is fine if intended, but record it as a known exception and monitor it (the agent detects WireGuard).
10. Check that the Business OS Servers tab really lists all 8 Azure VPN VMs plus NL/LA/SPb. Is `BUSINESS_OS_EXTRA_SERVERS` set on core-apps, and is `simnetiq-cron-servers.timer` running? The memory note lists these as rollout steps.

---

## 2. What exists today (reuse it, don't rebuild it)

### Business OS (simnetiq repo `/Volumes/RomanSSD/simnetiqcom`)
- `lib/business-os/servers/azure.ts`:
  - managed identity token
  - Resource Graph VM list, public IPs
  - Azure Monitor metrics (CPU, Available Memory %, net in, flows, CPU credits)
  - DDoS flag, Cost Management
- `inventory.ts`:
  - `defaultTags(rg)`, `parseExternalServers()` (env `BUSINESS_OS_EXTRA_SERVERS`)
  - `VPN_PROBE_PORT=8443`
  - `sizeSpec()`: a hand-written size table that needs a new entry for every new VM size
  - `ROLE_TAGS`, `serverGroup()`
- `collect.ts` `readFleet()` (6 at a time; TCP probe only for VPN-tagged servers), `rules.ts` (`LIMITS`, `serverProblems`, `serverStatus`), `tick.ts` `runServersTick()`, `messages.ts` (Telegram, never money), `load.ts` (page data).
- UI: `components/business-os/admin/sections/servers.tsx`.
- Migration `supabase/business-os/migrations/20261202120000_servers.sql`:
  - tables `servers`, `server_samples` (7 d), `server_incidents` (90 d), `cloud_costs`, `server_watch`
  - RPCs `servers_state`, `servers_commit`, `set_server_tags`, `servers_recipients`
  - everything hardcoded to org slug `simnetiq` through `servers_org()`
- Tick: `app/api/business-os/servers/tick/route.ts`, Bearer `BUSINESS_OS_JOB_SECRET`, timer `simnetiq-cron-servers.timer` (doppler-infra).
- **No agent data at all:** no disk, xray state or fail2ban. RAM comes from the Azure platform metric only. Non-Azure nodes get only a TCP probe.
- HMAC contract `contracts/business-os/v1/` (`hmac.md`, `hmac-sign.mjs`):
  - HMAC-SHA256 over `METHOD\ntarget\nts\nnonce\nsha256(body)`
  - headers `X-BOS-Key-Id`, `X-BOS-Timestamp`, `X-BOS-Nonce`, `X-BOS-Signature`
  - ±300 s clock window, nonce kept 600 s
  - v1 is frozen, so new endpoints mean a new contract version
  - `sync/sign.ts` `signGet()` signs GET only; POST would need body hashing, which `hmac.md` already defines

### Doppler (`/Volumes/RomanSSD/Developer/doppler/`)
- **Node build:**
  - docs: `doppler-infra/xray/README.md`, `xray/RUNBOOK-add-node.md`
  - xray-core 26.3.27 from the official XTLS installer, run as root; config `/usr/local/etc/xray/config.json` (644 root:root), service runs as `User=nobody`
  - VLESS + REALITY + vision on 8443–8448, one inbound per port, each with its own x25519 key
- **SNI packs:** `xray/sni-packs/`
  - `catalog.json`: ru 8449–8454, cn 443 + 8455–8460, ir 8461–8466, xhttp 8467
  - `gen_node.py` keeps existing keys and writes `/root/xray-keys.json`
  - `emit_sql.py`, `test-reality.sh`
  - per-node files `nodes/*.json` with `skip_ports`, `skip_ids`, `dest_overrides`
- **Baseline:**
  - `node-baseline.json` + `apply-node-baseline.sh` + `verify-node-baseline.sh` + `verify-egress-exposure.sh`
  - turns on the xray API on 127.0.0.1:10085
  - blocks private and link-local addresses, BitTorrent and SMTP port 25
  - **`log.access:"none"` is mandatory** because of the "zero activity logs" promise
  - apply the baseline *before* `gen_node.py`
- **Stats agent:** `doppler-infra/monitoring/stats-agent.py`
  - `GET /stats` on 9101 with a bearer token, Python stdlib only
  - unit `doppler-stats-agent.service` (DynamicUser, 64 MB cap); token in `/etc/doppler-stats-agent.env`
  - deployed with `deploy-stats-agent.sh <ip>`
  - no disk or fail2ban data
- **Hardening on non-Azure boxes:**
  - fail2ban sshd jail, key-only SSH, BBR (`/etc/sysctl.d/90-bbr.conf`)
  - LA/SPb sshd ignores drop-ins, so hardening goes in the main file; verify with `sshd -T`
- **Inventory:** table `public.vpn_servers` in the Doppler self-hosted Supabase (`db.dopplervpn.org` on core-db).
  - columns: `config_data`, `sni_options`, `stats_agent_url` / `stats_agent_token`, `is_active`, `load_percentage`, plus legacy `marzban_*` (leave them NULL)
  - clients get servers through `get_servers_v2`
  - inserts were handed over as SQL with `is_active=false`, because the permission classifier blocks direct inserts
- **Doppler admin:**
  - page `doppler-admin/src/app/admin-dvpn/(dashboard)/vpn-servers/`
  - API `/api/admin/vpn/servers[/id]/{health,metrics,test}`
  - logic in `src/lib/server-health.ts`, `server-metrics-source.ts`, `server-ping.ts`, `server-classification.ts`; polls every 60 s
- **Marcus ops bot:** `doppler-admin-bot/src/services/nodes.ts` probes hourly and needs 6 SNIs, at least 2 open to every region.
- **Per-user identity (WS4) is designed but not live.** Today all users share one VLESS UUID. The two halves don't agree:
  - `node-sync/node_sync.py` calls `node_authorized_users(p_server_id, p_node_token)` with the anon key
  - the migration only provides `node_authorized_vless_uuids()` with service_role
  - out of scope here; the VPN role should leave a place for node-sync
- **Exceptions machinery (WS6, inactive):** `exit_proxies`, `routing-flagged-domains.json`. Client-side Android Smart Routing already sends Israeli (`il`) domains direct.
- **Business OS export from Doppler:** `doppler-web/src/lib/reporting/bos/*`, keys in `BOS_EXPORT_KEYS`. Business OS already syncs Doppler this way. It carries no server dataset.
- **Memory with more detail:** `/Users/roman/.claude/projects/*doppler*/memory/` (`doppler-vpn-servers.md`, `azure-crisis-move-2026-11.md`, `la-spb-nodes-2026-10.md`, `mexico-node-2026-11.md`, `doppler-db-migration-access.md`, `security-pass-2026-11-20.md`). Azure can't hairpin, so REALITY handshake tests must run from a second box. Small B sizes are unavailable in DE/FR/UK/westeurope.

---

## 3. Target architecture (recommended)

### One repo: `fleet` (new GitHub repo, versioned releases)
```
fleet/
  agent/            fleet-agent (Python 3 stdlib, single file), successor to doppler-stats-agent
  install/          install.sh (+ roles/base.sh, roles/vpn.sh, roles/db.sh), uninstall.sh
  roles/vpn/        pinned copies of doppler-infra xray baseline, sni-packs, gen_node.py, test-reality.sh
  packages/core/    TS: types, rules (LIMITS, serverProblems, serverStatus), incident diff, messages, sizeSpec
  packages/ui/      React: the Servers section, moved out of Business OS servers.tsx, data passed in as props
  contract/         fleet API v1 (OpenAPI + HMAC doc, reusing the Business OS v1 canonical string with POST body hash)
  sql/              servers migration (made schema-neutral, org taken as a parameter instead of hardcoded 'simnetiq')
  docs/             runbook, exceptions register, security notes (see §5)
```
Both Next apps take `packages/*` as a git dependency pinned to a tag (`"@fleet/ui": "github:<org>/fleet#v1.x"`, plus `transpilePackages`). There is no monorepo migration. The new session must first check that doppler-admin and simnetiq can share the components: Next and React versions, Tailwind, and the `Chip` / `Sheet` primitives.

### One collector, one source of truth, two dashboards
- **Business OS stays the only collector and store.** It runs on core-apps, already has the managed identity, Azure cost data, incidents and Telegram alerts. A second collector in Doppler admin would duplicate Azure polling and send every alert twice.
- **Doppler admin reads the fleet from Business OS** through a signed read API, `GET /api/fleet/v1/servers`, `/servers/{id}/samples` and `/incidents`, using the same HMAC scheme with a key scoped to Doppler. It renders the **same `@fleet/ui` Servers component**, filtered to VPN plus Doppler infra by default. Doppler-only extras stay local: the `vpn_servers` row, SNI handshake tests, user load and the activate toggle.
- **Join key:** a new column `vpn_servers.fleet_key` holding the `servers.external_key` value (the Azure resource id, or `external:<key>`).

### The agent pushes instead of being polled
- `fleet-agent` sends one `POST /api/fleet/v1/report` to Business OS every 60 s, HMAC-signed with a **per-node secret**.
- **Why push:**
  - nothing listens inbound, so there is no 9101 firewall allow-list to drift. Finding #1 is exactly that failure
  - it works for non-Azure and NAT'd boxes
  - the server registers itself on enrollment
- **Report contents:**
  - **base:** hostname, OS, kernel, uptime, load, CPU %, RAM/swap, disk per mount, failed systemd units, pending updates and reboot-required, fail2ban bans, Docker containers (name, state, restarts), TLS cert expiry for configured domains
  - **vpn role:** xray active, version, inbound/port list, per-inbound traffic counters from the xray API on 10085, `log.access == none` check, config hash
  - **db role:** Postgres reachable, number of connections, last backup time
  - **detectors:** WireGuard/wg-easy, Caddy/nginx, so known exceptions show up
- **Never collected:** user IPs, destinations or per-user traffic (the zero-logs promise).
- Missing reports raise a new incident kind `agent_silent`. New rules: disk over 85%, swap over 50%, failed units, xray down, cert under 14 days, reboot required for more than 7 days.
- **Transition:** keep 9101 `/stats` in the agent for compatibility until Doppler admin reads from the fleet API. Then remove the port and the NSG rule.

### Enrollment: one command per new server
1. Owner clicks **Add server** in Business OS and picks role(s) and tags. Business OS creates a one-time **enroll token** (15 min, single use, audited) and shows:
   ```
   curl -fsSLO https://github.com/<org>/fleet/releases/download/v1.2.0/install.sh
   sha256sum -c <<<"<hash>  install.sh" && sudo bash install.sh --role base[,vpn] --enroll <token>
   ```
   The install is pinned to a release and checksum-verified, never `curl | bash` from main.
2. `install.sh base`:
   - OS check (Ubuntu 22.04/24.04, amd64 or arm64)
   - unattended-upgrades, key-only SSH and fail2ban (written to the main `sshd_config` when drop-ins are ignored), BBR
   - swapfile when RAM is 2 GB or less
   - agent installed as a systemd unit with DynamicUser, a memory cap and a hardened unit
   - calls `POST /api/fleet/v1/enroll`, gets `node_id` and the per-node secret, stores them in `/etc/fleet/agent.env` (600)
3. `install.sh vpn` (dedicated VPN nodes only):
   - pinned xray install, then the baseline, then `gen_node.py` with the chosen SNI packs
   - ufw for 22 + REALITY ports; the Azure NSG ports stay a separate approved `az` step
   - prints the `vpn_servers` insert SQL with `is_active=false` and `fleet_key`
   - activation stays manual: a second box runs `test-reality.sh`, then Roman approves
4. The server appears in both dashboards on its first report.
- Idempotent: re-running upgrades in place and keeps keys. `uninstall.sh` removes the agent and revokes the node secret.
- **Windows (MONTI):** no agent for now. It stays on Azure metrics only and is marked as an exception. A small PowerShell agent can be a later phase.

### Per-server exceptions (record them in `docs/exceptions.md` and as server tags)
| Server | Exception |
|---|---|
| vpn-de | also serves gbapay on 80/443 and 18080; VPN role must not touch nginx and its ports |
| vpn-ae | MTProto on 443, so the cn pack's 443 can't be used |
| NL | Caddy owns 443, so no 443 inbound |
| HK | 8446 uses icloud, not bing (`dest_overrides`) |
| LA / SPb | sshd ignores drop-ins; SPb runs the SNI canary and the ru/xhttp ports |
| BAFC | client box with its own wg-easy WireGuard; agent only, never the VPN role |
| formi-db, core-db | production databases; agent with the db role only, nothing on 80/443/5432 |
| MONTI | Windows; Azure metrics only; RDP only from BAFC |
| vpn-us, vpn-ca | ARM64; installer must choose the arm64 xray build; `sizeSpec` has these as ARM |

---

## 4. Phases (each step: do it, verify it, and get Roman's OK before touching live systems)

**P0. Hygiene** (findings 1–10 in §1)
- Fix 9101 allow → 74.248.39.180 now, so Doppler admin works during the transition.
- Swapfiles on the 1 GB nodes. vpn-mx decision. vpn-ca metrics. SSH NSG tightening. core-apps disk cleanup. Azure tags. ARGUS-nsg. Business OS rollout check.
- **Verify:** Doppler admin health page goes green, `free -m` shows swap, `az vm list --query "[].tags"` returns tags.

**P1. `fleet` repo + agent + ingest**
- Create the repo. Port `stats-agent.py` → `fleet-agent` with the base/vpn/db collectors.
- Fleet contract v1 (enroll, report, read). Business OS migration:
  - `servers.agent_*` columns, a `server_agent_samples` table (or extra columns on `server_samples`)
  - `fleet_nodes` (node id, secret hash, enrolled_at, revoked_at)
  - `fleet_enroll_tokens`
- Report endpoint: HMAC verify (reuse `contracts/business-os/v1/hmac-sign.mjs` logic), rate limit, nonce store. New rules in `rules.ts`.
- **Verify:** unit tests for rules and the HMAC verifier; the agent on one throwaway VM shows up in the tab.

**P2. Install script + enrollment + VPN role**
- Codify `RUNBOOK-add-node.md` into `install.sh` and roles. Add the Business OS "Add server" flow.
- **Verify:**
  - fresh B2ts_v2 test VM end to end (base + vpn)
  - `verify-node-baseline.sh`, then `test-reality.sh` from another box
  - row SQL generated; the server appears in Business OS with agent data
  - delete the test VM

**P3. Shared UI + Doppler admin**
- Extract `servers.tsx` + `rules` + `messages` into `@fleet/core` and `@fleet/ui`. Business OS switches to the package, which should look the same: compare with `.next/servers-preview/shoot.sh`.
- Fleet read API with a Doppler-scoped key. Doppler admin gets a new Servers page using `@fleet/ui` with the VPN extras panel. Add `vpn_servers.fleet_key`.
- **Verify:** both dashboards show the same numbers for the same node; screenshots on desktop and mobile.

**P4. Rollout**
- Agent on all Linux servers: 8 Azure VPN, NL/LA/SPb, core-apps, core-db, formi-db, BAFC.
- Point Doppler admin health at the fleet API. Remove 9101 and `Allow-DopplerStats`. Retire `deploy-stats-agent.sh`.
- **Verify:** every server reports; switch one agent off and check that `agent_silent` fires on Telegram and resolves.

**P5. Compliance pack** (§5)

## 5. "Ready for qualification" checklist (ISO 27001 / SOC 2 style)
- **Infrastructure as code:** everything in git, tagged releases, CHANGELOG, PR review. Installs are pinned and checksum-verified.
- **Inventory:** every asset is tagged with owner, role, client and env, and listed in one place (the Business OS fleet).
- **Least privilege:**
  - per-node secrets, revocable
  - one-time enroll tokens
  - read-only managed identity roles
  - agent runs as DynamicUser
  - no secrets in the repo; secrets live in `/etc/fleet/*.env` (600) and `.env.production`
- **Hardening baseline:** key-only SSH, fail2ban, unattended security updates, restricted NSGs, BBR. Checked by the agent and reported as drift.
- **Monitoring and alerting:** all servers, documented thresholds (`LIMITS`), Telegram on open and resolve, daily digest, `agent_silent`.
- **Privacy:** zero-logs promise enforced (`log.access none` checked by the agent); the agent never collects user traffic data.
- **Change management:** every live change approved by Roman and recorded (enrollments and tag changes go to an audit table).
- **Documentation:** runbooks (add node, remove node, rotate secret, incident response), exceptions register, backup/restore proof for core-db and formi-db.
- **Access review:** list of who has SSH/RDP/Azure roles; remove stale ones (ARGUS-nsg, the dead Poland IP).

## 6. Open questions for the new session
- GitHub org/name and visibility of the `fleet` repo. Public lets the install script download without a token, so it must hold no secrets.
- Whether vpn-de should be upsized given its traffic.
- Delete vpn-mx or keep it.
- Whether a Windows agent for MONTI is wanted later.
- doppler-admin and simnetiq UI stack compatibility for the shared `@fleet/ui` (check first in P3).

## Verification summary
- P0: Azure/CLI checks listed per item. P1/P2: throwaway VM end to end, then unit tests (`npm test` in simnetiq for rules and HMAC).
- P3: visual parity screenshots of both dashboards. P4: deliberate `agent_silent` test alert.
- Deploys follow the recipe in memory `azure-migration-2026-11.md`: back up core-db, apply the migration, `notify pgrst`, then build and swap on core-apps with `sudo -iu azureuser /opt/src/swap/swap-simnetiq.sh next`.
