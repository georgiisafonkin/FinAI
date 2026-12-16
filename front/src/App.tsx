import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Settings, Unplug } from "lucide-react";
import { Unavailable } from "./api/errors";
import type { Chat } from "./api/types";
import { ChatHeader } from "./features/chats/ChatHeader";
import { ChatList } from "./features/chats/ChatList";
import { ChatSidebar } from "./features/chats/ChatSidebar";
import { useChats } from "./features/chats/useChats";
import { DocumentsMenu } from "./features/documents/DocumentsMenu";
import { useDocuments } from "./features/documents/useDocuments";
import { Composer, type ComposerHandle } from "./features/messages/Composer";
import { MessageThread } from "./features/messages/MessageThread";
import { useMessages } from "./features/messages/useMessages";
import { WelcomeScreen } from "./features/messages/WelcomeScreen";
import { SourcesPanel } from "./features/sources/SourcesPanel";
import type { SourceSelection } from "./features/sources/sourceFormat";
import { ThemeSetting } from "./Theme";

export default function App() {
  const client = useQueryClient();
  const documentsButton = useRef<HTMLButtonElement>(null);
  const drawerTrigger = useRef<HTMLButtonElement>(null);
  const closeWorkspace = useRef<HTMLButtonElement>(null);
  const input = useRef<ComposerHandle>(null);

  const [naming, setNaming] = useState(false);
  const [chat, setChat] = useState<Chat>();

  const [drawer, setDrawer] = useState<"library" | "sources">();
  const [menu, setMenu] = useState<"settings" | "documents">();
  const menuRoot = useRef<HTMLDivElement>(null);
  const closeSources = useRef<HTMLButtonElement>(null);
  const [selection, setSelection] = useState<SourceSelection>();

  const library = useDocuments(() => setMenu("documents"));
  const { documents, indexing, deleteDocument, ready, feedback, sample, pickFile } = library;
  const { chats, create, deleteChat, createForQuestion } = useChats(chat, openChat);
  const { messages, ask } = useMessages({
    chat,
    createChat: async (content) => {
      const created = await createForQuestion(content);
      setChat(created);
      return created;
    },
    onAnswered: () => {
      input.current?.clear();
      setSelection(undefined);
    },
  });
  const history = messages.data ?? [];

  const sidebar = drawer === "library";
  const showingSources = drawer === "sources";

  useEffect(() => {
    if (sidebar) closeWorkspace.current?.focus();
  }, [sidebar]);

  function dismissDocuments() {
    setMenu(undefined);
    documentsButton.current?.focus();
  }

  function openDrawer(
    panel: "library" | "sources",
    trigger: HTMLButtonElement,
  ) {
    drawerTrigger.current = trigger;
    setDrawer(panel);
  }

  function dismissDrawer() {
    if (!drawer) return;
    setDrawer(undefined);
    requestAnimationFrame(() => drawerTrigger.current?.focus());
  }

  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 1049px)");
    const mobile = window.matchMedia("(max-width: 740px)");
    function reset() {
      setDrawer(undefined);
      setMenu(undefined);
    }
    narrow.addEventListener("change", reset);
    mobile.addEventListener("change", reset);
    return () => {
      narrow.removeEventListener("change", reset);
      mobile.removeEventListener("change", reset);
    };
  }, []);

  useEffect(() => {
    function outside(event: Event) {
      if (!menu || menuRoot.current?.contains(event.target as Node)) return;
      if (menu === "documents" && event.type === "pointerdown")
        dismissDocuments();
      else setMenu(undefined);
    }
    function close(event: KeyboardEvent) {
      if (event.key === "Tab" && drawer) {
        const panel = (
          sidebar ? closeWorkspace : closeSources
        ).current?.closest("aside");
        const controls = Array.from(
          panel?.querySelectorAll<HTMLButtonElement>("button:enabled") ?? [],
        ).filter((button) => button.getClientRects().length);
        const first = controls[0],
          last = controls.at(-1);
        if (
          first &&
          last &&
          document.activeElement === (event.shiftKey ? first : last)
        ) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
      if (event.key !== "Escape") return;
      if (menu === "documents") dismissDocuments();
      else if (menu) {
        menuRoot.current?.querySelector("button")?.focus();
        setMenu(undefined);
      } else dismissDrawer();
    }
    window.addEventListener("keydown", close);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      window.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [menu, drawer]);

  function openChat(next?: Chat) {
    setNaming(false);
    setChat(next);
    setDrawer(undefined);
    setMenu(undefined);
    setSelection(undefined);
    input.current?.clear();
    ask.reset();

    requestAnimationFrame(() => input.current?.focus());
  }
  const busy = ask.isPending || create.isPending || deleteChat.isPending;
  const unavailable = [
    documents,
    chats,
    messages,
    indexing,
    ask,
    deleteChat,
    deleteDocument,
  ].some((result) => result.error instanceof Unavailable || result.isPaused);
  const retrying =
    documents.isFetching || chats.isFetching || messages.isFetching;
  function reconnect() {
    for (const mutation of [indexing, ask, deleteChat, deleteDocument]) {
      if (mutation.error instanceof Unavailable) mutation.reset();
    }
    void client.refetchQueries({ type: "active" });
  }
  const uploadDisabled = unavailable || library.busy;
  const canSend =
    ready > 0 &&
    !unavailable &&
    !naming &&
    !busy &&
    !(chat && (messages.isLoading || !messages.data));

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
        closeButton={closeWorkspace}
        onClose={dismissDrawer}
        disabled={busy || unavailable || naming}
        onNew={() => {
          create.reset();
          setDrawer(undefined);
          setMenu(undefined);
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
        <div className="settings" ref={menu === "settings" ? menuRoot : null}>
          <button
            aria-expanded={menu === "settings"}
            aria-controls="preferences"
            onClick={() =>
              setMenu(menu === "settings" ? undefined : "settings")
            }
          >
            <Settings /> Settings
          </button>
          <div id="preferences" hidden={menu !== "settings"}>
            <ThemeSetting />
          </div>
        </div>
      </ChatSidebar>
      <main inert={!!drawer}>
        <ChatHeader
          title={chat?.title}
          naming={naming}
          showingSources={showingSources}
          openDrawer={openDrawer}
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
          <div className="connection" role="alert">
            <Unplug size={18} />
            <span>
              Cannot connect to FinAI. Check your connection and try again.
            </span>
            <button disabled={retrying} onClick={reconnect}>
              {retrying ? "Retrying…" : "Retry"}
            </button>
          </div>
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
            if (window.matchMedia("(max-width: 1049px)").matches)
              openDrawer("sources", trigger);
          }}
        >
          <WelcomeScreen
            uploadDisabled={uploadDisabled}
            pickFile={pickFile}
            sample={sample}
            uploadSample={library.uploadSample}
            canSend={canSend}
            onSend={(content) => input.current?.submit(content)}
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
          onSend={ask.mutate}
        >
          <DocumentsMenu
            model={library}
            unavailable={unavailable}
            open={menu === "documents"}
            menuRoot={menuRoot}
            documentsButton={documentsButton}
            toggle={() => setMenu(menu === "documents" ? undefined : "documents")}
            dismissDocuments={dismissDocuments}
          />
        </Composer>
      </main>
      <SourcesPanel
        history={history}
        loading={messages.isLoading}
        selection={selection}
        onSelect={setSelection}
        showingSources={showingSources}
        closeSources={closeSources}
        dismissDrawer={dismissDrawer}
      />
    </div>
  );
}
