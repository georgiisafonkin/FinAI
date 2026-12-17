import { useLanguage } from "../../shared/language";
import { ArrowUp } from "lucide-react";
import type { DocumentView } from "../../api/types";

interface Props {
  sample?: DocumentView;
  canSend: (content: string) => boolean;
  onSend: (content: string) => void;
}

export function WelcomeScreen({
  sample, canSend, onSend,
}: Props) {
  const { t } = useLanguage();
  const question = t("What is the total amount on this receipt?");
  return (
    <div className="welcome">
      <img src="/finai.svg" alt="" />
      <h2>{t("Analyze your financial documents")}</h2>
      <p>
        {t("Ask questions about receipts, invoices, statements, and reports.")}
      </p>
      {sample?.status === "ready" && (
        <button
          className="suggestion"
          disabled={!canSend(question)}
          onClick={() => onSend(question)}
        >
          {question}
          <ArrowUp size={18} />
        </button>
      )}
    </div>
  );
}
