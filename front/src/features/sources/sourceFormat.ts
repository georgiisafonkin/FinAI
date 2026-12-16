import type { Source } from "../../api/types";

export function citation(source: Source, sources: Source[]) {
  const duplicate = sources.some(
    (other) =>
      other.filename === source.filename &&
      other.document_id !== source.document_id,
  );
  return (
    source.filename +
    (duplicate ? " · " + source.document_id : "") +
    (source.is_deleted ? " (deleted)" : "")
  );
}

export function pages(source: Source) {
  return (
    (source.pages.length === 1 ? "Page " : "Pages ") + source.pages.join(", ")
  );
}
