import type { Ref } from "react";
import { RequestError } from "../../api/errors";
import { ErrorDetails } from "../../shared/ui/ErrorDetails";
import { DocumentRow } from "./DocumentRow";
import type { Documents } from "./useDocuments";

interface Props {
  model: Documents;
  unavailable: boolean;
  duplicateRow: Ref<HTMLDivElement>;
}

export function DocumentList({ model, unavailable, duplicateRow }: Props) {
  const { documents, duplicate, duplicateId, indexing, deleteDocument, uploadError } = model;
  return (
    <div className="scroll" ref={model.scroll}>
      {unavailable && <p>Cannot connect to FinAI.</p>}
      {!unavailable && uploadError && (
        <div role="alert">
          {uploadError instanceof RequestError &&
          uploadError.code === "UNSUPPORTED_FILE"
            ? "Choose a valid PDF and try again."
            : uploadError.message}
          {uploadError instanceof RequestError && (
            <ErrorDetails code={uploadError.code} />
          )}
        </div>
      )}
      {duplicateId && !duplicate && (
        <p role="status">
          {documents.isFetching
            ? "Finding existing PDF…"
            : "PDF already uploaded. Refresh Documents to check its status."}
        </p>
      )}
      {deleteDocument.error && (
        <p role="alert">{deleteDocument.error.message}</p>
      )}
      {documents.isLoading && <p>Loading documents…</p>}
      {!unavailable && documents.error && (
        <p role="alert">{documents.error.message}</p>
      )}
      {!unavailable &&
        !indexing.isPending &&
        documents.data?.length === 0 && (
          <p>
            No documents yet. Upload a searchable PDF to get
            started.
          </p>
        )}
      {documents.data?.map((doc) => (
        <DocumentRow
          key={doc.id}
          doc={doc}
          duplicate={doc.id === duplicateId}
          ref={doc.id === duplicateId ? duplicateRow : null}
          disabled={unavailable || model.busy}
          onRetry={() => model.retry(doc.id)}
          onDelete={() => deleteDocument.mutate(doc.id)}
        />
      ))}
    </div>
  );
}
