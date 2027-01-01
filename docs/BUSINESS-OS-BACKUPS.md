# Business OS · Backups page

**Implementation brief · 29 December 2026 · Proposed, not deployed**

Put **Backups** beside **Servers** in Business OS. Proposed address `/admin?section=backups`. Roman should see all projects on one screen and immediately answer two questions. When was each project last backed up? If Azure disappeared now, how recent is the copy I can actually use?

## First screen

Show a compact summary of projects missing verified protection, the Mac's last check-in and whether RomanSSD was mounted at that check-in. Show an explicit data refresh timestamp. Use one row per registered product, including projects with no events. Sort unresolved failures first, then oldest independent recovery point. Allow filtering by project, source and status. Use the existing Business OS locale, time zone and navigation conventions, with UTC available on every timestamp.

**Illustrative initial state from the 29 December audit.** These values are historical evidence only. Do not seed them as successful runs. All four products need monitoring enrollment.

| Product | Main database | Last server backup | Outside Azure | RomanSSD | Last restore test |
|---|---|---|---|---|---|
| Doppler | Azure | 20 Nov dump observed, no current full set verified | Unknown | 20 Nov incomplete set | Unknown |
| Physics | Supabase Cloud | Unknown | Unknown | 22 Nov partial export | Unknown |
| SMS Code | Supabase Cloud | Unknown | Unknown | No set located | Unknown |
| VisaPassage | Azure | 29 Dec 03:15 UTC legacy upload | Unknown | No set located | Unknown |

For enrolled projects show **Last server backup**, **Independent archive**, **RomanSSD** and **Last restore test** separately. Display absolute time and relative age, for example “29 Dec 08:00 UTC · 6h ago”. The prominent time is the source snapshot time. Show arrival, completion and last check-in as separate details. Never infer freshness from the file's modified time, a timer firing or an HTTP 200.

- **If Azure fails** shows the newest verified complete snapshot held outside Azure. For a hosted source show coverage outside the source provider as a separate detail. Never count the live production database as a backup. Label a disconnected disk “Last verified on SSD” and include its last contact. A verified archive is different from a passed restore drill.
- **Mac offline** means no recent heartbeat, not proof the computer is off. Show “Last seen” with the exact timestamp. **SSD disconnected** requires a recent report from the Mac. **Catching up** shows newest verified time and remaining runs. No heartbeat ever means **Not enrolled**.
- A row opens recent attempts, last error, snapshot age, bytes, database/file coverage, next expected run, current host, last successful restore duration, drill scope and a link to the project runbook. Do not display secrets, database URLs with credentials, raw logs, download links or customer records.
- Initial release is read-only. Later, an owner-only **Back up now** action may enqueue one audited, idempotent capture after step-up authorization. It must not require the Mac to be online. Show accepted, running, verified or failed. No production restore, delete, arbitrary shell command or direct database access from the dashboard.

## Integrate with the current project

| Existing code | Work for the next agent |
|---|---|
| `lib/business-os/projects/stack.ts` and workspace project registry | Use existing project keys `doppler`, `physics`, `smscode` and `visapassage`. Join inventory to receipts so missing producers remain visible. Show future projects as unconfigured. Never attribute Business OS's own backups to SMS Code. |
| `components/business-os/admin/nav.ts`, `sections/index.tsx` under the same admin directory, `app/(business)/(ops)/admin/page.tsx` | Add the section identifier, query parsing, navigation, command palette, loader and responsive table. Follow `sections/servers.tsx` and load detailed data only on this section. Review current changes before editing shared files. |
| `lib/business-os/servers/{load,tick,rules,messages}.ts` and `app/api/business-os/servers/tick/route.ts` | Follow the five-minute evaluation, incident deduplication and Telegram delivery pattern. Add separate backup rules, incident keys and tests. The dashboard reads metadata. Backup timers run independently of this tick. |
| `supabase/business-os/migrations/` and `docs/BUSINESS_OS_SECURITY.md` | Add a new migration with org-scoped tables and restricted RPCs. Enforce server-side membership and permissions, RLS, authenticated job routes and append-only receipts. Avoid changing existing server or financial contracts. |

## Receipt contract

Proposed route `POST /api/business-os/backups/receipts`. Producers, independent verifiers, the Mac and drill runner each have their own scoped identity. Bind each to allowed organizations, projects, event types and destinations. Use the existing signed-ingestion conventions with a timestamp, nonce and replay protection. Re-sign queued reports on reconnect while keeping original observation times and event IDs. Rate-limit ingestion. Validate against a versioned schema and return fixed error codes.

| Record | Minimum fields and rules |
|---|---|
| Policy | Organization, project key, source generation, authorized producer, destination, cadence, grace, enabled date, last successful drill due date. A cutover starts a new generation. |
| Backup run | Project, source generation, run ID, source snapshot UTC, start/end UTC, result, artifact classes, expected count, bytes, manifest digest, sanitized error code. Failed attempts never replace the last successful time. |
| Destination receipt | Run ID, destination, manifest digest, verified bytes, verified UTC, report UTC, state and signer. Require a matching manifest and complete artifact list. Deduplicate identical receipts. Reject conflicting digests for a run and quarantine unauthenticated events. |
| Device heartbeat | Device alias, last contact, expected volume present, free-space band and pending count. No hardware identifiers or local paths in UI. Queue while disconnected. |
| Restore drill | Project, source generation, run ID, destination used, isolated environment, started/completed UTC, duration, result, checks passed, date of recovery point and sanitized failure category. |

Store UTC instants. Calculate age from the maximum **snapshot** time among verified, complete and still retained sets for the selected destination and current generation. Exclude corrupt, revoked, expired and superseded evidence. Out-of-order uploads must never move a timestamp backwards. Keep older generations visible in history only. If a valid set is later lost or fails revalidation, withdraw its coverage and recompute. Show **Unknown** if the status feed is stale. Never show green because a producer stopped reporting.

## Alerts and tests

- Six-hour server policy with one hour grace. Warn after seven hours and escalate after thirteen hours without a fresh verified point. An explicit failure or missing required destination opens an incident right away. Keep the prior good time visible. Evaluate the independent copy separately.
- Mac sends a heartbeat every 30 minutes while awake. After 90 minutes show offline. Warn when the SSD's newest verified source snapshot exceeds 24 hours and escalate at 48 hours. A stale SSD does not mark the server job failed. Suppress repeated alerts for the same unresolved condition and send one recovery notification.
- Flag a project with no successful isolated restore in 35 days. Show the difference between “Never tested” and “Last attempt failed”. Send owner alerts through the existing Telegram delivery route with project, destination, age and a dashboard link. Keep an independent missing-backup alarm outside Azure in case the dashboard is down.
- Test no history, exact threshold boundaries, daylight saving changes, out-of-order receipts, rejected replays, wrong organization, stale feed, mixed successful and failed destinations, old snapshots copied today, unplugged SSD, 72-hour Mac outage, duplicate runs, wrong source after cutover and recovery after an alert.
- **Release test:** turn off the Mac for three scheduled cycles. Check that each new server set appears while the SSD timestamp stays unchanged. Reconnect RomanSSD and verify the latest complete set arrives first. Corrupt a test artifact and confirm no SSD success appears. Restore one fixture with Azure and Business OS unreachable. Check existing Servers alerts still work.

The separate operations guide is `/Volumes/RomanSSD/Developer/doppler/doppler-infra/docs/BACKUP-OPERATIONS.md`. A portable copy of both guides belongs in `/Volumes/RomanSSD/Recovery/`.
