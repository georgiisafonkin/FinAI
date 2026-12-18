# FinAI backend

One Python 3.12 FastAPI process serves the REST API and runs PDF indexing. PostgreSQL stores the index, document metadata and conversations. MinIO stores original PDFs. There is one shared workspace with no login, tenant selector or per-user access controls. Keep this stack on a trusted local machine and use synthetic PDFs only.

**Data handling.** By default, GigaChat receives extracted passages and search queries for embedding, recent conversation excerpts for follow-ups, and the question, resolved query and selected passages for answers. If you select Google for either task, the corresponding inputs go to Google. The Google embedding adapter also sends filenames. Deleting a document leaves earlier answers and their source snapshots in PostgreSQL. A document deletion cannot retract data already sent to a provider.

## Configuration

Run all commands in this guide from `back/`. Copy `.env.example` to the ignored `.env` once and set `POSTGRES_PASSWORD`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY` and `LLM_API_KEY`. Environment variables override file settings.

| Settings | Purpose |
| --- | --- |
| `POSTGRES_PASSWORD`, `POSTGRES_USER`, `POSTGRES_DB` | Use a new local password. The role and database default to `finai`. The initial migration needs permission to enable `vector`. |
| `POSTGRES_HOST`, `POSTGRES_PORT` | Native defaults are `127.0.0.1` and `5432`. |
| `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY` | Set a dedicated access key of at least three characters and a secret of at least eight. Compose uses this pair to initialize its local MinIO root account. |
| `MINIO_ENDPOINT`, `MINIO_SECURE`, `MINIO_BUCKET` | Default to `127.0.0.1:9000`, false and `finai-pdfs`. Use a host and port without a scheme. The app creates a missing bucket and requires an unversioned bucket with no bucket policy. |
| `LLM_API_KEY`, `EMBEDDING_API_KEY` | With GigaChat for both tasks, leave `EMBEDDING_API_KEY` blank to reuse `LLM_API_KEY` or supply a separate GigaChat authorization key. Other provider combinations require both keys. Keys stay on the server. |
| `LLM_PROVIDER`, `LLM_MODEL`, `LLM_MAX_TOKENS` | Defaults are `gigachat`, `GigaChat-2-Max` and 2,000 output tokens. `LLM_TEMPERATURE` is optional. |
| `GIGACHAT_SCOPE`, `GIGACHAT_CA_FILE` | The default scope is `GIGACHAT_API_PERS`. Both GigaChat clients share the scope and optional PEM certificate. |
| `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`, `EMBEDDING_DIMENSION`, `EMBEDDING_BATCH_SIZE` | Defaults are `gigachat`, [EmbeddingsGigaR](https://developers.sber.ru/docs/ru/gigachat/models/embeddings-giga-r), 2,560 dimensions and eight passages per batch. See [index compatibility](#index-compatibility) before changes. |
| `LLM_TIMEOUT_SECONDS`, `EMBEDDING_TIMEOUT_SECONDS`, `LLM_RETRIES`, `EMBEDDING_RETRIES` | Defaults are 60 and 30 seconds per attempt, with two retries for transient failures. Generation and embedding share one GigaChat request slot to respect [personal access limits](https://developers.sber.ru/docs/ru/gigachat/limitations). Google adapters allow two concurrent calls each. |
| `LLM_BASE_URL`, `EMBEDDING_BASE_URL` | Optional overrides for the selected providers. GigaChat uses `https://api.giga.chat/v1`. Only use trusted endpoints because they receive authorization headers and data. |
| `DOCUMENT_MAX_SIZE_MB`, `INDEXING_CONCURRENCY` | Default to 20 MiB per upload and one active index job. |
| `CHUNK_SIZE`, `CHUNK_OVERLAP` | Default to 1,000 and 200 characters. Keep overlap smaller than chunk size. |
| `RETRIEVAL_TOP_K`, `RETRIEVAL_MIN_SCORE` | Default to five primary matches on the first pass and a minimum cosine similarity of 0.5 for vector retrieval. See [evidence selection](#evidence-selection) for neighboring chunks and the optional second pass. |
| `CHAT_HISTORY_LIMIT`, `RAG_MAX_CONTEXT_TOKENS` | Up to ten recent messages for follow-ups and an estimated 8,000 tokens of serialized evidence per generation. Leave room in the model context for the question, instructions, schema and answer. |
| `ALLOWED_ORIGINS`, `LOG_LEVEL` | Use a JSON array of frontend origins, initially `["http://localhost:3000"]`. Application logging defaults to `INFO`. Keep external tracing disabled. |

### GigaChat setup

1. Obtain an [authorization key from GigaChat Studio](https://developers.sber.ru/docs/ru/gigachat/individuals-quickstart). Set `LLM_PROVIDER=gigachat`, `LLM_MODEL=GigaChat-2-Max` and paste the Base64 authorization key into `LLM_API_KEY` without a `Basic` prefix. The SDK handles [OAuth token acquisition and renewal](https://developers.sber.ru/docs/ru/gigachat/api/reference/rest/gigachat-api). Clear any previous Google `LLM_BASE_URL` override.
2. Match the scope to your project. Use `GIGACHAT_API_PERS` for personal access, `GIGACHAT_API_B2B` for prepaid business access or `GIGACHAT_API_CORP` for postpaid business access. The selected model must support [structured JSON responses](https://developers.sber.ru/docs/ru/gigachat/guides/structured-output).
3. Set `EMBEDDING_PROVIDER=gigachat`, `EMBEDDING_MODEL=EmbeddingsGigaR` and `EMBEDDING_DIMENSION=2560`. Clear any previous Google `EMBEDDING_API_KEY` and `EMBEDDING_BASE_URL` overrides. Check that the selected key has access to embeddings. For existing Gemini indexes, follow the [upgrade steps](#index-compatibility) before restarting.
4. If the host or container lacks the [GigaChat root certificate](https://developers.sber.ru/docs/ru/gigachat/certificates), run the command below from `back/` and set `GIGACHAT_CA_FILE=certs/gigachat-ca.pem` in `.env`. Compose mounts the ignored certificate directory read-only. The client keeps TLS verification enabled and leaves the system trust store unchanged.

```bash
curl -fsSL https://gu-st.ru/content/lending/russian_trusted_root_ca_pem.crt -o certs/gigachat-ca.pem
```

Restart the backend after changes. Verify access with a synthetic upload and question. Health checks do not call the models.

Google remains optional. For Gemini generation use `LLM_PROVIDER=google_genai`, `LLM_MODEL=gemini-3.5-flash-lite` and a Google key in `LLM_API_KEY`. If you keep GigaChat embeddings, move the GigaChat key to `EMBEDDING_API_KEY`. For Gemini embeddings use `EMBEDDING_PROVIDER=google_genai`, `EMBEDDING_MODEL=gemini-embedding-2`, `EMBEDDING_DIMENSION=768` and a Google key in `EMBEDDING_API_KEY`. Clear provider-specific URL overrides when switching.

### Cloud.ru embeddings

To keep GigaChat generation and send document passages and search queries to [Cloud.ru Foundation Models](https://cloud.ru/docs/foundation-models/ug/topics/overview__available__models), set the following in `.env`. Supply a separate Cloud.ru key in `EMBEDDING_API_KEY` without the Bearer prefix. Leave `LLM_API_KEY` unchanged.

```dotenv
EMBEDDING_PROVIDER=cloudru
EMBEDDING_MODEL=ai-sage/Giga-Embeddings-instruct-480M
EMBEDDING_DIMENSION=1024
EMBEDDING_BASE_URL=https://foundation-models.api.cloud.ru/v1
```

Migration `0003` adds the Cloud.ru vector space. Follow the [index upgrade steps](#index-compatibility) for existing ready documents from other providers. Retry failed documents through the API. Before downgrading, rebuild all Cloud.ru vectors with a previous provider.

## Docker Compose

Install Docker Engine with Compose v2. The three services use named volumes for PostgreSQL and MinIO, and publish ports on loopback. The backend build context is `back/`. Compose overrides the internal addresses to `postgres:5432` and `minio:9000`, waits for both health checks, runs Alembic and starts one Uvicorn worker. The MinIO image uses a [digest-pinned mirror of the community release](https://hub.docker.com/r/dappros/minio) because the original Docker Hub tag is unavailable. Keep this legacy image confined to local test use.

```bash
docker compose --env-file .env -f deploy/docker/docker-compose.yml config --quiet
docker compose --env-file .env -f deploy/docker/docker-compose.yml up --build
```

The image includes the source code and prompts. After editing either, run `docker compose --env-file .env -f deploy/docker/docker-compose.yml up -d --build --no-deps backend` from `back/` with both stores running. For backend environment changes alone, replace `--build` with `--force-recreate`. Restarting a container keeps its existing image and environment.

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

Each successful question returns a complete assistant message with HTTP 201. Both sides of the turn are saved together. Render the plain `content` followed by the `sources` list. Each source has the original `document_id`, filename, sorted unique one-based pages and `is_deleted`. Partial answers include the verified claims and their sources, followed by a localized note about missing information in `content`. User messages and answers with no verified claims have empty sources. A new chat has its own history and sees the same ready PDFs.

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

## Application logs

The backend writes one JSON event per line to stdout. Uvicorn may also print plain startup and shutdown messages. Run these commands from `back/` to rebuild and follow the backend.

```bash
docker compose --env-file .env -f deploy/docker/docker-compose.yml up -d --build
docker compose --env-file .env -f deploy/docker/docker-compose.yml logs --no-log-prefix --tail 100 -f backend
```

`LOG_LEVEL=INFO` shows startup checks, HTTP responses, uploads, downloads, extraction, embedding batches, chunk writes, retries, recovery, deletion and chat turns. Set `LOG_LEVEL=DEBUG` in `.env` and run the Compose `up` command again for individual page counts, database transitions and similarity scores. `WARNING` and `ERROR` reduce the output. Native runs print events in the Uvicorn terminal.

### Diagnose a failed document

An HTTP 202 confirms that the job was queued. Use the document ID from the upload response or `GET /api/v1/documents` to follow processing. Replace the sample ID below. The filter uses `jq` and includes earlier events from the current container.

```bash
DOCUMENT_ID=cb347201-e9d1-4de2-849e-3c32e4836f61
docker compose --env-file .env -f deploy/docker/docker-compose.yml logs --no-log-prefix -f backend \
  | jq --unbuffered -Rc --arg id "$DOCUMENT_ID" 'fromjson? | select(.document_id == $id)'
```

To see all failures, including failed attempts to update a document's status, run the following command.

```bash
docker compose --env-file .env -f deploy/docker/docker-compose.yml logs --no-log-prefix -f backend \
  | jq --unbuffered -Rc 'fromjson? | select(.level == "ERROR")'
```

Each attempt has a new `job_id`. The `request_id` connects an upload or retry to its background job. Startup recovery runs without an HTTP request. Timestamps are UTC and `duration_ms` measures each operation separately. HTTP timing ends when the response is sent.

Look for the first failed stage in the job. `document.index.failed` confirms the failure was saved. `document.index.completed` confirms the document is ready. A retry uses the original PDF and keeps the document ID.

| Event | What to check |
| --- | --- |
| `storage.download.failed` | Check MinIO availability, object access and any reported size or checksum mismatch. |
| `pdf.extract.failed` | `OCR_REQUIRED` means no searchable text was found. For `PDF_EXTRACTION_FAILED`, check for damage or encryption. Upload a corrected PDF if necessary. |
| `embedding.batch.failed` | Inspect the batch number, page range, `reason` and `upstream_status` when present. Check credentials and scope for 401, model access for 403 and request limits for 429. |
| `chunks.write.failed` | Check PostgreSQL availability, migrations and embedding dimensions. Earlier batches remain invisible until indexing succeeds. |
| `document.index.interrupted` | Check the preceding claim or finalization error. Restore database availability and restart the single backend worker to recover unfinished work. |

Application logs omit filenames, raw request paths, query strings, credentials, PDF text, prompts, chat content, model responses and exception messages. Keep raw Uvicorn access logs and SDK tracing disabled.

## Evidence selection

Migration `0004` builds a PostgreSQL GIN index over the existing chunk text. It preserves embeddings, document IDs and conversations. Compose runs it during startup. Native installations use `uv run alembic upgrade head`. Allow time and disk space to build the index before serving requests.

1. With recent chat history, the model resolves implicit references to the company, segment, metric and period. The backend skips this step for an empty history and for questions that appear self-contained. A follow-up specifying only a quarter and year can inherit the subject and metric. It masks historical amounts while retaining years and common quarter labels. The answer model sees the question, resolved query and current evidence. History never supplies facts.
2. The backend embeds the resolved question once. It combines cosine similarity and Russian and English full-text ranks. Both searches require a ready document in the current workspace and the configured embedding space. Vector matches must meet the cosine threshold. A full-text match below it must cover the query terms and at least one requested year if specified. The wider pass removes generic request and period words from the required terms. A date alone cannot qualify. The backend favors matching years, keeps up to `RETRIEVAL_TOP_K` primary matches and checks the neighbors of the strongest three.
3. For profit, revenue, EBITDA and segment questions the backend runs targeted SQL searches within up to four matched reports. Each row pattern uses one lookup across those reports. Ranking favors the requested year and financial statements containing related rows. For segment tables it prioritizes matching business labels. The server checks up to two preceding chunks on the same page for dates and column years and budgets room for the associated headers. This uses the existing index.
4. Related rows and adjacent context may score below the threshold. They require a selected match from the same document. Selected passages share one token budget and appear in reading order within each document. The estimate includes words, digits, punctuation and JSON metadata. The server assigns short citation IDs such as `source_1` for each generation.
5. The model returns individual claims with their own passage IDs and categories of missing information. The server verifies each claim against its citations, discards rejected claims and builds the source list from accepted claims only. If some information is missing or rejected, it appends a notice in the language of the question. The HTTP message schema is unchanged.
6. If the search returns no matches or the model provides no claims, the graph tries one wider search using the same vector. It doubles the primary match limit, checks neighbors of the first six and requests generation only if new evidence fits. If citation or financial checks reject individual claims, the graph can ask for corrections while retaining verified claims and their sources. Each turn allows at most two answer generations. A provider failure during optional correction preserves an existing verified partial answer. Other provider failures propagate as errors.
7. For one named company and one year, the server can recover missing quarterly results or the latest cumulative amount for revenue, net income or operating profit. A request for trends can include both years of a comparison. Recovery requires a recognized Russian consolidated statement, matching issuer, explicit units and paired current and prior year columns. Each recovered period is checked for conflicting rows and validated alongside the original claims. The server never sums quarters. Interim results for an annual question carry a full-year warning. If nothing can be verified, the server returns a localized abstention with empty sources.

The numeric check compares signed decimal values without rounding or converting units. It recognizes decimal commas and points, grouped thousands, accounting parentheses, Unicode minus signs and explicit loss wording in Russian and English. For example, `(5,30)`, `−5.3` and `minus 5.3` have the same negative value. Ambiguous single three-digit fractions stay literal. For explicit changes such as `125.4 - 102.5 = 22.9`, the server verifies the cited operands and the exact difference. Only the result may be new.

Additional checks associate recognized metrics with rows and segment labels. The issuer in a consolidated statement heading can identify a company-wide metric. A segment name must appear on the row itself. For regular tables with matching year headings and value columns, they check the year and period as well. If a citation identifies only the row, the validator can use the linked heading selected on the same page for units and periods. The amount must still appear in the cited passages. Equivalent durations such as “9 months” and “nine months” match. These checks are heuristic. Complex layouts, ambiguous number formats, unfamiliar terms and qualitative reasoning still require review against the cited pages.

For an unexpected abstention, follow the `request_id`. The `missing` field in `retrieval.statements` counts report and pattern pairs without a matching table row before budget selection. At `DEBUG`, compare `retrieval.match` with `rag.evidence.candidate` to see which pages fit. `rag.evidence.selected` shows the estimated cost. `rag.citations.checked` reports the number of rejected claims, partial status and first failure reason. Examples include `unknown_chunk_id`, `unsupported_unit`, `unsupported_figure` and `unsupported_scope`. The numeric `lexical_only` field in `retrieval.search.completed` counts keyword candidates below the cosine threshold. The `recovered` field in `rag.interim.checked` counts additional verified statements. No response text or financial values are logged.

### Refresh table extraction for one PDF

Hybrid search works on existing chunks immediately. New uploads also repeat recognized column dates and scale labels across long tables. To apply the updated splitter to an existing ready document, replace the example ID and run the commands below from `back/`. This temporarily removes that PDF from search and consumes embedding quota. Its ID and historical citations are preserved.

```bash
DOCUMENT_ID=cb347201-e9d1-4de2-849e-3c32e4836f61
docker compose --env-file .env -f deploy/docker/docker-compose.yml stop backend
docker compose --env-file .env -f deploy/docker/docker-compose.yml run --rm backend python -m src.reindex --document-id "$DOCUMENT_ID"
docker compose --env-file .env -f deploy/docker/docker-compose.yml up -d backend
```

For native execution, stop the worker, run `uv run python -m src.reindex --document-id "$DOCUMENT_ID"` and restart the worker. Omitting `--document-id` keeps the standard behavior of queueing only incompatible ready documents.

## Processing and recovery

- The documents app hashes the single `file` field as it spools in bounded blocks. A durable upload intent tracks the independent MinIO write until the database commits the document. The database enforces workspace-wide hash uniqueness. Failed writes and losing races trigger cleanup.
- FastAPI background tasks receive IDs. Indexing conditionally claims `pending` work, downloads a bounded temporary copy, checks the hash, extracts text with pdfplumber and splits pages with LangChain. A single text pass retains tables and nearby notes. Complex layouts can still lose column associations. Inspect cited pages when evaluating results.
- Following the [GigaChat embedding guide](https://developers.sber.ru/docs/ru/gigachat/guides/embeddings), the adapter sends original passages and adds a retrieval instruction only to queries. It matches each vector to its input by index and validates the batch before storing it. Partial chunks stay invisible until publication. Deletion marks the record `deleting` first, so a delayed batch cannot publish it. Startup retries cleanup and requeues interrupted jobs, replacing partial chunks. In-process tasks have no durable scheduler. Restart the single process after interruption. Multiple workers or replicas would race recovery.
- The chat service serializes turns per chat. LangGraph resolves follow-ups, searches eligible chunks, selects evidence, generates structured text and validates citations. Only recent history is used to resolve references. The model receives current evidence for facts. No ready corpus means no provider call. No qualifying evidence skips final generation.
- The server checks IDs, numeric figures and common units against cited passages. These checks and the similarity threshold cannot prove semantic correctness. The assistant can abstain conservatively and cannot compute exhaustive totals across receipts.
- The target is light load on 2 cores, 2 GB RAM and 64 GB disk. Keep one active index job. Allow space beyond the expected 5 GB of PDFs for temporary copies, extracted text, database indexes, write-ahead logs, container images and backups. A 2,560-dimensional float vector alone costs about 10 KiB per chunk. Exact scans grow with the chunk count. Monitor actual disk and memory use before increasing concurrency.

## Index compatibility

Fresh installations need only the normal migrations. Changing generation models leaves the index intact. Changing the embedding provider, model or dimension requires rebuilding affected documents. Migration `0002` preserves existing 768-dimensional Gemini vectors and allows 2,560-dimensional EmbeddingsGigaR vectors. Database constraints check the stored lengths. Startup blocks incompatible ready documents, and searches compare only vectors from the configured provider, model and dimension.

### Upgrade an existing Gemini index

Back up PostgreSQL and MinIO together. Stop the backend, keep both stores available and update the embedding settings in `.env`. For a native installation, run the following from `back/` and then restart the single worker.

```bash
uv sync --frozen
uv run alembic upgrade head
uv run python -m src.reindex
```

For Compose, use this sequence from `back/` with the updated settings.

```bash
docker compose --env-file .env -f deploy/docker/docker-compose.yml stop backend
docker compose --env-file .env -f deploy/docker/docker-compose.yml build backend
docker compose --env-file .env -f deploy/docker/docker-compose.yml run --rm backend alembic upgrade head
docker compose --env-file .env -f deploy/docker/docker-compose.yml run --rm backend python -m src.reindex
docker compose --env-file .env -f deploy/docker/docker-compose.yml up -d backend
```

The command queues only incompatible ready documents in the current workspace. Running it again leaves pending documents alone. At startup the worker rebuilds the index from the original PDFs in MinIO, preserving document IDs, chats and historical citations. Rebuilding uses embedding quota. Monitor document status, retry failed documents and check known citations in both languages before tuning `RETRIEVAL_MIN_SCORE`. Downgrading to `0001` requires all stored vectors to be 768-dimensional again.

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
