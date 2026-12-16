export interface Chat {
  id: string;
  title: string;
}
export interface DocumentView {
  id: string;
  filename: string;
  status: "pending" | "processing" | "ready" | "failed" | "deleting";
  failure_message: string | null;
  failure_code: string | null;
}
export interface Source {
  document_id: string;
  filename: string;
  pages: number[];
  is_deleted: boolean;
}
export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: Source[];
}

export class RequestError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}
export class Unavailable extends Error {}
export class DuplicateDocument extends Error {
  constructor(
    message: string,
    readonly id: string,
  ) {
    super(message);
  }
}

async function send(path: string, init?: RequestInit) {
  const response = await fetch("/api/v1/" + path, init).catch(() => {
    throw new Unavailable();
  });
  if (response.ok) return response;
  const body = await response.json().catch(() => null);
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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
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

export function upload(file: File) {
  const body = new FormData();
  body.append("file", file);
  return request<DocumentView>("documents", { method: "POST", body });
}

export async function uploadSample(url: string): Promise<DocumentView> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Could not load the sample PDF.");
  const file = new File([await response.blob()], "demo-receipt.pdf", {
    type: "application/pdf",
  });
  return upload(file);
}

export function post<T>(
  path: string,
  data?: { title: string } | { content: string },
) {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

export async function remove(path: string) {
  await send(path, { method: "DELETE" });
}
