"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { businessGet, businessPost, businessStream } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import { AudienceIcon, CashIcon, ChatIcon, CheckCircleIcon, DocumentIcon, MoreIcon, NoteIcon, PlusIcon, RevenueCatIcon, SendIcon, ServerIcon, SparkIcon, StopIcon, UserIcon } from "@/components/business-os/ui/icons";
import { Markdown } from "@/components/business-os/ui/markdown";
import { Popover, Sheet, useIsMobile, useSheetClose, useToast } from "@/components/business-os/ui/overlay";
import { Button, Notice, Skeleton } from "@/components/business-os/ui/primitives";
import type { AskData } from "@/lib/business-os/ask/load";
import { ASK_SCOPES, type AskEvent, type AskMessage, type AskScope, type AskSource, type AskThread, type AskThreadMeta } from "@/lib/business-os/ask/types";
import type { BosTranslate } from "@/lib/business-os/t";
import { groupDigits, relativeTime } from "@/lib/business-os/workspace/format";

const SCOPE_ICON: Record<AskScope, ReactNode> = { notes: <NoteIcon size={14} />, files: <DocumentIcon size={14} />, money: <CashIcon size={14} />, servers: <ServerIcon size={14} />, traffic: <AudienceIcon size={14} />, accounts: <UserIcon size={14} /> };
const SUGGESTIONS: { key: string; scopes: AskScope[] }[] = [
  { key: "spend", scopes: ["servers", "money"] },
  { key: "month", scopes: ["money"] },
  { key: "decisions", scopes: ["notes"] },
  { key: "contracts", scopes: ["files"] },
];
const DEFAULT_SCOPES: AskScope[] = ["notes", "files"];

/** A reply being written: the text so far and the sources it was given. */
type Pending = { question: string; scopes: AskScope[]; text: string; sources: AskSource[] };

function threadParam(): string | null {
  return typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("thread");
}

function rememberThread(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("thread", id);
  else url.searchParams.delete("thread");
  window.history.replaceState(window.history.state, "", url);
}

function sourceHref(source: AskSource): string {
  if (source.kind === "note" && source.ref) return `/admin?section=notes&note=${source.ref}`;
  if (source.kind === "file") return "/admin?section=documents";
  if (source.kind === "figures") return "/admin?section=overview";
  if (source.kind === "apps") return "/admin?section=subscriptions";
  if (source.kind === "traffic") return "/admin?section=traffic";
  if (source.kind === "accounts") return "/admin?section=integrations";
  if (source.kind === "priorities") return "/admin?section=projects";
  return "/admin?section=servers";
}

/** Reads newline-delimited JSON events from a streamed response. */
async function* events(response: Response): AsyncGenerator<AskEvent> {
  const reader = response.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let cut = buffer.indexOf("\n");
    while (cut >= 0) {
      const line = buffer.slice(0, cut).trim();
      buffer = buffer.slice(cut + 1);
      if (line) yield JSON.parse(line) as AskEvent;
      cut = buffer.indexOf("\n");
    }
    if (done) return;
  }
}

