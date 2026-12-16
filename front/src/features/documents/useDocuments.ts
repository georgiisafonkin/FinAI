import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { documentsApi } from "../../api/documents";
import { DuplicateDocument } from "../../api/errors";
import { queryKeys } from "../../api/queryKeys";
import type { DocumentView } from "../../api/types";
import receiptUrl from "../../assets/demo-receipt.pdf?url&no-inline";
import { describeUploadError } from "./documentErrors";
import { useDocumentLinks } from "./useDocumentLinks";
import { countDocuments, documentFeedback } from "./documentStatus";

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

export function useDocuments(
  chatId: string | undefined,
  open: boolean,
  showDocuments: () => void,
  onDeleteSettled: (id: string, error: Error | null) => Promise<void>,
) {
  const links = useDocumentLinks(chatId);
  const client = useQueryClient();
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
  const items = documents.data?.filter((doc) => links.ids.has(doc.id));
  const docs = items ?? [];
  const counts = countDocuments(docs);
  const sample = docs.find((doc) => doc.id === sampleId);
  const indexing = useMutation({
    mutationFn: indexDocument,
    onMutate: () => {
      showDocuments();
      return links.attach;
    },
    onError: (error, item, attach) => {
      if (error instanceof DuplicateDocument) {
        attach?.(error.id);
        if (item.type === "sample") setSampleId(error.id);
      }
    },
    onSuccess: async (result, item, attach) => {
      attach?.(result.id);
      if (item.type === "sample") setSampleId(result.id);
      await client.cancelQueries({ queryKey: queryKeys.documents });
      client.setQueryData<DocumentView[]>(queryKeys.documents, (docs = []) => [
        result,
        ...docs.filter((doc) => doc.id !== result.id),
      ]);
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: queryKeys.documents });
    },
  });

  const deleteDocument = useMutation({
    mutationFn: documentsApi.remove,
    onSuccess: (_, id) => {
      links.forgetDocument(id);
      if (id === sampleId) setSampleId(undefined);
    },
    onSettled: (_, error, id) =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.documents }),
        onDeleteSettled(id, error),
      ]),
  });

  useEffect(() => {
    indexing.reset();
    deleteDocument.reset();
  }, [chatId, indexing.reset, deleteDocument.reset]);

  const duplicateId = indexing.error instanceof DuplicateDocument
    ? indexing.error.id
    : undefined;
  useEffect(() => {
    if (!open && duplicateId) indexing.reset();
  }, [open, duplicateId, indexing.reset]);

  const transfer = indexing.isPending
    ? indexing.variables.type === "retry"
      ? "Retrying indexing…"
      : "Uploading PDF…"
    : "";
  return {
    adoptDraft: links.adoptDraft,
    forgetChat: links.forgetChat,
    documents,
    indexing,
    deleteDocument,
    feedback: documentFeedback(counts, transfer, documents.isLoading, documents.error),
    sample,
    uploadSample: () => indexing.mutate({ type: "sample" }),
    busy: indexing.isPending || deleteDocument.isPending,
    menu: {
      items,
      indexingCount: counts.pending + counts.processing,
      duplicateId,
      status: {
        duplicateFound: !!duplicateId && docs.some((doc) => doc.id === duplicateId),
        loading: documents.isLoading,
        refreshing: documents.isFetching,
        transferring: indexing.isPending,
        error: documents.error,
        uploadError: describeUploadError(indexing.error),
        deleteError: deleteDocument.error,
      },
      indexed: indexing.isSuccess,
      deleted: deleteDocument.isSuccess,
      refresh: () => documents.refetch(),
      upload: (file: File) => indexing.mutate({ type: "upload", file }),
      retry: (documentId: string) => indexing.mutate({ type: "retry", documentId }),
      remove: deleteDocument.mutate,
    },
  };
}
