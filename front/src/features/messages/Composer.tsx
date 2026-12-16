import { useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { ArrowUp } from "lucide-react";

export interface ComposerHandle {
  focus: () => void;
  clear: () => void;
  submit: (content: string) => void;
}

interface Props {
  ref: Ref<ComposerHandle>;
  busy: boolean;
  naming: boolean;
  canSend: boolean;
  onSend: (content: string) => void;
  feedback: string;
  children: ReactNode;
}

export function Composer({
  ref, busy, naming, canSend, onSend, feedback, children,
}: Props) {
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);

  function submit(content: string) {
    if (!canSend || !content.trim()) return;
    // Keep a suggested question editable if sending fails.
    setDraft(content);
    onSend(content);
  }

  useImperativeHandle(ref, () => ({
    focus: () => input.current?.focus(),
    clear: () => setDraft(""),
    submit,
  }));

  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        submit(draft);
      }}
    >
      <textarea
        ref={input}
        aria-label="Question"
        aria-describedby="pdfFeedback"
        placeholder="Ask about your financial documents…"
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
      <div className="toolbar">
        {children}
        <button
          className="primary send"
          type="submit"
          aria-label="Send question"
          disabled={!canSend || !draft.trim()}
        >
          <ArrowUp />
        </button>
      </div>
      <p role="status" aria-atomic="true" id="pdfFeedback">
        {feedback}
      </p>
    </form>
  );
}
