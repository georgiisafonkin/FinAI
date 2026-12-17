# FinAI frontend

This React and TypeScript client uses the [FinAI API](../back/openapi.json). Start the [backend](../back/README.md) on `127.0.0.1:8000` and run the following from `front/` with Node.js 22.12+ and npm.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Vite proxies `/api` to the local backend during development and preview. Run `npm run build` for type checking and a production bundle in `dist/`. A production host must forward `/api/v1` to the backend on the same origin.

## Try the receipt

1. In **Documents** above **Recent chats**, choose **Try a sample document** to upload [demo-receipt.pdf](src/assets/demo-receipt.pdf) through the same API as **Upload PDF**. If the receipt already exists, FinAI reuses the document ID returned by the server. Use synthetic data in this shared workspace. The server sends document text and questions to external providers.
2. An accepted upload is stored immediately. The sidebar shows upload and indexing progress. You can send a message at any time. Without a ready PDF, the assistant replies that it lacks supporting information. Other PDFs can continue indexing. If indexing fails, review the affected row or expand **Show details** and choose **Retry indexing** after resolving the cause. The list refreshes every 2.5 seconds during indexing. Use the refresh icon next to **Documents** for a manual update.
3. Select **What is the total amount on this receipt?** to submit the question. For a custom question, press Enter to send or Shift+Enter for a new line.
4. **Sources** shows the latest answer’s citations by filename and page. Click a citation to focus its entry. On narrow screens, open the drawer with **Sources** and close it with Escape or the close button.
5. Choose **New chat** to edit the selected default title in the header. Press Enter or **Save** to create the chat with a nonblank title of up to 200 characters, even with no ready PDFs. Escape or **Cancel** discards the draft. The API only accepts titles at creation. Sending a question without selecting a chat still creates one using the first 80 characters of the question. Reopen conversations under **Recent chats**.
6. Use the trash icon beside a chat or document and confirm deletion. Deleting a chat removes its history. Deleting a document affects the shared workspace and marks its earlier citations as deleted.

## Chat document lists

The scrollable Documents section shows PDFs linked to the selected chat in this browser. New named chats start empty. Uploads made before selecting a chat stay in a local draft until the first question creates a chat. Reopen a chat after reloading to see its list. Upload an existing PDF again to link it to another chat or restore an older, unlinked document.

For these links, only chat and document IDs are saved in local storage. Clearing site data removes these links. Search and deletion still apply to the entire workspace, so an answer can cite a PDF outside the current list.

## Preferences and connection

Open **Settings** at the bottom of the sidebar to choose **System**, **Light**, or **Dark**. System follows your device by default. Choose **English (EN)** or **Русский (RU)** under **Language**. English is the default. The browser saves both preferences locally.

The sample requires a running backend. If FinAI cannot connect, restore the service and select **Retry** to refresh the workspace. Retry does not resubmit uploads or questions.

## API limits

- Use **Upload PDF** in the sidebar or mobile workspace drawer to upload one searchable PDF at a time. The server defaults to 20 MiB and rejects duplicate uploads. FinAI highlights the existing file even if you upload it under another name. Image-only scans require OCR, which the backend does not provide.
- All ready documents are searchable across chats. The API has no per-question document selector.
- Answers are plain text. Citations include filenames, page numbers and deletion status. The API exposes neither excerpts nor PDF downloads. Answers can have no citations when evidence is insufficient.

## Code layout

- `src/main.tsx` loads global styles and mounts React. `src/App.tsx` provides the shared React Query client.
- `src/app/` connects the workspace panels, manages keyboard navigation and coordinates connection recovery.
- `src/api/` contains the HTTP client, endpoint methods, response types and query keys. Pass the query signal through to list requests so switching chats can cancel pending reads.
- `src/features/` groups chat management, documents, messages, sources and settings. Each feature owns its UI and related data operations. The sidebar manages uploads and the welcome screen suggests a question when the sample is ready.
- `src/shared/ui/` contains reusable presentation components. Shared styles live alongside these components.
- [style.css](src/style.css) imports shared, layout and feature styles in cascade order. Responsive layout overrides load last.

The [design reference](docs/design-concept.png) is kept separately from bundled assets.
