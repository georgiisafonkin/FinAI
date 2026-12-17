import { useLanguage } from "../../shared/language";
import { Files, Menu } from "lucide-react";
import { ChatTitleForm } from "./ChatTitleForm";

interface Props {
  title?: string;
  naming: boolean;
  pending: boolean;
  error: Error | null;
  showingSources: boolean;
  onSave: (title: string) => void;
  onCancel: () => void;
  onOpenLibrary: (trigger: HTMLButtonElement) => void;
  onOpenSources: (trigger: HTMLButtonElement) => void;
}

export function ChatHeader({
  title, naming, pending, error, showingSources, onSave, onCancel,
  onOpenLibrary, onOpenSources,
}: Props) {
  const { t } = useLanguage();
  return (
    <header>
      {naming ? (
        <ChatTitleForm
          pending={pending}
          error={error}
          onSave={onSave}
          onCancel={onCancel}
        />
      ) : (
        <>
          <button
            className="mobile"
            aria-label={t("Open workspace")}
            onClick={(event) => onOpenLibrary(event.currentTarget)}
          >
            <Menu />
          </button>
          <h1 className="truncate" title={title}>
            {title ?? t("New chat")}
          </h1>
          <button
            className="drawerControl"
            aria-expanded={showingSources}
            aria-controls="sources"
            onClick={(event) => onOpenSources(event.currentTarget)}
          >
            <Files size={18} /> {t("Sources")}
          </button>
        </>
      )}
    </header>
  );
}
