import type { Ref } from "react";
import type { DocumentView } from "../../api/types";
import { ErrorDetails } from "../../shared/ui/ErrorDetails";
import { DocumentRow } from "./DocumentRow";

export interface DocumentListProps {
  status: {
    duplicateFound: boolean;
    loading: boolean;
    refreshing: boolean;
    transferring: boolean;
    error: Error | null;
    uploadError: { code: string | null; message: string } | null;
    deleteError: Error | null;
  };
  unavailable: boolean;
  items?: DocumentView[];
  disabled: boolean;
  duplicateId?: string;
  retry: (id: string) => void;
  remove: (id: string) => void;
}

export function DocumentList({
  status, unavailable, items, disabled, duplicateId, retry, remove, duplicateRow,
}: DocumentListProps & { duplicateRow: Ref<HTMLDivElement> }) {
  const { loading, refreshing, transferring, error, uploadError, deleteError } = status;
  return (
    <>
      {unavailable && <p>Cannot connect to FinAI.</p>}
      {!unavailable && uploadError && (
        <div role="alert">
          {uploadError.message}
          <ErrorDetails code={uploadError.code} />
        </div>
      )}
      {duplicateId && !status.duplicateFound && (
        <p role="status">
          {refreshing
            ? "Finding existing PDF…"
            : "PDF already uploaded. Refresh Documents to check its status."}
        </p>
      )}
      {deleteError && (
        <p role="alert">{deleteError.message}</p>
      )}
      {loading && <p>Loading documents…</p>}
      {!unavailable && error && (
        <p role="alert">{error.message}</p>
      )}
      {!unavailable &&
        !transferring &&
        items?.length === 0 && (
          <p>No documents yet. Upload a searchable PDF to get started.</p>
        )}
      {items?.map((doc) => (
        <DocumentRow
          key={doc.id}
          doc={doc}
          duplicate={doc.id === duplicateId}
          ref={doc.id === duplicateId ? duplicateRow : null}
          disabled={disabled}
          onRetry={() => retry(doc.id)}
          onDelete={() => remove(doc.id)}
        />
      ))}
    </>
  );
}
