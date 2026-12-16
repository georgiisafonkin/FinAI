import type { Message } from "../../api/types";

export interface SourceSelection {
  message: string;
  documentId: string;
}

export interface CitationActions {
  selection?: SourceSelection;
  onSelect: (selection: SourceSelection, trigger: HTMLButtonElement) => void;
}

export interface MessageCitations extends CitationActions {
  message: Message;
}
