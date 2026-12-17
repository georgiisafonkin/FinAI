import { useLanguage } from "../../shared/language";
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
  const { t, errorText } = useLanguage();
  const field = useRef<HTMLInputElement>(null);
  const [draft, setTitle] = useState<string>();
  const title = draft ?? t("New chat");
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const message = invalid
    ? t("Enter a nonblank title of up to 200 characters without null characters.")
    : error && errorText(error);
  return (
    <form
      className="chatTitle"
      aria-label={t("Create chat")}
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
        aria-label={t("Chat title")}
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
        {t("Save")}
      </button>
      <button type="button" disabled={pending} onClick={onCancel}>
        {t("Cancel")}
      </button>
      {message && (
        <p role="alert" id="titleError">
          {message}
        </p>
      )}
    </form>
  );
}
