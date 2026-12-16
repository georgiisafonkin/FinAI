import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { documentsApi } from "../../api/documents";
import { DuplicateDocument } from "../../api/errors";
import { queryKeys } from "../../api/queryKeys";
import type { DocumentView } from "../../api/types";
import receiptUrl from "../../assets/demo-receipt.pdf?url&no-inline";
import type { useDocumentLinks } from "./useDocumentLinks";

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

export function useDocumentRequests(
  links: ReturnType<typeof useDocumentLinks>,
  showDocuments: () => void,
  onDeleteSettled: (id: string, error: Error | null) => Promise<void>,
) {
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

  return { documents, indexing, deleteDocument, sampleId };
}
