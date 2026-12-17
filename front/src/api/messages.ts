import { list, post } from "./client";
import type { Message } from "./types";

const path = (chatId: string) => `chats/${chatId}/messages`;

export const messagesApi = {
  list: (chatId: string, signal: AbortSignal) => list<Message>(path(chatId), signal),
  send: (chatId: string, content: string) => post<Message>(path(chatId), { content }),
};
