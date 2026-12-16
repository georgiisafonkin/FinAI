import { useEffect, useRef, type RefObject } from "react";
import { Plus, RefreshCw, X } from "lucide-react";
import { DocumentList, type DocumentListProps } from "./DocumentList";

export interface DocumentsPanelProps extends DocumentListProps {
  file: RefObject<HTMLInputElement | null>;
  open: boolean;
  indexed: boolean;
  deleted: boolean;
  refresh: () => void;
  dismissDocuments: () => void;
}

export function DocumentsPanel({
  file, open, indexed, deleted, refresh, dismissDocuments, ...list
}: DocumentsPanelProps) {
  const { status, duplicateId, disabled } = list;
  const documentsPanel = useRef<HTMLElement>(null);
  const duplicateRow = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const { transferring, refreshing } = status;

  useEffect(() => {
    if (!open) return;
    const target = duplicateRow.current ?? documentsPanel.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }, [open, duplicateId, status.duplicateFound]);

  useEffect(() => {
    if (transferring || deleted) documentsPanel.current?.focus();
  }, [transferring, deleted]);

  useEffect(() => {
    if (indexed) scroll.current?.scrollTo(0, 0);
  }, [indexed]);

  if (!open) return null;
  return (
    <section
      id="documents"
      aria-label="Documents"
      ref={documentsPanel}
      tabIndex={-1}
      className="documents"
    >
      <div className="sectionHead">
        <h2>Documents</h2>
        <button
          type="button"
          title="Refresh documents"
          onClick={refresh}
        >
          <RefreshCw
            size={15}
            className={refreshing ? "spin" : ""}
          />
        </button>
        <button
          className="upload"
          type="button"
          disabled={disabled}
          onClick={() => file.current?.click()}
        >
          <Plus size={17} />
          Upload PDF
        </button>
        <button
          type="button"
          aria-label="Close documents"
          onClick={dismissDocuments}
        >
          <X size={17} />
        </button>
      </div>
      <div className="scroll" ref={scroll}>
        <DocumentList {...list} duplicateRow={duplicateRow} />
      </div>
    </section>
  );
}
