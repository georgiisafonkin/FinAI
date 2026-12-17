import { useLanguage } from "../../shared/language";
import { useEffect, useRef } from "react";
import { Plus, RefreshCw, ReceiptText } from "lucide-react";
import { DocumentList, type DocumentListProps } from "./DocumentList";

interface Props extends DocumentListProps {
  indexed: boolean;
  refresh: () => void;
  upload: (file: File) => void;
  showSample: boolean;
  uploadSample: () => void;
}

export function DocumentsPanel({
  indexed, refresh, upload, showSample, uploadSample, ...list
}: Props) {
  const { t } = useLanguage();
  const { status, duplicateId, disabled } = list;
  const file = useRef<HTMLInputElement>(null);
  const duplicateRow = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const { transfer, refreshing, duplicateFound, deleteError } = status;

  useEffect(() => {
    if (duplicateId && duplicateFound) {
      duplicateRow.current?.scrollIntoView({ block: "nearest" });
    } else {
      scroll.current?.scrollTo(0, 0);
    }
  }, [duplicateId, duplicateFound, indexed, transfer, deleteError]);

  return (
    <section className="documents" aria-label={t("Documents")}>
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
      <div className="sectionHead">
        <h2>{t("Documents")}</h2>
        <button
          type="button"
          title={t("Refresh documents")}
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
          {t("Upload PDF")}
        </button>
      </div>
      {showSample && (
        <button className="sample" disabled={disabled} onClick={uploadSample}>
          <ReceiptText size={16} />
          {t("Try a sample document")}
        </button>
      )}
      <div className="scroll" ref={scroll}>
        <DocumentList {...list} duplicateRow={duplicateRow} />
      </div>
    </section>
  );
}
