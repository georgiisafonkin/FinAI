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

export class Unavailable extends Error {}
class DuplicateDocument extends Error {
  constructor(
    message: string,
    readonly id: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch("/api/v1/" + path, init).catch(() => {
    throw new Unavailable();
  });
  const body = await response.json().catch(() => null);
  if (!body || (!response.ok && !body.error?.message)) throw new Unavailable();
  if (!response.ok) {
    const { code, message, details } = body.error;
    if (code === "DOCUMENT_ALREADY_EXISTS" && details?.document_id)
      throw new DuplicateDocument(message, details.document_id);
    throw new Error(message);
  }
  return body;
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

export async function uploadSample(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Could not load the sample PDF.");
  const file = new File([await response.blob()], "demo-receipt.pdf", {
    type: "application/pdf",
  });
  try {
    return (await upload(file)).id;
  } catch (error) {
    if (error instanceof DuplicateDocument) return error.id;
    throw error;
  }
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
