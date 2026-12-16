import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  Check,
  Files,
  Settings,
  Menu,
  MessageSquare,
  ReceiptText,
  Unplug,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { chatsApi } from "./api/chats";
import { messagesApi } from "./api/messages";
import { queryKeys } from "./api/queryKeys";
import { Unavailable } from "./api/errors";
import type { Chat, Message } from "./api/types";
import { ChatTitleForm } from "./features/chats/ChatTitleForm";
import { titleFromQuestion } from "./features/chats/chatTitle";
import { DocumentsMenu } from "./features/documents/DocumentsMenu";
import { useDocuments } from "./features/documents/useDocuments";
import { CopyAnswer } from "./features/messages/CopyAnswer";
import { citation, pages } from "./features/sources/sourceFormat";
import { PdfIcon } from "./shared/ui/PdfIcon";
import { ThemeSetting } from "./Theme";

const question = "What is the total amount on this receipt?";

export default function App() {
  const client = useQueryClient();
  const documentsButton = useRef<HTMLButtonElement>(null);
  const drawerTrigger = useRef<HTMLButtonElement>(null);
  const closeWorkspace = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const selectedCard = useRef<HTMLButtonElement>(null);
  const [naming, setNaming] = useState(false);
  const [chat, setChat] = useState<Chat>();
  const [draft, setDraft] = useState("");
  const [drawer, setDrawer] = useState<"library" | "sources">();
  const [menu, setMenu] = useState<"settings" | "documents">();
  const menuRoot = useRef<HTMLDivElement>(null);
  const closeSources = useRef<HTMLButtonElement>(null);
  const [selection, setSelection] = useState<{
    message: string;
    documentId: string;
  }>();

  const library = useDocuments(() => setMenu("documents"));
  const { documents, indexing, deleteDocument, ready, feedback, sample, pickFile } = library;
  const chats = useQuery({
    queryKey: queryKeys.chats,
    queryFn: ({ signal }) => chatsApi.list(signal),
  });
  const messages = useQuery({
    queryKey: queryKeys.messages.byChat(chat?.id),
    enabled: !!chat,
    queryFn: ({ signal }) =>
      messagesApi.list(chat!.id, signal),
  });
  const history = messages.data ?? [];
  const current =
    history.find((m) => m.id === selection?.message) ??
    history.filter((m) => m.role === "assistant").at(-1);
  const active =
    current?.id === selection?.message ? selection?.documentId : undefined;
  const sidebar = drawer === "library";
  const showingSources = drawer === "sources";

  async function createChat(title: string) {
    const created = await chatsApi.create(title);
    client.setQueryData(queryKeys.messages.byChat(created.id), []);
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
      if (id === chat?.id) openChat();
      client.removeQueries({ queryKey: queryKeys.messages.byChat(id) });
    },
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.chats }),
  });
  const ask = useMutation({
    mutationFn: async (content: string) => {
      let target = chat;
      if (!target) {
        target = await createChat(titleFromQuestion(content));
        setChat(target);
        void client.invalidateQueries({ queryKey: queryKeys.chats });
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
    if (selection) {
      selectedCard.current?.focus({ preventScroll: true });
      selectedCard.current?.scrollIntoView({ block: "nearest" });
    } else if (showingSources) closeSources.current?.focus();
  }, [selection, showingSources]);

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
      <aside inert={showingSources} className="library" aria-label="Workspace">
        <div className="brand">
          <img src="/finai.svg" alt="" />
          FinAI
          <button
            className="mobile"
            ref={closeWorkspace}
            aria-label="Close workspace"
            onClick={dismissDrawer}
          >
            <X />
          </button>
        </div>
        <button
          className="new"
          disabled={busy || unavailable || naming}
          onClick={() => {
            create.reset();
            setDrawer(undefined);
            setMenu(undefined);
            setNaming(true);
          }}
        >
          <Plus />
          New chat
        </button>
        <section className="recent">
          <h2>Recent chats</h2>
          {deleteChat.error && <p role="alert">{deleteChat.error.message}</p>}
          <div className="scroll">
            {chats.isLoading && <p>Loading chats…</p>}
            {!unavailable && chats.error && (
              <p role="alert">
                {chats.error.message}{" "}
                <button onClick={() => chats.refetch()}>Retry</button>
              </p>
            )}
            {!unavailable && chats.data?.length === 0 && <p>No chats yet.</p>}
            {chats.data?.map((item) => (
              <div key={item.id} className="chatRow">
                <button
                  disabled={busy}
                  aria-current={item.id === chat?.id}
                  title={item.title}
                  onClick={() => openChat(item)}
                >
                  <MessageSquare />
                  <span className="truncate">{item.title}</span>
                </button>
                <button
                  className="delete"
                  aria-label={"Delete chat " + item.title}
                  disabled={busy || unavailable}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Delete chat “${item.title}” and all its messages?`,
                      )
                    )
                      deleteChat.mutate(item.id);
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        </section>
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
      </aside>
      <main inert={!!drawer}>
        <header>
          {naming ? (
            <ChatTitleForm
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
          ) : (
            <>
              <button
                className="mobile"
                aria-label="Open workspace"
                onClick={(event) => openDrawer("library", event.currentTarget)}
              >
                <Menu />
              </button>
              <h1 className="truncate" title={chat?.title}>
                {chat?.title ?? "New chat"}
              </h1>
              <button
                className="drawerControl"
                aria-expanded={showingSources}
                aria-controls="sources"
                onClick={(event) => openDrawer("sources", event.currentTarget)}
              >
                <Files size={18} /> Sources
              </button>
            </>
          )}
        </header>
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
                    {message.sources.map((source) => {
                      const selected =
                        current?.id === message.id &&
                        source.document_id === active;
                      return (
                        <button
                          key={source.document_id}
                          aria-pressed={selected}
                          onClick={(event) => {
                            setSelection({
                              message: message.id,
                              documentId: source.document_id,
                            });
                            if (
                              window.matchMedia("(max-width: 1049px)").matches
                            )
                              openDrawer("sources", event.currentTarget);
                          }}
                        >
                          {selected && <Check />}
                          {citation(source, message.sources)}
                          {source.pages.length > 0 && " · " + pages(source)}
                        </button>
                      );
                    })}
                    {!message.sources.length && <small>No sources cited</small>}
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
      <aside className="sources" id="sources" aria-label="Sources">
        <header>
          <h2>Sources</h2>
          <button
            className="drawerControl"
            ref={closeSources}
            aria-label="Close sources"
            onClick={dismissDrawer}
          >
            <X />
          </button>
        </header>
        <div className="scroll" key={current?.id}>
          {!current?.sources.length && (
            <p className="emptySources">
              {current
                ? "No sources cited for this answer."
                : messages.isLoading
                  ? "Loading sources\u2026"
                  : "Cited documents and page numbers will appear here after your first answer."}
            </p>
          )}
          {current?.sources.map((source) => (
            <button
              key={source.document_id}
              ref={source.document_id === active ? selectedCard : null}
              className="card"
              aria-pressed={source.document_id === active}
              onClick={() =>
                setSelection({
                  message: current.id,
                  documentId: source.document_id,
                })
              }
            >
              <span>
                <PdfIcon />
                {citation(source, current.sources)}
              </span>
              {source.pages.length > 0 && <strong>{pages(source)}</strong>}
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}
