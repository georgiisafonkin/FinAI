import { useLanguage } from "../../shared/language";
import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { ArrowUp } from "lucide-react";

export interface ComposerHandle {
  focus: () => void;
  setDraft: (content: string) => void;
}

interface Props {
  ref: Ref<ComposerHandle>;
  busy: boolean;
  naming: boolean;
  canSend: (content: string) => boolean;
  onSend: (content: string) => void;
}

export function Composer({
  ref, busy, naming, canSend, onSend,
}: Props) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);

  useImperativeHandle(ref, () => ({
    focus: () => input.current?.focus(),
    setDraft,
  }));

  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        onSend(draft);
      }}
    >
      <textarea
        ref={input}
        aria-label={t("Question")}
        placeholder={t("Ask about your financial documents…")}
        maxLength={4000}
        rows={2}
        value={busy ? "" : draft}
        disabled={busy || naming}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (
            e.key === "Enter" &&
            !e.shiftKey &&
            !e.nativeEvent.isComposing
          ) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
        }}
      />
      <button
        className="primary send"
        type="submit"
        aria-label={t("Send question")}
        disabled={!canSend(draft)}
      >
        <ArrowUp />
      </button>
    </form>
  );
}
