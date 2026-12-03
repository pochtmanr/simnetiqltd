/**
 * Telegram alerts for data sources. Each source moves between ok, failing and
 * stale; a message goes out only when that state changes, so a source that
 * keeps failing is announced once and again when it recovers.
 */

export const SOURCES_LINK = "https://simnetiq.com/admin?section=integrations";

/** A dataset counts as failing for alerts after this many failures in a row… */
export const FAILING_AFTER_ATTEMPTS = 3;
/** …or after it has been failing this long, whichever comes first. */
export const FAILING_AFTER_MS = 15 * 60_000;
/** No successful sync for this long makes a source stale. */
export const STALE_AFTER_MS = 6 * 3_600_000;

export type AlertState = "ok" | "failing" | "stale";

export type AlertDataset = {
  endpoint: string;
  failure_count: number;
  failing_since: string | null;
  error_code: string | null;
  error_detail: string | null;
};

export type AlertSource = {
  connection_id: string;
  project: string;
  environment: string;
  status: string;
  last_success_at: string | null;
  alerted_status: AlertState | null;
  failing: AlertDataset[];
};

export type AlertDecision = { connectionId: string; next: AlertState; text: string };

function label(source: AlertSource): string {
  const environment = source.environment.charAt(0).toUpperCase() + source.environment.slice(1);
  return `${source.project} · ${environment}`;
}

function ago(iso: string, now: Date): string {
  const minutes = Math.max(1, Math.round((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (minutes < 120) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`;
}

function serious(dataset: AlertDataset, now: Date): boolean {
  if (dataset.failure_count >= FAILING_AFTER_ATTEMPTS) return true;
  return dataset.failing_since !== null && now.getTime() - new Date(dataset.failing_since).getTime() >= FAILING_AFTER_MS;
}

export function alertStateOf(source: AlertSource, now: Date): AlertState {
  if (source.failing.some((dataset) => serious(dataset, now))) return "failing";
  if (source.last_success_at && now.getTime() - new Date(source.last_success_at).getTime() > STALE_AFTER_MS) return "stale";
  return "ok";
}

export function alertText(source: AlertSource, next: AlertState, now: Date): string {
  const name = label(source);
  if (next === "failing") {
    const failing = source.failing.filter((dataset) => serious(dataset, now));
    const lines = failing.slice(0, 5).map((dataset) => {
      const reason = (dataset.error_detail || dataset.error_code || "unknown error").slice(0, 160);
      const since = dataset.failing_since ? `, failing for ${ago(dataset.failing_since, now)}` : "";
      return `• ${dataset.endpoint}: ${reason} (${dataset.failure_count} tries${since})`;
    });
    if (failing.length > 5) lines.push(`• and ${failing.length - 5} more`);
    const count = failing.length === 1 ? "1 dataset is" : `${failing.length} datasets are`;
    return `🔴 ${name}: ${count} failing to sync.\n${lines.join("\n")}\n${SOURCES_LINK}`;
  }
  if (next === "stale") {
    const since = source.last_success_at ? ago(source.last_success_at, now) : "a long time";
    return `🟠 ${name}: no successful sync for ${since}. Reports show older data.\n${SOURCES_LINK}`;
  }
  return `🟢 ${name} is syncing again.`;
}

/** The messages to send now: one per source whose state differs from what was last announced. */
export function decideSyncAlerts(sources: AlertSource[], now: Date): AlertDecision[] {
  const decisions: AlertDecision[] = [];
  for (const source of sources) {
    const next = alertStateOf(source, now);
    const previous = source.alerted_status ?? "ok";
    if (next === previous) continue;
    decisions.push({ connectionId: source.connection_id, next, text: alertText(source, next, now) });
  }
  return decisions;
}

export type SyncAlertDeps = {
  now: Date;
  state(): Promise<AlertSource[]>;
  mark(connectionId: string, next: AlertState): Promise<void>;
  recipients(): Promise<string[]>;
  send: ((chatId: string, text: string) => Promise<"sent" | "failed" | "ambiguous">) | null;
};

/**
 * Sends what changed and records it. A state is recorded only once someone was
 * told, so a message is not lost while Telegram is off or unreachable.
 */
export async function runSyncAlerts(deps: SyncAlertDeps): Promise<{ sent: number; changed: number }> {
  if (!deps.send) return { sent: 0, changed: 0 };
  const decisions = decideSyncAlerts(await deps.state(), deps.now);
  if (decisions.length === 0) return { sent: 0, changed: 0 };
  const recipients = await deps.recipients();
  if (recipients.length === 0) return { sent: 0, changed: decisions.length };
  let sent = 0;
  for (const decision of decisions) {
    let delivered = false;
    for (const chat of recipients) {
      if ((await deps.send(chat, decision.text)) === "sent") {
        sent += 1;
        delivered = true;
      }
    }
    if (delivered) await deps.mark(decision.connectionId, decision.next);
  }
  return { sent, changed: decisions.length };
}
