import { useState } from "react";
import {
  CheckCircle2,
  PencilLine,
  ShieldBan,
  ScrollText,
  Save,
  X,
} from "lucide-react";
import { useResource } from "../account";
import { api, message } from "../api-client";
import { root, type Bot } from "./client";
import type { Config } from "./configuration";
import Policies from "./policies";
import kit from "./knowledge.module.css";
import s from "./instructions.module.css";

export default function Instructions({ bots }: { bots: Bot[] }) {
  const [selected, select] = useState("");
  const [dirty, mark] = useState(false);
  function open(id: string) {
    if (dirty && !confirm("Discard your unsaved instructions?")) return;
    mark(false);
    select(id);
  }
  return (
    <>
      <p className={s.hint}>
        Choose a chatbot to set its response style, allowed topics and
        restrictions. Changes apply to new replies as soon as you save.
      </p>
      {bots.map((bot) => (
        <section key={bot.id} className={s.card}>
          <header>
            <ScrollText size={20} />
            <h2>{bot.name}</h2>
            <button
              aria-expanded={bot.id === selected}
              onClick={() => open(selected === bot.id ? "" : bot.id)}
            >
              {selected === bot.id ? (
                <>
                  <X size={15} />
                  Close
                </>
              ) : (
                <>
                  <PencilLine size={15} />
                  Edit instructions
                </>
              )}
            </button>
          </header>
          {selected === bot.id && (
            <Editor path={root + "/" + bot.id} mark={mark} />
          )}
        </section>
      ))}
    </>
  );
}

function Editor({ path, mark }: { path: string; mark: (v: boolean) => void }) {
  const config = useResource<Config>(path + "/configuration");
  const [busy, working] = useState(false);
  const [error, fail] = useState("");
  const [saved, tell] = useState(false);
  const cfg = config.data;
  if (config.error)
    return (
      <p role="alert">
        {config.error} <button onClick={config.refresh}>Retry</button>
      </p>
    );
  if (!cfg) return <p className={s.hint}>Loading instructions…</p>;
  async function save(form: HTMLFormElement) {
    const data = new FormData(form);
    function topics(key: string) {
      return [
        ...new Set(
          String(data.get(key))
            .split("\n")
            .map((v) => v.trim())
            .filter(Boolean),
        ),
      ];
    }
    const allowed_topics = topics("allowed_topics"),
      restricted_topics = topics("restricted_topics");
    fail("");
    if (
      [allowed_topics, restricted_topics].some(
        (list) => list.length > 12 || list.some((t) => t.length > 120),
      )
    ) {
      fail("Use up to 12 topics per list and 120 characters per topic.");
      return;
    }
    if (
      allowed_topics.some((t) =>
        restricted_topics.some((r) => r.toLowerCase() === t.toLowerCase()),
      )
    ) {
      fail(
        "Remove the duplicate topic from either the allowed or restricted list.",
      );
      return;
    }
    working(true);
    try {
      await api(
        path + "/configuration",
        {
          instructions: data.get("instructions"),
          allowed_topics,
          restricted_topics,
          rejection: data.get("rejection"),
          fallback: data.get("fallback"),
        },
        "PATCH",
      );
      tell(true);
      mark(false);
    } catch (e) {
      fail(message(e));
    } finally {
      working(false);
    }
  }
  return (
    <div className={s.editor}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(e.currentTarget);
        }}
        onChange={() => {
          mark(true);
          tell(false);
          fail("");
        }}
      >
        <fieldset disabled={busy}>
          <label>
            Response instructions
            <textarea
              name="instructions"
              defaultValue={cfg.instructions}
              rows={4}
              maxLength={1500}
              placeholder="Use clear language. Explain eligibility first, then list required documents."
            />
            <small>
              Describe how to respond. Use the topic lists below to control what
              the chatbot answers.
            </small>
          </label>
          <div className={s.pair}>
            <label>
              <b>
                <CheckCircle2 size={17} />
                What to answer
              </b>
              <textarea
                name="allowed_topics"
                defaultValue={cfg.allowed_topics.join("\n")}
                rows={5}
                placeholder={"Admission requirements\nApplication deadlines"}
              />
              <small>
                One topic per line. Leave blank for all permitted topics.
                Include topics covered by your FAQs.
              </small>
            </label>
            <label>
              <b>
                <ShieldBan size={17} />
                What to refuse
              </b>
              <textarea
                name="restricted_topics"
                defaultValue={cfg.restricted_topics.join("\n")}
                rows={5}
                placeholder={"Personal student records\nExam answer keys"}
              />
              <small>
                One restricted topic per line. Platform and organization
                policies always apply.
              </small>
            </label>
            <label>
              When a question is restricted
              <textarea
                required
                name="rejection"
                rows={3}
                maxLength={500}
                defaultValue={cfg.rejection}
              />
            </label>
            <label>
              When knowledge is missing
              <textarea
                required
                name="fallback"
                rows={3}
                maxLength={500}
                defaultValue={cfg.fallback}
              />
            </label>
          </div>
          <footer>
            {error && <p role="alert">{error}</p>}
            {saved && <span role="status">Instructions saved</span>}
            <button className={kit.primary}>
              <Save size={16} />
              {busy ? "Saving…" : "Save instructions"}
            </button>
          </footer>
        </fieldset>
      </form>
      <Policies path={path + "/policies"} label="Additional chatbot policies" />
    </div>
  );
}
