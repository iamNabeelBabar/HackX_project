"use client";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
  useSyncExternalStore,
} from "react";
import { useParams } from "next/navigation";
import Image from "next/image";
import {
  CalendarDays,
  FileText,
  MessageCircle,
  GraduationCap,
  Send,
  BookOpen,
  Bot,
  Check,
  Copy,
  PanelLeft,
  PanelRight,
  Search,
  MessageSquare,
  ArrowUpRight,
  LockKeyhole,
  Clock3,
  Plus,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import { api, message, ApiError } from "../../api-client";
import { useResource } from "../../account";
import Logo from "../../logo";
import s from "./chat.module.css";

type Identity = {
  name: string;
  avatar: string;
  welcome_message: string;
  starters: string[];
  authenticated: boolean;
  notifications_available: boolean;
  email_enabled: boolean;
  suspended_until: string | null;
};
type Thread = {
  id: string;
  title: string;
  notify: boolean;
  updated_at: string;
};
type Turn = {
  id: string;
  created_at: string;
  content: string;
  role: "assistant" | "user";
  response_type: string;
  citations: { chunk_id: string; title: string; page: number | null }[];
};

function dayLabel(timestamp: string) {
  const date = new Date(timestamp);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return "Today";
  today.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, { dateStyle: "medium" });
}

const wideChat = "(min-width: 1024px)";
function watchWidth(change: () => void) {
  const media = window.matchMedia(wideChat);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

function starterIcon(question: string) {
  if (/\b(dates?|deadlines?|schedule)\b/i.test(question)) return CalendarDays;
  if (/\b(documents?|forms?|requirements?)\b/i.test(question)) return FileText;
  if (/\b(scholarships?|admissions?|courses?)\b/i.test(question))
    return GraduationCap;
  return MessageCircle;
}

function Avatar({ bot }: { bot: Identity }) {
  return (
    <span className={s.avatar} aria-hidden="true">
      {bot.avatar || <GraduationCap />}
    </span>
  );
}

// Embedded pages can lack randomUUID when the parent is not a secure context.
function submissionKey() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("");
}

export default function Chat() {
  const { id } = useParams<{ id: string }>();
  const path = "api/v1/shared/" + id;
  const identity = useResource<Identity>(path);
  if (identity.status === 403)
    return <RequestAccess key={id} path={path + "/access-request"} />;
  if (identity.error)
    return (
      <main className={s.notice}>
        <Bot size={32} />
        <h1>
          {identity.status === 401 ? "Sign in to continue" : "Chat unavailable"}
        </h1>
        <p>{identity.error}</p>
        {identity.status === 401 && (
          <a
            href={
              "/organization/sign-in?chat=" +
              encodeURIComponent(id + location.hash)
            }
            target="_top"
          >
            Sign in or create an account
          </a>
        )}
        <button onClick={identity.refresh}>Try again</button>
      </main>
    );
  if (!identity.data) return <main className={s.notice}>Opening chat…</main>;
  return (
    <Room key={id} bot={identity.data} base={path + "/conversations"} id={id} />
  );
}

type AccessState = {
  name: string;
  status: "NONE" | "PENDING" | "APPROVED" | "DECLINED" | "REVOKED";
};
function waitingForApproval(data: AccessState) {
  return data.status === "PENDING";
}

function RequestAccess({ path }: { path: string }) {
  const request = useResource<AccessState>(path, 15000, waitingForApproval);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const data = request.data;
  const pending = data?.status === "PENDING";
  const approved = data?.status === "APPROVED";
  useEffect(() => {
    if (approved) window.location.reload();
  }, [approved]);
  async function submit() {
    setBusy(true);
    setFailure("");
    try {
      await api<AccessState>(path, {});
      request.refresh();
    } catch (error) {
      setFailure(message(error));
    } finally {
      setBusy(false);
    }
  }
  if (request.error)
    return (
      <main className={s.notice}>
        <p role="alert">{request.error}</p>
        <button onClick={() => window.location.reload()}>Try again</button>
      </main>
    );
  if (!data || approved)
    return <main className={s.notice}>Checking access…</main>;
  return (
    <main className={s.notice}>
      <span className={s.avatar}>{pending ? <Clock3 /> : <LockKeyhole />}</span>
      <small>{data.name}</small>
      <h1>
        {pending
          ? "Request pending"
          : data.status === "DECLINED"
            ? "Request declined"
            : data.status === "REVOKED"
              ? "Access removed"
              : "Request chatbot access"}
      </h1>
      <p>
        {pending
          ? "Your request is with the organization administrator. Once approved, you can use this same link. We’ll email you when access is granted."
          : "This chatbot requires administrator approval. Your name and account email will be shared with the organization administrator."}
      </p>
      {failure && <p role="alert">{failure}</p>}
      {pending ? (
        <button onClick={request.refresh} disabled={request.checking}>
          <RefreshCw size={16} /> Check status
        </button>
      ) : (
        <button
          className={s.request}
          disabled={busy || request.checking}
          onClick={submit}
        >
          {busy || request.checking ? "Sending…" : "Request access"}
        </button>
      )}
    </main>
  );
}

