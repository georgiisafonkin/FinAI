import { useEffect, useRef, type Ref, type RefObject } from "react";
import { ChevronDown, LoaderCircle, Paperclip, Plus, RefreshCw, X } from "lucide-react";
import { DocumentList, type DocumentListProps } from "./DocumentList";

interface Props extends DocumentListProps {
  indexingCount: number;
  file: RefObject<HTMLInputElement | null>;
  indexed: boolean;
  deleted: boolean;
  refresh: () => void;
  upload: (file: File) => void;
  open: boolean;
  menuRoot: Ref<HTMLDivElement>;
  documentsButton: Ref<HTMLButtonElement>;
  toggle: () => void;
  dismissDocuments: () => void;
}

export function DocumentsMenu({
  indexingCount,
  items, disabled, duplicateId, retry, remove, file, status, indexed, deleted, refresh,
  upload, unavailable, open, menuRoot, documentsButton, toggle, dismissDocuments,
}: Props) {
  const documentsPanel = useRef<HTMLElement>(null);
  const duplicateRow = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const { transferring, refreshing } = status;
  const count = items?.length ?? 0;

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

  return (
    <>
      <input
        hidden
        type="file"
        accept=".pdf,application/pdf"
        ref={file}
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          if (chosen) {
            upload(chosen);
          }
          event.target.value = "";
        }}
      />
      <div
        className="documentMenu"
        ref={open ? menuRoot : null}
      >
        <button
          type="button"
          ref={documentsButton}
          aria-controls="documents"
          aria-expanded={open}
          onClick={toggle}
        >
          <Paperclip size={20} />
          Documents{count > 0 && " (" + count + ")"}
          {indexingCount > 0 && (
            <span
              className="indexingCount"
              role="img"
              aria-label={`Queued or indexing: ${indexingCount}`}
              title={`Queued or indexing: ${indexingCount}`}
            >
              <LoaderCircle className="spin" size={15} aria-hidden="true" />
              {indexingCount}
            </span>
          )}
          <ChevronDown size={16} />
        </button>
        {open && (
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
              <DocumentList
                status={status}
                unavailable={unavailable}
                items={items}
                disabled={disabled}
                duplicateId={duplicateId}
                duplicateRow={duplicateRow}
                retry={retry}
                remove={remove}
              />
            </div>
          </section>
        )}
      </div>
    </>
  );
}
