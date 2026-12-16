import type { Ref } from "react";
import { Trash2 } from "lucide-react";
import type { DocumentView } from "../../api/types";
import { ErrorDetails } from "../../shared/ui/ErrorDetails";
import { PdfIcon } from "../../shared/ui/PdfIcon";
import { progress } from "./documentStatus";
import { failureAdvice } from "./documentErrors";

interface Props {
  doc: DocumentView;
  duplicate: boolean;
  ref?: Ref<HTMLDivElement>;
  disabled: boolean;
  onRetry: () => void;
  onDelete: () => void;
}

export function DocumentRow({ doc, duplicate, ref, disabled, onRetry, onDelete }: Props) {
  return (
    <div
      className={duplicate ? "document duplicate" : "document"}
      tabIndex={-1}
      ref={ref}
    >
      <PdfIcon />
      <div>
        {duplicate && (
          <strong role="status">Already uploaded</strong>
        )}
        <div title={doc.filename}>{doc.filename}</div>
        <small className={doc.status}>
          {doc.status !== "deleting" &&
            doc.status !== "failed" &&
            !duplicate &&
            "Uploaded · "}
          {progress[doc.status]}
        </small>
        {doc.status === "failed" && (
          <div className="failure">
            <p>
              PDF saved. {failureAdvice(doc.failure_code)}
            </p>
            <ErrorDetails
              code={doc.failure_code}
              message={doc.failure_message}
            />
            <button
              type="button"
              disabled={disabled}
              onClick={onRetry}
            >
              Retry indexing
            </button>
          </div>
        )}
      </div>
      <button
        type="button"
        className="delete"
        aria-label={"Delete document " + doc.filename}
        disabled={disabled || doc.status === "deleting"}
        onClick={() => {
          if (
            window.confirm(
              `Delete “${doc.filename}” from all chats in this workspace? Earlier citations will be marked as deleted.`,
            )
          )
            onDelete();
        }}
      >
        <Trash2 size={16} />
      </button>
    </div>
  );
}
