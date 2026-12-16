# FinAI

FinAI answers English and Russian questions about financial test PDFs. Upload a searchable PDF, wait for indexing, then ask a question in a named chat. Each answer includes the cited filenames and original page numbers. When the available evidence is insufficient, the assistant says so and returns an empty source list.

All chats share one document collection and keep independent histories. This local MVP has no authentication. Anyone with access can read conversations and delete documents. Use synthetic data only. Indexing sends extracted text to Google, and answering can send questions, recent context and evidence.

## Start here

1. Install Docker with Compose v2 and obtain Google API access for both configured models.
2. Run `cd back` and `cp .env.example .env`. Fill in the five blank credentials as described in the [backend guide](back/README.md#configuration).
3. Run `docker compose --env-file .env -f deploy/docker/docker-compose.yml up --build`.
4. Open [Swagger UI](http://127.0.0.1:8000/docs) and follow the [sample workflow](back/README.md#try-the-api).

The [backend guide](back/README.md) covers native Python 3.12 setup, migrations, recovery, model changes and verification. The frontend handoff is [back/openapi.json](back/openapi.json). The `front/` directory is reserved for the frontend team.

See [PROJECT_PROMPT.md](PROJECT_PROMPT.md) for the scope and manual acceptance checklist, and [AGENTS.md](AGENTS.md) for repository conventions.
