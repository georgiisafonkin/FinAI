import { useEffect, useRef, type Ref } from "react";
import { ChevronDown, Paperclip, Plus, RefreshCw, X } from "lucide-react";
import { DocumentList } from "./DocumentList";
import type { Documents } from "./useDocuments";

interface Props {
  model: Documents;
  unavailable: boolean;
  open: boolean;
  menuRoot: Ref<HTMLDivElement>;
  documentsButton: Ref<HTMLButtonElement>;
  toggle: () => void;
  dismissDocuments: () => void;
}

export function DocumentsMenu({
  model, unavailable, open, menuRoot, documentsButton, toggle, dismissDocuments,
}: Props) {
  const { file, documents, documentsPanel, duplicate, setDuplicateId, pickFile } = model;
  const duplicateRow = useRef<HTMLDivElement>(null);
  const count = documents.data?.length ?? 0;
  useEffect(() => {
    if (!open) {
      setDuplicateId(undefined);
      return;
    }
    const target = duplicateRow.current ?? documentsPanel.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }, [open, duplicate?.id, setDuplicateId, documentsPanel]);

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
            model.upload(chosen);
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
                onClick={() => documents.refetch()}
              >
                <RefreshCw
                  size={15}
                  className={documents.isFetching ? "spin" : ""}
                />
              </button>
              <button
                className="upload"
                type="button"
                disabled={unavailable || model.busy}
                onClick={pickFile}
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
              <DocumentList
                model={model}
                unavailable={unavailable}
                duplicateRow={duplicateRow}
              />
          </section>
        )}
      </div>
    </>
  );
}
