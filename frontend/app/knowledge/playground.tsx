import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUp,
  Save,
  Pause,
  Send,
  Radio,
  ChartNoAxesColumn,
  ChevronDown,
  FlaskConical,
  Plus,
  BookOpen,
} from "lucide-react";
import { api, message } from "../api-client";
import { useResource } from "../account";
import { root } from "./client";
import Configuration, { type Config } from "./configuration";
import { visibility } from "./visibility";
import { Publication } from "./publication";
import kit from "./knowledge.module.css";
import s from "./playground.module.css";

type Source = {
  title: string;
  page: number | null;
  version: number;
  chunk_id: string;
};
type Turn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Source[];
};
type Conversation = { id: string; title: string; updated_at: string };
type Report = {
  sources: (Source & { score: number })[];
  intent: string | null;
  policy_decision: string;
  evidence_status: string | null;
  validation: string;
  validation_issue?: string | null;
  cost: string | null;
  input_tokens: number;
  output_tokens: number;
  embedding_tokens: number;
  latency_ms: number;
  fallback_reason: string | null;
  requests: number;
};
const base = "api/v1/conversations/";
function Insights({
  id,
  cfg,
  path,
}: {
  id?: string;
  cfg: Config;
  path: string;
}) {
  const {
    data: r,
    error,
    refresh,
  } = useResource<Report>(id ? "api/v1/messages/" + id + "/insights" : null);
  return (
    <aside id="response-insights" className={s.insights}>
      <div className={s.group}>
        <h2 className={s.row}>
          <Radio size={17} />
          Access & sharing
        </h2>
        <p>{visibility[cfg.visibility].description}</p>
        <Publication key={cfg.status + cfg.visibility} path={path} />
        <dl>
          <div>
            <dt>Sources in replies</dt>
            <dd>{cfg.show_citations ? "Visible" : "Hidden"}</dd>
          </div>
          <div>
            <dt>Response tone</dt>
            <dd>{cfg.tone}</dd>
          </div>
        </dl>
      </div>
      <details className={s.group} open>
        <summary>
          <ChartNoAxesColumn size={17} />
          Response insights
          <ChevronDown size={14} />
        </summary>
        {error ? (
          <div role="alert">
            {error}
            <button onClick={refresh}>Retry</button>
          </div>
        ) : !r ? (
          <p>
            {id
              ? "Loading insights…"
              : "Send a test message to inspect the response."}
          </p>
        ) : (
          <>
            <dl>
              {Object.entries({
                Intent: r.intent,
                Policy: r.policy_decision,
                Evidence: r.evidence_status,
                Validation: r.validation,
                Fallback: r.fallback_reason,
                Requests: r.requests,
                "Input tokens": r.input_tokens,
                "Output tokens": r.output_tokens,
                "Embedding tokens": r.embedding_tokens,
                "Est. cost":
                  r.cost === null
                    ? "Unavailable"
                    : "$" + Number(r.cost).toFixed(8),
                Latency: r.latency_ms + " ms",
              }).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{String(v ?? "—").replaceAll("_", " ")}</dd>
                </div>
              ))}
            </dl>
            {r.validation_issue && (
              <p>Verification feedback — {r.validation_issue}</p>
            )}
            <b>Retrieved sources</b>
            {r.sources.length === 0 ? (
              <small>No passages used</small>
            ) : (
              r.sources.map((p) => (
                <article key={p.chunk_id}>
                  {p.title}
                  <small>
                    v{p.version}
                    {p.page ? " · p. " + p.page : ""} · cosine{" "}
                    {p.score.toFixed(3)}
                  </small>
                </article>
              ))
            )}
          </>
        )}
      </details>
    </aside>
  );
}

