import { useEffect, useRef, useState } from "react";
import {
  BookOpenCheck,
  Bot,
  ChevronLeft,
  ChevronRight,
  Funnel,
  Info,
  MessageCircleQuestion,
  Pencil,
  Plus,
  Trash2,
  RefreshCw,
  Save,
  Search,
  Sparkles,
} from "lucide-react";
import { useResource } from "../account";
import { api, message } from "../api-client";
import { root, type Bot as Chatbot } from "./client";
import s from "./inbox.module.css";

type Item = {
  id: string;
  question: string;
  original: string;
  reason: string;
  answer: string;
  status: string;
  created_at: string;
  asked?: number;
  source_id: string | null;
};
type Page = { items: Item[]; open: number; resolved: number };
const modes = {
  PUBLISH: [
    "Add to knowledge",
    "Once indexed, this answer can help other visitors.",
    "Save & add to knowledge",
  ],
  PRIVATE: [
    "Reply privately",
    "Only the original conversation receives this answer.",
    "Send private reply",
  ],
  CLARIFY: [
    "Clarify",
    "Ask one question ending in a question mark, up to 300 characters.",
    "Send question",
  ],
};
type Mode = keyof typeof modes;
type Draft = {
  question: string;
  answer: string;
  mode: Mode;
  before?: string;
  dirty?: boolean;
};
// Older API processes return a plain page without totals or server-side filters.
type ResponsePage = Page | Item[];
const polling = (page: ResponsePage) =>
  (Array.isArray(page) ? page : page.items).some(
    (item) => item.status === "INDEXING",
  );
const time = (item: Item) =>
  new Date(item.created_at).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
const label = (key: string) =>
  key[0] + key.slice(1).toLowerCase().replaceAll("_", " ");

