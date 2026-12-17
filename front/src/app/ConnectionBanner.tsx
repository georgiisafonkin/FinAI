import { useLanguage } from "../shared/language";
import { Unplug } from "lucide-react";

interface Props {
  retrying: boolean;
  reconnect: () => void;
}

export function ConnectionBanner({ retrying, reconnect }: Props) {
  const { t } = useLanguage();
  return (
    <div className="connection" role="alert">
      <Unplug size={18} />
      <span>
        {t("Cannot connect to FinAI. Check your connection and try again.")}
      </span>
      <button disabled={retrying} onClick={reconnect}>
        {retrying ? t("Retrying…") : t("Retry")}
      </button>
    </div>
  );
}
