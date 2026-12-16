import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Files,
  Settings,
  Copy,
  Menu,
  MessageSquare,
  ReceiptText,
  Unplug,
  Paperclip,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { chatsApi } from "./api/chats";
import { documentsApi } from "./api/documents";
import { messagesApi } from "./api/messages";
import { queryKeys } from "./api/queryKeys";
import { DuplicateDocument, RequestError, Unavailable } from "./api/errors";
import type { Chat, DocumentView, Message, Source } from "./api/types";
import { ThemeSetting } from "./Theme";
import receiptUrl from "../demo-receipt.pdf?url&no-inline";

const sampleUpload = Symbol("sample");
const question = "What is the total amount on this receipt?";
const progress = {
  pending: "Queued for indexing",
  processing: "Indexing…",
  ready: "Ready for questions",
  deleting: "Deleting…",
  failed: "Indexing failed",
};

function failureAdvice(code: string | null) {
  switch (code) {
    case "OCR_REQUIRED":
      return "Upload a copy with selectable text.";
    case "PDF_EXTRACTION_FAILED":
      return "Upload an unlocked, readable copy.";
    case "PROVIDER_ERROR":
      return "The indexing service failed. Try again later.";
    default:
      return "Retry indexing to make it searchable.";
  }
}

function ErrorDetails({
  code,
  message,
}: {
  code: string | null;
  message?: string | null;
}) {
  if (!code && !message) return null;
  return (
    <details>
      <summary>Show details</summary>
      {message} {code && <code>{code}</code>}
    </details>
  );
}

function PdfIcon() {
  return (
    <svg aria-hidden="true" width="26" height="30" viewBox="0 0 26 30">
      <path
        d="M3 1H17L25 9V27Q25 29 23 29H3Q1 29 1 27V3Q1 1 3 1ZM17 1V9H25"
        fill="white"
        stroke="#e7212c"
        strokeWidth="1.4"
      />
      <text x="4" y="23" fontSize="9" fontWeight="600" fill="#d91722">
        PDF
      </text>
    </svg>
  );
}

function CopyAnswer({ content }: { content: string }) {
  const [label, setLabel] = useState("Copy answer");
  useEffect(() => {
    if (label === "Copy answer") return;
    const timer = setTimeout(() => setLabel("Copy answer"), 2000);
    return () => clearTimeout(timer);
  }, [label]);
  return (
    <button
      className="copy"
      title={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(content);
          setLabel("Copied");
        } catch {
          setLabel("Copy failed");
        }
      }}
    >
      {label === "Copy answer" ? <Copy /> : label}
    </button>
  );
}

function citation(source: Source, sources: Source[]) {
  const duplicate = sources.some(
    (other) =>
      other.filename === source.filename &&
      other.document_id !== source.document_id,
  );
  return (
    source.filename +
    (duplicate ? " · " + source.document_id : "") +
    (source.is_deleted ? " (deleted)" : "")
  );
}

function pages(source: Source) {
  return (
    (source.pages.length === 1 ? "Page " : "Pages ") + source.pages.join(", ")
  );
}

function ChatTitleForm({
  pending,
  error,
  onSave,
  onCancel,
}: {
  pending: boolean;
  error: Error | null;
  onSave: (title: string) => void;
  onCancel: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("New chat");
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const message = invalid
    ? "Enter a nonblank title of up to 200 characters without null characters."
    : error && (error.message || "Could not connect to FinAI. Try again.");
  return (
    <form
      className="chatTitle"
      aria-label="Create chat"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          if (!pending) onCancel();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        if (
          !title.trim() ||
          title.includes("\0") ||
          Array.from(title).length > 200
        ) {
          setInvalid(true);
          field.current?.focus();
          return;
        }
        onSave(title);
      }}
    >
      <input
        ref={field}
        aria-label="Chat title"
        value={title}
        aria-invalid={invalid}
        aria-describedby={message ? "titleError" : undefined}
        readOnly={pending}
        onChange={(event) => {
          setTitle(event.target.value);
          setInvalid(false);
        }}
      />
      <button className="primary" type="submit" disabled={pending}>
        Save
      </button>
      <button type="button" disabled={pending} onClick={onCancel}>
        Cancel
      </button>
      {message && (
        <p role="alert" id="titleError">
          {message}
        </p>
      )}
    </form>
  );
}

