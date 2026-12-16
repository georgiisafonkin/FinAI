import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { chatsApi } from "../../api/chats";
import { queryKeys } from "../../api/queryKeys";
import type { Chat } from "../../api/types";
import { titleFromQuestion } from "./chatTitle";

export function useChats(
  chat: Chat | undefined,
  openChat: (next?: Chat) => void,
  forgetChat: (id: string) => void,
) {
  const client = useQueryClient();
  const chats = useQuery({
    queryKey: queryKeys.chats,
    queryFn: ({ signal }) => chatsApi.list(signal),
  });

  async function createChat(title: string) {
    const created = await chatsApi.create(title);
    await client.cancelQueries({ queryKey: queryKeys.chats });
    client.setQueryData(queryKeys.messages.byChat(created.id), []);
    // Show the chat immediately. The completed action refreshes server ordering.
    client.setQueryData<Chat[]>(queryKeys.chats, (previous = []) => [
      created,
      ...previous.filter((item) => item.id !== created.id),
    ]);
    return created;
  }

  const create = useMutation({
    networkMode: "always",
    mutationFn: createChat,
    onSuccess: (created) => {
      openChat(created);
      void client.invalidateQueries({ queryKey: queryKeys.chats });
    },
  });
  const deleteChat = useMutation({
    mutationFn: chatsApi.remove,
    onSuccess: (_, id) => {
      forgetChat(id);
      if (id === chat?.id) openChat();
      client.removeQueries({ queryKey: queryKeys.messages.byChat(id) });
    },
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.chats }),
  });

  return {
    chats,
    create,
    deleteChat,
    createForQuestion: (content: string) => createChat(titleFromQuestion(content)),
  };
}
