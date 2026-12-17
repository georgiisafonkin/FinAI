import type { ReactNode, Ref } from "react";
import { Plus, X } from "lucide-react";

interface Props {
  children: ReactNode;
  inert: boolean;
  disabled: boolean;
  closeButton: Ref<HTMLButtonElement>;
  onClose: () => void;
  onNew: () => void;
}

export function ChatSidebar({
  children, inert, disabled, closeButton, onClose, onNew,
}: Props) {
  return (
    <aside inert={inert} className="library" aria-label="Workspace">
      <div className="brand">
        <img src="/finai.svg" alt="" />
        FinAI
        <button
          className="mobile"
          ref={closeButton}
          aria-label="Close workspace"
          onClick={onClose}
        >
          <X />
        </button>
      </div>
      <button
        className="new"
        disabled={disabled}
        onClick={onNew}
      >
        <Plus />
        New chat
      </button>
      {children}
    </aside>
  );
}
