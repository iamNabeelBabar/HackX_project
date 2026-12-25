import { useState } from "react";
import { ArrowRight, Bot as BotIcon, BookOpen, Check, Copy, Ellipsis, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { api, message } from "../api-client";
import { useResource } from "../account";
import { root, type Bot } from "./client";
import kit from "./knowledge.module.css";
import s from "./operations.module.css";
import Instructions from "./instructions";
import Playground from "./playground";

type Workspace = "organization" | "individual";
type BotSummary = Bot & { status?: string };
export type Summary = {
  chatbots: number;
  active: number;
  conversations: number;
  answered: number;
  unanswered: number;
  rejected: number;
  knowledge: number;
  tokens: number;
  cost: string | null;
};
type Gap = {
  id: string;
  question: string;
  original: string;
  reason: string;
  answer: string;
  created_at: string;
  status: string;
};
type Rejection = {
  id: string;
  question: string;
  reason: string;
  created_at: string;
  qualifying: boolean;
  warnings: number;
  suspended_until: string | null;
  access_id: string;
};
const label = (key: string) => key.toLowerCase().replaceAll("_", " ");

export function Metrics({ workspace }: { workspace: Workspace | "platform" }) {
  const { data, error, refresh } = useResource<Summary>(
    "api/v1/dashboard?workspace=" + workspace,
    30000,
  );
  if (error)
    return (
      <div role="alert">
        {error} <button onClick={refresh}>Retry</button>
      </div>
    );
  if (!data) return <p>Loading workspace totals…</p>;
  return <MetricTotals data={data} />;
}

export function MetricTotals({ data }: { data: Summary }) {
  const values = {
    "Total chatbots": data.chatbots,
    "Active chatbots": data.active,
    Conversations: data.conversations,
    "Answered questions": data.answered,
    "Unanswered questions": data.unanswered,
    "Rejected questions": data.rejected,
    "Knowledge resources": data.knowledge,
    "AI tokens": data.tokens,
    "Estimated cost":
      data.cost === null
        ? "Unavailable"
        : "$" +
          Number(data.cost).toLocaleString("en-US", {
            maximumFractionDigits: 8,
            minimumFractionDigits: 2,
          }),
  };
  return (
    <section>
      <dl className={s.metrics}>
        {Object.entries(values).map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value.toLocaleString()}</dd>
          </div>
        ))}
      </dl>
      <p className={s.caption}>
        Conversation totals exclude playground tests. AI usage includes tests
        and indexing.{" "}
        {data.cost === null && "Some calls have no pricing or reported usage."}
      </p>
    </section>
  );
}

