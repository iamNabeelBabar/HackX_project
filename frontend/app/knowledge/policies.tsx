import { useState } from "react";
import { ChevronDown, ShieldCheck } from "lucide-react";
import { api, message } from "../api-client";
import { useResource } from "../account";
import type { Bot } from "./client";
import kit from "./knowledge.module.css";
import s from "./playground.module.css";

type Rule = {
  id: string;
  name: string;
  instruction: string;
  enabled: boolean;
  version: number;
  enforcement_action: string;
  policy_type: string;
  organization_id: number | null;
  chatbot_id: string | null;
  phrases: string[];
};
export default function Policies({
  path,
  label,
  bots,
  platform = false,
}: {
  path: string;
  label: string;
  bots?: Bot[];
  platform?: boolean;
}) {
  const [offset, page] = useState(0);
  const [open, toggle] = useState(platform);
  const { data, error, refresh } = useResource<Rule[]>(
    open ? path + "?offset=" + offset : null,
  );
  const [failure, fail] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [edit, select] = useState<Rule>();
  const [created, resetForm] = useState(0);
  const phrases = (
    <label>
      Exact phrases · comma separated
      <input name="phrases" defaultValue={edit?.phrases.join(", ")} />
    </label>
  );
  async function save(payload?: unknown, row?: Rule) {
    if (!payload && !confirm("Remove this policy?")) return;
    setBusy(true);
    fail("");
    setNotice("");
    try {
      await api(
        row ? "api/v1/policies/" + row.id : path,
        payload,
        !payload ? "DELETE" : row ? "PATCH" : "POST",
      );
      if (!row) {
        resetForm((n) => n + 1);
        page(0);
      }
      if (platform)
        setNotice(payload ? "Restriction saved." : "Restriction removed.");
      select(undefined);
      refresh();
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={kit.base}>
      <details
        className={s.group}
        open={open}
        onToggle={(e) => toggle(e.currentTarget.open)}
      >
        <summary>
          <ShieldCheck size={16} />
          {label}
          <ChevronDown size={15} />
        </summary>
        <div className={s.stack}>
          {notice && <p role="status">{notice}</p>}
          {(failure || error) && (
            <div role="alert">
              {failure || error} <button onClick={refresh}>Reload</button>
            </div>
          )}
          {!data && !error && <small>Loading rules…</small>}
          {data?.length === 0 && <small>No rules at this level.</small>}
          {data?.map((r) => (
            <article key={r.id}>
              <strong>
                {r.name} · v{r.version}
              </strong>
              <small>
                {r.enforcement_action} · {r.enabled ? "Enabled" : "Disabled"}
                {(platform || bots) &&
                  " · " +
                    (r.chatbot_id ||
                      (r.organization_id
                        ? "Organization " + r.organization_id
                        : "All bots"))}
              </small>
              <p>{r.instruction}</p>
              <div className={s.row}>
                <button
                  disabled={busy}
                  onClick={() => {
                    setNotice("");
                    select(r);
                  }}
                >
                  Edit
                </button>
                <button
                  disabled={busy}
                  onClick={() => save({ enabled: !r.enabled }, r)}
                >
                  {r.enabled ? "Disable" : "Enable"}
                </button>
                <button disabled={busy} onClick={() => save(undefined, r)}>
                  Remove
                </button>
              </div>
            </article>
          ))}
          <div className={s.row}>
            {offset > 0 && (
              <button onClick={() => page(offset - 100)}>Previous</button>
            )}
            {data?.length === 100 && (
              <button onClick={() => page(offset + 100)}>More</button>
            )}
          </div>
          <form
            className={s.stack}
            key={edit?.id ?? created}
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const payload = Object.fromEntries(fd);
              const org = fd.get("organization_id");
              const bot = fd.get("chatbot_id");
              delete payload.organization_id;
              delete payload.chatbot_id;
              void save(
                {
                  ...payload,
                  phrases: String(fd.get("phrases"))
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean),
                  ...(org ? { organization_id: Number(org) } : {}),
                  ...(bot ? { chatbot_id: bot } : {}),
                },
                edit,
              );
            }}
          >
            <b>{edit ? "Edit restriction" : "Add restriction"}</b>
            {platform && !edit && (
              <p>
                Applies to all chatbots by default. Choose Block to reject
                matching questions.
              </p>
            )}
            {!edit && bots && (
              <label>
                Scope
                <select name="chatbot_id">
                  <option value="">All organization bots</option>
                  {bots.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Name
              <input
                name="name"
                placeholder={platform ? "e.g. Medical questions" : undefined}
                defaultValue={edit?.name}
                maxLength={120}
                required
              />
            </label>
            <label>
              Instruction
              <textarea
                required
                maxLength={600}
                name="instruction"
                rows={platform ? 4 : undefined}
                placeholder={
                  platform
                    ? "Do not answer medical questions, including requests for diagnoses, treatments or medication advice."
                    : undefined
                }
                defaultValue={edit?.instruction}
              />
            </label>
            {!platform && phrases}
            <div className={platform ? "grid gap-4 sm:grid-cols-2" : s.stack}>
              <label>
                Category
                <select name="policy_type" defaultValue={edit?.policy_type}>
                  {[
                    "CUSTOM",
                    "MEDICAL_ADVICE",
                    "DANGEROUS",
                    "SENSITIVE_INFORMATION",
                    "PROMPT_INJECTION",
                  ].map((k) => (
                    <option key={k} value={k}>
                      {k.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Action
                <select
                  name="enforcement_action"
                  defaultValue={edit?.enforcement_action}
                >
                  {["BLOCK", "CLARIFY", "REDIRECT", "REQUIRE_HUMAN_REVIEW"].map(
                    (k) => (
                      <option key={k} value={k}>
                        {k.replaceAll("_", " ")}
                      </option>
                    ),
                  )}
                </select>
              </label>
            </div>
            {platform && (
              <details open={!!edit?.phrases.length} className={s.stack}>
                <summary>
                  {!edit ? "Scope and exact phrases" : "Exact phrases"}
                  <ChevronDown size={15} />
                </summary>
                {!edit && (
                  <>
                    <label>
                      Organization ID · optional
                      <input name="organization_id" type="number" min={1} />
                    </label>
                    <label>
                      Chatbot ID · optional
                      <input name="chatbot_id" />
                    </label>
                    <small>
                      Leaving both blank applies this rule to all chatbots.
                    </small>
                  </>
                )}
                {phrases}
              </details>
            )}
            <div className={s.row}>
              <button className={kit.primary} disabled={busy}>
                {edit
                  ? "Save changes"
                  : platform
                    ? "Save instruction"
                    : "Add policy"}
              </button>
              {edit && (
                <button type="button" onClick={() => select(undefined)}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        </div>
      </details>
    </div>
  );
}
