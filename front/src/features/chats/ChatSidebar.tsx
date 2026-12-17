import { useLanguage } from "../../shared/language";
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
  const { t } = useLanguage();
  return (
    <aside inert={inert} className="library" aria-label={t("Workspace")}>
      <div className="brand">
        <img src="/finai.svg" alt="" />
        FinAI
        <button
          className="mobile"
          ref={closeButton}
          aria-label={t("Close workspace")}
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
        {t("New chat")}
      </button>
      {children}
    </aside>
  );
}
