import { useLanguage } from "../../shared/language";
import { Check } from "lucide-react";
import { formatSources } from "./sourceFormat";
import type { MessageCitations } from "./types";

export function SourceCitations({
  message, selection, onSelect,
}: MessageCitations) {
  const { t } = useLanguage();
  if (!message.sources.length) return <small>{t("No sources cited")}</small>;

  return formatSources(message.sources, t).map(({ id, name, pages }) => {
    const selected = selection?.message === message.id && selection.documentId === id;
    return (
      <button
        key={id}
        aria-pressed={selected}
        onClick={(event) =>
          onSelect({ message: message.id, documentId: id }, event.currentTarget)
        }
      >
        {selected && <Check />}
        {name}
        {pages && " · " + pages}
      </button>
    );
  });
}
