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
  X,
} from "lucide-react";
import {
  list,
  post,
  upload,
  uploadSample,
  Unavailable,
  type Chat,
  type DocumentView,
  type Message,
  type Source,
} from "./api";

import { ThemeSetting } from "./Theme";
import receiptUrl from "../demo-receipt.pdf?url&no-inline";

const sampleUpload = Symbol("sample");
const question = "What is the total amount on this receipt?";
const progress = {
  pending: "Pending",
  processing: "Processing…",
  ready: "Ready",
  deleting: "Deleting…",
  failed: "Indexing failed",
};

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

function groupSources(sources: Source[]) {
  const groups = new Map<
    string,
    { pages: Set<number>; deleted: number; count: number }
  >();
  for (const source of sources) {
    const group = groups.get(source.filename) ?? {
      pages: new Set<number>(),
      deleted: 0,
      count: 0,
    };
    for (const page of source.pages) group.pages.add(page);
    if (source.is_deleted) group.deleted++;
    group.count++;
    groups.set(source.filename, group);
  }
  return Array.from(groups, ([filename, group]) => ({
    filename,
    pages: [...group.pages].sort((a, b) => a - b),
    status: !group.deleted
      ? ""
      : group.deleted === group.count
        ? " (deleted)"
        : " (some files deleted)",
  }));
}

function pages(source: { pages: number[] }) {
  return source.pages.length
    ? (source.pages.length === 1 ? "Page " : "Pages ") + source.pages.join(", ")
    : "Page unavailable";
}

function groupHistory(messages: Message[]) {
  return messages.map((message) => ({
    ...message,
    sources: groupSources(message.sources),
  }));
}

