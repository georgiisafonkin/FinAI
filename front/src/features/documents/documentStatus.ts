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

export function documentFeedback(
  counts: ReturnType<typeof countDocuments>,
  transfer: string,
  loading: boolean,
  error: Error | null,
) {
  if (loading) return "Checking PDFs…";
  if (error) return "Could not refresh PDFs. Check Documents.";
  if (!transfer && !Object.values(counts).some(Boolean))
    return "You can send a message now. Answers require an indexed PDF.";

  const { ready, pending, processing, failed } = counts;
  const summary = [
    transfer,
    ready
      ? `${ready} PDF${ready === 1 ? "" : "s"} ready for questions`
      : "No PDFs ready for questions",
    pending && `${pending} queued`,
    processing && `${processing} indexing`,
    failed && `${failed} failed`,
  ]
    .filter(Boolean)
    .join(" · ");
  return !ready && failed && !transfer ? summary + ". Check Documents." : summary;
}