function Chat({ path, cfg }: { path: string; cfg: Config }) {
  const [page, setPage] = useState(0);
  const list = useResource<Conversation[]>(
    path + "/conversations?offset=" + page,
  );
  const [active, select] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [more, showMore] = useState(false);
  const [focus, inspect] = useState("");
  const [text, write] = useState("");
  const [failure, fail] = useState("");
  const [pending, send] = useState("");
  const [busy, working] = useState(false);
  const [retry, setRetry] = useState<{
    content: string;
    id: string;
    key: string;
  }>();
  const log = useRef<HTMLDivElement>(null);
  const latest = turns.at(-1)?.id;
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [latest, pending]);
  async function run(fn: () => Promise<unknown>) {
    working(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(message(e));
    } finally {
      working(false);
      send("");
    }
  }
  function reset(id: string, items: Turn[] = []) {
    select(id);
    inspect("");
    setTurns(items);
    showMore(items.length === 50);
    write("");
    setRetry(undefined);
  }
  async function start() {
    const row = await api<Conversation>(path + "/conversations", {});
    reset(row.id);
    setPage(0);
    list.refresh();
    return row.id;
  }
  async function load(id: string, older = false) {
    const rows = await api<Turn[]>(
      base + id + "/messages?offset=" + (older ? turns.length : 0),
    );
    if (!older) reset(id, rows);
    else {
      setTurns([...rows, ...turns]);
      showMore(rows.length === 50);
    }
  }
  async function submit(content: string) {
    if (!content.trim() || busy) return;
    await run(async () => {
      const id = active || (await start());
      send(content);
      write(content);
      const userKey =
        retry?.content === content && retry.id === id
          ? retry.key
          : crypto.randomUUID();
      setRetry({ content, id, key: userKey });
      const answer = await api<Turn>(
        path + "/playground/messages",
        { conversation_id: id, content, idempotency_key: userKey },
        "POST",
        180000,
      );
      setRetry(undefined);
      setTurns((old) => [
        ...old,
        { id: userKey, content, role: "user", citations: [] },
        answer,
      ]);
      write("");
      inspect(answer.id);
      list.refresh();
    });
  }
  async function modify(action: "Rename" | "Clear" | "Delete") {
    if (action === "Rename") {
      const title = prompt(
        "Conversation title",
        list.data?.find((r) => r.id === active)?.title,
      );
      if (!title?.trim()) return;
      await api(base + active, { title }, "PATCH");
    } else {
      if (!confirm(action + " this private test and its unanswered questions?"))
        return;
      await api(
        base + active + (action === "Clear" ? "/messages" : ""),
        undefined,
        "DELETE",
      );
      reset(action === "Clear" ? active : "");
    }
    list.refresh();
  }
  const paused = ["PAUSED", "ARCHIVED"].includes(cfg.status);
  return (
    <>
      <section className={s.chat}>
        <div className={s.row}>
          <select
            aria-label="Test history"
            value={active}
            disabled={busy}
            onChange={(e) => {
              const id = e.target.value;
              if (id) void run(() => load(id));
              else reset("");
            }}
          >
            <option value="">Test history</option>
            {list.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} · {new Date(c.updated_at).toLocaleString()}
              </option>
            ))}
          </select>
          <button disabled={busy} onClick={() => run(start)}>
            <Plus size={15} />
            New chat
          </button>
        </div>
        {list.error && (
          <div role="alert">
            {list.error}
            <button onClick={list.refresh}>Reload</button>
          </div>
        )}
        <div className={s.tools}>
          {page > 0 && (
            <button
              onClick={() => {
                reset("");
                setPage(page - 30);
              }}
              disabled={busy}
            >
              Newer chats
            </button>
          )}
          {list.data?.length === 30 && (
            <button
              onClick={() => {
                reset("");
                setPage(page + 30);
              }}
              disabled={busy}
            >
              Older chats
            </button>
          )}
          {active &&
            (["Rename", "Clear", "Delete"] as const).map((a) => (
              <button
                key={a}
                disabled={busy}
                onClick={() => run(() => modify(a))}
              >
                {a}
              </button>
            ))}
        </div>
        <div ref={log} className={s.log} role="log" aria-label="Test messages">
          {more && (
            <button
              disabled={busy}
              onClick={() => run(() => load(active, true))}
            >
              Earlier messages
            </button>
          )}
          {!turns.length && !pending && (
            <div className={s.welcome}>
              <div className={s.badge}>
                <FlaskConical size={14} />
                Private preview
              </div>
              <h2>{cfg.name}</h2>
              <p>{cfg.welcome_message}</p>
              {cfg.starters.map((q, i) => (
                <button
                  key={i}
                  disabled={busy || paused}
                  onClick={() => submit(q)}
                >
                  {q}
                </button>
              ))}
            </div>
          )}
          {turns.map((t) => (
            <div key={t.id} className={t.role === "user" ? s.user : s.answer}>
              <small>{t.role === "user" ? "You" : cfg.name}</small>
              <div>{t.content}</div>
              {t.citations.map((c) => (
                <small key={c.chunk_id}>
                  <BookOpen size={13} /> {c.title} · v{c.version}
                  {c.page ? " · p. " + c.page : ""}
                </small>
              ))}
              {t.role === "assistant" && (
                <button
                  aria-pressed={(focus || latest) === t.id}
                  onClick={() => {
                    inspect(t.id);
                    const panel = document.getElementById("response-insights");
                    if (panel) {
                      const detail = panel.querySelector("details");
                      if (detail) detail.open = true;
                      detail?.scrollIntoView({ block: "nearest" });
                    }
                  }}
                >
                  Insights
                </button>
              )}
            </div>
          ))}
          {pending && (
            <>
              <div className={s.user}>{pending}</div>
              <p>Checking your question…</p>
            </>
          )}
        </div>
        {failure && <div role="alert">{failure}</div>}
        {paused && <div role="alert">Set the status to Testing to resume.</div>}
        <form
          className={s.composer}
          onSubmit={(e) => {
            e.preventDefault();
            void submit(text);
          }}
        >
          <textarea
            aria-label="Test message"
            placeholder="Ask a test question…"
            rows={2}
            value={text}
            maxLength={2000}
            disabled={busy || paused}
            onChange={(e) => write(e.target.value)}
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
            disabled={busy || paused || !text.trim()}
            aria-label="Send message"
            className={kit.primary}
          >
            <ArrowUp size={18} />
          </button>
        </form>
        <small>Private test · AI requests count toward usage.</small>
      </section>
      <Insights id={focus || latest} cfg={cfg} path={path} />
    </>
  );
}

