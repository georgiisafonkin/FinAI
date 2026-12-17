import { useLanguage } from "../../shared/language";
import type { Ref } from "react";
import type { DocumentView } from "../../api/types";
import { ErrorDetails } from "../../shared/ui/ErrorDetails";
import { DocumentRow } from "./DocumentRow";

export interface DocumentListProps {
  status: {
    duplicateFound: boolean;
    loading: boolean;
    refreshing: boolean;
    transfer?: "retry" | "sample" | "upload";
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
  const { t, describe, errorText } = useLanguage();
  const { loading, refreshing, transfer, error, uploadError, deleteError } = status;
  return (
    <>
      {transfer && (
        <p role="status">{transfer === "retry" ? t("Retrying indexing…") : t("Uploading PDF…")}</p>
      )}
      {unavailable && <p>{t("Cannot connect to FinAI.")}</p>}
      {!unavailable && uploadError && (
        <div role="alert">
          {describe(uploadError.message, uploadError.code)}
          <ErrorDetails code={uploadError.code} />
        </div>
      )}
      {duplicateId && !status.duplicateFound && (
        <p role="status">
          {refreshing
            ? t("Finding existing PDF…")
            : t("PDF already uploaded. Refresh Documents to check its status.")}
        </p>
      )}
      {deleteError && (
        <p role="alert">{errorText(deleteError)}</p>
      )}
      {loading && <p>{t("Loading documents…")}</p>}
      {!unavailable && error && (
        <p role="alert">{errorText(error)}</p>
      )}
      {!unavailable &&
        !transfer &&
        items?.length === 0 && (
          <p>{t("No documents yet. Upload a searchable PDF to get started.")}</p>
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
