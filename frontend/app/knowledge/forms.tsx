import { useEffect, useRef, useState, type ReactNode } from "react";
import { CloudUpload, Download, Plus, Trash2, X } from "lucide-react";
import { api, message, server } from "../api-client";
import {
  calendar,
  cost,
  displayDate,
  endpoints,
  labels,
  upload,
  type Detail,
  type Kind,
  type Summary,
  type Source,
  type Page,
  type Job,
} from "./client";
import styles from "./knowledge.module.css";

export function Dialog({
  title,
  close,
  children,
  drawer = false,
  busy = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  drawer?: boolean;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      className={drawer ? styles.drawer : styles.modal}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className={styles.line}>
        <h2>{title}</h2>
        <button
          type="button"
          className={styles.icon}
          aria-label="Close"
          disabled={busy}
          onClick={close}
        >
          <X size={19} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function inputDate(value?: string | null, exclusive = false) {
  if (!value) return "";
  const date = new Date(value);
  if (exclusive) date.setMilliseconds(-1);
  return calendar(date);
}
export function Validity({ item }: { item?: Detail }) {
  return (
    <div className={styles.pair}>
      <label>
        Effective from
        <input
          type="date"
          name="effective"
          defaultValue={inputDate(item?.effective_from)}
        />
      </label>
      <label>
        Expiration date
        <input
          type="date"
          name="expires"
          defaultValue={inputDate(item?.expires_at, true)}
        />
      </label>
    </div>
  );
}
export function validity(data: FormData) {
  const start = data.get("effective"),
    end = data.get("expires");
  const effective = start ? new Date(start + "T00:00:00") : null;
  const expires = end ? new Date(end + "T00:00:00") : null;
  if (expires) expires.setDate(expires.getDate() + 1);
  if (expires && effective && expires <= effective)
    throw new Error("Expiration must be on or after the effective date.");
  return {
    effective_from: effective?.toISOString() ?? null,
    expires_at: expires?.toISOString() ?? null,
  };
}

type FileRow = {
  file: File;
  status?: string;
  progress?: number;
  done?: boolean;
};
type FormProps = {
  path: string;
  kind: Kind;
  item?: Detail;
  summary: Summary;
  close: () => void;
  saved: (notice: string) => void;
  refresh: () => void;
};
export function Editor({
  path,
  kind,
  item,
  summary,
  close,
  saved,
  refresh,
}: FormProps) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [questions, setQuestions] = useState([0]),
    next = useRef(1);
  const [files, setFiles] = useState<FileRow[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const doc = kind === "DOCUMENT",
    faq = kind === "MANUAL_FAQ" || kind === "HUMAN_APPROVED_ANSWER";
  const title = item
    ? doc
      ? "Replace document"
      : "Edit " + labels[kind]
    : doc
      ? "Upload Knowledge"
      : faq
        ? "Add Frequently Asked Questions"
        : "Add Text";
  const url = path + "/" + endpoints[kind] + (item ? "/" + item.id : "");
  function choose(list: FileList | null) {
    if (!list?.length || busy) return;
    if (item && list.length !== 1) {
      setError("Select one replacement.");
      return;
    }
    const added = Array.from(list).map((file) => ({ file }));
    setFiles((previous) => (item ? added : [...previous, ...added]));
    setError("");
  }
  async function submit(form: HTMLFormElement) {
    const data = new FormData(form);
    setError("");
    let dates;
    try {
      dates = validity(data);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    const fields = {
      ...dates,
      visibility_status: data.get("visibility_status"),
    };
    const title = String(data.get("title") ?? "").trim();
    setBusy(true);
    try {
      if (doc) {
        let failed = false,
          accepted = false;
        for (const [i, row] of files.entries()) {
          if (row.done) continue;
          function update(value: Partial<FileRow>) {
            setFiles((prev) =>
              prev.map((f, n) => (n === i ? { ...f, ...value } : f)),
            );
          }
          if (
            !/\.(pdf|docx|txt)$/i.test(row.file.name) ||
            !row.file.size ||
            row.file.size > summary.max_mb * 1048576
          ) {
            failed = true;
            update({
              status:
                "Select a supported, non-empty file within the size limit.",
            });
            continue;
          }
          update({ progress: 0, status: "Uploading" });
          try {
            await upload(
              url,
              row.file,
              { ...fields, title: title || null },
              !!item,
              (progress) => update({ progress }),
            );
            accepted = true;
            update({
              progress: 100,
              done: true,
              status: "Upload complete · Queued",
            });
          } catch (e) {
            failed = true;
            update({ status: message(e) });
          }
        }
        if (failed) {
          if (accepted) refresh();
          setError("Remove or correct unsuccessful files before retrying.");
          return;
        }
      } else if (faq) {
        const entries = questions.map((id) => ({
          ...fields,
          question: String(data.get("question" + id)).trim(),
          answer: String(data.get("answer" + id)).trim(),
        }));
        if (entries.some((f) => !f.answer || !f.question)) {
          setError("Enter a question and answer for each FAQ.");
          return;
        }
        const response = item
          ? [await api<Source>(url, entries[0], "PATCH")]
          : await api<Source[]>(url + "/bulk", entries);
        saved(
          response.find((s) => s.warning)?.warning ||
            "FAQs queued for indexing.",
        );
        return;
      } else {
        const content = String(data.get("content")).trim();
        if (!title || !content) {
          setError("Enter a title and content.");
          return;
        }
        await api(url, { ...fields, title, content }, item ? "PATCH" : "POST");
      }
      saved("Saved. Check Processing History for indexing results.");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title={title} close={close} busy={busy}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(e.currentTarget);
        }}
      >
        <fieldset disabled={busy} className={styles.form}>
          {doc && (
            <>
              <div
                className={styles.drop}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  choose(e.dataTransfer.files);
                }}
              >
                <CloudUpload size={30} />
                <strong>Drop {item ? "a file" : "files"} here</strong>
                <span>PDF, DOCX or TXT · Up to {summary.max_mb} MB each</span>
                <input
                  hidden
                  ref={input}
                  type="file"
                  multiple={!item}
                  accept=".pdf,.docx,.txt"
                  onChange={(e) => {
                    choose(e.target.files);
                    e.target.value = "";
                  }}
                />
                <button type="button" onClick={() => input.current?.click()}>
                  Browse Files
                </button>
              </div>
              {files.map((f, i) => (
                <div className={styles.line} key={i}>
                  <div className="min-w-0 flex-1 wrap-anywhere">
                    {f.file.name}
                    {f.progress !== undefined && (
                      <progress
                        className="block w-full accent-orange-700"
                        value={f.progress}
                        max={100}
                      />
                    )}
                    <small>
                      {f.status}{" "}
                      {f.progress !== undefined && !f.done && f.progress + "%"}
                    </small>
                  </div>
                  {!f.done && (
                    <button
                      type="button"
                      aria-label={"Remove " + f.file.name}
                      onClick={() => setFiles(files.filter((_, n) => n !== i))}
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
          {!faq && (
            <label>
              {doc ? "Knowledge title (optional)" : "Title"}
              <input
                name="title"
                required={!doc}
                defaultValue={item?.title}
                maxLength={200}
                placeholder={
                  doc ? "Use original filename" : "School office timings"
                }
              />
            </label>
          )}
          {faq
            ? questions.map((id, i) => (
                <section key={id} className={styles.form}>
                  {questions.length > 1 && (
                    <div className={styles.line}>
                      <strong>FAQ {i + 1}</strong>
                      <button
                        type="button"
                        onClick={() =>
                          setQuestions(questions.filter((q) => q !== id))
                        }
                      >
                        <Trash2 size={14} /> Remove FAQ
                      </button>
                    </div>
                  )}
                  <label>
                    Question
                    <textarea
                      required
                      maxLength={summary.question_limit}
                      name={"question" + id}
                      defaultValue={item?.question ?? ""}
                      rows={2}
                    />
                  </label>
                  <label>
                    Answer
                    <textarea
                      required
                      maxLength={summary.answer_limit}
                      name={"answer" + id}
                      defaultValue={item?.answer ?? ""}
                      rows={4}
                    />
                  </label>
                </section>
              ))
            : !doc && (
                <label>
                  Knowledge content
                  <textarea
                    name="content"
                    required
                    maxLength={200000}
                    defaultValue={item?.content ?? ""}
                    rows={8}
                  />
                </label>
              )}
          {faq && !item && questions.length < 50 && (
            <button
              type="button"
              onClick={() => setQuestions([...questions, next.current++])}
            >
              <Plus size={15} /> Add Another FAQ
            </button>
          )}
          <Validity item={item} />
          <label>
            Visibility
            <select
              name="visibility_status"
              defaultValue={item?.stored_visibility ?? "Active"}
            >
              <option>Active</option>
              <option>Inactive</option>
              {item?.stored_visibility === "Archived" && (
                <option>Archived</option>
              )}
            </select>
          </label>
          {error && <p role="alert">{error}</p>}
          <div className={styles.footer}>
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button
              type="submit"
              className={styles.primary}
              disabled={doc && !files.some((f) => !f.done)}
            >
              {busy ? "Saving…" : doc ? "Upload & Process" : "Save & Index"}
            </button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}

export function Drawer({
  item,
  path,
  jobs,
  close,
  edit,
}: {
  item: Detail;
  path: string;
  jobs: Page<Job>;
  close: () => void;
  edit: () => void;
}) {
  const rows = [
    ["Source", labels[item.knowledge_type]],
    ["Original file", item.original_filename],
    [
      "File size",
      item.file_size_bytes && item.file_size_bytes.toLocaleString() + " bytes",
    ],
    ["Pages", item.total_pages],
    ["Chunks", item.total_chunks],
    ["Status", item.processing_status],
    ["Visibility", item.visibility_status],
    ["Added", displayDate(item.created_at)],
    ["Last updated", displayDate(item.updated_at)],
    ["Current version", item.current_version || "None"],
    ["Effective from", inputDate(item.effective_from)],
    ["Expires", inputDate(item.expires_at, true)],
    ["Embedding tokens", item.tokens.toLocaleString()],
    ["Estimated cost", cost(item.cost)],
  ];
  return (
    <Dialog drawer title="Knowledge details" close={close}>
      <h3 className="text-lg font-semibold">{item.title}</h3>
      {jobs.items[0]?.error && <p role="alert">{jobs.items[0].error}</p>}
      {item.current_version > 0 &&
        item.current_version < item.latest_version && (
          <p>
            Showing the last indexed version. The latest replacement is not
            active.
          </p>
        )}
      <dl>
        {rows.map(
          ([key, value]) =>
            value !== null &&
            value !== "" && (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ),
        )}
      </dl>
      {item.original_filename ? (
        <a
          className={styles.download}
          href={server + "/" + path + "/documents/" + item.id + "/download"}
        >
          <Download size={16} /> Download original
        </a>
      ) : (
        <p className="whitespace-pre-wrap">{item.answer ?? item.content}</p>
      )}
      <div className={styles.footer}>
        <button onClick={close}>Close</button>
        <button
          className={styles.primary}
          onClick={edit}
          disabled={!["Ready", "Failed"].includes(item.processing_status)}
        >
          {item.original_filename ? "Replace" : "Edit"}
        </button>
      </div>
    </Dialog>
  );
}
