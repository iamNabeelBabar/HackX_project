import { useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  FileText,
  LoaderCircle,
  Pencil,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api, message } from "../api-client";
import { useResource } from "../account";
import { cost, displayDate, upload, type Page, type Source } from "./client";
import { Dialog } from "./forms";
import s from "./knowledge.module.css";
import a from "./intelligence.module.css";

type Options = {
  max_count: number;
  max_mb: number;
  purpose: string;
  audience: string;
  model: string;
};
type Generation = {
  id: string;
  title: string;
  source_id: string;
  status: string;
  error: string | null;
  cursor: number;
  batches: number;
  estimated_input: number;
  estimated_output: number;
  estimated_cost: string | null;
  created_at: string;
};
type Draft = {
  id: string;
  question: string;
  answer: string;
  category: string;
  validation_status: string;
  approval_status: string;
  details: {
    reason: string;
    can_replace: boolean;
    semantic_complete: boolean;
    comparison: null | { title: string; answer: string; kind: string };
  };
  evidence: {
    source_quote: string;
    page_number: number | null;
    source_chunk_ids: string[];
  };
  published_source_id: string | null;
  indexing_status: string | null;
};
type Open = (id: string) => void;
const running = (j: Generation) =>
  ![
    "Ready for review",
    "Awaiting confirmation",
    "Cancelled",
    "Failed",
  ].includes(j.status);
const indexing = (drafts: Draft[]) =>
  drafts.some(
    (d) =>
      d.approval_status === "Approved" &&
      !!d.indexing_status &&
      !["Ready", "Failed", "Deleted"].includes(d.indexing_status),
  );
const valid = (d: Draft) =>
  d.approval_status === "Draft" &&
  d.validation_status === "VALID" &&
  d.details.semantic_complete;

function Wait({ children }: { children: ReactNode }) {
  return (
    <div className={a.loading} role="status">
      <LoaderCircle size={18} className="motion-safe:animate-spin" />
      {children}
    </div>
  );
}

