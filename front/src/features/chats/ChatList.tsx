import { useLanguage } from "../../shared/language";
import { MessageSquare, Trash2 } from "lucide-react";
import type { Chat } from "../../api/types";

interface Props {
  chats?: Chat[];
  loading: boolean;
  error: Error | null;
  deleteError: Error | null;
  currentId?: string;
  unavailable: boolean;
  busy: boolean;
  onRetry: () => void;
  onSelect: (chat: Chat) => void;
  onDelete: (id: string) => void;
}

export function ChatList({
  chats, loading, error, deleteError, currentId, unavailable, busy,
  onRetry, onSelect, onDelete,
}: Props) {
  const { t, errorText } = useLanguage();
  return (
    <section className="recent">
      <h2>{t("Recent chats")}</h2>
      {deleteError && <p role="alert">{errorText(deleteError)}</p>}
      <div className="scroll">
        {loading && <p>{t("Loading chats…")}</p>}
        {!unavailable && error && (
          <p role="alert">
            {errorText(error)}{" "}
            <button onClick={onRetry}>{t("Retry")}</button>
          </p>
        )}
        {!unavailable && chats?.length === 0 && <p>{t("No chats yet.")}</p>}
        {chats?.map((item) => (
          <div key={item.id} className="chatRow">
            <button
              disabled={busy}
              aria-current={item.id === currentId}
              title={item.title}
              onClick={() => onSelect(item)}
            >
              <MessageSquare />
              <span className="truncate">{item.title}</span>
            </button>
            <button
              className="delete"
              aria-label={t("Delete chat ") + item.title}
              disabled={busy || unavailable}
              onClick={() => {
                if (
                  window.confirm(
                    t("Delete chat “{name}” and all its messages?", item.title),
                  )
                )
                  onDelete(item.id);
              }}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