function Room({ bot, base, id }: { bot: Identity; base: string; id: string }) {
  const [skip, page] = useState(0);
  const history = useResource<Thread[]>(base + "?offset=" + skip);
  const [thread, select] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [more, hasMore] = useState(false);
  const [text, write] = useState("");
  const [pending, show] = useState("");
  const [busy, setBusy] = useState(false);
  const [notify, toggle] = useState(false);
  const [error, fail] = useState("");
  const [signin, login] = useState("");
  const [copied, mark] = useState("");
  const [retry, remember] = useState<{
    key: string;
    question: string;
    thread: string;
  }>();
  const [suspended, block] = useState(bot.suspended_until);
  const wide = useSyncExternalStore(
    watchWidth,
    () => window.matchMedia(wideChat).matches,
    () => false,
  );
  const [historyVisible, setHistoryVisible] = useState(true);
  const [historyDrawer, setHistoryDrawer] = useState(false);
  const [filter, setFilter] = useState("");
  const [resources, setResources] = useState<string | null>(null);
  const historyToggle = useRef<HTMLButtonElement>(null);
  const resourceToggle = useRef<HTMLButtonElement>(null);
  const welcome = !turns.length && !pending;
  const dockHistory = wide && !welcome;
  const showHistory = dockHistory
    ? historyVisible
    : historyDrawer && !resources;
  const overlay = !wide && (!!resources || showHistory);
  const chats = history.data?.filter((c) =>
    c.title.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const sources = useMemo(() => {
    const links = new Map<
      string,
      Turn["citations"][number] & { answer: string }
    >();
    if (!resources) return [];
    for (const turn of turns) {
      if (resources !== "all" && turn.id !== resources) continue;
      for (const source of turn.citations) {
        links.set(source.chunk_id, { ...source, answer: turn.id });
      }
    }
    return Array.from(links.values());
  }, [resources, turns]);
  function toggleHistory() {
    if (!showHistory) history.refresh();
    if (!dockHistory) setResources(null);
    if (dockHistory) setHistoryVisible(!showHistory);
    else setHistoryDrawer(!showHistory);
    if (showHistory) historyToggle.current?.focus({ preventScroll: true });
  }
  function toggleResources(answer = "all") {
    setHistoryDrawer(false);
    if (resources && (answer === "all" || resources === answer)) {
      setResources(null);
      resourceToggle.current?.focus({ preventScroll: true });
    } else {
      setResources(answer);
    }
  }
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const latest = turns.at(-1)?.id;
  useLayoutEffect(() => {
    const list = log.current;
    if (!list) return;
    const last = list.lastElementChild;
    // Keep the start of a long answer visible without scrolling the outer page.
    if (last instanceof HTMLElement && last.tagName === "ARTICLE") {
      list.scrollTop = last.offsetTop - 12;
    } else {
      list.scrollTop = list.scrollHeight;
    }
  }, [latest, pending]);
  function link(key: string) {
    window.history.replaceState(
      null,
      "",
      location.pathname + (key ? "#" + key : ""),
    );
  }
  function reset(key: string, rows: Turn[], notifications = false) {
    setResources(null);
    setHistoryDrawer(false);
    select(key);
    setTurns(rows);
    hasMore(rows.length === 50);
    write("");
    remember(undefined);
    toggle(notifications);
    link(key);
    login("");
    fail("");
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(message(e));
      if (e instanceof ApiError && e.status === 401) login(location.hash);
    } finally {
      setBusy(false);
      show("");
    }
  }
  async function open(c: Thread) {
    await run(async () => {
      const rows = await api<Turn[]>(base + "/" + c.id + "/messages");
      reset(c.id, rows, c.notify);
    });
  }
  useEffect(() => {
    const key = location.hash.slice(1);
    if (!/^[a-f0-9-]{36}$/.test(key)) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setBusy(true);
      try {
        const rows = await api<Turn[]>(base + "/" + key + "/messages");
        if (active) {
          select(key);
          setTurns(rows);
          hasMore(rows.length === 50);
        }
      } catch (e) {
        if (active) {
          fail(message(e));
          if (!bot.authenticated) login("#" + key);
        }
      } finally {
        if (active) setBusy(false);
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [base, bot.authenticated]);
  const notifications =
    history.data?.find((c) => c.id === thread)?.notify ?? notify;
  async function submit(question: string) {
    if (!question.trim() || busy || suspended) return;
    setHistoryDrawer(false);
    if (!wide) setResources(null);
    if (!overlay) input.current?.focus({ preventScroll: true });
    await run(async () => {
      show(question);
      let key = thread;
      if (!key) {
        const c = await api<Thread>(base, { notify });
        key = c.id;
        select(key);
        link(key);
        page(0);
      }
      const request =
        retry?.question === question && retry.thread === key
          ? retry.key
          : submissionKey();
      remember({ thread: key, key: request, question });
      const result = await api<Turn>(
        base + "/" + key + "/messages",
        { content: question, idempotency_key: request },
        "POST",
        180000,
      );
      setTurns((old) =>
        old.some((t) => t.id === result.id)
          ? old
          : [
              ...old,
              {
                id: request,
                created_at: result.created_at,
                content: question,
                role: "user",
                citations: [],
                response_type: "QUESTION",
              },
              result,
            ],
      );
      show("");
      if (question === text) write("");
      remember(undefined);
      history.refresh();
      if (result.response_type === "BLOCK") {
        const info = await api<Identity>("api/v1/shared/" + id);
        block(info.suspended_until);
      }
    });
  }
  async function copy(t: Turn) {
    try {
      await navigator.clipboard.writeText(t.content);
      mark(t.id);
      setTimeout(() => mark(""), 1800);
    } catch {
      fail("Select the answer text to copy it manually.");
    }
  }
  const description = bot.welcome_message.trim();
  return (
    <main
      className={s.room}
      data-welcome={welcome}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        if (resources) toggleResources();
        else if (showHistory) toggleHistory();
      }}
    >
      <header>
        <button
          ref={historyToggle}
          onClick={toggleHistory}
          aria-label="Conversation history"
          aria-controls="chat-history"
          aria-expanded={showHistory}
          title="Chat history"
        >
          <PanelLeft />
        </button>
        <Avatar bot={bot} />
        <div className={s.identity}>
          <h1 title={bot.name}>{bot.name}</h1>
          <span data-inactive={!!suspended}>
            {suspended ? "Access suspended" : "Online"}
          </span>
        </div>
        <button
          ref={resourceToggle}
          onClick={() => toggleResources()}
          aria-label="Resources"
          aria-controls="chat-resources"
          aria-expanded={!!resources}
        >
          <PanelRight />
          <span>Resources</span>
        </button>
        <button
          disabled={busy}
          onClick={() => {
            reset("", []);
            input.current?.focus();
          }}
          aria-label="New conversation"
        >
          <Plus />
          <span>New chat</span>
        </button>
      </header>
      {overlay && (
        <div
          className={s.shade}
          onClick={() => (resources ? toggleResources() : toggleHistory())}
        />
      )}
      {showHistory && (
        <aside
          id="chat-history"
          aria-label="Chat history"
          className={s.history}
        >
          <div className={s.panelTitle}>
            <h2>Chat history</h2>
            <button
              autoFocus={overlay}
              aria-label="Close history"
              onClick={toggleHistory}
            >
              <X />
            </button>
          </div>
          <label className={s.search}>
            <Search size={16} />
            <input
              type="search"
              aria-label="Search chats on this page"
              placeholder="Search chats"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
          {history.error ? (
            <p role="alert">
              {history.error} <button onClick={history.refresh}>Retry</button>
            </p>
          ) : !chats ? (
            <p>Loading…</p>
          ) : !chats.length ? (
            <p>
              {filter
                ? "No matches on this page."
                : "No conversations here yet."}
            </p>
          ) : (
            chats.map((c, i) => (
              <Fragment key={c.id}>
                {(!i ||
                  dayLabel(c.updated_at) !==
                    dayLabel(chats[i - 1].updated_at)) && (
                  <h3>{dayLabel(c.updated_at)}</h3>
                )}
                <button
                  className={s.thread}
                  disabled={busy}
                  aria-current={thread === c.id}
                  title={c.title}
                  onClick={() => open(c)}
                >
                  <MessageSquare />
                  <span>{c.title || "New chat"}</span>
                </button>
              </Fragment>
            ))
          )}
          <div className={s.pages}>
            {skip > 0 && <button onClick={() => page(skip - 30)}>Newer</button>}
            {history.data?.length === 30 && (
              <button onClick={() => page(skip + 30)}>Older</button>
            )}
          </div>
          <div className={s.signature}>
            <Logo /> ShadowByte AI
          </div>
        </aside>
      )}
      {resources && (
        <aside
          id="chat-resources"
          aria-label="Resources"
          className={s.resources}
        >
          <div className={s.panelTitle}>
            <h2>
              {/\badmissions?\b/i.test(bot.name)
                ? "Admissions guide"
                : "Resources"}
            </h2>
            <button
              autoFocus={overlay}
              aria-label="Close resources"
              onClick={() => toggleResources()}
            >
              <X />
            </button>
          </div>
          <Image
            src="/university-guide.png"
            alt=""
            width={1817}
            height={866}
            sizes="320px"
          />
          <h3>
            {resources === "all"
              ? "Sources in this chat"
              : "Sources for this answer"}
          </h3>
          {!sources.length && (
            <p>Sources will appear here when an answer cites a document.</p>
          )}
          {sources.map((source) => (
            <button
              key={source.chunk_id}
              className={s.source}
              onClick={() => {
                if (!wide) setResources(null);
                requestAnimationFrame(() => {
                  const answer = document.getElementById(
                    "answer-" + source.answer,
                  );
                  answer?.focus({ preventScroll: true });
                  answer?.scrollIntoView({ block: "center" });
                });
              }}
            >
              <BookOpen />
              <span>
                {source.title}
                {source.page != null && <small>Page {source.page}</small>}
              </span>
              <ArrowUpRight />
            </button>
          ))}
          {resources !== "all" && (
            <button
              className={s.allSources}
              onClick={() => setResources("all")}
            >
              All chat sources
            </button>
          )}
          {!!bot.starters.length && <h3>Suggested questions</h3>}
          {bot.starters.map((q, i) => (
            <button
              className={s.suggestion}
              key={i}
              disabled={busy || !!suspended}
              onClick={() => submit(q)}
            >
              {q}
            </button>
          ))}
        </aside>
      )}
      <div
        className={s.log}
        ref={log}
        role="log"
        aria-label="Conversation"
        inert={overlay}
      >
        {more && (
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                const rows = await api<Turn[]>(
                  base + "/" + thread + "/messages?offset=" + turns.length,
                );
                setTurns([...rows, ...turns]);
                hasMore(rows.length === 50);
              })
            }
          >
            Earlier messages
          </button>
        )}
        {turns.map((t, i) => (
          <Fragment key={t.id}>
            {(!i ||
              dayLabel(t.created_at) !== dayLabel(turns[i - 1].created_at)) && (
              <div className={s.day}>{dayLabel(t.created_at)}</div>
            )}
            {t.role === "user" ? (
              <p className={s.question}>{t.content}</p>
            ) : (
              <article
                aria-label={bot.name}
                id={"answer-" + t.id}
                tabIndex={-1}
              >
                <Avatar bot={bot} />
                <div className={s.bubble}>
                  {[
                    "PRIVATE_REPLY",
                    "APPROVED_REPLY",
                    "REVIEW_CLARIFY",
                    "REVIEW_DECLINED",
                  ].includes(t.response_type) && (
                    <strong className={s.team}>Team reply</strong>
                  )}
                  <p>
                    {t.content
                      .split(/(\*\*[^*\n]+\*\*)/g)
                      .map((part, index) =>
                        index % 2 ? (
                          <strong key={index}>{part.slice(2, -2)}</strong>
                        ) : (
                          part
                        ),
                      )}
                  </p>
                </div>
                <div className={s.actions}>
                  <button onClick={() => copy(t)}>
                    {copied === t.id ? <Check /> : <Copy />}
                    {copied === t.id ? "Copied" : "Copy"}
                  </button>
                  {turns[i - 1]?.role === "user" && (
                    <button
                      disabled={busy || !!suspended}
                      onClick={() => submit(turns[i - 1].content)}
                    >
                      <RotateCcw />
                      Retry
                    </button>
                  )}
                  {t.citations.length > 0 && (
                    <button
                      title="View sources"
                      aria-label="View sources"
                      aria-controls="chat-resources"
                      aria-expanded={resources === t.id}
                      onClick={() => toggleResources(t.id)}
                    >
                      <BookOpen />
                    </button>
                  )}
                </div>
              </article>
            )}
          </Fragment>
        ))}
        {pending && (
          <>
            <p className={s.question}>{pending}</p>
            <div role="status" className={s.processing}>
              Checking your question <i />
              <i />
              <i />
            </div>
          </>
        )}
      </div>
      <footer inert={overlay}>
        {welcome && (
          <section className={s.intro}>
            <Image
              src="/dove-orbit.png"
              width={1774}
              height={887}
              sizes="(max-width: 720px) 94vw, 680px"
              loading="eager"
              alt=""
            />
            <h2>How can I help you today?</h2>
            {description &&
              !/^how can i help you( today)?\??$/i.test(description) && (
                <p>{description}</p>
              )}
          </section>
        )}
        {error && (
          <div role="alert">
            {error}{" "}
            {retry && (
              <button onClick={() => submit(retry.question)}>Try again</button>
            )}
          </div>
        )}
        {signin && (
          <a
            target="_top"
            href={
              "/organization/sign-in?chat=" + encodeURIComponent(id + signin)
            }
          >
            Sign in to view this conversation
          </a>
        )}
        {suspended && (
          <p role="alert">
            Access suspended until {new Date(suspended).toLocaleDateString()}.
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit(text);
          }}
        >
          <textarea
            ref={input}
            rows={1}
            placeholder={
              /\badmissions?\b/i.test(bot.name)
                ? "Ask about admissions…"
                : "Ask a question…"
            }
            aria-label="Message"
            value={pending === text ? "" : text}
            readOnly={busy}
            disabled={!!suspended}
            onChange={(e) => write(e.target.value)}
            maxLength={2000}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void submit(text);
              }
            }}
          />
          <button
            aria-label="Send message"
            disabled={!text.trim() || busy || !!suspended}
          >
            <Send />
          </button>
        </form>
        {welcome && bot.starters.length > 0 && (
          <div className={s.starters}>
            {bot.starters.map((q, i) => {
              const Icon = starterIcon(q);
              return (
                <button
                  key={i}
                  disabled={busy || !!suspended}
                  onClick={() => submit(q)}
                >
                  <Icon aria-hidden="true" />
                  {q}
                </button>
              );
            })}
          </div>
        )}
        <div className={s.options}>
          {!bot.authenticated && bot.email_enabled && !thread ? (
            <a href={"/organization/sign-in?chat=" + id} target="_top">
              Sign in for email updates
            </a>
          ) : bot.notifications_available ? (
            <label>
              <input
                type="checkbox"
                checked={notifications}
                disabled={busy}
                onChange={(e) => {
                  const value = e.target.checked;
                  void run(async () => {
                    if (thread) {
                      await api(
                        base + "/" + thread,
                        { notify: value },
                        "PATCH",
                      );
                      history.refresh();
                    }
                    toggle(value);
                  });
                }}
              />{" "}
              Email me when the team replies
            </label>
          ) : !bot.authenticated ? (
            <small>Guest history stays in this browser</small>
          ) : null}
          {thread && (
            <button
              onClick={() =>
                run(async () => {
                  const rows = await api<Turn[]>(
                    base + "/" + thread + "/messages",
                  );
                  setTurns(rows);
                  hasMore(rows.length === 50);
                })
              }
              disabled={busy}
            >
              <RefreshCw />
              Check replies
            </button>
          )}
        </div>
        <div className={s.brand}>
          <Logo /> Powered by ShadowByte AI
        </div>
      </footer>
    </main>
  );
}
