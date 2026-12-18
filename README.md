# FinAI

FinAI answers English and Russian questions about financial test PDFs. Upload a searchable PDF, wait for indexing, then ask a question in a named chat. Each answer includes the cited filenames and original page numbers. A partial answer includes the supported facts, their sources and a note about missing information. When no relevant claim can be verified, the assistant says so and returns an empty source list.

All chats share one document collection and keep independent histories. This local MVP has no authentication. Anyone with access can read conversations and delete documents. Use synthetic data only. By default, GigaChat embeds extracted text and search queries, resolves follow-ups and answers questions using selected passages.

## Start here

If you already have a Gemini index, follow the [reindexing instructions](back/README.md#index-compatibility) before restarting the backend.

1. Install Docker with Compose v2. Obtain a GigaChat authorization key with access to generation and embeddings.
2. Run `cd back` and copy `.env.example` to `.env` if you have no local configuration yet. Set the PostgreSQL password, both MinIO credentials and `LLM_API_KEY`. Leave `EMBEDDING_API_KEY` blank to reuse the GigaChat key. Follow the [GigaChat setup guide](back/README.md#gigachat-setup) for TLS.
3. Run `docker compose --env-file .env -f deploy/docker/docker-compose.yml up --build`.
4. Open [Swagger UI](http://127.0.0.1:8000/docs) and follow the [sample workflow](back/README.md#try-the-api).

The [backend guide](back/README.md) covers native Python 3.12 setup, migrations, recovery, model changes and verification. The frontend handoff is [back/openapi.json](back/openapi.json). The `front/` directory is reserved for the frontend team.

See [PROJECT_PROMPT.md](PROJECT_PROMPT.md) for the scope and manual acceptance checklist, and [AGENTS.md](AGENTS.md) for repository conventions.