/** Questions to Claude about the company's notes, files, figures and servers, kept as threads. */
export function Ask({ data }: { data: AskData | undefined }) {
  const t = useBosT();
  const toast = useToast();
  const mobile = useIsMobile();
  const [threads, setThreads] = useState<AskThreadMeta[]>(data && "threads" in data ? data.threads : []);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AskMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [scopes, setScopes] = useState<AskScope[]>(DEFAULT_SCOPES);
  const [draft, setDraft] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const configured = Boolean(data && "configured" in data && data.configured);

  async function open(id: string | null) {
    abort.current?.abort();
    setActiveId(id);
    setPending(null);
    setListOpen(false);
    rememberThread(id);
    if (!id) {
      setMessages([]);
      return;
    }
    setLoading(true);
    const response = await businessGet(`/api/business-os/ask/thread?id=${id}`).catch(() => null);
    const payload = (await response?.json().catch(() => ({}))) as { result?: AskThread };
    setLoading(false);
    if (!response?.ok || !payload.result) {
      toast(t("sections.ask.loadFailed"), "bad");
      return;
    }
    setMessages(payload.result.messages);
    const last = [...payload.result.messages].reverse().find((message) => message.role === "user");
    if (last?.scopes.length) setScopes(last.scopes);
  }

  useEffect(() => {
    // Read after hydration: the server render has no URL search params.
    const id = threadParam();
    if (id && threads.some((thread) => thread.id === id)) void open(id);
    // The ⌘K palette hands over a question as `q`: put it in the box, then drop it so a reload does not refill it.
    const url = new URL(window.location.href);
    const question = url.searchParams.get("q");
    if (question) {
      setDraft(question.slice(0, 8000));
      url.searchParams.delete("q");
      window.history.replaceState(window.history.state, "", url);
    }
    // Only on load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: pending ? "auto" : "smooth" });
  }, [messages.length, pending?.text, pending]);

  async function send(question: string, chosen: AskScope[] = scopes) {
    const text = question.trim();
    if (!text || pending) return;
    const controller = new AbortController();
    abort.current = controller;
    setDraft("");
    setPending({ question: text, scopes: chosen, text: "", sources: [] });
    const asked: AskMessage = { id: `local-${Date.now()}`, role: "user", body: text, status: "ok", scopes: chosen, sources: [], usage: null, model: null, createdAt: new Date().toISOString() };
    let threadId = activeId;
    let started = false;
    let partial = "";
    let read: AskSource[] = [];
    setMessages((list) => [...list, asked]);
    try {
      const response = await businessStream("/api/business-os/ask/send", { threadId, question: text, scopes: chosen }, controller.signal);
      if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? "ask_failed");
      for await (const event of events(response)) {
        if (event.type === "start") {
          started = true;
          threadId = event.threadId;
          if (!activeId) {
            setActiveId(event.threadId);
            rememberThread(event.threadId);
          }
          read = event.sources;
          setPending((current) => (current ? { ...current, sources: event.sources } : current));
          setThreads((list) => [{ id: event.threadId, title: event.title, updatedAt: new Date().toISOString(), messages: (list.find((item) => item.id === event.threadId)?.messages ?? 0) + 1 }, ...list.filter((item) => item.id !== event.threadId)]);
        } else if (event.type === "delta") {
          partial += event.text;
          setPending((current) => (current ? { ...current, text: current.text + event.text } : current));
        } else if (event.type === "done") {
          setMessages((list) => [...list, event.message]);
          setThreads((list) => list.map((item) => (item.id === threadId ? { ...item, messages: item.messages + 1, updatedAt: event.message.createdAt } : item)));
        } else {
          toast(t("sections.ask.failed"), "bad");
        }
      }
    } catch {
      if (controller.signal.reason === "stop" && started) {
        // The server saves what was written before the stop; show the same here.
        setMessages((list) => [...list, { id: `local-stop-${Date.now()}`, role: "assistant", body: partial, status: "stopped", scopes: chosen, sources: read, usage: null, model: null, createdAt: new Date().toISOString() }]);
      } else if (!controller.signal.aborted) {
        toast(t("sections.ask.failed"), "bad");
        // Nothing was saved if the request never started; put the question back to try again.
        if (!started) {
          setMessages((list) => list.filter((message) => message.id !== asked.id));
          setDraft(text);
        }
      }
    } finally {
      setPending(null);
      abort.current = null;
    }
  }

  function toggleScope(scope: AskScope) {
    setScopes((current) => (current.includes(scope) ? (current.length > 1 ? current.filter((item) => item !== scope) : current) : ASK_SCOPES.filter((item) => item === scope || current.includes(item))));
  }

  async function rename(id: string, title: string) {
    const response = await businessPost("/api/business-os/ask/rename", { id, title });
    if (!response.ok) return toast(t("sections.ask.renameFailed"), "bad");
    setThreads((list) => list.map((item) => (item.id === id ? { ...item, title } : item)));
  }

  async function remove(id: string) {
    const response = await businessPost("/api/business-os/ask/delete", { id });
    if (!response.ok) return toast(t("sections.ask.deleteFailed"), "bad");
    setThreads((list) => list.filter((item) => item.id !== id));
    if (activeId === id) void open(null);
    toast(t("sections.ask.deleted"));
  }

  if (!data || "error" in data) return <Notice tone="bad">{t("sections.ask.unavailable")}</Notice>;

  const list = <ThreadList threads={threads} activeId={activeId} onOpen={(id) => void open(id)} onRename={rename} onDelete={remove} t={t} />;
  const empty = !loading && messages.length === 0 && !pending;

  return (
    <div className="bos-ask">
      {mobile ? null : <aside className="bos-ask__side">{list}</aside>}

      <section className="bos-ask__main" aria-label={t("sections.ask.conversation")}>
        <div className="bos-ask__bar">
          {mobile ? (
            <Button variant="ghost" size="sm" onClick={() => setListOpen(true)}>
              <ChatIcon size={16} />
              {t("sections.ask.chats", { n: threads.length })}
            </Button>
          ) : null}
          <span className="bos-ask__title">{activeId ? (threads.find((item) => item.id === activeId)?.title ?? "") : t("sections.ask.newChat")}</span>
          {activeId ? (
            <Button variant="secondary" size="sm" onClick={() => void open(null)} disabled={Boolean(pending)}>
              <PlusIcon size={16} />
              {t("sections.ask.newChat")}
            </Button>
          ) : null}
        </div>

        {configured ? null : <Notice tone="warn">{t("sections.ask.notConnected")}</Notice>}

        <div className="bos-ask__log">
          {loading ? (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-10 w-2/3 self-end" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : empty ? (
            <Welcome onPick={(question, picked) => { setScopes(picked); void send(question, picked); }} t={t} />
          ) : (
            <ol className="bos-ask__messages">
              {messages.map((message) => (
                <MessageItem key={message.id} message={message} t={t} />
              ))}
              {pending ? (
                <li className="bos-ask__msg" data-role="assistant" aria-live="polite" aria-busy="true">
                  {pending.text ? <Markdown size="sm">{pending.text}</Markdown> : <Thinking sources={pending.sources} t={t} />}
                  <Sources sources={pending.sources} t={t} />
                </li>
              ) : null}
            </ol>
          )}
          <div ref={end} />
        </div>

        <Composer
          draft={draft}
          onDraft={setDraft}
          scopes={scopes}
          onScope={toggleScope}
          busy={Boolean(pending)}
          onSend={() => void send(draft)}
          onStop={() => abort.current?.abort("stop")}
          t={t}
        />
      </section>

      {mobile ? (
        <Sheet open={listOpen} onClose={() => setListOpen(false)} title={t("sections.ask.chatsTitle")}>
          <div className="flex flex-col gap-3">
            <Button variant="primary" onClick={() => void open(null)}>
              <PlusIcon size={16} />
              {t("sections.ask.newChat")}
            </Button>
            {list}
          </div>
        </Sheet>
      ) : null}
    </div>
  );
}