export default function App() {
  const client = useQueryClient();
  const documentsButton = useRef<HTMLButtonElement>(null);
  const documentsPanel = useRef<HTMLElement>(null);
  const duplicateRow = useRef<HTMLDivElement>(null);
  const drawerTrigger = useRef<HTMLButtonElement>(null);
  const closeWorkspace = useRef<HTMLButtonElement>(null);
  const [duplicateId, setDuplicateId] = useState<string>();
  const file = useRef<HTMLInputElement>(null);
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
  const [sampleId, setSampleId] = useState<string>();
  const [selection, setSelection] = useState<{
    message: string;
    documentId: string;
  }>();

  const documents = useQuery({
    queryKey: queryKeys.documents,
    queryFn: ({ signal }) => documentsApi.list(signal),
    refetchInterval: (query) =>
      query.state.data?.some((doc) =>
        ["pending", "processing", "deleting"].includes(doc.status),
      )
        ? 2500
        : false,
  });
  const docs = documents.data ?? [];
  const counts = {
    pending: 0,
    processing: 0,
    ready: 0,
    failed: 0,
    deleting: 0,
  };
  for (const doc of docs) counts[doc.status]++;
  const { ready, pending, processing, failed } = counts;
  const duplicate = docs.find((doc) => doc.id === duplicateId);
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

  const sample = documents.data?.find((doc) => doc.id === sampleId);
  const indexing = useMutation({
    mutationFn: async (item: File | string | typeof sampleUpload) => {
      if (item === sampleUpload) return documentsApi.uploadSample(receiptUrl);
      if (typeof item === "string")
        return documentsApi.retry(item);
      if (!/\.pdf$/i.test(item.name))
        throw new Error("Choose a searchable PDF file.");
      return documentsApi.upload(item);
    },
    onMutate: () => {
      setDuplicateId(undefined);
      setMenu("documents");
      documentsPanel.current?.focus();
    },
    onError: (error, item) => {
      if (error instanceof DuplicateDocument) {
        if (item === sampleUpload) setSampleId(error.id);
        setDuplicateId(error.id);
        setMenu("documents");
      }
    },
    onSuccess: async (result, item) => {
      if (item === sampleUpload) setSampleId(result.id);
      await client.cancelQueries({ queryKey: queryKeys.documents });
      client.setQueryData<DocumentView[]>(queryKeys.documents, (docs = []) => [
        result,
        ...docs.filter((doc) => doc.id !== result.id),
      ]);
      documentsPanel.current?.querySelector(".scroll")?.scrollTo(0, 0);
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: queryKeys.documents });
    },
  });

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
  const deleteDocument = useMutation({
    mutationFn: documentsApi.remove,
    onSuccess: (_, id) => {
      if (id === sampleId) setSampleId(undefined);
      if (id === duplicateId) setDuplicateId(undefined);
      documentsPanel.current?.focus();
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.documents }),
        client.invalidateQueries({
          queryKey: queryKeys.messages.all,
          refetchType: "all",
        }),
      ]),
  });

  const ask = useMutation({
    mutationFn: async (content: string) => {
      let target = chat;
      if (!target) {
        target = await createChat(
          Array.from(content.trim()).slice(0, 80).join(""),
        );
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

  useEffect(() => {
    if (menu !== "documents") {
      setDuplicateId(undefined);
      return;
    }
    const target = duplicateRow.current ?? documentsPanel.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }, [menu, duplicate?.id]);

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
  const transfer = indexing.isPending
    ? typeof indexing.variables === "string"
      ? "Retrying indexing…"
      : "Uploading PDF…"
    : "";
  const summary = [
    transfer,
    ready
      ? `${ready} PDF${ready === 1 ? "" : "s"} ready for questions`
      : "No PDFs ready for questions",
    pending && `${pending} queued`,
    processing && `${processing} indexing`,
    failed && `${failed} failed`,
  ]
    .filter(Boolean)
    .join(" · ");
  const feedback = documents.isLoading
    ? "Checking PDFs…"
    : documents.error
      ? "Could not refresh PDFs. Check Documents."
      : !docs.length && !transfer
        ? "Upload a PDF and wait until it’s ready to ask questions."
        : !ready && failed && !transfer
          ? summary + ". Check Documents."
          : summary;
  const uploadError =
    indexing.error instanceof DuplicateDocument ? null : indexing.error;
  const uploadDisabled =
    unavailable || indexing.isPending || deleteDocument.isPending;
  const canSend =
    ready > 0 &&
    !unavailable &&
    !naming &&
    !!draft.trim() &&
    !busy &&
    !(chat && (messages.isLoading || !messages.data));
  const pickFile = () => file.current?.click();

  return (
    <div
      className={
        "workspace" +
        (showingSources ? " expanded" : "") +
        (sidebar ? " browsing" : "")
      }
    >
      <input
        hidden
        type="file"
        accept=".pdf,application/pdf"
        ref={file}
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          if (chosen) {
            indexing.mutate(chosen);
          }
          event.target.value = "";
        }}
      />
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
                      onClick={() => indexing.mutate(sampleUpload)}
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
            <div
              className="documentMenu"
              ref={menu === "documents" ? menuRoot : null}
            >
              <button
                type="button"
                ref={documentsButton}
                aria-controls="documents"
                aria-expanded={menu === "documents"}
                onClick={() =>
                  setMenu(menu === "documents" ? undefined : "documents")
                }
              >
                <Paperclip size={20} />
                Documents{docs.length > 0 && " (" + docs.length + ")"}
                <ChevronDown size={16} />
              </button>
              {menu === "documents" && (
                <section
                  id="documents"
                  aria-label="Documents"
                  ref={documentsPanel}
                  tabIndex={-1}
                  className="documents"
                >
                  <div className="sectionHead">
                    <h2>Documents</h2>
                    <button
                      type="button"
                      title="Refresh documents"
                      onClick={() => documents.refetch()}
                    >
                      <RefreshCw
                        size={15}
                        className={documents.isFetching ? "spin" : ""}
                      />
                    </button>
                    <button
                      className="upload"
                      type="button"
                      disabled={uploadDisabled}
                      onClick={pickFile}
                    >
                      <Plus size={17} />
                      Upload PDF
                    </button>
                    <button
                      type="button"
                      aria-label="Close documents"
                      onClick={dismissDocuments}
                    >
                      <X size={17} />
                    </button>
                  </div>
                  <div className="scroll">
                    {unavailable && <p>Cannot connect to FinAI.</p>}
                    {!unavailable && uploadError && (
                      <div role="alert">
                        {uploadError instanceof RequestError &&
                        uploadError.code === "UNSUPPORTED_FILE"
                          ? "Choose a valid PDF and try again."
                          : uploadError.message}
                        {uploadError instanceof RequestError && (
                          <ErrorDetails code={uploadError.code} />
                        )}
                      </div>
                    )}
                    {duplicateId && !duplicate && (
                      <p role="status">
                        {documents.isFetching
                          ? "Finding existing PDF…"
                          : "PDF already uploaded. Refresh Documents to check its status."}
                      </p>
                    )}
                    {deleteDocument.error && (
                      <p role="alert">{deleteDocument.error.message}</p>
                    )}
                    {documents.isLoading && <p>Loading documents…</p>}
                    {!unavailable && documents.error && (
                      <p role="alert">{documents.error.message}</p>
                    )}
                    {!unavailable &&
                      !indexing.isPending &&
                      documents.data?.length === 0 && (
                        <p>
                          No documents yet. Upload a searchable PDF to get
                          started.
                        </p>
                      )}
                    {documents.data?.map((doc) => (
                      <div
                        className={
                          doc.id === duplicateId
                            ? "document duplicate"
                            : "document"
                        }
                        key={doc.id}
                        tabIndex={-1}
                        ref={doc.id === duplicateId ? duplicateRow : null}
                      >
                        <PdfIcon />
                        <div>
                          {doc.id === duplicateId && (
                            <strong role="status">Already uploaded</strong>
                          )}
                          <div title={doc.filename}>{doc.filename}</div>
                          <small className={doc.status}>
                            {doc.status !== "deleting" &&
                              doc.status !== "failed" &&
                              doc.id !== duplicateId &&
                              "Uploaded · "}
                            {progress[doc.status]}
                          </small>
                          {doc.status === "failed" && (
                            <div className="failure">
                              <p>
                                PDF saved. {failureAdvice(doc.failure_code)}
                              </p>
                              <ErrorDetails
                                code={doc.failure_code}
                                message={doc.failure_message}
                              />
                              <button
                                type="button"
                                disabled={uploadDisabled}
                                onClick={() => indexing.mutate(doc.id)}
                              >
                                Retry indexing
                              </button>
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="delete"
                          aria-label={"Delete document " + doc.filename}
                          disabled={uploadDisabled || doc.status === "deleting"}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Delete “${doc.filename}” from the workspace? Earlier citations will be marked as deleted.`,
                              )
                            )
                              deleteDocument.mutate(doc.id);
                          }}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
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
