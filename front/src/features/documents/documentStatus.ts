import type { DocumentView } from "../../api/types";

export const progress = {
  pending: "Queued for indexing",
  processing: "Indexing…",
  ready: "Ready for questions",
  deleting: "Deleting…",
  failed: "Indexing failed",
} satisfies Record<DocumentView["status"], string>;

export function countDocuments(docs: DocumentView[]) {
  const counts = {
    pending: 0,
    processing: 0,
    ready: 0,
    failed: 0,
    deleting: 0,
  };
  for (const doc of docs) counts[doc.status]++;
  return counts;
}
