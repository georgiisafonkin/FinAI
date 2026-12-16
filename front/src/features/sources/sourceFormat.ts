import type { Source } from "../../api/types";

export interface SourceSelection {
  message: string;
  documentId: string;
}

export function formatSources(sources: Source[]) {
  const files = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const { filename, document_id } of sources) {
    if (files.has(filename) && files.get(filename) !== document_id)
      ambiguous.add(filename);
    files.set(filename, document_id);
  }

  return sources.map(({ filename, document_id, is_deleted, pages }) => ({
    id: document_id,
    name:
      filename +
      (ambiguous.has(filename) ? " · " + document_id : "") +
      (is_deleted ? " (deleted)" : ""),
    pages: pages.length
      ? (pages.length === 1 ? "Page " : "Pages ") + pages.join(", ")
      : "",
  }));
}
