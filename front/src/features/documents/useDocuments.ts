import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { documentsApi } from "../../api/documents";
import { DuplicateDocument } from "../../api/errors";
import { queryKeys } from "../../api/queryKeys";
import type { DocumentView, Message } from "../../api/types";
import receiptUrl from "../../../demo-receipt.pdf?url&no-inline";
import { countDocuments } from "./documentStatus";

type DocumentAction =
  | { type: "upload"; file: File }
  | { type: "sample" }
  | { type: "retry"; documentId: string };

async function indexDocument(action: DocumentAction) {
  switch (action.type) {
    case "sample":
      return documentsApi.uploadSample(receiptUrl);
    case "retry":
      return documentsApi.retry(action.documentId);
    case "upload":
      if (!/\.pdf$/i.test(action.file.name))
        throw new Error("Choose a searchable PDF file.");
      return documentsApi.upload(action.file);
  }
}

export function useDocuments(showDocuments: () => void) {
  const client = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const documentsPanel = useRef<HTMLElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const [duplicateId, setDuplicateId] = useState<string>();
  const [sampleId, setSampleId] = useState<string>();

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
  const { ready, pending, processing, failed } = countDocuments(docs);
  const duplicate = docs.find((doc) => doc.id === duplicateId);
  const sample = documents.data?.find((doc) => doc.id === sampleId);
  const indexing = useMutation({
    mutationFn: indexDocument,
    onMutate: () => {
      setDuplicateId(undefined);
      showDocuments();
      documentsPanel.current?.focus();
    },
    onError: (error, item) => {
      if (error instanceof DuplicateDocument) {
        if (item.type === "sample") setSampleId(error.id);
        setDuplicateId(error.id);
        showDocuments();
      }
    },
    onSuccess: async (result, item) => {
      if (item.type === "sample") setSampleId(result.id);
      await client.cancelQueries({ queryKey: queryKeys.documents });
      client.setQueryData<DocumentView[]>(queryKeys.documents, (docs = []) => [
        result,
        ...docs.filter((doc) => doc.id !== result.id),
      ]);
      scroll.current?.scrollTo(0, 0);
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: queryKeys.documents });
    },
  });

  const deleteDocument = useMutation({
    mutationFn: documentsApi.remove,
    onSuccess: (_, id) => {
      if (id === sampleId) setSampleId(undefined);
      if (id === duplicateId) setDuplicateId(undefined);
      documentsPanel.current?.focus();

      // Keep cached citations accurate even before an inactive chat is reopened.
      client.setQueriesData<Message[]>({ queryKey: queryKeys.messages.all }, (history) =>
        history?.map((message) => {
          if (!message.sources.some((source) => source.document_id === id)) return message;
          return {
            ...message,
            sources: message.sources.map((source) =>
              source.document_id === id ? { ...source, is_deleted: true } : source,
            ),
          };
        }),
      );
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.documents }),
        client.invalidateQueries({ queryKey: queryKeys.messages.all }),
      ]),
  });

  const transfer = indexing.isPending
    ? indexing.variables.type === "retry"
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

  return {
    documents, indexing, deleteDocument, ready, feedback, sample, uploadError,
    duplicate, duplicateId, setDuplicateId, file, documentsPanel, scroll,
    busy: indexing.isPending || deleteDocument.isPending,
    pickFile: () => file.current?.click(),
    upload: (file: File) => indexing.mutate({ type: "upload", file }),
    uploadSample: () => indexing.mutate({ type: "sample" }),
    retry: (documentId: string) => indexing.mutate({ type: "retry", documentId }),
  };
}

export type Documents = ReturnType<typeof useDocuments>;
