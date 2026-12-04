"use client";

import { useSyncExternalStore } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import type { HealthResult } from "@/lib/business-os/projects/health";

const POLL_MS = 60_000;

/* One poller shared by every hub on the page, started by the first subscriber. */
let results: Map<string, HealthResult> | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

async function poll() {
  try {
    const response = await fetch("/api/business-os/projects/health", { cache: "no-store" });
    if (!response.ok) return;
    const body = (await response.json()) as { results: HealthResult[] };
    results = new Map(body.results.map((result) => [result.url, result]));
    listeners.forEach((listener) => listener());
  } catch {
    // Keep the last known state; the next tick retries.
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    void poll();
    timer = setInterval(poll, POLL_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** Latest result per checked URL, shared with every other subscriber; null until the first check returns. */
export function useHealth() {
  return useSyncExternalStore(subscribe, () => results, () => null);
}

function describe(result: HealthResult | undefined, t: ReturnType<typeof useBosT>) {
  if (!result) return { tone: "pending" as const, text: t("projectStatus.checking") };
  if (!result.up) return { tone: "bad" as const, text: result.status ? t("projectStatus.downStatus", { status: String(result.status) }) : t("projectStatus.downNoAnswer") };
  return { tone: "ok" as const, text: t("projectStatus.up", { ms: String(result.ms) }) };
}

/** Overall dot for a hub header: green when every URL answers. */
export function ProjectLiveDot({ urls }: { urls: string[] }) {
  const t = useBosT();
  const health = useHealth();
  const checked = urls.map((url) => health?.get(url));
  const tone = checked.some((result) => !result) ? "pending" : checked.every((result) => result?.up) ? "ok" : "bad";
  const label = tone === "pending" ? t("projectStatus.labelChecking") : tone === "ok" ? t("projectStatus.labelLive") : t("projectStatus.labelDown");
  return (
    <span className="bos-live" data-tone={tone} title={label}>
      <span className="bos-live__dot" aria-hidden />
      <span className="bos-caption">{label}</span>
    </span>
  );
}

/** One tile per checked URL with its status and response time. */
export function ProjectLiveList({ urls }: { urls: string[] }) {
  const t = useBosT();
  const health = useHealth();
  return (
    <ul className="bos-hub-links">
      {urls.map((url) => {
        const { tone, text } = describe(health?.get(url), t);
        const host = new URL(url).hostname;
        return (
          <li key={url}>
            <a className="bos-hub-link" href={url} target="_blank" rel="noopener noreferrer" title={`${host} — ${text}`}>
              <span className="bos-hub-link__title">
                <span className="bos-live" data-tone={tone}>
                  <span className="bos-live__dot" aria-hidden />
                </span>
                <span className="bos-hub-link__label">{host}</span>
              </span>
              <span className="bos-caption">{text}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
