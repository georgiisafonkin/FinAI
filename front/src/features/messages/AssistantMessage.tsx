import type { MessageCitations } from "../sources/types";
import { SourceCitations } from "../sources/SourceCitations";
import { CopyAnswer } from "./CopyAnswer";

export function AssistantMessage({
  message, selection, onSelect,
}: MessageCitations) {
  return (
    <article>
      <img src="/finai.svg" alt="FinAI" />
      <div className="reply">
        {message.content}
        <div className="citations">
          <SourceCitations message={message} selection={selection} onSelect={onSelect} />
          <CopyAnswer content={message.content} />
        </div>
      </div>
    </article>
  );
}
