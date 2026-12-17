import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { RequestError, Unavailable } from "../api/errors";

const russian = {
  "Document chat": "Чат по документам",
  "Dismiss panel": "Закрыть панель",
  "Open workspace": "Открыть рабочую область",
  "Close workspace": "Закрыть рабочую область",
  "Workspace": "Рабочая область",
  "New chat": "Новый чат",
  "Recent chats": "Недавние чаты",
  "Loading chats…": "Загрузка чатов…",
  "Retry": "Повторить",
  "No chats yet.": "Чатов пока нет.",
  "Delete chat ": "Удалить чат ",
  "Delete chat “{name}” and all its messages?": "Удалить чат «{name}» и все его сообщения?",
  "Create chat": "Создать чат",
  "Chat title": "Название чата",
  "Save": "Сохранить",
  "Cancel": "Отмена",
  "Enter a nonblank title of up to 200 characters without null characters.": "Введите непустое название до 200 символов без нулевых символов.",
  "Settings": "Настройки",
  "Theme": "Тема",
  "Language": "Язык",
  "System": "Системная",
  "Dark": "Тёмная",
  "Light": "Светлая",
  "Documents": "Документы",
  "Refresh documents": "Обновить документы",
  "Upload PDF": "Загрузить PDF",
  "Try a sample document": "Попробовать пример PDF",
  "Retrying indexing…": "Повторная индексация…",
  "Uploading PDF…": "Загрузка PDF…",
  "Cannot connect to FinAI.": "Не удалось подключиться к FinAI.",
  "Finding existing PDF…": "Поиск загруженного PDF…",
  "PDF already uploaded. Refresh Documents to check its status.": "PDF уже загружен. Обновите список документов, чтобы проверить статус.",
  "Loading documents…": "Загрузка документов…",
  "No documents yet. Upload a searchable PDF to get started.": "Документов пока нет. Загрузите PDF с текстовым слоем.",
  "Already uploaded": "Уже загружен",
  "Uploaded · ": "Загружен · ",
  "Queued for indexing": "В очереди",
  "Indexing…": "Индексация…",
  "Ready for questions": "Готов к вопросам",
  "Deleting…": "Удаление…",
  "Indexing failed": "Ошибка индексации",
  "PDF saved.": "PDF сохранён.",
  "Retry indexing": "Повторить индексацию",
  "Delete document ": "Удалить документ ",
  "Delete “{name}” from all chats in this workspace? Earlier citations will be marked as deleted.": "Удалить «{name}» из всех чатов этой рабочей области? В прежних ссылках документ будет отмечен как удалённый.",
  "Show details": "Подробнее",
  "Upload a copy with selectable text.": "Загрузите копию с выделяемым текстом.",
  "Upload an unlocked, readable copy.": "Загрузите читаемую копию без пароля.",
  "The indexing service failed. Try again later.": "Сервис индексации недоступен. Повторите попытку позже.",
  "Retry indexing to make it searchable.": "Повторите индексацию, чтобы документ стал доступен для поиска.",
  "Question": "Вопрос",
  "Ask about your financial documents…": "Спросите о финансовых документах…",
  "Send question": "Отправить вопрос",
  "Copy answer": "Скопировать ответ",
  "Copied": "Скопировано",
  "Copy failed": "Не удалось скопировать",
  "Loading messages…": "Загрузка сообщений…",
  "Searching documents…": "Поиск по документам…",
  "Analyze your financial documents": "Анализируйте финансовые документы",
  "Ask questions about receipts, invoices, statements, and reports.": "Задавайте вопросы по чекам, счетам, выпискам и отчётам.",
  "What is the total amount on this receipt?": "Какова итоговая сумма в этом чеке?",
  "No sources cited": "Источники не указаны",
  "Sources": "Источники",
  "Close sources": "Закрыть источники",
  "No sources cited for this answer.": "Для этого ответа источники не указаны.",
  "Loading sources…": "Загрузка источников…",
  "Cited documents and page numbers will appear here after your first answer.": "После первого ответа здесь появятся ссылки на документы и номера страниц.",
  " (deleted)": " (удалён)",
  "Page ": "Стр. ",
  "Pages ": "Стр. ",
  "Cannot connect to FinAI. Check your connection and try again.": "Не удалось подключиться к FinAI. Проверьте соединение и повторите попытку.",
  "Retrying…": "Повторная попытка…",
  "Request failed. Please try again.": "Не удалось выполнить запрос. Повторите попытку.",
  "Choose a valid PDF and try again.": "Выберите корректный PDF и повторите попытку.",
  "Choose a searchable PDF file.": "Выберите PDF с текстовым слоем.",
  "Could not load the sample PDF.": "Не удалось загрузить пример PDF.",
};

type Language = "en" | "ru";
export type Label = keyof typeof russian;
export type Translate = (label: Label, name?: string) => string;

const errors: Record<string, string> = {
  CHAT_NOT_FOUND: "Чат не найден.",
  DOCUMENT_NOT_FOUND: "Документ не найден.",
  DOCUMENT_CHANGED: "Документ изменился. Задайте вопрос ещё раз.",
  DOCUMENT_ALREADY_EXISTS: "Этот PDF уже загружен.",
  FILE_TOO_LARGE: "Размер PDF превышает допустимый предел.",
  INVALID_UPLOAD: "Загрузите один непустой PDF.",
  NOT_FAILED: "Повторная индексация доступна только после ошибки.",
  VALIDATION_ERROR: "Проверьте введённые данные.",
  PROVIDER_ERROR: "Ошибка сервиса модели. Повторите попытку позже.",
  STORAGE_ERROR: "Ошибка файлового хранилища. Повторите попытку позже.",
  DATABASE_ERROR: "Ошибка базы данных. Повторите попытку позже.",
  OCR_REQUIRED: "Текст не найден. Требуется PDF с текстовым слоем.",
  PDF_EXTRACTION_FAILED: "Не удалось прочитать PDF. Проверьте файл на повреждения и защиту паролем.",
  INDEXING_FAILED: "Ошибка индексации. Повторите попытку.",
};

const LanguageContext = createContext<{
  language: Language;
  choose: (language: Language) => void;
} | null>(null);

function preference(): Language {
  try {
    if (localStorage.getItem("finai.language") === "ru") return "ru";
  } catch {
    // Storage may be unavailable in private browsing.
  }
  return "en";
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, choose] = useState(preference);
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.title = "FinAI · " + (language === "ru" ? russian["Document chat"] : "Document chat");
    try {
      localStorage.setItem("finai.language", language);
    } catch {
      // Keep the selection for this session.
    }
  }, [language]);
  return (
    <LanguageContext.Provider value={{ language, choose }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("LanguageProvider is missing");
  const { language } = context;
  const t: Translate = (label, name) => {
    const text = language === "ru" ? russian[label] : label;
    return name === undefined ? text : text.replace("{name}", () => name);
  };

  function describe(message: string, code?: string | null) {
    if (code === "UNSUPPORTED_FILE") return t("Choose a valid PDF and try again.");
    if (language === "en") return message || t("Request failed. Please try again.");
    if (code) {
      return Object.hasOwn(errors, code) ? errors[code] : t("Request failed. Please try again.");
    }
    if (Object.hasOwn(russian, message)) return t(message as Label);
    return t("Request failed. Please try again.");
  }

  function errorText(error: Error) {
    if (error instanceof Unavailable) return t("Cannot connect to FinAI.");
    return describe(error.message, error instanceof RequestError ? error.code : null);
  }

  return { ...context, t, describe, errorText };
}
