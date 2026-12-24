import { useSyncExternalStore } from "react";
import { empty, type Fields, type Key } from "./workflow";

type Request = Fields & { id: string; submitted: number; approved: boolean };
const prefix = "shadow-byte:registration:";
const active = "shadow-byte:applicant";
const changed = "registration-change";

function subscribe(refresh: () => void) {
  const events = ["storage", "pageshow", changed];
  events.forEach(event => window.addEventListener(event, refresh));
  return () => events.forEach(event => window.removeEventListener(event, refresh));
}

function snapshot() {
  try {
    const requests = Object.keys(localStorage).filter(key => key.startsWith(prefix))
      .sort().map(key => [key, localStorage.getItem(key)]);
    return JSON.stringify({ requests, id: sessionStorage.getItem(active) });
  } catch {
    return "";
  }
}

function parse([key, raw]: [string, string]): Request[] {
  try {
    const item = JSON.parse(raw);
    if (typeof item.id === "string" && prefix + item.id === key &&
        Number.isFinite(item.submitted) && typeof item.approved === "boolean" &&
        Object.keys(empty).every(field => typeof item[field] === "string")) return [item];
  } catch {
    // A damaged demo record should not hide the other requests.
  }
  return [];
}

export function useRequests() {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const data: { requests: [string, string][]; id: string | null } =
    raw ? JSON.parse(raw) : { requests: [], id: null };
  const requests = data.requests.flatMap(parse).sort((a,b) => b.submitted - a.submitted);
  return { loading: raw === null, blocked: raw === "", requests,
    current: requests.find(item => item.id === data.id) };
}

function save(item: Request) {
  localStorage.setItem(prefix + item.id, JSON.stringify(item));
  window.dispatchEvent(new Event(changed));
}

export function submitRequest(fields: Fields) {
  const id = crypto.randomUUID();
  const trimmed = { ...fields };
  for (const key of Object.keys(empty) as Key[]) trimmed[key] = fields[key].trim();
  sessionStorage.setItem(active, id);
  save({ ...trimmed, id, submitted: Date.now(), approved: false });
}

export function approveRequest(id: string) {
  const key = prefix + id;
  const [item] = parse([key, localStorage.getItem(key) ?? ""]);
  if (!item) throw new Error("Request unavailable");
  if (!item.approved) save({ ...item, approved: true });
}

export function resetRequest(id: string) {
  localStorage.removeItem(prefix + id);
  sessionStorage.removeItem(active);
  window.dispatchEvent(new Event(changed));
}
