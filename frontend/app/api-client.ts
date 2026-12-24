export const server = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export class ApiError extends Error {
  constructor(message: string, public status: number, public fields: Record<string,string> = {}) {
    super(message);
  }
}

export async function api<T>(route: string, body?: unknown): Promise<T> {
  const response = await fetch(server + '/' + route, {
    credentials: 'include',
    method: body ? 'POST' : 'GET', cache: 'no-store',
    headers: {'Content-Type':'application/json','X-Shadow-Request':'1'},
    body: JSON.stringify(body), signal: AbortSignal.timeout(28000)
  });
  const result = await response.json().catch(() => null);
  if (response.status===401 && !route.startsWith("auth/")) {
    window.location.replace("/organization/sign-in");
  }
  if (!response.ok || !result) throw new ApiError(result?.detail || 'Service unavailable. Please try again.', response.status, result?.fields);
  return result;
}

export function message(error: unknown) {
  return error instanceof ApiError ? error.message : 'Could not reach ShadowByte AI. Check your connection and try again.';
}
