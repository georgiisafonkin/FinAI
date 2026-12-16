import { useEffect, useRef, useState } from "react";

const storageKey = "finai.documentLinks.v1";
type Links = Record<string, string[]>;

function readLinks(): Links {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    return Object.fromEntries(
      Object.entries(value).filter((entry): entry is [string, string[]] =>
        Array.isArray(entry[1]) && entry[1].every((id) => typeof id === "string"),
      ),
    );
  } catch {
    return {};
  }
}

export function useDocumentLinks(chatId?: string) {
  const [links, setLinks] = useState(readLinks);
  // An upload may finish after the first question has created its chat.
  const draft = useRef({ id: "draft" });
  const target = chatId ? { id: chatId } : draft.current;

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(links));
    } catch {
      // Keep the in-memory list usable when browser storage is unavailable.
    }
  }, [links]);

  function attach(id: string) {
    const key = target.id;
    setLinks((prev) => {
      const ids = prev[key] ?? [];
      return ids.includes(id) ? prev : { ...prev, [key]: [...ids, id] };
    });
  }

  function adoptDraft(id: string) {
    draft.current.id = id;
    draft.current = { id: "draft" };
    setLinks(({ draft, ...rest }) => draft ? { ...rest, [id]: draft } : rest);
  }

  function forgetChat(id: string) {
    setLinks(({ [id]: removed, ...rest }) => rest);
  }

  function forgetDocument(id: string) {
    setLinks((prev) => Object.fromEntries(
      Object.entries(prev).map(([key, ids]) => [key, ids.filter((item) => item !== id)]),
    ));
  }

  return { ids: new Set(links[target.id]), attach, adoptDraft, forgetChat, forgetDocument };
}
