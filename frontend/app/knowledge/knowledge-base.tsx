"use client";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  Bot as BotIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Files,
  FlaskConical,
  HelpCircle,
  Layers,
  Library,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Wallet,
  MoreHorizontal,
  RefreshCw,
} from "lucide-react";
import { FAQReview } from "./faq-review";
import Playground from "./playground";
import Policies from "./policies";
import { api, message } from "../api-client";
import { useResource } from "../account";
import {
  cost,
  dates,
  dateFields,
  displayDate,
  endpoints,
  labels,
  ranges,
  root,
  type Kind,
  type Source,
  type Summary,
  type Detail,
  type Bot,
  type Job,
  type Page,
  type Selection,
  type Preview,
  type Filter,
} from "./client";
import { Dialog, Drawer, Editor, Validity, validity } from "./forms";
import styles from "./knowledge.module.css";

function Menu({
  label,
  children,
  primary = false,
  name,
}: {
  label: ReactNode;
  children: ReactNode;
  primary?: boolean;
  name: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details
      ref={ref}
      className={styles.menu}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget))
          e.currentTarget.open = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.currentTarget.open = false;
          e.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary aria-label={name} className={primary ? styles.primary : ""}>
        {label}
      </summary>
      <div
        onClick={() => {
          if (ref.current) ref.current.open = false;
        }}
      >
        {children}
      </div>
    </details>
  );
}
export default function KnowledgeBase({
  workspace,
}: {
  workspace: "individual" | "organization";
}) {
  const {
    data: bots,
    error,
    refresh,
  } = useResource<Bot[]>(root + "?workspace=" + workspace);
  const [id, choose] = useState(""),
    [creating, create] = useState(false),
    [busy, setBusy] = useState(false),
    [failure, fail] = useState("");
  const bot = bots?.find((b) => b.id === id) ?? bots?.[0];
  const [testing, test] = useState("");
  const assigned = useResource<Bot[]>("api/v1/assigned-chatbots");
  if (testing) return <Playground key={testing} id={testing} back={()=>{test(""); refresh()}} organization={workspace==="organization" && !!bots?.some(b=>b.id===testing)} />;
  function open() {
    fail("");
    create(true);
  }
  async function save(name: string) {
    setBusy(true);
    try {
      const b = await api<Bot>(root, { name, workspace });
      choose(b.id);
      refresh();
      create(false);
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy(false);
    }
  }
  const selector = bot && (
    <select
      className={styles.bot}
      value={bot.id}
      aria-label="Select chatbot"
      onChange={(e) => {
        if (e.target.value === "new") open();
        else choose(e.target.value);
      }}
    >
      {bots?.map((b) => (
        <option value={b.id} key={b.id}>
          {b.name}
        </option>
      ))}
      <option value="new">+ Create chatbot</option>
    </select>
  );
  return (
    <div className={styles.base} data-workspace={workspace}>
      {bot ? (
        <LibraryView
          key={bot.id}
          bot={bot}
          selector={
            <>
              {selector}
              <button onClick={() => test(bot.id)}>
                <FlaskConical size={17} /> Playground
              </button>
            </>
          }
        />
      ) : (
        <>
          <Header />
          {error ? (
            <div role="alert">
              {error} <button onClick={refresh}>Retry</button>
            </div>
          ) : !bots ? (
            <p>Loading chatbots…</p>
          ) : (
            <section className={styles.empty}>
              <BotIcon />
              <h2>Create your first chatbot</h2>
              <p>
                Give your assistant a name to start building its private
                knowledge base.
              </p>
              <button className={styles.primary} onClick={open}>
                <Plus size={16} /> Create chatbot
              </button>
            </section>
          )}
        </>
      )}
      {assigned.data?.map(b=><button key={b.id} onClick={()=>test(b.id)}>Test assigned chatbot · {b.name}</button>)}
      {workspace==="organization" && <Policies path="api/v1/organization/policies" label="Organization policies" bots={bots}/>}
      {creating && (
        <Dialog title="Create chatbot" busy={busy} close={() => create(false)}>
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault();
              void save(
                String(new FormData(e.currentTarget).get("name")).trim(),
              );
            }}
          >
            <label>
              Chatbot name
              <input
                required
                name="name"
                maxLength={120}
                placeholder="Admissions assistant"
              />
            </label>
            {failure && <p role="alert">{failure}</p>}
            <div className={styles.footer}>
              <button
                type="button"
                onClick={() => create(false)}
                disabled={busy}
              >
                Cancel
              </button>
              <button className={styles.primary} disabled={busy}>
                Create chatbot
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
function Header({ children }: { children?: ReactNode }) {
  return (
    <div className={styles.header}>
      <div>
        <h1>Knowledge Base</h1>
        <p>
          Manage the information your AI assistant uses to answer questions.
        </p>
      </div>
      <div className={styles.actions}>{children}</div>
    </div>
  );
}
const tabs = [
  "All Knowledge",
  "Documents",
  "FAQs",
  "Text",
  "Processing History",
];
const types = ["", "DOCUMENT", "MANUAL_FAQ", "MANUAL_TEXT", ""];
const icons = {
  DOCUMENT: FileText,
  MANUAL_FAQ: HelpCircle,
  AI_GENERATED_FAQ: Sparkles,
  HUMAN_APPROVED_ANSWER: HelpCircle,
  MANUAL_TEXT: Files,
};
const actions = [
  "Activate",
  "Deactivate",
  "Archive",
  "Reindex",
  "Update validity",
  "Delete",
] as const;
type Action = (typeof actions)[number];
type Modal =
  | { mode: "editor"; kind: Kind; item?: Detail }
  | { mode: "details"; item: Detail; jobs: Page<Job> }
  | { mode: "confirm"; action: Action; selection: Selection; preview: Preview };
const pageSize = 12;
function Badge({ value }: { value: string }) {
  return (
    <span className={styles.badge} data-state={value}>
      {value}
    </span>
  );
}
function LibraryView({ bot, selector }: { bot: Bot; selector: ReactNode }) {
  const path = root + "/" + bot.id + "/knowledge";
  const [tab, setTab] = useState(0),
    [page, setPage] = useState(1),
    [sort, setSort] = useState("created_at"),
    [direction, setDirection] = useState("desc");
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState<Filter>({}),
    [range, setRange] = useState(""),
    [expanded, expand] = useState(false);
  const [selected, select] = useState<string[]>([]),
    [all, setAll] = useState(false);
  const [studio, startStudio] = useState<string>();
  const [modal, show] = useState<Modal>(),
    [busy, setBusy] = useState(false),
    [failure, fail] = useState(""),
    [notice, notify] = useState("");
  const [summary, setSummary] = useState<Summary>(),
    [result, setResult] = useState<Page<Source>>(),
    [jobs, setJobs] = useState<Page<Job>>();
  const [loading, setLoading] = useState(true),
    [version, bump] = useState(0),
    [loadError, report] = useState("");
  const cachedSummary = useRef<{ version: number; value: Summary } | null>(
    null,
  );
  const history = tab === 4;
  const filters: Filter = {
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...Object.fromEntries(Object.entries(filter).filter(([, v]) => v)),
  };
  const params = new URLSearchParams({
    ...filters,
    page: String(page),
    size: String(pageSize),
    sort,
    direction,
  }).toString();
  const url = history
    ? path + "/jobs?page=" + page + "&size=" + pageSize
    : path + "/sources?" + params;
  const invalid = !!filter.start && !!filter.end && filter.start > filter.end;
  const incomplete =
    range === "Custom Date Range" && (!filter.start || !filter.end);
  const total = (history ? jobs : result)?.total ?? 0;
  const count = all ? total : selected.length;
  const refresh = () => bump((v) => v + 1);
  function clear() {
    select([]);
    setAll(false);
  }
  function reset() {
    clear();
    setPage(1);
    notify("");
    fail("");
  }
  function change(values: Filter) {
    reset();
    setFilter((prev) => ({ ...prev, ...values }));
  }
  function switchTab(index: number) {
    reset();
    setTab(index);
    setFilter({ knowledge_type: types[index] });
    setQuery("");
    setRange("");
  }
  function done(text: string) {
    show(undefined);
    clear();
    notify(text);
    fail("");
    refresh();
  }
  function close() {
    show(undefined);
    fail("");
  }
  function editor(kind: Kind, item?: Detail) {
    fail("");
    show({ mode: "editor", kind, item });
  }
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setFilter((prev) =>
          (prev.q ?? "") === query.trim() ? prev : { ...prev, q: query.trim() },
        ),
      300,
    );
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    if (studio !== undefined || invalid || incomplete) return;
    let active = true,
      timer: number;
    async function load(first: boolean) {
      if (first) setLoading(true);
      try {
        const [summary, rows] = await Promise.all([
          first &&
          cachedSummary.current?.version === version &&
          !cachedSummary.current.value.pending
            ? cachedSummary.current.value
            : api<Summary>(path + "/summary"),
          history ? api<Page<Job>>(url) : api<Page<Source>>(url),
        ]);
        if (!active) return;
        cachedSummary.current = { version, value: summary };
        setSummary(summary);
        report("");
        if (history) setJobs(rows as Page<Job>);
        else setResult(rows as Page<Source>);
        if (!rows.items.length && page > 1) setPage(1);
        if (
          summary.pending ||
          rows.items.some((row) =>
            "processing_status" in row
              ? !["Ready", "Failed", "Deleted"].includes(row.processing_status)
              : !["Ready", "Failed", "Deleted"].includes(row.status),
          )
        )
          timer = window.setTimeout(() => load(false), 4000);
      } catch (e) {
        if (active) report(message(e));
      } finally {
        if (active) setLoading(false);
      }
    }
    timer = window.setTimeout(() => load(true), 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [url, path, version, invalid, incomplete, history, page, studio]);
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    fail("");
    notify("");
    try {
      await task();
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy(false);
    }
  }
  function revise(row: Source) {
    show(undefined);
    if (row.knowledge_type === "AI_GENERATED_FAQ") {
      void run(async () => {
        const result = await api<{ id: string }>(
          path + "/faqs/" + row.id + "/revision",
          {},
        );
        startStudio(result.id);
      });
    } else view(row, true);
  }
  function view(row: Source, edit = false) {
    void run(async () => {
      const item = await api<Detail>(
        path + "/" + endpoints[row.knowledge_type] + "/" + row.id,
      );
      if (edit) editor(row.knowledge_type, item);
      else
        show({
          mode: "details",
          item,
          jobs: await api<Page<Job>>(path + "/jobs?size=1&source_id=" + row.id),
        });
    });
  }
  function process(id: string, operation: "retry" | "reindex") {
    void run(async () => {
      await api(path + "/sources/" + id + "/" + operation, {});
      done("Job queued. Check Processing History for results.");
    });
  }
  function prepare(action: Action, id?: string) {
    const selection = { filters, ids: id ? [id] : all ? undefined : selected };
    void run(async () => {
      const preview = await api<Preview>(path + "/bulk/preview", selection);
      show({ mode: "confirm", action, selection, preview });
    });
  }
  function confirm(form: HTMLFormElement) {
    if (modal?.mode !== "confirm") return;
    const { action, selection, preview } = modal;
    const removing = action === "Delete",
      archive = action === "Archive",
      reindex = action === "Reindex",
      valid = action === "Update validity";
    let extra = {};
    if (valid) {
      try {
        extra = validity(new FormData(form));
      } catch (e) {
        fail((e as Error).message);
        return;
      }
    }
    const endpoint = reindex
      ? "reindex"
      : removing
        ? "delete"
        : archive
          ? "archive"
          : valid
            ? "validity"
            : "status";
    const fields = removing
      ? { confirm: true, preview: preview.preview }
      : archive || reindex || valid
        ? extra
        : { visibility_status: action === "Activate" ? "Active" : "Inactive" };
    void run(async () => {
      const response = await api<{ affected: number }>(
        path + "/bulk/" + endpoint,
        { ...selection, ...fields },
        removing || archive || reindex ? "POST" : "PATCH",
      );
      done(
        response.affected +
          (removing
            ? " sources removed from use. Check Processing History for file and vector cleanup."
            : " sources updated. Synchronization queued."),
      );
    });
  }
  const metrics = [
    [Files, "Total Documents", summary?.documents],
    [HelpCircle, "Total FAQs", summary?.faqs],
    [Layers, "Indexed Chunks", summary?.chunks],
    [
      Wallet,
      "Embedding Cost",
      summary && (summary.cost === null ? "Unavailable" : cost(summary.cost)),
    ],
  ] as const;
  const data = history ? jobs : result;
  const visible = result?.items.filter((r) => !r.deleted_at) ?? [];
  const checked =
    visible.length > 0 && visible.every((r) => all || selected.includes(r.id));
  function toggle(ids: string[], on: boolean) {
    setAll(false);
    const existing = all ? visible.map((s) => s.id) : selected;
    select(
      on
        ? [...new Set([...existing, ...ids])]
        : existing.filter((k) => !ids.includes(k)),
    );
  }
  if (studio !== undefined)
    return (
      <FAQReview
        path={path}
        bot={bot.name}
        initial={studio}
        close={() => {
          startStudio(undefined);
          refresh();
        }}
      />
    );
  const empty =
    summary && summary.documents + summary.faqs + summary.texts === 0;
  return (
    <>
      <Header>
        {selector}
        {summary && (
          <Menu
            primary
            name="Add Knowledge"
            label={
              <>
                <Plus size={17} />
                Add Knowledge
                <ChevronDown size={14} />
              </>
            }
          >
            <button onClick={() => editor("DOCUMENT")}>
              <Upload />
              Upload Documents
            </button>
            <button onClick={() => editor("MANUAL_FAQ")}>
              <HelpCircle />
              Add FAQs
            </button>
            <button onClick={() => editor("MANUAL_TEXT")}>
              <FileText />
              Add Text
            </button>
          </Menu>
        )}
      </Header>
      <section className={styles.metrics} aria-label="Knowledge summary">
        {metrics.map(([Icon, title, value]) => (
          <article key={title}>
            <Icon size={20} />
            <div>
              <p>{title}</p>
              <strong>{value?.toLocaleString() ?? "—"}</strong>
              {Icon === Wallet && summary && (
                <small>
                  {summary.tokens.toLocaleString()} embedding tokens
                </small>
              )}
            </div>
          </article>
        ))}
      </section>
      <section className={styles.libraryPanel} aria-label="Knowledge sources">
        <div className={styles.line}>
          <button className={styles.primary} onClick={() => startStudio("")}>
            <Sparkles size={16} />
            Generate FAQs with AI
          </button>
          {summary && (
            <p>
              {summary.ai_requests.toLocaleString()} AI requests ·{" "}
              {summary.ai_tokens.toLocaleString()} tokens ·{" "}
              {cost(summary.ai_cost)}
            </p>
          )}
        </div>
        <div className={styles.tabs}>
          {tabs.map((label, i) => (
            <button
              key={label}
              aria-pressed={tab === i}
              onClick={() => switchTab(i)}
            >
              {label}
              {i === 4 && !!summary?.pending && " (" + summary.pending + ")"}
            </button>
          ))}
        </div>
        {!history && (
          <section className={styles.tools}>
            <label className={styles.search}>
              <Search size={17} />
              <input
                aria-label="Search knowledge"
                type="search"
                placeholder="Search knowledge"
                value={query}
                maxLength={160}
                onChange={(e) => {
                  reset();
                  setQuery(e.target.value);
                }}
              />
            </label>
            <select
              aria-label="Knowledge type"
              value={filter.knowledge_type ?? ""}
              onChange={(e) => {
                setTab(Math.max(0, types.indexOf(e.target.value)));
                change({ knowledge_type: e.target.value });
              }}
            >
              <option value="">All types</option>
              {Object.entries(labels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label="Processing status"
              value={filter.status ?? ""}
              onChange={(e) => change({ status: e.target.value })}
            >
              <option value="">All statuses</option>
              {[
                "Pending",
                "Queued",
                "Processing",
                "Extracting",
                "Chunking",
                "Embedding",
                "Indexing",
                "Ready",
                "Failed",
                "Deleting",
                "Deleted",
              ].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <button aria-expanded={expanded} onClick={() => expand(!expanded)}>
              <SlidersHorizontal size={15} />
              Filters{range || filter.visibility ? " •" : ""}
            </button>
            <button className={styles.link} onClick={() => switchTab(0)}>
              Clear filters
            </button>
            {expanded && (
              <div className={styles.advanced}>
                <select
                  aria-label="Visibility"
                  value={filter.visibility ?? ""}
                  onChange={(e) => change({ visibility: e.target.value })}
                >
                  <option value="">All visibility</option>
                  {["Active", "Inactive", "Archived", "Expired"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
                <select
                  aria-label="Date field"
                  value={filter.date_field ?? "created_at"}
                  onChange={(e) => change({ date_field: e.target.value })}
                >
                  {Object.entries(dateFields).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Date range"
                  value={range}
                  onChange={(e) => {
                    setRange(e.target.value);
                    change(dates(e.target.value));
                  }}
                >
                  <option value="">All dates</option>
                  {ranges.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
                {range && (
                  <>
                    <label>
                      From
                      <input
                        type="date"
                        value={filter.start ?? ""}
                        onChange={(e) => {
                          setRange(ranges[7]);
                          change({ start: e.target.value });
                        }}
                      />
                    </label>
                    <label>
                      Through
                      <input
                        type="date"
                        value={filter.end ?? ""}
                        onChange={(e) => {
                          setRange(ranges[7]);
                          change({ end: e.target.value });
                        }}
                      />
                    </label>
                  </>
                )}
              </div>
            )}
          </section>
        )}
        {notice && <p role="status">{notice}</p>}
        {failure && !modal && <p role="alert">{failure}</p>}
        {incomplete ? (
          <p role="status">
            Choose a start and end date to see matching records.
          </p>
        ) : invalid ? (
          <p role="alert">End date must be on or after the start date.</p>
        ) : loadError ? (
          <div role="alert">
            {loadError} <button onClick={refresh}>Retry</button>
          </div>
        ) : loading || !data ? (
          <p role="status">Loading knowledge…</p>
        ) : !total ? (
          <section className={styles.empty}>
            <Library />
            {empty && tab === 0 && !filter.q ? (
              <>
                <h2>Your knowledge base is empty</h2>
                <p>
                  Upload documents or add frequently asked questions to help your
                  AI assistant provide accurate answers.
                </p>
                <div className={styles.actions}>
                  <button
                    className={styles.primary}
                    onClick={() => editor("DOCUMENT")}
                  >
                    <Upload size={16} />
                    Upload Documents
                  </button>
                  <button onClick={() => editor("MANUAL_FAQ")}>Add FAQs</button>
                </div>
              </>
            ) : (
              <>
                <h2>
                  {history ? "No processing jobs yet" : "No matching knowledge"}
                </h2>
                {!history && (
                  <button onClick={() => switchTab(0)}>Clear filters</button>
                )}
              </>
            )}
          </section>
        ) : (
          <>
            {!!count && !history && (
              <div className={styles.selection}>
                <strong>{count} selected</strong>
                {!all && count < total && (
                  <button onClick={() => setAll(true)}>
                    Select all {total} matching
                  </button>
                )}
                <button onClick={clear}>Deselect</button>
                <select
                  aria-label="Bulk actions"
                  value=""
                  onChange={(e) => prepare(e.target.value as Action)}
                >
                  <option value="" disabled>
                    Bulk actions
                  </option>
                  {actions.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </div>
            )}
            <div className={styles.table}>
              {history ? (
                <table>
                  <thead>
                    <tr>
                      {[
                        "Knowledge name",
                        "Operation",
                        "Status",
                        "Chunks",
                        "Queued on",
                        "Details",
                      ].map((v) => (
                        <th key={v}>{v}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {jobs?.items.map((j) => (
                      <tr key={j.id}>
                        <td>{j.title}</td>
                        <td>{j.operation}</td>
                        <td>
                          <Badge value={j.status} />
                        </td>
                        <td>
                          {j.total_chunks
                            ? j.processed_chunks + " / " + j.total_chunks
                            : "—"}
                        </td>
                        <td>{new Date(j.created_at).toLocaleString()}</td>
                        <td>
                          {j.error}
                          {j.retry_count > 0 && " · Retries " + j.retry_count}
                          {j.status === "Failed" &&
                            (!j.deleted || j.operation === "Delete") && (
                              <button
                                onClick={() => process(j.source_id, "retry")}
                              >
                                Retry
                              </button>
                            )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>
                        <input
                          aria-label="Select page"
                          type="checkbox"
                          checked={checked}
                          disabled={!visible.length}
                          onChange={(e) =>
                            toggle(
                              visible.map((s) => s.id),
                              e.target.checked,
                            )
                          }
                        />
                      </th>
                      {[
                        ["Knowledge Name", "title"],
                        ["Type", ""],
                        ["Chunks", "total_chunks"],
                        ["Status", ""],
                        ["Added On", "created_at"],
                        ["Last Updated", "updated_at"],
                        ["Actions", ""],
                      ].map(([label, key]) => (
                        <th
                          key={label}
                          aria-sort={
                            sort === key
                              ? direction === "asc" ? "ascending" : "descending"
                              : undefined
                          }
                        >
                          {key ? (
                            <button
                              onClick={() => {
                                setSort(key);
                                setDirection(
                                  sort === key && direction === "desc"
                                    ? "asc"
                                    : "desc",
                                );
                                setPage(1);
                              }}
                            >
                              {label}
                              {sort === key &&
                                (direction === "asc" ? " ↑" : " ↓")}
                            </button>
                          ) : (
                            label
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result?.items.map((row) => {
                      const Icon = icons[row.knowledge_type],
                        ready = ["Ready", "Failed"].includes(
                          row.processing_status,
                        );
                      return (
                        <tr key={row.id}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={"Select " + row.title}
                              checked={all || selected.includes(row.id)}
                              disabled={!!row.deleted_at}
                              onChange={(e) => toggle([row.id], e.target.checked)}
                            />
                          </td>
                          <td>
                            <button
                              className={styles.name}
                              disabled={!!row.deleted_at}
                              onClick={() => view(row)}
                            >
                              <Icon size={17} />
                              <span>{row.title}</span>
                            </button>
                          </td>
                          <td>{labels[row.knowledge_type]}</td>
                          <td data-label="Chunks">{row.total_chunks}</td>
                          <td>
                            <Badge value={row.processing_status} />
                            {row.visibility_status !== "Active" && (
                              <Badge value={row.visibility_status} />
                            )}
                          </td>
                          <td data-label="Added">
                            {displayDate(row.created_at)}
                          </td>
                          <td data-label="Updated">
                            {displayDate(row.updated_at)}
                          </td>
                          <td>
                            {!row.deleted_at && (
                              <Menu
                                name={"Actions for " + row.title}
                                label={<MoreHorizontal size={19} />}
                              >
                                <button onClick={() => view(row)}>View</button>
                                <button
                                  disabled={!ready}
                                  onClick={() => revise(row)}
                                >
                                  {row.knowledge_type === "DOCUMENT"
                                    ? "Replace"
                                    : "Edit"}
                                </button>
                                {row.processing_status === "Failed" && (
                                  <button
                                    onClick={() => process(row.id, "retry")}
                                  >
                                    Retry
                                  </button>
                                )}
                                <button
                                  disabled={!ready}
                                  onClick={() => process(row.id, "reindex")}
                                >
                                  <RefreshCw />
                                  Reindex
                                </button>
                                {actions
                                  .filter(
                                    (a) =>
                                      a !==
                                        (row.visibility_status === "Active"
                                          ? "Activate"
                                          : "Deactivate") &&
                                      a !== "Update validity" &&
                                      a !== "Reindex",
                                  )
                                  .map((a) => (
                                    <button
                                      key={a}
                                      disabled={
                                        a !== "Delete" &&
                                        (!ready || !row.current_version)
                                      }
                                      onClick={() => prepare(a, row.id)}
                                    >
                                      {a}
                                    </button>
                                  ))}
                              </Menu>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
            <div className={styles.line}>
              <span>{total.toLocaleString()} results</span>
              <div className={styles.actions}>
                <button
                  aria-label="Previous page"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft size={16} />
                </button>
                Page {page} of {Math.ceil(total / pageSize)}
                <button
                  aria-label="Next page"
                  disabled={page * pageSize >= total}
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>
      {modal?.mode === "editor" && summary && (
        <Editor
          path={path}
          summary={summary}
          kind={modal.kind}
          item={modal.item}
          saved={done}
          close={close}
          refresh={refresh}
        />
      )}
      {modal?.mode === "details" && (
        <Drawer
          item={modal.item}
          jobs={modal.jobs}
          path={path}
          close={close}
          edit={() => revise(modal.item)}
        />
      )}
      {modal?.mode === "confirm" && (
        <Dialog title={modal.action + " knowledge"} close={close} busy={busy}>
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault();
              confirm(e.currentTarget);
            }}
          >
            <strong>
              {bot.name} · {modal.preview.count} sources ·{" "}
              {modal.preview.chunks} indexed chunks
            </strong>
            <p>
              {modal.preview.documents} documents · {modal.preview.faqs} FAQs ·{" "}
              {modal.preview.texts} text records
            </p>
            <p>
              {
                dateFields[
                  (filter.date_field || "created_at") as keyof typeof dateFields
                ]
              }{" "}
              · {filter.start || "Any start"} to {filter.end || "Any end"} (
              {filters.timezone})
            </p>
            {modal.action === "Delete" && (
              <p>
                These sources will immediately stop being used. The worker
                removes original files and vectors. Database history is
                retained. You cannot undo this deletion.
              </p>
            )}
            {modal.action === "Update validity" && (
              <>
                <p>
                  Blank dates clear existing limits on all selected records.
                </p>
                <Validity />
              </>
            )}
            {failure && <p role="alert">{failure}</p>}
            <div className={styles.footer}>
              <button type="button" disabled={busy} onClick={close}>
                Cancel
              </button>
              <button
                className={styles.primary}
                disabled={busy || !modal.preview.count}
              >
                Confirm {modal.action.toLowerCase()}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