export function FAQReview({
  path,
  bot,
  initial,
  close,
}: {
  path: string;
  bot: string;
  initial: string;
  close: () => void;
}) {
  const [job, open] = useState(initial);
  const base = path + "/faq-generation";
  return (
    <>
      <div className={s.header}>
        <div>
          <button className={s.link} onClick={close}>
            <ArrowLeft size={15} />
            Knowledge Base
          </button>
          <h1>Generate FAQs with AI</h1>
          <p>
            {bot} · Review each answer before it becomes available to your
            assistant.
          </p>
        </div>
        {job && (
          <button onClick={() => open("")}>New generation & history</button>
        )}
      </div>
      {job ? (
        <Progress
          key={job}
          path={path}
          base={base}
          jid={job}
          open={open}
          close={close}
        />
      ) : (
        <Configure base={base} path={path} open={open} />
      )}
    </>
  );
}
function Configure({
  base,
  path,
  open,
}: {
  base: string;
  path: string;
  open: Open;
}) {
  const [page, setPage] = useState(1),
    [history, setHistory] = useState(1);
  const defaults = useResource<Options>(base + "/defaults");
  const docs = useResource<Page<Source>>(
    path + "/documents?size=25&page=" + page,
  );
  const jobs = useResource<Page<Generation>>(base + "?size=8&page=" + history);
  const [mode, setMode] = useState("existing"),
    [source, setSource] = useState(""),
    [file, choose] = useState<File>(),
    [progress, setProgress] = useState<number>();
  const [busy, setBusy] = useState(false),
    [error, fail] = useState("");
  const options = defaults.data;
  if (defaults.error)
    return (
      <p role="alert">
        {defaults.error} <button onClick={defaults.refresh}>Retry</button>
      </p>
    );
  if (!options) return <Wait>Loading generation settings…</Wait>;
  async function submit(form: HTMLFormElement) {
    if (!options || busy) return;
    const fields = new FormData(form);
    fail("");
    setBusy(true);
    try {
      let source_id = source;
      if (mode === "upload" && !source_id) {
        if (!file || !file.size || file.size > options.max_mb * 1048576) {
          fail("Choose a non-empty document within the size limit.");
          return;
        }
        const uploaded = await upload(
          base + "/documents",
          file,
          {},
          false,
          setProgress,
        );
        source_id = uploaded.id;
        setSource(source_id);
        docs.refresh();
      }
      const count = String(fields.get("count"));
      const result = await api<Generation>(base + "/estimate", {
        source_id,
        count: count === "Auto" ? count : Number(count),
        audience: fields.get("audience"),
        style: fields.get("style"),
        instructions: fields.get("instructions"),
      });
      open(result.id);
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={a.columns}>
      <form
        className={a.panel}
        onSubmit={(e) => {
          e.preventDefault();
          void submit(e.currentTarget);
        }}
      >
        <fieldset disabled={busy} className={s.form}>
          <h2>1. Select a document</h2>
          <div className={s.actions}>
            {["existing", "upload"].map((m) => (
              <button
                type="button"
                key={m}
                aria-pressed={mode === m}
                className={mode === m ? s.primary : ""}
                onClick={() => {
                  setMode(m);
                  setSource("");
                  fail("");
                  setProgress(undefined);
                  choose(undefined);
                }}
              >
                {m === "existing" ? "Existing document" : "Upload new"}
              </button>
            ))}
          </div>
          {mode === "existing" ? (
            <>
              <label>
                Document
                <select
                  required
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                >
                  <option value="">Select a document</option>
                  {docs.data?.items.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title} · {d.processing_status}
                    </option>
                  ))}
                </select>
              </label>
              {docs.error && <p role="alert">{docs.error}</p>}
              {!!docs.data && docs.data.total > 25 && (
                <Pages
                  page={page}
                  total={docs.data.total}
                  size={25}
                  change={(p) => {
                    setSource("");
                    setPage(p);
                  }}
                />
              )}
              {docs.data?.total === 0 && (
                <p>No documents yet. Upload a new document to begin.</p>
              )}
            </>
          ) : (
            <>
              <label>
                Upload document
                <input
                  required
                  type="file"
                  accept=".pdf,.txt,.docx"
                  onChange={(e) => {
                    setSource("");
                    choose(e.target.files?.[0]);
                    setProgress(undefined);
                  }}
                />
              </label>
              {progress !== undefined && (
                <progress
                  value={progress}
                  max={100}
                  aria-label="Upload progress"
                />
              )}
              <p>
                The original will be stored as an inactive document. Document
                indexing runs separately and may use embedding tokens.
              </p>
            </>
          )}
          <small>
            PDF, DOCX or TXT · Up to {options.max_mb} MB for AI generation
          </small>
          <h2>2. Configure FAQs</h2>
          <div className={s.pair}>
            <label>
              Number of FAQs
              <select name="count">
                <option>Auto</option>
                {[5, 10, 15, 20]
                  .filter((n) => n <= options.max_count)
                  .map((n) => (
                    <option key={n}>{n}</option>
                  ))}
              </select>
            </label>
            <label>
              Answer style
              <select name="style">
                <option>Concise</option>
                <option>Detailed</option>
                <option>Professional</option>
              </select>
            </label>
          </div>
          <label>
            Target audience
            <input
              name="audience"
              maxLength={160}
              defaultValue={options.audience}
              placeholder="For example, prospective students"
            />
          </label>
          {options.purpose && <p>Purpose · {options.purpose}</p>}
          <label>
            Additional instructions (optional)
            <textarea
              name="instructions"
              maxLength={600}
              rows={3}
              placeholder="Focus on deadlines and required documents"
            />
          </label>
          <p>
            Using {options.model}. We’ll show an estimate before generating
            questions. The result may contain fewer FAQs if evidence is limited.
          </p>
          {error && <p role="alert">{error}</p>}
          <button className={s.primary}>
            {busy ? "Preparing…" : "Review estimate"}
            <ChevronRight size={16} />
          </button>
        </fieldset>
      </form>
      <section className={a.panel}>
        <h2>Generation history</h2>
        <p>Resume a review or retry a failed job.</p>
        {jobs.error && <p role="alert">{jobs.error}</p>}
        {jobs.data?.total === 0 && <p>No generations yet.</p>}
        {jobs.data?.items.map((j) => (
          <button key={j.id} className={a.resume} onClick={() => open(j.id)}>
            <FileText size={16} />
            <span>
              {j.title}
              <small>
                {displayDate(j.created_at)} · {j.status}
              </small>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
        {jobs.data && jobs.data.total > 8 && (
          <Pages
            page={history}
            change={setHistory}
            total={jobs.data.total}
            size={8}
          />
        )}
      </section>
    </div>
  );
}

export function Pages({
  page,
  total,
  size,
  change,
}: {
  page: number;
  total: number;
  size: number;
  change: (n: number) => void;
}) {
  return (
    <div className={s.line}>
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => change(page - 1)}
      >
        Previous
      </button>
      Page {page} of {Math.max(1, Math.ceil(total / size))}
      <button
        type="button"
        disabled={page * size >= total}
        onClick={() => change(page + 1)}
      >
        Next
      </button>
    </div>
  );
}

