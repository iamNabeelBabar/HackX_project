import { useState } from "react";
import {
  Settings2,
  BookOpen,
  SlidersHorizontal,
  ChevronDown,
  Power,
} from "lucide-react";
import { api, message } from "../api-client";
import Policies from "./policies";
import kit from "./knowledge.module.css";
import s from "./playground.module.css";

export type Config = {
  name: string;
  avatar: string;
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
  visibility: string;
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
}: {
  path: string;
  cfg: Config;
  organization: boolean;
  refresh: () => void;
}) {
  const [busy, working] = useState(false);
  const [failure, fail] = useState("");
  const [saved, setSaved] = useState(false);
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
    working(true);
    fail("");
    const fd = new FormData(form);
    const data = Object.fromEntries(
      Object.entries(cfg).map(([key, value]) => {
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
      setSaved(true);
      refresh();
    } catch (e) {
      fail(message(e));
    } finally {
      working(false);
    }
  }
  return (
    <aside className={s.stack}>
      <form
        className={s.stack}
        onChange={() => setSaved(false)}
        onSubmit={(e) => {
          e.preventDefault();
          const button = (e.nativeEvent as SubmitEvent).submitter;
          void save(
            e.currentTarget,
            button instanceof HTMLButtonElement ? button.value : undefined,
          );
        }}
      >
        <button
          hidden
          type="submit"
          style={{ display: "none" }}
          disabled={busy}
        >
          Save
        </button>
        <button
          className={kit.primary}
          disabled={busy}
          value={cfg.status === "PUBLISHED" ? "PAUSED" : "PUBLISHED"}
        >
          {cfg.status === "PUBLISHED"
            ? "Pause chatbot"
            : cfg.status === "PAUSED"
              ? "Reactivate chatbot"
              : "Publish chatbot"}
        </button>
        <small>
          Publishing saves all fields. Set a purpose, choose visibility and
          index knowledge first.
        </small>
        <details className={s.group} open>
          <summary>
            <Settings2 size={16} />
            Identity <ChevronDown size={15} />
          </summary>
          <div className={s.stack}>
            {field("name", "Chatbot name")}
            {field("avatar", "Avatar · emoji or initials")}
            {field("description", "Description", undefined, true)}
            {field("purpose", "Purpose")}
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
            {field(
              "visibility",
              "Visibility",
              organization || cfg.visibility === "ORGANIZATION"
                ? ["PRIVATE", "ORGANIZATION", "AUTHENTICATED", "PUBLIC"]
                : ["PRIVATE", "AUTHENTICATED", "PUBLIC"],
            )}
            <small>
              Public allows guests. Authenticated requires sign-in. Private and
              organization access are limited to authorized managers.
            </small>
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
            Behavior <ChevronDown size={15} />
          </summary>
          <div className={s.stack}>
            {field("welcome_message", "Welcome message", undefined, true)}
            {field("starters", "Starters · one per line")}
            {field("instructions", "Custom instructions", undefined, true)}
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
            {field("allowed_topics", "Allowed topics · one per line")}
            {field("restricted_topics", "Restricted topics · one per line")}
            {field("rejection", "Rejection message", undefined, true)}
            {field("fallback", "Fallback message", undefined, true)}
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
        <button className={kit.primary + " " + s.save} disabled={busy}>
          {busy ? "Saving…" : "Save configuration"}
        </button>
        {saved && <small role="status">Configuration saved</small>}
        {failure && <div role="alert">{failure}</div>}
      </form>
      <Policies path={path + "/policies"} label="Chatbot policies" />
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
                fail(message(e));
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
