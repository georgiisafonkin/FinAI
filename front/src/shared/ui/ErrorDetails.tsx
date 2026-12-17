import { useLanguage } from "../language";
export function ErrorDetails({
  code,
  message,
}: {
  code: string | null;
  message?: string | null;
}) {
  const { t, describe } = useLanguage();
  if (!code && !message) return null;
  return (
    <details>
      <summary>{t("Show details")}</summary>
      {message && describe(message, code)} {code && <code>{code}</code>}
    </details>
  );
}
