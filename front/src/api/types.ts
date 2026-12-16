export interface Chat {
  id: string;
  title: string;
}
export interface DocumentView {
  id: string;
  filename: string;
  status: "pending" | "processing" | "ready" | "failed" | "deleting";
  failure_message: string | null;
  failure_code: string | null;
}
export interface Source {
  document_id: string;
  filename: string;
  pages: number[];
  is_deleted: boolean;
}
export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: Source[];
}