function ThreadList({
  threads,
  activeId,
  onOpen,
  onRename,
  onDelete,
  t,
}: {
  threads: AskThreadMeta[];
  activeId: string | null;
  onOpen: (id: string | null) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  t: BosTranslate;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <nav className="bos-ask-threads" aria-label={t("sections.ask.chatsTitle")}>
      <button type="button" className="bos-ask-threads__new" aria-current={activeId === null ? "page" : undefined} onClick={() => onOpen(null)}>
        <PlusIcon size={16} />
        {t("sections.ask.newChat")}
      </button>
      {threads.length === 0 ? <p className="bos-caption px-2 py-3">{t("sections.ask.noChats")}</p> : null}
      <ul className="flex flex-col gap-0.5">
        {threads.map((thread) => (
          <li key={thread.id} className="bos-ask-thread" aria-current={thread.id === activeId ? "page" : undefined}>
            {editing === thread.id ? (
              <form
                className="bos-ask-thread__edit"
                onSubmit={(event: FormEvent<HTMLFormElement>) => {
                  event.preventDefault();
                  const title = String(new FormData(event.currentTarget).get("title") ?? "").trim();
                  if (title && title !== thread.title) onRename(thread.id, title);
                  setEditing(null);
                }}
              >
                <input name="title" className="bos-input" defaultValue={thread.title} maxLength={120} autoFocus aria-label={t("sections.ask.renameLabel")} onBlur={(event) => event.currentTarget.form?.requestSubmit()} onKeyDown={(event) => event.key === "Escape" && setEditing(null)} />
              </form>
            ) : (
              <>
                <button type="button" className="bos-ask-thread__open" onClick={() => onOpen(thread.id)} title={thread.title}>
                  <span className="truncate">{thread.title}</span>
                  <span className="bos-caption">{relativeTime(thread.updatedAt, undefined, t)}</span>
                </button>
                <Popover label={<MoreIcon size={16} />} title={thread.title} ariaLabel={t("sections.ask.threadMenu", { title: thread.title })} variant="ghost" size="sm" iconOnly align="end" buttonClassName="bos-ask-thread__menu">
                  <ThreadMenu onRename={() => setEditing(thread.id)} onDelete={() => onDelete(thread.id)} t={t} />
                </Popover>
              </>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

function ThreadMenu({ onRename, onDelete, t }: { onRename: () => void; onDelete: () => void; t: BosTranslate }) {
  const close = useSheetClose();
  const [confirm, setConfirm] = useState(false);
  return (
    <div role="menu" className="flex flex-col">
      <button type="button" role="menuitem" className="bos-menu-item" onClick={() => { close?.(); onRename(); }}>
        {t("sections.ask.rename")}
      </button>
      <button type="button" role="menuitem" className="bos-menu-item" data-tone="bad" onClick={() => (confirm ? (close?.(), onDelete()) : setConfirm(true))}>
        {confirm ? t("sections.ask.deleteConfirm") : t("sections.ask.delete")}
      </button>
    </div>
  );
}

function Welcome({ onPick, t }: { onPick: (question: string, scopes: AskScope[]) => void; t: BosTranslate }) {
  return (
    <div className="bos-ask-welcome">
      <span className="bos-ask-welcome__icon" aria-hidden>
        <SparkIcon size={22} />
      </span>
      <h2 className="bos-ask-welcome__title">{t("sections.ask.welcomeTitle")}</h2>
      <p className="bos-caption max-w-md text-center">{t("sections.ask.welcomeBody")}</p>
      <div className="bos-ask-welcome__grid">
        {SUGGESTIONS.map((item) => (
          <button key={item.key} type="button" className="bos-card bos-ask-suggest" onClick={() => onPick(t(`sections.ask.suggest.${item.key}`), item.scopes)}>
            <span className="bos-ask-suggest__scopes" aria-hidden>
              {item.scopes.map((scope) => (
                <span key={scope}>{SCOPE_ICON[scope]}</span>
              ))}
            </span>
            <span>{t(`sections.ask.suggest.${item.key}`)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Thinking({ sources, t }: { sources: AskSource[]; t: BosTranslate }) {
  return (
    <p className="bos-ask-thinking">
      <span className="bos-ask-thinking__dots" aria-hidden>
        <span />
        <span />
        <span />
      </span>
      {sources.length ? t("sections.ask.reading", { n: sources.length }) : t("sections.ask.thinking")}
    </p>
  );
}

function Sources({ sources, t }: { sources: AskSource[]; t: BosTranslate }) {
  if (!sources.length) return null;
  return (
    <div className="bos-ask-sources" aria-label={t("sections.ask.sources")}>
      <span className="bos-label">{t("sections.ask.sources")}</span>
      {sources.map((source, index) => (
        <a key={`${source.kind}-${source.ref ?? index}`} className="bos-chip" href={sourceHref(source)} title={source.title}>
          {source.kind === "note" ? <NoteIcon size={12} /> : source.kind === "file" ? <DocumentIcon size={12} /> : source.kind === "figures" ? <CashIcon size={12} /> : source.kind === "apps" ? <RevenueCatIcon size={12} /> : source.kind === "traffic" ? <AudienceIcon size={12} /> : source.kind === "accounts" ? <UserIcon size={12} /> : source.kind === "priorities" ? <CheckCircleIcon size={12} /> : <ServerIcon size={12} />}
          <span className="truncate">{source.title}</span>
        </a>
      ))}
    </div>
  );
}

function MessageItem({ message, t }: { message: AskMessage; t: BosTranslate }) {
  if (message.role === "user") {
    return (
      <li className="bos-ask__msg" data-role="user">
        <p className="bos-ask__question">{message.body}</p>
      </li>
    );
  }
  return (
    <li className="bos-ask__msg" data-role="assistant" data-status={message.status}>
      {message.status === "not_configured" ? (
        <p className="bos-ask-unanswered">
          <SparkIcon size={14} />
          {t("sections.ask.notAnswered")}
        </p>
      ) : message.status === "failed" && !message.body ? (
        <p className="bos-ask-unanswered" data-tone="bad">
          {t("sections.ask.failedSaved")}
        </p>
      ) : (
        <Markdown size="sm">{message.body}</Markdown>
      )}
      <Sources sources={message.sources} t={t} />
      {message.usage || message.status === "stopped" ? (
        <p className="bos-caption bos-ask-usage">
          {message.status === "stopped" ? `${t("sections.ask.stopped")} · ` : ""}
          {message.usage ? t("sections.ask.usage", { input: groupDigits(String(message.usage.input)), output: groupDigits(String(message.usage.output)) }) : ""}
          {message.model ? ` · ${message.model}` : ""}
        </p>
      ) : null}
    </li>
  );
}

function Composer({
  draft,
  onDraft,
  scopes,
  onScope,
  busy,
  onSend,
  onStop,
  t,
}: {
  draft: string;
  onDraft: (value: string) => void;
  scopes: AskScope[];
  onScope: (scope: AskScope) => void;
  busy: boolean;
  onSend: () => void;
  onStop: () => void;
  t: BosTranslate;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  // Grow with the text up to about eight lines, then scroll.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 200)}px`;
  }, [draft]);

  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!busy) onSend();
    }
  }

  return (
    <form
      className="bos-ask-composer"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) onStop();
        else onSend();
      }}
    >
      <div className="bos-ask-composer__scopes" role="group" aria-label={t("sections.ask.scopesLabel")}>
        <span className="bos-caption">{t("sections.ask.readFrom")}</span>
        {ASK_SCOPES.map((scope) => (
          <button key={scope} type="button" className="bos-chip" aria-pressed={scopes.includes(scope)} onClick={() => onScope(scope)}>
            {SCOPE_ICON[scope]}
            {t(`sections.ask.scope.${scope}`)}
          </button>
        ))}
      </div>
      <div className="bos-ask-composer__box">
        <textarea
          ref={box}
          className="bos-ask-composer__input"
          rows={1}
          value={draft}
          maxLength={8000}
          placeholder={t("sections.ask.placeholder")}
          aria-label={t("sections.ask.placeholder")}
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={onKey}
        />
        {busy ? (
          <Button type="submit" variant="secondary" iconOnly aria-label={t("sections.ask.stop")} title={t("sections.ask.stop")}>
            <StopIcon size={16} />
          </Button>
        ) : (
          <Button type="submit" variant="primary" iconOnly className="bos-ask-send" disabled={!draft.trim()} aria-label={t("sections.ask.send")} title={t("sections.ask.send")}>
            <SendIcon size={16} />
          </Button>
        )}
      </div>
      <p className="bos-caption bos-ask-composer__hint">{t("sections.ask.hint")}</p>
    </form>
  );
}

