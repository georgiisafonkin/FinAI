import { DuplicateDocument, RequestError } from "../../api/errors";

export function describeUploadError(error: Error | null) {
  if (!error || error instanceof DuplicateDocument) return null;
  const code = error instanceof RequestError ? error.code : null;
  return { code, message: error.message };
}

export function failureAdvice(code: string | null) {
  switch (code) {
    case "OCR_REQUIRED":
      return "Upload a copy with selectable text.";
    case "PDF_EXTRACTION_FAILED":
      return "Upload an unlocked, readable copy.";
    case "PROVIDER_ERROR":
      return "The indexing service failed. Try again later.";
    default:
      return "Retry indexing to make it searchable.";
  }
}
