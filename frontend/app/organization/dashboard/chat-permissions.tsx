import { useState } from "react";
import { ChevronDown, UserPlus, ShieldCheck } from "lucide-react";
import { useResource } from "../../account";
import { api, message } from "../../api-client";
import { visibility, type Visibility } from "../../knowledge/visibility";
import kit from "../../knowledge/knowledge.module.css";
import s from "../../knowledge/operations.module.css";

const route = "api/v1/organization/chat-permissions";
const access = "api/v1/organization/chat-access";
type Bot = {
  id: string;
  name: string;
  visibility: Visibility;
  status: string;
  people: number;
};
type Person = { id: string; email: string; name: string };

function People({ bot, refresh }: { bot: Bot; refresh: () => void }) {
  const [offset, page] = useState(0);
  const list = useResource<Person[]>(
    access + "?status=APPROVED&chatbot_id=" + bot.id + "&offset=" + offset,
  );
  const [busy, setBusy] = useState(false);
  const [failure, fail] = useState("");
  const [feedback, tell] = useState("");
  async function change(form: HTMLFormElement | null, person?: Person) {
    if (
      busy ||
      (person && !confirm("Remove " + person.email + " from " + bot.name + "?"))
    )
      return;
    setBusy(true);
    fail("");
    tell("");
    try {
      if (form) {
        const email = String(new FormData(form).get("email")).trim();
        await api(route + "/" + bot.id, { email });
        form.reset();
        page(0);
        tell(email + " added. Share the chatbot link with them.");
      } else if (person) {
        await api(access + "/" + person.id, { action: "REVOKE" });
        if (offset && list.data?.length === 1) page(offset - 20);
        tell("Access removed for " + person.email);
      }
      refresh();
      list.refresh();
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <form
        className={s.actions}
        onSubmit={(e) => {
          e.preventDefault();
          void change(e.currentTarget);
        }}
      >
        <label className="min-w-0 flex-1 basis-56">
          Email address
          <input
            className="mt-1"
            type="email"
            required
            name="email"
            placeholder="name@example.com"
            maxLength={254}
          />
        </label>
        <button disabled={busy} className={kit.primary + " self-end"}>
          <UserPlus size={16} />
          Add email
        </button>
      </form>
      <small>
        People can register later using the same email. Adding an email grants
        chat access only.
      </small>
      {feedback && <p role="status">{feedback}</p>}
      {failure && <p role="alert">{failure}</p>}
      {list.error ? (
        <p role="alert">
          {list.error} <button onClick={list.refresh}>Retry</button>
        </p>
      ) : !list.data ? (
        <p>Loading people…</p>
      ) : !list.data.length ? (
        <p>No approved emails yet.</p>
      ) : (
        list.data.map((person) => (
          <div
            key={person.id}
            className={
              s.actions + " justify-between border-t border-stone-200 pt-3"
            }
          >
            <div className="min-w-0">
              {person.name !== person.email && (
                <b className="block">{person.name}</b>
              )}
              {person.email}
            </div>
            <button disabled={busy} onClick={() => change(null, person)}>
              Remove
            </button>
          </div>
        ))
      )}
      <div className={s.actions}>
        {offset > 0 && (
          <button onClick={() => page(offset - 20)}>Previous</button>
        )}
        {list.data?.length === 20 && (
          <button onClick={() => page(offset + 20)}>Next</button>
        )}
      </div>
    </>
  );
}

export default function ChatPermissions() {
  const [offset, page] = useState(0);
  const bots = useResource<Bot[]>(route + "?offset=" + offset);
  const [selected, select] = useState("");
  return (
    <section className={kit.base}>
      <h1>Chatbot Permissions</h1>
      <p>
        Choose an organization chatbot to manage approved emails. To change
        visibility, open{" "}
        <a className="font-semibold text-orange-800" href="#chatbots">
          My Chatbots
        </a>{" "}
        and select Status & access.
      </p>
      {bots.error ? (
        <p role="alert">
          {bots.error} <button onClick={bots.refresh}>Retry</button>
        </p>
      ) : !bots.data ? (
        <p>Loading chatbots…</p>
      ) : !bots.data.length ? (
        <p>No chatbots on this page.</p>
      ) : (
        bots.data.map((bot) => (
          <article key={bot.id} className={s.item}>
            <div className={s.actions + " justify-between"}>
              <div>
                <h2>{bot.name}</h2>
                <small>
                  {visibility[bot.visibility].label} ·{" "}
                  {bot.status.toLowerCase().replaceAll("_", " ")}
                </small>
              </div>
              {bot.visibility === "ORGANIZATION" && (
                <button
                  aria-expanded={selected === bot.id}
                  onClick={() => select(selected === bot.id ? "" : bot.id)}
                >
                  <ShieldCheck size={16} />
                  Manage emails ({bot.people})<ChevronDown size={15} />
                </button>
              )}
            </div>
            <p>{visibility[bot.visibility].description}</p>
            {selected === bot.id && bot.visibility === "ORGANIZATION" && (
              <People bot={bot} refresh={bots.refresh} />
            )}
          </article>
        ))
      )}
      <div className={s.actions}>
        {offset > 0 && (
          <button onClick={() => page(offset - 20)}>Previous chatbots</button>
        )}
        {bots.data?.length === 20 && (
          <button onClick={() => page(offset + 20)}>More chatbots</button>
        )}
      </div>
    </section>
  );
}
