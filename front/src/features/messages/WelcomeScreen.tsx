import { ArrowUp, Plus, ReceiptText } from "lucide-react";
import type { DocumentView } from "../../api/types";

const question = "What is the total amount on this receipt?";

interface Props {
  uploadDisabled: boolean;
  pickFile: () => void;
  sample?: DocumentView;
  uploadSample: () => void;
  canSend: (content: string) => boolean;
  onSend: (content: string) => void;
}

export function WelcomeScreen({
  uploadDisabled, pickFile, sample, uploadSample, canSend, onSend,
}: Props) {
  return (
    <div className="welcome">
      <img src="/finai.svg" alt="" />
      <h2>Analyze your financial documents</h2>
      <p>
        Ask questions about receipts, invoices, statements, and
        reports.
      </p>
      <div className="actions">
        <button
          className="primary"
          disabled={uploadDisabled}
          onClick={pickFile}
        >
          <Plus />
          Upload PDF
        </button>
        {!sample && (
          <button
            className="secondary"
            disabled={uploadDisabled}
            onClick={uploadSample}
          >
            <ReceiptText size={19} />
            Try a sample document
          </button>
        )}
      </div>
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
