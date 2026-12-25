"use client";
import { useState } from "react";
import { BarChart3, CalendarDays, RefreshCw } from "lucide-react";
import { useResource } from "../account";
import { cost, dates, displayDate, type Bot } from "./client";
import { Pages } from "./faq-review";
import s from "./knowledge.module.css";
import a from "./intelligence.module.css";

type Group = {
  label: string;
  tokens: number;
  cost: string | null;
  requests: number;
};
type Entry = {
  id: string;
  chatbot: string;
  operation: string;
  model_name: string;
  input_tokens: number;
  output_tokens: number;
  cached_input_tokens: number;
  estimated_cost_usd: string | null;
  usage_source: string;
  created_at: string;
  status: string;
  duration_ms: number | null;
};
type Report = {
  summary: {
    tokens: number;
    input_tokens: number;
    output_tokens: number;
    cached_input_tokens: number;
    requests: number;
    cost: string | null;
    embedding_tokens: number;
    unpriced: number;
    estimated: number;
    documents: number;
    generated: number;
  };
  daily: Group[];
  by_operation: Group[];
  by_model: Group[];
  by_chatbot: Group[];
  history: Entry[];
  models: string[];
  operations: string[];
  chatbots: Bot[];
};
function readable(key: string) {
  return key
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/\b\w/g, (l) => l.toUpperCase())
    .replace("Faq ", "FAQ ");
}
function Chart({
  title,
  data,
  metric,
}: {
  title: string;
  data: Group[];
  metric: "cost" | "tokens";
}) {
  const maximum = Math.max(...data.map((d) => Number(d[metric])), 0);
  return (
    <section className={a.panel}>
      <h3>{title}</h3>
      {!data.length ? (
        <p>No requests in this period.</p>
      ) : (
        <div className={a.plot} role="list" aria-label={title}>
          {data.map((row, index) => {
            const value = row[metric],
              amount = Number(value);
            const label = title.startsWith("Daily")
              ? displayDate(row.label + "T12:00:00")
              : title.includes("operation")
                ? readable(row.label)
                : row.label;
            return (
              <div role="listitem" key={row.label + index}>
                <div className={s.line}>
                  <span>{label}</span>
                  <b>
                    {metric === "cost"
                      ? cost(row.cost)
                      : row.tokens.toLocaleString()}
                  </b>
                </div>
                <div className={a.track}>
                  <div
                    style={{
                      width: (maximum ? (100 * amount) / maximum : 0) + "%",
                    }}
                    data-type={metric}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
type Workspace = "individual" | "organization" | "platform";
export default function AIUsage({ workspace }: { workspace: Workspace }) {
  const [range, setRange] = useState("Last 30 Days"),
    [span, setSpan] = useState(() => dates("Last 30 Days"));
  const [bot, choose] = useState(""),
    [model, setModel] = useState(""),
    [operation, setOperation] = useState(""),
    [page, setPage] = useState(1);
  const bad =
    range === "Custom Date Range" &&
    (!span.start || !span.end || span.end < span.start);
  const params = new URLSearchParams({
    workspace,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    page: String(page),
    size: "15",
  });
  if (!bad && span.start && span.end) {
    params.set("start", span.start);
    params.set("end", span.end);
  }
  if (bot) params.set("chatbot_id", bot);
  if (model) params.set("model", model);
  if (operation) params.set("operation", operation);
  const result = useResource<Report>(bad ? null : "api/v1/ai-usage?" + params.toString());
  const data = result.data,
    summary = data?.summary,
    options = data ?? result.previous;
  const cards =
    summary &&
    ([
      ["Total tokens", summary.tokens],
      ["Input tokens", summary.input_tokens],
      ["Output tokens", summary.output_tokens],
      ["Embedding tokens", summary.embedding_tokens],
      ["AI requests", summary.requests],
      ["Estimated cost", cost(summary.cost)],
      ["FAQs generated", summary.generated],
      ["Documents processed", summary.documents],
    ] as const);
  return (
    <div className={s.base}>
      <div className={s.header}>
        <div>
          <h1>AI Usage</h1>
          <p>
            {workspace === "platform"
              ? "Platform-wide"
              : workspace === "individual"
                ? "Personal"
                : "Organization"}{" "}
            activity and estimated costs in USD.
          </p>
        </div>
        <button onClick={result.refresh} disabled={bad || result.checking}>
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>
      <div className={s.tools}>
        <CalendarDays size={17} />
        <select
          aria-label="Usage date range"
          value={range}
          onChange={(e) => {
            setRange(e.target.value);
            setSpan(dates(e.target.value));
            setPage(1);
          }}
        >
          {[
            "Today",
            "Last 7 Days",
            "Last 30 Days",
            "This Month",
            "Custom Date Range",
            "All dates",
          ].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <select
          aria-label="Chatbot"
          value={bot}
          onChange={(e) => {
            choose(e.target.value);
            setModel("");
            setOperation("");
            setPage(1);
          }}
        >
          <option value="">All chatbots</option>
          {options?.chatbots.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Model"
          value={model}
          onChange={(e) => {
            setModel(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All models</option>
          {options?.models.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <select
          aria-label="Operation"
          value={operation}
          onChange={(e) => {
            setOperation(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All operations</option>
          {options?.operations.map((op) => (
            <option key={op} value={op}>
              {readable(op)}
            </option>
          ))}
        </select>
        {range === "Custom Date Range" && (
          <div className={s.advanced}>
            <label>
              From
              <input
                type="date"
                value={span.start}
                onChange={(e) => {
                  setSpan({ ...span, start: e.target.value });
                  setPage(1);
                }}
              />
            </label>
            <label>
              Through
              <input
                type="date"
                value={span.end}
                onChange={(e) => {
                  setSpan({ ...span, end: e.target.value });
                  setPage(1);
                }}
              />
            </label>
          </div>
        )}
      </div>
      {bad ? (
        <p role="alert">Choose both dates in chronological order.</p>
      ) : result.error ? (
        <p role="alert">{result.error}</p>
      ) : !data || !cards || !summary ? (
        <div className={a.skeleton} aria-label="Loading usage" role="status" />
      ) : (
        <>
          <div className={s.metrics}>
            {cards.map(([title, n]) => (
              <article key={title}>
                <div>
                  <p>{title}</p>
                  <strong>{n.toLocaleString()}</strong>
                </div>
              </article>
            ))}
          </div>
          {!!summary.unpriced && (
            <p role="alert">
              Cost unavailable for {summary.unpriced} of {summary.requests}{" "}
              requests. Check model pricing and request status. Incomplete
              totals are hidden.
            </p>
          )}
          {summary.requests ? (
            <>
              <p>
                {summary.cached_input_tokens.toLocaleString()} cached input
                tokens · {summary.estimated} requests with estimated token
                counts. Embedding tokens are included in input totals.
              </p>
              <div className={a.charts}>
                <Chart title="Daily AI cost" data={data.daily} metric="cost" />
                <Chart
                  title="Daily token consumption"
                  data={data.daily}
                  metric="tokens"
                />
                <Chart
                  title="Cost by operation"
                  data={data.by_operation}
                  metric="cost"
                />
                <Chart
                  title="Tokens by chatbot"
                  data={data.by_chatbot}
                  metric="tokens"
                />
                <Chart title="Tokens by model" data={data.by_model} metric="tokens" />
                <Chart title="Cost by model" data={data.by_model} metric="cost" />
              </div>
              <h2>Usage history</h2>
              <div className={s.table}>
                <table>
                  <thead>
                    <tr>
                      {[
                        "Date",
                        "Chatbot",
                        "Operation",
                        "Model",
                        "Tokens",
                        "Estimated cost",
                        "Status",
                      ].map((name) => (
                        <th key={name}>{name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.history.map((row) => (
                      <tr key={row.id}>
                        <td>{new Date(row.created_at).toLocaleString()}</td>
                        <td data-label="Chatbot">{row.chatbot}</td>
                        <td data-label="Operation">
                          {readable(row.operation)}
                        </td>
                        <td data-label="Model">{row.model_name}</td>
                        <td data-label="Tokens">
                          {row.usage_source === "unknown"
                            ? "Unknown"
                            : (
                                row.input_tokens + row.output_tokens
                              ).toLocaleString()}
                          <small>{row.usage_source}</small>
                        </td>
                        <td data-label="Cost">
                          {cost(row.estimated_cost_usd)}
                        </td>
                        <td>
                          <span
                            className={s.badge}
                            data-state={
                              row.status === "Succeeded" ? "Ready" : "Failed"
                            }
                          >
                            {row.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pages
                page={page}
                total={summary.requests}
                size={15}
                change={setPage}
              />
            </>
          ) : (
            <div className={s.empty}>
              <BarChart3 />
              <h2>No AI usage in this period</h2>
              <p>Try a wider date range or clear your filters.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