export default function Inbox({
  bot,
  bots,
  choose,
  canManage,
}: {
  canManage: boolean;
  bot: Chatbot;
  bots: Chatbot[];
  choose: (id: string) => void;
}) {
  const [editor, setEditor] = useState<Item | "new" | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const [closed, setClosed] = useState(false);
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [order, sort] = useState("recent");
  const [offset, page] = useState(0);
  const [selected, select] = useState("");
  const [lastOnPage, setLastOnPage] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState("");
  const [error, fail] = useState("");
  const [feedback, tell] = useState("");
  const path = root + "/" + bot.id + "/unanswered";
  const route =
    path +
    "?" +
    new URLSearchParams({
      inbox: "true",
      closed: String(closed),
      offset: String(offset),
      order,
      search: term,
    });
  const {
    data,
    checking,
    refresh,
    error: loadError,
  } = useResource<ResponsePage>(route, 4500, polling);
  const legacy = Array.isArray(data);
  const pageOnly = legacy && (offset > 0 || data.length === 20);
  const items = legacy
    ? data.filter((item) =>
        [item.original, item.question].some((text) =>
          text.toLowerCase().includes(term.trim().toLowerCase()),
        ),
      )
    : (data?.items ?? []);
  if (legacy && order === "oldest") items.reverse();
  const total = legacy
    ? offset + items.length
    : ((closed ? data?.resolved : data?.open) ?? 0);
  const hasNext = legacy ? data.length === 20 : offset + 20 < total;
  useEffect(() => {
    if (search === term) return;
    const timer = setTimeout(() => {
      setTerm(search);
      if (!legacy) page(0);
      select("");
      setLastOnPage(false);
    }, 250);
    return () => clearTimeout(timer);
  }, [search, term, legacy]);
  const row =
    items.find((item) => item.id === selected) ??
    items[lastOnPage ? items.length - 1 : 0];
  const index = items.indexOf(row);
  useEffect(() => {
    const panel = list.current;
    const active = panel?.querySelector<HTMLButtonElement>(
      'button[aria-pressed="true"]',
    );
    if (!panel || !active) return;
    const box = panel.getBoundingClientRect();
    const button = active.getBoundingClientRect();
    if (button.top < box.top) panel.scrollTop += button.top - box.top;
    else if (button.bottom > box.bottom)
      panel.scrollTop += button.bottom - box.bottom;
  }, [row?.id, index]);
  const draft: Draft = drafts[row?.id] ?? {
    question: row?.question ?? "",
    answer: row?.answer ?? "",
    mode: row?.answer ? "PRIVATE" : "PUBLISH",
  };
  const { question, answer, mode } = draft;
  const editable = row && ["OPEN", "REVIEW"].includes(row.status);
  const disabled =
    checking || !!busy || !question.trim() || !answer.trim() || search !== term;
  const invalidClarification =
    mode === "CLARIFY" &&
    (answer.trim().length > 300 || !/[?؟？]$/.test(answer.trim()));
  function clear() {
    fail("");
    tell("");
  }
  function navigate(id = "", start = 0, last = false) {
    clear();
    setLastOnPage(last);
    select(id);
    page(start);
  }
  function update(changes: Partial<Draft>) {
    clear();
    setDrafts({ ...drafts, [row.id]: { ...draft, ...changes, dirty: true } });
  }
  async function remove() {
    const warning = row.source_id
      ? "Delete this question and its linked knowledge? The chatbot will lose access to this source. Existing chats will stay unchanged."
      : "Delete this question from the inbox? Any draft will be lost. Existing chats will stay unchanged.";
    if (busy || !confirm(warning)) return;
    clear();
    setBusy("DELETE");
    try {
      await api(
        path + "/" + row.id + "?status=" + encodeURIComponent(row.status),
        undefined,
        "DELETE",
      );
      const next = { ...drafts };
      delete next[row.id];
      setDrafts(next);
      navigate("", items.length === 1 && offset > 0 ? offset - 20 : offset);
      tell("Question deleted.");
      refresh();
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy("");
    }
  }
  async function act(action: Mode | "SAVE" | "IMPROVE" | "RETRY" | "REJECT") {
    const confirmText = {
      PUBLISH:
        "Approve this question and answer for everyone who can use the chatbot?",
      PRIVATE: "Send this reply only to the original conversation?",
      CLARIFY: "Ask this follow-up in the original conversation?",
      REJECT:
        "Close this question and send a standard decline message? Your draft will be discarded.",
      SAVE: "",
      IMPROVE: "",
      RETRY: "",
    }[action];
    if (busy || (confirmText && !confirm(confirmText))) return;
    clear();
    setBusy(action);
    try {
      const endpoint = path + "/" + row.id;
      if (action === "RETRY") await api(endpoint + "/retry", {});
      else {
        const result = await api<Item>(
          endpoint,
          action === "REJECT"
            ? { action }
            : { action, question, answer: answer.trim() },
          "POST",
          90000,
        );
        if (action === "IMPROVE") {
          update({ answer: result.answer, before: answer });
          tell(
            result.answer === answer
              ? "No wording changes needed."
              : "Review the suggested wording before sending.",
          );
          return;
        }
        const next = { ...drafts };
        delete next[row.id];
        if (action === "SAVE")
          next[row.id] = {
            question: result.question,
            answer: result.answer,
            mode,
          };
        setDrafts(next);
      }
      tell(
        {
          SAVE: "Draft saved.",
          PRIVATE: "Private reply sent.",
          CLARIFY: "Follow-up sent.",
          REJECT: "Question declined.",
          PUBLISH:
            "Approved. Check indexing status in Open or look under Resolved.",
          RETRY: "Indexing requested.",
        }[action],
      );
      refresh();
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <section className={s.inbox}>
      {editor && (
        <QuestionEditor
          item={editor}
          bot={bot}
          close={() => setEditor(null)}
          saved={() => {
            clear();
            tell(
              editor === "new"
                ? "FAQ queued for indexing. Manage it in Knowledge Base."
                : "Changes queued for indexing. Track progress in Open.",
            );
            setEditor(null);
            refresh();
          }}
        />
      )}
      <header className={s.heading}>
        <div>
          <h1>Unanswered Questions</h1>
          <p>Review questions your chatbot couldn’t answer.</p>
        </div>
        <div className={s.tools}>
          <label>
            <Bot />
            <select
              aria-label="Chatbot"
              disabled={!!busy}
              value={bot.id}
              onChange={(e) => {
                if (
                  !Object.values(drafts).some((draft) => draft.dirty) ||
                  confirm("Switch chatbots and discard unsaved changes?")
                )
                  choose(e.target.value);
              }}
            >
              {bots.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={checking || !!busy}
            onClick={() => {
              clear();
              refresh();
            }}
          >
            <RefreshCw />
            Refresh
          </button>
        </div>
      </header>
      <div className={s.tabs}>
        {[false, true].map((done) => (
          <button
            key={String(done)}
            aria-pressed={done === closed}
            disabled={!!busy}
            onClick={() => {
              setClosed(done);
              navigate();
            }}
          >
            {done ? "Resolved" : "Open"}
            {data && !legacy && <span>{done ? data.resolved : data.open}</span>}
            {legacy && !pageOnly && done === closed && (
              <span>{items.length}</span>
            )}
          </button>
        ))}
        {canManage && (
          <button
            className={s.add}
            disabled={!!busy}
            onClick={() => setEditor("new")}
          >
            <Plus />
            Add FAQ
          </button>
        )}
      </div>
      <div className={s.grid}>
        <aside>
          <div className={s.tools}>
            <label>
              <Search />
              <input
                type="search"
                disabled={!!busy}
                maxLength={200}
                aria-label="Search questions"
                placeholder={pageOnly ? "Search this page" : "Search questions"}
                value={search}
                onChange={(e) => {
                  clear();
                  setSearch(e.target.value);
                }}
              />
            </label>
            <label className={s.sort} data-active={order !== "recent"}>
              <Funnel />
              <select
                aria-label="Sort questions"
                disabled={!!busy}
                value={order}
                onChange={(e) => {
                  sort(e.target.value);
                  navigate("", legacy ? offset : 0);
                }}
              >
                <option value="recent">Newest first</option>
                {!legacy && <option value="frequent">Most asked</option>}
                <option value="oldest">Oldest first</option>
              </select>
            </label>
          </div>
          <div
            className={s.list}
            ref={list}
            role="region"
            aria-label="Questions"
            tabIndex={items.length ? 0 : undefined}
          >
            {items.map((item) => (
              <button
                key={item.id}
                aria-pressed={item === row}
                disabled={!!busy}
                onClick={() => navigate(item.id, offset)}
              >
                <strong>{item.question || item.original}</strong>
                <small>
                  {time(item)}
                  {item.asked !== undefined && (
                    <>
                      {" "}
                      &middot; Asked{" "}
                      {item.asked === 1
                        ? "once"
                        : item.asked === 2
                          ? "twice"
                          : item.asked + " times"}
                    </>
                  )}
                  {["FAILED", "INDEXING"].includes(item.status) &&
                    " · " + label(item.status)}
                </small>
              </button>
            ))}
          </div>
          {(offset > 0 || hasNext) && (
            <div className={s.pages}>
              <button
                disabled={!!busy || !offset}
                onClick={() => navigate("", offset - 20)}
              >
                Previous
              </button>
              <button
                disabled={!!busy || !hasNext}
                onClick={() => navigate("", offset + 20)}
              >
                Next
              </button>
            </div>
          )}
        </aside>
        <article>
          {loadError ? (
            <p role="alert">{loadError}</p>
          ) : !data ? (
            <p>Loading questions…</p>
          ) : !row ? (
            <p>
              {term && pageOnly
                ? "No matching questions on this page."
                : offset
                  ? "No more questions. Go to the previous page."
                  : term
                    ? "No matching questions."
                    : closed
                      ? "No resolved questions yet."
                      : "All caught up. No open questions."}
            </p>
          ) : (
            <>
              <header className={s.detail}>
                <div className={s.icon}>
                  <MessageCircleQuestion />
                </div>
                <div>
                  <div className={s.meta}>
                    Original question <span>{label(row.status)}</span>
                  </div>
                  <h2>{row.original}</h2>
                  <small>
                    {new Date(row.created_at).toLocaleDateString([], {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}{" "}
                    · {time(row)} <span>{label(row.reason)}</span>
                  </small>
                </div>
                <div className={s.pages}>
                  {canManage && (
                    <button
                      className={s.delete}
                      aria-label="Delete question"
                      title={
                        row.status === "INDEXING"
                          ? "Wait for indexing to finish"
                          : "Delete question"
                      }
                      disabled={
                        !!busy ||
                        checking ||
                        row.status === "INDEXING" ||
                        search !== term
                      }
                      onClick={remove}
                    >
                      <Trash2 />
                    </button>
                  )}
                  <button
                    aria-label="Previous question"
                    disabled={!!busy || offset + index <= 0}
                    onClick={() =>
                      index
                        ? navigate(items[index - 1].id, offset)
                        : navigate("", offset - 20, true)
                    }
                  >
                    <ChevronLeft />
                  </button>
                  {pageOnly
                    ? `Page ${offset / 20 + 1}`
                    : `${offset + index + 1} of ${total}`}
                  <button
                    aria-label="Next question"
                    disabled={!!busy || offset + index + 1 >= total}
                    onClick={() =>
                      index + 1 < items.length
                        ? navigate(items[index + 1].id, offset)
                        : navigate("", offset + 20)
                    }
                  >
                    <ChevronRight />
                  </button>
                </div>
              </header>
              {editable ? (
                <>
                  <label>
                    Question for the knowledge base
                    <input
                      disabled={!!busy}
                      value={question}
                      onChange={(e) => update({ question: e.target.value })}
                    />
                  </label>
                  <div>
                    <div className={s.line}>
                      <label htmlFor="review-answer">
                        {mode === "CLARIFY"
                          ? "Follow-up question"
                          : "Your answer"}
                      </label>
                      {draft.before && draft.before !== answer && (
                        <button
                          onClick={() =>
                            update({ answer: draft.before, before: undefined })
                          }
                          disabled={!!busy}
                        >
                          Undo
                        </button>
                      )}
                      <button
                        disabled={disabled || mode === "CLARIFY"}
                        onClick={() => act("IMPROVE")}
                      >
                        <Sparkles />
                        Improve wording
                      </button>
                    </div>
                    <textarea
                      id="review-answer"
                      disabled={!!busy}
                      value={answer}
                      rows={4}
                      placeholder={
                        mode === "CLARIFY"
                          ? "Ask a follow-up question…"
                          : "Write a verified answer…"
                      }
                      onChange={(e) =>
                        update({ answer: e.target.value, before: undefined })
                      }
                    />
                  </div>
                  <div>
                    <div className={s.modes}>
                      {(Object.keys(modes) as Mode[]).map((key) => (
                        <label key={key}>
                          <input
                            type="radio"
                            name="delivery"
                            checked={mode === key}
                            disabled={!!busy}
                            onChange={() => update({ mode: key })}
                          />
                          {modes[key][0]}
                        </label>
                      ))}
                    </div>
                    <p className={s.hint}>
                      <Info />
                      {modes[mode][1]}
                    </p>
                  </div>
                  <footer>
                    <button
                      disabled={checking || !!busy || search !== term}
                      onClick={() => act("REJECT")}
                    >
                      Decline
                    </button>
                    <button
                      disabled={
                        checking ||
                        !!busy ||
                        !question.trim() ||
                        search !== term
                      }
                      onClick={() => act("SAVE")}
                    >
                      <Save />
                      Save draft
                    </button>
                    <button
                      disabled={disabled || invalidClarification}
                      onClick={() => act(mode)}
                    >
                      <BookOpenCheck />
                      {modes[mode][2]}
                    </button>
                  </footer>
                </>
              ) : (
                <>
                  <div className={s.line}>
                    <strong>{row.question}</strong>
                    {canManage &&
                      row.status === "RESOLVED" &&
                      row.source_id && (
                        <button
                          disabled={!!busy || checking}
                          onClick={() => setEditor(row)}
                        >
                          <Pencil />
                          Edit question &amp; answer
                        </button>
                      )}
                  </div>
                  <p className={s.answer}>{row.answer}</p>
                  {row.status === "INDEXING" && (
                    <p>
                      Indexing this answer. It will move to Resolved when ready.
                    </p>
                  )}
                  {row.status === "FAILED" && (
                    <button disabled={!!busy} onClick={() => act("RETRY")}>
                      Retry indexing
                    </button>
                  )}
                </>
              )}
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <div role="status" aria-live="polite">
            {busy ? "Working…" : feedback}
          </div>
        </article>
      </div>
    </section>
  );
}

function QuestionEditor({
  item,
  bot,
  close,
  saved,
}: {
  item: Item | "new";
  bot: Chatbot;
  close: () => void;
  saved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const creating = item === "new";
  const [question, setQuestion] = useState(creating ? "" : item.question);
  const [answer, setAnswer] = useState(creating ? "" : item.answer);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const changed =
    creating ||
    question.trim() !== item.question ||
    answer.trim() !== item.answer;
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  async function submit() {
    if (saving || !changed || !question.trim() || !answer.trim()) return;
    setSaving(true);
    setError("");
    try {
      const path = root + "/" + bot.id;
      await api(
        creating ? path + "/knowledge/faqs" : path + "/unanswered/" + item.id,
        { question: question.trim(), answer: answer.trim() },
        creating ? "POST" : "PATCH",
        90000,
      );
      saved();
    } catch (e) {
      setError(message(e));
      setSaving(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className={s.editor}
      aria-labelledby="question-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h2 id="question-title">
          {creating ? "Add FAQ" : "Edit question and answer"}
        </h2>
        <p>
          {creating
            ? "This FAQ will appear in Knowledge Base after saving. It will not create a visitor conversation."
            : "Changes apply to future answers after indexing. Previous replies stay unchanged."}
        </p>
        <label>
          Question
          <textarea
            rows={2}
            required
            disabled={saving}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
        </label>
        <label>
          Answer
          <textarea
            rows={5}
            required
            disabled={saving}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className={s.tools}>
          <button type="button" disabled={saving} onClick={close}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !changed || !question.trim() || !answer.trim()}
          >
            <Save />
            {saving
              ? "Saving..."
              : creating
                ? "Add to knowledge"
                : "Save changes"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
