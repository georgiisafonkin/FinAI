import { useLanguage } from "../../shared/language";
import { useEffect, useRef, type ReactNode } from "react";
import type { Message } from "../../api/types";
import type { CitationActions } from "../sources/types";
import { AssistantMessage } from "./AssistantMessage";

interface Props extends CitationActions {
  chatId?: string;
  history: Message[];
  busy: boolean;
  unavailable: boolean;
  loading: boolean;
  error: Error | null;
  pendingQuestion?: string;
  retry: () => void;
  children: ReactNode;
}

export function MessageThread({
  chatId, history, busy, unavailable, loading, error, pendingQuestion,
  retry, children, selection, onSelect,
}: Props) {
  const { t, errorText } = useLanguage();
  const thread = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (thread.current)
      thread.current.scrollTop =
        history.length || pendingQuestion ? thread.current.scrollHeight : 0;
  }, [chatId, history.length, pendingQuestion]);

  return (
    <div className="thread" ref={thread} aria-live="polite">
      {loading && !busy && <p>{t("Loading messages…")}</p>}
      {!unavailable && error && (
        <p role="alert">
          {errorText(error)}{" "}
          <button onClick={retry}>{t("Retry")}</button>
        </p>
      )}
      {!history.length && !busy && !loading && !error && children}
      {history.map((message) =>
        message.role === "user" ? (
          <div className="question" key={message.id}>
            {message.content}
          </div>
        ) : (
          <AssistantMessage
            key={message.id}
            message={message}
            selection={selection}
            onSelect={onSelect}
          />
        ),
      )}
      {pendingQuestion && (
        <>
          <div className="question">{pendingQuestion}</div>
          <p role="status">{t("Searching documents…")}</p>
        </>
      )}
    </div>
  );
}
