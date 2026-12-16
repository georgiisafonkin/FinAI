export function ErrorDetails({
  code,
  message,
}: {
  code: string | null;
  message?: string | null;
}) {
  if (!code && !message) return null;
  return (
    <details>
      <summary>Show details</summary>
      {message} {code && <code>{code}</code>}
    </details>
  );
}
