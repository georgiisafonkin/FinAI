import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { documentsApi } from "../../api/documents";
import { DuplicateDocument } from "../../api/errors";
import { queryKeys } from "../../api/queryKeys";
import type { DocumentView } from "../../api/types";
import receiptUrl from "../../assets/demo-receipt.pdf?url&no-inline";
import { describeUploadError } from "./documentErrors";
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
  open: boolean,
  showDocuments: () => void,
  onDeleteSettled: (id: string, error: Error | null) => Promise<void>,
) {
  const client = useQueryClient();
  const [duplicateId, setDuplicateId] = useState<string>();
  const [sampleId, setSampleId] = useState<string>();

  useEffect(() => {
    if (!open) setDuplicateId(undefined);
  }, [open]);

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
  const counts = countDocuments(docs);
  const sample = documents.data?.find((doc) => doc.id === sampleId);
  const indexing = useMutation({
    mutationFn: indexDocument,
    onMutate: () => {
      setDuplicateId(undefined);
      showDocuments();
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
    },
    onSettled: (_, error, id) =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.documents }),
        onDeleteSettled(id, error),
      ]),
  });

  const transfer = indexing.isPending
    ? indexing.variables.type === "retry"
      ? "Retrying indexing…"
      : "Uploading PDF…"
    : "";
  return {
    documents,
    indexing,
    deleteDocument,
    ready: counts.ready,
    feedback: documentFeedback(counts, transfer, documents.isLoading, documents.error),
    sample,
    uploadSample: () => indexing.mutate({ type: "sample" }),
    busy: indexing.isPending || deleteDocument.isPending,
    menu: {
      items: documents.data,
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
