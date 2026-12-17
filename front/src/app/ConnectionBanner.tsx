import { Unplug } from "lucide-react";

interface Props {
  retrying: boolean;
  reconnect: () => void;
}

export function ConnectionBanner({ retrying, reconnect }: Props) {
  return (
    <div className="connection" role="alert">
      <Unplug size={18} />
      <span>
        Cannot connect to FinAI. Check your connection and try again.
      </span>
      <button disabled={retrying} onClick={reconnect}>
        {retrying ? "Retrying…" : "Retry"}
      </button>
    </div>
  );
}