export default function App() {
  const client = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const selectedCard = useRef<HTMLButtonElement>(null);
  const [chat, setChat] = useState<Chat>();
  const [draft, setDraft] = useState("");
  const [drawer, setDrawer] = useState<"library" | "sources">();
  const [menu, setMenu] = useState<"settings" | "documents">();
  const menuRoot = useRef<HTMLDivElement>(null);
  const sourcesButton = useRef<HTMLButtonElement>(null);
  const closeSources = useRef<HTMLButtonElement>(null);
  const [sampleId, setSampleId] = useState<string>();
  const [selection, setSelection] = useState<{
    message: string;
    filename: string;
  }>();

  const documents = useQuery({
    queryKey: ["documents"],
    queryFn: ({ signal }) => list<DocumentView>("documents", signal),
    refetchInterval: (query) =>
      query.state.data?.some((doc) =>
        ["pending", "processing", "deleting"].includes(doc.status),
      )
        ? 2500
        : false,
  });
  const ready =
    documents.data?.filter((doc) => doc.status === "ready").length ?? 0;
  const chats = useQuery({
    queryKey: ["chats"],
    queryFn: ({ signal }) => list<Chat>("chats", signal),
  });
  const messages = useQuery({
    queryKey: ["messages", chat?.id],
    enabled: !!chat,
    queryFn: ({ signal }) =>
      list<Message>("chats/" + chat!.id + "/messages", signal),
    select: groupHistory,
  });
  const history = messages.data ?? [];
  const current =
    history.find((m) => m.id === selection?.message) ??
    history.filter((m) => m.role === "assistant").at(-1);
  const active =
    current?.id === selection?.message ? selection?.filename : undefined;
  const sidebar = drawer === "library";
  const showingSources = drawer === "sources";

  const sample = documents.data?.find((doc) => doc.id === sampleId);
  const indexing = useMutation({
    mutationFn: async (item: File | string | typeof sampleUpload) => {
      if (item === sampleUpload) return uploadSample(receiptUrl);
      if (typeof item === "string")
        return (await post<DocumentView>("documents/" + item + "/retry")).id;
      if (!/\.pdf$/i.test(item.name))
        throw new Error("Choose a searchable PDF file.");
      return (await upload(item)).id;
    },
    onSuccess: (id, item) => {
      if (item === sampleUpload) setSampleId(id);
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["documents"] }),
  });

  const ask = useMutation({
    mutationFn: async (content: string) => {
      let target = chat;
      if (!target) {
        target = await post<Chat>("chats", {
          title: Array.from(content.trim()).slice(0, 80).join(""),
        });
        client.setQueryData(["messages", target.id], []);
        setChat(target);
      }
      const answer = await post<Message>("chats/" + target.id + "/messages", {
        content,
      });
      return { target, answer };
    },
    onSuccess: async ({ target, answer }, content) => {
      const queryKey = ["messages", target.id];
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
      void client.invalidateQueries({ queryKey: ["chats"] });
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

  function dismissDrawer() {
    setDrawer(undefined);
    if (showingSources)
      requestAnimationFrame(() => sourcesButton.current?.focus());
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
      if (!menuRoot.current?.contains(event.target as Node)) setMenu(undefined);
    }
    function close(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (menu) {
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
    setChat(next);
    setDrawer(undefined);
    setMenu(undefined);
    setSelection(undefined);
    setDraft("");
    ask.reset();

    requestAnimationFrame(() => input.current?.focus());
  }
  const busy = ask.isPending;
  const unavailable = [documents, chats, messages, indexing, ask].some(
    (result) => result.error instanceof Unavailable || result.isPaused,
  );
  const retrying =
    documents.isFetching || chats.isFetching || messages.isFetching;
  function reconnect() {
    if (indexing.error instanceof Unavailable) indexing.reset();
    if (ask.error instanceof Unavailable) ask.reset();
    void client.refetchQueries({ type: "active" });
  }
  const uploadingSample = indexing.variables === sampleUpload;
  const uploadDisabled = unavailable || indexing.isPending;
  const canSend =
    !unavailable &&
    !!draft.trim() &&
    ready > 0 &&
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
            setMenu("documents");
            indexing.mutate(chosen);
          }
          event.target.value = "";
        }}
      />
      <button
        className="backdrop"
        aria-label="Dismiss panel"
        onClick={dismissDrawer}
      />
      <aside inert={showingSources} className="library" aria-label="Workspace">
        <div className="brand">
          <img src="/finai.svg" alt="" />
          FinAI
          <button
            className="mobile"
            aria-label="Close workspace"
            onClick={dismissDrawer}
          >
            <X />
          </button>
        </div>
        <button className="new" disabled={busy} onClick={() => openChat()}>
          <Plus />
          New chat
        </button>
        <section className="recent">
          <h2>Recent chats</h2>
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
              <button
                key={item.id}
                disabled={busy}
                aria-current={item.id === chat?.id}
                title={item.title}
                onClick={() => openChat(item)}
              >
                <MessageSquare />
                <span className="truncate">{item.title}</span>
              </button>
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
          <button
            className="mobile"
            aria-label="Open workspace"
            onClick={() => setDrawer("library")}
          >
            <Menu />
          </button>
          <h1 className="truncate" title={chat?.title}>
            {chat?.title ?? "New chat"}
          </h1>
          <button
            ref={sourcesButton}
            className="drawerControl"
            aria-expanded={showingSources}
            aria-controls="sources"
            onClick={() => setDrawer("sources")}
          >
            <Files size={18} /> Sources
          </button>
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
                      {uploadingSample && indexing.isPending
                        ? "Uploading sample…"
                        : "Try a sample document"}
                    </button>
                  )}
                </div>
                {!unavailable && uploadingSample && indexing.error && (
                  <p role="alert">{indexing.error.message}</p>
                )}
                {sample && (
                  <div className="sample">
                    <p role="status">
                      {sample.filename} · {progress[sample.status]}
                    </p>
                    {sample.status === "ready" && (
                      <button
                        className="suggestion"
                        disabled={unavailable}
                        onClick={() => {
                          setDraft(question);
                          ask.mutate(question);
                        }}
                      >
                        {question}
                        <ArrowUp size={18} />
                      </button>
                    )}
                    {sample.status === "failed" && (
                      <p role="alert">
                        {sample.failure_message}{" "}
                        <button
                          disabled={uploadDisabled}
                          onClick={() => indexing.mutate(sample.id)}
                        >
                          Retry indexing
                        </button>
                      </p>
                    )}
                  </div>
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
                        source.filename === active;
                      return (
                        <button
                          key={source.filename}
                          aria-pressed={selected}
                          onClick={() => {
                            setSelection({
                              message: message.id,
                              filename: source.filename,
                            });
                            if (
                              window.matchMedia("(max-width: 1049px)").matches
                            )
                              setDrawer("sources");
                          }}
                        >
                          {selected && <Check />}
                          {source.filename} · {pages(source)}
                          {source.status}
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
          {busy && (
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
          onSubmit={(event) => {
            event.preventDefault();
            if (canSend) ask.mutate(draft);
          }}
        >
          <textarea
            ref={input}
            aria-label="Question"
            placeholder="Ask about your financial documents…"
            maxLength={4000}
            rows={2}
            value={busy ? "" : draft}
            disabled={busy}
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
                aria-controls="documents"
                aria-expanded={menu === "documents"}
                onClick={() =>
                  setMenu(menu === "documents" ? undefined : "documents")
                }
              >
                <Paperclip size={20} />
                {documents.isLoading
                  ? "Loading documents\u2026"
                  : documents.data?.length
                    ? documents.data.length +
                      (documents.data.length === 1
                        ? " document"
                        : " documents") +
                      (ready < documents.data.length
                        ? " (" + ready + " ready)"
                        : "")
                    : "Documents"}
                <ChevronDown size={16} />
              </button>
              {menu === "documents" && (
                <section id="documents" className="documents">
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
                      type="button"
                      disabled={uploadDisabled}
                      onClick={pickFile}
                    >
                      <Plus size={17} />
                      Upload PDF
                    </button>
                  </div>
                  <div className="scroll">
                    {unavailable && <p>Cannot connect to FinAI.</p>}
                    {indexing.isPending && !uploadingSample && (
                      <p role="status">
                        {typeof indexing.variables === "string"
                          ? "Retrying…"
                          : "Uploading…"}
                      </p>
                    )}
                    {!unavailable && !uploadingSample && indexing.error && (
                      <p role="alert">{indexing.error.message}</p>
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
                      <div className="document" key={doc.id}>
                        <PdfIcon />
                        <div>
                          <div className="truncate" title={doc.filename}>
                            {doc.filename}
                          </div>
                          {doc.status === "failed" ? (
                            <div role="alert">
                              {doc.failure_code === "OCR_REQUIRED" ? (
                                "Upload a PDF with selectable text."
                              ) : (
                                <>
                                  {doc.failure_message || "Indexing failed."}{" "}
                                  <button
                                    type="button"
                                    disabled={uploadDisabled}
                                    onClick={() => indexing.mutate(doc.id)}
                                  >
                                    Retry
                                  </button>
                                </>
                              )}
                            </div>
                          ) : (
                            <small>{progress[doc.status]}</small>
                          )}
                        </div>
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
              key={source.filename}
              ref={source.filename === active ? selectedCard : null}
              className="card"
              aria-pressed={source.filename === active}
              onClick={() =>
                setSelection({ message: current.id, filename: source.filename })
              }
            >
              <span>
                <PdfIcon />
                {source.filename}
                {source.status}
              </span>
              <strong>{pages(source)}</strong>
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}
