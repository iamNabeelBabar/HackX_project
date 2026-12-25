import { useState } from "react";
import { Check, Mail, RefreshCw, ShieldX, X } from "lucide-react";
import { useResource } from "../../account";
import { api, message } from "../../api-client";
import kit from "../../knowledge/knowledge.module.css";
import s from "../../knowledge/operations.module.css";

const statuses = ["Pending", "Approved", "Declined", "Revoked"] as const;
const route = "api/v1/organization/chat-access";
type Row = {
  id: string;
  name: string;
  email: string;
  chatbot: string;
  created_at: string;
  notified_at: string | null;
};
type Decision = "APPROVE" | "DECLINE" | "REVOKE" | "RESEND";

export default function AccessRequests() {
  const [status, select] = useState<(typeof statuses)[number]>("Pending");
  const [offset, page] = useState(0);
  const [busy, working] = useState(false);
  const [error, fail] = useState("");
  const [feedback, tell] = useState("");
  const list = useResource<Row[]>(
    route + "?status=" + status.toUpperCase() + "&offset=" + offset,
    30000,
  );
  async function decide(row: Row, action: Decision) {
    if (
      action === "REVOKE" &&
      !confirm("Remove " + row.email + "’s access to " + row.chatbot + "?")
    )
      return;
    working(true);
    fail("");
    tell("");
    try {
      const result = await api<{ notified: boolean }>(route + "/" + row.id, {
        action,
      });
      if (action === "APPROVE" || action === "RESEND") {
        tell(
          result.notified
            ? "Access approved. Email sent to " + row.email + "."
            : "Access approved, but the email failed. Open Approved to retry delivery.",
        );
      } else
        tell(
          action === "REVOKE" ? "Chatbot access removed." : "Request declined.",
        );
      if (action !== "RESEND" && offset && list.data?.length === 1)
        page(offset - 20);
      list.refresh();
    } catch (e) {
      fail(message(e));
      list.refresh();
    } finally {
      working(false);
    }
  }
  const disabled = busy || list.checking;
  return (
    <section className={kit.base}>
      <h1>Access Requests</h1>
      <p className={s.caption}>
        Approval lets someone chat with the named chatbot. It does not give
        access to your workspace or other chats.
      </p>
      <div className={s.actions}>
        <select
          aria-label="Request status"
          value={status}
          disabled={busy}
          onChange={(e) => {
            select(e.target.value as typeof status);
            page(0);
            tell("");
            fail("");
          }}
        >
          {statuses.map((label) => (
            <option key={label}>{label}</option>
          ))}
        </select>
        <button disabled={disabled} onClick={list.refresh}>
          <RefreshCw size={16} /> Refresh
        </button>
      </div>
      {feedback && <p role="status">{feedback}</p>}
      {(list.error || error) && <p role="alert">{list.error || error}</p>}
      {!list.error && !list.data && <p>Loading requests…</p>}
      {list.data?.length === 0 && (
        <p className={s.item}>No {status.toLowerCase()} requests.</p>
      )}
      {list.data?.map((row) => (
        <article className={s.item} key={row.id}>
          <small>
            {row.chatbot} · Requested{" "}
            {new Date(row.created_at).toLocaleString()}
          </small>
          <div>
            <h2>{row.name}</h2>
            {row.name !== row.email && <p>{row.email}</p>}
          </div>
          {status === "Pending" && (
            <div className={s.actions}>
              <button
                className={kit.primary}
                disabled={disabled}
                onClick={() => decide(row, "APPROVE")}
              >
                <Check size={16} />
                Approve & email
              </button>
              <button
                disabled={disabled}
                onClick={() => decide(row, "DECLINE")}
              >
                <X size={16} />
                Decline
              </button>
            </div>
          )}
          {status === "Approved" && (
            <div className={s.actions}>
              {row.notified_at ? (
                <small>
                  Email sent {new Date(row.notified_at).toLocaleString()}
                </small>
              ) : (
                <button
                  disabled={disabled}
                  onClick={() => decide(row, "RESEND")}
                >
                  <Mail size={16} />
                  Send access email
                </button>
              )}
              <button disabled={disabled} onClick={() => decide(row, "REVOKE")}>
                <ShieldX size={16} />
                Revoke access
              </button>
            </div>
          )}
        </article>
      ))}
      <div className={s.actions}>
        {offset > 0 && (
          <button disabled={disabled} onClick={() => page(offset - 20)}>
            Previous
          </button>
        )}
        {list.data?.length === 20 && (
          <button disabled={disabled} onClick={() => page(offset + 20)}>
            Next
          </button>
        )}
      </div>
    </section>
  );
}
