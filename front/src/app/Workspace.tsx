import { useQueryClient } from "@tanstack/react-query";
import { reconcileDeletion } from "../features/messages/messageCache";
import { useRef, useState } from "react";
import type { Chat } from "../api/types";
import { ChatHeader } from "../features/chats/ChatHeader";
import { ChatList } from "../features/chats/ChatList";
import { ChatSidebar } from "../features/chats/ChatSidebar";
import { useChats } from "../features/chats/useChats";
import { DocumentsMenu } from "../features/documents/DocumentsMenu";
import { useDocuments } from "../features/documents/useDocuments";
import { Composer, type ComposerHandle } from "../features/messages/Composer";
import { MessageThread } from "../features/messages/MessageThread";
import { useMessages } from "../features/messages/useMessages";
import { WelcomeScreen } from "../features/messages/WelcomeScreen";
import { SourcesPanel } from "../features/sources/SourcesPanel";
import type { SourceSelection } from "../features/sources/types";
import { SettingsMenu } from "../features/settings/SettingsMenu";
import { ConnectionBanner } from "./ConnectionBanner";
import { useConnection } from "./useConnection";
import { useWorkspaceNavigation } from "./useWorkspaceNavigation";

export function Workspace() {
  const navigation = useWorkspaceNavigation();
  const { drawer, sidebar, showingSources, openDrawer, dismissDrawer } = navigation;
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
  const { documents, indexing, deleteDocument, feedback, sample } = library;
  const { chats, create, deleteChat, createForQuestion } = useChats(chat, openChat, library.forgetChat);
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

  return (
    <div
      className={
        "workspace" +
        (showingSources ? " expanded" : "") +
        (sidebar ? " browsing" : "")
      }
    >
      <button
        className="backdrop"
        tabIndex={-1}
        aria-label="Dismiss panel"
        onClick={dismissDrawer}
      />
      <ChatSidebar
        inert={showingSources}
        closeButton={navigation.closeWorkspace}
        onClose={dismissDrawer}
        disabled={busy || unavailable || naming}
        onNew={() => {
          create.reset();
          navigation.reset();
          setNaming(true);
        }}
      >
        <ChatList
          chats={chats.data}
          loading={chats.isLoading}
          error={chats.error}
          deleteError={deleteChat.error}
          currentId={chat?.id}
          busy={busy}
          unavailable={unavailable}
          onSelect={openChat}
          onRetry={() => chats.refetch()}
          onDelete={deleteChat.mutate}
        />
        <SettingsMenu {...navigation.settings} />
      </ChatSidebar>
      <main inert={!!drawer}>
        <ChatHeader
          title={chat?.title}
          naming={naming}
          showingSources={showingSources}
          onOpenLibrary={(trigger) => openDrawer("library", trigger)}
          onOpenSources={(trigger) => openDrawer("sources", trigger)}
          pending={create.isPending}
          error={create.error}
          onSave={(title) => create.mutate(title)}
          onCancel={() => {
            setNaming(false);
            requestAnimationFrame(() => {
              if (document.activeElement === document.body)
                input.current?.focus();
            });
          }}
        />
        {unavailable && (
          <ConnectionBanner retrying={retrying} reconnect={reconnect} />
        )}
        <MessageThread
          history={history}
          chatId={chat?.id}
          busy={busy}
          unavailable={unavailable}
          loading={messages.isLoading}
          error={messages.error}
          retry={() => messages.refetch()}
          pendingQuestion={ask.isPending ? ask.variables : undefined}
          selection={selection}
          onSelect={(next, trigger) => {
            setSelection(next);
            navigation.revealSource(trigger);
          }}
        >
          <WelcomeScreen
            uploadDisabled={uploadDisabled}
            pickFile={() => file.current?.click()}
            sample={sample}
            uploadSample={library.uploadSample}
            canSend={canSend}
            onSend={sendQuestion}
          />
        </MessageThread>
        {!unavailable && ask.error && (
          <p className="sendError" role="alert">
            {ask.error.message}
          </p>
        )}
        <Composer
          ref={input}
          busy={busy}
          naming={naming}
          feedback={feedback}
          canSend={canSend}
          onSend={sendQuestion}
        >
          <DocumentsMenu
            file={file}
            disabled={uploadDisabled}
            {...library.menu}
            unavailable={unavailable}
            {...navigation.documents}
          />
        </Composer>
      </main>
      <SourcesPanel
        history={history}
        loading={messages.isLoading}
        selection={selection}
        onSelect={setSelection}
        showingSources={showingSources}
        closeSources={navigation.closeSources}
        dismissDrawer={dismissDrawer}
      />
    </div>
  );
}
