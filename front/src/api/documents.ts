import { list, post, remove, request } from "./client";
import type { DocumentView } from "./types";

function upload(file: File) {
  const body = new FormData();
  body.append("file", file);
  return request<DocumentView>("documents", { method: "POST", body });
}

async function uploadSample(url: string): Promise<DocumentView> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Could not load the sample PDF.");
  const file = new File([await response.blob()], "demo-receipt.pdf", {
    type: "application/pdf",
  });
  return upload(file);
}

export const documentsApi = {
  list: (signal: AbortSignal) => list<DocumentView>("documents", signal),
  upload,
  uploadSample,
  retry: (id: string) => post<DocumentView>(`documents/${id}/retry`),
  remove: (id: string) => remove(`documents/${id}`),
};
