import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { messagesApi } from "../../api/messages";
import { queryKeys } from "../../api/queryKeys";
import type { Chat, Message } from "../../api/types";

interface Options {
  chat?: Chat;
  createChat: (content: string) => Promise<Chat>;
  onAnswered: () => void;
}

export function useMessages({ chat, createChat, onAnswered }: Options) {
  const client = useQueryClient();
  const messages = useQuery({
    queryKey: queryKeys.messages.byChat(chat?.id),
    queryFn: chat ? ({ signal }) => messagesApi.list(chat.id, signal) : skipToken,
  });

  const ask = useMutation({
    mutationFn: async (content: string) => {
      const target = chat ?? (await createChat(content));
      const answer = await messagesApi.send(target.id, content);
      return { target, answer };
    },
    onSuccess: async ({ target, answer }, content) => {
      const queryKey = queryKeys.messages.byChat(target.id);
      await client.cancelQueries({ queryKey });
      // Only the assistant message is returned. Reconcile the question ID with saved history.
      client.setQueryData<Message[]>(queryKey, (previous = []) => {
        if (previous.some((message) => message.id === answer.id)) return previous;
        return [
          ...previous,
          { role: "user", content, id: "question-" + answer.id, sources: [] },
          answer,
        ];
      });
      onAnswered();
      void client.invalidateQueries({ queryKey });
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: queryKeys.chats });
    },
  });

  return { messages, ask };
}
