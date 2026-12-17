import type { DocumentView } from "../../api/types";

export const progress = {
  pending: "Queued for indexing",
  processing: "Indexing…",
  ready: "Ready for questions",
  deleting: "Deleting…",
  failed: "Indexing failed",
} as const satisfies Record<DocumentView["status"], string>;
