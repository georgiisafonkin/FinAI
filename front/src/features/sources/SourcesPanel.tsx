import { useLanguage } from "../../shared/language";
import { useEffect, useRef, type RefObject } from "react";
import { X } from "lucide-react";
import type { Message } from "../../api/types";
import { PdfIcon } from "../../shared/ui/PdfIcon";
import { formatSources } from "./sourceFormat";
import type { SourceSelection } from "./types";

interface Props {
  history: Message[];
  loading: boolean;
  selection?: SourceSelection;
  onSelect: (selection: SourceSelection) => void;
  showingSources: boolean;
  closeSources: RefObject<HTMLButtonElement | null>;
  dismissDrawer: () => void;
}

export function SourcesPanel({
  history, loading, selection, onSelect, showingSources, closeSources, dismissDrawer,
}: Props) {
  const { t } = useLanguage();
  const selectedCard = useRef<HTMLButtonElement>(null);
  const current =
    history.find((m) => m.id === selection?.message) ??
    history.filter((m) => m.role === "assistant").at(-1);
  const active =
    current?.id === selection?.message ? selection?.documentId : undefined;
  useEffect(() => {
    if (selection) {
      selectedCard.current?.focus({ preventScroll: true });
      selectedCard.current?.scrollIntoView({ block: "nearest" });
    } else if (showingSources) closeSources.current?.focus();
  }, [selection, showingSources]);

  return (
    <aside className="sources" id="sources" aria-label={t("Sources")}>
      <header>
        <h2>{t("Sources")}</h2>
        <button
          className="drawerControl"
          ref={closeSources}
          aria-label={t("Close sources")}
          onClick={dismissDrawer}
        >
          <X />
        </button>
      </header>
      <div className="scroll" key={current?.id}>
        {!current?.sources.length && (
          <p className="emptySources">
            {current
              ? t("No sources cited for this answer.")
              : loading
                ? t("Loading sources…")
                : t("Cited documents and page numbers will appear here after your first answer.")}
          </p>
        )}
        {current && formatSources(current.sources, t).map(({ id, name, pages }) => (
          <button
            key={id}
            ref={id === active ? selectedCard : null}
            className="card"
            aria-pressed={id === active}
            onClick={() => onSelect({ message: current.id, documentId: id })}
          >
            <span>
              <PdfIcon />
              {name}
            </span>
            {pages && <strong>{pages}</strong>}
          </button>
        ))}
      </div>
    </aside>
  );
}
