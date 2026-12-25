import { ApiError, server } from "../api-client";

export type Bot = { id: string; name: string };
export const root = "api/v1/chatbots";
export const labels = {
  DOCUMENT: "Document",
  MANUAL_FAQ: "FAQ",
  AI_GENERATED_FAQ: "AI FAQ",
  HUMAN_APPROVED_ANSWER: "Approved answer",
  MANUAL_TEXT: "Text",
};
export const endpoints = {
  DOCUMENT: "documents",
  MANUAL_FAQ: "faqs",
  AI_GENERATED_FAQ: "faqs",
  HUMAN_APPROVED_ANSWER: "faqs",
  MANUAL_TEXT: "texts",
};
export type Kind = keyof typeof labels;
export type Page<T> = { total: number; items: T[] };
export type Summary = {
  tokens: number;
  cost: string | null;
  documents: number;
  faqs: number;
  texts: number;
  chunks: number;
  ai_tokens: number;
  ai_cost: string | null;
  ai_requests: number;
  pending: number;
  max_mb: number;
  question_limit: number;
  answer_limit: number;
};
export type Source = {
  id: string;
  title: string;
  knowledge_type: Kind;
  processing_status: string;
  visibility_status: string;
  current_version: number;
  latest_version: number;
  total_chunks: number;
  created_at: string;
  updated_at: string;
  effective_from: string | null;
  expires_at: string | null;
  deleted_at: string | null;
  warning?: string;
};
export type Detail = Source &
  Pick<Summary, "tokens" | "cost"> & {
    original_filename: string | null;
    file_size_bytes: number | null;
    total_pages: number | null;
    content: string | null;
    question: string | null;
    answer: string | null;
    stored_visibility: string;
  };
export type Job = {
  id: string;
  source_id: string;
  title: string;
  operation: string;
  status: string;
  processed_chunks: number;
  total_chunks: number;
  error: string | null;
  created_at: string;
  retry_count: number;
  deleted: boolean;
};
export type Preview = {
  preview: string;
  count: number;
  chunks: number;
  documents: number;
  faqs: number;
  texts: number;
};
export type Filter = Record<string, string>;
export type Selection = { filters: Filter; ids?: string[] };
export const dateFields = {
  created_at: "Created date",
  updated_at: "Updated date",
  effective_from: "Effective date",
  expires_at: "Expiration date",
  activated_at: "Activation date",
  deleted_at: "Deletion date",
};
export const ranges = [
  "Today",
  "Yesterday",
  "Last 7 Days",
  "Last 30 Days",
  "This Month",
  "Last Month",
  "This Year",
  "Custom Date Range",
];
export function calendar(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
export function dates(label: string) {
  const day = new Date(),
    start = new Date(day),
    end = new Date(day);
  switch (label) {
    case "Yesterday":
      start.setDate(day.getDate() - 1);
      end.setTime(start.getTime());
      break;
    case "Last 7 Days":
      start.setDate(day.getDate() - 6);
      break;
    case "Last 30 Days":
      start.setDate(day.getDate() - 29);
      break;
    case "This Month":
      start.setDate(1);
      break;
    case "Last Month":
      start.setDate(1);
      start.setMonth(day.getMonth() - 1);
      end.setDate(0);
      break;
    case "This Year":
      start.setMonth(0, 1);
      break;
    case "Today":
      break;
    default:
      return { start: "", end: "" };
  }
  return { start: calendar(start), end: calendar(end) };
}
export const displayDate = (date: string) =>
  new Date(date).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export const cost = (amount: string | null) =>
  amount === null
    ? "Cost unavailable"
    : Number(amount).toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 14,
      });

export function upload(
  path: string,
  file: File,
  metadata: object,
  replace: boolean,
  onProgress: (value: number) => void,
) {
  return new Promise<Source>((resolve, reject) => {
    const xhr = new XMLHttpRequest(),
      body = new FormData();
    body.append("metadata", JSON.stringify(metadata));
    body.append("file", file);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable)
        onProgress(Math.floor((100 * e.loaded) / e.total));
    };
    xhr.open(replace ? "PUT" : "POST", server + "/" + path);
    xhr.withCredentials = true;
    xhr.timeout = 120000;
    xhr.setRequestHeader("X-Shadow-Request", "1");
    xhr.responseType = "json";
    xhr.onload = () => {
      if (xhr.status === 202 && xhr.response?.job_id) resolve(xhr.response);
      else
        reject(
          new ApiError(
            xhr.response?.detail || "Upload failed. Please retry.",
            xhr.status,
          ),
        );
    };
    xhr.onerror = xhr.ontimeout = () =>
      reject(new ApiError("Upload interrupted. Check your connection.", 0));
    xhr.send(body);
  });
}
