import type { Ref } from "react";
import { ChevronDown, LoaderCircle, Paperclip } from "lucide-react";
import { DocumentsPanel, type DocumentsPanelProps } from "./DocumentsPanel";

interface Props extends DocumentsPanelProps {
  indexingCount: number;
  upload: (file: File) => void;
  menuRoot: Ref<HTMLDivElement>;
  documentsButton: Ref<HTMLButtonElement>;
  toggle: () => void;
}

export function DocumentsMenu({
  indexingCount, upload, menuRoot, documentsButton, toggle, ...panel
}: Props) {
  const { file, open, items } = panel;
  const count = items?.length ?? 0;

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
        <DocumentsPanel {...panel} />
      </div>
    </>
  );
}
