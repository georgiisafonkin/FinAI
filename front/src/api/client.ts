import { DuplicateDocument, RequestError, Unavailable } from "./errors";

async function send(path: string, init?: RequestInit) {
  const response = await fetch("/api/v1/" + path, init).catch(() => {
    init?.signal?.throwIfAborted();
    throw new Unavailable();
  });
  if (response.ok) return response;
  const body = await response.json().catch(() => {
    init?.signal?.throwIfAborted();
    return null;
  });
  if (!body?.error?.message) {
    if (init?.method === "GET" || !init?.method) throw new Unavailable();
    throw new Error(`Request failed (HTTP ${response.status}).`);
  }

  const { code, message, details } = body.error;
  if (code === "DOCUMENT_ALREADY_EXISTS" && details?.document_id)
    throw new DuplicateDocument(message, details.document_id);
  if (path.startsWith("documents")) throw new RequestError(message, code);
  throw new Error(`${message} (${code})`);
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await send(path, init);
  return response.json();
}

export async function list<T>(path: string, signal: AbortSignal): Promise<T[]> {
  const result: T[] = [];
  while (true) {
    const page = await request<{ items: T[]; total: number }>(
      path + "?limit=100&offset=" + result.length,
      { signal },
    );
    result.push(...page.items);
    if (!page.items.length || result.length >= page.total) return result;
  }
}

export function post<T>(path: string, data?: Record<string, string>) {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export async function remove(path: string) {
  await send(path, { method: "DELETE" });
}
