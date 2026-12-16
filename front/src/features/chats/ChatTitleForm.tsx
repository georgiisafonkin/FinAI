import { useEffect, useRef, useState } from "react";
import { isValidChatTitle } from "./chatTitle";

export function ChatTitleForm({
  pending,
  error,
  onSave,
  onCancel,
}: {
  pending: boolean;
  error: Error | null;
  onSave: (title: string) => void;
  onCancel: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("New chat");
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const message = invalid
    ? "Enter a nonblank title of up to 200 characters without null characters."
    : error && (error.message || "Could not connect to FinAI. Try again.");
  return (
    <form
      className="chatTitle"
      aria-label="Create chat"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          if (!pending) onCancel();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        if (!isValidChatTitle(title)) {
          setInvalid(true);
          field.current?.focus();
          return;
        }
        onSave(title);
      }}
    >
      <input
        ref={field}
        aria-label="Chat title"
        value={title}
        aria-invalid={invalid}
        aria-describedby={message ? "titleError" : undefined}
        readOnly={pending}
        onChange={(event) => {
          setTitle(event.target.value);
          setInvalid(false);
        }}
      />
      <button className="primary" type="submit" disabled={pending}>
        Save
      </button>
      <button type="button" disabled={pending} onClick={onCancel}>
        Cancel
      </button>
      {message && (
        <p role="alert" id="titleError">
          {message}
        </p>
      )}
    </form>
  );
}
