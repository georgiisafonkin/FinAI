import { list, post, remove } from "./client";
import type { Chat } from "./types";

export const chatsApi = {
  list: (signal: AbortSignal) => list<Chat>("chats", signal),
  create: (title: string) => post<Chat>("chats", { title }),
  remove: (id: string) => remove(`chats/${id}`),
};