function Progress({
  base,
  path,
  jid,
  close,
  open,
}: {
  base: string;
  path: string;
  jid: string;
  close: () => void;
  open: Open;
}) {
  const url = base + "/" + jid;
  const job = useResource<Generation>(url, 2300, running);
  const [busy, setBusy] = useState(false),
    [error, fail] = useState("");
  const [revision, redraw] = useState(0);
  const info = job.data;
  async function run(route: string, payload: object = {}) {
    setBusy(true);
    fail("");
    try {
      await api(route, payload);
      job.refresh();
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (job.error)
    return (
      <p role="alert">
        {job.error} <button onClick={job.refresh}>Retry</button>
      </p>
    );
  if (!info || job.checking) return <Wait>Loading job…</Wait>;
  const estimate = info.status === "Awaiting confirmation";
  return (
    <>
      <div className={a.panel}>
        <div className={s.line}>
          <h2>{info.title}</h2>
          <strong>{info.status}</strong>
        </div>
        {info.error && <p role="alert">{info.error}</p>}
        {error && <p role="alert">{error}</p>}
        {estimate ? (
          <>
            <div className={s.line}>
              <p>
                Estimated input <b>{info.estimated_input.toLocaleString()}</b> ·
                Output <b>{info.estimated_output.toLocaleString()}</b> tokens
              </p>
              <strong>{cost(info.estimated_cost)}</strong>
            </div>
            <p>
              Approximate generation and review cost. Additional semantic
              checks, revisions and indexing may use more tokens.
            </p>
            <div className={s.actions}>
              <button disabled={busy} onClick={() => run(url + "/cancel")}>
                Cancel
              </button>
              <button
                className={s.primary}
                disabled={busy}
                onClick={() => run(base, { job_id: jid })}
              >
                <Sparkles size={15} /> Generate and validate
              </button>
            </div>
          </>
        ) : running(info) ? (
          <div className={s.line}>
            <Wait>
              3. {info.status}
              {info.batches > 0 &&
                " · " +
                  info.cursor +
                  " of " +
                  info.batches +
                  " batches generated"}
            </Wait>
            <button disabled={busy} onClick={() => run(url + "/cancel")}>
              Cancel processing
            </button>
          </div>
        ) : info.status !== "Ready for review" ? (
          <div className={s.actions}>
            <button onClick={() => open("")}>Choose a document</button>
            <button disabled={busy} onClick={() => run(url + "/retry")}>
              <RefreshCw size={14} /> Retry
            </button>
          </div>
        ) : null}
      </div>
      {info.status === "Ready for review" && (
        <Review
          key={revision}
          path={path}
          job={info}
          url={url}
          close={close}
          reload={() => {
            redraw((v) => v + 1);
            job.refresh();
          }}
        />
      )}
    </>
  );
}

type DialogState = {
  action: "Discard" | "Replace" | "Save" | "Edit";
  ids: string[];
  draft?: Draft;
};
function Review({
  path,
  job,
  url,
  close,
  reload,
}: {
  path: string;
  job: Generation;
  url: string;
  close: () => void;
  reload: () => void;
}) {
  const drafts = useResource<Draft[]>(url + "/drafts", 3000, indexing);
  const [selected, select] = useState<string[]>([]),
    [modal, show] = useState<DialogState>(),
    [busy, setBusy] = useState(false),
    [error, fail] = useState("");
  async function send(route: string, payload: object = {}, method = "POST") {
    if (busy) return;
    fail("");
    setBusy(true);
    try {
      await api(route, payload, method);
      show(undefined);
      reload();
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy(false);
    }
  }
  const rows = drafts.data;
  if (drafts.error)
    return (
      <p role="alert">
        {drafts.error} <button onClick={drafts.refresh}>Retry</button>
      </p>
    );
  if (!rows) return <Wait>Loading drafts…</Wait>;
  const pending = rows.filter((d) => d.approval_status === "Draft");
  const approved = rows.filter((d) => d.approval_status === "Approved");
  const choices = pending.filter((d) => selected.includes(d.id));
  const route = (d: Draft) => path + "/faq-drafts/" + d.id;
  function dialog(action: DialogState["action"], draft?: Draft) {
    fail("");
    show({ action, ids: draft ? [draft.id] : selected, draft });
  }
  return (
    <>
      <div className={s.line}>
        <h2>4. Review and approve</h2>
        <button onClick={close}>Back to knowledge</button>
      </div>
      {!rows.length && (
        <div className={a.panel}>
          No supported FAQs were found. Check the source text or try different
          instructions.
        </div>
      )}
      {approved.length > 0 && (
        <section className={a.panel}>
          <h2>5. Saved knowledge</h2>
          {approved.map((d) => (
            <div className={s.line} key={d.id}>
              <span>{d.question}</span>
              <strong>
                {d.indexing_status === "Ready"
                  ? "Completed"
                  : d.indexing_status === "Embedding"
                    ? "Creating embeddings"
                    : d.indexing_status}
              </strong>
              {d.indexing_status === "Failed" && (
                <button
                  disabled={busy}
                  onClick={() =>
                    send(path + "/sources/" + d.published_source_id + "/retry")
                  }
                >
                  Retry indexing
                </button>
              )}
            </div>
          ))}
        </section>
      )}
      {!!pending.length && (
        <div className={s.selection}>
          <b>{selected.length} selected</b>
          <button
            disabled={busy}
            onClick={() => select(pending.filter(valid).map((d) => d.id))}
          >
            Select all valid FAQs
          </button>
          <button
            disabled={busy || !choices.length}
            onClick={() => dialog("Discard")}
          >
            Discard selected
          </button>
          <button
            className={s.primary}
            disabled={busy || !choices.length || !choices.every(valid)}
            onClick={() => dialog("Save")}
          >
            Save selected FAQs
          </button>
        </div>
      )}
      {rows.length > 0 && !pending.length && !approved.length && (
        <p>All suggestions were discarded.</p>
      )}
      {error && !modal && <p role="alert">{error}</p>}
      {pending.map((d) => (
        <article key={d.id} className={a.panel}>
          <div className={s.line}>
            <label className={s.actions}>
              <input
                type="checkbox"
                aria-label={"Select " + d.question}
                checked={selected.includes(d.id)}
                onChange={(e) =>
                  select(
                    e.target.checked
                      ? [...selected, d.id]
                      : selected.filter((id) => id !== d.id),
                  )
                }
              />
              <b>{d.category}</b>
            </label>
            <span
              className={s.badge}
              data-state={valid(d) ? "Ready" : "Failed"}
            >
              {d.validation_status.replaceAll("_", " ")}
            </span>
          </div>
          <h3>{d.question}</h3>
          <div className="whitespace-pre-wrap">{d.answer}</div>
          <blockquote className={a.quote}>
            “{d.evidence.source_quote}”
            <small>
              {job.title} ·{" "}
              {d.evidence.page_number
                ? "Page " + d.evidence.page_number
                : "Chunk " + d.evidence.source_chunk_ids[0].slice(0, 8)}
            </small>
          </blockquote>
          <p>{d.details.reason}</p>
          {d.details.comparison && (
            <aside className={a.compare}>
              <b>Existing answer · {d.details.comparison.title}</b>
              <p>{d.details.comparison.answer}</p>
              <div className={s.actions}>
                <button disabled={busy} onClick={() => dialog("Discard", d)}>
                  Keep existing
                </button>
                {d.details.can_replace && (
                  <button disabled={busy} onClick={() => dialog("Replace", d)}>
                    Replace existing answer
                  </button>
                )}
              </div>
            </aside>
          )}
          <div className={s.actions}>
            <button disabled={busy} onClick={() => dialog("Edit", d)}>
              <Pencil size={14} />
              Edit
            </button>
            <select
              aria-label="Improve FAQ"
              disabled={busy}
              value=""
              onChange={(e) =>
                send(route(d) + "/improve", { action: e.target.value })
              }
            >
              <option value="" disabled>
                Improve with AI
              </option>
              {[
                "Improve question",
                "Improve answer",
                "Make concise",
                "Make professional",
                "Correct grammar",
              ].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
            <button
              disabled={busy}
              onClick={() => send(route(d) + "/regenerate")}
            >
              <RefreshCw size={14} /> Regenerate
            </button>
            <button
              disabled={busy}
              onClick={() => send(route(d) + "/validate")}
            >
              Validate again
            </button>
            <button disabled={busy} onClick={() => dialog("Discard", d)}>
              <Trash2 size={14} />
              Discard
            </button>
          </div>
        </article>
      ))}
      {modal && (
        <Dialog
          title={modal.action + " FAQ" + (modal.ids.length > 1 ? "s" : "")}
          busy={busy}
          close={() => {
            fail("");
            show(undefined);
          }}
        >
          <form
            className={s.form}
            onSubmit={(e) => {
              e.preventDefault();
              if (modal.action === "Edit" && modal.draft)
                void send(
                  route(modal.draft),
                  Object.fromEntries(new FormData(e.currentTarget)),
                  "PATCH",
                );
              else
                void send(
                  url + (modal.action === "Discard" ? "/discard" : "/approve"),
                  {
                    ids: modal.ids,
                    ...(modal.action === "Replace"
                      ? { replace_conflicts: true }
                      : {}),
                  },
                );
            }}
          >
            {modal.action === "Edit" ? (
              <>
                <label>
                  Question
                  <textarea
                    required
                    name="question"
                    defaultValue={modal.draft?.question}
                  />
                </label>
                <label>
                  Answer
                  <textarea
                    required
                    name="answer"
                    rows={5}
                    defaultValue={modal.draft?.answer}
                  />
                </label>
                <label>
                  Category
                  <input
                    required
                    name="category"
                    maxLength={80}
                    defaultValue={modal.draft?.category}
                  />
                </label>
                <p>
                  The revised answer will be checked against the original
                  evidence.
                </p>
              </>
            ) : (
              <p>
                {modal.action === "Discard"
                  ? "Discard " +
                    modal.ids.length +
                    " suggestions? Existing knowledge will stay unchanged."
                  : modal.action === "Replace"
                    ? "Approve the replacement? The current version stays available until indexing succeeds."
                    : "Approve and index " +
                      modal.ids.length +
                      " selected FAQs?"}
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            <div className={s.footer}>
              <button
                type="button"
                disabled={busy}
                onClick={() => show(undefined)}
              >
                Cancel
              </button>
              <button className={s.primary} disabled={busy}>
                {busy ? (
                  "Saving…"
                ) : modal.action === "Edit" ? (
                  "Save and validate"
                ) : (
                  <>
                    <Check size={16} /> Confirm {modal.action.toLowerCase()}
                  </>
                )}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
