import { useState } from "react";
import { Clipboard, Code2, ExternalLink } from "lucide-react";
import { useResource } from "../account";
import s from "./playground.module.css";
export function Publication({ path }: { path: string }) {
  const { data, error, refresh } = useResource<{
    public_id: string | null;
    status: string;
    visibility: string;
  }>(path + "/publication");
  const [copied, mark] = useState("");
  if (error)
    return (
      <div role="alert">
        {error} <button onClick={refresh}>Retry</button>
      </div>
    );
  if (!data) return <small>Checking publication…</small>;
  const url = location.origin + "/chat/" + data.public_id;
  async function copy(embed: boolean) {
    try {
      await navigator.clipboard.writeText(
        embed
          ? '<iframe title="Chat assistant" src="' +
              url +
              '" width="100%" height="640" style="border:0" loading="lazy" allow="clipboard-write"></iframe>'
          : url,
      );
      mark(embed ? "Embed code copied" : "Link copied");
    } catch {
      mark("Clipboard access denied. Allow clipboard access and retry.");
    }
  }
  return (
    <div className={s.sharing}>
      {data.public_id && data.status === "PUBLISHED" && (
        <>
          <input
            readOnly
            aria-label="Chatbot link"
            value={url}
            onFocus={(e) => e.target.select()}
          />
          <div className={s.linkActions}>
            <button onClick={() => copy(false)}>
              <Clipboard size={15} />
              Copy Link
            </button>
            <a href={url} target="_blank" rel="noopener noreferrer">
              Open Chatbot <ExternalLink size={14} />
            </a>
          </div>
          {data.visibility === "PUBLIC" && (
            <button onClick={() => copy(true)}>
              <Code2 size={16} />
              Copy Embed Code
            </button>
          )}

          {copied && <small aria-live="polite">{copied}</small>}
        </>
      )}
      {data.status !== "PUBLISHED" && (
        <small>
          {data.status === "PAUSED"
            ? "Reactivate to restore the existing link."
            : "Add a purpose and indexed knowledge, then publish to get a link."}
        </small>
      )}
    </div>
  );
}