function Editor({
  row,
  path,
  refresh,
}: {
  row: Gap;
  path: string;
  refresh: () => void;
}) {
  const [question, setQuestion] = useState(row.question);
  const [answer, setAnswer] = useState(row.answer);
  const [busy, setBusy] = useState("");
  const [error, fail] = useState("");
  const [feedback, tell] = useState("");
  async function act(action: string) {
    if (
      action === "REJECT" &&
      !confirm(
        "Close this question and send a standard decline message? Your draft will not be sent.",
      )
    )
      return;
    if (
      action === "CLARIFY" &&
      !confirm("Send this follow-up question in the original conversation?")
    )
      return;
    if (
      action === "PUBLISH" &&
      !confirm(
        "Approve this question and answer for everyone who can use the chatbot?",
      )
    )
      return;
    if (
      action === "PRIVATE" &&
      !confirm("Send this answer only to the original conversation?")
    )
      return;
    setBusy(action);
    fail("");
    tell("");
    try {
      if (action === "RETRY") {
        await api(path + "/" + row.id + "/retry", {});
        refresh();
        return;
      }
      const result = await api<Gap>(
        path + "/" + row.id,
        action === "REJECT" ? { action } : { action, question, answer },
        "POST",
        90000,
      );
      setAnswer(result.answer);
      if (action === "IMPROVE")
        tell("Wording updated. Review the answer before sending.");
      else {
        tell(
          action === "SAVE"
            ? "Draft saved"
            : action === "PRIVATE"
              ? "Private reply sent"
              : action === "CLARIFY"
                ? "Follow-up question sent"
                : action === "REJECT"
                  ? "Question declined"
                  : "Indexing approved answer…",
        );
        refresh();
      }
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy("");
    }
  }
  const editable = ["OPEN", "REVIEW"].includes(row.status);
  const disabled = !!busy || !question.trim() || !answer.trim();
  return (
    <article className={s.item}>
      <small>
        {new Date(row.created_at).toLocaleString()} · {label(row.reason)} ·{" "}
        {row.status}
      </small>
      <h2>{row.original}</h2>
      {editable ? (
        <>
          <label>
            Question
            <textarea
              rows={2}
              disabled={!!busy}
              value={question}
              maxLength={1000}
              onChange={(e) => setQuestion(e.target.value)}
            />
          </label>
          <label>
            Answer or follow-up question
            <textarea
              rows={4}
              disabled={!!busy}
              value={answer}
              maxLength={16000}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Write a verified answer or ask one question…"
            />
          </label>
          <div className={s.actions}>
            <button disabled={disabled} onClick={() => act("IMPROVE")}>
              <Sparkles size={15} />
              Improve wording
            </button>
            <button disabled={disabled} onClick={() => act("SAVE")}>
              Save draft
            </button>
            <button disabled={disabled} onClick={() => act("PRIVATE")}>
              Reply Privately
            </button>
            <button disabled={disabled} onClick={() => act("CLARIFY")}>
              Ask for clarification
            </button>
            <button disabled={!!busy} onClick={() => act("REJECT")}>
              Decline
            </button>
            <button
              className={kit.primary}
              disabled={disabled}
              onClick={() => act("PUBLISH")}
            >
              <BookOpen size={15} />
              Save &amp; Add to Knowledge
            </button>
          </div>
          <small>
            Follow-up questions can be up to 300 characters and must end with a
            question mark. Private replies stay in the original conversation. Shared answers
            become available after indexing.
          </small>
        </>
      ) : (
        <>
          <p>{row.answer}</p>
          {row.status === "FAILED" && (
            <button disabled={!!busy} onClick={() => act("RETRY")}>
              Retry indexing
            </button>
          )}
          {row.status === "INDEXING" && (
            <small>Waiting for the knowledge worker to finish indexing…</small>
          )}
        </>
      )}
      {error && <div role="alert">{error}</div>}
      {(busy || feedback) && (
        <small aria-live="polite">{busy ? "Working…" : feedback}</small>
      )}
    </article>
  );
}

const indexing = (rows: Gap[]) => rows.some((r) => r.status === "INDEXING");
function Queue({ bot, rejected }: { bot: string; rejected: boolean }) {
  const [offset, setOffset] = useState(0),
    [closed, toggle] = useState(false);
  const path = root + "/" + bot;
  const route =
    path +
    (rejected ? "/rejected?" : "/unanswered?closed=" + closed + "&") +
    "offset=" +
    offset;
  const gaps = useResource<Gap[]>(rejected ? null : route, 4500, indexing);
  const denied = useResource<Rejection[]>(rejected ? route : null);
  const current = rejected ? denied : gaps;
  const [failure, fail] = useState(""),
    [busy, working] = useState(false);
  async function restore(id: string) {
    working(true);
    fail("");
    try {
      await api(path + "/access/" + id + "/restore", {});
      denied.refresh();
    } catch (e) {
      fail(message(e));
    } finally {
      working(false);
    }
  }
  return (
    <>
      <div className={s.actions}>
        {!rejected && (
          <button
            onClick={() => {
              toggle(!closed);
              setOffset(0);
            }}
          >
            {closed ? "Show pending" : "Show resolved"}
          </button>
        )}
        <button disabled={current.checking} onClick={current.refresh}>
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>
      {(current.error || failure) && (
        <div role="alert">{current.error || failure}</div>
      )}
      {!current.error && !current.data && <p>Loading questions…</p>}
      {current.data?.length === 0 && (
        <p className={s.item}>
          No {rejected ? "rejected" : closed ? "resolved" : "unanswered"}{" "}
          questions here.
        </p>
      )}
      {rejected
        ? denied.data?.map((r) => (
            <article className={s.item} key={r.id}>
              <small>
                {new Date(r.created_at).toLocaleString()} · {label(r.reason)}
              </small>
              <h2>{r.question}</h2>
              <p>
                {r.qualifying ? "Qualifying violation" : "No warning issued"} ·{" "}
                {r.warnings} active warnings
              </p>
              {r.suspended_until && (
                <b>
                  Suspended until {new Date(r.suspended_until).toLocaleString()}
                </b>
              )}
              {(r.suspended_until || r.warnings > 0) && (
                <button disabled={busy} onClick={() => restore(r.access_id)}>
                  <ShieldCheck size={16} />
                  Restore access & clear warnings
                </button>
              )}
            </article>
          ))
        : gaps.data?.map((row) => (
            <Editor
              key={row.id}
              row={row}
              path={path + "/unanswered"}
              refresh={gaps.refresh}
            />
          ))}
      <div className={s.actions}>
        {offset > 0 && (
          <button onClick={() => setOffset(offset - 20)}>Previous</button>
        )}
        {current.data?.length === 20 && (
          <button onClick={() => setOffset(offset + 20)}>Next</button>
        )}
      </div>
    </>
  );
}

