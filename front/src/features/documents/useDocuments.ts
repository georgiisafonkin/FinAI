import { useEffect } from "react";
import { DuplicateDocument } from "../../api/errors";
import { useDocumentRequests } from "./useDocumentRequests";
import { describeUploadError } from "./documentErrors";
import { useDocumentLinks } from "./useDocumentLinks";

export function useDocuments(
  chatId: string | undefined,
  onDeleteSettled: (id: string, error: Error | null) => Promise<void>,
) {
  const links = useDocumentLinks(chatId);
  const { documents, indexing, deleteDocument, sampleId } = useDocumentRequests(
    links, onDeleteSettled,
  );
  const items = documents.data?.filter((doc) => links.ids.has(doc.id));
  const docs = items ?? [];
  const sample = docs.find((doc) => doc.id === sampleId);

  useEffect(() => {
    indexing.reset();
    deleteDocument.reset();
  }, [chatId, indexing.reset, deleteDocument.reset]);

  const duplicateId = indexing.error instanceof DuplicateDocument
    ? indexing.error.id
    : undefined;
  return {
    adoptDraft: links.adoptDraft,
    forgetChat: links.forgetChat,
    documents,
    indexing,
    deleteDocument,
    sample,
    busy: indexing.isPending || deleteDocument.isPending,
    panel: {
      items,
      showSample: !sample,
      uploadSample: () => indexing.mutate({ type: "sample" }),
      duplicateId,
      status: {
        duplicateFound: !!duplicateId && docs.some((doc) => doc.id === duplicateId),
        loading: documents.isLoading,
        refreshing: documents.isFetching,
        transfer: indexing.isPending ? indexing.variables.type : undefined,
        error: documents.error,
        uploadError: describeUploadError(indexing.error),
        deleteError: deleteDocument.error,
      },
      indexed: indexing.isSuccess,
      refresh: () => documents.refetch(),
      upload: (file: File) => indexing.mutate({ type: "upload", file }),
      retry: (documentId: string) => indexing.mutate({ type: "retry", documentId }),
      remove: deleteDocument.mutate,
    },
  };
}