export default function Playground({
  id,
  back,
  organization,
  backLabel = "Knowledge Base",
}: {
  id: string;
  back: () => void;
  organization: boolean;
  backLabel?: string;
}) {
  const path = root + "/" + id;
  const config = useResource<Config>(path + "/configuration");
  const [busy, working] = useState(false);
  const [draftTitle, previewTitle] = useState<string>();
  const [notice, setNotice] = useState({ text: "", failed: false });
  function feedback(text: string, failed = false) {
    setNotice({ text, failed });
  }
  const cfg = config.data;
  const live = cfg?.status === "PUBLISHED";
  return (
    <div className={kit.base + " " + s.studio}>
      <div className={s.top}>
        <div className={s.heading}>
          <div className={s.row}>
            <button className={s.back} onClick={back}>
              <ArrowLeft size={15} />
              {backLabel}
            </button>
            {!notice.failed && (
              <span aria-live="polite" className={s.feedback}>
                {notice.text}
              </span>
            )}
          </div>
          <div className={s.row}>
            <h1>Configure & publish</h1>
            {cfg && (
              <span className={s.state} data-live={live}>
                {cfg.status.toLowerCase().replaceAll("_", " ")}
              </span>
            )}
          </div>
        </div>
        {cfg && (
          <div className={s.actions}>
            <button
              form="chatbot-configuration"
              disabled={busy}
              className={live ? kit.primary : ""}
            >
              <Save size={16} />
              {busy ? "Saving…" : "Save changes"}
            </button>
            <button
              form="chatbot-configuration"
              disabled={busy}
              className={live ? s.pause : kit.primary}
              value={live ? "PAUSED" : "PUBLISHED"}
            >
              {live ? <Pause size={15} /> : <Send size={15} />}
              {live
                ? "Pause chatbot"
                : cfg.status === "PAUSED"
                  ? "Reactivate chatbot"
                  : "Publish chatbot"}
            </button>
          </div>
        )}
      </div>
      {notice.failed && (
        <div role="alert" className={s.feedback}>
          {notice.text}
        </div>
      )}
      {config.error ? (
        <div role="alert">
          {config.error}
          <button onClick={config.refresh}>Retry</button>
        </div>
      ) : !config.data ? (
        <p>Loading configuration…</p>
      ) : (
        <div className={s.layout}>
          <Configuration
            key={config.data.visibility}
            cfg={config.data}
            busy={busy}
            working={working}
            feedback={feedback}
            previewTitle={previewTitle}
            organization={organization}
            path={path}
            refresh={config.refresh}
          />
          <Chat
            path={path}
            cfg={{
              ...config.data,
              name: draftTitle?.trim() || config.data.name,
            }}
          />
        </div>
      )}
    </div>
  );
}
