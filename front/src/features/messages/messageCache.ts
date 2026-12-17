import type { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../api/queryKeys";
import type { Message } from "../../api/types";

export function reconcileDeletion(client: QueryClient, id: string, error: Error | null) {
  const queryKey = queryKeys.messages.all;
  if (error) {
    // The server may have deleted the PDF before the response was lost.
    return client.invalidateQueries({ queryKey, refetchType: "all" });
  }

  client.setQueriesData<Message[]>({ queryKey }, (history) => {
    if (!history) return;
    let updated: Message[] | undefined;
    history.forEach((message, index) => {
      if (!message.sources.some((source) => source.document_id === id && !source.is_deleted))
        return;

      updated ??= history.slice();
      updated[index] = {
        ...message,
        sources: message.sources.map((source) =>
          source.document_id === id ? { ...source, is_deleted: true } : source,
        ),
      };
    });
    // Returning undefined skips writes for unaffected histories.
    return updated;
  });
  return client.invalidateQueries({ queryKey });
}
