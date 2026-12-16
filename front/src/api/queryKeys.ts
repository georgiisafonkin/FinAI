export const queryKeys = {
  documents: ["documents"],
  chats: ["chats"],
  messages: {
    all: ["messages"],
    byChat: (id: string | undefined) => ["messages", id] as const,
  },
} as const;
