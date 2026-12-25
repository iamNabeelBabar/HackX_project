"use client";
import { useEffect, useState, useRef } from "react";
import { useParams } from "next/navigation";
import {
  ArrowUp,
  BookOpen,
  Bot,
  Check,
  Copy,
  History,
  LockKeyhole,
  Clock3,
  Plus,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import { api, message, ApiError } from "../../api-client";
import { useResource } from "../../account";
import s from "./chat.module.css";

type Identity = {
  name: string;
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
  content: string;
  role: "assistant" | "user";
  response_type: string;
  citations: { chunk_id: string; title: string; page: number | null }[];
};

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
  const drawer = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const latest = turns.at(-1)?.id;
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [latest, pending]);
  function link(key: string) {
    window.history.replaceState(
      null,
      "",
      location.pathname + (key ? "#" + key : ""),
    );
  }
  function reset(key: string, rows: Turn[], notifications = false) {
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
    drawer.current?.close();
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
                content: question,
                role: "user",
                citations: [],
                response_type: "QUESTION",
              },
              result,
            ],
      );
      write("");
      remember(undefined);
      history.refresh();
      if (result.response_type === "BLOCK") {
        const info = await api<Identity>("api/v1/shared/" + id);
        block(info.suspended_until);
      }
    });
    requestAnimationFrame(() => input.current?.focus());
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
  return (
    <main className={s.room}>
      <header>
        <h1>{bot.name}</h1>
        <button
          disabled={busy}
          onClick={() => {
            history.refresh();
            drawer.current?.showModal();
          }}
          aria-label="Conversation history"
        >
          <History />
          <span>History</span>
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
      <dialog
        ref={drawer}
        aria-label="Conversation history"
        className={s.history}
      >
        <div>
          <b>Conversations</b>
          <button
            aria-label="Close history"
            onClick={() => drawer.current?.close()}
          >
            <X />
          </button>
        </div>
        {history.error ? (
          <p role="alert">{history.error}</p>
        ) : !history.data ? (
          <p>Loading…</p>
        ) : !history.data.length ? (
          <p>No conversations here yet.</p>
        ) : (
          history.data.map((c) => (
            <button key={c.id} onClick={() => open(c)}>
              <span>{c.title}</span>
              <small>{new Date(c.updated_at).toLocaleString()}</small>
            </button>
          ))
        )}
        {skip > 0 && <button onClick={() => page(skip - 30)}>Newer</button>}
        {history.data?.length === 30 && (
          <button onClick={() => page(skip + 30)}>Older</button>
        )}
      </dialog>
      <div className={s.log} ref={log} role="log" aria-label="Conversation">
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
        {!turns.length && !pending && (
          <section className={s.intro}>
            <h2>{bot.name}</h2>
            <p>{bot.welcome_message}</p>
            {bot.starters.map((q, i) => (
              <button
                key={i}
                disabled={busy || !!suspended}
                onClick={() => submit(q)}
              >
                {q}
              </button>
            ))}
          </section>
        )}
        {turns.map((t, i) =>
          t.role === "user" ? (
            <p className={s.question} key={t.id}>
              {t.content}
            </p>
          ) : (
            <article key={t.id}>
              <strong>
                {[
                  "PRIVATE_REPLY",
                  "APPROVED_REPLY",
                  "REVIEW_CLARIFY",
                  "REVIEW_DECLINED",
                ].includes(t.response_type)
                  ? "Team reply"
                  : bot.name}
              </strong>
              <p>{t.content}</p>
              {t.citations.map((c) => (
                <small key={c.chunk_id}>
                  <BookOpen size={14} /> {c.title}
                  {c.page ? " · page " + c.page : ""}
                </small>
              ))}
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
              </div>
            </article>
          ),
        )}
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
      <footer>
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
            rows={2}
            placeholder="Ask a question…"
            aria-label="Message"
            value={text}
            disabled={busy || !!suspended}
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
            <ArrowUp />
          </button>
        </form>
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
          ) : (
            <small>
              {bot.authenticated
                ? "ShadowByte AI"
                : "Guest history stays in this browser"}
            </small>
          )}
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
      </footer>
    </main>
  );
}
