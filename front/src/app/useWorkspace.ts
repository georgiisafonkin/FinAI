import { useQueryClient } from "@tanstack/react-query";
import { reconcileDeletion } from "../features/messages/messageCache";
import { useRef, useState } from "react";
import type { Chat } from "../api/types";
import { useChats } from "../features/chats/useChats";
import { useDocuments } from "../features/documents/useDocuments";
import type { ComposerHandle } from "../features/messages/Composer";
import { useMessages } from "../features/messages/useMessages";
import type { SourceSelection } from "../features/sources/types";
import { useConnection } from "./useConnection";
import { useWorkspaceNavigation } from "./useWorkspaceNavigation";

export function useWorkspace() {
  const navigation = useWorkspaceNavigation();
  const input = useRef<ComposerHandle>(null);
  const [naming, setNaming] = useState(false);
  const [chat, setChat] = useState<Chat>();
  const [selection, setSelection] = useState<SourceSelection>();

  const client = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const library = useDocuments(
    chat?.id,
    navigation.documents.open,
    navigation.showDocuments,
    (id, error) => reconcileDeletion(client, id, error),
  );
  const { documents, indexing, deleteDocument } = library;
  const { chats, create, deleteChat, createForQuestion } = useChats(
    chat, openChat, library.forgetChat,
  );
  const { messages, ask } = useMessages({
    chat,
    createChat: async (content) => {
      const created = await createForQuestion(content);
      library.adoptDraft(created.id);
      setChat(created);
      return created;
    },
    onAnswered: () => {
      input.current?.setDraft("");
      setSelection(undefined);
    },
  });
  const history = messages.data ?? [];

  function openChat(next?: Chat) {
    setNaming(false);
    navigation.reset();
    if (next?.id !== chat?.id) {
      setChat(next);
      setSelection(undefined);
      input.current?.setDraft("");
      ask.reset();
    }

    requestAnimationFrame(() => input.current?.focus());
  }

  const busy = ask.isPending || create.isPending || deleteChat.isPending;
  // Explicit chat creation reports connection errors in the title form.
  const { unavailable, retrying, reconnect } = useConnection(
    [documents, chats, messages],
    [indexing, ask, deleteChat, deleteDocument],
  );
  const uploadDisabled = unavailable || naming || library.busy;
  const sendingEnabled =
    !unavailable &&
    !naming &&
    !busy &&
    !(chat && (messages.isLoading || !messages.data));

  function canSend(content: string) {
    return sendingEnabled && !!content.trim();
  }

  function sendQuestion(content: string) {
    if (!canSend(content)) return;
    // Keep suggested questions editable if sending fails.
    input.current?.setDraft(content);
    ask.mutate(content);
  }

  function startNaming() {
    create.reset();
    navigation.reset();
    setNaming(true);
  }

  function cancelNaming() {
    setNaming(false);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) input.current?.focus();
    });
  }

  return {
    navigation,
    connection: { unavailable, retrying, reconnect },
    chatList: {
      chats: chats.data,
      loading: chats.isLoading,
      error: chats.error,
      deleteError: deleteChat.error,
      currentId: chat?.id,
      busy,
      unavailable,
      onSelect: openChat,
      onRetry: () => chats.refetch(),
      onDelete: deleteChat.mutate,
    },
    header: {
      title: chat?.title,
      naming,
      pending: create.isPending,
      error: create.error,
      onSave: (title: string) => create.mutate(title),
      onCancel: cancelNaming,
    },
    startNaming,
    thread: {
      history,
      chatId: chat?.id,
      busy,
      unavailable,
      loading: messages.isLoading,
      error: messages.error,
      retry: () => messages.refetch(),
      pendingQuestion: ask.isPending ? ask.variables : undefined,
      selection,
      onSelect: (next: SourceSelection, trigger: HTMLButtonElement) => {
        setSelection(next);
        navigation.revealSource(trigger);
      },
    },
    sources: { history, loading: messages.isLoading, selection, onSelect: setSelection },
    sendError: unavailable ? null : ask.error,
    composer: { ref: input, busy, naming, feedback: library.feedback },
    question: { canSend, onSend: sendQuestion },
    welcome: {
      uploadDisabled,
      pickFile: () => file.current?.click(),
      sample: library.sample,
      uploadSample: library.uploadSample,
    },
    documents: { ...library.menu, file, disabled: uploadDisabled, unavailable },
  };
}
