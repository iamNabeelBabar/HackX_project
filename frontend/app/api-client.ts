export const server = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export class ApiError extends Error {
  constructor(message: string, public status: number, public fields: Record<string,string> = {}) {
    super(message);
  }
}

const visitors = new Map<string,string>();
function visitorHeader(route:string): Record<string,string> {
  if(!route.startsWith("api/v1/shared/"))return {};
  const key="shadowbyte:visitor:"+route.split("/")[3];
  let value=visitors.get(key);
  if(!value){
    try {value=localStorage.getItem(key)??undefined;} catch {}
    if(!value||!/^[a-f0-9]{64}$/.test(value)){
      value=Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,"0")).join("");
      try {localStorage.setItem(key,value);} catch { /* In-memory access inside storage-restricted frames. */ }
    }
    visitors.set(key,value);
  }
  return {"X-Chat-Visitor":value};
}

export async function api<T>(route: string, body?: unknown, method = body ? "POST" : "GET", timeout = 28000): Promise<T> {
  const response = await fetch(server + '/' + route, {
    credentials: 'include',
    method, cache: 'no-store',
    headers: {'Content-Type':'application/json','X-Shadow-Request':'1',...visitorHeader(route)},
    body: JSON.stringify(body), signal: AbortSignal.timeout(timeout)
  });
  if (response.status === 204) return undefined as T;
  const result = await response.json().catch(() => null);
  if (response.status===401 && !route.startsWith("auth/") && !route.startsWith("api/v1/shared/")) {
    window.location.replace("/organization/sign-in");
  }
  if (!response.ok || !result) throw new ApiError(result?.detail || 'Service unavailable. Please try again.', response.status, result?.fields);
  return result;
}

export function message(error: unknown) {
  return error instanceof ApiError ? error.message : 'Could not reach ShadowByte AI. Check your connection and try again.';
}
