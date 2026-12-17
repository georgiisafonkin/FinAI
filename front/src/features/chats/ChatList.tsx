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
  return (
    <section className="recent">
      <h2>Recent chats</h2>
      {deleteError && <p role="alert">{deleteError.message}</p>}
      <div className="scroll">
        {loading && <p>Loading chats…</p>}
        {!unavailable && error && (
          <p role="alert">
            {error.message}{" "}
            <button onClick={onRetry}>Retry</button>
          </p>
        )}
        {!unavailable && chats?.length === 0 && <p>No chats yet.</p>}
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
              aria-label={"Delete chat " + item.title}
              disabled={busy || unavailable}
              onClick={() => {
                if (
                  window.confirm(
                    `Delete chat “${item.title}” and all its messages?`,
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
