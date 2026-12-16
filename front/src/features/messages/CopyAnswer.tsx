import { useEffect, useState } from "react";
import { Copy } from "lucide-react";

export function CopyAnswer({ content }: { content: string }) {
  const [label, setLabel] = useState("Copy answer");
  useEffect(() => {
    if (label === "Copy answer") return;
    const timer = setTimeout(() => setLabel("Copy answer"), 2000);
    return () => clearTimeout(timer);
  }, [label]);
  return (
    <button
      className="copy"
      title={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(content);
          setLabel("Copied");
        } catch {
          setLabel("Copy failed");
        }
      }}
    >
      {label === "Copy answer" ? <Copy /> : label}
    </button>
  );
}
