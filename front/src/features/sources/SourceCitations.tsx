import { Check } from "lucide-react";
import type { Message } from "../../api/types";
import { formatSources, type SourceSelection } from "./sourceFormat";

export interface CitationProps {
  selection?: SourceSelection;
  onSelect: (selection: SourceSelection, trigger: HTMLButtonElement) => void;
}

export function SourceCitations({
  message, selection, onSelect,
}: CitationProps & { message: Message }) {
  if (!message.sources.length) return <small>No sources cited</small>;

  return formatSources(message.sources).map(({ id, name, pages }) => {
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
