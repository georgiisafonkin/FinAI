import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  Settings,
  ReceiptText,
  Unplug,
  Plus,
} from "lucide-react";
import { messagesApi } from "./api/messages";
import { queryKeys } from "./api/queryKeys";
import { Unavailable } from "./api/errors";
import type { Chat, Message } from "./api/types";
import { ChatHeader } from "./features/chats/ChatHeader";
import { ChatList } from "./features/chats/ChatList";
import { ChatSidebar } from "./features/chats/ChatSidebar";
import { useChats } from "./features/chats/useChats";
import { DocumentsMenu } from "./features/documents/DocumentsMenu";
import { useDocuments } from "./features/documents/useDocuments";
import { CopyAnswer } from "./features/messages/CopyAnswer";
import { SourceCitations } from "./features/sources/SourceCitations";
import { SourcesPanel } from "./features/sources/SourcesPanel";
import type { SourceSelection } from "./features/sources/sourceFormat";
import { ThemeSetting } from "./Theme";

const question = "What is the total amount on this receipt?";

export default function App() {
  const client = useQueryClient();
  const documentsButton = useRef<HTMLButtonElement>(null);
  const drawerTrigger = useRef<HTMLButtonElement>(null);
  const closeWorkspace = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);

  const [naming, setNaming] = useState(false);
  const [chat, setChat] = useState<Chat>();
  const [draft, setDraft] = useState("");
  const [drawer, setDrawer] = useState<"library" | "sources">();
  const [menu, setMenu] = useState<"settings" | "documents">();
  const menuRoot = useRef<HTMLDivElement>(null);
  const closeSources = useRef<HTMLButtonElement>(null);
  const [selection, setSelection] = useState<SourceSelection>();

  const library = useDocuments(() => setMenu("documents"));
  const { documents, indexing, deleteDocument, ready, feedback, sample, pickFile } = library;
  const { chats, create, deleteChat, createForQuestion } = useChats(chat, openChat);
  const messages = useQuery({
    queryKey: queryKeys.messages.byChat(chat?.id),
    enabled: !!chat,
    queryFn: ({ signal }) =>
      messagesApi.list(chat!.id, signal),
  });
  const history = messages.data ?? [];

  const sidebar = drawer === "library";
  const showingSources = drawer === "sources";

  const ask = useMutation({
    mutationFn: async (content: string) => {
      let target = chat;
      if (!target) {
        target = await createForQuestion(content);
        setChat(target);
      }
      const answer = await messagesApi.send(target.id, content);
      return { target, answer };
    },
    onSuccess: async ({ target, answer }, content) => {
      const queryKey = queryKeys.messages.byChat(target.id);
      await client.cancelQueries({ queryKey });
      // Only the assistant message is returned. Reconcile the question ID with saved history.
      client.setQueryData<Message[]>(queryKey, (previous = []) => [
        ...previous,
        { role: "user", content, id: "question-" + answer.id, sources: [] },
        answer,
      ]);
      setDraft("");
      setSelection(undefined);
      void client.invalidateQueries({ queryKey });
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: queryKeys.chats });
    },
  });

  useEffect(() => {
    if (thread.current)
      thread.current.scrollTop =
        history.length || ask.isPending ? thread.current.scrollHeight : 0;
  }, [chat?.id, history.length, ask.isPending]);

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
    setDraft("");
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
    !!draft.trim() &&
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
        <div className="thread" ref={thread} aria-live="polite">
          {messages.isLoading && !busy && <p>Loading messages…</p>}
          {!unavailable && messages.error && (
            <p role="alert">
              {messages.error.message}{" "}
              <button onClick={() => messages.refetch()}>Retry</button>
            </p>
          )}
          {!history.length &&
            !busy &&
            !messages.isLoading &&
            !messages.error && (
              <div className="welcome">
                <img src="/finai.svg" alt="" />
                <h2>Analyze your financial documents</h2>
                <p>
                  Ask questions about receipts, invoices, statements, and
                  reports.
                </p>
                <div className="actions">
                  <button
                    className="primary"
                    disabled={uploadDisabled}
                    onClick={pickFile}
                  >
                    <Plus />
                    Upload PDF
                  </button>
                  {!sample && (
                    <button
                      className="secondary"
                      disabled={uploadDisabled}
                      onClick={library.uploadSample}
                    >
                      <ReceiptText size={19} />
                      Try a sample document
                    </button>
                  )}
                </div>
                {sample?.status === "ready" && (
                  <button
                    className="suggestion"
                    disabled={unavailable || naming}
                    onClick={() => {
                      setDraft(question);
                      ask.mutate(question);
                    }}
                  >
                    {question}
                    <ArrowUp size={18} />
                  </button>
                )}
              </div>
            )}
          {history.map((message) =>
            message.role === "user" ? (
              <div className="question" key={message.id}>
                {message.content}
              </div>
            ) : (
              <article key={message.id}>
                <img src="/finai.svg" alt="FinAI" />
                <div className="reply">
                  {message.content}
                  <div className="citations">
                    <SourceCitations
                      message={message}
                      selection={selection}
                      onSelect={(next, trigger) => {
                        setSelection(next);
                        if (window.matchMedia("(max-width: 1049px)").matches)
                          openDrawer("sources", trigger);
                      }}
                    />
                    <CopyAnswer content={message.content} />
                  </div>
                </div>
              </article>
            ),
          )}
          {ask.isPending && (
            <>
              <div className="question">{ask.variables}</div>
              <p role="status">Searching documents…</p>
            </>
          )}
        </div>
        {!unavailable && ask.error && (
          <p className="sendError" role="alert">
            {ask.error.message}
          </p>
        )}
        <form
          className="composer"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSend) ask.mutate(draft);
          }}
        >
          <textarea
            ref={input}
            aria-label="Question"
            aria-describedby="pdfFeedback"
            placeholder="Ask about your financial documents…"
            maxLength={4000}
            rows={2}
            value={busy ? "" : draft}
            disabled={busy || naming}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className="toolbar">
            <DocumentsMenu
              model={library}
              unavailable={unavailable}
              open={menu === "documents"}
              menuRoot={menuRoot}
              documentsButton={documentsButton}
              toggle={() => setMenu(menu === "documents" ? undefined : "documents")}
              dismissDocuments={dismissDocuments}
            />
            <button
              className="primary send"
              type="submit"
              aria-label="Send question"
              disabled={!canSend}
            >
              <ArrowUp />
            </button>
          </div>
          <p role="status" aria-atomic="true" id="pdfFeedback">
            {feedback}
          </p>
        </form>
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
