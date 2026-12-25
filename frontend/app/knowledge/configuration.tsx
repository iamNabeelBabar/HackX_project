import { useState } from "react";
import {
  Settings2,
  BookOpen,
  SlidersHorizontal,
  ChevronDown,
  Power,
} from "lucide-react";
import { api, message } from "../api-client";
import { visibility, type Visibility } from "./visibility";

import s from "./playground.module.css";

export type Config = {
  name: string;
  description: string;
  purpose: string;
  target_audience: string;
  welcome_message: string;
  starters: string[];
  instructions: string;
  tone: string;
  length: string;
  language: string;
  allowed_topics: string[];
  restricted_topics: string[];
  rejection: string;
  fallback: string;
  show_citations: boolean;
  memory_turns: number;
  top_k: number;
  max_chunks: number;
  threshold: number;
  context_tokens: number;
  rerank: boolean;
  knowledge_types: string[];
  visibility: Visibility;
  warning_limit: number;
  suspension_days: number;
  warning_categories: string[];
  status: string;
};

const sources = {
  DOCUMENT: "Documents",
  MANUAL_TEXT: "Manual text",
  MANUAL_FAQ: "Manual FAQs",
  AI_GENERATED_FAQ: "Approved AI FAQs",
  HUMAN_APPROVED_ANSWER: "Approved answers",
};
export default function Configuration({
  path,
  cfg,
  organization,
  refresh,
  busy,
  working,
  feedback,
  previewTitle,
}: {
  path: string;
  cfg: Config;
  organization: boolean;
  refresh: () => void;
  busy: boolean;
  working: (v: boolean) => void;
  feedback: (v: string, failed?: boolean) => void;
  previewTitle: (title: string) => void;
}) {
  const [mode, setMode] = useState(cfg.visibility);
  function field(
    key: keyof Config,
    title: string,
    choices?: string[],
    long = false,
  ) {
    const value = cfg[key];
    if (typeof value === "boolean")
      return (
        <label>
          <input type="checkbox" name={key} defaultChecked={value} /> {title}
        </label>
      );
    return (
      <label>
        {title}
        {choices ? (
          <select name={key} defaultValue={String(value)}>
            {choices.map((v) => (
              <option key={v} value={v}>
                {v.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        ) : long || Array.isArray(value) ? (
          <textarea
            name={key}
            rows={3}
            defaultValue={Array.isArray(value) ? value.join("\n") : value}
          />
        ) : (
          <input
            name={key}
            onChange={
              key === "name"
                ? (event) => previewTitle(event.target.value)
                : undefined
            }
            maxLength={key === "name" ? 120 : undefined}
            type={typeof value === "number" ? "number" : "text"}
            required={
              typeof value === "number" || key === "name" || key === "language"
            }
            step={key === "threshold" ? "0.01" : undefined}
            defaultValue={value}
          />
        )}
      </label>
    );
  }
  async function save(form: HTMLFormElement, status?: string) {
    if (busy) return;
    working(true);
    feedback("");
    const fd = new FormData(form);
    const data = Object.fromEntries(
      Object.entries(cfg)
        .filter(([key]) => form.elements.namedItem(key) !== null)
        .map(([key, value]) => {
          const raw = String(fd.get(key) ?? "");
          return [
            key,
            key === "knowledge_types" || key === "warning_categories"
              ? fd.getAll(key)
              : typeof value === "boolean"
                ? fd.has(key)
                : typeof value === "number"
                  ? Number(raw)
                  : Array.isArray(value)
                    ? raw
                        .split("\n")
                        .map((t) => t.trim())
                        .filter(Boolean)
                    : raw,
          ];
        }),
    );
    try {
      await api(
        path + "/configuration",
        { ...data, status: status || data.status },
        "PATCH",
      );
      feedback("Changes saved");
      refresh();
    } catch (e) {
      feedback(message(e), true);
    } finally {
      working(false);
    }
  }
  return (
    <aside className={s.stack}>
      <form
        className={s.stack}
        id="chatbot-configuration"
        onInvalidCapture={(e) => {
          const section = (e.target as HTMLElement).closest("details");
          if (section) section.open = true;
        }}
        onChange={() => feedback("Unsaved changes")}
        onSubmit={(e) => {
          e.preventDefault();
          const button = (e.nativeEvent as SubmitEvent).submitter;
          void save(
            e.currentTarget,
            button instanceof HTMLButtonElement ? button.value : undefined,
          );
        }}
      >
        <details className={s.group} open>
          <summary>
            <Settings2 size={16} />
            Chatbot details <ChevronDown size={15} />
          </summary>
          <div className={s.stack}>
            {field("name", "Chatbot title")}
            {field("purpose", "Purpose")}
            {field("description", "Description", undefined, true)}
            {field("target_audience", "Target audience")}
          </div>
        </details>
        <details className={s.group} key={cfg.status}>
          <summary>
            <Power size={16} />
            Status & access
            <ChevronDown size={15} />
          </summary>
          <div className={s.stack}>
            {field("status", "Status", [
              "DRAFT",
              "TESTING",
              "PENDING_APPROVAL",
              "PUBLISHED",
              "PAUSED",
              "ARCHIVED",
            ])}
            <label>
              Who can use this chatbot?
              <select
                name="visibility"
                value={mode}
                onChange={(e) => setMode(e.target.value as Visibility)}
              >
                {(Object.keys(visibility) as Visibility[])
                  .filter(
                    (v) =>
                      v !== "ORGANIZATION" ||
                      organization ||
                      cfg.visibility === "ORGANIZATION",
                  )
                  .map((v) => (
                    <option key={v} value={v}>
                      {visibility[v].label}
                    </option>
                  ))}
              </select>
            </label>
            <small>{visibility[mode].description}</small>
            {mode === "ORGANIZATION" && organization && (
              <small>
                Save changes before managing emails in{" "}
                <a
                  className="font-semibold text-orange-800"
                  href="#permissions"
                >
                  Chatbot Permissions
                </a>
                .
              </small>
            )}
            {field("warning_limit", "Warnings before suspension")}
            {field("suspension_days", "Suspension days")}
            <small>Count only confirmed high-risk requests</small>
            {["DANGEROUS", "PROMPT_INJECTION"].map((type) => (
              <label key={type}>
                <input
                  name="warning_categories"
                  type="checkbox"
                  value={type}
                  defaultChecked={cfg.warning_categories.includes(type)}
                />{" "}
                {type === "DANGEROUS"
                  ? "Dangerous instructions"
                  : "Prompt overrides"}
              </label>
            ))}
          </div>
        </details>
        <details className={s.group}>
          <summary>
            <SlidersHorizontal size={16} />
            Welcome & style <ChevronDown size={15} />
          </summary>
          <div className={s.stack}>
            {field("welcome_message", "Welcome message", undefined, true)}
            {field("starters", "Starters · one per line")}

            {field("tone", "Tone", [
              "Professional",
              "Friendly",
              "Formal",
              "Educational",
              "Concise",
              "Custom",
            ])}
            {field("length", "Length", ["Short", "Balanced", "Detailed"])}
            {field("language", "Language")}
            {field("memory_turns", "Recent questions · 0–10")}
          </div>
        </details>
        <details className={s.group}>
          <summary>
            <BookOpen size={16} />
            Knowledge & retrieval <ChevronDown size={15} />
          </summary>
          <div className={s.stack}>
            {Object.entries(sources).map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  name="knowledge_types"
                  value={key}
                  defaultChecked={cfg.knowledge_types.includes(key)}
                />{" "}
                {label}
              </label>
            ))}
            {field("top_k", "Candidates · 1–50")}
            {field("max_chunks", "Evidence chunks · 1–10")}
            {field("threshold", "Minimum cosine score · −1 to 1")}
            {field("context_tokens", "Context tokens · 256–8,000")}
            {field("rerank", "Rerank with keywords")}
            {field("show_citations", "Show citations")}
          </div>
        </details>
      </form>
      {organization && (
        <details className={s.group}>
          <summary>Assigned manager</summary>
          <form
            className={s.stack}
            onSubmit={async (e) => {
              e.preventDefault();
              const id = new FormData(e.currentTarget).get("user");
              if (
                !confirm(
                  id
                    ? "Give this account configuration and test access?"
                    : "Revoke delegated access?",
                )
              )
                return;
              try {
                await api(
                  path + "/assignment",
                  { user_id: id ? Number(id) : null },
                  "PUT",
                );
                alert("Assignment updated.");
              } catch (e) {
                feedback(message(e), true);
              }
            }}
          >
            <label>
              User ID
              <input name="user" type="number" min={1} />
            </label>
            <small>Leave blank to revoke access.</small>
            <button>Update assignment</button>
          </form>
        </details>
      )}
    </aside>
  );
}
