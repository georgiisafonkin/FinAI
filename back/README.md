# FinAI backend

One Python 3.12 FastAPI process serves the REST API and runs PDF indexing. PostgreSQL stores the index, document metadata and conversations. MinIO stores original PDFs. There is one shared workspace with no login, tenant selector or per-user access controls. Keep this stack on a trusted local machine and use synthetic PDFs only.

**Data handling.** The embedding service receives extracted chunks, filenames and search questions. Follow-up resolution may send recent conversation excerpts to Google. Generation receives the question, resolved query and selected passages. Deleting a document leaves earlier answers and their source snapshots in PostgreSQL. A document deletion cannot retract data already sent to a provider.

## Configuration

Run all commands in this guide from `back/`. Copy `.env.example` to the ignored `.env` once and fill in the blank values. Environment variables override file settings.

| Settings | Purpose |
| --- | --- |
| `POSTGRES_PASSWORD`, `POSTGRES_USER`, `POSTGRES_DB` | Use a new local password. The role and database default to `finai`. The initial migration needs permission to enable `vector`. |
| `POSTGRES_HOST`, `POSTGRES_PORT` | Native defaults are `127.0.0.1` and `5432`. |
| `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY` | Set a dedicated access key of at least three characters and a secret of at least eight. Compose uses this pair to initialize its local MinIO root account. |
| `MINIO_ENDPOINT`, `MINIO_SECURE`, `MINIO_BUCKET` | Default to `127.0.0.1:9000`, false and `finai-pdfs`. Use a host and port without a scheme. The app creates a missing bucket and requires an unversioned bucket with no bucket policy. |
| `LLM_API_KEY`, `EMBEDDING_API_KEY` | Supply credentials authorized for the respective models. The same key can be configured twice if it has both permissions. Keys stay on the server. |
| `LLM_PROVIDER`, `LLM_MODEL`, `LLM_MAX_TOKENS` | Use `google_genai`, [gemini-3.5-flash-lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) and 2,000 output tokens by default. `LLM_TEMPERATURE` is optional and applies when the model supports sampling controls. |
| `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`, `EMBEDDING_DIMENSION`, `EMBEDDING_BATCH_SIZE` | Defaults are `google_genai`, [gemini-embedding-2](https://ai.google.dev/gemini-api/docs/embeddings), 768 and 8. See [index compatibility](#index-compatibility) before changes. |
| `LLM_TIMEOUT_SECONDS`, `EMBEDDING_TIMEOUT_SECONDS`, `LLM_RETRIES`, `EMBEDDING_RETRIES` | Defaults are 60 and 30 seconds per attempt, with two retries for transient failures. Each adapter limits calls to two in flight and bounds the overall wait. |
| `LLM_BASE_URL`, `EMBEDDING_BASE_URL` | Optional trusted Google-compatible API endpoints. Overrides receive the corresponding key and data. |
| `DOCUMENT_MAX_SIZE_MB`, `INDEXING_CONCURRENCY` | Default to 20 MiB per upload and one active index job. |
| `CHUNK_SIZE`, `CHUNK_OVERLAP` | Default to 1,000 and 200 characters. Keep overlap smaller than chunk size. |
| `RETRIEVAL_TOP_K`, `RETRIEVAL_MIN_SCORE` | Default to five results and a minimum cosine similarity of 0.5. Tune with known questions in both languages. |
| `CHAT_HISTORY_LIMIT`, `RAG_MAX_CONTEXT_TOKENS` | Up to ten recent messages for follow-ups and an 8,000-token evidence budget. Serialized UTF-8 byte length gives a conservative estimate that can select fewer passages. |
| `ALLOWED_ORIGINS`, `LOG_LEVEL` | Use a JSON array of frontend origins, initially `["http://localhost:3000"]`. Application logging defaults to `INFO`. Keep external tracing disabled. |

Only the Google adapters are implemented. Startup validates settings and storage. Verify model access with a synthetic upload and question, since health checks do not call Gemini.

## Docker Compose

Install Docker Engine with Compose v2. The three services use named volumes for PostgreSQL and MinIO, and publish ports on loopback. The backend build context is `back/`. Compose overrides the internal addresses to `postgres:5432` and `minio:9000`, waits for both health checks, runs Alembic and starts one Uvicorn worker. The MinIO image uses a [digest-pinned mirror of the community release](https://hub.docker.com/r/dappros/minio) because the original Docker Hub tag is unavailable. Keep this legacy image confined to local test use.

```bash
docker compose --env-file .env -f deploy/docker/docker-compose.yml config --quiet
docker compose --env-file .env -f deploy/docker/docker-compose.yml up --build
```

Use `docker compose --env-file .env -f deploy/docker/docker-compose.yml down` to stop the stack while retaining data. Changing initialization credentials in the file does not rotate credentials in an existing database. Resolve migration or connection errors against the existing volumes. Back up both stores together.

## Run with uv

Install Python 3.12, uv, PostgreSQL 17 with pgvector 0.8.1 and MinIO. Create the configured database and role, and start both stores. Alternatively, run just the two Compose dependencies with `docker compose --env-file .env -f deploy/docker/docker-compose.yml up -d postgres minio`. Keep the host addresses in `.env` for native execution.

```bash
uv sync --frozen
uv run alembic upgrade head
uv run uvicorn src.main:app --host 127.0.0.1 --port 8000 --workers 1 --no-access-log
```

Alembic only reads the database settings. Revision `0001` enables pgvector, creates the tables and seeds the default workspace. Reapplying the head preserves data. Use `uv run alembic current` and `uv run alembic check` to inspect the deployment. Review migrations before applying them, especially column dimensions and cascades.

## Try the API

The following shell examples use curl and jq. Prepare a small, searchable synthetic `report.pdf` with a known revenue figure and currency on page two. Include two reporting years to exercise follow-ups.

```bash
api=http://127.0.0.1:8000/api/v1
curl -fsS "$api/health"
document_id=$(curl -fsS -F 'file=@report.pdf;type=application/pdf' "$api/documents" | jq -r .id)
curl -fsS "$api/documents?limit=20&offset=0" | jq --arg id "$document_id" '.items[] | select(.id == $id)'
```

A 202 confirms the object and pending row are stored. Repeat the list request until the status becomes `ready` or `failed`. Page through older entries using `offset`. Only ready documents participate in search. A failed upload retains its original file and hash. Inspect `failure_code` and `failure_message`. After fixing a transient failure, retry with `curl -fsS -X POST "$api/documents/$document_id/retry"`. An image-only PDF produces `OCR_REQUIRED`. Replace it with a searchable PDF. This version has no OCR service.

```bash
chat_id=$(curl -fsS -H 'Content-Type: application/json' -d '{"title":"Annual results"}' "$api/chats" | jq -r .id)
curl -fsS "$api/chats?limit=20&offset=0"
curl -fsS -H 'Content-Type: application/json' -d '{"content":"What was revenue in 2025?"}' "$api/chats/$chat_id/messages"
curl -fsS -H 'Content-Type: application/json' -d '{"content":"What about the previous year?"}' "$api/chats/$chat_id/messages"
curl -fsS "$api/chats/$chat_id/messages?limit=20&offset=0"
```

Each successful question returns a complete assistant message with HTTP 201. Both sides of the turn are saved together. Render the plain `content` followed by the `sources` list. Each source has the original `document_id`, filename, sorted unique one-based pages and `is_deleted`. User messages and insufficient-evidence replies have empty sources. A new chat has its own history and sees the same ready PDFs.

Lists return `items`, `total`, `limit` and `offset`. Limit defaults to 20 and accepts 1–100. Offset defaults to zero. Documents sort newest first, chats by latest activity first and messages by ascending position within the conversation.

### Deletion

These examples permanently delete test data. Choose either individual deletion or a batch for the same document. Use a second uploaded document ID in place of the example UUID for a two-document batch.

```bash
curl -i -X DELETE "$api/documents/$document_id"
curl -sS -H 'Content-Type: application/json' \
  -d "{\"document_ids\":[\"$document_id\",\"cb347201-e9d1-4de2-849e-3c32e4836f61\"]}" "$api/documents/bulk-delete"
curl -i -X DELETE "$api/chats/$chat_id"
```

Single deletion returns an empty 204 after storage and database cleanup. A batch returns 200 with a per-ID `deleted` or `failed` outcome in input order. Document removal deletes vectors and sets the historical source's live reference to null. A re-upload gets a fresh ID. Deleting a chat removes its messages and sources while leaving other chats and documents intact.

### Errors

Request failures use a common JSON envelope. A duplicate PDF, even under another filename, returns HTTP 409.

```json
{
  "error": {
    "code": "DOCUMENT_ALREADY_EXISTS",
    "message": "This file already exists in the workspace.",
    "details": {"document_id": "cb347201-e9d1-4de2-849e-3c32e4836f61"}
  }
}
```

| Status | Client action |
| --- | --- |
| 404 | Refresh the document or chat list. |
| 409 | Reuse the original ID, retry only failed jobs, or repeat a question if its evidence changed during generation. |
| 413, 415 | Check the file byte limit, PDF signature, extension and MIME type. |
| 422 | Check the multipart field count, UUIDs, nonblank inputs and pagination. Validation details contain field paths and rule identifiers. |
| 502 | A model call or structured response failed. The question and answer were not saved. |
| 500, 503 | Check the service and storage. If deletion stopped in `deleting`, repeat the same delete. |

## Processing and recovery

- The documents app hashes the single `file` field as it spools in bounded blocks. A durable upload intent tracks the independent MinIO write until the database commits the document. The database enforces workspace-wide hash uniqueness. Failed writes and losing races trigger cleanup.
- FastAPI background tasks receive IDs. Indexing conditionally claims `pending` work, downloads a bounded temporary copy, checks the hash, extracts text with pdfplumber and splits pages with LangChain. A single text pass retains tables and nearby notes. Complex layouts can still lose column associations. Inspect cited pages when evaluating results.
- Each batch uses distinct Gemini content items. Partial chunks stay invisible until publication. Deletion marks the record `deleting` first, so a delayed batch cannot publish it. Startup retries cleanup and requeues interrupted jobs, replacing partial chunks. In-process tasks have no durable scheduler. Restart the single process after interruption. Multiple workers or replicas would race recovery.
- The chat service serializes turns per chat. LangGraph resolves likely follow-ups, embeds the query, searches eligible workspace chunks by exact cosine distance, selects evidence, generates structured text and validates citations. Only recent history is used to resolve references. The model receives current evidence for facts. No ready corpus means no provider call. No qualifying evidence skips final generation.
- The server checks IDs, numeric figures and common units against cited passages. These checks and the similarity threshold cannot prove semantic correctness. The assistant can abstain conservatively and cannot compute exhaustive totals across receipts.
- The target is light load on 2 cores, 2 GB RAM and 64 GB disk. Keep one active index job. Allow space beyond the expected 5 GB of PDFs for temporary copies, extracted text, database indexes, write-ahead logs, container images and backups. A 768-dimensional float vector alone costs about 3 KiB per chunk. Exact scans grow with the chunk count. Monitor actual disk and memory use before increasing concurrency.

## Index compatibility

Changing only the generation model preserves the index. Startup rejects a mismatched embedding space or vector length. The query also filters provider, model and dimension before ranking. Changing the embedding model requires a complete re-embedding even at the same length.

For a planned rebuild, stop writes and back up both stores. Keep the original synthetic PDFs outside the application. With the old settings, remove affected documents through the API, preserving deleted-source history. Stop the backend, update the embedding adapter and model settings, and check the required input format. If the dimension changes, also change `VECTOR_SIZE` and add a new reviewed Alembic migration for the vector column. Leave prior revisions intact. Apply migrations, restart, re-upload the PDFs and check known page citations in both languages. Re-upload creates new identities. Preserving existing identities during a model change requires a separate offline migration.

## OpenAPI and verification

Use [Swagger UI](http://127.0.0.1:8000/docs), [ReDoc](http://127.0.0.1:8000/redoc) or the [served schema](http://127.0.0.1:8000/openapi.json). The frontend consumes [openapi.json](openapi.json). Regenerate it through the application factory after schema changes. Export needs installed packages only and runs without credentials or services.

```bash
uv sync --frozen
uv run ruff format --check src migrations
uv run ruff check src migrations
uv run mypy src
uv run python -m src.export_openapi
```

Pytest and pytest-asyncio are configured for a future phase. Use the [manual acceptance checklist](../PROJECT_PROMPT.md#manual-acceptance-checklist) for this delivery. Test the two languages against known pages, empty and unrelated questions, invalid uploads, retry, interruption, deletion during indexing and re-upload. Check historical citations after each deletion and compare the parsed served schema with the export.
