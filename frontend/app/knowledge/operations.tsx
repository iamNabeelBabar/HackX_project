import { useState } from "react";
import { ArrowRight, Bot as BotIcon, Check, Copy, Ellipsis, RefreshCw, ShieldCheck } from "lucide-react";
import { api, message } from "../api-client";
import { useResource } from "../account";
import { root, type Bot } from "./client";
import kit from "./knowledge.module.css";
import s from "./operations.module.css";
import Inbox from "./inbox";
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

function Queue({ bot }: { bot: string }) {
  const [offset, setOffset] = useState(0);
  const path = root + "/" + bot;
  const current = useResource<Rejection[]>(path + "/rejected?offset=" + offset);
  const [failure, fail] = useState(""),
    [busy, working] = useState(false);
  async function restore(id: string) {
    working(true);
    fail("");
    try {
      await api(path + "/access/" + id + "/restore", {});
      current.refresh();
    } catch (e) {
      fail(message(e));
    } finally {
      working(false);
    }
  }
  return (
    <>
      <div className={s.actions}>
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
          No rejected questions here.
        </p>
      )}
      {current.data?.map((r) => (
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
  if (view === "questions" && bot && own.data && assigned.data && !own.error && !assigned.error)
    return <Inbox
        key={bot.id}
        bot={bot}
        bots={bots}
        choose={choose}
        canManage={own.data.some((item) => item.id === bot.id)}
      />;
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
          />
        </>
      )}
    </div>
  );
}