function AdminBot({ bot, open }: { bot: BotSummary; open: () => void }) {
  const [feedback, notify] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(bot.id);
      notify("ID copied");
    } catch {
      notify("Select the ID to copy it manually.");
    }
  }
  return (
    <article className={s.botCard}>
      <span className={s.botIcon}><BotIcon size={30} aria-hidden /></span>
      <div className={s.botInfo}>
        <div className={s.botTitle}>
          <h2>{bot.name}</h2>
          {bot.status && (
            <span data-status={bot.status}>{label(bot.status)}</span>
          )}
        </div>
        <div className={s.botId}>
          <span>Chatbot ID: {bot.id}</span>
          <button onClick={copy} aria-label={"Copy ID for " + bot.name} title="Copy chatbot ID">
            {feedback === "ID copied" ? <Check size={15} /> : <Copy size={15} />}
          </button>
        </div>
        <small role="status">{feedback}</small>
      </div>
      <button className={s.configure} onClick={open}>
        Configure, test &amp; publish <ArrowRight size={17} />
      </button>
      <details
        className={s.botMenu}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.currentTarget.open = false;
            e.currentTarget.querySelector("summary")?.focus();
          }
        }}
      >
        <summary aria-label={"More actions for " + bot.name}><Ellipsis size={20} /></summary>
        <div>
          <a href="#knowledge">Knowledge Base</a>
          <a href="#permissions">Chatbot Permissions</a>
        </div>
      </details>
    </article>
  );
}

export function Operations({
  workspace,
  view,
}: {
  workspace: Workspace;
  view: "questions" | "rejected" | "chatbots" | "instructions";
}) {
  const own = useResource<BotSummary[]>(root + "?workspace=" + workspace);
  const assigned = useResource<BotSummary[]>("api/v1/assigned-chatbots");
  const adminList = workspace === "organization" && view === "chatbots";
  const [selected, choose] = useState("");
  const bots = [
    ...(own.data ?? []),
    ...(assigned.data ?? []).filter(
      (b) => !own.data?.some((item) => item.id === b.id),
    ),
  ];
  const bot = bots.find((b) => b.id === selected) ?? bots[0];
  if (view === "chatbots" && selected && bot)
    return (
      <Playground
        backLabel="My Chatbots"
        id={bot.id}
        key={bot.id}
        back={() => {
          choose("");
          own.refresh();
        }}
        organization={
          workspace === "organization" &&
          !!own.data?.some((b) => b.id === selected)
        }
      />
    );
  return (
    <div className={kit.base}>
      {adminList ? (
        <div className={s.botHeading}>
          <h1>My Chatbots {own.data && assigned.data && <span>{bots.length}</span>}</h1>
          <p>Manage, test, and publish your organization’s chatbots.</p>
        </div>
      ) : <h1>
        {view === "instructions"
          ? "Chatbot Instructions"
          : view === "questions"
            ? "Unanswered Questions"
            : view === "rejected"
              ? "Rejected Questions"
              : "My Chatbots"}
      </h1>}
      {own.error || assigned.error ? (
        <div role="alert">
          {own.error || assigned.error}{" "}
          <button
            onClick={() => {
              own.refresh();
              assigned.refresh();
            }}
          >
            Retry
          </button>
        </div>
      ) : !own.data || !assigned.data ? (
        <p>Loading chatbots…</p>
      ) : !bot ? (
        <p>Create a chatbot in Knowledge Base to get started.</p>
      ) : view === "instructions" ? (
        <Instructions bots={bots} />
      ) : adminList ? (
        bots.map((b) => <AdminBot key={b.id} bot={b} open={() => choose(b.id)} />)
      ) : view === "chatbots" ? (
        bots.map((b) => (
          <article className={s.item} key={b.id}>
            <h2>{b.name}</h2>
            <small>Chatbot ID · {b.id}</small>
            <button onClick={() => choose(b.id)}>
              Configure, test & publish
            </button>
          </article>
        ))
      ) : (
        <>
          <select
            aria-label="Chatbot"
            value={bot.id}
            onChange={(e) => choose(e.target.value)}
          >
            {bots.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <Queue
            key={view + bot.id}
            bot={bot.id}
            rejected={view === "rejected"}
          />
        </>
      )}
    </div>
  );
}
